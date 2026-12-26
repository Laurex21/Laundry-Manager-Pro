BEGIN;
CREATE TABLE IF NOT EXISTS machine_dose_recipes (
 site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 machine_id integer NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 stage text NOT NULL CHECK(stage IN ('washing','drying')),
 revision integer NOT NULL CHECK(revision>0),
 lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array'),
 actor varchar NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,machine_id,stage,revision)
);
-- Append only. Each event contains the resulting sheet, including its pricing at approval.
CREATE TABLE IF NOT EXISTS cycle_dose_events (
 site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 cycle_id integer NOT NULL REFERENCES production_cycles(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 kind text NOT NULL CHECK(kind IN ('submit','charges','approve')),
 actor varchar NOT NULL,
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,cycle_id,revision)
);
CREATE UNIQUE INDEX IF NOT EXISTS cycle_dose_once ON cycle_dose_events(cycle_id) WHERE kind='approve';
CREATE INDEX IF NOT EXISTS cycle_product_totals ON inventory_movements(site_id,production_cycle_id,product_id) WHERE movement_type='consumption';
COMMIT;
