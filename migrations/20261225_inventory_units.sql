-- Old rows have no reliable unit snapshot. Never infer it from notes or today's catalog.
BEGIN;
ALTER TABLE inventory_movements
  ADD COLUMN IF NOT EXISTS stock_unit varchar(20),
  ADD COLUMN IF NOT EXISTS input_unit varchar(20),
  ADD COLUMN IF NOT EXISTS input_quantity numeric(14,6);
COMMIT;
