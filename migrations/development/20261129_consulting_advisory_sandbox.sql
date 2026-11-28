BEGIN;
CREATE TABLE IF NOT EXISTS consulting_consultation_sandbox_attempts (
  checkout_id uuid PRIMARY KEY,
  learner_id varchar NOT NULL REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('PENDING','COMPLETED','FAILED','EXPIRED','CANCELLED')),
  amount_xaf integer NOT NULL CHECK (amount_xaf = 10000),
  checkout_code text,
  redirect_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  CHECK ((status = 'COMPLETED') = (confirmed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS consulting_consultation_sandbox_one_purchase
  ON consulting_consultation_sandbox_attempts(learner_id) WHERE status IN ('PENDING','COMPLETED');
CREATE INDEX IF NOT EXISTS consulting_consultation_sandbox_history
  ON consulting_consultation_sandbox_attempts(learner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS consulting_launch_sandbox_attempts (
  checkout_id uuid PRIMARY KEY,
  learner_id varchar NOT NULL REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('PENDING','COMPLETED','FAILED','EXPIRED','CANCELLED')),
  amount_xaf integer NOT NULL CHECK (amount_xaf = 25000),
  checkout_code text,
  redirect_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  project_city text,
  project_budget integer,
  project_stage text,
  submitted_at timestamptz,
  plan_pdf bytea,
  delivered_at timestamptz,
  CHECK (submitted_at IS NULL OR (status='COMPLETED' AND project_city IS NOT NULL AND project_budget >= 0 AND project_stage IS NOT NULL)),
  CHECK ((delivered_at IS NULL) = (plan_pdf IS NULL)),
  CHECK (delivered_at IS NULL OR submitted_at IS NOT NULL),
  confirmed_at timestamptz,
  CHECK ((status = 'COMPLETED') = (confirmed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS consulting_launch_sandbox_one_purchase
  ON consulting_launch_sandbox_attempts(learner_id) WHERE status IN ('PENDING','COMPLETED');
CREATE INDEX IF NOT EXISTS consulting_launch_sandbox_history
  ON consulting_launch_sandbox_attempts(learner_id, created_at DESC);
COMMIT;
