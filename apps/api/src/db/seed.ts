import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, type DbPool } from './client.js';
import { runMigrations } from './migrate.js';
import { hashPassword } from '../utils/crypto.js';

export async function seedInstitution(db: DbPool): Promise<void> {
  await runMigrations(db);

  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL ?? 'yrc.admin@kristujayanti.com';
  const adminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD ?? 'ChangeMe@KJU2026!';
  const adminName = process.env.SEED_SUPER_ADMIN_NAME ?? 'Dr. YRC Institutional Coordinator';

  await db.withTransaction(async (tx) => {
    const roleRes = await tx.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'SUPER_ADMIN' LIMIT 1`,
    );
    const superAdminRoleId = roleRes.rows[0]?.id;
    if (!superAdminRoleId) {
      throw new Error('SUPER_ADMIN role not found. Ensure core migrations have run.');
    }

    const existingUser = await tx.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [adminEmail],
    );

    let adminId = existingUser.rows[0]?.id;
    if (!adminId) {
      const passwordHash = await hashPassword(adminPassword);
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, role_id, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         RETURNING id`,
        [adminEmail.toLowerCase(), passwordHash, adminName, superAdminRoleId],
      );
      adminId = inserted.rows[0].id;
    }

    // Seed KJU academic departments only if none exist yet
    const deptCount = await tx.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM departments`);
    if (Number(deptCount.rows[0].count) === 0) {
      const kjuDepts = [
        ['CS', 'Computer Science', 'School of Computational & Physical Sciences (BCA, B.Sc CS, MCA, M.Sc CS)'],
        ['COMM', 'Commerce', 'School of Commerce (B.Com, B.Com Honours, M.Com)'],
        ['MGMT', 'Management', 'School of Management (BBA, MBA)'],
        ['LS', 'Life Sciences', 'Department of Life Sciences (B.Sc Biotechnology, Microbiology, Genetics)'],
        ['HUM', 'Humanities', 'School of Humanities & Social Sciences (BA, MSW, Psychology)'],
        ['LAW', 'Law', 'Kristu Jayanti College of Law (BA LLB, BBA LLB, B.Com LLB)'],
      ];
      for (const [code, name, description] of kjuDepts) {
        await tx.query(
          `INSERT INTO departments (code, name, description, status, created_by)
           VALUES ($1, $2, $3, 'ACTIVE', $4)
           ON CONFLICT (code) DO NOTHING`,
          [code, name, description, adminId],
        );
      }
    }

    // Seed initial academic batches (2026 & 2027) only if none exist yet
    const batchCount = await tx.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM academic_batches`);
    if (Number(batchCount.rows[0].count) === 0) {
      const semRes = await tx.query<{ id: string; semester_number: number }>(
        `SELECT id, semester_number FROM semesters ORDER BY semester_number ASC`,
      );
      const semMap = new Map(semRes.rows.map((s) => [s.semester_number, s.id]));

      const batches = [
        { code: '2026', name: '2026 Admission Batch', start: 2026, end: 2029, currentSem: 3 },
        { code: '2027', name: '2027 Admission Batch', start: 2027, end: 2030, currentSem: 1 },
      ];

      for (const b of batches) {
        const bRes = await tx.query<{ id: string }>(
          `INSERT INTO academic_batches (batch_code, name, start_year, end_year, status, created_by)
           VALUES ($1, $2, $3, $4, 'ACTIVE', $5)
           RETURNING id`,
          [b.code, b.name, b.start, b.end, adminId],
        );
        const batchId = bRes.rows[0].id;

        for (let num = 1; num <= 6; num++) {
          const semId = semMap.get(num);
          if (!semId) continue;
          const isCurrent = num === b.currentSem;
          const status = num < b.currentSem ? 'COMPLETED' : isCurrent ? 'ACTIVE' : 'UPCOMING';
          const acadYearStart = b.start + Math.floor((num - 1) / 2);
          const bsRes = await tx.query<{ id: string }>(
            `INSERT INTO batch_semesters (batch_id, semester_id, academic_year, is_current, status)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id`,
            [batchId, semId, `${acadYearStart}-${acadYearStart + 1}`, isCurrent, status],
          );
          if (isCurrent) {
            await tx.query(
              `INSERT INTO credit_requirements (name, batch_id, semester_id, batch_semester_id, min_approved_activities, require_icrc_certificate, is_default, is_active, created_by)
               VALUES ($1, $2, $3, $4, 2, TRUE, TRUE, TRUE, $5)
               ON CONFLICT (batch_semester_id) DO NOTHING`,
              [`${b.name} — Sem ${num} Credit Policy`, batchId, semId, bsRes.rows[0].id, adminId],
            );
          }
        }
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = getDb();
  seedInstitution(db)
    .then(() => {
      console.log('Seeded Kristu Jayanti University (KJU) YRC SYS 2.0 institutional baseline.');
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(() => db.close());
}
