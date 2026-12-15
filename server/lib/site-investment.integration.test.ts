import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import express, { type RequestHandler } from "express";
import { readInvestment, registerSiteInvestmentRoutes } from "./site-investment";

test("startup costs and the cash ledger produce a site-scoped payback report", async () => {
  const pg = new PGlite();
  const app = express();
  app.use(express.json());
  const auth: RequestHandler = (req, res, next) => {
    if (req.get("x-fixture-role")) next();
    else res.sendStatus(401);
  };
  registerSiteInvestmentRoutes(app, {
    db: pg, auth, siteIds: () => [1, 2, 3], organisationId: () => 10,
    role: async (req, site) => site === 2 ? "operator" : req.get("x-fixture-role") ?? null,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await pg.exec(`
      CREATE TABLE sites(id integer PRIMARY KEY, organisation_id integer);
      CREATE TABLE orders(id integer PRIMARY KEY, site_id integer, status text);
      CREATE TABLE payments(id integer PRIMARY KEY, order_id integer, date timestamp, amount numeric(18,6), method text);
      CREATE TABLE expenditures(id integer PRIMARY KEY, site_id integer, date timestamp, amount numeric(10,2), description text, category text);
      CREATE TABLE credit_transactions(site_id integer, organisation_id integer, payment_id integer, created_at timestamp, amount numeric(12,2), type text, reason text);
      CREATE TABLE customers(id integer PRIMARY KEY, site_id integer);
      CREATE TABLE customer_subscriptions(id integer PRIMARY KEY, customer_id integer, organisation_id integer);
      CREATE TABLE membership_subscription_payments(subscription_id integer, organisation_id integer, payment_date timestamp, amount numeric(12,2), payment_method text, status text);
      INSERT INTO sites VALUES (1,10),(2,10),(3,90);
      INSERT INTO orders VALUES (1,1,'received'),(2,1,'cancelled'),(3,3,'delivered');
      INSERT INTO payments VALUES
        (1,1,'2025-12-31 23:15',650000,'Cash'),(2,1,'2026-02-01',700000,'Cash'),(3,1,'2026-03-01',700000,'Cash'),
        (4,1,'2026-04-03',400000,'Cash'),(5,1,'2026-04-03',123000,'Client Credit'),
        (6,1,'2025-12-31 22:59',9999,'Cash'),(7,2,'2026-01-01',8888,'Cash'),(8,3,'2026-01-01',7777,'Cash'),
        (9,1,'2026-04-28',6666,'Cash');
      INSERT INTO expenditures VALUES (1,1,'2026-01-05',1200000,'Machine','equipment'),
        (2,1,'2026-01-10',550000,'Charges janvier','rent'),(3,1,'2026-02-10',550000,'Charges février','rent'),
        (4,1,'2026-03-10',550000,'Charges mars','rent'),(5,1,'2026-04-10',500000,'Charges avril','rent'),
        (6,3,'2026-02-10',99000,'Autre entreprise','rent');
      INSERT INTO credit_transactions VALUES (1,10,1,'2026-02-02',10000,'credit','overpayment'),
        (1,10,NULL,'2026-01-01',99000,'credit','compensation'),(3,90,NULL,'2026-01-01',99000,'credit','overpayment');
      INSERT INTO customers VALUES (1,1),(2,3);
      INSERT INTO customer_subscriptions VALUES(1,1,10),(2,2,90);
      INSERT INTO membership_subscription_payments VALUES (1,10,'2026-01-15',40000,'Cash','advance_applied'),
        (1,10,'2026-01-15',99000,'Cash','pending'),(2,90,'2026-01-15',99000,'Cash','completed');
    `);
    const sql = await readFile("migrations/20261215_site_investment.sql", "utf8");
    await pg.exec(sql);
    await pg.exec(sql);
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Missing server port");
    const base = `http://127.0.0.1:${address.port}/api/reports/investment`;
    const request = (path: string, method = "GET", body?: object, role = "manager") => fetch(base + path, {
      method, body: JSON.stringify(body),
      headers: {"content-type": "application/json", "x-fixture-role": role, "x-client-timezone": "Africa/Douala"},
    });
    assert.equal((await request("/1", "GET", undefined, "")).status, 401);
    assert.equal((await request("/2")).status, 403);
    assert.equal(await (await request("/1")).json(), null);
    assert.equal((await request("/3", "PUT", {startedOn:"2026-01-01"})).status, 403);
    assert.equal((await request("/1", "PUT", {startedOn:"2026-02-30"})).status, 400);
    assert.equal((await request("/1", "PUT", {startedOn:"2026-01-01"})).status, 204);
    const linked = "/1/costs/c2b5142e-d0d9-4d22-b796-4eae236013c0";
    const manual = "/1/costs/b599bda8-30b8-48d4-bd00-0e65dcea72ce";
    const expiry = "/1/costs/2e97ea43-58b5-4393-8c0e-29c40231dcb3";
    const equipment = {source:"expense",category:"equipment",label:"Laveuse",expenseId:1};
    assert.equal((await request(linked, "PUT", {...equipment, expenseId:6})).status, 400);
    assert.equal((await request(linked, "PUT", equipment)).status, 204);
    assert.equal((await request(linked, "PUT", equipment)).status, 204);
    assert.equal((await request(expiry, "PUT", equipment)).status, 409);
    assert.equal((await request(manual, "PUT", {source:"manual",category:"premises",label:"Travaux",amount:"800000.000001",paidOn:"2025-11-01",documentReference:"INV-01"})).status, 204);
    assert.deepEqual(await (await request("/1/expenses?search=Machine")).json(), []);
    const now = new Date("2026-04-12T10:00:00.000Z");
    const report = await readInvestment(pg, 1, 10, now);
    assert(report);
    assert.equal(report.invested, 2000000.000001);
    assert.equal(report.costs.find(c => c.label === "Travaux")?.documentReference, "INV-01");
    assert.deepEqual(report.months.map(({receipts, expenses, partial}) => [receipts, expenses, partial]), [
      [700000,550000,false],[700000,550000,false],[700000,550000,false],[400000,500000,true],
    ]);
    assert.equal(report.recovered, 350000);
    assert.equal(report.remaining, 1650000.000001);
    assert.deepEqual(report.projection, {monthlyAverage:150000,monthsLeft:12});
    assert.equal(await readInvestment(pg, 1, 90, now), null);

    await pg.exec("UPDATE payments SET amount=2300000 WHERE id=3");
    const recovered = await readInvestment(pg, 1, 10, now);
    assert.equal(recovered?.recoveredMonth, null);
    await pg.exec("UPDATE payments SET amount=2500000 WHERE id=3");
    assert.equal((await readInvestment(pg, 1, 10, now))?.recoveredMonth, "2026-03");
    assert.equal((await request(linked, "DELETE")).status, 204);
    const unlinked = await readInvestment(pg, 1, 10, now);
    assert.equal(unlinked?.invested, 800000.000001);
    assert.equal(unlinked?.months[0].expenses, 1750000);
    assert.equal((await request("/1", "PUT", {startedOn:"2026-01-10"})).status, 204);
    assert.equal((await readInvestment(pg, 1, 10, now))?.projection, null);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pg.close();
  }
});
