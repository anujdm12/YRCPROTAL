import serverless from 'serverless-http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { DbPool } from '../db/client.js';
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
    options: { token?: string; body?: unknown } = {},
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
    post: (path: string, body?: unknown, token?: string) => send('POST', path, { body, token }),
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
  let batch2026Id = '';
  let batch2027Id = '';
  let sem1Id = '';
  let sem3Id = '';
  let vol2026Token = '';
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
  });

  it('2. Super Admin login & permanent institutional lock verification', async () => {
    const loginRes = await client.post('/api/v1/auth/login', {
      email: 'yrc.admin@kristujayanti.com',
      password: 'ChangeMe@KJU2026!',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.role).toBe('SUPER_ADMIN');
    superAdminToken = loginRes.body.data.accessToken;

    const lockRes = await client.patch(
      '/api/v1/settings/institution_name',
      { value: 'Other University' },
      superAdminToken,
    );
    expect(lockRes.status).toBe(403);
    expect(lockRes.body.error.code).toBe('INSTITUTION_LOCKED');
  });

  it('3. Department setup & Department Admin assignment with RBAC boundaries', async () => {
    const deptRes = await client.get('/api/v1/departments', superAdminToken);
    expect(deptRes.status).toBe(200);
    const cs = deptRes.body.data.find((d: { code: string }) => d.code === 'CS');
    const comm = deptRes.body.data.find((d: { code: string }) => d.code === 'COMM');
    expect(cs).toBeDefined();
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

    const reg2026 = await client.post('/api/v1/auth/register', {
      fullName: 'Ananya Rao',
      registrationNumber: '26BCAA101',
      departmentId: csDeptId,
      course: 'BCA',
      batchId: batch2026Id,
      email: 'ananya.26bcaa101@kristujayanti.com',
      mobileNumber: '9876543210',
      gender: 'FEMALE',
      password: 'Volunteer@123',
    });
    expect(reg2026.status).toBe(201);
    vol2026Token = reg2026.body.data.accessToken;
    vol2026Id = reg2026.body.data.user.volunteerId;

    const meRes = await client.get('/api/v1/auth/me', vol2026Token);
    vol2026Qr = meRes.body.data.volunteerProfile.qr_token;
    expect(meRes.body.data.volunteerProfile.semester_number).toBe(3);

    const reg2027 = await client.post('/api/v1/auth/register', {
      fullName: 'Rohan Nair',
      registrationNumber: '27BCOM205',
      departmentId: commDeptId,
      course: 'B.Com',
      batchId: batch2027Id,
      email: 'rohan.27bcom205@kristujayanti.com',
      mobileNumber: '9876500000',
      gender: 'MALE',
      password: 'Volunteer@123',
    });
    expect(reg2027.status).toBe(201);
    vol2027Id = reg2027.body.data.user.volunteerId;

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

    const scan2026 = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: sharedEventId, qrTokenOrRegNo: vol2026Qr },
      csAdminToken,
    );
    expect(scan2026.status).toBe(201);

    const scan2027 = await client.post(
      '/api/v1/attendance/scan-qr',
      { eventId: sharedEventId, qrTokenOrRegNo: vol2027Qr },
      commAdminToken,
    );
    expect(scan2027.status).toBe(201);

    const att2026 = await client.get('/api/v1/attendance', vol2026Token);
    expect(att2026.body.data[0].semester_label).toBe('3rd Semester');

    const att2027 = await client.get(`/api/v1/attendance?volunteerId=${vol2027Id}`, commAdminToken);
    expect(att2027.body.data[0].semester_label).toBe('1st Semester');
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

  it('9. Logout immediately invalidates active JWT session via token_version', async () => {
    const logoutRes = await client.post('/api/v1/auth/logout', {}, commAdminToken);
    expect(logoutRes.status).toBe(200);

    const reusedToken = await client.get('/api/v1/auth/me', commAdminToken);
    expect(reusedToken.status).toBe(401);
    expect(reusedToken.body.error.code).toBe('SESSION_REVOKED');
  });
});
