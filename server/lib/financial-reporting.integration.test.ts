import assert from "node:assert/strict";
import { mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "../../shared/schema";
import { getReception } from "./reception";
import { decisionRange } from "./decision-support";
import { reportingDateRange } from "./reporting-date";

// Exercise the application queries against a disposable database, including Drizzle joins.
process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/financial_test_only";
const { pool } = await import("../db");
const { storage } = await import("../storage");
const { getBusinessEvolution } = await import("./business-evolution");
const pg = new PGlite();
const original = pool.query;
try {
  (pool as any).query = async (query: string | { text: string; rowMode?: "array" }, values?: unknown[]) =>
    typeof query === "string" ? pg.query(query, values) : pg.query(query.text, values, { rowMode: query.rowMode, parsers: { 1114: (timestamp: string) => timestamp } });
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(ddl);

  await pg.exec(`
    INSERT INTO customers(id,name,phone,address,site_id) VALUES (1,'Client A','000','Nord',1),(2,'Client B','001','Sud',2);
    INSERT INTO services(id,name,price,unit,category,site_id) VALUES (1,'Lavage',1000,'kg','washing',1);
    INSERT INTO employees(id,user_id,name,role,site_id) VALUES (1,'fixture','A','staff',1),(2,'fixture','B','staff',1);
    INSERT INTO orders(id,customer_id,status,entry_date,total_amount,site_id) VALUES
      (1,1,'received','2026-10-31 23:05',7000,1),(2,1,'received','2026-11-01 08:00',5000,1),
      (3,1,'cancelled','2026-11-01 08:00',9000,1),(4,1,'delivered','2026-10-15',14000,1),
      (5,2,'received','2026-11-01 08:00',8000,2);
    UPDATE orders SET pickup_date='2026-10-31' WHERE id IN (2,3,4,5);
    INSERT INTO payments(order_id,amount,method,date,collected_by_employee_id) VALUES
      (4,14000,'Cash','2026-10-31 23:01',1),(1,4000,'Cash','2026-11-01 08:01',NULL),
      (1,3500,'Client Credit','2026-11-01 08:02',1),(3,9000,'Cash','2026-11-01 08:03',1),
      (5,8000,'Cash','2026-11-01 08:04',NULL),(4,300,'Cash','2026-10-31 22:59',1);
    INSERT INTO expenditures(site_id,amount,category,description,date) VALUES (1,10000,'loyer','Test','2026-11-01 08:00');
    INSERT INTO order_items(order_id,service_id,quantity,price_at_order) VALUES (1,1,1.5,1000),(3,1,9,1000);
    INSERT INTO employee_activities(employee_id,site_id,action_type,order_id,amount,weight_kg,action_date) VALUES
      (1,1,'order_created',1,7000,1.5,'2026-11-01 08:00'),(1,1,'order_processed',1,7000,1.5,'2026-11-01 08:01'),
      (2,1,'order_delivered',1,7000,1.5,'2026-11-01 08:02'),(1,1,'order_processed',3,9000,9,'2026-11-01 08:03');
  `);
  const now = new Date("2026-11-01T15:00:00Z");
  mock.timers.enable({ apis: ["Date"], now });
  const zone = "Africa/Douala";
  const { start, end, startDay, endDay } = decisionRange("month", now, zone);
  const dashboard = await storage.getDashboardData([1], false, zone);
  assert.equal(dashboard.ownerOverview, undefined);
  const owner = await storage.getDashboardData([1], false, zone, true);
  assert.equal(Number(owner.ownerOverview!.due.amount), 5000);
  assert.equal(owner.ownerOverview!.due.count, 1);
  assert.equal(owner.ownerOverview!.late, 1);
  assert.equal(Number(owner.ownerOverview!.costs[0].amount), 10000);
  assert.equal(owner.ownerOverview!.costs[0].day, "2026-11-01");
  assert.equal(Number(owner.ownerOverview!.receipts.find(r => r.day === "2026-11-01")?.amount), 18000);
  assert.ok(owner.ownerOverview!.receipts.every(r => r.siteId === 1));
  assert.equal(dashboard.reportingDate, "2026-11-01");
  assert.equal(dashboard.todayRevenue, 18000);
  assert.equal(dashboard.monthRevenue, 18000);
  assert.equal(dashboard.weekRevenue, 18300);
  assert.equal(dashboard.monthExpenses, 10000);
  assert.equal(dashboard.profit, 8000);
  assert.equal(dashboard.revenueByDay.length, 30);
  assert.deepEqual(dashboard.revenueByDay.slice(-2), [
    { date: "2026-10-31", value: 300 }, { date: "2026-11-01", value: 18000 },
  ]);
  assert.equal((await storage.getStatsBySite([1])).totalRevenue, 18300);
  const report = await storage.getReportData(start, end, [1], zone);
  assert.deepEqual([report.totalOrders, report.totalRevenue, report.totalExpenses, report.netProfit], [2, 18000, 10000, 8000]);
  assert.equal(report.topCustomers[0].outstandingBalance, 5000, "An overpayment on one order cannot settle another order");
  const advanced = await storage.getAdvancedAnalytics("month", [1], "business", zone);
  assert.equal(advanced.summary.totalRevenueHandled, 18000);
  assert.equal(advanced.summary.totalPaymentsCollected, 14000, "Unassigned collections stay in the agency total");
  assert.equal(advanced.summary.totalOrdersHandled, 1);
  assert.deepEqual(advanced.employeeInsights.employees.map((row: any) => [row.totalOrdersHandled, row.totalRevenueHandled, row.totalWeightProcessed]), [[1, 14000, 1.5], [1, 0, 1.5]]);
  assert.equal(advanced.operationalInsights.mostProfitableService.revenue, 1500);
  const performance = await storage.getPerformanceData([1], start, end, zone);
  assert.equal(performance.prev30Revenue, 300);
  assert.equal(performance.monthlyComparison.length, 1);
  assert.equal(performance.monthlyComparison[0].income, 18000);
  assert.equal(performance.last30Profit, 8000);
  const evolution = await getBusinessEvolution(start, end, startDay, endDay, "day", [1], zone);
  assert.deepEqual(evolution.map(({ revenue, expenses, profit }) => [revenue, expenses, profit]), [[18000, 10000, 8000]]);
  assert.equal((await storage.getReportData(start, end, [2], zone)).totalRevenue, 8000);
  const empty = await storage.getAdvancedAnalytics("month", [], "business", zone);
  assert.equal(empty.summary.totalRevenueHandled, 0);
  const twoMonths = reportingDateRange("2026-10-31", "2026-11-01", zone);
  assert.deepEqual((await storage.getPerformanceData([1], twoMonths.start, twoMonths.end, zone)).monthlyComparison.map(row => row.income), [300, 18000]);
  assert.equal(performance.hasCurrentData, true);
  assert.equal(performance.hasPreviousData, true);
  const missing = await storage.getPerformanceData([], start, end, zone);
  assert.equal(missing.hasCurrentData, false);
  assert.equal(missing.hasPreviousData, false);
  const zeroDay = reportingDateRange("2026-11-05", "2026-11-05", zone);
  await pg.exec("INSERT INTO expenditures(site_id,amount,category,description,date) VALUES (1,0,'test','Zero','2026-11-05 09:00')");
  const zero = await storage.getPerformanceData([1], zeroDay.start, zeroDay.end, zone);
  assert.equal(zero.hasCurrentData, true);
  assert.equal(zero.last30Expenses, 0);
  assert.equal(zero.hasPreviousData, false);
  await pg.exec(`INSERT INTO payments(order_id,amount,method,date) VALUES
      (1,10,'Cash','2026-11-01 22:59:59.999999'), (1,20,'Cash','2026-11-01 23:00:00')`);
  const fullDay = reportingDateRange(startDay, endDay, zone);
  assert.equal((await storage.getReportData(fullDay.start, fullDay.end, [1], zone)).totalRevenue, 18010);
  const updated = await storage.getDashboardData([1], false, zone);
  assert.equal(updated.todayRevenue, 18010);
  assert.equal(updated.revenueByDay.at(-1).value, updated.todayRevenue);
  await pg.exec(`
    UPDATE employees SET auth_user_id='agent' WHERE id=1;
    UPDATE orders SET created_by_employee_id=1, created_at='2026-10-31 23:05' WHERE id IN (1,3,5);
    UPDATE orders SET status='ready' WHERE id IN (1,2,5);
    UPDATE orders SET order_reference='QA-26-59C5PXM' WHERE id=2;
    UPDATE orders SET pickup_date='2026-10-31 23:00', intake='{"pickupTime":"16:35","lines":[],"trips":[]}' WHERE id=1;
    UPDATE orders SET delivered_at='2026-11-01 08:02' WHERE id=4;
    INSERT INTO employee_activities(employee_id,actor_user_id,site_id,action_type,order_id,action_date) VALUES
      (1,'agent',1,'order_delivered',4,'2026-11-01 08:02'),(1,'agent',1,'order_delivered',4,'2026-11-01 08:03');
    INSERT INTO payments(order_id,amount,method,date,collected_by_employee_id) VALUES
      (2,750,'Cash','2026-11-01 08:02',2),(2,250,'Client Credit','2026-11-01 08:02',1);
  `);
  const desk = await getReception(pool, 1, "agent", zone, true, now);
  assert.equal(desk.today, "2026-11-01");
  assert.equal(desk.ready, 2);
  assert.deepEqual(desk.queue.map(r => r.legacyOrderNumber), [3, 1]);
  assert.equal(desk.late, 1);
  assert.equal(desk.queue[1].pickupDay, "2026-11-01");
  assert.equal(desk.queue[1].pickupTime, "16:35");
  assert.equal(desk.dayStart, Date.parse("2026-10-31T23:00:00Z"));
  assert.equal((await storage.getDashboardData([1], false, zone, true)).ownerOverview.late, desk.late);
  assert.deepEqual(desk.queue.map(r => [r.id,r.reference,Number(r.balance)]), [[2,"QA-26-59C5PXM",4000],[1,"1",0]]);
  assert.equal(Number(desk.queue[1].kg), 1.5);
  assert.deepEqual([desk.deposits,desk.withdrawals,Number(desk.receipts)], [1,1,14000]);
  const restricted = await getReception(pool, 1, "other", zone, false, now);
  assert.equal(restricted.receipts, null);
  assert.ok(restricted.queue.every(r => r.balance === null));
  assert.equal(restricted.withdrawals + restricted.deposits, 0);
  assert.equal((await getReception(pool, 3, "agent", zone, true, now)).queue.length, 0);
  console.log("Financial reporting passed: collections, settlement, expenses, agency scope, staff, service value and local month boundary.");
} finally {
  mock.timers.reset();
  pool.query = original;
  await pg.close();
  await pool.end();
}
