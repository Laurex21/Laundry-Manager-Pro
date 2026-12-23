-- Per-agency heartbeat and work queue. No customer, message or authentication data.
CREATE TABLE IF NOT EXISTS public.agency_automation_checks (
  site_id integer PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  attempted_at timestamptz,
  succeeded_at timestamptz,
  outcome text CHECK (outcome IN ('ok','failed','inactive'))
);
CREATE INDEX IF NOT EXISTS agency_automation_checks_due
  ON public.agency_automation_checks(attempted_at NULLS FIRST, site_id);
