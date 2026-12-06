-- Freeze the event's semester assignment when a volunteer registers.
-- Historical participation is backfilled only when attendance records identify its semester.
ALTER TABLE event_participants
  ADD COLUMN IF NOT EXISTS batch_semester_id UUID REFERENCES batch_semesters(id) ON DELETE RESTRICT;

UPDATE event_participants ep
SET batch_semester_id = ar.batch_semester_id
FROM attendance_records ar
WHERE ep.event_id = ar.event_id AND ep.volunteer_id = ar.volunteer_id
  AND ep.batch_semester_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_event_participants_batch_semester
  ON event_participants(batch_semester_id);
