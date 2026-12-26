import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { membershipShares, orderMargin, type Use, type Payment } from "./margin-allocation";
import { serviceResults, totals, type MarginReport } from "@shared/production-margins";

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
