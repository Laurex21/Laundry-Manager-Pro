BEGIN;

CREATE TABLE IF NOT EXISTS public.site_investment_projects (
  site_id integer PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  started_on date NOT NULL CHECK (started_on >= DATE '1900-01-01'),
  reporting_timezone text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.site_investment_costs (
  site_id integer NOT NULL REFERENCES public.site_investment_projects(site_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  category text NOT NULL CHECK (category IN ('equipment', 'premises', 'stock', 'training', 'marketing', 'other')),
  label varchar(160) NOT NULL CHECK (length(trim(label)) > 0),
  document_reference varchar(180),
  paid_on date,
  amount numeric(18,6) CHECK (amount > 0),
  expense_id integer UNIQUE REFERENCES public.expenditures(id) ON DELETE CASCADE,
  PRIMARY KEY (site_id, id),
  CHECK ((expense_id IS NULL AND paid_on IS NOT NULL AND amount IS NOT NULL)
      OR (expense_id IS NOT NULL AND paid_on IS NULL AND amount IS NULL))
);

COMMIT;
