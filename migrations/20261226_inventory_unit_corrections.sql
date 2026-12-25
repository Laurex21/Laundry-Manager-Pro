-- One approval per legacy movement. No historical backfill or change to movement rows.
BEGIN;
CREATE TABLE IF NOT EXISTS inventory_unit_corrections (
  movement_id integer PRIMARY KEY REFERENCES inventory_movements(id) ON DELETE CASCADE,
  input_unit varchar(20) NOT NULL,
  stock_unit varchar(20) NOT NULL,
  corrected_quantity numeric(14,6) NOT NULL,
  stock_before numeric(14,6) NOT NULL,
  stock_after numeric(14,6) NOT NULL,
  apply_delta boolean NOT NULL,
  reason text NOT NULL,
  approved_by varchar NOT NULL,
  approver_name text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_correction_valid CHECK (
    corrected_quantity <> 0 AND stock_before >= 0 AND stock_after >= 0
    AND (apply_delta OR stock_before = stock_after) AND length(trim(reason)) BETWEEN 8 AND 1000
  )
);
COMMIT;
