import serverless from 'serverless-http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { DbPool } from '../db/client.js';
import { seedInstitution } from '../db/seed.js';
import { recalculateVolunteerEligibility } from '../services/eligibility.service.js';
import { signAccessToken } from '../utils/crypto.js';
import { createTestPglitePool } from './pglite-adapter.js';

type TestClient = ReturnType<typeof createInProcessClient>;

function createInProcessClient(db: DbPool) {
  const handler = serverless(createApp(db, { disableRateLimit: true }));

  async function send(method: string, urlPath: string, body?: unknown, token?: string) {
    const [path, query] = urlPath.split('?');
    const queryStringParameters = Object.fromEntries(new URLSearchParams(query ?? '').entries());
    const headers: Record<string, string> = { host: 'localhost' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = (await handler({
      httpMethod: method,
      path,
      queryStringParameters,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      isBase64Encoded: false,
    }, {})) as { statusCode: number; body?: string };
    let parsed: any;
    try {
      parsed = JSON.parse(response.body ?? '');
    } catch {
      parsed = response.body ?? '';
    }
    return { status: response.statusCode, body: parsed };
  }

  return {
    get: (path: string, token?: string) => send('GET', path, undefined, token),
    post: (path: string, body?: unknown, token?: string) => send('POST', path, body, token),
    patch: (path: string, body?: unknown, token?: string) => send('PATCH', path, body, token),
  };
}

async function accessTokenFor(db: DbPool, email: string, roleCode: string, departmentCodes: string[] = []) {
  const role = await db.query<{ id: string }>('SELECT id FROM roles WHERE code = $1', [roleCode]);
  if (!role.rows[0]) throw new Error(`Test role is missing: ${roleCode}`);
  const user = await db.query<{ id: string; token_version: number }>(
    `INSERT INTO users (email, password_hash, full_name, role_id, status, token_version)
     VALUES ($1, 'test-hash-not-used', $2, $3, 'ACTIVE', 0)
     RETURNING id, token_version`,
    [email, `Test ${roleCode}`, role.rows[0].id],
  );

  for (const code of departmentCodes) {
    const department = await db.query<{ id: string }>('SELECT id FROM departments WHERE code = $1', [code]);
    if (!department.rows[0]) throw new Error(`Test department is missing: ${code}`);
    await db.query(
      `INSERT INTO department_assignments (user_id, department_id, role_id, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [user.rows[0].id, department.rows[0].id, role.rows[0].id],
    );
  }
  return { id: user.rows[0].id, token: signAccessToken(user.rows[0].id, user.rows[0].token_version) };
}

async function getSeedAdminToken(db: DbPool) {
  const admin = await db.query<{ id: string; token_version: number }>(
    `SELECT u.id, u.token_version FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.code = 'SUPER_ADMIN' ORDER BY u.created_at LIMIT 1`,
  );
  if (!admin.rows[0]) throw new Error('Seed Super Admin is missing.');
  return signAccessToken(admin.rows[0].id, admin.rows[0].token_version);
}

async function createVolunteer(db: DbPool, options: { batchCode?: string; departmentCode?: string } = {}) {
  const batch = await db.query<{ id: string }>(
    'SELECT id FROM academic_batches WHERE batch_code = $1',
    [options.batchCode ?? '2026'],
  );
  const department = await db.query<{ id: string }>(
    'SELECT id FROM departments WHERE code = $1',
    [options.departmentCode ?? 'CA'],
  );
  const volunteerRole = await db.query<{ id: string }>("SELECT id FROM roles WHERE code = 'VOLUNTEER'");
  const currentSlot = await db.query<{ semester_id: string; batch_semester_id: string }>(
    `SELECT bs.semester_id, bs.id AS batch_semester_id
     FROM batch_semesters bs WHERE bs.batch_id = $1 AND bs.is_current = TRUE`,
    [batch.rows[0].id],
  );
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const user = await db.query<{ id: string; token_version: number }>(
    `INSERT INTO users (email, password_hash, full_name, role_id, status, token_version)
     VALUES ($1, 'test-hash-not-used', 'Isolated Test Volunteer', $2, 'ACTIVE', 0)
     RETURNING id, token_version`,
    [`volunteer-${suffix}@example.invalid`, volunteerRole.rows[0].id],
  );
  const volunteer = await db.query<{ id: string }>(
    `INSERT INTO volunteers (
       user_id, full_name, registration_number, department_id, course, batch_id,
       current_semester_id, email, mobile_number, qr_token
     ) VALUES ($1, 'Isolated Test Volunteer', $2, $3, 'BCA', $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      user.rows[0].id,
      `TEST-${suffix}`,
      department.rows[0].id,
      batch.rows[0].id,
      currentSlot.rows[0].semester_id,
      `volunteer-${suffix}@example.invalid`,
      `9${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`,
      `YRC-TEST-${suffix}`,
    ],
  );
  await db.query(
    `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
     VALUES ($1, $2, $3, $4, 'ENROLLED')`,
    [volunteer.rows[0].id, batch.rows[0].id, currentSlot.rows[0].semester_id, currentSlot.rows[0].batch_semester_id],
  );
  return {
    id: volunteer.rows[0].id,
    userId: user.rows[0].id,
    batchId: batch.rows[0].id,
    currentBatchSemesterId: currentSlot.rows[0].batch_semester_id,
    token: signAccessToken(user.rows[0].id, user.rows[0].token_version),
  };
}

async function createBatchWithCurrentSemester(db: DbPool, adminId: string, semesterNumber: number, index: number) {
  const batch = await db.query<{ id: string }>(
    `INSERT INTO academic_batches (batch_code, name, start_year, end_year, status, created_by)
     VALUES ($1, $2, $3, $4, 'ACTIVE', $5) RETURNING id`,
    [`ISO-${semesterNumber}-${index}`, `Isolated Semester ${semesterNumber} Batch ${index}`, 2030 + index, 2033 + index, adminId],
  );
  const definitions = await db.query<{ id: string; semester_number: number }>(
    'SELECT id, semester_number FROM semesters WHERE semester_number BETWEEN 1 AND 6 ORDER BY semester_number',
  );
  for (const definition of definitions.rows) {
    const isCurrent = definition.semester_number === semesterNumber;
    await db.query(
      `INSERT INTO batch_semesters (batch_id, semester_id, academic_year, is_current, status)
       VALUES ($1, $2, '2030-2031', $3, $4)`,
      [batch.rows[0].id, definition.id, isCurrent, definition.semester_number < semesterNumber ? 'COMPLETED' : isCurrent ? 'ACTIVE' : 'UPCOMING'],
    );
  }
  return batch.rows[0].id;
}

async function ensureOneCurrentBatchForEachSemester(db: DbPool, adminId: string) {
  const existing = await db.query<{ semester_number: number }>(
    `SELECT s.semester_number FROM batch_semesters bs
     JOIN semesters s ON s.id = bs.semester_id WHERE bs.is_current = TRUE`,
  );
  const covered = new Set(existing.rows.map((row) => Number(row.semester_number)));
  for (let semesterNumber = 1; semesterNumber <= 6; semesterNumber++) {
    if (!covered.has(semesterNumber)) {
      await createBatchWithCurrentSemester(db, adminId, semesterNumber, semesterNumber);
    }
  }
}

async function createTestEvent(
  db: DbPool,
  client: TestClient,
  adminToken: string,
  title: string,
  applicability: 'ODD' | 'EVEN' | 'ALL',
) {
  const category = await db.query<{ id: string }>('SELECT id FROM event_categories ORDER BY name LIMIT 1');
  return client.post('/api/v1/events', {
    title,
    description: `An isolated ${applicability} applicability event for PGlite testing.`,
    categoryId: category.rows[0].id,
    departmentId: null,
    eventDate: new Date().toISOString(),
    location: 'PGlite Test',
    status: 'PUBLISHED',
    semesterApplicability: applicability,
  }, adminToken);
}

describe('isolated six-semester batch management workflows (PGlite only)', () => {
  let db: DbPool | undefined;
  let client: TestClient;
  let adminToken: string;
  let adminId: string;

  beforeEach(async () => {
    db = await createTestPglitePool();
    try {
      await seedInstitution(db);
      client = createInProcessClient(db);
      const admin = await db.query<{ id: string }>(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
         WHERE r.code = 'SUPER_ADMIN' ORDER BY u.created_at LIMIT 1`,
      );
      adminId = admin.rows[0].id;
      adminToken = await getSeedAdminToken(db);
    } catch (error) {
      await db.close();
      db = undefined;
      throw error;
    }
  });

  afterEach(async () => {
    if (db) {
      await db.close();
      db = undefined;
    }
  });

  it('creates a batch with six slots and rejects invalid semester/year values without partial rows', async () => {
    const created = await client.post('/api/v1/batches', {
      batchCode: 'ISO-CREATE-01', name: 'Isolated Creation Batch', startYear: 2032,
      endYear: 2035, totalSemesters: 6, initialSemesterNumber: 2,
    }, adminToken);
    expect(created.status).toBe(201);

    const slots = await db!.query<{ semester_number: number; status: string; is_current: boolean }>(
      `SELECT s.semester_number, bs.status, bs.is_current
       FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 ORDER BY s.semester_number`,
      [created.body.data.id],
    );
    expect(slots.rows).toHaveLength(6);
    expect(slots.rows.filter((slot) => slot.is_current).map((slot) => slot.semester_number)).toEqual([2]);
    expect(slots.rows.filter((slot) => slot.status === 'COMPLETED').map((slot) => slot.semester_number)).toEqual([1]);

    const beforeInvalid = await db!.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM academic_batches',
    );
    const apiErrorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let invalidYears: Awaited<ReturnType<typeof client.post>>;
    let invalidSemester: Awaited<ReturnType<typeof client.post>>;
    try {
      invalidYears = await client.post('/api/v1/batches', {
        batchCode: 'ISO-CREATE-YEARS', name: 'Invalid Years Batch', startYear: 2035,
        endYear: 2032, totalSemesters: 6, initialSemesterNumber: 1,
      }, adminToken);
      invalidSemester = await client.post('/api/v1/batches', {
        batchCode: 'ISO-CREATE-BAD', name: 'Invalid Semester Batch', startYear: 2032,
        endYear: 2035, totalSemesters: 6, initialSemesterNumber: 7,
      }, adminToken);
    } finally {
      apiErrorLog.mockRestore();
    }
    const afterInvalid = await db!.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM academic_batches',
    );
    expect(invalidYears!.status).toBe(400);
    expect(afterInvalid.rows[0].count).toBe(beforeInvalid.rows[0].count);
    expect(invalidSemester!.status).toBe(400);
  });

  it('keeps exactly semesters 1–6 and one current semester for every seeded batch', async () => {
    const definitions = await db!.query<{ semester_number: number }>(
      'SELECT semester_number FROM semesters WHERE semester_number BETWEEN 1 AND 6 ORDER BY semester_number',
    );
    expect(definitions.rows.map((row) => Number(row.semester_number))).toEqual([1, 2, 3, 4, 5, 6]);

    const batches = await db!.query<{ batch_code: string; total_slots: number; current_slots: number; semester_numbers: number[] }>(
      `SELECT ab.batch_code, COUNT(bs.id)::int AS total_slots,
              COUNT(bs.id) FILTER (WHERE bs.is_current)::int AS current_slots,
              ARRAY_AGG(s.semester_number ORDER BY s.semester_number) AS semester_numbers
       FROM academic_batches ab
       LEFT JOIN batch_semesters bs ON bs.batch_id = ab.id
       LEFT JOIN semesters s ON s.id = bs.semester_id AND s.semester_number BETWEEN 1 AND 6
       GROUP BY ab.id ORDER BY ab.batch_code`,
    );
    expect(batches.rows.length).toBeGreaterThan(0);
    for (const batch of batches.rows) {
      expect(batch.total_slots, batch.batch_code).toBe(6);
      expect(batch.current_slots, batch.batch_code).toBe(1);
      expect(batch.semester_numbers, batch.batch_code).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it('advances only to the next semester and preserves completed enrollment and eligibility history', async () => {
    const volunteer = await createVolunteer(db!);
    const sem2 = await db!.query<{ id: string; semester_id: string }>(
      `SELECT bs.id, bs.semester_id FROM batch_semesters bs
       JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND s.semester_number = 2`,
      [volunteer.batchId],
    );
    await db!.query(
      `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status, completed_at)
       VALUES ($1, $2, $3, $4, 'COMPLETED', NOW())`,
      [volunteer.id, volunteer.batchId, sem2.rows[0].semester_id, sem2.rows[0].id],
    );
    await db!.query(
      `INSERT INTO eligibility_records (volunteer_id, batch_semester_id, status, is_snapshot, snapshot_reason)
       VALUES ($1, $2, 'ELIGIBLE', TRUE, 'pre-existing isolated history')`,
      [volunteer.id, sem2.rows[0].id],
    );
    const priorSnapshot = await db!.query<{ id: string; status: string }>(
      `SELECT id, status FROM eligibility_records
       WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = TRUE`,
      [volunteer.id, sem2.rows[0].id],
    );
    await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);

    const advanced = await client.post(`/api/v1/batches/${volunteer.batchId}/advance-semester`, {}, adminToken);
    expect(advanced.status).toBe(200);
    expect(advanced.body.data.currentSemester).toBe(4);

    const sem3 = await db!.query<{ id: string; status: string }>(
      `SELECT bs.id, bs.status FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND s.semester_number = 3`,
      [volunteer.batchId],
    );
    const currentPointer = await db!.query<{ semester_number: number }>(
      `SELECT s.semester_number FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND bs.is_current = TRUE`,
      [volunteer.batchId],
    );
    expect(currentPointer.rows.map((row) => Number(row.semester_number))).toEqual([4]);
    expect(sem3.rows[0].status).toBe('COMPLETED');

    const enrollments = await db!.query<{ semester_number: number; status: string }>(
      `SELECT s.semester_number, ae.status FROM academic_enrollments ae
       JOIN batch_semesters bs ON bs.id = ae.batch_semester_id
       JOIN semesters s ON s.id = bs.semester_id
       WHERE ae.volunteer_id = $1 ORDER BY s.semester_number`,
      [volunteer.id],
    );
    expect(enrollments.rows.map((row) => [Number(row.semester_number), row.status])).toEqual([
      [2, 'COMPLETED'], [3, 'COMPLETED'], [4, 'ENROLLED'],
    ]);
    const preservedSnapshot = await db!.query<{ id: string; status: string }>(
      `SELECT id, status FROM eligibility_records
       WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = TRUE`,
      [volunteer.id, sem2.rows[0].id],
    );
    expect(preservedSnapshot.rows).toEqual(priorSnapshot.rows);
    const sem3Snapshots = await db!.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM eligibility_records
       WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = TRUE`,
      [volunteer.id, sem3.rows[0].id],
    );
    expect(Number(sem3Snapshots.rows[0].count)).toBe(1);
  });

  it('selects only current odd-semester batches 1, 3, and 5 for odd applicability', async () => {
    await createBatchWithCurrentSemester(db!, adminId, 5, 51);
    const preview = await client.get('/api/v1/events/semester-applicability?applicability=ODD', adminToken);
    expect(preview.status).toBe(200);
    expect(preview.body.data.map((row: { semester_number: number }) => Number(row.semester_number)).sort()).toEqual([1, 3, 5]);

    const event = await createTestEvent(db!, client, adminToken, 'Odd Semester Mapping Test', 'ODD');
    expect(event.status).toBe(201);
    const mapped = await db!.query<{ semester_number: number }>(
      `SELECT s.semester_number FROM event_batch_semesters ebs
       JOIN semesters s ON s.id = ebs.semester_id WHERE ebs.event_id = $1 ORDER BY s.semester_number`,
      [event.body.data.id],
    );
    expect(mapped.rows.map((row) => Number(row.semester_number))).toEqual([1, 3, 5]);
  });

  it('selects only current even-semester batches 2, 4, and 6 for even applicability', async () => {
    await createBatchWithCurrentSemester(db!, adminId, 2, 62);
    await createBatchWithCurrentSemester(db!, adminId, 4, 64);
    await createBatchWithCurrentSemester(db!, adminId, 6, 66);
    const preview = await client.get('/api/v1/events/semester-applicability?applicability=EVEN', adminToken);
    expect(preview.status).toBe(200);
    expect(preview.body.data.map((row: { semester_number: number }) => Number(row.semester_number)).sort()).toEqual([2, 4, 6]);

    const event = await createTestEvent(db!, client, adminToken, 'Even Semester Mapping Test', 'EVEN');
    expect(event.status).toBe(201);
    const mapped = await db!.query<{ semester_number: number }>(
      `SELECT s.semester_number FROM event_batch_semesters ebs
       JOIN semesters s ON s.id = ebs.semester_id WHERE ebs.event_id = $1 ORDER BY s.semester_number`,
      [event.body.data.id],
    );
    expect(mapped.rows.map((row) => Number(row.semester_number))).toEqual([2, 4, 6]);
  });

  it('maps an ALL-applicability event to every semester from 1 through 6', async () => {
    await ensureOneCurrentBatchForEachSemester(db!, adminId);
    const allEvent = await createTestEvent(db!, client, adminToken, 'All Semester Isolated Event', 'ALL');
    expect(allEvent.status).toBe(201);
    const allMappings = await db!.query<{ semester_number: number }>(
      `SELECT s.semester_number FROM event_batch_semesters ebs
       JOIN semesters s ON s.id = ebs.semester_id WHERE ebs.event_id = $1
       ORDER BY s.semester_number`,
      [allEvent.body.data.id],
    );
    expect(allMappings.rows.map((row) => Number(row.semester_number))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('preserves a CUSTOM event semester mapping when its batch progresses', async () => {
    const category = await db!.query<{ id: string }>('SELECT id FROM event_categories ORDER BY name LIMIT 1');
    const batch = await db!.query<{ id: string }>("SELECT id FROM academic_batches WHERE batch_code = '2027'");
    const sem1 = await db!.query<{ id: string; semester_id: string }>(
      `SELECT bs.id, bs.semester_id FROM batch_semesters bs
       JOIN semesters s ON s.id = bs.semester_id WHERE bs.batch_id = $1 AND s.semester_number = 1`,
      [batch.rows[0].id],
    );
    const custom = await db!.query<{ id: string }>(
      `INSERT INTO events (title, description, category_id, event_date, location, status, semester_applicability, created_by)
       VALUES ('Legacy Custom Isolated Event', 'A fixed custom mapping used to validate historical applicability.', $1, NOW(), 'PGlite Test', 'PUBLISHED', 'CUSTOM', $2)
       RETURNING id`,
      [category.rows[0].id, adminId],
    );
    await db!.query(
      `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
       VALUES ($1, $2, $3, $4)`,
      [custom.rows[0].id, batch.rows[0].id, sem1.rows[0].semester_id, sem1.rows[0].id],
    );
    const advanced = await client.post(`/api/v1/batches/${batch.rows[0].id}/advance-semester`, {}, adminToken);
    expect(advanced.status).toBe(200);
    const fixedMapping = await db!.query<{ batch_semester_id: string; semester_number: number }>(
      `SELECT ebs.batch_semester_id, s.semester_number FROM event_batch_semesters ebs
       JOIN semesters s ON s.id = ebs.semester_id WHERE ebs.event_id = $1 AND ebs.batch_id = $2`,
      [custom.rows[0].id, batch.rows[0].id],
    );
    expect(fixedMapping.rows).toEqual([{ batch_semester_id: sem1.rows[0].id, semester_number: 1 }]);
  });

  it('snapshots participant semester at registration and keeps it unchanged after progression', async () => {
    const volunteer = await createVolunteer(db!);
    const category = await db!.query<{ id: string }>('SELECT id FROM event_categories ORDER BY name LIMIT 1');
    const event = await client.post('/api/v1/events', {
      title: 'Odd Semester Participation Test', description: 'An odd semester event for isolated historical testing.',
      categoryId: category.rows[0].id, departmentId: null, eventDate: new Date().toISOString(),
      location: 'PGlite Test', status: 'PUBLISHED', semesterApplicability: 'ODD',
    }, adminToken);
    expect(event.status).toBe(201);
    const registered = await client.post(`/api/v1/events/${event.body.data.id}/register`, {}, volunteer.token);
    expect(registered.status).toBe(201);

    const before = await db!.query<{ batch_semester_id: string }>(
      'SELECT batch_semester_id FROM event_participants WHERE event_id = $1 AND volunteer_id = $2',
      [event.body.data.id, volunteer.id],
    );
    expect(before.rows[0].batch_semester_id).toBe(volunteer.currentBatchSemesterId);
    const advanced = await client.post(`/api/v1/batches/${volunteer.batchId}/advance-semester`, {}, adminToken);
    expect(advanced.status).toBe(200);
    const after = await db!.query<{ batch_semester_id: string }>(
      'SELECT batch_semester_id FROM event_participants WHERE event_id = $1 AND volunteer_id = $2',
      [event.body.data.id, volunteer.id],
    );
    expect(after.rows[0].batch_semester_id).toBe(before.rows[0].batch_semester_id);
  });

  it('shares CA and CSTD scope for both Department Leaders and Joint Secretaries', async () => {
    for (const roleCode of ['DEPARTMENT_LEADER', 'JOINT_SECRETARY']) {
      for (const sourceDepartment of ['CA', 'CSTD']) {
        const email = `${roleCode.toLowerCase()}-${sourceDepartment.toLowerCase()}@example.invalid`;
        const account = await accessTokenFor(db!, email, roleCode, [sourceDepartment]);
        const me = await client.get('/api/v1/auth/me', account.token);
        expect(me.status).toBe(200);
        const departments = await db!.query<{ id: string }>(
          "SELECT id FROM departments WHERE code IN ('CA', 'CSTD') ORDER BY code",
        );
        expect([...me.body.data.user.departmentIds].sort()).toEqual(departments.rows.map((row) => row.id).sort());
      }
    }
  });

  it('allows Department Admin accounts to create and manage their own batches', async () => {
    const deptAdmin = await accessTokenFor(db!, 'batch-admin@example.invalid', 'DEPARTMENT_ADMIN', ['CA']);
    const created = await client.post('/api/v1/batches', {
      batchCode: 'ISO-DEPT-ADMIN', name: 'Department Admin Batch', startYear: 2036,
      endYear: 2039, totalSemesters: 6, initialSemesterNumber: 1,
    }, deptAdmin.token);
    expect(created.status).toBe(201);
    const updated = await client.patch(`/api/v1/batches/${created.body.data.id}`, {
      name: 'Department Admin Managed Batch',
    }, deptAdmin.token);
    expect(updated.status).toBe(200);
    const permission = await db!.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
         WHERE r.code = 'DEPARTMENT_ADMIN' AND p.code = 'batches:manage'
       ) AS present`,
    );
    expect(permission.rows[0].present).toBe(true);
  });

  it('scopes empty-batch requirements by the creator department for view, draft, and publish', async () => {
    const caAdmin = await accessTokenFor(db!, 'empty-batch-ca-admin@example.invalid', 'DEPARTMENT_ADMIN', ['CA']);
    const commAdmin = await accessTokenFor(db!, 'empty-batch-comm-admin@example.invalid', 'DEPARTMENT_ADMIN', ['COMM']);
    const createEmptyBatch = async (token: string, suffix: string) => {
      const response = await client.post('/api/v1/batches', {
        batchCode: `EMPTY-${suffix}`, name: `Empty ${suffix} Batch`, startYear: 2038,
        endYear: 2041, totalSemesters: 6, initialSemesterNumber: 1,
      }, token);
      expect(response.status).toBe(201);
      const slots = await db!.query<{ id: string }>(
        'SELECT id FROM batch_semesters WHERE batch_id = $1 ORDER BY id', [response.body.data.id],
      );
      expect(slots.rows).toHaveLength(6);
      const volunteers = await db!.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM volunteers WHERE batch_id = $1', [response.body.data.id],
      );
      expect(volunteers.rows[0].count).toBe(0);
      return { batchId: response.body.data.id, slots: slots.rows };
    };

    const caBatch = await createEmptyBatch(caAdmin.token, 'CA');
    const commBatch = await createEmptyBatch(commAdmin.token, 'COMM');
    const caRequirements = await client.get('/api/v1/eligibility/requirements', caAdmin.token);
    expect(caRequirements.status).toBe(200);
    expect(caRequirements.body.data.map((row: { batch_semester_id: string }) => row.batch_semester_id))
      .toEqual(expect.arrayContaining(caBatch.slots.map((row) => row.id)));
    expect(caRequirements.body.data.some((row: { batch_id: string }) => row.batch_id === commBatch.batchId)).toBe(false);
    const commRequirements = await client.get('/api/v1/eligibility/requirements', commAdmin.token);
    expect(commRequirements.status).toBe(200);
    expect(commRequirements.body.data.some((row: { batch_id: string }) => row.batch_id === caBatch.batchId)).toBe(false);

    const caDraft = await client.post('/api/v1/eligibility/requirements/drafts', {
      batchSemesterId: caBatch.slots[0].id, minApprovedActivities: 3,
    }, caAdmin.token);
    expect(caDraft.status).toBe(201);
    const caPublished = await client.post(
      `/api/v1/eligibility/requirements/versions/${caDraft.body.data.versionId}/publish`, {}, caAdmin.token,
    );
    expect(caPublished.status).toBe(200);
    expect(caPublished.body.data.recalculatedCount).toBe(0);

    const commDraft = await client.post('/api/v1/eligibility/requirements/drafts', {
      batchSemesterId: commBatch.slots[0].id, minApprovedActivities: 2,
    }, commAdmin.token);
    expect(commDraft.status).toBe(201);
    const deniedDraft = await client.post('/api/v1/eligibility/requirements/drafts', {
      batchSemesterId: commBatch.slots[0].id, minApprovedActivities: 4,
    }, caAdmin.token);
    expect(deniedDraft.status).toBe(404);
    const deniedPublish = await client.post(
      `/api/v1/eligibility/requirements/versions/${commDraft.body.data.versionId}/publish`, {}, caAdmin.token,
    );
    expect(deniedPublish.status).toBe(404);

    const superAdminRequirements = await client.get('/api/v1/eligibility/requirements', adminToken);
    expect(superAdminRequirements.body.data.some((row: { batch_id: string }) => row.batch_id === commBatch.batchId)).toBe(true);
  });

  it('calculates credit eligibility independently for each semester policy', async () => {
    const volunteer = await createVolunteer(db!);
    const slots = await db!.query<{ id: string; semester_number: number }>(
      `SELECT bs.id, s.semester_number FROM batch_semesters bs
       JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND s.semester_number IN (2, 3) ORDER BY s.semester_number`,
      [volunteer.batchId],
    );
    const sem2 = slots.rows.find((slot) => Number(slot.semester_number) === 2)!;
    const sem3 = slots.rows.find((slot) => Number(slot.semester_number) === 3)!;
    for (const [slot, minimum] of [[sem2, 0], [sem3, 2]] as const) {
      const requirement = await db!.query<{ id: string }>(
        `INSERT INTO credit_requirements (name, batch_id, semester_id, batch_semester_id, min_approved_activities, require_icrc_certificate, is_active)
         SELECT 'Isolated semester test', batch_id, semester_id, id, $2, FALSE, TRUE
         FROM batch_semesters WHERE id = $1
         ON CONFLICT (batch_semester_id) DO UPDATE SET min_approved_activities = EXCLUDED.min_approved_activities, is_active = TRUE
         RETURNING id`, [slot.id, minimum],
      );
      await db!.query(
        `INSERT INTO credit_requirement_versions (requirement_id, version_number, state, configuration)
         VALUES ($1, 1, 'PUBLISHED', $2::jsonb)`,
        [requirement.rows[0].id, JSON.stringify({ minApprovedActivities: minimum })],
      );
    }

    const previousTerm = await recalculateVolunteerEligibility(db!, volunteer.id, sem2.id);
    const currentTerm = await recalculateVolunteerEligibility(db!, volunteer.id, sem3.id);
    expect(previousTerm.status).toBe('ELIGIBLE');
    expect(currentTerm.status).toBe('NOT_ELIGIBLE');
    expect(previousTerm.batchSemesterId).toBe(sem2.id);
    expect(currentTerm.batchSemesterId).toBe(sem3.id);
    const stored = await db!.query<{ semester_number: number; status: string }>(
      `SELECT s.semester_number, er.status FROM eligibility_records er
       JOIN batch_semesters bs ON bs.id = er.batch_semester_id
       JOIN semesters s ON s.id = bs.semester_id
       WHERE er.volunteer_id = $1 AND er.is_snapshot = FALSE
       ORDER BY s.semester_number`,
      [volunteer.id],
    );
    expect(stored.rows.map((row) => [Number(row.semester_number), row.status])).toEqual([
      [2, 'ELIGIBLE'], [3, 'NOT_ELIGIBLE'],
    ]);
  });

  it('uses the calculator minimum fallback for requirement management, including new batches', async () => {
    const batchId = await createBatchWithCurrentSemester(db!, adminId, 1, 91);
    const batchCode = (await db!.query<{ batch_code: string }>(
      'SELECT batch_code FROM academic_batches WHERE id = $1', [batchId],
    )).rows[0].batch_code;
    const volunteer = await createVolunteer(db!, { batchCode });
    const activity = await db!.query<{ category_id: string }>(
      'SELECT id AS category_id FROM event_categories ORDER BY name LIMIT 1',
    );
    const activityEvent = await db!.query<{ id: string }>(
      `INSERT INTO events (title, description, category_id, event_date, location, status, created_by)
       VALUES ('Legacy parity activity', 'One verified activity for minimum compatibility.', $1, NOW(), 'PGlite Test', 'COMPLETED', $2)
       RETURNING id`, [activity.rows[0].category_id, adminId],
    );
    await db!.query(
      `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
       SELECT $1, batch_id, semester_id, id FROM batch_semesters WHERE id = $2`,
      [activityEvent.rows[0].id, volunteer.currentBatchSemesterId],
    );
    const attendance = await db!.query<{ id: string }>(
      `INSERT INTO attendance_records (event_id, volunteer_id, batch_semester_id, method, status, marked_by)
       VALUES ($1, $2, $3, 'MANUAL', 'PRESENT', $4) RETURNING id`,
      [activityEvent.rows[0].id, volunteer.id, volunteer.currentBatchSemesterId, adminId],
    );
    await db!.query(
      `INSERT INTO volunteer_activities (volunteer_id, event_id, batch_semester_id, attendance_id, status, credits_earned)
       VALUES ($1, $2, $3, $4, 'APPROVED', 1)`,
      [volunteer.id, activityEvent.rows[0].id, volunteer.currentBatchSemesterId, attendance.rows[0].id],
    );
    const slot = (await db!.query<{ semester_number: number }>(
      'SELECT s.semester_number FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id WHERE bs.id = $1',
      [volunteer.currentBatchSemesterId],
    )).rows[0];
    expect(Number(slot.semester_number)).toBe(1);

    const checkRequirement = async (minimum: number, source: string) => {
      const response = await client.get('/api/v1/eligibility/requirements', adminToken);
      expect(response.status).toBe(200);
      const item = response.body.data.find((row: { batch_semester_id: string }) => row.batch_semester_id === volunteer.currentBatchSemesterId);
      expect(item.effective_minimum).toBe(minimum);
      expect(item.effective_minimum_source).toBe(source);
      const calculation = await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);
      expect(calculation.breakdown.activitiesRequired).toBe(minimum);
    };

    await db!.query("UPDATE system_settings SET value_json = '4'::jsonb WHERE key = 'default_min_activities'");
    await checkRequirement(4, 'INSTITUTIONAL_DEFAULT');

    const legacy = await db!.query<{ id: string }>(
      `INSERT INTO credit_requirements (name, batch_id, semester_id, batch_semester_id, min_approved_activities, require_icrc_certificate, is_active)
       SELECT 'Fallback precedence test', batch_id, semester_id, id, 1, FALSE, FALSE
       FROM batch_semesters WHERE id = $1 RETURNING id`,
      [volunteer.currentBatchSemesterId],
    );
    await checkRequirement(4, 'INSTITUTIONAL_DEFAULT');
    await db!.query('UPDATE credit_requirements SET is_active = TRUE WHERE id = $1', [legacy.rows[0].id]);
    await checkRequirement(1, 'ACTIVE_LEGACY');
    expect((await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId)).status).toBe('ELIGIBLE');
    await db!.query(
      `INSERT INTO credit_requirement_versions (requirement_id, version_number, state, configuration)
       VALUES ($1, 1, 'PUBLISHED', '{"minApprovedActivities":1}'::jsonb)`,
      [legacy.rows[0].id],
    );
    await checkRequirement(1, 'ACTIVE_LEGACY');
    expect((await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId)).status).toBe('ELIGIBLE');
    await db!.query(
      `INSERT INTO credit_requirement_versions (requirement_id, version_number, state, configuration)
       VALUES ($1, 2, 'PUBLISHED', '{"minApprovedActivities":3}'::jsonb)`,
      [legacy.rows[0].id],
    );
    // Until an administrator explicitly publishes a new draft, the base
    // calculator's active legacy value remains authoritative.
    await checkRequirement(1, 'ACTIVE_LEGACY');
    expect((await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId)).status).toBe('ELIGIBLE');

    const draft = await client.post('/api/v1/eligibility/requirements/drafts', {
      batchSemesterId: volunteer.currentBatchSemesterId, minApprovedActivities: 5,
    }, adminToken);
    expect(draft.status).toBe(201);
    await checkRequirement(1, 'ACTIVE_LEGACY');
    const published = await client.post(
      `/api/v1/eligibility/requirements/versions/${draft.body.data.versionId}/publish`, {}, adminToken,
    );
    expect(published.status).toBe(200);
    const synchronized = await db!.query<{ min_approved_activities: number; is_active: boolean }>(
      'SELECT min_approved_activities, is_active FROM credit_requirements WHERE id = $1', [legacy.rows[0].id],
    );
    expect(synchronized.rows[0]).toMatchObject({ min_approved_activities: 5, is_active: true });
    await checkRequirement(5, 'ACTIVE_LEGACY');

    await db!.query('UPDATE credit_requirements SET is_active = FALSE WHERE id = $1', [legacy.rows[0].id]);
    await checkRequirement(4, 'INSTITUTIONAL_DEFAULT');
    const inactiveCalculation = await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);
    expect(inactiveCalculation.requirementId).toBeNull();
    await db!.query("DELETE FROM system_settings WHERE key = 'default_min_activities'");
    await checkRequirement(2, 'INSTITUTIONAL_DEFAULT');
  });

  it('continues enforcing configured category and compulsory-event eligibility checks', async () => {
    const volunteer = await createVolunteer(db!);
    const requiredCategory = await db!.query<{ id: string }>(
      'SELECT id FROM event_categories ORDER BY name LIMIT 1',
    );
    const requirement = await db!.query<{ id: string }>(
      `INSERT INTO credit_requirements (name, batch_id, semester_id, batch_semester_id, min_approved_activities, require_icrc_certificate, is_active)
       SELECT 'Existing policy regression', batch_id, semester_id, id, 0, FALSE, TRUE
       FROM batch_semesters WHERE id = $1
       ON CONFLICT (batch_semester_id) DO UPDATE SET min_approved_activities = 0, is_active = TRUE
       RETURNING id`,
      [volunteer.currentBatchSemesterId],
    );
    await db!.query(
      `INSERT INTO credit_requirement_rules (requirement_id, rule_type, category_id, threshold_value, description)
       VALUES ($1, 'REQUIRED_CATEGORY', $2, 1, 'Required category participation')`,
      [requirement.rows[0].id, requiredCategory.rows[0].id],
    );
    const event = await db!.query<{ id: string }>(
      `INSERT INTO events (title, description, category_id, event_date, location, status, is_compulsory, semester_applicability, created_by)
       VALUES ('Existing compulsory policy regression', 'Preserves current eligibility policy.', $1, NOW(), 'PGlite Test', 'PUBLISHED', TRUE, 'CUSTOM', $2)
       RETURNING id`,
      [requiredCategory.rows[0].id, adminId],
    );
    await db!.query(
      `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
       SELECT $1, batch_id, semester_id, id FROM batch_semesters WHERE id = $2`,
      [event.rows[0].id, volunteer.currentBatchSemesterId],
    );
    await db!.query(
      `INSERT INTO credit_requirement_versions (requirement_id, version_number, state, configuration)
       VALUES ($1, 1, 'PUBLISHED', '{"minApprovedActivities":0}'::jsonb)`,
      [requirement.rows[0].id],
    );

    const calculation = await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);
    expect(calculation.status).toBe('NOT_ELIGIBLE');
    expect(calculation.breakdown.rulesEvaluated).toEqual(expect.arrayContaining([
      expect.objectContaining({ description: 'Required category participation', met: false, target: 1 }),
      expect.objectContaining({ description: 'Compulsory event: Existing compulsory policy regression', met: false, target: 1 }),
    ]));
    expect(calculation.breakdown.missingItems).toContain('Required category participation');
    expect(calculation.breakdown.missingItems).toContain('Compulsory event pending: Existing compulsory policy regression');

    // A published version cannot activate rules from a legacy requirement that
    // the base calculator considered inactive. Compulsory checks remain active.
    await db!.query('UPDATE credit_requirements SET is_active = FALSE WHERE id = $1', [requirement.rows[0].id]);
    await db!.query("UPDATE system_settings SET value_json = '0'::jsonb WHERE key = 'default_min_activities'");
    const inactiveCalculation = await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);
    expect(inactiveCalculation.requirementId).toBeNull();
    expect(inactiveCalculation.breakdown.rulesEvaluated).not.toContainEqual(
      expect.objectContaining({ description: 'Required category participation' }),
    );
    expect(inactiveCalculation.breakdown.rulesEvaluated).toContainEqual(
      expect.objectContaining({ description: 'Compulsory event: Existing compulsory policy regression', met: false }),
    );
    expect(inactiveCalculation.status).toBe('NOT_ELIGIBLE');
  });

  it('keeps certificate absence irrelevant and historical eligibility snapshots unchanged', async () => {
    const volunteer = await createVolunteer(db!);
    const requirement = await db!.query<{ id: string }>(
      `INSERT INTO credit_requirements (name, batch_id, semester_id, batch_semester_id, min_approved_activities, require_icrc_certificate, is_active)
       SELECT 'Certificate bypass parity', batch_id, semester_id, id, 1, FALSE, TRUE
       FROM batch_semesters WHERE id = $1
       ON CONFLICT (batch_semester_id) DO UPDATE SET min_approved_activities = 1, is_active = TRUE
       RETURNING id`, [volunteer.currentBatchSemesterId],
    );
    const category = await db!.query<{ id: string }>('SELECT id FROM event_categories ORDER BY name LIMIT 1');
    const event = await db!.query<{ id: string }>(
      `INSERT INTO events (title, description, category_id, event_date, location, status, created_by)
       VALUES ('Certificate bypass activity', 'One qualifying participation.', $1, NOW(), 'PGlite Test', 'COMPLETED', $2)
       RETURNING id`, [category.rows[0].id, adminId],
    );
    await db!.query(
      `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
       SELECT $1, batch_id, semester_id, id FROM batch_semesters WHERE id = $2`,
      [event.rows[0].id, volunteer.currentBatchSemesterId],
    );
    const attendance = await db!.query<{ id: string }>(
      `INSERT INTO attendance_records (event_id, volunteer_id, batch_semester_id, method, status, marked_by)
       VALUES ($1, $2, $3, 'MANUAL', 'PRESENT', $4) RETURNING id`,
      [event.rows[0].id, volunteer.id, volunteer.currentBatchSemesterId, adminId],
    );
    await db!.query(
      `INSERT INTO volunteer_activities (volunteer_id, event_id, batch_semester_id, attendance_id, status, credits_earned)
       VALUES ($1, $2, $3, $4, 'APPROVED', 1)`,
      [volunteer.id, event.rows[0].id, volunteer.currentBatchSemesterId, attendance.rows[0].id],
    );
    const snapshot = await db!.query<{ id: string }>(
      `INSERT INTO eligibility_records (volunteer_id, batch_semester_id, requirement_id, status,
         activities_completed, activities_required, certificate_completed, certificate_required,
         breakdown_json, is_snapshot, snapshot_reason)
       VALUES ($1, $2, $3, 'NOT_ELIGIBLE', 7, 9, FALSE, TRUE, '{"historical":true}'::jsonb, TRUE, 'pre-existing certificate snapshot')
       RETURNING id`, [volunteer.id, volunteer.currentBatchSemesterId, requirement.rows[0].id],
    );
    const before = await db!.query('SELECT * FROM eligibility_records WHERE id = $1', [snapshot.rows[0].id]);
    const certificateCount = await db!.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM certificates WHERE volunteer_id = $1 AND batch_semester_id = $2',
      [volunteer.id, volunteer.currentBatchSemesterId],
    );
    expect(Number(certificateCount.rows[0].count)).toBe(0);

    const calculation = await recalculateVolunteerEligibility(db!, volunteer.id, volunteer.currentBatchSemesterId);
    expect(calculation.status).toBe('ELIGIBLE');
    const live = await db!.query<{ certificate_completed: boolean; certificate_required: boolean }>(
      `SELECT certificate_completed, certificate_required FROM eligibility_records
       WHERE volunteer_id = $1 AND batch_semester_id = $2 AND is_snapshot = FALSE`,
      [volunteer.id, volunteer.currentBatchSemesterId],
    );
    expect(live.rows[0]).toEqual({ certificate_completed: false, certificate_required: false });
    const after = await db!.query('SELECT * FROM eligibility_records WHERE id = $1', [snapshot.rows[0].id]);
    expect(after.rows).toEqual(before.rows);
  });
});
