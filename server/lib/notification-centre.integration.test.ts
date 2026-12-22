import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { pendingAlert, type AgencyFeed } from "../../shared/agency-alerts";
import { customTeamRoute } from "./team-access-policy";
import {
  allowedKinds,
  clientAlerts,
  notificationRights,
  applyAction,
  withActions,
  operationalAlerts,
} from "./notification-centre";
const pg = new PGlite();
const db = { query: async (sql: string, args: any[]) => ({ rows: (await pg.query(sql, args)).rows }) };
const now = new Date("2026-12-22T09:30:00Z");
const owner = notificationRights("owner", null, "business", true, true);
const scope = { site: 10, org: 1, zone: "Africa/Douala", now, rights: owner };
const mockNames = async () => [{ siteId: 10, cancellationRequesterName: "Aya" }];
try {
  for (const sql of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema)))
    await pg.exec(sql);
  const migrate = async (name: string) => pg.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  await migrate("20261103_customer_follow_ups");
  await migrate("20261222_customer_reminder_time");
  await pg.exec(`INSERT INTO users(id) VALUES('employee');
 INSERT INTO organisations(id,name,owner_id) VALUES(1,'QA','employee');
 INSERT INTO sites(id,name,organisation_id) VALUES(10,'QA',1),(11,'Other',1);
 INSERT INTO customers(id,name,phone,site_id,address) SELECT j,'Client '||j,CASE WHEN j=3 THEN '000' ELSE '699876542' END,CASE WHEN j=7 THEN 11 ELSE 10 END,'' FROM generate_series(1,8) j;
 INSERT INTO orders(id,site_id,customer_id,status,created_at,pickup_date,ready_at,delivered_at,total_amount) VALUES
 (1,10,1,'cancelled','2026-11-01','2026-12-01',null,null,0),
 (2,10,1,'received','2026-11-02','2026-12-22',null,null,0),
 (3,10,2,'cancellation_requested','2026-11-03','2026-12-22',null,null,0),
 (4,10,3,'delivered','2026-11-04',null,null,'2026-12-01',500),
 (5,10,4,'ready','2026-11-05',null,'2026-12-19 09:30',null,3000),
 (6,10,5,'ready','2026-11-06',null,'2026-12-10',null,3000),
 (7,11,7,'received','2026-11-07','2026-12-19',null,null,0),
 (8,10,1,'received','2026-11-08','2026-12-21',null,null,0);
 INSERT INTO garment_items(order_id,item_name,returned_for_treatment) VALUES(6,'Chemise',true);
 INSERT INTO customer_follow_up_events(id,customer_id,site_id,actor_user_id,actor_name,channel,outcome,note,next_reminder_date,next_reminder_at,created_at)
 SELECT gen_random_uuid(),j,CASE WHEN j=7 THEN 11 ELSE 10 END,'employee','Aya','call',CASE WHEN j=2 THEN 'declined' ELSE 'contacted' END,'Test','2026-12-22',CASE WHEN j=1 THEN '2026-12-22 10:30+01'::timestamptz END,'2026-12-21'
 FROM unnest(ARRAY[1,2,7,8]) j;
 INSERT INTO subscription_plans(id,organisation_id,name,billing_cycle,duration_days,recurring_price,renewal_reminder_days) VALUES (1,1,'Formule','monthly',30,1000,5);
 INSERT INTO customer_subscriptions(customer_id,organisation_id,subscription_plan_id,membership_number,start_date,expiry_date) VALUES (5,1,1,'TEST','2026-11-27','2026-12-27');`);
  const work = await operationalAlerts(db, scope, mockNames);
  assert.deepEqual(work.map((x) => x.kind).sort(), ["cancel", "late", "pickup", "rework"]);
  assert.equal(work.find((x) => x.kind === "cancel")?.actor, "Aya");
  assert.equal(work.find((x) => x.kind === "pickup")?.legacyOrderNumber, 2);
  const contacts = await clientAlerts(db, scope);
  assert.deepEqual(contacts.map((x) => x.kind).sort(), ["balance", "ready", "reminder", "reminder", "renew"]);
  assert.equal(contacts.find((x) => x.kind === "balance")?.contact, "invalid");
  const prior = await clientAlerts(db, { ...scope, now: new Date(now.getTime() - 1) });
  assert.deepEqual(prior.map((x) => x.kind).sort(), ["balance", "reminder", "renew"]);
  assert.equal(prior.find((x) => x.kind === "reminder")?.due, "2026-12-22");
  assert.deepEqual(await clientAlerts(db, { ...scope, org: 99 }), []);
  assert.deepEqual(
    await clientAlerts(db, {
      ...scope,
      rights: notificationRights("operator", null, "starter", false, true),
    }),
    [],
  );
  const profile = { title: "Test", permissions: { customerFollowUps: "read", orders: "read" } as const };
  assert(customTeamRoute(profile, "GET", "/api/notifications", null));
  assert(!customTeamRoute(profile, "POST", "/api/notifications", null));
  const restricted = notificationRights("custom", profile, "pro", false, true);
  assert.deepEqual(allowedKinds(restricted, false), ["pickup", "late", "reminder"]);
  const crm = {
    title: "CRM",
    permissions: { customers: "read", customerFollowUps: "write" } as const,
    actions: { contactCustomer: true, requestCancellation: false, sendInvoice: false },
  };
  assert(customTeamRoute(crm, "POST", "/api/notifications", null));
  const assigned = notificationRights("custom", crm, "business", false, true);
  assert.deepEqual(allowedKinds(assigned, false), ["reminder"]);
  assert.deepEqual(await operationalAlerts(db, { ...scope, rights: assigned }, mockNames), []);
  assert(
    (await clientAlerts(db, { ...scope, rights: assigned })).every(
      (x) => x.canManage && x.contact === "allowed",
    ),
  );
  const noContact = notificationRights(
    "custom",
    { ...crm, actions: { ...crm.actions, contactCustomer: false } },
    "business",
    false,
    true,
  );
  assert((await clientAlerts(db, { ...scope, rights: noContact })).every((x) => x.canManage && !x.contact));
  assert.equal(notificationRights("operator", null, "pro", false, true).manage, false);
  assert.equal(notificationRights("manager", null, "pro", true, true).manage, true);
  const historic = notificationRights("owner", null, "business", true, false);
  assert(!historic.manageOrders && !historic.manageFollow && !historic.manage && !historic.contact);
  await pg.exec(`UPDATE orders SET intake='{"pickupTime":"10:00"}' WHERE id=2`);
  assert.equal(
    (await operationalAlerts(db, scope, mockNames)).find((x) => x.legacyOrderNumber === 2)?.kind,
    "late",
  );
  assert.deepEqual(await operationalAlerts(db, { ...scope, org: 2 }, mockNames), []);
  const limited = await clientAlerts(db, { ...scope, rights: restricted });
  assert(limited.length === 2 && limited.every((x) => x.kind === "reminder" && !x.contact && !x.canManage));
  assert(
    (await operationalAlerts(db, { ...scope, rights: restricted }, mockNames)).every(
      (x) => !x.actor && !x.canManage && x.kind !== "cancel" && x.kind !== "rework",
    ),
  );
  const original: AgencyFeed = { siteId: 10, storefront: false, items: contacts };
  assert((await withActions(db, original)).unavailable);
  await migrate("20261222_notification_actions");
  await migrate("20261222_notification_actions");
  const a = contacts[0],
    act = { key: a.key, revision: 0, action: "defer", until: "2026-12-23T09:30:00.000Z" };
  assert.equal(await applyAction(db, 10, "employee", limited, act, now), 403);
  assert.equal(
    await applyAction(db, 10, "employee", contacts, { ...act, until: now.toISOString() }, now),
    400,
  );
  assert.equal(await applyAction(db, 10, "employee", contacts, act, now), 200);
  assert.equal(await applyAction(db, 10, "employee", contacts, act, now), 409);
  const reported = await withActions(db, original);
  assert(!pendingAlert(reported.items[0], now.getTime()));
  assert(pendingAlert(reported.items[0], Date.parse(act.until)));
  assert.equal(
    await applyAction(db, 10, "employee", reported.items, { key: a.key, revision: 1, action: "handle" }, now),
    200,
  );
  assert((await withActions(db, original)).items[0].handled);
  assert.equal(
    await applyAction(
      db,
      10,
      "employee",
      (await withActions(db, original)).items,
      { key: a.key, revision: 2, action: "restore" },
      now,
    ),
    200,
  );
  assert(pendingAlert((await withActions(db, original)).items[0], now.getTime()));
  await pg.exec(`UPDATE orders SET payment_status='paid' WHERE id=4;
 UPDATE orders SET status='delivered' WHERE id=5;
 UPDATE customer_subscriptions SET status='cancelled';
 INSERT INTO customer_follow_up_events(id,customer_id,site_id,actor_user_id,actor_name,channel,outcome,note,created_at)
 VALUES(gen_random_uuid(),1,10,'employee','Aya','call','contacted','Test','2026-12-22 09:29+00');`);
  assert.deepEqual(
    (await clientAlerts(db, scope)).map((a) => a.reference),
    ["Client 8"],
  );
  console.log(
    "PASS notification centre: scoped alerts, permissions, exclusions, thresholds, local day, retry, defer, restore and source changes",
  );
} finally {
  await pg.close();
}
