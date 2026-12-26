import { readFileSync } from "node:fs";
import { defaultSettings, type FinancialPlan } from "@shared/financial-plan";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { membershipShares, orderMargin, type Use, type Payment } from "./margin-allocation";
import { estimateMonth } from "./margin-estimates";
import {
  marginBasis,
  marginPoint,
  marginSteps,
  serviceKey,
  serviceResults,
  totals,
  type MarginReport,
} from "@shared/production-margins";

type Call = (
  actor: string,
  path: string,
  expected: number,
  body?: object,
  site?: number | null,
  query?: object,
) => Promise<any>;
export async function checkMargins(call: Call, pg: PGlite, cycle: number) {
  const path = "/api/reports/production-margins";
  const query = (actor = "owner", args: object = { month: "2026-11" }): Promise<MarginReport> =>
    call(actor, path, 200, undefined, 10, args);
  await call("operator", path, 403);
  await call("custom", path, 403);
  await call("manager", path, 403, undefined, 11);
  await call("owner", path, 403, undefined, null);
  await call("owner", path, 400, undefined, 10, { site: 11 });
  await call("owner", path, 400, undefined, 10, { month: "2026-13" });
  await pg.exec(`INSERT INTO orders(id,customer_id,site_id,status,total_amount,pickup_cost,discount_amount,entry_date,created_at,intake) VALUES
 (7001,1,10,'delivered',2300,500,200,'2026-10-30','2026-10-30','{"member":true,"lines":[{"serviceId":55,"name":"Lavage","unit":"kg","quantity":"5","price":"1500","total":"7500","covered":"5","due":"0"},{"serviceId":56,"name":"Chemise","unit":"piece","quantity":"2","price":"1000","total":"2000","covered":"0","due":"2000"}]}'),
 (7002,1,10,'cancelled',6000,0,0,'2026-10-30','2026-10-30','{"member":false,"lines":[{"serviceId":55,"name":"Lavage","unit":"kg","quantity":"5","price":"1200","total":"6000","covered":"0","due":"6000"}]}'),
 (7003,1,10,'received',0,0,0,'2026-10-15','2026-10-15',NULL);
 INSERT INTO production_cycle_orders(cycle_id,order_id,weight_kg) VALUES (${cycle},7001,5),(${cycle},7002,5);
 UPDATE production_cycles SET completed_at='2026-11-01 09:00:00' WHERE id=${cycle};
 INSERT INTO subscription_plans(id,organisation_id,name,billing_cycle,duration_days,recurring_price,included_weight_kg,activation_fee)
 VALUES (7001,100,'Formule 10 kg','monthly',30,10000,10,500);
 INSERT INTO customer_subscriptions(id,organisation_id,customer_id,subscription_plan_id,membership_number,start_date,expiry_date)
 VALUES (7001,100,1,7001,'TEST-7001','2026-10-09','2026-11-08');
 INSERT INTO membership_subscription_payments(subscription_id,organisation_id,amount,created_at,status) VALUES
 (7001,100,3000,'2026-10-08','partial'),(7001,100,7500,'2026-10-09','completed');
 INSERT INTO subscription_transactions(customer_subscription_id,order_id,transaction_date,kg_consumed,amount_covered) VALUES
 (7001,7001,'2026-10-30',5,7500),(7001,7003,'2026-10-15',5,7500)`);
  const planPath = "/api/reports/financial-plan",
    planMonth = "2026-11";
  await pg.exec(readFileSync("migrations/20261215_site_investment.sql", "utf8"));
  const migration = readFileSync("migrations/20261230_financial_plans.sql", "utf8");
  await pg.exec(migration);
  await pg.exec(migration);
  await pg.exec(`INSERT INTO payments(order_id,amount,method,date) VALUES
    (7001,600,'Cash','2026-11-05'),(7001,800,'Client Credit','2026-11-05'),(7002,400,'Cash','2026-11-06');
    UPDATE membership_subscription_payments SET payment_date='2026-11-08' WHERE subscription_id=7001;
    INSERT INTO credit_transactions(organisation_id,site_id,customer_id,type,amount,reason,balance_before,balance_after,idempotency_key,created_at)
    VALUES (100,10,1,'credit',300,'overpayment',0,300,'plan-credit','2026-11-04');
    INSERT INTO site_investment_projects(site_id,started_on,reporting_timezone) VALUES(10,'2026-01-01','Africa/Douala');
    INSERT INTO expenditures(id,site_id,amount,category,description,date) VALUES(97971,10,500000,'Equipment','Initial purchase','2026-11-08');
    INSERT INTO site_investment_costs(site_id,id,category,label,expense_id) VALUES(10,'00000000-0000-0000-0000-000000097971','equipment','Initial purchase',97971);
    INSERT INTO expenditures(site_id,amount,category,description,date) VALUES
    (10,3490,'Rent','Test','2026-11-03'),(11,6500,'Other','Private','2026-11-03');`);
  const plan = async (actor = "owner", site = 10, month = planMonth): Promise<FinancialPlan> =>
    call(actor, planPath, 200, undefined, site, { month });
  for (const role of ["custom", "operator"]) await call(role, planPath, 403);
  await call("manager", planPath, 403, undefined, 11);
  await call("owner", planPath, 403, undefined, null);
  await call("owner", planPath, 400, undefined, 10, { month: "2026-13" });
  await call("owner", planPath, 400, undefined, 10, { site: 11 });
  const input = {
    site: 10,
    month: planMonth,
    revision: 0,
    settings: {
      ...defaultSettings(planMonth),
      sales: 10000,
      receipts: 9000,
      costs: { fixed: [3500, 0, 0, 0], variable: 40 },
      rules: [{ category: "Rent", kind: "rent" }],
    },
  };
  await call("manager", planPath, 403, input);
  await call("owner", planPath, 403, { ...input, site: 11 });
  await call("owner", planPath, 400, { ...input, settings: { ...input.settings, open: [31] } });
  assert.equal((await plan()).revision, 0);
  await call("owner", planPath, 200, input);
  await call("owner", planPath, 409, input);
  const savedPlan = await plan("manager");
  assert.equal(savedPlan.canEdit, false);
  assert.equal(savedPlan.revision, 1);
  assert.deepEqual(savedPlan.settings, input.settings);
  assert.equal(savedPlan.activity.sales, 6800);
  assert.equal(savedPlan.activity.receipts, 11400);
  assert.equal(savedPlan.activity.advances, 300);
  assert.equal(savedPlan.activity.days[4].receipts, 600);
  assert.deepEqual(savedPlan.categories, [{ category: "Rent", amount: 3490 }]);
  assert.equal((await plan("owner", 11)).revision, 0);
  assert.equal((await plan("owner", 10, "2025-03")).settings.sales, null);
  await call("owner", planPath, 200, { ...input, revision: 1, settings: { ...input.settings, receipts: 12500 } });
  assert.equal((await plan()).settings.receipts, 12500);
  assert.equal((await pg.query("SELECT actor FROM financial_plan_events WHERE actor='owner'")).rows.length, 2);
  const reviewPath = planPath + "/reviews",
    scope = { site: "10", month: planMonth };
  const reviewMigration = readFileSync("migrations/20261231_financial_advice_reviews.sql", "utf8");
  await pg.exec(reviewMigration);
  await pg.exec(reviewMigration);
  const mark = { rule: "costs", fingerprint: "b".repeat(64), reviewed: true };
  const reviews = (actor: string, body?: object, code = 200, args = scope, site = 10) =>
    call(actor, reviewPath, code, body, site, args);
  for (const actor of ["operator", "custom"]) {
    await reviews(actor, undefined, 403);
    await reviews(actor, mark, 403);
  }
  await reviews("owner", mark, 403, { ...scope, site: "11" });
  await reviews("manager", mark, 403, { ...scope, site: "11" }, 11);
  await reviews("owner", { ...mark, actor: "manager" }, 400);
  await reviews("manager", { ...mark, rule: "other" }, 400);
  await reviews("owner", mark, 400, { ...scope, month: "2026-13" });
  assert.deepEqual(await reviews("manager", mark), { costs: mark.fingerprint });
  assert.deepEqual(await reviews("owner"), {});
  assert.deepEqual(await reviews("manager", undefined, 200, { ...scope, month: "2026-10" }), {});
  assert.deepEqual(await reviews("owner", mark), { costs: mark.fingerprint });
  assert.deepEqual(await reviews("owner", undefined, 200, { ...scope, site: "11" }, 11), {});
  assert.deepEqual(await reviews("owner", { ...mark, reviewed: false }), {});
  assert.deepEqual(await reviews("manager"), { costs: mark.fingerprint });
  assert.equal((await plan()).revision, 2);
  await pg.exec(`INSERT INTO expenditures(site_id,amount,category,description,date) VALUES
    (10,110,'electricity','A','2025-03-02'),(10,100,'Électricité','B','2025-02-06'),
    (10,900,'electricity','C','2025-03-31'),(11,800,'electricity','D','2025-03-02')`);
  assert.deepEqual((await plan("owner", 10, "2025-03")).energy, { current: 110, previous: 100, days: 28 });
  assert.equal(savedPlan.activity.losses.actual.count, 0);
  const report = await query();
  const find = (id: number) => report.orders.find((o) => o.id === id)!;
  const mixed = find(7001),
    voided = find(7002);
  assert.deepEqual(mixed.issues, []);
  assert.equal(mixed.mixedBasis, true);
  assert.equal(find(7003), undefined);
  assert.equal(mixed.lines[0].membership, 5000);
  assert.equal(mixed.lines[1].membership, 0);
  assert.equal(mixed.lines[1].direct, 1800);
  assert.equal(totals(mixed.lines).cost, 3950);
  assert.equal(totals(mixed.lines).margin, 2850);
  assert.equal(totals(voided.lines).margin, -3950);
  assert.equal(totals(voided.lines).rate, null);
  assert.equal(
    serviceResults([mixed, voided]).reduce((s, x) => s + Math.round(x.result!.margin * 100), 0),
    -110000,
  );
  const peers = (await query("manager", { cycle })).orders;
  assert.deepEqual(peers.map((o) => o.id).sort(), [7001, 7002]);
  assert.equal((await query("manager", { cycle: 2147483647 })).orders.length, 0);
  // Original tariff and quantities come from this order, never the sibling catalogue price.
  await pg.exec(`INSERT INTO organisations(id,owner_id,name) VALUES(7800,'outside','Other');
    INSERT INTO sites(id,organisation_id,name) VALUES(7800,7800,'Private');
    INSERT INTO services(id,site_id,name,unit,price,category,active) VALUES
      (7701,11,'Lavage historique','kg',9999,'',false),(7702,11,'Shorts','piece',800,'',true),
      (7703,7800,'Never reveal','kg',2000,'',true);
    INSERT INTO orders(id,site_id,customer_id,status,total_amount,entry_date,created_at) VALUES
      (7701,10,1,'delivered',1500,'2025-07-18','2025-07-18'),
      (7702,10,1,'delivered',3000,'2025-07-18','2025-07-18'),
      (7703,10,1,'delivered',4500,'2025-07-18','2025-07-18'),
      (7704,10,1,'cancelled',2000,'2025-07-18','2025-07-18'),
      (7705,10,1,'delivered',1800,'2025-08-18','2025-08-18'),
      (7706,11,1,'delivered',1000,'2025-07-18','2025-07-18');
    INSERT INTO order_items(service_id,order_id,quantity,price_at_order) VALUES
      (7701,7701,2,1000),(7701,7702,2.5,1000),(7702,7702,2,250),(7701,7703,2,1000),
      (7703,7703,1,2500),(7701,7704,2,1000),(7701,7705,2,900),(7701,7706,1,1000),
      (7701,7003,5,1500)`);
  const month = "2025-07",
    write = path + "/estimates";
  const july = async (actor = "owner") => query(actor, { month });
  const old = await july();
  assert.equal(old.orders.length, 4);
  assert.equal(old.rates.length, 2);
  assert.equal(JSON.stringify(old).includes("Never reveal"), false);
  assert.equal(old.orders.find((o) => o.id === 7703)!.lines[0].serviceId, 0);
  const kg = { serviceId: 7701, unit: "kg", manual: 300.25, revision: 0 };
  const piece = { serviceId: 7702, unit: "piece", manual: 100, revision: 0 };
  const save = { site: 10, month, changes: [kg] };
  for (const role of ["manager", "custom", "operator"]) await call(role, write, 403, save);
  await call("owner", write, 403, { ...save, site: 11 });
  for (const v of [0, -1, 0.005, "20"]) await call("owner", write, 400, { ...save, changes: [{ ...kg, manual: v }] });
  await call("owner", write, 400, { ...save, changes: [kg, kg] });
  await call("owner", write, 409, { ...save, changes: [kg, { ...kg, serviceId: 7703 }] });
  assert.equal((await pg.query("SELECT * FROM margin_unit_cost_events")).rows.length, 0);
  await call("owner", write, 200, save);
  await call("owner", write, 409, save);
  const view = await july("manager");
  assert.equal(view.canEdit, false);
  const stepsFor = (report: MarginReport) =>
    marginSteps(report.orders, new Map(report.rates.map((r) => [serviceKey(r), r])));
  // The same missing cost affects two orders but requires only one entry.
  assert.deepEqual(
    stepsFor(old)
      .filter((s) => s.rate)
      .map((s) => s.rate!.serviceId)
      .sort(),
    [7701, 7702],
  );
  assert.deepEqual(
    stepsFor(view)
      .filter((s) => s.rate)
      .map((s) => s.rate!.serviceId),
    [7702],
  );
  assert.ok(stepsFor(view).some((s) => s.kind === "cancelled"));
  assert.ok(stepsFor(view).some((s) => s.kind === "pricing"));
  const pendingKg = serviceResults(view.orders).find((g) => g.key === "7701-kg" && g.basis === "pending")!;
  const hints = stepsFor({ ...view, orders: pendingKg.pendingOrders });
  assert.deepEqual(
    hints.map((h) => h.kind),
    ["estimate", "cancelled"],
  );
  assert.equal(hints[0].rate?.unit, "piece");
  assert.equal(hints[0].rate?.name, "Shorts");
  const estimated = view.orders.find((o) => o.id === 7701)!;
  assert.equal(estimated.lines[0].name, "Lavage historique");
  assert.equal(estimated.lines[0].quantity, 2);
  assert.equal(totals(estimated.lines).margin, 899.5);
  assert.equal(marginBasis(estimated), "estimated");
  assert.equal(marginBasis(view.orders.find((o) => o.id === 7702)!), "pending");
  assert.equal(marginBasis(view.orders.find((o) => o.id === 7704)!), "pending");
  await call("owner", write, 200, { ...save, changes: [piece] });
  const full = (await july()).orders.find((o) => o.id === 7702)!;
  assert.equal(totals(full.lines).cost, 950.63);
  assert.deepEqual(marginSteps([full], new Map()), []);
  const sharedCycle = {
    ...mixed,
    issues: ["charges" as const],
    cycles: mixed.cycles.map((c) => ({ ...c, issue: "charges" as const })),
  };
  assert.deepEqual(
    marginSteps([sharedCycle, { ...sharedCycle, id: 9999 }], new Map()).map((s) => s.cycleId),
    [cycle],
  );
  assert.deepEqual(
    marginSteps([{ ...full, issues: ["cycle", "pending"] }], new Map()).map((s) => s.kind),
    ["pending"],
  );
  assert.equal(marginBasis((await query("owner", { month: "2025-08" })).orders[0]), "pending");
  await call("owner", write, 200, { ...save, changes: [{ ...kg, revision: 1, manual: null }] });
  assert.equal(marginBasis((await july()).orders.find((o) => o.id === 7701)!), "pending");
  assert.equal((await pg.query("SELECT * FROM margin_unit_cost_events WHERE actor='owner'")).rows.length, 3);
  const ref = {
    ...estimated,
    cycles: mixed.cycles,
    lines: [{ ...estimated.lines[0], cost: 800, estimate: undefined }],
  };
  const ref2 = { ...ref, id: 7730, lines: [{ ...ref.lines[0], quantity: 3, cost: 700 }] };
  const hist = { ...old.orders.find((o) => o.id === 7701)!, issues: ["cycle" as const] };
  const simulated = estimateMonth([ref, ref2, hist, mixed, voided], [], "2026-12-09");
  assert.equal(simulated.orders[2].lines[0].estimate?.unitCost, 300);
  assert.equal(simulated.orders[2].lines[0].estimate?.samples, 2);
  assert.equal(simulated.orders[2].lines[0].cost, 600);
  assert.equal(marginBasis(simulated.orders[0]), "actual");
  assert.equal(marginBasis({ ...ref, provisional: true }), "estimated");
  assert.equal(serviceResults(simulated.orders.slice(0, 3)).length, 2);
  assert.equal(
    estimateMonth([{ ...hist, issues: ["approval"], cycles: mixed.cycles }], [kg], "2026-12-09").orders[0].lines[0]
      .cost,
    null,
  );
  await call("owner", write, 200, { ...save, month: "2026-10" });
  const member = (await query("owner", { month: "2026-10" })).orders.find((o) => o.id === 7003)!;
  assert.equal(member.lines[0].membership, 5000);
  assert.equal(member.lines[0].cost, 1501.25);
  assert.equal(member.lines[0].direct, 0);
  const before = await pg.query("SELECT count(*) AS n FROM inventory_movements");
  await pg.exec(`INSERT INTO production_cycles(id,site_id,machine_id,stage,status,total_weight_kg,capacity_kg,completed_at)
    VALUES (9600,10,201,'washing','completed',5,10,'2026-10-16 10:00:00');
    INSERT INTO production_cycle_orders(cycle_id,order_id,weight_kg) VALUES(9600,7003,5);`);
  const octoberOrder = async () => (await query("owner", { month: "2026-10" })).orders.find((o) => o.id === 7003)!;
  assert.equal(marginBasis(await octoberOrder()), "pending");
  await pg.exec(`INSERT INTO cycle_dose_events(site_id,cycle_id,revision,kind,actor,snapshot)
    VALUES (10,9600,1,'approve','owner','{"total":"1950","costs":{"power":1950,"water":0,"labor":0,"packaging":0,"overhead":0},"productCost":"0"}')`);
  const verified = await octoberOrder();
  assert.equal(marginBasis(verified), "actual");
  assert.equal(verified.lines[0].cost, 1950);
  assert.equal(verified.cycles[0].expenses?.power, 1950);
  const context = path + "/context";
  for (const role of ["operator", "custom"]) await call(role, context, 403);
  await call("owner", context, 400, undefined, 10, { cycle });
  await call("owner", context, 400, undefined, 10, { site: 11 });
  const history = await call("manager", context, 200, undefined, 10, { month: "2026-11" });
  assert.deepEqual(history.branches, []);
  assert.equal(history.history.length, 5);
  for (const point of history.history) {
    assert.deepEqual(point, marginPoint(point.month, (await query("manager", { month: point.month })).orders));
  }
  const comparison = await call("owner", context, 200, undefined, 10, { month: "2026-11" });
  assert.deepEqual(comparison.history, history.history);
  assert.deepEqual(
    comparison.branches.map((b: any) => b.id),
    [11],
  );
  const reverse = await call("owner", context, 200, undefined, 11, { month: "2026-10" });
  assert.equal(reverse.branches[0].id, 10);
  assert.equal(reverse.branches[0].value.margin, history.history[4].actual);
  assert.ok(comparison.branches.every((b: any) => b.id !== 10 && !b.orders));

  assert.equal(verified.lines[0].estimate, undefined);
  assert.equal(totals(verified.lines).margin, 3050);
  assert.deepEqual((await pg.query("SELECT count(*) AS n FROM inventory_movements")).rows, before.rows);
  console.log(
    "Historical margins: same organisation, manual rates, auto estimates, real cycle replacement, access and revisions passed",
  );
  // A second step must not count either the membership or the sold weight twice.
  await pg.exec(`INSERT INTO production_cycles(id,site_id,machine_id,stage,status,total_weight_kg,capacity_kg,completed_at)
 VALUES(9500,10,201,'drying','completed',5,10,'2026-12-01 07:00:00');
 INSERT INTO production_cycle_orders(cycle_id,order_id,weight_kg) VALUES(9500,7001,5);
 INSERT INTO cycle_dose_events(site_id,cycle_id,revision,kind,actor,snapshot)
 VALUES(10,9500,1,'approve','owner','{"total":"550","costs":{"water":0,"power":550,"labor":0,"packaging":0,"overhead":0},"productCost":"0"}')`);
  const next = (await query("owner", { month: "2026-12" })).orders.find((o) => o.id === 7001)!;
  assert.equal(totals(next.lines).cost, 4500);
  assert.equal(totals(next.lines).revenue, 6800);
  assert.equal(next.lines[0].quantity, 5);
  assert.equal(
    (await query()).orders.some((o) => o.id === 7001),
    false,
  );
  await pg.exec("UPDATE customer_subscriptions SET status='cancelled' WHERE id=7001");
  const removed = (await query("owner", { cycle })).orders.find((o) => o.id === 7001)!;
  assert.equal(totals(removed.lines).membership, 0);
  assert.equal(totals(removed.lines).direct, 1800);
  await pg.exec(`UPDATE production_cycles SET status='running' WHERE id=${cycle}`);
  assert.ok((await query("manager", { cycle })).orders.every((o) => o.issues.includes("inProgress")));
  const use: Use = {
    id: 1,
    subscription: 1,
    orderId: 1,
    at: 2,
    name: "Illimitée",
    status: "active",
    orderStatus: "ready",
    kg: 5,
    pieces: 0,
    covered: 4000,
    kgLimit: null,
    pieceLimit: null,
    orderLimit: null,
    activation: 0,
    expires: "2027-03-01",
  };
  const payments: Payment[] = [
    { subscription: 1, at: 1, amount: "8000", status: "completed" },
    { subscription: 1, at: 4, amount: "2500", status: "advance_applied" },
    { subscription: 1, at: 6, amount: "5500", status: "renewal_completed" },
    { subscription: 1, at: 7, amount: "2000", status: "advance_available" },
  ];
  const uses = [use, { ...use, orderId: 2, at: 3, covered: 12000 }, { ...use, orderId: 3, at: 8 }];
  const shares = membershipShares(uses, payments, "2026-12-26");
  assert.deepEqual(
    [...shares.values()].map((s) => [s.amount, s.provisional]),
    [
      [2000, false],
      [6000, false],
      [8000, true],
    ],
  );
  const quotas = membershipShares(
    uses.map((u) => ({ ...u, kgLimit: 8 })),
    payments,
    "2026-12-26",
  );
  assert.deepEqual(
    [...quotas.values()].map((s) => s.amount),
    [4000, 4000, 5000],
  );
  assert.equal(membershipShares([use], [], "2026-12-26").get(1)!.unknown, true);
  const legacy = orderMargin(
    {
      id: 2,
      number: 2,
      reference: null,
      date: "2026-12-02",
      status: "ready",
      total: "8500",
      transport: 1000,
      discount: 0,
      intake: null,
      items: [{ serviceId: 4, name: "Lot", quantity: "2", unit: "kg", price: "1500" }],
    },
    [],
    undefined,
  );
  assert.equal(legacy.lines[0].direct, 7500);
  assert.equal(serviceResults([legacy])[0].result, null);
  console.log(
    "Production margins: rights, month, allocation, discounts, transport, mixed services, renewals, cancellations and missing costs passed",
  );
}
