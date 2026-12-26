import { readFile } from "node:fs/promises";
import type { PGlite } from "@electric-sql/pglite";

export async function setupTreasury(db: PGlite) {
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
}
