import { searchReception } from "./reception";
import { pageFilters, readOrderPage } from "./order-page";
import assert from "node:assert/strict";
import { projectTeamOrder } from "./team-access-policy";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { createOrderWithItemsSchema } from "../../shared/routes";

// Always use an in-memory PostgreSQL engine. Never connect to a configured DB.
process.env.DATABASE_URL = "postgresql://test-only:unused@127.0.0.1:1/test_only";
const pg = new PGlite();
const testDb = drizzle(pg, { schema });
const { db, pool } = await import("../db");
for (const method of ["select", "selectDistinct", "insert", "update", "delete", "execute", "transaction"] as const) {
  (db as any)[method] = testDb[method].bind(testDb);
}
(pool as any).query = (text: string, params?: unknown[]) => pg.query(text, params);
(pool as any).connect = () => { throw new Error("Network database connections are forbidden in this test"); };
const { storage } = await import("../storage");
const { isAuthenticated } = await import("../replit_integrations/auth/replitAuth");

async function tenant(userId: string, currentSiteId: number | null = null) {
  const req: any = {
    method: "GET",
    path: "/api/auth/user",
    session: { userId, currentSiteId, save: (cb: () => void) => cb() },
  };
  let passed = false;
  const res: any = { status: (code: number) => { throw new Error(`Authentication failed: ${code}`); } };
  await isAuthenticated(req, res, () => { passed = true; });
  assert.equal(passed, true);
  return req;
}

try {
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await pg.exec(statement);
  await testDb.insert(schema.users).values([
    { id: "owner-a", organisationId: 1 }, { id: "owner-b", organisationId: 2 },
    { id: "staff-a", organisationId: 1, userType: "staff" },
    { id: "unassigned", organisationId: 1, userType: "staff" },
  ]);
  await testDb.insert(schema.organisations).values([
    { id: 1, name: "A", ownerId: "owner-a" }, { id: 2, name: "B", ownerId: "owner-b" },
  ]);
  await testDb.insert(schema.sites).values([
    { id: 1, organisationId: 1, name: "A1" }, { id: 2, organisationId: 1, name: "A2" },
    { id: 3, organisationId: 2, name: "B1" }, { id: 4, organisationId: 1, name: "Closed", isActive: false },
  ]);
  await testDb.insert(schema.siteMembers).values([
    { userId: "staff-a", siteId: 1, role: "operator" },
    { userId: "staff-a", siteId: 3, role: "owner" }, // Corrupt legacy cross-organisation membership.
    { userId: "staff-a", siteId: 4, role: "operator" },
  ]);
  await testDb.insert(schema.customers).values([1, 2, 3].map(id => ({
    id, siteId: id, name: `Customer ${id}`, phone: "000", address: "Test",
  })));
  await testDb.insert(schema.services).values({ id: 1, siteId: 1, name: "Wash", unit: "kg", price: "10", category: "washing" });
  await testDb.insert(schema.employees).values({ id: 1, userId: "owner-a", siteId: 1, name: "Test", role: "owner" });
  await testDb.insert(schema.machines).values([
    { id: 1, userId: "owner-a", siteId: 1, name: "A", capacityKg: "10" },
    { id: 2, userId: "owner-b", siteId: 3, name: "B", capacityKg: "10" },
  ]);
  const entryDate = new Date("2026-10-20T12:34:56Z");
  const input = { customerId: 1, siteId: 1, status: "received", totalAmount: "26.60", entryDate };
  const items = [{ serviceId: 1, quantity: "2.66" }];
  const records = {
    employeeId: 1, actorUserId: "owner-a",
    activities: [{ actionType: "order_created", amount: "26.60", weightKg: "2.66" }],
    machineUsages: [{ machineId: 1, weightProcessed: "2.66" }, { machineId: 2, weightProcessed: "2.66" }],
    initialPayment: { amount: "10.00", method: "Cash", collectedByEmployeeId: 1, date: entryDate },
  };
  const created = await storage.createOrder(input, items, [{ itemName: "Shirt", quantity: 1, color: "burgundy", textileReserve: "Delicate" }], records);
  assert.match(created.orderReference!, /^A1-\d{2}-[2-9A-HJ-NP-Z]{7}$/);
  assert.equal(created.orderNumber, created.orderReference);
  assert.equal(created.legacyOrderNumber, (await storage.getOrder(created.id))?.legacyOrderNumber);
  assert.equal((await storage.getOrder(created.id))?.orderReference, created.orderReference);
  await assert.rejects(testDb.insert(schema.orders).values({ ...input, orderReference: created.orderReference }));
  assert.equal(created.paymentStatus, "partial");
  assert.equal(created.requiresGarmentVerification, true);
  const [garment] = await testDb.select().from(schema.garmentItems);
  assert.equal(garment.color, "burgundy");
  assert.equal(garment.textileReserve, "Delicate");
  const [payment] = await testDb.select().from(schema.payments);
  assert.equal(Number(payment.amount), 10);
  assert.equal(payment.date!.toISOString(), entryDate.toISOString());
  assert.equal(payment.isAdvance, true);
  assert.equal((await testDb.select().from(schema.machineUsage)).length, 1);
  assert.equal((await testDb.select().from(schema.machines).where(eq(schema.machines.id, 1)))[0].cycleCount, 1);
  assert.equal((await testDb.select().from(schema.employees))[0].ordersHandled, 1);
  assert.equal((await testDb.select().from(schema.customers).where(eq(schema.customers.id, 1)))[0].visitCount, 1);
  console.log("PASS: order, advance, garments, machine and employee counters saved together");

  const tables = [schema.orders, schema.orderItems, schema.orderStatusHistory, schema.garmentItems,
    schema.payments, schema.employeeActivities, schema.machineUsage, schema.customers, schema.machines, schema.employees];
  const snapshot = async () => Promise.all(tables.map(table => testDb.select().from(table)));
  const before = await snapshot();
  // PostgreSQL rejects the payment after the other inserts and counter updates.
  await assert.rejects(storage.createOrder(input, items, [{ itemName: "Fail", quantity: 1 }], {
    ...records, initialPayment: { ...records.initialPayment, method: "x".repeat(51) },
  }));
  assert.deepEqual(await snapshot(), before);
  // A failure updating derived analytics must also roll back the order and payment.
  await pg.exec(`CREATE FUNCTION fail_analytics() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$;
    CREATE TRIGGER fail_analytics BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION fail_analytics();`);
  await assert.rejects(storage.createOrder(input, items, [], records));
  assert.deepEqual(await snapshot(), before);
  await pg.exec("DROP TRIGGER fail_analytics ON customers; DROP FUNCTION fail_analytics();");
  console.log("PASS: payment and analytics failures leave no partial order, payment or counter changes");

  for (const [amount, expected] of [["0", "unpaid"], ["26.60", "paid"], ["30", "paid"]]) {
    const order = await storage.createOrder(input, items, [], {
      initialPayment: { ...records.initialPayment, amount },
    });
    assert.equal(order.paymentStatus, expected);
    assert.equal((await storage.getPaymentsByOrder(order.id)).length, amount === "0" ? 0 : 1);
  }
  assert.equal((await storage.createOrder({ ...input, totalAmount: "0" }, [], [])).paymentStatus, "paid");
  assert.equal(createOrderWithItemsSchema.safeParse({ customerId: 1, items, advancePayment: "-1" }).success, false);
  console.log("PASS: no advance, full advance, overpayment and free orders retain correct payment status");

  await testDb.insert(schema.orders).values([
    { customerId: 2, siteId: 2, totalAmount: "20" }, { customerId: 3, siteId: 3, totalAmount: "30" },
  ]);
  const ownerA = await tenant("owner-a");
  assert.deepEqual(ownerA.siteScope, [1, 2]);
  const ownerB = await tenant("owner-b");
  assert.deepEqual(ownerB.siteScope, [3]);
  const staff = await tenant("staff-a", 3);
  assert.deepEqual(staff.siteScope, [1]);
  assert.equal(staff.siteId, null);
  assert.deepEqual((await tenant("owner-a", 2)).siteScope, [2]);
  assert.deepEqual((await tenant("unassigned")).siteScope, []);
  for (const req of [ownerA, ownerB, staff]) {
    const rows = await storage.getOrdersBySite(req.siteScope);
    assert.ok(rows.length > 0);
    assert.ok(rows.every(row => req.siteScope.includes(row.siteId)));
    for (const row of rows) {
      assert.ok(Number.isInteger(row.legacyOrderNumber) && row.legacyOrderNumber > 0);
      if (row.orderReference) assert.equal(row.orderNumber, row.orderReference, 'Primary code stays unchanged');
    }
    for (const siteId of req.siteScope) {
      const siteRows = rows.filter(row => row.siteId === siteId);
      const numbers = siteRows.map(row => row.legacyOrderNumber).sort((a,b)=>a-b);
      assert.deepEqual(numbers, numbers.map((_,index)=>index+1), 'Classic numbering is a site sequence, not a global database ID');
    }
    const customers = await storage.getCustomersBySite(req.organisationSiteScope);
    assert.ok(customers.every(row => req.organisationSiteScope.includes(row.siteId)));
  }
  for (const scope of [null, [], undefined]) {
    assert.deepEqual(await storage.getOrdersBySite(scope as any), []);
    assert.deepEqual(await storage.getCustomersBySite(scope as any), []);
  }
  console.log("PASS: real auth and storage isolate two organisations, staff, forged site selections and empty scopes");
  const listEntry = (await storage.getOrdersBySite([1])).find(order => order.id === created.id);
  assert.equal(Number(listEntry.paidToDate), 10);
  assert.equal(Number(listEntry.serviceQuantities.kg), 2.66);
  assert.equal(Number(listEntry.serviceQuantities.pieces), 0);
  assert.equal(listEntry.hasComplaint, false);
  assert.equal(listEntry.hasMembership, false);
  const restricted = projectTeamOrder(listEntry, { title: "Production", permissions: { orders: "read" } });
  assert.equal(restricted.paidToDate, undefined);
  assert.equal(restricted.hasMembership, undefined);
  assert.equal(restricted.hasComplaint, undefined);
  assert.equal(restricted.paymentsRestricted, true);
  const cashier = projectTeamOrder(listEntry, { title: "Caisse", permissions: { orders: "read", payments: "write" } });
  assert.equal(Number(cashier.paidToDate), 10);
  assert.deepEqual((await storage.getOrderMachineHistory(created.id, 1)).map(row => row.name), ["A"]);
  assert.deepEqual(await storage.getOrderMachineHistory(created.id, 3), []);
  console.log("PASS: scoped payment, weight and machine history");
  const unpaid = await storage.createOrder(input, items, [], {});
  (pool as any).connect = async () => ({ query: (text: string, params?: unknown[]) => pg.query(text, params), release() {} });
  const { createCorrectedOrderCopy } = await import("./order-corrections");
  const copy = await createCorrectedOrderCopy(unpaid.id, 1, "owner-a", null, "QA reference replacement");
  const copiedOrder = await storage.getOrder(copy.orderId);
  assert.ok(copiedOrder?.orderReference);
  assert.equal(copiedOrder.correctedFrom?.orderReference, unpaid.orderReference);
  assert.equal(copiedOrder.correctedFrom?.legacyOrderNumber, unpaid.legacyOrderNumber);
  assert.notEqual(copiedOrder?.orderReference, unpaid.orderReference);
  assert.equal((await storage.getOrder(unpaid.id))?.orderReference, unpaid.orderReference);
  console.log("PASS: corrected copy gets its own permanent reference; original reference unchanged");
  await testDb.update(schema.sites).set({ name: "Renamed shop" }).where(eq(schema.sites.id, 1));
  assert.equal((await storage.getOrder(created.id))?.orderNumber, created.orderReference);
  await testDb.update(schema.sites).set({ name: "A1" }).where(eq(schema.sites.id, 1));

  const page = (filters = {}, scope = [1], profile?: any) => readOrderPage(pool, scope, [1],
    pageFilters.parse({ lateBefore: "2026-12-22T00:00:00.000Z", ...filters }), profile);
  const byRef = await page({ q: created.orderReference });
  assert.equal(byRef.items[0].legacyOrderNumber, created.legacyOrderNumber);
  assert.equal(Number(byRef.items[0].paidToDate), Number(listEntry.paidToDate));
  assert.equal(Number(byRef.items[0].serviceQuantities.kg), Number(listEntry.serviceQuantities.kg));
  assert.ok((await page({kind:"kg"})).items.some(o => o.id === created.id));
  const history = (await storage.getCustomerOrders(1)).find(row => row.id === created.id);
  assert.equal(history.totalPaid, Number(listEntry.paidToDate));
  assert.deepEqual((await page({}, [])).items, []);
  assert.equal((await page({ q: created.orderReference }, [3])).total, 0);
  const restrictedPage = await page({}, [1], {title:"Staff",permissions:{orders:"read"}});
  assert.ok(restrictedPage.items.every(o => !o.customer?.phone && o.paidToDate === undefined && o.paymentsRestricted));
  assert.equal((await page({q:"%_"})).total, 0);
  const recent = await storage.getRecentOrders([1]);
  assert.equal(recent.length,6);
  assert.deepEqual(await storage.getRecentOrders([]),[]);
  assert.ok(recent.every(o => o.siteId === 1 && !("phone" in o.customer!)));

  await pg.exec(`INSERT INTO orders(site_id,customer_id,status,created_at,pickup_date,intake)
    SELECT 2,2,'ready','2026-12-01','2026-12-05',
      '{"member":true,"lines":[{"unit":"kg","quantity":"1.5"},{"unit":"piece","quantity":"1"}],"trips":[{"kind":"delivery"}]}'
    FROM generate_series(1,85)`);
  const filters = { status: "ready", kind:"mixed", member:"yes", pickupUntil:"2026-12-06T00:00:00.000Z" };
  const first = await page(filters, [2]);
  assert.equal(first.items.length,40);
  assert.equal(first.total,85);
  assert.ok(first.items[0].intake.trips.length && first.summary.late >= 85);
  await pg.exec("INSERT INTO orders(site_id,customer_id,status,created_at) VALUES(2,2,'ready','2026-12-02')");
  const second = await page({...filters, after:first.next},[2]);
  const third = await page({...filters, after:second.next},[2]);
  assert.equal(third.items.length,5);
  assert.equal(third.next,null);
  assert.equal(new Set([...first.items,...second.items,...third.items].map(o=>o.id)).size,85);
  assert.equal((await page({ ...filters, q:"N° "+first.items[0].legacyOrderNumber },[2])).items[0].id,first.items[0].id);
  assert.equal((await page({ ...filters, q:"Customer 2" },[2])).total,85);
  assert.equal((await page({ ...filters, member:"no" },[2])).total,0);
  assert.equal((await page({ ...filters, after:first.next },[1])).items.length,0);
  await pg.exec("UPDATE customers SET name='Élise', phone='+237 651 234 987' WHERE id=2");
  const directory = await storage.getCustomerDirectory([2]);
  assert.deepEqual(directory.map(c => c.id), [2]);
  assert.ok(!("notes" in directory[0]));
  assert.deepEqual(await storage.getCustomerDirectory([]), []);
  const hits = await searchReception(pool, 2, "elise", true);
  assert.equal(hits.orders.length,50);
  assert.ok(hits.orderCount>=85);
  assert.equal(hits.customerCount,1);
  assert.equal((await searchReception(pool, 2, "651234987", false)).orderCount,0);
  assert.equal((await searchReception(pool, 2, "651234987", true)).customerCount,1);
  assert.equal((await searchReception(pool, 1, "651234987", true)).customerCount,0);
  const privateHit = await searchReception(pool, 1, created.orderReference!, false);
  assert.equal(privateHit.orders[0].id, created.id);
  assert.deepEqual(privateHit.customers,[]);
  assert.ok(!JSON.stringify(privateHit).includes("phone"));
  console.log("PASS: pagination, totals, partial payments, mixed intake, tenant scope and stable page boundary");
} finally {
  await pool.end();
  await pg.close();
}
