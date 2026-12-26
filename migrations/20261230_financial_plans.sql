BEGIN;
-- Versioned monthly settings only. No historical sales or cash movements are changed.
CREATE TABLE IF NOT EXISTS financial_plan_events (
 site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 month_key text NOT NULL CHECK (month_key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 revision integer NOT NULL CHECK (revision > 0),
 settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
 actor varchar NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (site_id, month_key, revision)
);
COMMIT;
