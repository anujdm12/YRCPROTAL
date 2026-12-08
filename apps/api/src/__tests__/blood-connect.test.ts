import serverless from 'serverless-http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { DbPool } from '../db/client.js';
import { seedInstitution } from '../db/seed.js';
import { generateQrToken, hashPassword } from '../utils/crypto.js';
import { createTestPglitePool } from './pglite-adapter.js';

function makeClient(app: ReturnType<typeof createApp>) {
  const handler = serverless(app);
  const send = async (method: string, path: string, body?: unknown, token?: string) => {
    const [urlPath, query] = path.split('?');
    const queryStringParameters = Object.fromEntries(new URLSearchParams(query ?? '').entries());
    const headers: Record<string, string> = { host: 'localhost' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await handler({
      httpMethod: method, path: urlPath, queryStringParameters, headers,
      body: body === undefined ? undefined : JSON.stringify(body), isBase64Encoded: false,
    }, {}) as { statusCode: number; body?: string };
    return { status: response.statusCode, body: JSON.parse(response.body ?? 'null') };
  };
  return {
    get: (path: string, token?: string) => send('GET', path, undefined, token),
    post: (path: string, body?: unknown, token?: string) => send('POST', path, body, token),
    patch: (path: string, body?: unknown, token?: string) => send('PATCH', path, body, token),
  };
}

describe('Blood Connect donor directory', () => {
  let db: DbPool;
  let client: ReturnType<typeof makeClient>;
  let superAdminToken = '';
  let caAdminToken = '';
  let jointLeaderToken = '';
  let caVolunteerToken = '';
  let cstdVolunteerToken = '';
  let caVolunteerId = '';
  let cstdVolunteerId = '';
  let caDepartmentId = '';
  let cstdDepartmentId = '';
  let batch2026Id = '';

  async function createAccount(params: { email: string; name: string; role: string; departmentId?: string; volunteer?: boolean; reg?: string; batchId?: string }) {
    const role = await db.query<{ id: string }>('SELECT id FROM roles WHERE code = $1', [params.role]);
    const passwordHash = await hashPassword('BloodConnect-Test-123');
    const user = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role_id, status)
       VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING id`,
      [params.email, passwordHash, params.name, role.rows[0].id],
    );
    if (params.departmentId && !params.volunteer) {
      await db.query(
        `INSERT INTO department_assignments (user_id, department_id, role_id, is_active)
         VALUES ($1, $2, $3, TRUE)`, [user.rows[0].id, params.departmentId, role.rows[0].id],
      );
    }
    if (!params.volunteer) return user.rows[0].id;

    const batchId = params.batchId ?? batch2026Id;
    const semester = await db.query<{ semester_id: string }>(
      `SELECT semester_id FROM batch_semesters WHERE batch_id = $1 AND is_current = TRUE`, [batchId],
    );
    const volunteer = await db.query<{ id: string }>(
      `INSERT INTO volunteers (
         user_id, full_name, registration_number, department_id, course, batch_id,
         current_semester_id, email, mobile_number, qr_token
       ) VALUES ($1, $2, $3, $4, 'BCA', $5, $6, $7, '+91 90000 10000', $8) RETURNING id`,
      [user.rows[0].id, params.name, params.reg, params.departmentId, batchId,
        semester.rows[0].semester_id, params.email, generateQrToken(params.reg ?? params.email)],
    );
    return volunteer.rows[0].id;
  }

  async function accessToken(email: string) {
    const login = await client.post('/api/v1/auth/login', { email, password: 'BloodConnect-Test-123' });
    expect(login.status).toBe(200);
    return login.body.data.accessToken as string;
  }

  beforeAll(async () => {
    db = await createTestPglitePool();
    await seedInstitution(db);
    client = makeClient(createApp(db, { disableRateLimit: true }));
    const depts = await db.query<{ id: string; code: string }>('SELECT id, code FROM departments WHERE code IN (\'CA\', \'CSTD\', \'COMM\')');
    caDepartmentId = depts.rows.find((dept) => dept.code === 'CA')!.id;
    cstdDepartmentId = depts.rows.find((dept) => dept.code === 'CSTD')!.id;
    const commDepartmentId = depts.rows.find((dept) => dept.code === 'COMM')!.id;
    batch2026Id = (await db.query<{ id: string }>("SELECT id FROM academic_batches WHERE batch_code = '2026'")).rows[0].id;
    const batch2027Id = (await db.query<{ id: string }>("SELECT id FROM academic_batches WHERE batch_code = '2027'")).rows[0].id;
    const admin = await client.post('/api/v1/auth/login', { email: 'admin.test@example.invalid', password: 'test-only-password-123' });
    superAdminToken = admin.body.data.accessToken;

    await createAccount({ email: 'blood.ca.admin@test.invalid', name: 'CA Blood Admin', role: 'DEPARTMENT_ADMIN', departmentId: caDepartmentId });
    await createAccount({ email: 'blood.joint@test.invalid', name: 'Shared YRC Leader', role: 'DEPARTMENT_LEADER', departmentId: caDepartmentId });
    await createAccount({ email: 'blood.comm.admin@test.invalid', name: 'Commerce Blood Admin', role: 'DEPARTMENT_ADMIN', departmentId: commDepartmentId });
    caVolunteerId = await createAccount({ email: 'blood.ca.volunteer@test.invalid', name: 'CA Donor', role: 'VOLUNTEER', volunteer: true, departmentId: caDepartmentId, reg: 'BC26CA001' });
    cstdVolunteerId = await createAccount({ email: 'blood.cstd.volunteer@test.invalid', name: 'CSTD Donor', role: 'VOLUNTEER', volunteer: true, departmentId: cstdDepartmentId, reg: 'BC26CS001', batchId: batch2027Id });
    await client.post('/api/v1/auth/login', { email: 'blood.comm.admin@test.invalid', password: 'BloodConnect-Test-123' });
    const cstdLeaderAccess = await db.query('SELECT 1 FROM department_access_group_members WHERE department_id = $1 AND group_code = \'CA_CSTD_LEADERSHIP\'', [cstdDepartmentId]);
    expect(cstdLeaderAccess.rows).toHaveLength(2);
    caAdminToken = await accessToken('blood.ca.admin@test.invalid');
    jointLeaderToken = await accessToken('blood.joint@test.invalid');
    caVolunteerToken = await accessToken('blood.ca.volunteer@test.invalid');
    cstdVolunteerToken = await accessToken('blood.cstd.volunteer@test.invalid');
  });

  afterAll(async () => { await db.close(); });

  it('supports pending onboarding, explicit consent, availability, scoped directory search, withdrawal, and audit', async () => {
    expect((await client.get('/api/v1/blood-connect/directory')).status).toBe(401);
    expect((await client.get('/api/v1/blood-connect/directory', caVolunteerToken)).status).toBe(403);
    const pending = await client.get('/api/v1/blood-connect/me', caVolunteerToken);
    expect(pending.status).toBe(200);
    expect(pending.body.data.blood_connect_onboarding_completed_at).toBeNull();
    expect(pending.body.data.donor_consent).toBe(false);
    await expect(db.query('UPDATE volunteers SET blood_connect_donor_consent = TRUE WHERE id = $1', [caVolunteerId]))
      .rejects.toThrow(/blood_connect_consent_check/);

    for (const group of ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN']) {
      expect((await client.patch('/api/v1/blood-connect/me', { bloodGroup: group }, caVolunteerToken)).status).toBe(200);
      expect((await client.get('/api/v1/blood-connect/me', caVolunteerToken)).body.data.blood_group).toBe(group);
    }
    const bloodGroupWithoutConsent = await client.get('/api/v1/blood-connect/me', caVolunteerToken);
    expect(bloodGroupWithoutConsent.body.data.donor_consent).toBe(false);
    expect(bloodGroupWithoutConsent.body.data.blood_connect_onboarding_completed_at).toBeNull();
    expect((await client.get('/api/v1/blood-connect/directory', superAdminToken)).body.data.rows).toHaveLength(0);

    const optedIn = await client.post('/api/v1/blood-connect/me/onboarding', { bloodGroup: 'A+', donorConsent: true }, caVolunteerToken);
    expect(optedIn.status).toBe(200);
    const genericVolunteerDetails = await client.get(`/api/v1/volunteers/${caVolunteerId}`, caAdminToken);
    expect(genericVolunteerDetails.status).toBe(200);
    expect(genericVolunteerDetails.body.data.volunteer).not.toHaveProperty('blood_group');
    expect(genericVolunteerDetails.body.data.volunteer).not.toHaveProperty('blood_connect_donor_consent');
    await client.patch('/api/v1/blood-connect/me', { availability: 'AVAILABLE', lastDonationDate: '2025-03-01' }, caVolunteerToken);
    const scoped = await client.get(`/api/v1/blood-connect/directory?q=BC26CA001&bloodGroup=A%2B&departmentId=${caDepartmentId}&batchId=${batch2026Id}&availability=AVAILABLE`, caAdminToken);
    expect(scoped.status).toBe(200);
    expect(scoped.body.data.total).toBe(1);
    expect(scoped.body.data.rows[0]).toMatchObject({ id: caVolunteerId, consent_status: 'OPTED_IN', availability: 'AVAILABLE', last_blood_donation_date: '2025-03-01' });
    expect(scoped.body.data.rows[0]).not.toHaveProperty('contact_number');
    const contact = await client.post(`/api/v1/blood-connect/directory/${caVolunteerId}/contact-access`, { channel: 'CALL' }, caAdminToken);
    expect(contact.status).toBe(200);
    expect(contact.body.data.contactNumber).toBe('+91 90000 10000');
    expect((await client.post(`/api/v1/blood-connect/directory/${caVolunteerId}/contact-access`, { channel: 'CALL' }, caVolunteerToken)).status).toBe(403);
    expect((await client.get(`/api/v1/blood-connect/directory?departmentId=${cstdDepartmentId}`, caAdminToken)).status).toBe(403);
    expect((await client.get('/api/v1/blood-connect/directory?bloodGroup=A%2B', jointLeaderToken)).body.data.total).toBe(1);

    await client.post('/api/v1/blood-connect/me/onboarding', { bloodGroup: 'O-', donorConsent: true }, cstdVolunteerToken);
    const sharedScope = await client.get('/api/v1/blood-connect/directory', jointLeaderToken);
    expect(sharedScope.body.data.total).toBe(2);
    expect((await client.get('/api/v1/blood-connect/directory', caAdminToken)).body.data.total).toBe(1);
    const commAdminToken = await accessToken('blood.comm.admin@test.invalid');
    expect((await client.get('/api/v1/blood-connect/directory', commAdminToken)).body.data.total).toBe(0);

    await db.query(`UPDATE volunteers SET blood_connect_availability_confirmed_at = NOW() - INTERVAL '100 days' WHERE id = $1`, [caVolunteerId]);
    const stale = await client.get('/api/v1/blood-connect/directory?availability=NOT_CONFIRMED', superAdminToken);
    expect(stale.body.data.rows.some((row: any) => row.id === caVolunteerId)).toBe(true);

    const withdrawn = await client.patch('/api/v1/blood-connect/me', { donorConsent: false }, caVolunteerToken);
    expect(withdrawn.status).toBe(200);
    const withdrawnProfile = await client.get('/api/v1/blood-connect/me', caVolunteerToken);
    expect(withdrawnProfile.body.data).toMatchObject({ donor_consent: false, availability: 'NOT_CONFIRMED', availability_confirmed_at: null });
    const afterWithdrawal = await client.get('/api/v1/blood-connect/directory?bloodGroup=A%2B', superAdminToken);
    expect(afterWithdrawal.body.data.rows.some((row: any) => row.id === caVolunteerId)).toBe(false);
    expect((await client.post(`/api/v1/blood-connect/directory/${caVolunteerId}/contact-access`, { channel: 'WHATSAPP' }, superAdminToken)).status).toBe(404);
    const contactAudit = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'volunteer_blood_connect'
       AND entity_id = $1 AND action = 'BLOOD_CONNECT_CONTACT_ACCESSED'`, [caVolunteerId],
    );
    expect(Number(contactAudit.rows[0].count)).toBe(1);
    const audit = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'volunteer_blood_connect' AND entity_id = $1
       AND action = 'BLOOD_CONNECT_CONSENT_WITHDRAWN'`, [caVolunteerId],
    );
    expect(Number(audit.rows[0].count)).toBe(1);
  });

  it('stores optional new-registration blood group and consent, then carries them into the approved volunteer', async () => {
    const batch = await db.query<{ current_semester_label: string }>(
      `SELECT s.label AS current_semester_label FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id WHERE bs.batch_id = $1 AND bs.is_current = TRUE`, [batch2026Id],
    );
    expect(batch.rows).toHaveLength(1);
    const registration = await client.post('/api/v1/auth/register', {
      fullName: 'Blood Connect New Volunteer', dateOfBirth: '2005-04-04', registrationNumber: 'BC26NEW001',
      departmentId: caDepartmentId, course: 'BCA', batchId: batch2026Id,
      email: 'blood.connect.new@kristujayanti.com', mobileNumber: '+91 90000 10001',
      password: 'Volunteer@123', confirmPassword: 'Volunteer@123', termsAccepted: true,
      bloodGroup: 'AB+', bloodConnectDonorConsent: true,
    });
    expect(registration.status).toBe(201);
    const application = await db.query<{ blood_group: string; blood_connect_donor_consent: boolean; blood_connect_consent_answered_at: Date | null }>(
      'SELECT blood_group, blood_connect_donor_consent, blood_connect_consent_answered_at FROM volunteer_applications WHERE id = $1',
      [registration.body.data.applicationId],
    );
    expect(application.rows[0]).toMatchObject({ blood_group: 'AB+', blood_connect_donor_consent: true });
    expect(application.rows[0].blood_connect_consent_answered_at).not.toBeNull();

    const approved = await client.post(`/api/v1/volunteers/registrations/${registration.body.data.applicationId}/decision`, { action: 'approve', emailOwnershipVerified: true }, superAdminToken);
    expect(approved.status).toBe(200);
    const transferred = await db.query<{ blood_group: string; blood_connect_donor_consent: boolean; blood_connect_onboarding_completed_at: Date | null; blood_connect_consent_at: Date | null }>(
      `SELECT blood_group, blood_connect_donor_consent, blood_connect_onboarding_completed_at, blood_connect_consent_at
       FROM volunteers WHERE id = (SELECT volunteer_id FROM volunteer_applications WHERE id = $1)`,
      [registration.body.data.applicationId],
    );
    expect(transferred.rows[0]).toMatchObject({ blood_group: 'AB+', blood_connect_donor_consent: true });
    expect(transferred.rows[0].blood_connect_onboarding_completed_at).not.toBeNull();
    expect(transferred.rows[0].blood_connect_consent_at).not.toBeNull();
  });

  it('returns real dashboard, analytics, and onboarding data and restricts settings to Super Admin', async () => {
    const overview = await client.get('/api/v1/blood-connect/overview', superAdminToken);
    expect(overview.status).toBe(200);
    expect(overview.body.data.total_volunteers).toBeGreaterThanOrEqual(3);
    expect(overview.body.data.bloodGroupDistribution).toHaveProperty('AB+');
    const analytics = await client.get('/api/v1/blood-connect/analytics', superAdminToken);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.distribution).toHaveLength(9);
    const onboarding = await client.get('/api/v1/blood-connect/onboarding?status=COMPLETED_OPTED_IN', superAdminToken);
    expect(onboarding.status).toBe(200);
    expect(onboarding.body.data.rows.every((row: any) => row.onboarding_status === 'COMPLETED_OPTED_IN')).toBe(true);
    expect((await client.get('/api/v1/blood-connect/settings', caAdminToken)).status).toBe(403);
    expect((await client.patch('/api/v1/blood-connect/settings', { availabilityConfirmationDays: 120 }, caAdminToken)).status).toBe(403);
    const settings = await client.patch('/api/v1/blood-connect/settings', { availabilityConfirmationDays: 120 }, superAdminToken);
    expect(settings.status).toBe(200);
    expect(settings.body.data.availabilityConfirmationDays).toBe(120);
    expect((await client.patch('/api/v1/blood-connect/settings', { availabilityConfirmationDays: 0 }, superAdminToken)).status).toBe(400);
    expect((await client.get('/api/v1/blood-connect/export', superAdminToken)).status).toBe(404);
  });
});
