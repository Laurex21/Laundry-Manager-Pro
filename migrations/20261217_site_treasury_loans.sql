BEGIN;

CREATE TABLE IF NOT EXISTS public.site_treasury_loans (
  site_id integer NOT NULL REFERENCES public.site_treasury_books(site_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  label varchar(120) NOT NULL CHECK (length(btrim(label)) > 0),
  created_by varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, id)
);

CREATE TABLE IF NOT EXISTS public.site_treasury_loan_transactions (
  site_id integer NOT NULL,
  loan_id uuid NOT NULL,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('loan_receipt', 'loan_repayment')),
  account text NOT NULL CHECK (account IN ('cash', 'bank', 'mobile')),
  principal numeric(18,6) NOT NULL CHECK (principal >= 0),
  interest numeric(18,6) NOT NULL CHECK (interest >= 0),
  occurred_at timestamptz NOT NULL,
  reference varchar(160),
  created_by varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, id),
  FOREIGN KEY (site_id, loan_id) REFERENCES public.site_treasury_loans(site_id, id) ON DELETE CASCADE,
  CHECK ((kind = 'loan_receipt' AND principal > 0 AND interest = 0)
      OR (kind = 'loan_repayment' AND principal + interest > 0))
);

CREATE INDEX IF NOT EXISTS idx_site_treasury_loan_transactions_loan_date
  ON public.site_treasury_loan_transactions(site_id, loan_id, occurred_at DESC, id);

COMMIT;
