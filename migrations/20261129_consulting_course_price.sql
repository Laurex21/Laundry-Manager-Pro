BEGIN;
ALTER TABLE consulting_course_live_attempts
  DROP CONSTRAINT consulting_course_live_attempts_amount_xaf_check,
  ADD CONSTRAINT consulting_course_live_attempts_amount_xaf_check
    CHECK (amount_xaf IN (100000, 150000));
COMMIT;
