BEGIN;
-- One version per change. A null cost returns the service to automatic estimation.
CREATE TABLE IF NOT EXISTS margin_unit_cost_events (
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  month_key text NOT NULL CHECK (month_key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  service_id integer NOT NULL CHECK (service_id > 0),
  unit text NOT NULL CHECK (unit IN ('kg','piece')),
  revision integer NOT NULL CHECK (revision > 0),
  unit_cost numeric(14,2) CHECK (unit_cost > 0),
  actor varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, month_key, service_id, unit, revision)
);
COMMIT;
