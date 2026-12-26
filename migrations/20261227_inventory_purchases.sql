BEGIN;
-- One catalogue per agency. Products retain their existing free-text category.
CREATE TABLE IF NOT EXISTS inventory_categories (
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  PRIMARY KEY(site_id,name)
);
CREATE TABLE IF NOT EXISTS inventory_product_photos (
  product_id integer PRIMARY KEY REFERENCES inventory_products(id) ON DELETE CASCADE,
  jpeg text NOT NULL CHECK(length(jpeg)<=64000)
);
CREATE TABLE IF NOT EXISTS inventory_suppliers (
  id serial PRIMARY KEY,
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL, phone varchar(32) NOT NULL, address varchar(160) NOT NULL,
  rates jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 1,
  UNIQUE(site_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_name_per_site ON inventory_suppliers(site_id,lower(name));
-- Immutable snapshots of prices, names and units. Extra deliveries never change the approved order.
CREATE TABLE IF NOT EXISTS inventory_orders (
  id serial PRIMARY KEY,
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  supplier_id integer NOT NULL,
  supplier_name varchar(120) NOT NULL, currency varchar(3) NOT NULL,
  lines jsonb NOT NULL CHECK(jsonb_array_length(lines)>0),
  due_on date NOT NULL, credit_days integer NOT NULL CHECK(credit_days BETWEEN 0 AND 365),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected')),
  revision integer NOT NULL DEFAULT 1,
  FOREIGN KEY(site_id,supplier_id) REFERENCES inventory_suppliers(site_id,id),
  UNIQUE(site_id,id)
);
CREATE TABLE IF NOT EXISTS inventory_order_events (
  id serial PRIMARY KEY, site_id integer NOT NULL, order_id integer NOT NULL,
  kind text NOT NULL CHECK(kind IN ('submit','approve','reject','receive','pay')),
  actor varchar NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  reason text, lines jsonb NOT NULL DEFAULT '[]',
  amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(amount>=0),
  paid numeric(10,2) NOT NULL DEFAULT 0 CHECK(paid>=0),
  expenditure_id integer UNIQUE REFERENCES expenditures(id),
  CHECK ((paid>0)=(expenditure_id IS NOT NULL)),
  FOREIGN KEY(site_id,order_id) REFERENCES inventory_orders(site_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS inventory_order_history ON inventory_order_events(site_id,order_id,id);
-- Retries are scoped by site and actor, including creates without an order id.
CREATE TABLE IF NOT EXISTS inventory_purchase_requests (
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  request_id uuid NOT NULL, actor varchar NOT NULL, digest text NOT NULL, result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(site_id,request_id)
);
COMMIT;
