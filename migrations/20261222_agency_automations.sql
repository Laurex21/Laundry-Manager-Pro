-- Local rules and execution journal. Keep the existing manual follow-ups and alert actions.
CREATE TABLE IF NOT EXISTS public.agency_automation_rules (
  site_id integer NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  kind text NOT NULL,
  config jsonb NOT NULL,
  time_zone text NOT NULL DEFAULT 'UTC',
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  actor_user_id varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, kind)
);
CREATE TABLE IF NOT EXISTS public.agency_automation_runs (
  site_id integer NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  kind text NOT NULL,
  rule_name text NOT NULL,
  rule_revision integer NOT NULL,
  mode text NOT NULL CHECK (mode IN ('manual','validate','internal')),
  result text NOT NULL CHECK (result IN ('task','pending','blocked','internal','error')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id,event_key)
);
CREATE INDEX IF NOT EXISTS agency_automation_runs_history
 ON public.agency_automation_runs(site_id,created_at DESC,event_key);
