import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import express from "express";
import { readTreasury, registerSiteTreasuryRoutes } from "./site-treasury";

test("treasury opening, contributions, transfers and allocation preserve site balances", async () => {
  const db = new PGlite();
  const app = express();
  app.use(express.json());
  registerSiteTreasuryRoutes(app, {
    db,
    auth: (req, res, next) => {if (req.get("x-fixture-role")) next(); else res.sendStatus(401);},
    siteIds: () => [1, 2, 3],
    organisationId: () => 10,
    actor: () => "fixture",
    role: async (req, siteId) => siteId === 2 ? "operator" : req.get("x-fixture-role") ?? null,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await db.exec(`
      CREATE TABLE sites(id integer PRIMARY KEY, organisation_id integer);
      CREATE TABLE orders(id integer PRIMARY KEY, site_id integer, status text);
      CREATE TABLE payments(id integer PRIMARY KEY, order_id integer, date timestamp, amount numeric(18,6), method text);
      CREATE TABLE expenditures(id integer PRIMARY KEY,site_id integer, date timestamp, amount numeric(10,2), description text);
      CREATE TABLE credit_transactions(id integer, site_id integer, organisation_id integer, payment_id integer, created_at timestamp, amount numeric(12,2), type text, reason text);
      CREATE TABLE customers(id integer PRIMARY KEY, site_id integer);
      CREATE TABLE customer_subscriptions(id integer PRIMARY KEY, customer_id integer, organisation_id integer);
      CREATE TABLE membership_subscription_payments(id integer, subscription_id integer, organisation_id integer, payment_date timestamp, amount numeric(12,2), payment_method text, status text);

      INSERT INTO sites VALUES(1,10),(2,10),(3,80);
      INSERT INTO orders VALUES(1,1,'delivered'),(2,1,'cancelled'),(3,3,'delivered');
      INSERT INTO payments VALUES
        (1,1,'2024-01-02',150000,'Cash'),
        (2,1,'2024-01-02',75000,'Bank Transfer'),
        (3,1,'2024-01-02',25000,'MTN Mobile Money'),
        (4,1,'2024-01-02',10000,'Paystack'),
        (5,1,'2024-01-02',9000,'Client Credit'),
        (6,1,'2023-12-31 22:59:59',50000,'Cash'),
        (7,2,'2024-01-02',130000,'Cash'),
        (8,3,'2024-01-02',140000,'Cash'),
        (9,1,'2090-12-12',20000,'Cash');
      INSERT INTO expenditures VALUES(1,1,'2024-01-03',35000,'Produits'),(2,3,'2024-01-04',40000,'Autre pressing');
      INSERT INTO credit_transactions VALUES
        (1,1,10,1,'2024-01-04',5000,'credit','overpayment'),(2,1,10,NULL,'2024-01-02',50000,'credit','compensation');
      INSERT INTO customers VALUES(1,1),(3,3);
      INSERT INTO customer_subscriptions VALUES(1,1,10),(3,3,80);
      INSERT INTO membership_subscription_payments VALUES
        (1,1,10,'2024-01-02',50000,'Orange Money','advance_applied'),
        (2,1,10,'2024-01-02',9000,'Cash','pending'),
        (3,3,80,'2024-01-02',17000,'Cash','completed');
    `);
    const migration = await readFile("migrations/20261216_site_treasury.sql", "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const url = `http://127.0.0.1:${address.port}/api/reports/treasury`;
    const request = (fragment: string, method = "GET", input?: object, role = "owner") => fetch(url + fragment, {
      method, body: JSON.stringify(input),
      headers: {"content-type": "application/json", "x-fixture-role": role, "x-client-timezone": "Africa/Douala"},
    });
    const opening = {openedAt:"2024-01-01T00:00:00+01:00",currency:"XAF",cash:"500000",bank:"400000",mobile:"50000"};
    assert.equal((await request("/1", "GET", undefined, "")).status, 401);
    assert.equal((await request("/2")).status, 403);
    assert.equal((await request("/4")).status, 403);
    assert.equal(await (await request("/1")).json(), null);
    assert.equal((await request("/3", "PUT", opening)).status, 403);
    assert.equal((await request("/1", "PUT", {...opening, cash:"-1"})).status, 400);
    assert.equal((await request("/1", "PUT", opening)).status, 201);
    assert.equal((await request("/1", "PUT", opening)).status, 204);
    assert.equal((await request("/1", "PUT", {...opening, bank:"450000"})).status, 409);

    const first = await readTreasury(db, 1, 10, 0, "all");
    assert(first);
    assert.deepEqual(Object.fromEntries(Object.entries(first.accounts).map(([key, value]) => [key, Number(value.balance)])),
      {cash:655000,bank:475000,mobile:125000});
    assert.equal(Number(first.balance), 1255000);
    assert.deepEqual(first.unallocated, {count:2,net:"-25000.000000"});
    assert.equal(await readTreasury(db, 1, 80, 0, "all"), null);

    const transfer = {kind:"transfer",debit:"cash",credit:"bank",amount:"300000",occurredAt:"2024-01-05T10:00:00Z",reference:"DEP-01"};
    const movement = "/1/movements/963c387a-eff0-4137-a0eb-1495047a90ae";
    assert.equal((await request(movement, "PUT", {...transfer,credit:"cash"})).status, 400);
    assert.equal((await request(movement, "PUT", {...transfer,occurredAt:"2023-12-31T22:00:00Z"})).status, 400);
    const retries = await Promise.all([request(movement, "PUT", transfer), request(movement, "PUT", transfer)]);
    assert.deepEqual(retries.map(r => r.status).sort(), [201,204]);
    assert.equal((await request(movement, "PUT", {...transfer,amount:"300001"})).status, 409);

    const afterTransfer = await readTreasury(db, 1, 10, 0, "all");
    assert(afterTransfer);
    assert.equal(afterTransfer.balance, first.balance);
    assert.equal(Number(afterTransfer.accounts.cash.balance), 355000);
    assert.equal(Number(afterTransfer.accounts.bank.balance), 775000);
    assert.equal(afterTransfer.entries.filter(e => e.kind === "transfer").length, 1);

    assert.equal((await request("/1/movements/0fa55192-064f-4deb-a961-8b7fc01edc8e", "PUT", {
      kind:"contribution",credit:"bank",amount:"200000",occurredAt:"2024-01-06T10:00:00Z",
    })).status, 201);
    assert.equal((await request("/1/allocation", "PUT", {source:"expense",sourceId:2,account:"cash"})).status, 404);
    assert.equal((await request("/1/allocation", "PUT", {source:"expense",sourceId:1,account:"cash"})).status, 204);
    assert.equal((await request("/1/allocation", "PUT", {source:"expense",sourceId:1,account:"mobile"})).status, 204);
    const final = await readTreasury(db, 1, 10, 0, "unallocated");
    assert(final);
    assert.equal(Number(final.balance), 1420000);
    assert.equal(Number(final.accounts.mobile.balance), 90000);
    assert.deepEqual(final.entries.map(e => [e.source, e.sourceId]), [["order_payment",4]]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.close();
  }
});
