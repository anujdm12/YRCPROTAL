-- Keep prior event mappings intact and record how new events select cohorts.
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS semester_applicability VARCHAR(12) NOT NULL DEFAULT 'CUSTOM',
  ADD COLUMN IF NOT EXISTS semester_applicability_locked_at TIMESTAMPTZ;

ALTER TABLE events
  DROP CONSTRAINT IF EXISTS events_semester_applicability_check;

ALTER TABLE events
  ADD CONSTRAINT events_semester_applicability_check
  CHECK (semester_applicability IN ('ODD', 'EVEN', 'ALL', 'CUSTOM'));

COMMENT ON COLUMN events.semester_applicability IS
  'Applicability used to create the immutable event_batch_semesters mapping; CUSTOM retains legacy mappings.';
