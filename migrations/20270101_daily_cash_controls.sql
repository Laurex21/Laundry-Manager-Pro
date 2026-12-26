BEGIN;
-- A daily count is evidence, never a second treasury posting.
CREATE TABLE IF NOT EXISTS public.daily_cash_controls (
  site_id integer NOT NULL REFERENCES public.site_treasury_books(site_id) ON DELETE CASCADE,
  business_day date NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('open','submit','return','approve','resolve')),
  status text NOT NULL CHECK (status IN ('open','pending','returned','approved','anomaly','resolved')),
  actor_id varchar NOT NULL,
  actor_name text NOT NULL,
  counter_id varchar NOT NULL,
  counter_name text NOT NULL,
  note varchar(600) NOT NULL DEFAULT '',
  counted jsonb,
  snapshot jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(site_id,business_day,revision),
  CHECK ((status='open') = (counted IS NULL))
);
COMMIT;
