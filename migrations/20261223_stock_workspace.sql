-- Existing adjustments keep their original meaning. Only new, explicit losses
-- are marked. No backfill or rewrite of stock balances or past consumption.
BEGIN;
ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS category varchar(80);
ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS is_loss boolean NOT NULL DEFAULT false;
COMMIT;
