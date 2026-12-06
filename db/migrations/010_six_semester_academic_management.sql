-- Establish six-semester batch timelines additively.
-- Existing slots, volunteers, attendance, certificates, activities, and eligibility snapshots are retained.

INSERT INTO semesters (semester_number, label) VALUES
  (1, '1st Semester'),
  (2, '2nd Semester'),
  (3, '3rd Semester'),
  (4, '4th Semester'),
  (5, '5th Semester'),
  (6, '6th Semester')
ON CONFLICT (semester_number) DO NOTHING;

WITH current_slots AS (
  SELECT bs.batch_id, s.semester_number
  FROM batch_semesters bs
  JOIN semesters s ON s.id = bs.semester_id
  WHERE bs.is_current = TRUE
), timeline AS (
  SELECT ab.id AS batch_id, ab.status AS batch_status, ab.start_year,
         s.id AS semester_id, s.semester_number,
         current_slots.semester_number AS current_number
  FROM academic_batches ab
  CROSS JOIN semesters s
  LEFT JOIN current_slots ON current_slots.batch_id = ab.id
  WHERE s.semester_number BETWEEN 1 AND 6
)
INSERT INTO batch_semesters (batch_id, semester_id, academic_year, is_current, status)
SELECT batch_id,
       semester_id,
       (start_year + ((semester_number - 1) / 2)::int)::text || '-' || (start_year + ((semester_number - 1) / 2)::int + 1)::text,
       current_number IS NULL AND semester_number = 1 AND batch_status IN ('ACTIVE', 'UPCOMING'),
       CASE
         WHEN current_number IS NOT NULL AND semester_number < current_number THEN 'COMPLETED'
         WHEN current_number IS NOT NULL AND semester_number = current_number THEN 'ACTIVE'
         WHEN current_number IS NULL AND semester_number = 1 AND batch_status IN ('ACTIVE', 'UPCOMING') THEN 'ACTIVE'
         ELSE 'UPCOMING'
       END
FROM timeline
ON CONFLICT (batch_id, semester_id) DO NOTHING;

-- Repair batches that previously had slots but no current pointer. A graduated
-- cohort points at Semester 6; other cohorts retain their earliest upcoming term.
WITH candidate AS (
  SELECT bs.id, bs.batch_id, ab.status AS batch_status,
         ROW_NUMBER() OVER (
           PARTITION BY bs.batch_id
           ORDER BY CASE WHEN ab.status = 'GRADUATED' THEN s.semester_number * -1
                           WHEN bs.status = 'ACTIVE' THEN 0
                           WHEN bs.status = 'UPCOMING' THEN 1
                           ELSE 2 END,
                    s.semester_number
         ) AS position
  FROM batch_semesters bs
  JOIN academic_batches ab ON ab.id = bs.batch_id
  JOIN semesters s ON s.id = bs.semester_id
  WHERE s.semester_number BETWEEN 1 AND 6
    AND ab.status IN ('ACTIVE', 'UPCOMING', 'ARCHIVED', 'GRADUATED')
    AND NOT EXISTS (SELECT 1 FROM batch_semesters cur WHERE cur.batch_id = bs.batch_id AND cur.is_current = TRUE)
)
UPDATE batch_semesters bs
SET is_current = TRUE,
    status = CASE WHEN c.batch_status = 'GRADUATED' THEN 'COMPLETED' ELSE 'ACTIVE' END,
    updated_at = NOW()
FROM candidate c
WHERE c.id = bs.id AND c.position = 1;

UPDATE volunteers v
SET current_semester_id = bs.semester_id, updated_at = NOW()
FROM batch_semesters bs
WHERE bs.batch_id = v.batch_id
  AND bs.is_current = TRUE
  AND v.current_semester_id <> bs.semester_id;

-- Supply a default credit policy only where a semester slot has none.
INSERT INTO credit_requirements (
  name, batch_id, semester_id, batch_semester_id,
  min_approved_activities, require_icrc_certificate, is_default, is_active
)
SELECT ab.name || ' — Sem ' || s.semester_number || ' Policy',
       ab.id, s.id, bs.id, 2, TRUE, TRUE, TRUE
FROM batch_semesters bs
JOIN academic_batches ab ON ab.id = bs.batch_id
JOIN semesters s ON s.id = bs.semester_id
LEFT JOIN credit_requirements cr ON cr.batch_semester_id = bs.id
WHERE s.semester_number BETWEEN 1 AND 6 AND cr.id IS NULL
ON CONFLICT (batch_semester_id) DO NOTHING;

-- Preserve enrollment history for completed terms and ensure currently active students
-- have an enrollment in their batch's current semester. Upcoming terms stay unenrolled.
INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status, completed_at)
SELECT v.id, bs.batch_id, bs.semester_id, bs.id,
       CASE WHEN bs.status = 'COMPLETED' THEN 'COMPLETED' ELSE 'ENROLLED' END,
       CASE WHEN bs.status = 'COMPLETED' THEN NOW() ELSE NULL END
FROM volunteers v
JOIN batch_semesters bs ON bs.batch_id = v.batch_id
JOIN academic_batches ab ON ab.id = bs.batch_id
JOIN semesters s ON s.id = bs.semester_id
WHERE s.semester_number BETWEEN 1 AND 6
  AND (
    bs.status = 'ACTIVE'
    OR (ab.status = 'GRADUATED' AND bs.is_current = TRUE)
    OR EXISTS (
      SELECT 1 FROM academic_enrollments ae
      WHERE ae.volunteer_id = v.id AND ae.batch_semester_id = bs.id
        AND ae.status IN ('ENROLLED', 'COMPLETED')
    )
    OR EXISTS (
      SELECT 1 FROM attendance_records ar
      WHERE ar.volunteer_id = v.id AND ar.batch_semester_id = bs.id
    )
    OR EXISTS (
      SELECT 1 FROM volunteer_activities va
      WHERE va.volunteer_id = v.id AND va.batch_semester_id = bs.id
    )
    OR EXISTS (
      SELECT 1 FROM certificates c
      WHERE c.volunteer_id = v.id AND c.batch_semester_id = bs.id
    )
  )
ON CONFLICT (volunteer_id, batch_semester_id) DO NOTHING;
