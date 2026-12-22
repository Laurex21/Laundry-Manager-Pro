-- Existing orders have no assignment until the first explicit allocation.
BEGIN;
CREATE TABLE IF NOT EXISTS workshop_assignments (
  id serial PRIMARY KEY,
  site_id integer NOT NULL REFERENCES sites(id),
  order_id integer NOT NULL REFERENCES orders(id),
  employee_id integer REFERENCES employees(id) ON DELETE SET NULL,
  actor_user_id varchar NOT NULL,
  assigned_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_workshop_latest
  ON workshop_assignments (site_id, order_id, id);
COMMIT;
