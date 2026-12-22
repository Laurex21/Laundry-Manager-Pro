-- Explicit, repeatable. A null instant keeps the original date-only semantics.
ALTER TABLE customer_follow_up_events
  ADD COLUMN IF NOT EXISTS next_reminder_at timestamptz;
