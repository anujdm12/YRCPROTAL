import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { getDb, type DbPool } from './client.js';
import {
  recalculateVolunteerEligibility,
  snapshotVolunteerSemesterEligibilityIfMissing,
} from '../services/eligibility.service.js';

export function getMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'db/migrations'),
    path.resolve(process.cwd(), '../../db/migrations'),
    path.resolve(process.cwd(), '../../../../db/migrations'),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
}

export async function runMigrations(db: DbPool, migrationsDir = getMigrationsDir()): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const appliedRes = await db.query<{ filename: string }>('SELECT filename FROM schema_migrations');
  const applied = new Set(appliedRes.rows.map((r) => r.filename));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf-8');
    await db.withTransaction(async (tx) => {
      await tx.query(sql);
      if (file === '004_remove_default_icrc_setting.sql') {
        const liveRecords = await tx.query<{ volunteer_id: string; batch_semester_id: string }>(
          `SELECT volunteer_id, batch_semester_id
           FROM eligibility_records
           WHERE is_snapshot = FALSE`,
        );
        for (const record of liveRecords.rows) {
          await recalculateVolunteerEligibility(tx, record.volunteer_id, record.batch_semester_id);
        }
      }
      if (file === '010_six_semester_academic_management.sql') {
        const records = await tx.query<{
          volunteer_id: string;
          batch_semester_id: string;
          semester_status: string;
        }>(
          `SELECT v.id AS volunteer_id, bs.id AS batch_semester_id, bs.status AS semester_status
           FROM volunteers v
           JOIN batch_semesters bs ON bs.batch_id = v.batch_id
           JOIN semesters s ON s.id = bs.semester_id
           WHERE s.semester_number BETWEEN 1 AND 6
             AND (bs.status <> 'COMPLETED' OR EXISTS (
               SELECT 1 FROM academic_enrollments ae
               WHERE ae.volunteer_id = v.id AND ae.batch_semester_id = bs.id
                 AND ae.status IN ('ENROLLED', 'COMPLETED')
             ))
           ORDER BY v.id, s.semester_number`,
        );
        for (const record of records.rows) {
          if (record.semester_status === 'COMPLETED') {
            const snapshotted = await snapshotVolunteerSemesterEligibilityIfMissing(
              tx,
              record.volunteer_id,
              record.batch_semester_id,
              'Six-semester academic structure migration',
            );
            if (!snapshotted) {
              await recalculateVolunteerEligibility(tx, record.volunteer_id, record.batch_semester_id);
            }
          } else {
            await recalculateVolunteerEligibility(tx, record.volunteer_id, record.batch_semester_id);
          }
        }
      }
      await tx.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

if (process.argv[1] && path.parse(process.argv[1]).name === 'migrate') {
  const db = getDb();
  runMigrations(db)
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations: ${applied.join(', ')}`
          : 'Database schema is already up to date.',
      );
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exitCode = 1;
    })
    .finally(() => db.close());
}
