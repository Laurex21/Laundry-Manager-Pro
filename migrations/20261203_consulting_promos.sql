-- Reviewed migration only; never run automatically during build or startup.
BEGIN;
CREATE TABLE IF NOT EXISTS consulting_promos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  kind text NOT NULL CHECK (kind IN ('percentage','fixed')),
  value integer NOT NULL CHECK (value > 0 AND value <= 150000 AND (kind <> 'percentage' OR value <= 99)),
  products text[] NOT NULL CHECK (cardinality(products) BETWEEN 1 AND 4 AND products <@ ARRAY['course','coaching','consultation','launch']::text[]),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by varchar NOT NULL REFERENCES users(id),
  updated_by varchar NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment,code)
);
CREATE TABLE IF NOT EXISTS consulting_promo_events (
  id bigserial PRIMARY KEY,
  promo_id uuid NOT NULL REFERENCES consulting_promos(id),
  actor_id varchar NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('created','activated','disabled')),
  active boolean NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(promo_id,version)
);

-- Patch only the existing Consulting tables. Sandbox and live remain isolated.
-- Historical amounts (including old course prices) are retained exactly.
DO $migration$
DECLARE mode text; product text; target text;
BEGIN
  FOREACH mode IN ARRAY ARRAY['sandbox','live'] LOOP
    FOREACH product IN ARRAY ARRAY['course','coaching','consultation','launch'] LOOP
      target := 'consulting_' || product || '_' || mode || '_attempts';
      IF to_regclass('public.' || target) IS NULL THEN CONTINUE; END IF;
      EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS original_amount_xaf integer, ADD COLUMN IF NOT EXISTS discount_xaf integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS promo_code varchar(32)', target);
      EXECUTE format('UPDATE %I SET original_amount_xaf=amount_xaf WHERE original_amount_xaf IS NULL', target);
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', target,target || '_amount_xaf_check');
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.' || target) AND conname=target || '_promo_amount_check') THEN
        EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (amount_xaf > 0 AND discount_xaf >= 0 AND COALESCE(original_amount_xaf,amount_xaf) = amount_xaf + discount_xaf AND ((promo_code IS NULL AND discount_xaf=0) OR (promo_code IS NOT NULL AND original_amount_xaf IS NOT NULL AND discount_xaf>0)))', target,target || '_promo_amount_check');
      END IF;
    END LOOP;
  END LOOP;
END;
$migration$;
COMMIT;
