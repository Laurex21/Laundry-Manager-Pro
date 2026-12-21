-- Additive only. Historical orders keep their original pricing and receipt.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS intake jsonb;
CREATE TABLE IF NOT EXISTS site_transport_rates (
  site_id integer PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  config jsonb NOT NULL
);
