BEGIN;
-- Personal acknowledgement of the current signal, never a change to the branch plan.
CREATE TABLE IF NOT EXISTS financial_advice_reviews (
 site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 actor varchar NOT NULL,
 month_key text NOT NULL CHECK (month_key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 rule varchar(32) NOT NULL,
 fingerprint varchar(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,actor,month_key,rule)
);
COMMIT;
