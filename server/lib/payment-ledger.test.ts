import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ledgerCsv, ledgerFilters, ledgerPage, ledgerPeriod, ledgerQuery } from "./payment-ledger";
import { financialTimeZone } from "./financial-time-zone";
import type { PoolClient } from "pg";

const routes = readFileSync("server/routes.ts", "utf8");
const page = readFileSync("client/src/pages/payments.tsx", "utf8");
assert.ok(routes.includes('app.get("/api/payments/ledger", isAuthenticated'));
assert.ok(routes.includes("!managerOrOwner && !req.customTeamSite"));
assert.ok(page.includes('data-testid="payment-ledger-redesign"'));
assert.ok(page.includes('current_payment_status'));

// Execute the production query on synthetic data. An unpaid earlier order and
// multiple payments must not change the site's order numbering.
const { PGlite } = await import("@electric-sql/pglite");
const ledgerDb = new PGlite();
try {
  await ledgerDb.exec(`
    CREATE TABLE orders (id int, site_id int, customer_id int, created_at timestamptz, payment_status text, order_reference varchar(32), status text NOT NULL DEFAULT 'received', entry_date timestamp, intake jsonb);
    CREATE TABLE payments (id int, order_id int, amount numeric, method text, reference text, date timestamp, collected_by_employee_id int, is_advance boolean DEFAULT false);
    CREATE TABLE customers (id int, name text, phone text);
    CREATE TABLE sites (id int, name text);
    CREATE TABLE employees (id int, name text, user_id text);
    INSERT INTO customers VALUES (1,'QA client','');
    INSERT INTO sites VALUES (1,'QA site'),(2,'Other site');
    INSERT INTO employees VALUES (1,'QA employee','qa-user');
    INSERT INTO orders VALUES
      (10,1,1,'2026-10-01','unpaid',NULL),
      (50,1,1,'2026-10-02','paid',NULL),
      (51,1,1,'2026-10-03','paid',NULL),
      (99,2,1,'2026-10-01','paid',NULL);
    INSERT INTO payments VALUES
      (1,50,500,'Cash',NULL,'2026-10-10',1),
      (2,50,1500,'Bank Transfer',NULL,'2026-10-20',1),
      (3,51,100,'Cash',NULL,'2026-11-01',1),
      (4,99,999,'Cash',NULL,'2026-10-20',1);
  `);

  const db = ledgerDb as unknown as PoolClient;
  const october = { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" };
  const query = async (filter: ReturnType<typeof ledgerQuery>, page = 1) => {
    const { text, values } = ledgerPage(filter, page);
    return (await ledgerDb.query<any>(text, values)).rows[0];
  };
  const noExclusions = { cancelledAmount: 0, cancelledCount: 0, creditAmount: 0, creditCount: 0 };
  const both = await query(ledgerQuery([1], null, october, {}));
  assert.deepEqual(both.payments.map((row: any) => row.orderNumber), ["2", "2"]);
  assert.deepEqual(both.payments.map((row: any) => row.orderId), [50, 50]);
  assert.deepEqual(both.totals, { ...noExclusions, count: 2, amount: 2000, revenue: 2000, byMethod: { Cash: 500, "Bank Transfer": 1500 } });
  const filtered = await query(ledgerQuery([1], "qa-user", october, { method: "Bank Transfer" }));
  assert.equal(filtered.totals.count, 1);
  assert.equal(filtered.payments[0].orderNumber, "2");
  assert.equal((await query(ledgerQuery([1], "other", october, {}))).totals.count, 0);
  assert.deepEqual((await query(ledgerQuery([], null, october, {}))).totals, {
    ...noExclusions, count: 0, amount: 0, revenue: 0, byMethod: {},
  });
  const later = await query(ledgerQuery([1], null, { ...october, from: "2026-11-01", to: "2026-11-30" }, {}));
  assert.equal(later.payments[0].orderNumber, "3");
  await ledgerDb.exec("UPDATE orders SET order_reference='LP-26-7K4M9AA' WHERE id=50");
  const coded = await query(ledgerQuery([1], null, october, { search: "lp-26-7k4m9aa" }));
  assert.equal(coded.totals.count, 2);
  assert.ok(coded.payments.every((row: any) => row.orderNumber === "LP-26-7K4M9AA" && Number(row.legacyOrderNumber) === 2 && row.orderId === 50));
  const otherSite = await query(ledgerQuery([2], null, october, {}));
  assert.deepEqual(otherSite.payments.map((row: any) => row.orderId), [99]);

  assert.equal(ledgerFilters.safeParse({ from: "2026-02-29" }).success, false);
  assert.equal(ledgerFilters.safeParse({ page: 0 }).success, false);
  await ledgerDb.exec(`CREATE TABLE site_treasury_books(site_id int, reporting_timezone text);
    INSERT INTO site_treasury_books VALUES (1, 'Africa/Douala'), (2, 'Europe/Paris');
    SET TIME ZONE 'America/New_York';
    INSERT INTO payments VALUES
      (5,50,100,'Cash','=1+1','2026-12-17 23:30',1),
      (6,50,300,'Cash',NULL,'2026-12-18 23:30',1);`);
  const zone = await financialTimeZone(db, [1], "Europe/Paris");
  assert.equal(zone, "Africa/Douala");
  assert.equal(await financialTimeZone(db, [1,2], "Asia/Tokyo"), "Asia/Tokyo");
  assert.equal(await financialTimeZone(db, [3], "invalid"), "UTC");
  const period = ledgerPeriod({}, zone, new Date("2026-11-30T23:30Z"));
  assert.equal(period.from, "2026-12-01");
  assert.equal(period.to, period.from);
  const day = { timeZone: zone, from: "2026-12-18", to: "2026-12-18" };
  const douala = ledgerQuery([1], null, day, {});
  const local = await query(douala);
  assert.equal(local.totals.amount, 100);
  assert.equal(new Date(local.payments[0].date).toISOString(), "2026-12-17T23:30:00.000Z");
  const csv = async (filter: ReturnType<typeof ledgerQuery>, lang: "fr" | "en" | "pt" = "fr") => {
    let text = "";
    for await (const chunk of ledgerCsv(db, filter, zone, lang)) text += chunk;
    return text.trim().split("\r\n");
  };
  assert.match((await csv(douala))[1], /2026-12-18 00:30:00.*"'=1\+1"/);
  await ledgerDb.exec(`INSERT INTO payments VALUES
    (7,50,10,'Cash',NULL,'2026-12-17 23:00',1),
    (8,50,20,'Cash',NULL,'2026-12-18 22:59:59.999999',1),
    (9,50,40,'Cash',NULL,'2026-12-18 23:00',1);
    INSERT INTO payments SELECT 100+n,50,1,'Cash','ref-'||n,'2026-12-21 12:00',1 FROM generate_series(1,5010) n;`);
  assert.equal((await query(douala)).totals.amount, 130);
  const large = ledgerQuery([1], "qa-user", { ...day, from: "2026-12-21", to: "2026-12-21" }, {});
  const first = await query(large);
  const last = await query(large, 101);
  assert.deepEqual(first.totals, { ...noExclusions, count: 5010, amount: 5010, revenue: 5010, byMethod: { Cash: 5010 } });
  assert.deepEqual(last.totals, first.totals);
  assert.equal(first.payments.length, 50);
  assert.equal(last.payments.length, 10);
  assert.equal(first.payments[0].id, 5110);
  assert.equal(last.payments.at(-1).id, 101);
  const lines = await csv(large);
  assert.equal(lines.length, 5011);
  assert.equal(new Set(lines).size, 5011);
  // An already collected payment stays in the journal after cancellation,
  // even if the order was only partially paid. A pending request still counts.
  await ledgerDb.exec(`
    INSERT INTO orders VALUES
      (60,1,1,'2026-12-01','partial','CANCEL-60','cancelled'),
      (61,1,1,'2026-12-01','paid','PENDING-61','cancellation_requested');
    INSERT INTO payments VALUES
      (10,60,500,'Cash',NULL,'2026-12-01 08:00',1),
      (11,61,142550,'Cash',NULL,'2026-12-01 09:00',1),
      (12,99,5000,'Cash',NULL,'2026-12-01 10:00',1);
  `);
  const selection = ledgerQuery([1], "qa-user", period, {});
  const journal = await query(selection);
  assert.deepEqual(journal.totals, {
    ...noExclusions, count: 2, amount: 143050, cancelledCount: 1, cancelledAmount: 500,
    revenue: 142550, byMethod: { Cash: 143050 },
  });
  assert.deepEqual(journal.payments.map((p: any) => [p.paymentStatus, p.revenueCategory]),
    [["paid", "revenue"], ["partial", "cancelled"]]);
  const exported = await csv(selection);
  assert.match(exported[1], /"142550","Inclus dans le chiffre d’affaires","142550"$/);
  assert.match(exported[2], /"Partiel","QA employee","500","Commande annulée","0"$/);
  assert.match((await csv(selection, "en"))[2], /"Cancelled order","0"$/);
  assert.match((await csv(selection, "pt"))[2], /"Pedido cancelado","0"$/);

  // Credits on cancelled orders must not be subtracted twice.
  await ledgerDb.exec(`INSERT INTO payments VALUES
    (13,60,200,'Client Credit',NULL,'2026-12-01 11:00',1),
    (14,61,1000,'Client Credit',NULL,'2026-12-01 12:00',1);`);
  const mixed = await query(selection);
  assert.deepEqual(mixed.totals, {
    count: 4, amount: 144250, cancelledCount: 2, cancelledAmount: 700, creditCount: 1,
    creditAmount: 1000, revenue: 142550, byMethod: { Cash: 143050, "Client Credit": 1200 },
  });
  assert.match((await csv(selection))[1], /"1000","Avoir client","0"$/);
  const onlyCancelled = await query(ledgerQuery([1], null, period, { search: "CANCEL-60", method: "Cash" }));
  assert.deepEqual(onlyCancelled.totals, {
    ...noExclusions, count: 1, amount: 500, cancelledCount: 1, cancelledAmount: 500,
    revenue: 0, byMethod: { Cash: 500 },
  });
  assert.equal((await query(ledgerQuery([1], "other", period, {}))).totals.cancelledAmount, 0);

  // The only cancelled payment is on the last page, but affects all totals.
  await ledgerDb.exec("UPDATE payments SET order_id = 60 WHERE id = 101");
  const updated = await query(large);
  assert.equal(updated.totals.revenue, 5009);
  assert.equal(updated.totals.cancelledAmount, 1);
  assert.deepEqual(updated.totals, (await query(large, 101)).totals);
  await ledgerDb.exec(`UPDATE orders SET entry_date='2026-10-10' WHERE id=50;
    UPDATE payments SET is_advance=true WHERE id=1`);
  const historical = ledgerQuery([1], null, october, {});
  const legacyPayments = (await query(historical)).payments;
  assert.equal(legacyPayments.find((p:any)=>p.id===1).dateOnly,true);
  assert.equal(legacyPayments.find((p:any)=>p.id===2).dateOnly,false);
  const historyCsv = (await csv(historical)).join("\n");
  assert.match(historyCsv,/2026-10-10/);
  assert.doesNotMatch(historyCsv,/2026-10-10 01:00/);
  assert.match(historyCsv,/2026-10-20 01:00/);
  console.log("Payment ledger: scope, numbering, Douala, pagination, cancellations, credits and CSV passed");
} finally {
  await ledgerDb.close();
}
