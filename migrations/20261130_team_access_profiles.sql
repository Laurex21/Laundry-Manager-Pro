BEGIN;
ALTER TABLE site_members ADD COLUMN IF NOT EXISTS access_profile jsonb;
ALTER TABLE site_invitations ADD COLUMN IF NOT EXISTS access_profile jsonb;
COMMIT;
