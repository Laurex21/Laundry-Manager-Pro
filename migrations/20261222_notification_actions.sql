-- Persistent, agency-shared triage only. No customer, payment or order is updated.
CREATE TABLE IF NOT EXISTS agency_notification_actions (
 site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 event_key text NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 handled boolean NOT NULL DEFAULT false,
 snoozed_until timestamptz,
 actor_user_id varchar NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (site_id,event_key),
 CHECK (NOT handled OR snoozed_until IS NULL)
);
