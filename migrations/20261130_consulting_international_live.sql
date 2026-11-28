BEGIN;
ALTER TABLE consulting_course_live_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_coaching_live_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_consultation_live_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_launch_live_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
COMMIT;
