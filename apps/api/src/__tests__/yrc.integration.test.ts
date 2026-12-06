import { readFile } from 'node:fs/promises';
import path from 'node:path';
import serverless from 'serverless-http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { DbPool } from '../db/client.js';
import { getMigrationsDir, runMigrations } from '../db/migrate.js';
import { seedInstitution } from '../db/seed.js';
import { createTestPglitePool } from './pglite-adapter.js';

interface TestResponse {
  status: number;
  body: any;
  text: string;
  headers: Record<string, unknown>;
}

function createInProcessClient(app: ReturnType<typeof createApp>) {
  const handler = serverless(app);

  async function send(
    method: string,
    urlPath: string,
    options: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<TestResponse> {
    const [rawPath, queryString] = urlPath.split('?');
    const queryStringParameters: Record<string, string> = {};
    if (queryString) {
      for (const [k, v] of new URLSearchParams(queryString).entries()) {
        queryStringParameters[k] = v;
      }
    }

    const headers: Record<string, string> = {
      host: 'localhost',
      ...options.headers,
    };
    if (options.token) {
      headers.authorization = `Bearer ${options.token}`;
    }
    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      bodyStr = JSON.stringify(options.body);
    }

    const res = (await handler(
      {
        httpMethod: method,
        path: rawPath,
        queryStringParameters,
        headers,
        body: bodyStr,
        isBase64Encoded: false,
      },
      {},
    )) as { statusCode: number; headers?: Record<string, unknown>; body?: string };

    const text = res.body ?? '';
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }

    return {
      status: res.statusCode,
      body: parsed,
      text,
      headers: res.headers ?? {},
    };
  }

  return {
    get: (path: string, token?: string) => send('GET', path, { token }),
    post: (path: string, body?: unknown, token?: string, headers?: Record<string, string>) => send('POST', path, { body, token, headers }),
    patch: (path: string, body?: unknown, token?: string) => send('PATCH', path, { body, token }),
    delete: (path: string, token?: string) => send('DELETE', path, { token }),
  };
}

describe('YRC SYS 2.0 — Kristu Jayanti University (KJU) End-to-End Backend Suite', () => {
  let db: DbPool;
  let client: ReturnType<typeof createInProcessClient>;

  let superAdminToken = '';
  let csDeptId = '';
  let commDeptId = '';
  let csAdminToken = '';
  let commAdminToken = '';
  let sharedLeaderToken = '';
  let batch2026Id = '';
  let batch2027Id = '';
  let sem1Id = '';
  let sem3Id = '';
  let vol2026Token = '';
  let vol2027Token = '';
  let vol2026Id = '';
  let vol2026Qr = '';
  let vol2027Id = '';
  let vol2027Qr = '';
  let sharedEventId = '';
  let secondEventId = '';
  let attendanceIdToRevoke = '';
  let certId = '';

  beforeAll(async () => {
    db = await createTestPglitePool();
    await seedInstitution(db);
    const app = createApp(db, { disableRateLimit: true });
    client = createInProcessClient(app);
  });

  afterAll(async () => {
    await db.close();
  });

  it('1. Health check confirms Kristu Jayanti University (KJU), Bengaluru identity', async () => {
    const res = await client.get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.institution).toBe('Kristu Jayanti University (KJU), Bengaluru');
    expect(res.body.data.system).toBe('YRC SYS 2.0');
    expect(res.body.data.databaseSchema).toBe('009_department_convenors.sql');
  });

  it('1a. Same-origin cookie requests pass CSRF checks even when the origin is not configured explicitly', async () => {
    const body = { registrationNumber: 'NO-SUCH-APPLICATION', email: 'nobody@example.com' };
    const sameOrigin = await client.post('/api/v1/auth/registration-status', body, undefined, {
      origin: 'https://yrc-kju.netlify.app',
      host: 'yrc-kju.netlify.app',
      cookie: 'yrc_refresh_token=test-token',
    });
    expect(sameOrigin.status).toBe(404);
    expect(sameOrigin.body.error.code).toBe('APPLICATION_NOT_FOUND');

    const untrustedOrigin = await client.post('/api/v1/auth/registration-status', body, undefined, {
      origin: 'https://untrusted.example',
      host: 'yrc-kju.netlify.app',
      cookie: 'yrc_refresh_token=test-token',
    });
    expect(untrustedOrigin.status).toBe(403);
    expect(untrustedOrigin.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('2. Super Admin login & permanent institutional lock verification', async () => {
    const loginRes = await client.post('/api/v1/auth/login', {
      email: 'admin.test@example.invalid',
      password: 'test-only-password-123',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.role).toBe('SUPER_ADMIN');
    superAdminToken = loginRes.body.data.accessToken;

    const sessionRes = await client.get('/api/v1/auth/me', superAdminToken);
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.data.user.email).toBe('admin.test@example.invalid');

    const lockRes = await client.patch(
      '/api/v1/settings/institution_name',
      { value: 'Other University' },
      superAdminToken,
    );
    expect(lockRes.status).toBe(403);
    expect(lockRes.body.error.code).toBe('INSTITUTION_LOCKED');
  });

  it('2a. Department migration merges a pre-existing CSTD department into starter CS references', async () => {
    const starter = await db.query<{ id: string }>(`SELECT id FROM departments WHERE code = 'CSTD'`);
    const starterId = starter.rows[0].id;
    await db.query(`UPDATE departments SET code = 'CS' WHERE id = $1`, [starterId]);
    const custom = await db.query<{ id: string }>(
      `INSERT INTO departments (code, name, status) VALUES ('CSTD', 'Custom Computational Studies', 'ACTIVE') RETURNING id`,
    );
    const user = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'admin.test@example.invalid'`,
    );
    const role = await db.query<{ id: string }>(`SELECT id FROM roles WHERE code = 'DEPARTMENT_ADMIN'`);
    await db.query(
      `INSERT INTO department_assignments (user_id, department_id, role_id, is_active)
       VALUES ($1, $2, $3, FALSE)`,
      [user.rows[0].id, custom.rows[0].id, role.rows[0].id],
    );
    const starterHum = await db.query<{ id: string }>(`SELECT id FROM departments WHERE code = 'SSL'`);
    const starterHumId = starterHum.rows[0].id;
    await db.query(`UPDATE departments SET code = 'HUM' WHERE id = $1`, [starterHumId]);
    const customSsl = await db.query<{ id: string }>(
      `INSERT INTO departments (code, name, status) VALUES ('SSL', 'Custom Social Sciences', 'ACTIVE') RETURNING id`,
    );
    await db.query(
      `INSERT INTO department_assignments (user_id, department_id, role_id, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [user.rows[0].id, customSsl.rows[0].id, role.rows[0].id],
    );

    const migration = await readFile(
      path.join(getMigrationsDir(), '003_seed_university_departments.sql'),
      'utf8',
    );
    await db.query(migration);

    const merged = await db.query<{ department_id: string; is_active: boolean }>(
      `SELECT department_id, is_active FROM department_assignments WHERE user_id = $1 AND role_id = $2`,
      [user.rows[0].id, role.rows[0].id],
    );
    const canonical = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM departments WHERE code = 'CSTD'`,
    );
    expect(merged.rows.map((row) => row.department_id)).toContain(starterId);
    expect(canonical.rows[0]).toMatchObject({
      id: starterId,
      name: 'Department of Computational Studies',
    });
    const canonicalSsl = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM departments WHERE code = 'SSL'`,
    );
    expect(merged.rows.map((row) => row.department_id)).toContain(starterHumId);
    expect(canonicalSsl.rows[0]).toMatchObject({
      id: starterHumId,
      name: 'Department of Social Sciences and Languages',
    });
    expect(merged.rows.find((row) => row.department_id === starterHumId)?.is_active).toBe(true);
  });

  it('3. Department setup & Department Admin assignment with RBAC boundaries', async () => {
    const deptRes = await client.get('/api/v1/departments', superAdminToken);
    expect(deptRes.status).toBe(200);
    const cs = deptRes.body.data.find((d: { code: string }) => d.code === 'CSTD');
    const ca = deptRes.body.data.find((d: { code: string }) => d.code === 'CA');
    const comm = deptRes.body.data.find((d: { code: string }) => d.code === 'COMM');
    expect(cs).toBeDefined();
    expect(ca).toBeDefined();
    expect(comm).toBeDefined();
    csDeptId = cs.id;
    commDeptId = comm.id;

    const assignCs = await client.post(
      `/api/v1/departments/${csDeptId}/assignments`,
      {
        email: 'cs.admin@kristujayanti.com',
        fullName: 'Prof. CS Coordinator',
        password: 'Password@123',
        roleCode: 'DEPARTMENT_ADMIN',
      },
      superAdminToken,
    );
    expect(assignCs.status).toBe(201);

    const assignComm = await client.post(
      `/api/v1/departments/${commDeptId}/assignments`,
      {
        email: 'comm.admin@kristujayanti.com',
        fullName: 'Prof. Commerce Coordinator',
        password: 'Password@123',
        roleCode: 'DEPARTMENT_ADMIN',
      },
      superAdminToken,
    );
    expect(assignComm.status).toBe(201);

    const csLogin = await client.post('/api/v1/auth/login', {
      email: 'cs.admin@kristujayanti.com',
      password: 'Password@123',
    });
    csAdminToken = csLogin.body.data.accessToken;

    const commLogin = await client.post('/api/v1/auth/login', {
      email: 'comm.admin@kristujayanti.com',
      password: 'Password@123',
    });
    commAdminToken = commLogin.body.data.accessToken;

    const assignLeader = await client.post(
      `/api/v1/departments/${ca.id}/assignments`,
      {
        email: 'ca.leader@kristujayanti.com',
        fullName: 'Computer Applications Leader',
        password: 'Password@123',
        roleCode: 'DEPARTMENT_LEADER',
      },
      superAdminToken,
    );
    expect(assignLeader.status).toBe(201);
    const leaderLogin = await client.post('/api/v1/auth/login', {
      email: 'ca.leader@kristujayanti.com',
      password: 'Password@123',
    });
    sharedLeaderToken = leaderLogin.body.data.accessToken;

    const assignSecretary = await client.post(
      `/api/v1/departments/${csDeptId}/assignments`,
      {
        email: 'cstd.secretary@kristujayanti.com',
        fullName: 'Computational Studies Joint Secretary',
        password: 'Password@123',
        roleCode: 'JOINT_SECRETARY',
      },
      superAdminToken,
    );
    expect(assignSecretary.status).toBe(201);
    const secretaryLogin = await client.post('/api/v1/auth/login', {
      email: 'cstd.secretary@kristujayanti.com',
      password: 'Password@123',
    });
    const secretaryToken = secretaryLogin.body.data.accessToken;

    for (const token of [sharedLeaderToken, secretaryToken]) {
      const session = await client.get('/api/v1/auth/me', token);
      expect(session.body.data.user.departmentIds).toContain(ca.id);
      expect(session.body.data.user.departmentIds).toContain(csDeptId);
      expect(session.body.data.user.departmentIds).not.toContain(commDeptId);
      expect((await client.get(`/api/v1/volunteers?departmentId=${ca.id}`, token)).status).toBe(200);
      expect((await client.get(`/api/v1/volunteers?departmentId=${csDeptId}`, token)).status).toBe(200);
      expect((await client.get('/api/v1/volunteers', token)).status).toBe(200);
      expect((await client.get(`/api/v1/volunteers?departmentId=${commDeptId}`, token)).status).toBe(403);
      expect((await client.get(`/api/v1/batches?departmentId=${ca.id}`, token)).status).toBe(200);
      expect((await client.get(`/api/v1/batches?departmentId=${csDeptId}`, token)).status).toBe(200);
      expect((await client.get(`/api/v1/batches?departmentId=${commDeptId}`, token)).status).toBe(403);
    }

    expect((await client.get(`/api/v1/volunteers?departmentId=${ca.id}`, csAdminToken)).status).toBe(403);
    expect((await client.get('/api/v1/reports/volunteer-directory', sharedLeaderToken)).status).toBe(200);
    expect((await client.get(`/api/v1/reports/volunteer-directory?departmentId=${ca.id}`, sharedLeaderToken)).status).toBe(200);

    const forbiddenBatch = await client.post(
      '/api/v1/batches',
      { batchCode: '2030', name: '2030', startYear: 2030, endYear: 2033 },
      csAdminToken,
    );
    expect(forbiddenBatch.status).toBe(403);
  });

  it('4. Volunteer self-registration & cross-department data isolation', async () => {
    const batchRes = await client.get('/api/v1/batches', superAdminToken);
    const batches = batchRes.body.data.batches;
    const semDefs = batchRes.body.data.semesterDefinitions;

    batch2026Id = batches.find((b: { batch_code: string }) => b.batch_code === '2026').id;
    batch2027Id = batches.find((b: { batch_code: string }) => b.batch_code === '2027').id;
    sem1Id = semDefs.find((s: { semester_number: number }) => s.semester_number === 1).id;
    sem3Id = semDefs.find((s: { semester_number: number }) => s.semester_number === 3).id;

    const invalidMobile = await client.post('/api/v1/auth/register', {
      fullName: 'Mobile Validation',
      dateOfBirth: '2005-01-01',
      registrationNumber: '26BCAA999',
      departmentId: csDeptId,
      course: 'BCA',
      batchId: batch2026Id,
      email: 'mobile.validation@kristujayanti.com',
      mobileNumber: '123456',
      password: 'Volunteer@123',
      confirmPassword: 'Volunteer@123',
      termsAccepted: true,
    });
    expect(invalidMobile.status).toBe(400);
    expect(invalidMobile.body.error.code).toBe('INVALID_MOBILE_NUMBER');

    const reg2026 = await client.post('/api/v1/auth/register', {
      fullName: 'Ananya Rao',
      dateOfBirth: '2005-01-01',
      registrationNumber: '26BCAA101',
      departmentId: csDeptId,
      course: 'BCA',
      batchId: batch2026Id,
      email: 'ananya.26bcaa101@kristujayanti.com',
      mobileNumber: '9876543210',
      gender: 'FEMALE',
      password: 'Volunteer@123',
      confirmPassword: 'Volunteer@123',
      termsAccepted: true,
    });
    expect(reg2026.status).toBe(201);
    const application2026Id = reg2026.body.data.applicationId;
    const pendingApplications = await client.get('/api/v1/volunteers/registrations?status=PENDING_APPROVAL', superAdminToken);
    expect(pendingApplications.body.data.find((application: { id: string }) => application.id === application2026Id)?.email)
      .toBe('ananya.26bcaa101@kristujayanti.com');
    const approval2026 = await client.post(
      `/api/v1/volunteers/registrations/${application2026Id}/decision`,
      { action: 'approve', emailOwnershipVerified: true },
      superAdminToken,
    );
    expect(approval2026.status).toBe(200);
    const login2026 = await client.post('/api/v1/auth/login', {
      email: 'ananya.26bcaa101@kristujayanti.com',
      password: 'Volunteer@123',
    });
    vol2026Token = login2026.body.data.accessToken;
    vol2026Id = login2026.body.data.user.volunteerId;

    const liveEligibility = await db.query<{
      id: string;
      volunteer_id: string;
      batch_semester_id: string;
    }>(
      `SELECT id, volunteer_id, batch_semester_id
       FROM eligibility_records
       WHERE volunteer_id = $1 AND is_snapshot = FALSE`,
      [vol2026Id],
    );
    const live = liveEligibility.rows[0];
    await db.query(
      `INSERT INTO eligibility_records (
         volunteer_id, batch_semester_id, requirement_id, status,
         activities_completed, activities_required, certificate_completed,
         certificate_required, breakdown_json, is_snapshot, snapshot_reason
       )
       SELECT volunteer_id, batch_semester_id, requirement_id, 'ELIGIBLE',
              activities_completed, activities_required, TRUE, FALSE,
              breakdown_json, TRUE, 'Migration test'
       FROM eligibility_records WHERE id = $1`,
      [live.id],
    );
    await db.query(
      `UPDATE eligibility_records
       SET status = 'ELIGIBLE', certificate_completed = TRUE, certificate_required = FALSE
       WHERE id = $1`,
      [live.id],
    );
    await db.query(`DELETE FROM schema_migrations WHERE filename = '004_remove_default_icrc_setting.sql'`);
    await runMigrations(db);
    const refreshedEligibility = await db.query<{
      is_snapshot: boolean;
      status: string;
      certificate_completed: boolean;
      certificate_required: boolean;
    }>(
      `SELECT is_snapshot, status, certificate_completed, certificate_required
       FROM eligibility_records WHERE volunteer_id = $1`,
      [vol2026Id],
    );
    const refreshedLive = refreshedEligibility.rows.find((record) => !record.is_snapshot)!;
    const preservedSnapshot = refreshedEligibility.rows.find((record) => record.is_snapshot)!;
    expect(refreshedLive).toMatchObject({
      status: 'NOT_ELIGIBLE',
      certificate_completed: false,
      certificate_required: true,
    });
    expect(preservedSnapshot).toMatchObject({
      status: 'ELIGIBLE',
      certificate_completed: true,
      certificate_required: false,
    });

    const meRes = await client.get('/api/v1/auth/me', vol2026Token);
    vol2026Qr = meRes.body.data.volunteerProfile.qr_token;
    expect(meRes.body.data.volunteerProfile.semester_number).toBe(3);

    const reg2027 = await client.post('/api/v1/auth/register', {
      fullName: 'Rohan Nair',
      dateOfBirth: '2005-02-02',
      registrationNumber: '27BCOM205',
      departmentId: commDeptId,
      course: 'B.Com',
      batchId: batch2027Id,
      email: 'rohan.27bcom205@kristujayanti.com',
      mobileNumber: '+91 (98765) 00000',
      gender: 'MALE',
      password: 'Volunteer@123',
      confirmPassword: 'Volunteer@123',
      termsAccepted: true,
    });
    expect(reg2027.status).toBe(201);
    const approval2027 = await client.post(
      `/api/v1/volunteers/registrations/${reg2027.body.data.applicationId}/decision`,
      { action: 'approve', emailOwnershipVerified: true },
      superAdminToken,
    );
    expect(approval2027.status).toBe(200);
    const login2027 = await client.post('/api/v1/auth/login', {
      email: 'rohan.27bcom205@kristujayanti.com',
      password: 'Volunteer@123',
    });
    vol2027Token = login2027.body.data.accessToken;
    vol2027Id = login2027.body.data.user.volunteerId;

    const vol2027Detail = await client.get(`/api/v1/volunteers/${vol2027Id}`, commAdminToken);
    expect(vol2027Detail.status).toBe(200);
    vol2027Qr = vol2027Detail.body.data.volunteer.qr_token;
    expect(vol2027Detail.body.data.volunteer.semester_number).toBe(1);

    // CS Dept Admin MUST NOT see or access Commerce volunteer records
    const crossList = await client.get(`/api/v1/volunteers?departmentId=${commDeptId}`, csAdminToken);
    expect(crossList.status).toBe(403);

    const crossProfile = await client.get(`/api/v1/volunteers/${vol2027Id}`, csAdminToken);
    expect(crossProfile.status).toBe(403);

    const csCsv = await client.get('/api/v1/reports/volunteer-directory?format=csv', csAdminToken);
    expect(csCsv.status).toBe(200);
    expect(csCsv.text).toContain('26BCAA101');
    expect(csCsv.text).not.toContain('27BCOM205');
  });

  it('4a. Reconsideration conflicts when another active application reused the details', async () => {
    const applicationDetails = {
      fullName: 'Reconsideration Conflict',
      dateOfBirth: '2005-04-04',
      registrationNumber: '27BTEST999',
      departmentId: csDeptId,
      course: 'BCA',
      batchId: batch2027Id,
      email: 'reconsideration.conflict@kristujayanti.com',
      mobileNumber: '+91 (90000) 11111',
      password: 'Volunteer@123',
      confirmPassword: 'Volunteer@123',
      termsAccepted: true,
    };
    const rejected = await client.post('/api/v1/auth/register', applicationDetails);
    expect(rejected.status).toBe(201);
    const rejection = await client.post(
      `/api/v1/volunteers/registrations/${rejected.body.data.applicationId}/decision`,
      { action: 'reject', reason: 'Incomplete details' },
      superAdminToken,
    );
    expect(rejection.status).toBe(200);

    const replacement = await client.post('/api/v1/auth/register', applicationDetails);
    expect(replacement.status).toBe(201);
    const reconsider = await client.post(
      `/api/v1/volunteers/registrations/${rejected.body.data.applicationId}/decision`,
      { action: 'reconsider' },
      superAdminToken,
    );
    expect(reconsider.status).toBe(409);
    expect(reconsider.body.error.code).toBe('REGISTRATION_DETAILS_IN_USE');
  });

  it('5. Same event maps to 3rd semester for 2026 Batch and 1st semester for 2027 Batch', async () => {
    const catRes = await client.get('/api/v1/events/categories', superAdminToken);
    const bloodCatId = catRes.body.data[0].id;

    const ev1 = await client.post(
      '/api/v1/events',
      {
        title: 'KJU Blood Donation Camp 2026',
        description: 'Annual university-wide voluntary blood donation drive at KJU Main Block.',
        categoryId: bloodCatId,
        departmentId: null,
        eventDate: new Date().toISOString(),
        location: 'KJU Chavara Square',
        status: 'PUBLISHED',
        batchSemesterMappings: [
          { batchId: batch2026Id, semesterId: sem3Id },
          { batchId: batch2027Id, semesterId: sem1Id },
        ],
      },
      superAdminToken,
    );
    expect(ev1.status).toBe(201);
    sharedEventId = ev1.body.data.id;

    const ev2 = await client.post(
      '/api/v1/events',
      {
        title: 'KJU Park Cleaning Outreach',
        description: 'Campus neighborhood sanitation and civic care campaign.',
        categoryId: catRes.body.data[1].id,
        departmentId: null,
        eventDate: new Date().toISOString(),
        location: 'Kothanur Public Park',
        status: 'PUBLISHED',
        batchSemesterMappings: [{ batchId: batch2026Id, semesterId: sem3Id }],
      },
      superAdminToken,
    );
    expect(ev2.status).toBe(201);
    secondEventId = ev2.body.data.id;

    const departmentalEvent = await client.post(
      '/api/v1/events',
      {
        title: 'Computational Studies Department Activity',
        description: 'A department-only computational studies activity.',
        categoryId: bloodCatId,
        departmentId: csDeptId,
        eventDate: new Date().toISOString(),
        location: 'KJU Computer Lab',
        status: 'PUBLISHED',
        batchSemesterMappings: [{ batchId: batch2026Id, semesterId: sem3Id }],
      },
      csAdminToken,
    );
    expect(departmentalEvent.status).toBe(201);
    expect((await client.get(`/api/v1/events/${departmentalEvent.body.data.id}`, sharedLeaderToken)).status).toBe(200);
    expect((await client.get(`/api/v1/events/${departmentalEvent.body.data.id}`, commAdminToken)).status).toBe(403);

    const scan2026 = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: sharedEventId, qrTokenOrRegNo: vol2026Qr },
      csAdminToken,
    );
    expect(scan2026.status).toBe(201);
    expect(scan2026.body.data.volunteer.id).toBe(vol2026Id);

    const scan2027 = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: sharedEventId, qrTokenOrRegNo: vol2027Qr },
      commAdminToken,
    );
    expect(scan2027.status).toBe(201);
    expect(scan2027.body.data.volunteer.id).toBe(vol2027Id);

    const att2026 = await client.get('/api/v1/attendance', vol2026Token);
    expect(att2026.body.data[0].semester_label).toBe('3rd Semester');

    const att2027 = await client.get(`/api/v1/attendance?volunteerId=${vol2027Id}`, commAdminToken);
    expect(att2027.body.data[0].semester_label).toBe('1st Semester');

    const sharedEventDetails = await client.get(`/api/v1/events/${sharedEventId}`, sharedLeaderToken);
    expect(sharedEventDetails.status).toBe(200);
    expect(sharedEventDetails.body.data.stats.present_count).toBe(1);
    expect(sharedEventDetails.body.data.participants.every(
      (participant: { department_id: string }) => participant.department_id === csDeptId,
    )).toBe(true);
    const sharedEventList = await client.get('/api/v1/events', sharedLeaderToken);
    const listedSharedEvent = sharedEventList.body.data.find((event: { id: string }) => event.id === sharedEventId);
    expect(listedSharedEvent.attendance_count).toBe(1);
  });

  it('6. QR duplicate prevention & audited manual attendance correction', async () => {
    const dupScan = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: sharedEventId, qrTokenOrRegNo: vol2026Qr },
      csAdminToken,
    );
    expect(dupScan.status).toBe(409);
    expect(dupScan.body.error.code).toBe('DUPLICATE_ATTENDANCE');

    const scan2 = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: secondEventId, qrTokenOrRegNo: '26BCAA101' },
      csAdminToken,
    );
    expect(scan2.status).toBe(201);
    expect(scan2.body.data.volunteer.id).toBe(vol2026Id);
    attendanceIdToRevoke = scan2.body.data.attendanceId;

    const volAttempt = await client.patch(
      `/api/v1/attendance/${attendanceIdToRevoke}`,
      { status: 'REVOKED', reason: 'Self modification attempt' },
      vol2026Token,
    );
    expect(volAttempt.status).toBe(403);
  });

  it('7. Credit eligibility engine requires verified ICRC certificate & 2 approved activities', async () => {
    const subCert = await client.post(
      '/api/v1/certificates',
      {
        title: 'ICRC Basic Humanitarian Certificate',
        certificateType: 'ICRC',
        certificateNumber: 'ICRC-KJU-2026-88',
      },
      vol2026Token,
    );
    expect(subCert.status).toBe(201);
    certId = subCert.body.data.id;

    const statusBefore = await client.get('/api/v1/eligibility/my-status', vol2026Token);
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.data.currentSemester.status).toBe('NOT_ELIGIBLE');
    expect(statusBefore.body.data.currentSemester.breakdown).toBeUndefined();

    const verifyRes = await client.patch(
      `/api/v1/certificates/${certId}/verify`,
      { decision: 'VERIFIED' },
      csAdminToken,
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.eligibilityStatus).toBe('ELIGIBLE');

    const statusAfter = await client.get('/api/v1/eligibility/my-status', vol2026Token);
    expect(statusAfter.body.data.currentSemester.status).toBe('ELIGIBLE');

    const revokeRes = await client.patch(
      `/api/v1/attendance/${attendanceIdToRevoke}`,
      { status: 'REVOKED', reason: 'Duplicate check-in error corrected by coordinator' },
      csAdminToken,
    );
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.eligibilityStatus).toBe('NOT_ELIGIBLE');

    const restoreRes = await client.patch(
      `/api/v1/attendance/${attendanceIdToRevoke}`,
      { status: 'PRESENT', reason: 'Verified sign-in sheet confirmed presence' },
      csAdminToken,
    );
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.eligibilityStatus).toBe('ELIGIBLE');
  });

  it('7a. Semester eligibility reports are isolated by semester, batch, department, and export scope', async () => {
    const sem3 = await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem3Id}`, superAdminToken);
    expect(sem3.status).toBe(200);
    expect(sem3.body.data.summary).toMatchObject({ total: 1, eligible: 1, notEligible: 0, percentage: 100 });
    expect(sem3.body.data.rows[0]).toMatchObject({
      volunteer_name: 'Ananya Rao',
      registration_number: '26BCAA101',
      academic_batch: '2026',
      semester: '3rd Semester',
      eligibility: 'ELIGIBLE',
    });

    const sem1 = await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem1Id}`, superAdminToken);
    expect(sem1.status).toBe(200);
    expect(sem1.body.data.rows.every((row: { semester_id: string }) => row.semester_id === sem1Id)).toBe(true);
    expect(sem1.body.data.rows.some((row: { volunteer_name: string }) => row.volunteer_name === 'Rohan Nair')).toBe(true);

    const scoped = await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem1Id}`, csAdminToken);
    expect(scoped.status).toBe(200);
    expect(scoped.body.data.rows.every((row: { department_id: string }) => row.department_id === csDeptId)).toBe(true);
    expect((await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem1Id}&departmentId=${commDeptId}`, csAdminToken)).status).toBe(403);

    const csv = await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem3Id}&batchId=${batch2026Id}&format=csv`, superAdminToken);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Registration Number');
    expect(csv.text).toContain('26BCAA101');
    expect(csv.text).not.toContain('27BCOM205');
  });

  it('8. Batch progression preserves snapshots & volunteer deactivation retains historical records', async () => {
    const batchRes = await client.get('/api/v1/batches', superAdminToken);
    const sem4Id = batchRes.body.data.semesterDefinitions.find(
      (s: { semester_number: number }) => s.semester_number === 4,
    ).id;

    const progRes = await client.post(
      `/api/v1/batches/${batch2026Id}/advance-semester`,
      { targetSemesterId: sem4Id },
      superAdminToken,
    );
    expect(progRes.status).toBe(200);
    expect(progRes.body.data.snapshotted).toBeGreaterThanOrEqual(1);
    const historicReport = await client.get(`/api/v1/eligibility/semester-report?semesterId=${sem3Id}&batchId=${batch2026Id}`, superAdminToken);
    expect(historicReport.status).toBe(200);
    expect(historicReport.body.data.rows).toHaveLength(1);
    expect(historicReport.body.data.rows[0]).toMatchObject({
      volunteer_name: 'Ananya Rao',
      eligibility: 'ELIGIBLE',
      is_snapshot: true,
    });

    const deactRes = await client.patch(
      `/api/v1/volunteers/${vol2026Id}`,
      { accountStatus: 'INACTIVE' },
      csAdminToken,
    );
    expect(deactRes.status).toBe(200);

    const blockedMe = await client.get('/api/v1/auth/me', vol2026Token);
    expect(blockedMe.status).toBe(403);

    const histRes = await client.get(`/api/v1/volunteers/${vol2026Id}`, csAdminToken);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.participation.length).toBe(2);
    expect(histRes.body.data.certificates.length).toBe(1);
    expect(histRes.body.data.enrollments.length).toBe(2);
  });

  it('8a. Approval enrolls a pending application in the batch current semester', async () => {
    const semesterDefinitions = (await client.get('/api/v1/batches', superAdminToken)).body.data.semesterDefinitions;
    const semester2Id = semesterDefinitions.find((semester: { semester_number: number }) => semester.semester_number === 2).id;
    const application = await client.post('/api/v1/auth/register', {
      fullName: 'Advanced Semester Approval',
      dateOfBirth: '2005-05-05',
      registrationNumber: '27BTEST998',
      departmentId: csDeptId,
      course: 'BCA',
      batchId: batch2027Id,
      email: 'advanced.semester@kristujayanti.com',
      mobileNumber: '9000011112',
      password: 'Volunteer@123',
      confirmPassword: 'Volunteer@123',
      termsAccepted: true,
    });
    expect(application.status).toBe(201);
    const originalApplication = await db.query<{ batch_semester_id: string }>(
      `SELECT batch_semester_id FROM volunteer_applications WHERE id = $1`,
      [application.body.data.applicationId],
    );

    const advanced = await client.post(
      `/api/v1/batches/${batch2027Id}/advance-semester`,
      { targetSemesterId: semester2Id },
      superAdminToken,
    );
    expect(advanced.status).toBe(200);
    const currentSemester = await db.query<{ id: string; semester_id: string }>(
      `SELECT id, semester_id FROM batch_semesters WHERE batch_id = $1 AND is_current = TRUE`,
      [batch2027Id],
    );
    expect(currentSemester.rows[0].id).not.toBe(originalApplication.rows[0].batch_semester_id);

    const approval = await client.post(
      `/api/v1/volunteers/registrations/${application.body.data.applicationId}/decision`,
      { action: 'approve' },
      superAdminToken,
    );
    expect(approval.status).toBe(200);
    const approvedEnrollment = await db.query<{
      current_semester_id: string;
      batch_semester_id: string;
      eligibility_batch_semester_id: string;
    }>(
      `SELECT v.current_semester_id, ae.batch_semester_id,
              er.batch_semester_id AS eligibility_batch_semester_id
       FROM volunteers v
       JOIN academic_enrollments ae ON ae.volunteer_id = v.id AND ae.status = 'ENROLLED'
       JOIN eligibility_records er ON er.volunteer_id = v.id AND er.is_snapshot = FALSE
       WHERE v.registration_number = '27BTEST998'`,
    );
    expect(approvedEnrollment.rows[0]).toMatchObject({
      current_semester_id: currentSemester.rows[0].semester_id,
      batch_semester_id: currentSemester.rows[0].id,
      eligibility_batch_semester_id: currentSemester.rows[0].id,
    });
  });

  it('8d. Semester status changes require batch permission and preserve the active progression guard', async () => {
    const batchRes = await client.get('/api/v1/batches', superAdminToken);
    const semesterDefinitions = batchRes.body.data.semesterDefinitions;
    const upcomingSemesterId = semesterDefinitions.find(
      (semester: { semester_number: number }) => semester.semester_number === 5,
    ).id;
    const currentSemesterId = semesterDefinitions.find(
      (semester: { semester_number: number }) => semester.semester_number === 2,
    ).id;

    const unauthorized = await client.patch(
      `/api/v1/batches/${batch2027Id}/semesters/${upcomingSemesterId}/status`,
      { status: 'COMPLETED' },
    );
    expect(unauthorized.status).toBe(401);

    const forbidden = await client.patch(
      `/api/v1/batches/${batch2027Id}/semesters/${upcomingSemesterId}/status`,
      { status: 'COMPLETED' },
      csAdminToken,
    );
    expect(forbidden.status).toBe(403);

    const completed = await client.patch(
      `/api/v1/batches/${batch2027Id}/semesters/${upcomingSemesterId}/status`,
      { status: 'COMPLETED' },
      superAdminToken,
    );
    expect(completed.status).toBe(200);

    const currentChange = await client.patch(
      `/api/v1/batches/${batch2027Id}/semesters/${currentSemesterId}/status`,
      { status: 'COMPLETED' },
      superAdminToken,
    );
    expect(currentChange.status).toBe(409);

    const upcoming = await client.patch(
      `/api/v1/batches/${batch2027Id}/semesters/${upcomingSemesterId}/status`,
      { status: 'UPCOMING' },
      superAdminToken,
    );
    expect(upcoming.status).toBe(200);
    const savedStatus = await db.query<{ status: string; is_current: boolean }>(
      `SELECT bs.status, bs.is_current FROM batch_semesters bs
       JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND s.semester_number = 5`,
      [batch2027Id],
    );
    expect(savedStatus.rows[0]).toMatchObject({ status: 'UPCOMING', is_current: false });
  });

  it('8b. Empty semester slots and history-free volunteer profiles can be removed safely', async () => {
    const newBatch = await client.post('/api/v1/batches', {
      batchCode: `2099-${Date.now()}`,
      name: 'Temporary Slot Deletion Batch',
      startYear: 2099,
      endYear: 2100,
      totalSemesters: 1,
      initialSemesterNumber: 1,
    }, superAdminToken);
    expect(newBatch.status).toBe(201);
    const semesterDefinitions = (await client.get('/api/v1/batches', superAdminToken)).body.data.semesterDefinitions;
    const semester2Id = semesterDefinitions.find((semester: { semester_number: number }) => semester.semester_number === 2).id;
    const firstSlot = await db.query<{ id: string }>(
      'SELECT id FROM batch_semesters WHERE batch_id = $1 AND semester_id = $2',
      [newBatch.body.data.id, sem1Id],
    );
    const initialSchedule = await client.patch(
      `/api/v1/batches/${newBatch.body.data.id}/semesters/${firstSlot.rows[0].id}`,
      { startDate: '2099-01-01', endDate: '2099-02-01' },
      superAdminToken,
    );
    expect(initialSchedule.status).toBe(200);
    const clearStartDate = await client.patch(
      `/api/v1/batches/${newBatch.body.data.id}/semesters/${firstSlot.rows[0].id}`,
      { startDate: null },
      superAdminToken,
    );
    expect(clearStartDate.status).toBe(200);
    expect(clearStartDate.body.data.start_date).toBeNull();
    expect(clearStartDate.body.data.end_date).toBe('2099-02-01');
    const sameDaySchedule = await client.patch(
      `/api/v1/batches/${newBatch.body.data.id}/semesters/${firstSlot.rows[0].id}`,
      { startDate: '2099-02-01', endDate: '2099-02-01' },
      superAdminToken,
    );
    expect(sameDaySchedule.status).toBe(200);
    expect(sameDaySchedule.body.data.start_date).toBe('2099-02-01');
    const sameDayStored = await db.query<{ start_date: string; end_date: string }>(
      `SELECT start_date::text AS start_date, end_date::text AS end_date
       FROM batch_semesters WHERE id = $1`,
      [firstSlot.rows[0].id],
    );
    expect(sameDayStored.rows[0]).toEqual({ start_date: '2099-02-01', end_date: '2099-02-01' });
    const refreshedBatches = await client.get('/api/v1/batches', superAdminToken);
    const listedSlot = refreshedBatches.body.data.batches
      .find((batch: { id: string }) => batch.id === newBatch.body.data.id)
      .semesters.find((semester: { id: string }) => semester.id === firstSlot.rows[0].id);
    expect(listedSlot).toMatchObject({ start_date: '2099-02-01', end_date: '2099-02-01' });
    const invalidSchedule = await client.patch(
      `/api/v1/batches/${newBatch.body.data.id}/semesters/${firstSlot.rows[0].id}`,
      { endDate: '2099-01-31' },
      superAdminToken,
    );
    expect(invalidSchedule.status).toBe(400);
    const unchangedSchedule = await db.query<{ start_date: string; end_date: string }>(
      `SELECT start_date::text AS start_date, end_date::text AS end_date
       FROM batch_semesters WHERE id = $1`,
      [firstSlot.rows[0].id],
    );
    expect(unchangedSchedule.rows[0]).toEqual({ start_date: '2099-02-01', end_date: '2099-02-01' });

    const addedSlot = await client.post(
      `/api/v1/batches/${newBatch.body.data.id}/semesters`,
      { semesterId: semester2Id, academicYear: '2099-2100' },
      superAdminToken,
    );
    expect(addedSlot.status).toBe(201);
    const policyBeforeDelete = await db.query(
      'SELECT id FROM credit_requirements WHERE batch_semester_id = $1',
      [addedSlot.body.data.id],
    );
    expect(policyBeforeDelete.rows).toHaveLength(1);

    const deletedSlot = await client.delete(
      `/api/v1/batches/${newBatch.body.data.id}/semesters/${addedSlot.body.data.id}`,
      superAdminToken,
    );
    expect(deletedSlot.status).toBe(200);
    const policyAfterDelete = await db.query(
      'SELECT id FROM credit_requirements WHERE batch_semester_id = $1',
      [addedSlot.body.data.id],
    );
    expect(policyAfterDelete.rows).toHaveLength(0);

    const retainedVolunteer = await db.query<{ user_id: string }>(
      'SELECT user_id FROM volunteers WHERE id = $1',
      [vol2026Id],
    );
    const blockedDelete = await client.delete(`/api/v1/users/${retainedVolunteer.rows[0].user_id}`, superAdminToken);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.error.code).toBe('USER_HAS_RETAINED_RECORDS');
    const blockedRoleChange = await client.patch(
      `/api/v1/users/${retainedVolunteer.rows[0].user_id}`,
      { roleCode: 'DEPARTMENT_LEADER' },
      superAdminToken,
    );
    expect([400, 409]).toContain(blockedRoleChange.status);
    const retainedProfile = await db.query(
      'SELECT id FROM volunteers WHERE id = $1',
      [vol2026Id],
    );
    expect(retainedProfile.rows).toHaveLength(1);

    const volunteerRole = await db.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'VOLUNTEER'`,
    );
    const testUser = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role_id)
       VALUES ($1, 'test-hash', 'History-free Volunteer', $2) RETURNING id`,
      [`role-transition-${Date.now()}@example.test`, volunteerRole.rows[0].id],
    );
    await db.query(
      `INSERT INTO volunteers (
         user_id, full_name, registration_number, department_id, course, batch_id,
         current_semester_id, email, mobile_number, qr_token
       ) VALUES ($1, 'History-free Volunteer', $2, $3, 'BCA', $4, $5, $6, '9000099999', $7)`,
      [
        testUser.rows[0].id,
        `RT${Date.now()}`,
        csDeptId,
        batch2026Id,
        sem1Id,
        `volunteer-${Date.now()}@example.test`,
        `qr-${Date.now()}`,
      ],
    );
    const roleChange = await client.patch(
      `/api/v1/users/${testUser.rows[0].id}`,
      { roleCode: 'DEPARTMENT_LEADER' },
      superAdminToken,
    );
    expect(roleChange.status).toBe(200);
    const remainingProfile = await db.query(
      'SELECT id FROM volunteers WHERE user_id = $1',
      [testUser.rows[0].id],
    );
    expect(remainingProfile.rows).toHaveLength(0);
    expect((await client.delete(`/api/v1/users/${testUser.rows[0].id}`, superAdminToken)).status).toBe(200);
  });

  it('8c. Assigned department managers maintain contact cards visible to their volunteers', async () => {
    const created = await client.post('/api/v1/convenors', {
      departmentId: commDeptId,
      name: 'Commerce Contact',
      designation: 'Student Support',
      sortOrder: 3,
    }, commAdminToken);
    expect(created.status).toBe(201);
    expect(created.body.data.updated_at).toBeTruthy();

    const volunteerContacts = await client.get('/api/v1/convenors', vol2027Token);
    expect(volunteerContacts.status).toBe(200);
    expect(volunteerContacts.body.data).toContainEqual(
      expect.objectContaining({ id: created.body.data.id, updated_at: created.body.data.updated_at }),
    );

    const updated = await client.patch(
      `/api/v1/convenors/${created.body.data.id}`,
      { sortOrder: 8 },
      commAdminToken,
    );
    expect(updated.status).toBe(200);
    expect(updated.body.data.sort_order).toBe(8);
    expect(updated.body.data.updated_at).toBeTruthy();
    expect((await client.delete(`/api/v1/convenors/${created.body.data.id}`, commAdminToken)).status).toBe(200);
  });

  it('9. Logout immediately invalidates active JWT session via token_version', async () => {
    const logoutRes = await client.post('/api/v1/auth/logout', {}, commAdminToken);
    expect(logoutRes.status).toBe(200);

    const reusedToken = await client.get('/api/v1/auth/me', commAdminToken);
    expect(reusedToken.status).toBe(401);
    expect(reusedToken.body.error.code).toBe('SESSION_REVOKED');
  });
});
