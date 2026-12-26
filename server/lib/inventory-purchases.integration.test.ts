import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { customTeamRoute } from "./team-access-policy";
import { purchasePlanning, linkedPurchaseExpenses, registerPurchaseRoutes } from "./inventory-purchases";
import { awaiting, debt } from "@shared/inventory-purchases";
import { readTreasury } from "./site-treasury";
import { treasuryHistoryQuery } from "@shared/site-treasury";
import express from "express";
import { once } from "node:events";

test("site purchases: permissions, partial delivery, supplier debt, accounts, atomicity and retries", async () => {
  const db = new PGlite();
  const app = express();
  app.use(express.json());
  registerPurchaseRoutes(app, {
    db,
    transaction: (fn) => db.transaction(fn),
    auth: (req: any, res, next) => {
      Object.assign(req, {
        siteScope: [1],
        organisationId: 10,
        siteId: 1,
        session: { userId: "A" },
        saas: { activeSiteIds: req.get("role") === "old" ? [] : [1] },
      });
      if (["custom", "read", "stock"].includes(req.get("role"))) {
        req.customTeamSite = 1;
        req.teamProfile = {
          title: "Test",
          permissions: {
            inventory: "write",
            purchases: req.get("role") === "read" ? "read" : req.get("role") === "stock" ? "none" : "write",
          },
        };
      }
      next();
    },
    role: async (req) => (req.get("role") === "old" ? "owner" : (req.get("role") ?? "owner")),
    reports: async () => true,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await db.exec(`
 CREATE TABLE sites(id int primary key,organisation_id int);INSERT INTO sites VALUES(1,10),(2,20);
 CREATE TABLE users(id text,first_name text,last_name text);INSERT INTO users VALUES('A','Alex','K');
 CREATE TABLE employees(id serial,site_id int,auth_user_id text,name text);
 CREATE TABLE inventory_products(id serial primary key,site_id int,organisation_id int,name text,unit text,current_quantity numeric(14,6),unit_cost numeric(14,6),is_active boolean default true,reorder_level numeric,category text,updated_at timestamp);
 CREATE TABLE inventory_movements(id serial primary key,site_id int,organisation_id int,product_id int,quantity numeric,unit_cost numeric,stock_unit text,input_unit text,input_quantity numeric,notes text,movement_type text,created_by_user_id text,created_at timestamp);
 CREATE TABLE expenditures(id serial primary key,site_id int,amount numeric(10,2),category text,description text,date timestamp);
 CREATE TABLE orders(id int,site_id int,status text);
 CREATE TABLE payments(id int,order_id int,amount numeric,date timestamp,method text);
 CREATE TABLE credit_transactions(site_id int,organisation_id int,payment_id int,id int,created_at timestamp,amount numeric,type text,reason text);
 CREATE TABLE customers(id int,site_id int);
 CREATE TABLE customer_subscriptions(id int,customer_id int,organisation_id int);
 CREATE TABLE membership_subscription_payments(id int,subscription_id int,organisation_id int,payment_date timestamp,amount numeric,payment_method text,status text);
 INSERT INTO inventory_products(site_id,organisation_id,name,unit,current_quantity,unit_cost) VALUES(1,10,'Lavage','l',2,1000),(2,20,'Other site','l',10,5);
 `);
    for (const f of ["20261216_site_treasury", "20261217_site_treasury_loans", "20261227_inventory_purchases"]) {
      const sql = await readFile("migrations/" + f + ".sql", "utf8");
      await db.exec(sql);
      await db.exec(sql);
    }
    await db.exec(
      "insert into site_treasury_books values(1,now()-interval '1 day','Africa/Douala','XAF',1000,20000,0,'A',now())",
    );
    const addr = server.address();
    assert(addr && typeof addr === "object");
    const path = "/api/inventory/purchases/1";
    const call = async (action?: object, role = "owner", requestId = randomUUID(), url = path) => {
      const response = await fetch("http://127.0.0.1:" + addr.port + url, {
        method: action ? "POST" : "GET",
        headers: { "content-type": "application/json", role },
        body: action ? JSON.stringify({ requestId, action }) : undefined,
      });
      const data = await response.json();
      return { status: response.status, data };
    };
    const profile = { title: "Achats", permissions: { inventory: "write", purchases: "write" } };
    assert(customTeamRoute(profile, "GET", path, {}));
    assert(!customTeamRoute(profile, "POST", path, { action: { kind: "pay" } }));
    assert(!customTeamRoute(profile, "POST", path, { action: { kind: "receive", payment: {} } }));
    assert.equal((await call(undefined, "operator")).status, 403);
    assert.equal((await call(undefined, "stock")).status, 403);
    assert.equal((await call(undefined, "owner", randomUUID(), path + "0")).status, 403);
    const vendor = { kind: "supplier", name: "Clean", address: "Douala", phone: "", rates: [] };
    for (const role of ["operator", "read", "old"]) assert.equal((await call(vendor, role)).status, 403);
    assert.equal((await call(vendor, "custom")).data.id, 1);
    const product = {
      kind: "product",
      supplierId: 1,
      name: "Cintres",
      unit: "piece",
      threshold: 5,
      price: 100,
      category: "",
    };
    assert.equal((await call(product, "manager")).data.id, 3);
    assert.equal((await call(product)).data.code, "DUPLICATE_PRODUCT");
    assert.equal((await call({ ...product, name: "Savon", unit: "kg", category: "Lavage" })).status, 200);
    assert.equal((await call({ kind: "category", previous: "Lavage", name: "Lessive" })).status, 200);
    const line = { productId: 1, unit: "l", quantity: 2, price: 1500 };
    const submit = {
      kind: "submit",
      supplierId: 1,
      dueOn: "2027-01-01",
      creditDays: 7,
      currency: "XAF",
      lines: [line],
    };
    assert.equal((await call({ ...submit, lines: [{ ...line, productId: 2 }] })).status, 409);
    assert.equal((await call(submit, "custom")).data.id, 1);
    const approve = { kind: "approve", id: 1, revision: 1 };
    assert.equal((await call(approve, "manager")).status, 403);
    assert.equal((await call(approve)).status, 200);
    const receipt = {
      kind: "receive",
      id: 1,
      revision: 2,
      lines: [
        { productId: 1, unit: "ml", quantity: 500 },
        { productId: 3, unit: "piece", quantity: 2, extraPrice: 100 },
      ],
      payment: { amount: 500, account: "bank" },
    };
    assert.equal((await call(receipt, "custom")).status, 403);
    assert.equal(
      (await call({ ...receipt, payment: { amount: 500, account: "mobile" } })).data.code,
      "INSUFFICIENT_FUNDS",
    );
    const rows = async (sql: string) => (await db.query(sql)).rows as any[];
    assert.equal((await rows("SELECT * FROM inventory_movements")).length, 0);
    assert.equal((await rows("SELECT * FROM expenditures")).length, 0);
    const token = randomUUID();
    for (let i = 0; i < 2; i++) assert.equal((await call(receipt, "owner", token)).status, 200);
    assert.equal((await call(receipt)).status, 409);
    const o = (await call()).data.orders[0];
    assert(awaiting(o));
    assert.equal(debt(o), 450);
    assert.equal(o.lines.length, 1);
    const forecast = await purchasePlanning(db, 1);
    assert.equal(forecast?.pending.get(1), 1.5);
    assert.equal(forecast?.pending.has(3), false);
    assert.equal(o.events[2].lines[0].inputQuantity, 500);
    assert.equal(o.events[2].lines[0].quantity, 0.5);
    assert.equal((await rows("SELECT * FROM inventory_movements")).length, 2);
    assert.equal((await rows("SELECT * FROM inventory_products WHERE id=1"))[0].unit_cost, "1100.000000");
    assert.equal((await rows("SELECT * FROM inventory_products WHERE id=3"))[0].category, null);
    assert.deepEqual((await call()).data.categories, ["Lessive"]);
    assert((await linkedPurchaseExpenses(db, [1])).has(1));
    const pay = { kind: "pay", id: 1, revision: 3, payment: { amount: 450, account: "cash" } };
    assert.equal((await call(pay, "manager")).status, 403);
    assert.equal((await call(pay)).status, 200);
    assert.equal((await call(pay)).status, 409);
    const report = await readTreasury(db, 1, 10, treasuryHistoryQuery.parse({}));
    assert(report);
    assert.equal(+report.accounts.bank.balance, 19500);
    assert.equal(+report.accounts.cash.balance, 550);
    const finish = { kind: "receive", id: 1, revision: 4, lines: [{ productId: 1, unit: "l", quantity: 2 }] };
    assert.equal((await call(finish)).status, 409);
    finish.lines[0].quantity = 1.5;
    assert.equal((await call(finish, "custom")).status, 200);
    const done = (await call()).data.orders[0];
    assert(!awaiting(done));
    assert.equal((await purchasePlanning(db, 1))?.pending.size, 0);
    assert.equal(debt(done), 2250);
    assert.equal((await rows("SELECT * FROM inventory_products WHERE id=3"))[0].current_quantity, "2.000000");
    assert.equal((await call(submit)).status, 200);
    assert.equal((await call({ kind: "reject", id: 2, revision: 1, reason: "Erreur" })).status, 200);
    assert.equal((await call({ ...finish, id: 2, revision: 2 })).status, 409);
  } finally {
    server.close();
    await db.close();
  }
});
