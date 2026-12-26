import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as s from "../../shared/schema";

// Force all DB calls, including raw SQL, to use in-memory Postgres.
Object.assign(process.env, {
  DATABASE_URL: "postgresql://test:test@127.0.0.1:1/isolated",
  SAAS_BILLING_MODE: "disabled",
  SAAS_DEFERRED_ORGANISATION_IDS: "100",
  SESSION_SECRET: "isolated-xpresspro-test-fixture-only",
  XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED: "true",
  XPRESSPRO_STOREFRONT_ENABLED: "false"
});
const pg = new PGlite(), mem = drizzle(pg, { schema: s });
const { db, pool } = await import("../db");
for (const method of ["select", "selectDistinct", "insert", "update", "delete", "transaction", "execute"] as const) Object.assign(db, { [method]: mem[method].bind(mem) });
(pool as any).query = (sql: string, params: unknown[]) => pg.query(sql, params);
pool.connect = () => { throw Error("No network DB") };

try {
  for (const q of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(s))) await pg.exec(q);
  const { CURRENT_LEGAL_DOCUMENTS: l } = await import("./legal");
  const users = ["owner", "manager", "operator", "custom"];
  const stages = ["washing", "ready", "received", "ready"];
  await db.insert(s.users).values(users.map(id => ({ id, firstName:id+" prénom", userType: id === "owner" ? "owner" : "staff", organisationId: 100 })));
  await db.insert(s.organisations).values({ id: 100, ownerId: "owner", name: "Test" });
  await db.insert(s.sites).values({ id: 10, organisationId: 100, name: "Test" });
  await db.insert(s.siteMembers).values(users.map(role => ({ siteId: 10, role, userId: role })));
  await db.insert(s.legalAcceptances).values(users.map(userId => ({
    userId,
    termsVersion: l.termsVersion,
    privacyVersion: l.privacyVersion,
    cookieVersion: l.cookieVersion,
    documentHash: l.documentHash,
    source: "test"
  })));
  await db.insert(s.customers).values({ id: 1, siteId: 10, name: "Fictif", phone: "000", address: "Test" });
  await db.insert(s.orders).values(stages.map((status, i) => ({
    id: i + 1,
    status,
    customerId: 1,
    siteId: 10,
    totalAmount: "1000"
  })));
  await db.insert(s.orderStatusHistory).values(stages.map((status, i) => ({ orderId: i + 1, status, changedBy: "operator" })));
  await db.insert(s.payments).values({ orderId: 1, amount: "500", method: "Cash" });
  await db.insert(s.subscriptionPlans).values({
    id: 1,
    organisationId: 100,
    name: "Test",
    billingCycle: "monthly",
    durationDays: 30,
    recurringPrice: "3000"
  });
  await db.insert(s.customerSubscriptions).values({
    id: 1,
    customerId: 1,
    organisationId: 100,
    subscriptionPlanId: 1,
    membershipNumber: "ABC",
    startDate: "2026-12-01",
    expiryDate: "2026-12-31",
    remainingKg: "4.5",
    remainingPieces: 3,
    remainingOrders: 2,
    totalConsumedKg: "1.5",
    totalConsumedPieces: 2,
    totalOrdersUsed: 1
  });
  await db.insert(s.subscriptionTransactions).values({
    customerSubscriptionId: 1,
    orderId: 1,
    kgConsumed: "1.5",
    piecesConsumed: 2
  });
  await db.insert(s.sites).values({ id: 11, organisationId: 100, name: "Other site" });
  await db.insert(s.siteMembers).values({ userId: "manager", siteId: 11, role: "operator" });
  await db.insert(s.orders).values({ id: 5, siteId: 11, customerId: 1, status: "cancellation_requested" });
  await db.insert(s.employees).values([10,11].map(siteId=>({siteId,userId:"owner",authUserId:"operator",
    name:siteId===10?"Alice Test":"Autre agence",role:"operator"})));
  const app = express(), { registerRoutes } = await import("../routes");
  await registerRoutes(createServer(), app);

  // Exercise the registered route and its auth middleware using only the in-memory database.
  async function call(userId: string, path: string, expected: number, body?: object, site: number | null = 10, query:object={}) {
    const method = path.startsWith("/api/inventory/") && body !== undefined
      ? /^\/api\/inventory\/products\/\d+$/.test(path) ? "patch" : "post"
      : body === undefined ? "get" : path.startsWith("/api/garment-items/") || /^\/api\/machines\/\d+$/.test(path) || path.endsWith("/status") || path.endsWith("/deliver") ? "patch" : "post";
    const routePath = path.startsWith("/api/inventory/purchases/") ? "/api/inventory/purchases/:site" : path.replace(/[/]([0-9]+)(?=[/]|$)/, "/:id");
    const route = app.router.stack.find((layer: any) =>
      layer.route?.path === routePath && layer.route.methods[method]
    )?.route;
    assert.ok(route, path);
    const req = {
      session: { userId, currentSiteId: site }, method: method.toUpperCase(), path,
      params: { site: path.split("/")[4], id: path.split("/")[path.startsWith("/api/inventory/") ? 4 : 3] }, body: body ?? {}, query, headers: {}, get() { return undefined }
    };
    let code = 200, data: any;
    const res = {
      set(){return res}, status(n: number) { code = n; return res }, sendStatus(n: number) { code = n }, json(o: any) { data = o }
    };
    let next = true;
    for (const layer of route.stack) {
      if (!next) break;
      next = false;
      await layer.handle(req, res, () => { next = true });
    }
    assert.equal(code, expected, `${userId} ${path} ${data?.message ?? ""}`);
    return data;
  }

  const queue = "/api/orders/pending-cancellations";
  const counter = queue + "/count";
  for (const path of ["/api/pilotage/overview", "/api/pilotage/today", "/api/reports", queue, counter]) {
    await call("operator", path, 403);
  }
  await call("manager", "/api/pilotage/today", 403, undefined, 11);
  await call("manager", "/api/pilotage/today", 200);
  await call("owner", "/api/pilotage/today", 200);
  const daily = "/api/daily-site-reports";
  const draft = await call("operator", daily + "/draft", 201, { siteId: 10, reportDate: "2026-12-01" });
  assert.equal(draft.metricsSnapshot, null);
  assert.equal((await call("operator", daily, 200))[0].report.metricsSnapshot, null);
  assert.ok((await call("manager", daily, 200))[0].report.metricsSnapshot);
  assert.equal((await call("operator", daily + "/" + draft.id + "/submit", 200, {})).metricsSnapshot, null);
  assert.deepEqual(await call("owner", counter, 200), { count: 0 });
  assert.deepEqual(await call("owner", counter, 200, undefined, null), { count: 1 });
  assert.deepEqual(await call("manager", counter, 200, undefined, null), { count: 0 });

  const reason = { reason: "Erreur de saisie" };
  const request = (id: number, code: number) => call("operator", "/api/orders/" + id + "/request-cancellation", code, reason);
  await call("operator", "/api/orders/1/request-cancellation", 400, { reason: " " });
  await call("operator", "/api/orders/1/status", 400, { status: "cancelled" });
  await call("operator", "/api/orders/1/status", 400, { status: "cancellation_requested" });
  const first = await request(1, 200);
  await request(1, 409);
  const pending = await call("manager", queue, 200);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].cancellationRequesterName,"Alice Test");
  const filters={view:"page",status:"cancellation_requested",lateBefore:"2026-12-21T23:00:00.000Z"};
  const page=await call("owner","/api/orders",200,undefined,10,filters);
  assert.equal(page.items[0].cancellationRequesterName,"Alice Test");
  const limited=await call("operator","/api/orders",200,undefined,10,filters);
  assert.equal(limited.items[0].cancellationRequesterName,undefined);
  const detail = await call("owner","/api/orders/1",200);
  assert.equal(detail.cancellationRequesterName,"Alice Test");
  assert.equal(detail.statusHistory.at(-1).actorName,"Alice Test");
  assert.equal((await call("operator","/api/orders/1",200)).cancellationRequesterName,undefined);
  assert.deepEqual(await call("manager", counter, 200), { count: 1 });
  await call("operator", "/api/orders/1/approve-cancellation", 403, {});
  await call("operator", "/api/orders/1/reject-cancellation", 403, {});
  await call("manager", "/api/orders/5/approve-cancellation", 403, {});
  await call("operator", "/api/orders/1/status", 409, { status: "ready" });
  await call("operator", "/api/orders/1/deliver", 409, {});
  const stale = { requestedAt: "2025-01-01T00:00:00.000Z" };
  await call("manager", "/api/orders/1/approve-cancellation", 409, stale);
  await call("manager", "/api/orders/1/reject-cancellation", 409, stale);
  await pg.exec("UPDATE orders SET cancellation_requested_at=cancellation_requested_at + interval '300 microseconds' WHERE id=1");
  await call("manager", "/api/orders/1/approve-cancellation", 200, { requestedAt: first.cancellationRequestedAt.toISOString() });
  const approved = await call("owner","/api/orders/1",200);
  assert.equal(approved.cancellationReviewerName,"manager prénom");
  assert.equal(approved.statusHistory.at(-1).actorName,"manager prénom");
  await call("owner", "/api/orders/1/approve-cancellation", 409, {});
  await call("owner", "/api/orders/1/reject-cancellation", 409, {});
  await request(1, 409);
  await call("operator", "/api/orders/1/status", 409, { status: "received" });
  const [sub] = await db.select().from(s.customerSubscriptions);
  assert.deepEqual([Number(sub.remainingKg), sub.remainingPieces, sub.remainingOrders], [6, 5, 3]);
  assert.equal(Number((await db.select().from(s.payments))[0].amount), 500);
  assert.deepEqual(await call("owner", counter, 200), { count: 0 });

  await request(2, 200);
  const rejected = await call("owner", "/api/orders/2/reject-cancellation", 200, { note: "Continuer le traitement" });
  assert.equal(rejected.status, "ready");
  const rejection = await call("manager","/api/orders/2",200);
  assert.equal(rejection.cancellationReviewerName,"owner prénom");
  assert.equal(rejection.cancellationRejectionNote,"Continuer le traitement");
  assert.equal(rejection.statusHistory.at(-1).actorName,"owner prénom");
  await call("manager", "/api/orders/2/reject-cancellation", 409, {});
  assert.equal((await request(2, 200)).cancellationRejectionNote, null);
  await call("manager", "/api/orders/2/reject-cancellation", 200, {});
  await call("operator", "/api/orders/2/deliver", 200, {});
  await request(2, 409);
  const own = await call("owner","/api/orders/3/request-cancellation",200,reason);
  const current = await call("owner","/api/orders/3",200);
  assert.equal(current.cancellationRequesterName,"owner prénom");
  assert.equal((await call("owner","/api/orders/3/approve-cancellation",200,
    {requestedAt:own.cancellationRequestedAt.toISOString()})).status,"cancelled");
  // Older orders without a history entry should retain the real stage.
  await pg.exec("DELETE FROM order_status_history WHERE order_id=4");
  await request(4, 200);
  assert.equal((await call("manager", "/api/orders/4/reject-cancellation", 200, {})).status, "ready");
  assert.deepEqual(await call("manager", counter, 200), { count: 0 });
  const events = await pg.query("SELECT status FROM order_status_history WHERE order_id=1 ORDER BY id");
  assert.deepEqual(events.rows.map(row => row.status), ["washing", "cancellation_requested", "cancelled"]);
  const permissions = {orders:"read",customers:"read",payments:"none"};
  const rights = async (requestCancellation:boolean,contactCustomer:boolean,sendInvoice:boolean) => {
    const profile={title:"Accueil",permissions,actions:{requestCancellation,contactCustomer,sendInvoice}};
    await pg.query("UPDATE site_members SET access_profile=$1 WHERE user_id='custom' AND site_id=10",[JSON.stringify(profile)]);
  };
  const notify = "/api/orders/4/whatsapp";
  const chat = {action:"contactCustomer"}, invoice={action:"sendInvoice"};
  await rights(false,true,false);
  await call("custom",notify,422,chat);
  await pg.exec("UPDATE customers SET phone='6 51 00 00 00' WHERE id=1");
  assert.deepEqual(await call("custom",notify,200,chat),{customerId:1,phone:"237651000000",status:"ready"});
  await call("custom",notify,403,invoice);
  await call("custom","/api/orders/5/whatsapp",403,chat);
  await call("custom","/api/orders/4/request-cancellation",403,reason);
  permissions.payments="read";
  await rights(true,false,true);
  await call("custom",notify,403,chat);
  await call("custom",notify,200,invoice);
  await call("custom","/api/orders/4/status",403,{status:"washing"});
  await call("custom","/api/orders/5/request-cancellation",403,reason);
  const requested = await call("custom","/api/orders/4/request-cancellation",200,reason);
  assert.deepEqual(Object.keys(requested).sort(), ["cancellationReason","cancellationRequestedAt","id","status"]);
  await call("custom",notify,409,invoice);
  await call("custom","/api/orders/4/approve-cancellation",403,{});
  await call("custom","/api/orders/4/reject-cancellation",403,{});
  assert.equal((await call("owner","/api/orders/4",200)).cancellationRequesterName,"custom prénom");
  await call("owner","/api/orders/4/reject-cancellation",200,{note:"Conserver"});
  await rights(false,false,false);
  await call("custom",notify,403,invoice);
  await call("custom","/api/orders/4/request-cancellation",403,reason);
  console.log("Pilotage, site roles, cancellation queue, history, payments and subscription quotas passed");
  const { testWorkshop } = await import("./workshop-checks");
  await testWorkshop(call, pg, pool);
  const { testInventory } = await import("./inventory-checks");
  await testInventory(call, pg, pool);
} finally {
  await pg.close();
  await pool.end();
}
