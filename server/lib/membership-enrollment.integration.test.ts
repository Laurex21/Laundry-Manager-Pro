import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { customTeamRoute } from "./team-access-policy";

// Exercise the registered handlers with a test-only organisation and in-memory Postgres.
process.env.TZ = "UTC";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/isolated_test";
const pg = new PGlite();
const database = drizzle(pg, { schema });
const { db, pool } = await import("../db");
for (const method of ["select", "insert", "update", "delete", "execute", "transaction"] as const) {
  (db as any)[method] = database[method].bind(database);
}
const { registerMembershipRoutes } = await import("./membership-routes");
const { registerSubscriptionDashboardRoutes, invalidateSubscriptionDashboard } = await import("./subscription-dashboard");
const routes = new Map<string, Function>();
const app = Object.fromEntries(["get", "put", "post", "patch", "delete"].map(method =>
  [method, (path: string, ...handlers: Function[]) => routes.set(method + path, handlers.at(-1)!)]));
registerMembershipRoutes(app as any, async () => "business");
registerSubscriptionDashboardRoutes(app as any);
async function request(route: string, id: number, body: object = {}) {
  const req = { userId: "owner", organisationId: 1, siteId: 1, siteScope: [1], params: {id}, query: {}, body };
  let code = 200;
  let data: any;
  const res = { status(value: number) { code = value; return res; }, json(value: unknown) { data = value; return res; } };
  await routes.get(route)!(req, res);
  return {code, data};
}
try {
  for (const sql of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(sql);
  await database.insert(schema.users).values({id:"owner", organisationId:1});
  await database.insert(schema.organisations).values({id:1, name:"Test", ownerId:"owner"});
  await database.insert(schema.sites).values([{id:1,name:"A",organisationId:1},{id:2,name:"B",organisationId:1}]);
  await database.insert(schema.customers).values([1,2,3,4].map(id=>({id,siteId:id===4?2:1,name:"Client "+id,address:"Test",phone:"000"+id})));
  const [plan] = await database.insert(schema.subscriptionPlans).values({
    organisationId:1, name:"Confort", recurringPrice:"25000", activationFee:"1000", durationDays:30,
    billingCycle:"monthly", includedWeightKg:"15", includedPieces:5, pickupIncluded:true,
  }).returning();
  const [service] = await database.insert(schema.services).values({siteId:1, name:"Lavage", category:"laundry", price:"800", unit:"kg"}).returning();
  await database.insert(schema.subscriptionPlanServices).values({subscriptionPlanId:plan.id,serviceId:service.id});
  const role = {title:"Réception",permissions:{orders:"read",customers:"read", memberships:"write", payments:"read"}};
  assert.equal(customTeamRoute(role, "POST", "/api/customers/1/subscription", {}), false);
  role.permissions.payments = "write";
  assert.equal(customTeamRoute(role, "POST", "/api/customers/1/subscription", {}), true);
  role.permissions.memberships = "read";
  assert.equal(customTeamRoute(role, "POST", "/api/customers/1/subscription", {}), false);
  const path = "post/api/customers/:id/subscription";
  const startDate = new Date().toISOString().slice(0,10);
  const input = {subscriptionPlanId:plan.id, startDate, paymentAmount:5000, paymentMethod:"cash", expectedPlanVersion:plan.updatedAt?.toISOString()};
  const dashboard = async () => (await request("get/api/subscriptions/dashboard",0)).data;
  assert.equal((await dashboard()).subscribers.length,0);
  assert.equal((await request(path,4,input)).code,404);
  assert.equal((await request(path,1,{...input,expectedPlanVersion:"2020-01-01"})).code,409);
  assert.equal((await request(path,1,{...input,paymentAmount:26001})).code,400);
  const attempts = await Promise.all([request(path,1,input),request(path,1,input)]);
  assert.deepEqual(attempts.map(r=>r.code).sort(),[201,409]);
  const active = attempts.find(r=>r.code===201)!.data;
  assert.equal(active.status,"active");
  assert.equal((await database.select().from(schema.membershipCards)).length,1);
  assert.equal((await database.select().from(schema.membershipSubscriptionPayments)).length,1);
  const status = (await request("get/api/customers/:id/subscription/status",1)).data;
  assert.equal(status.benefits.pickupIncluded,true);
  assert.deepEqual(status.serviceIds,[service.id]);
  assert.equal((await request(path,2,{...input,paymentAmount:0})).data.status,"pending");
  assert.equal((await request(path,2,input)).code,409);
  assert.equal((await request(path,3,{...input,paymentAmount:26000})).data.status,"active");
  const data = await dashboard();
  assert.equal(data.subscribers.length,3);
  assert.equal(data.activeSubscribers,2);
  assert.equal(data.outstandingBalance,47000);
  const partial = data.subscribers.find((s:any)=>s.clientId===1);
  assert.equal(partial.paymentDue,21000);
  assert.equal(partial.planId,plan.id);
  assert.equal(Number(partial.remainingKg),15);
  assert.equal(partial.remainingPieces,5);
  assert.equal((await database.select().from(schema.payments)).length,0);
  await database.insert(schema.membershipSubscriptionPayments).values([
    {subscriptionId:active.id,organisationId:1,amount:"21000",paymentMethod:"cash",status:"completed"},
    {subscriptionId:active.id,organisationId:1,amount:"6000",paymentMethod:"cash",status:"renewal_partial"},
  ]);
  invalidateSubscriptionDashboard(1);
  const renewed = (await dashboard()).subscribers.find((s:any)=>s.clientId===1);
  assert.equal(renewed.amountPaid,6000);
  assert.equal(renewed.paymentDue,19000);
  console.log("Enrollment, scope, duplicate prevention, pending, partial and renewal balances passed.");
} finally {
  await pool.end();
  await pg.close();
}
