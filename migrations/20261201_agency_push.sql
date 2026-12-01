BEGIN;
CREATE TABLE agency_push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE,
  keys jsonb NOT NULL,
  sid varchar NOT NULL REFERENCES sessions(sid) ON DELETE CASCADE,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  site_id integer NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  organisation_id integer NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL,
  silent boolean NOT NULL,
  last_test timestamptz
);
CREATE INDEX agency_push_site ON agency_push_devices(site_id, organisation_id) WHERE enabled;
CREATE TABLE agency_push_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES agency_push_devices(id) ON DELETE CASCADE,
  request_id uuid,
  due timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX agency_push_device_request ON agency_push_jobs(device_id,request_id);
CREATE INDEX agency_push_due ON agency_push_jobs(due);
COMMIT;
