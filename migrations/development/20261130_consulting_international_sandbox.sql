BEGIN;
ALTER TABLE consulting_course_sandbox_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_coaching_sandbox_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_consultation_sandbox_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
ALTER TABLE consulting_launch_sandbox_attempts
  ADD COLUMN IF NOT EXISTS payment_conversion jsonb,
  ADD COLUMN IF NOT EXISTS settled_payment jsonb;
COMMIT;
