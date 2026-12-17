import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import express from "express";
import { readTreasury, registerSiteTreasuryRoutes } from "./site-treasury";
import { treasuryPageSize, type TreasuryReport } from "@shared/site-treasury";
import type { TreasuryLoanHistory, TreasuryLoanReport } from "@shared/site-treasury-loans";

test("treasury opening, movements, filters and loans preserve exact site balances", async () => {
  const db = new PGlite();
  const app = express();
  app.use(express.json());
  registerSiteTreasuryRoutes(app, {
    db,
    transaction: work => db.transaction(work),
    auth: (req, res, next) => {if (req.get("x-fixture-role")) next(); else res.sendStatus(401);},
    siteIds: () => [1, 2, 3, 6],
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

      INSERT INTO sites VALUES(1,10),(2,10),(3,80),(6,10);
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
    for (const name of ["20261216_site_treasury.sql", "20261217_site_treasury_loans.sql"]) {
      const migration = await readFile(`migrations/${name}`, "utf8");
      await db.exec(migration);
      await db.exec(migration);
    }
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const url = `http://127.0.0.1:${address.port}/api/reports/treasury`;
    const request = (fragment: string, method = "GET", input?: object, role = "owner") => fetch(url + fragment, {
      method, body: JSON.stringify(input),
      headers: {"content-type": "application/json", "x-fixture-role": role, "x-client-timezone": "Africa/Douala"},
    });
    const opening = {openedAt:"2024-01-01T00:00:00+01:00",currency:"XAF",cash:"500000",bank:"400000",mobile:"50000"};
    const loanId = "009a1dc7-6b2c-4db4-a3d7-403c25e5bffc";
    const loan = `/1/loans/${loanId}`;
    const initial = {label:"Prêt équipement",account:"bank",principal:"1000000",occurredAt:"2024-03-01T10:00:00Z",reference:"BANQUE-001"};
    assert.equal((await request("/1", "GET", undefined, "")).status, 401);
    assert.equal((await request("/2")).status, 403);
    assert.equal((await request("/4")).status, 403);
    assert.equal(await (await request("/1")).json(), null);
    assert.equal(await (await request("/1/loans")).json(), null);
    assert.equal((await request(loan, "PUT", initial)).status, 409);
    assert.equal((await request("/3", "PUT", opening)).status, 403);
    assert.equal((await request("/1", "PUT", {...opening, cash:"-1"})).status, 400);
    assert.equal((await request("/1", "PUT", opening)).status, 201);
    assert.equal((await request("/1", "PUT", opening)).status, 204);
    assert.equal((await request("/1", "PUT", {...opening, bank:"450000"})).status, 409);

    const all = {offset:0, filter:"all" as const};
    const first = await readTreasury(db, 1, 10, all);
    assert(first);
    assert.deepEqual(Object.fromEntries(Object.entries(first.accounts).map(([key, value]) => [key, Number(value.balance)])),
      {cash:655000,bank:475000,mobile:125000});
    assert.equal(Number(first.balance), 1255000);
    assert.deepEqual(first.unallocated, {count:2,net:"-25000.000000"});
    assert.equal(await readTreasury(db, 1, 80, all), null);

    const transfer = {kind:"transfer",debit:"cash",credit:"bank",amount:"300000",occurredAt:"2024-01-05T10:00:00Z",reference:"DEP-01"};
    const movement = "/1/movements/963c387a-eff0-4137-a0eb-1495047a90ae";
    assert.equal((await request(movement, "PUT", {...transfer,credit:"cash"})).status, 400);
    assert.equal((await request(movement, "PUT", {...transfer,occurredAt:"2023-12-31T22:00:00Z"})).status, 400);
    const retries = await Promise.all([request(movement, "PUT", transfer), request(movement, "PUT", transfer)]);
    assert.deepEqual(retries.map(r => r.status).sort(), [201,204]);
    assert.equal((await request(movement, "PUT", {...transfer,amount:"300001"})).status, 409);

    const afterTransfer = await readTreasury(db, 1, 10, all);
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
    const final = await readTreasury(db, 1, 10, {...all, filter:"unallocated"});
    assert(final);
    assert.equal(Number(final.balance), 1420000);
    assert.equal(Number(final.accounts.mobile.balance), 90000);
    assert.deepEqual(final.entries.map(e => [e.source, e.sourceId]), [["order_payment",4]]);

    // The displayed month follows the pressing's timezone. These expenses fall
    // on opposite sides of midnight in Douala even though both are in January UTC.
    await db.exec(`
      INSERT INTO expenditures VALUES
        (3, 1, '2024-01-31 22:59:59.999999', 100, 'Fin janvier'),
        (4, 1, '2024-01-31 23:00:00', 100, 'Début février');
      INSERT INTO site_treasury_movements(site_id,id,kind,debit,credit,amount,occurred_at,created_by)
      SELECT 1, ('aaaaaaaa-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid, 'transfer', 'cash', 'bank', 1,
        '2024-02-03T12:00:00Z', 'fixture'
      FROM generate_series(1, ${treasuryPageSize + 2}) i;
      INSERT INTO site_treasury_movements(site_id,id,kind,debit,credit,amount,occurred_at,created_by)
      VALUES (1,'aaaaaaaa-1000-0000-0000-000000000000','transfer','mobile','bank',1,'2024-02-02T12:00:00Z','fixture');
    `);
    const getHistory = async (query: string): Promise<TreasuryReport> => {
      const response = await request(`/1?${query}`);
      assert.equal(response.status, 200);
      return response.json();
    };
    const january = await getHistory("month=2024-01&kind=expense&filter=unallocated");
    const february = await getHistory("month=2024-02&kind=expense&filter=unallocated");
    assert.deepEqual(january.entries.map(entry => entry.sourceId), [3]);
    assert.deepEqual(february.entries.map(entry => entry.sourceId), [4]);
    assert.equal(february.unallocated.count, 1);
    const assignedOnly = await getHistory("month=2024-02&kind=expense&account=cash");
    assert.equal(assignedOnly.entries.length, 0);
    assert.equal(assignedOnly.unallocated.count, 1, "the shortcut clears the account filter");

    const transfers = "month=2024-02&kind=transfer";
    const cashFirst = await getHistory(`${transfers}&account=cash`);
    const cashNext = await getHistory(`${transfers}&account=cash&offset=${treasuryPageSize}`);
    const bankNext = await getHistory(`${transfers}&account=bank&offset=${treasuryPageSize}`);
    assert.equal(cashFirst.entries.length, treasuryPageSize);
    assert.equal(cashFirst.hasMore, true);
    assert.equal(cashNext.entries.length, 2);
    assert.equal(cashNext.hasMore, false);
    assert.equal(bankNext.entries.length, 3);
    assert.equal(bankNext.entries.at(-1)?.debit, "mobile");
    const cashIds = [...cashFirst.entries, ...cashNext.entries].map(entry => entry.id);
    assert.equal(new Set(cashIds).size, cashIds.length);
    assert.equal(cashFirst.unallocated.count, 0);
    assert.equal(cashNext.balance, final.balance);
    const entireHistory = await getHistory("filter=all");
    assert.deepEqual(cashNext.accounts, entireHistory.accounts, "history filters do not change balances");
    for (const query of ["month=2024-13", "month=2024-2", "account=other-site", "kind=income"]) {
      assert.equal((await request(`/1?${query}`)).status, 400);
    }

    assert.equal((await request("/2/loans")).status, 403);
    assert.equal((await request("/6", "PUT", opening)).status, 201);
    const loanRetries = await Promise.all([request(loan, "PUT", initial), request(loan, "PUT", initial)]);
    assert.deepEqual(loanRetries.map(response => response.status).sort(), [201,204]);
    assert.equal((await request(loan, "PUT", {...initial,label:"Autre prêt"})).status, 409);
    assert.equal((await request(`/6/loans/${loanId}/transactions`)).status, 404);
    const operation = (id: string) => `${loan}/transactions/${id}`;
    const tranche = "28f161de-1735-4b85-9964-67dcd271d96c";
    assert.equal((await request(operation(tranche), "PUT", {
      kind:"loan_receipt",principal:"200000",account:"cash",occurredAt:"2024-03-05T10:00:00Z",
    })).status, 201);
    const payment = {
      kind:"loan_repayment",principal:"300000",interest:"20000",account:"bank",occurredAt:"2024-03-08T10:00:00Z",reference:"VIR-001",
    };
    const paymentId = "9ea3708c-f310-4b36-912a-ceec9b4313ff";
    assert.equal((await request(operation(paymentId), "PUT", payment)).status, 201);
    assert.equal((await request(operation(paymentId), "PUT", payment)).status, 204);
    assert.equal((await request(operation(paymentId), "PUT", {...payment,interest:"22000"})).status, 409);
    assert.equal((await request(operation("a9e51a6c-d7e5-48eb-b730-a41c7cae934c"), "PUT", {
      ...payment, principal:"950000", occurredAt:"2024-03-02T10:00:00Z",
    })).status, 409, "a backdated payment must leave enough principal for a later recorded repayment");
    assert.equal((await request(`/6/loans/${loanId}/transactions/${crypto.randomUUID()}`, "PUT", payment)).status, 404);
    const simultaneous = await Promise.all([1,2].map(() => request(operation(crypto.randomUUID()), "PUT", {
      ...payment, principal:"700000", interest:"0", occurredAt:"2024-03-10T11:00:00Z", reference:"",
    })));
    assert.deepEqual(simultaneous.map(response => response.status).sort(), [201,409]);

    const report = await getHistory("account=bank&kind=loan_repayment");
    assert.deepEqual(report.entries.map(e => Number(e.amount)), [700000,320000]);
    assert.equal(Number(report.balance), Number(entireHistory.balance) + 180000);
    assert.equal(Number(report.accounts.bank.balance), Number(entireHistory.accounts.bank.balance) - 20000);
    assert.equal(Number(report.accounts.cash.balance), Number(entireHistory.accounts.cash.balance) + 200000);
    assert.equal(report.unallocated.count, 0);

    const historicalLoan = `/1/loans/${crypto.randomUUID()}`;
    assert.equal((await request(historicalLoan, "PUT", {...initial, label:"Prêt en cours à l’ouverture",principal:"150000",occurredAt:"2023-12-20T10:00:00Z"})).status, 201);
    assert.equal((await request(`${historicalLoan}/transactions/${crypto.randomUUID()}`, "PUT", {
      ...payment,principal:"25000",interest:"5000",occurredAt:"2023-12-30T10:00:00Z",
    })).status, 201);
    assert.equal((await getHistory("filter=all")).balance, report.balance, "pre-opening loan events update debt but not cash balances");
    const loans: TreasuryLoanReport = await (await request("/1/loans")).json();
    assert.equal(loans.loans.length, 2);
    assert.deepEqual(Object.fromEntries(Object.entries(loans.totals).map(([key, value]) => [key, Number(value)])),
      {received:1350000,repaid:1025000,remaining:325000,interest:25000});
    assert.equal(Number(loans.loans.find(item => item.id === loanId)?.remaining), 200000);
    const history: TreasuryLoanHistory = await (await request(`${loan}/transactions`)).json();
    assert.equal(history.entries.length, 4);
    assert.equal(Number(history.entries.find(item => item.id === paymentId)?.interest), 20000);
    assert.equal(history.hasMore, false);
    assert.equal((await request(operation(crypto.randomUUID()), "PUT", {
      ...payment, principal:"200000", interest:"0", occurredAt:"2024-03-11T11:00:00Z",
    })).status, 201);
    const repaid: TreasuryLoanReport = await (await request("/1/loans")).json();
    assert.equal(Number(repaid.loans.find(item => item.id === loanId)?.remaining), 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await db.close();
  }
});
