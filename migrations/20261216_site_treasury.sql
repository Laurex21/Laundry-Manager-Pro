BEGIN;

CREATE TABLE IF NOT EXISTS public.site_treasury_books (
  site_id integer PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL,
  reporting_timezone text NOT NULL,
  currency varchar(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  cash_opening numeric(18,6) NOT NULL CHECK (cash_opening >= 0),
  bank_opening numeric(18,6) NOT NULL,
  mobile_opening numeric(18,6) NOT NULL CHECK (mobile_opening >= 0),
  created_by varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.site_treasury_movements (
  site_id integer NOT NULL REFERENCES public.site_treasury_books(site_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('contribution', 'transfer')),
  debit text CHECK (debit IN ('cash', 'bank', 'mobile')),
  credit text NOT NULL CHECK (credit IN ('cash', 'bank', 'mobile')),
  amount numeric(18,6) NOT NULL CHECK (amount > 0),
  occurred_at timestamptz NOT NULL,
  reference varchar(160),
  created_by varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, id),
  CHECK ((kind = 'contribution' AND debit IS NULL)
      OR (kind = 'transfer' AND debit IS NOT NULL AND debit <> credit))
);

CREATE INDEX IF NOT EXISTS idx_site_treasury_movements_date
  ON public.site_treasury_movements (site_id, occurred_at DESC, id);

CREATE TABLE IF NOT EXISTS public.site_treasury_allocations (
  site_id integer NOT NULL REFERENCES public.site_treasury_books(site_id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('order_payment', 'membership_payment', 'overpayment', 'expense')),
  source_id integer NOT NULL CHECK (source_id > 0),
  account text NOT NULL CHECK (account IN ('cash', 'bank', 'mobile')),
  updated_by varchar NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, source, source_id)
);

COMMIT;
