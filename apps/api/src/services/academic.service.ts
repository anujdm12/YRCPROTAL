import type { DbClient } from '../db/client.js';
import { recalculateVolunteerEligibility } from './eligibility.service.js';

export function admissionYearFromRegistrationNumber(registrationNumber: string): number | null {
  const value = registrationNumber.trim().toUpperCase();
  const fourDigitYear = value.match(/^(20\d{2})/);
  if (fourDigitYear) return Number(fourDigitYear[1]);
  const twoDigitYear = value.match(/^(\d{2})(?=[A-Z])/);
  if (twoDigitYear) return 2000 + Number(twoDigitYear[1]);
  return null;
}

export async function resolveCurrentBatchSemester(
  db: DbClient,
  registrationNumber: string,
  fallbackBatchId?: string | null,
) {
  const admissionYear = admissionYearFromRegistrationNumber(registrationNumber);
  const result = await db.query<{
    batch_id: string; batch_name: string; batch_code: string; semester_id: string;
    batch_semester_id: string; semester_number: number;
  }>(
    `SELECT ab.id AS batch_id, ab.name AS batch_name, ab.batch_code, bs.semester_id,
            bs.id AS batch_semester_id, s.semester_number
     FROM academic_batches ab
     JOIN batch_semesters bs ON bs.batch_id = ab.id AND bs.is_current = TRUE
     JOIN semesters s ON s.id = bs.semester_id
     WHERE ab.status IN ('ACTIVE', 'UPCOMING') AND s.semester_number BETWEEN 1 AND 6
       AND (($2::uuid IS NOT NULL AND ab.id = $2)
            OR ($2::uuid IS NULL AND $1::int IS NOT NULL
                AND (ab.start_year = $1 OR ab.batch_code = $1::text)))
     LIMIT 2`,
    [admissionYear, fallbackBatchId ?? null],
  );
  return result.rows.length === 1 ? result.rows[0] : null;
}

export async function initializeVolunteerSemesterEligibility(db: DbClient, volunteerId: string, batchId: string) {
  const slots = await db.query<{ id: string }>(
    `SELECT bs.id FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
     WHERE bs.batch_id = $1 AND s.semester_number BETWEEN 1 AND 6 ORDER BY s.semester_number`,
    [batchId],
  );
  for (const slot of slots.rows) await recalculateVolunteerEligibility(db, volunteerId, slot.id);
}
