import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { newRule, ruleKinds, ruleSchema, composeMessage, type Rule } from "../../shared/automations";
import {
  notificationRights,
  applyAction,
  withActions,
  operationalAlerts,
  clientAlerts,
} from "./notification-centre";
import { customTeamRoute } from "./team-access-policy";
import {
  readPolicy,
  saveRule,
  recordRuns,
  automationPage,
  operationalRule,
  extraAlerts,
} from "./automation-rules";
import { runAutomationBatch, automationHealth } from "./automation-worker";
const pg = new PGlite();
const db = { query: async (sql: string, args: any[]) => ({ rows: (await pg.query(sql, args)).rows }) };
const now = new Date("2026-12-22T09:30:00Z");
const scope = {
  site: 10,
  org: 1,
  zone: "Africa/Douala",
  now,
  rights: notificationRights("owner", null, "business", true, true),
};
const access = {
  title: "Lecture",
  permissions: { orders: "read", customerFollowUps: "read", customers: "read" } as const,
};
const custom = { ...scope, rights: notificationRights("custom", access, "pro", false, true) };
try {
  for (const sql of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema)))
    await pg.exec(sql);
  const migrate = (name: string) => pg.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  for (const name of [
    "20261103_customer_follow_ups",
    "20261222_customer_reminder_time",
    "20261222_notification_actions",
  ])
    await migrate(name);
  assert((await readPolicy(db, scope, true)).missing);
  await migrate("20261222_agency_automations");
  await migrate("20261222_agency_automations");
  await pg.exec(`INSERT INTO users(id) VALUES('U');
INSERT INTO organisations(id,name,owner_id) VALUES(1,'Org','U');
INSERT INTO sites(id,name,organisation_id) VALUES(10,'Test',1),(11,'Other',1);
INSERT INTO customers(id,name,phone,address,site_id,created_at) SELECT i,'Ada '||i,CASE WHEN i=3 THEN '' ELSE '699876543' END,'',CASE WHEN i=8 THEN 11 ELSE 10 END,'2026-01-01' FROM generate_series(1,13) i;
UPDATE customers SET created_at='2026-12-22 08:00' WHERE id=10;
INSERT INTO orders(id,site_id,customer_id,status,created_at,ready_at,delivered_at,total_amount,pickup_date) VALUES
(1,10,1,'ready','2026-12-01','2026-12-20 10:00',null,500,null),
(2,10,2,'delivered','2026-12-02',null,'2026-12-15 09:30',3500,null),
(3,10,3,'ready','2026-12-03','2026-12-04',null,500,null),
(4,10,4,'received','2026-12-04',null,null,0,'2026-12-20'),
(5,10,5,'received','2026-12-05',null,null,0,'2026-12-20'),
(6,10,6,'ready','2026-12-06','2026-12-06',null,0,null),
(7,10,7,'ready','2026-12-07','2026-12-08',null,0,null),
(8,11,8,'ready','2026-12-08','2026-12-08',null,500,null),
(9,10,9,'delivered','2026-12-09',null,'2026-12-21 07:00',0,null),
(11,10,11,'ready','2026-12-11','2026-12-22',null,500,null),
(12,10,12,'delivered','2026-11-01',null,'2026-11-01',0,null);
INSERT INTO customer_follow_up_events(id,customer_id,site_id,actor_user_id,actor_name,channel,outcome,note,next_reminder_date,created_at)
 SELECT gen_random_uuid(),i,10,'U','Manager','call',CASE WHEN i=6 THEN 'declined' ELSE 'contacted' END,'Test','2026-12-28','2026-12-21' FROM unnest(ARRAY[6,7]) i;
INSERT INTO machines(user_id,name,capacity_kg,site_id,last_maintenance_date,maintenance_interval_days) VALUES('U','Lave-linge',10,10,'2026-12-13',10);
INSERT INTO employees(id,user_id,name,role,site_id) VALUES(1,'U','A','operator',10);
INSERT INTO workshop_assignments(site_id,employee_id,order_id,actor_user_id,assigned_at) VALUES(10,1,4,'U','2026-12-22'),(10,1,5,'U','2026-12-22');
INSERT INTO inventory_products(name,organisation_id,site_id,current_quantity,reorder_level,updated_at) VALUES('Lessive',1,10,2,4,'2026-12-21'),('Other',1,11,2,4,'2026-12-20');
INSERT INTO expenditures(category,amount,description,site_id,date) VALUES('Loyer',50001,'Test',10,'2026-12-22');
INSERT INTO subscription_plans(id,organisation_id,name,billing_cycle,duration_days,recurring_price,renewal_reminder_days) VALUES(1,1,'Test','monthly',30,3000,5);
INSERT INTO customer_subscriptions(customer_id,organisation_id,subscription_plan_id,membership_number,start_date,expiry_date) VALUES(13,1,1,'SUB','2026-12-01','2026-12-30');`);
  const policy = () => readPolicy(db, scope, true);
  const initial = await policy();
  assert.equal(initial.allowed.length, 16);
  assert(!customTeamRoute(access, "PUT", "/api/automations", {}));
  assert(customTeamRoute(access, "GET", "/api/automations", null));
  assert(!(await readPolicy(db, custom, true)).allowed.includes("cash"));
  assert(!initial.rules.review);
  for (const k of ruleKinds) assert(ruleSchema.safeParse(newRule(k)).success, k);
  const save = async (r: Rule) => saveRule(db, scope, await policy(), "U", r);
  assert.equal(await saveRule(db, custom, initial, "other", newRule("balance")), 403);
  assert.equal(await saveRule(db, { ...scope, org: 2 }, initial, "U", newRule("balance")), 409);
  assert.equal(await save({ ...newRule("cash"), mode: "validate" }), 400);
  assert.equal(await save({ ...newRule("ready"), message: "{solde}" }), 400);
  assert.equal(await save({ ...newRule("ready"), at: "27:50" }), 400);
  const ready = { ...newRule("ready"), days: 2, at: "10:31", repeat: true };
  assert.equal(await save(ready), 200);
  assert.equal(await save(ready), 409);
  const first = await policy();
  assert.equal(first.rules.ready?.revision, 1);
  assert.equal((await readPolicy(db, { ...scope, site: 11 }, true)).rules.ready?.revision, 0);
  assert(!(await clientAlerts(db, scope, first)).some((x) => x.reference === "Ada 1"));
  assert(
    (await clientAlerts(db, { ...scope, now: new Date("2026-12-22T09:31Z") }, first)).some(
      (x) => x.reference === "Ada 1",
    ),
  );
  for (const k of ruleKinds.filter((k) => k !== "ready"))
    assert.equal(
      await save({
        ...newRule(k),
        ...(k === "load"
          ? { threshold: 1 }
          : k === "cash"
            ? { at: "10:30" }
            : k === "renew"
              ? { days: 8, usePlan: false }
              : {}),
      }),
      200,
      k,
    );
  await pg.exec("UPDATE agency_automation_rules SET created_at='2026-12-20 23:00+00'");
  const p = await policy(),
    contacts = await clientAlerts(db, scope, p),
    extras = await extraAlerts(db, scope, p);
  assert.deepEqual(extras.failures, []);
  assert.deepEqual(extras.items.map((x) => x.kind).sort(), ["cash", "expense", "load", "machine", "stock"]);
  assert.deepEqual(contacts.map((x) => x.kind).sort(), [
    "available",
    "balance",
    "ready",
    "renew",
    "review",
    "sleep",
    "welcome",
  ]);
  const debt = contacts.find((x) => x.kind === "balance")!;
  assert.equal(
    composeMessage(debt.automation!.template!, debt.automation!.fields!, String),
    "Bonjour Ada, il reste 3500 à régler pour la commande N° 3. Merci de votre confiance. — Test",
  );
  assert(contacts.find((x) => x.reference === "Ada 3")?.key.endsWith("/day14"));
  assert(contacts.every((x) => !["Ada 6", "Ada 7", "Ada 8"].includes(x.reference)));
  const starter = { ...scope, rights: notificationRights("owner", null, "starter", true, true) };
  assert(!(await readPolicy(db, starter, true)).allowed.includes("renew"));
  const restricted = await readPolicy(db, custom, false);
  assert(!restricted.canEdit);
  assert(!restricted.allowed.includes("balance"));
  assert(
    (await clientAlerts(db, custom, restricted)).every(
      (x) => !x.contact && !x.automation?.fields && !x.canManage,
    ),
  );
  const ops = await operationalAlerts(db, scope, async () => []);
  assert(ops.length === 2 && ops.every((a) => operationalRule(a, scope, p)));
  const all = [...contacts, ...extras.items, ...ops];
  // No HTTP request or user session. Background evaluation runs first.
  assert.equal((await automationHealth(db, 10))?.status, "unavailable");
  await migrate("20261223_automation_checks");
  await migrate("20261223_automation_checks");
  await pg.exec(`INSERT INTO saas_accounts(organisation_id,state) VALUES(1,'{"phase":"active","plan":"business","extraStaff":0,"extraSites":0,"activeSiteIds":[10]}');
    INSERT INTO sites(id,name,organisation_id,is_active) VALUES(12,'Closed',1,false)`);
  const deps = { saas: () => true, storefront: false, shop: async () => { throw Error("shop disabled"); } };
  const batch = (minutes: number) => runAutomationBatch(db, deps, new Date(+now + minutes * 60000));
  const count = async (table: string) => Number((await db.query("SELECT count(*) AS n FROM " + table, [])).rows[0].n);
  assert.equal((await automationHealth(db, 10))?.status, "waiting");
  process.env.XPRESSPRO_AUTOMATIONS_PAUSED = "true";
  assert.equal((await batch(0)).checked, 0);
  assert.equal((await automationHealth(db, 10))?.status, "paused");
  delete process.env.XPRESSPRO_AUTOMATIONS_PAUSED;
  assert.equal(await count("agency_automation_checks"), 0);
  assert.deepEqual(await batch(0), { checked: 1, inactive: 1, failed: 0, more: false });
  assert.equal(await count("agency_automation_checks"), 2);
  assert.equal((await automationHealth(db, 10))?.lastSuccess, now.toISOString());
  assert.equal((await automationHealth(db, 11))?.status, "inactive");
  assert.equal((await batch(1)).checked, 0);
  assert.equal(await count("agency_automation_runs"), all.length);
  assert.equal(await count("customer_follow_up_events"), 2);
  assert.equal(await count("agency_notification_actions"), 0);
  const offline = await automationPage(db, scope, p, all);
  assert(offline.runs.some(r => r.state === "pending" && r.kind === "balance"));
  assert(offline.runs.some(r => r.state === "blocked"));
  assert(offline.runs.every(r => r.state !== "handled"));
  assert.equal((await db.query("SELECT * FROM agency_automation_runs WHERE site_id<>10", [])).rows.length, 0);
  assert.equal((await db.query("SELECT * FROM agency_automation_runs WHERE event_key LIKE 'ready/1/%'", [])).rows.length, 0);
  await recordRuns(db, scope, p, all, []);
  await recordRuns(db, scope, p, all, []);
  const journal = await automationPage(db, scope, p, all);
  assert.equal(journal.runs.length, all.length);
  assert.equal(journal.today, all.length);
  assert.equal(journal.runs.filter((r) => r.state === "blocked").length, 1);
  const readOnly = await automationPage(db, custom, restricted, []);
  assert(readOnly.runs.every((x) => x.kind === "late"));
  assert(readOnly.rules.every((r) => !r.message));
  await recordRuns(db, scope, p, [], ["load"]);
  assert((await automationPage(db, scope, p, all, ["load"])).runs.some((r) => r.state === "error"));
  assert(!(await automationPage(db, scope, p, all)).runs.some((r) => r.state === "error"));
  await pg.exec(`INSERT INTO agency_automation_runs(site_id,event_key,kind,rule_name,rule_revision,mode,result,created_at)
 SELECT 10,'old-'||i,'late','Retard',1,'internal','internal','2026-12-23' FROM generate_series(1,205) i`);
  const firstPickup = (await clientAlerts(db, { ...scope, now: new Date("2026-12-22T09:32Z") }, p)).find(
    (x) => x.reference === "Ada 1",
  )!;
  assert.equal(
    await applyAction(
      db,
      10,
      "U",
      [firstPickup],
      { action: "defer", key: firstPickup.key, revision: 0, until: "2026-12-30T11:00:00.000Z" },
      now,
    ),
    200,
  );
  await recordRuns(db, scope, p, [firstPickup], []);
  assert.equal(
    (await clientAlerts(db, { ...scope, now: new Date("2026-12-27T12:00Z") }, p)).find(
      (x) => x.reference === "Ada 1",
    )?.key,
    firstPickup.key,
  );
  const nextDay = { ...scope, now: new Date("2026-12-24T11:30Z") };
  const longHistory = await automationPage(db, nextDay, p, all);
  assert(longHistory.truncated && longHistory.runs.some((r) => r.key === debt.key && r.state === "pending"));
  await pg.exec(`INSERT INTO customer_follow_up_events(id,customer_id,site_id,actor_user_id,actor_name,channel,outcome,note,created_at)
 VALUES(gen_random_uuid(),1,10,'U','Manager','call','contacted','Test','2026-12-22 10:00+00')`);
  assert(!(await clientAlerts(db, nextDay, p)).some((x) => x.reference === "Ada 1"));
  assert(
    (await clientAlerts(db, { ...scope, now: new Date("2026-12-27T12:00Z") }, p)).some(
      (x) => x.reference === "Ada 1" && x.key.endsWith("/day7"),
    ),
  );
  assert.equal(
    await applyAction(
      db,
      10,
      "U",
      all,
      { action: "defer", key: debt.key, revision: 0, until: "2026-12-23T12:00:00.000Z" },
      now,
    ),
    200,
  );
  const feed = await withActions(db, { siteId: 10, storefront: true, items: all });
  assert((await automationPage(db, scope, p, feed.items)).runs.some((x) => x.state === "deferred"));
  assert.equal(await save({ ...p.rules.balance!, active: false }), 200);
  await pg.exec("UPDATE orders SET delivered_at='2026-12-01',total_amount=4200 WHERE id=9");
  const paused = await clientAlerts(db, scope, await policy());
  assert.deepEqual(
    paused.filter((x) => x.kind === "balance").map((x) => x.key),
    [debt.key],
  );
  await pg.exec("UPDATE orders SET payment_status='paid' WHERE id=9");
  await pg.exec(
    "UPDATE orders SET payment_status='paid' WHERE id=2; UPDATE inventory_products SET current_quantity=10; UPDATE orders SET status='delivered' WHERE id=4",
  );
  assert(!(await clientAlerts(db, scope, p)).some((x) => x.kind === "balance"));
  assert(!(await extraAlerts(db, scope, p)).items.some((x) => ["stock", "load"].includes(x.kind)));
  assert(
    (await clientAlerts(db, { ...scope, now: new Date("2026-12-28T10:30Z") }, p)).some(
      (x) => x.kind === "reminder" && x.reason === "ready" && x.reference === "Ada 7",
    ),
  );
  await pg.exec(`UPDATE saas_accounts SET state=jsonb_set(state,'{activeSiteIds}','[10,11]')`);
  const faulty = await runAutomationBatch(db, { ...deps, storefront:true, shop:async () => {
    await db.query("SELECT * FROM missing_source", []); return [];
  } }, new Date(+now + 300000));
  assert.deepEqual(faulty, {checked:1, inactive:0, failed:1, more:false});
  assert.equal((await automationHealth(db,10))?.status, "failed");
  assert.equal((await automationHealth(db,10))?.lastSuccess, now.toISOString());
  assert.equal((await batch(10)).checked, 2);
  assert.equal((await automationHealth(db,10))?.lastSuccess, new Date(+now + 600000).toISOString());
  assert.equal((await db.query("SELECT * FROM agency_automation_runs WHERE event_key LIKE 'ready/1/%'", [])).rows.length, 1);
  assert.equal((await db.query("SELECT * FROM agency_automation_runs WHERE site_id=11 AND result='pending'", [])).rows.length, 1);
  assert.equal((await batch(15)).checked, 2);
  assert.equal((await db.query("SELECT * FROM agency_automation_runs WHERE site_id=11", [])).rows.length, 1);
  await pg.exec(`UPDATE saas_accounts SET state=state||'{"cycleEnd":"2026-12-01T00:00Z"}'::jsonb`);
  assert.equal((await batch(20)).inactive, 1);
  assert.equal(await count("customer_follow_up_events"), 3);
  console.log("PASS background: unattended execution, pauses, isolation, retry, renewal limits and no external action");
  console.log(
    "PASS automations: 16 rules, permissions, isolation, deadlines, variables, snooze, pause, deduplication and history",
  );
} finally {
  await pg.close();
}
