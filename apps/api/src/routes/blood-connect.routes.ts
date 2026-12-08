import { Router } from 'express';
import { BLOOD_GROUPS, PERMISSIONS, bloodConnectProfileSchema, donorAvailabilitySchema } from '@yrc/shared';
import { z } from 'zod';
import { isSuperAdmin, requireAuth, requireAnyPermission, requirePermission } from '../middleware/auth.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const bloodConnectRouter = Router();
bloodConnectRouter.use(requireAuth);

function volunteerIdOrThrow(req: Parameters<typeof requireAuth>[0]): string {
  const volunteerId = req.authUser?.volunteerId;
  if (!volunteerId) throw new AppError(403, 'VOLUNTEER_ACCOUNT_REQUIRED', 'This Blood Connect action is available to volunteer accounts.');
  return volunteerId;
}

function departmentScope(req: Parameters<typeof requireAuth>[0]): string[] | null {
  if (isSuperAdmin(req.authUser!)) return null;
  if (!req.authUser!.departmentIds.length) throw new AppError(403, 'FORBIDDEN', 'No department access is assigned to this account.');
  return req.authUser!.departmentIds;
}

async function getAvailabilityConfirmationDays(db: Parameters<typeof requireAuth>[0]['db']): Promise<number> {
  const setting = await db.query<{ value_json: unknown }>(
    `SELECT value_json FROM system_settings WHERE key = 'blood_connect_availability_confirmation_days'`,
  );
  const days = Number(setting.rows[0]?.value_json ?? 90);
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 90;
}

function validateDonationDate(value: string | null | undefined): void {
  if (value === undefined || value === null) return;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value > new Date().toISOString().slice(0, 10)) {
    throw new AppError(400, 'INVALID_DONATION_DATE', 'Last donation date must be a valid date that is not in the future.');
  }
}

bloodConnectRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const volunteerId = volunteerIdOrThrow(req);
    const days = await getAvailabilityConfirmationDays(req.db);
    const result = await req.db.query(
      `SELECT blood_group, blood_connect_onboarding_completed_at,
              blood_connect_donor_consent AS donor_consent, blood_connect_consent_at AS consent_at,
              blood_connect_consent_withdrawn_at AS consent_withdrawn_at,
              CASE WHEN blood_connect_availability IN ('AVAILABLE', 'UNAVAILABLE')
                         AND blood_connect_availability_confirmed_at >= NOW() - ($2::int * INTERVAL '1 day')
                   THEN blood_connect_availability ELSE 'NOT_CONFIRMED' END AS availability,
              blood_connect_availability_confirmed_at AS availability_confirmed_at,
              last_blood_donation_date AS last_donation_date
       FROM volunteers WHERE id = $1`,
      [volunteerId, days],
    );
    if (!result.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Volunteer profile was not found.');
    res.json({ success: true, data: { ...result.rows[0], availability_confirmation_days: days } });
  }),
);

bloodConnectRouter.post(
  '/me/onboarding',
  asyncHandler(async (req, res) => {
    const volunteerId = volunteerIdOrThrow(req);
    const input = z.object({
      bloodGroup: z.enum(BLOOD_GROUPS),
      donorConsent: z.boolean(),
    }).parse(req.body);
    const result = await req.db.withTransaction(async (tx) => {
      const current = await tx.query<{ blood_connect_donor_consent: boolean; blood_connect_onboarding_completed_at: Date | null }>(
        `SELECT blood_connect_donor_consent, blood_connect_onboarding_completed_at
         FROM volunteers WHERE id = $1 FOR UPDATE`, [volunteerId],
      );
      if (!current.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Volunteer profile was not found.');
      const now = new Date();
      const wasConsented = current.rows[0].blood_connect_donor_consent;
      await tx.query(
        `UPDATE volunteers SET blood_group = $1, blood_connect_donor_consent = $2,
           blood_connect_onboarding_completed_at = COALESCE(blood_connect_onboarding_completed_at, $3),
           blood_connect_consent_at = CASE WHEN $2 THEN $3 ELSE blood_connect_consent_at END,
           blood_connect_consent_withdrawn_at = CASE
             WHEN $2 THEN NULL WHEN $4 THEN $3 ELSE blood_connect_consent_withdrawn_at END,
           blood_connect_availability = CASE WHEN $2 THEN blood_connect_availability ELSE 'NOT_CONFIRMED' END,
           blood_connect_availability_confirmed_at = CASE WHEN $2 THEN blood_connect_availability_confirmed_at ELSE NULL END,
           updated_at = NOW()
         WHERE id = $5`,
        [input.bloodGroup, input.donorConsent, now, wasConsented, volunteerId],
      );
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: input.donorConsent ? 'BLOOD_CONNECT_CONSENT_GRANTED' : 'BLOOD_CONNECT_ONBOARDING_DECLINED',
        entityType: 'volunteer_blood_connect', entityId: volunteerId,
        metadata: { fields: ['blood_group', 'donor_consent', 'onboarding_completed'] }, req,
      });
      return { onboardingCompleted: true, donorConsent: input.donorConsent };
    });
    res.json({ success: true, data: result });
  }),
);

bloodConnectRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const volunteerId = volunteerIdOrThrow(req);
    const input = bloodConnectProfileSchema.parse(req.body);
    validateDonationDate(input.lastDonationDate);
    const result = await req.db.withTransaction(async (tx) => {
      const current = await tx.query<{
        blood_connect_donor_consent: boolean; blood_connect_consent_at: Date | null;
        blood_connect_consent_withdrawn_at: Date | null; blood_connect_onboarding_completed_at: Date | null;
        blood_connect_availability_confirmed_at: Date | null;
      }>(
        `SELECT blood_connect_donor_consent, blood_connect_consent_at,
                blood_connect_consent_withdrawn_at, blood_connect_onboarding_completed_at,
                blood_connect_availability_confirmed_at
         FROM volunteers WHERE id = $1 FOR UPDATE`, [volunteerId],
      );
      if (!current.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Volunteer profile was not found.');
      const row = current.rows[0];
      const consent = input.donorConsent ?? row.blood_connect_donor_consent;
      const consentAt = input.donorConsent === true && !row.blood_connect_donor_consent
        ? new Date() : row.blood_connect_consent_at;
      const withdrawnAt = input.donorConsent === true
        ? null : input.donorConsent === false && row.blood_connect_donor_consent ? new Date() : row.blood_connect_consent_withdrawn_at;
      const completedAt = input.donorConsent !== undefined
        ? row.blood_connect_onboarding_completed_at ?? new Date() : row.blood_connect_onboarding_completed_at;
      const availabilityConfirmedAt = input.availability && input.availability !== 'NOT_CONFIRMED'
        ? new Date() : row.blood_connect_availability_confirmed_at;
      const availability = input.donorConsent === false
        ? 'NOT_CONFIRMED' : input.availability ?? null;
      const confirmedAt = input.donorConsent === false
        ? null : availabilityConfirmedAt;
      await tx.query(
        `UPDATE volunteers SET
           blood_group = COALESCE($1, blood_group),
           blood_connect_donor_consent = $2,
           blood_connect_consent_at = $3,
           blood_connect_consent_withdrawn_at = $4,
           blood_connect_onboarding_completed_at = $5,
           blood_connect_availability = COALESCE($6, blood_connect_availability),
           blood_connect_availability_confirmed_at = $7,
           last_blood_donation_date = CASE WHEN $8::boolean THEN $9::date ELSE last_blood_donation_date END,
           updated_at = NOW()
         WHERE id = $10`,
        [input.bloodGroup ?? null, consent, consentAt, withdrawnAt, completedAt,
          availability, confirmedAt,
          input.lastDonationDate !== undefined, input.lastDonationDate ?? null, volunteerId],
      );
      const actions = [
        ...(input.donorConsent === true && !row.blood_connect_donor_consent ? ['BLOOD_CONNECT_CONSENT_GRANTED'] : []),
        ...(input.donorConsent === false && row.blood_connect_donor_consent ? ['BLOOD_CONNECT_CONSENT_WITHDRAWN'] : []),
      ];
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: actions[0] ?? 'BLOOD_CONNECT_PROFILE_UPDATED',
        entityType: 'volunteer_blood_connect', entityId: volunteerId,
        metadata: { fields: Object.keys(input) }, req,
      });
      return { donorConsent: consent, updatedFields: Object.keys(input) };
    });
    res.json({ success: true, data: result });
  }),
);

bloodConnectRouter.get(
  '/filters',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const [departments, batches] = await Promise.all([
      req.db.query(
        `SELECT id, name, code FROM departments
         WHERE status = 'ACTIVE' AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[])) ORDER BY name`, [scope],
      ),
      req.db.query(
        `SELECT DISTINCT ab.id, ab.batch_code, ab.name
         FROM academic_batches ab JOIN volunteers v ON v.batch_id = ab.id
         WHERE ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
         ORDER BY ab.batch_code DESC`, [scope],
      ),
    ]);
    res.json({ success: true, data: { departments: departments.rows, batches: batches.rows } });
  }),
);

bloodConnectRouter.get(
  '/overview',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const days = await getAvailabilityConfirmationDays(req.db);
    const result = await req.db.query<Record<string, string>>(
      `SELECT COUNT(*) AS total_volunteers,
              COUNT(*) FILTER (WHERE v.blood_connect_onboarding_completed_at IS NOT NULL) AS onboarding_completed,
              COUNT(*) FILTER (WHERE v.blood_connect_onboarding_completed_at IS NULL) AS onboarding_pending,
              COUNT(*) FILTER (WHERE v.blood_connect_onboarding_completed_at IS NOT NULL AND v.blood_connect_donor_consent) AS opted_in,
              COUNT(*) FILTER (WHERE v.blood_connect_onboarding_completed_at IS NOT NULL AND NOT v.blood_connect_donor_consent) AS declined,
              COUNT(*) FILTER (WHERE v.blood_connect_donor_consent AND v.account_status = 'ACTIVE'
                AND v.blood_connect_availability = 'AVAILABLE'
                AND v.blood_connect_availability_confirmed_at >= NOW() - ($2::int * INTERVAL '1 day')) AS available,
              COUNT(*) FILTER (WHERE v.blood_connect_donor_consent AND v.account_status = 'ACTIVE'
                AND v.blood_connect_availability = 'UNAVAILABLE'
                AND v.blood_connect_availability_confirmed_at >= NOW() - ($2::int * INTERVAL '1 day')) AS unavailable,
              COUNT(*) FILTER (WHERE v.blood_connect_donor_consent AND v.account_status = 'ACTIVE'
                AND (v.blood_connect_availability = 'NOT_CONFIRMED' OR v.blood_connect_availability_confirmed_at IS NULL
                  OR v.blood_connect_availability_confirmed_at < NOW() - ($2::int * INTERVAL '1 day'))) AS not_confirmed
       FROM volunteers v WHERE ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))`,
      [scope, days],
    );
    const groupCounts = await req.db.query<{ blood_group: string; donor_count: string }>(
      `SELECT COALESCE(blood_group, 'UNKNOWN') AS blood_group, COUNT(*) AS donor_count
       FROM volunteers WHERE blood_connect_donor_consent = TRUE AND account_status = 'ACTIVE'
         AND ($1::uuid[] IS NULL OR department_id = ANY($1::uuid[]))
       GROUP BY COALESCE(blood_group, 'UNKNOWN')`, [scope],
    );
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_OVERVIEW_ACCESSED',
      entityType: 'blood_connect', metadata: { departmentScope: scope?.length ?? 'all' }, req,
    });
    res.json({ success: true, data: {
      ...Object.fromEntries(Object.entries(result.rows[0] ?? {}).map(([key, value]) => [key, Number(value)])),
      bloodGroupDistribution: Object.fromEntries(BLOOD_GROUPS.map((group) => [group, Number(groupCounts.rows.find((row) => row.blood_group === group)?.donor_count ?? 0)])),
      availabilityConfirmationDays: days,
    } });
  }),
);

bloodConnectRouter.get(
  '/directory',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const input = z.object({
      q: z.string().trim().max(100).optional().default(''),
      bloodGroup: z.enum(BLOOD_GROUPS).optional(),
      departmentId: z.string().uuid().optional(),
      batchId: z.string().uuid().optional(),
      availability: donorAvailabilitySchema.optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(50).default(25),
    }).parse(req.query);
    if (input.departmentId && scope && !scope.includes(input.departmentId)) {
      throw new AppError(403, 'FORBIDDEN', 'You cannot search donors in that department.');
    }
    const days = await getAvailabilityConfirmationDays(req.db);
    const cutoffResult = await req.db.query<{ cutoff: Date }>(
      `SELECT NOW() - ($1::int * INTERVAL '1 day') AS cutoff`, [days],
    );
    const cutoff = cutoffResult.rows[0].cutoff;
    const filters: string[] = ["v.blood_connect_donor_consent = TRUE", "v.account_status = 'ACTIVE'", '($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))'];
    const params: unknown[] = [scope];
    const add = (condition: string, value: unknown) => { params.push(value); filters.push(condition.replace('?', `$${params.length}`)); };
    if (input.q) {
      const pattern = `%${input.q}%`;
      const searchParams = [pattern, pattern, pattern].map((value) => { params.push(value); return `$${params.length}`; });
      filters.push(`(v.full_name ILIKE ${searchParams[0]} OR v.registration_number ILIKE ${searchParams[1]} OR v.blood_group ILIKE ${searchParams[2]})`);
    }
    if (input.bloodGroup) add('v.blood_group = ?', input.bloodGroup);
    if (input.departmentId) add('v.department_id = ?', input.departmentId);
    if (input.batchId) add('v.batch_id = ?', input.batchId);
    if (input.availability) {
      params.push(cutoff);
      const p = `$${params.length}`;
      filters.push(`(CASE WHEN v.blood_connect_availability IN ('AVAILABLE', 'UNAVAILABLE') AND v.blood_connect_availability_confirmed_at >= ${p} THEN v.blood_connect_availability ELSE 'NOT_CONFIRMED' END) = '${input.availability}'`);
    }
    const where = filters.join(' AND ');
    const count = await req.db.query<{ total: string }>(
      `SELECT COUNT(*) AS total FROM volunteers v WHERE ${where}`, params,
    );
    const pageParams = [...params, input.pageSize, (input.page - 1) * input.pageSize];
    const rows = await req.db.query(
      `SELECT v.id, v.full_name, v.registration_number, v.blood_group,
              d.id AS department_id, d.name AS department_name,
              ab.id AS batch_id, ab.batch_code, ab.name AS batch_name,
              'OPTED_IN' AS consent_status,
              CASE WHEN v.blood_connect_availability IN ('AVAILABLE', 'UNAVAILABLE')
                         AND v.blood_connect_availability_confirmed_at >= $${params.length + 1}::timestamptz
                   THEN v.blood_connect_availability ELSE 'NOT_CONFIRMED' END AS availability,
              v.blood_connect_availability_confirmed_at AS availability_confirmed_at,
              TO_CHAR(v.last_blood_donation_date, 'YYYY-MM-DD') AS last_blood_donation_date
       FROM volunteers v JOIN departments d ON d.id = v.department_id
       JOIN academic_batches ab ON ab.id = v.batch_id
       WHERE ${where}
       ORDER BY v.full_name, v.registration_number
       LIMIT $${params.length + 2} OFFSET $${params.length + 3}`,
      [...pageParams.slice(0, params.length), cutoff, ...pageParams.slice(params.length)],
    );
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_DIRECTORY_ACCESSED',
      entityType: 'blood_connect_directory',
      metadata: { filters: { bloodGroup: input.bloodGroup, departmentId: input.departmentId, batchId: input.batchId, availability: input.availability }, page: input.page, resultCount: rows.rows.length }, req,
    });
    res.json({ success: true, data: { rows: rows.rows, total: Number(count.rows[0]?.total ?? 0), page: input.page, pageSize: input.pageSize } });
  }),
);

bloodConnectRouter.post(
  '/directory/:volunteerId/contact-access',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const volunteerId = z.string().uuid().parse(req.params.volunteerId);
    const { channel } = z.object({ channel: z.enum(['CALL', 'WHATSAPP']) }).parse(req.body);
    const contactNumber = await req.db.withTransaction(async (tx) => {
      const donor = await tx.query<{ mobile_number: string }>(
        `SELECT mobile_number FROM volunteers
         WHERE id = $1 AND blood_connect_donor_consent = TRUE AND account_status = 'ACTIVE'
           AND ($2::uuid[] IS NULL OR department_id = ANY($2::uuid[]))
         FOR SHARE`, [volunteerId, scope],
      );
      if (!donor.rows[0]) throw new AppError(404, 'DONOR_NOT_AVAILABLE', 'This volunteer is no longer available in the consenting donor directory.');
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_CONTACT_ACCESSED',
        entityType: 'volunteer_blood_connect', entityId: volunteerId,
        metadata: { channel }, req,
      });
      return donor.rows[0].mobile_number;
    });
    res.json({ success: true, data: { contactNumber } });
  }),
);

bloodConnectRouter.get(
  '/analytics',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const [groups, departments, batches] = await Promise.all([
      req.db.query<{ blood_group: string; donor_count: string }>(
        `SELECT COALESCE(blood_group, 'UNKNOWN') AS blood_group, COUNT(*) AS donor_count
         FROM volunteers WHERE blood_connect_donor_consent = TRUE AND account_status = 'ACTIVE'
           AND ($1::uuid[] IS NULL OR department_id = ANY($1::uuid[]))
         GROUP BY COALESCE(blood_group, 'UNKNOWN')`, [scope],
      ),
      req.db.query(
        `SELECT d.id, d.name AS department_name, COUNT(*) AS donor_count
         FROM volunteers v JOIN departments d ON d.id = v.department_id
         WHERE v.blood_connect_donor_consent = TRUE AND v.account_status = 'ACTIVE'
           AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
         GROUP BY d.id, d.name ORDER BY d.name`, [scope],
      ),
      req.db.query(
        `SELECT ab.id, ab.batch_code, ab.name AS batch_name, COUNT(*) AS donor_count
         FROM volunteers v JOIN academic_batches ab ON ab.id = v.batch_id
         WHERE v.blood_connect_donor_consent = TRUE AND v.account_status = 'ACTIVE'
           AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
         GROUP BY ab.id, ab.batch_code, ab.name ORDER BY ab.start_year DESC`, [scope],
      ),
    ]);
    const total = groups.rows.reduce((sum, row) => sum + Number(row.donor_count), 0);
    const distribution = BLOOD_GROUPS.map((bloodGroup) => {
      const donors = Number(groups.rows.find((row) => row.blood_group === bloodGroup)?.donor_count ?? 0);
      return { bloodGroup, donors, percentage: total ? Math.round((donors / total) * 1000) / 10 : 0 };
    });
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_ANALYTICS_ACCESSED',
      entityType: 'blood_connect', metadata: { departmentScope: scope?.length ?? 'all' }, req,
    });
    res.json({ success: true, data: { total, distribution, departments: departments.rows, batches: batches.rows } });
  }),
);

bloodConnectRouter.get(
  '/onboarding',
  requireAnyPermission([PERMISSIONS.BLOOD_CONNECT_VIEW_DIRECTORY]),
  asyncHandler(async (req, res) => {
    const scope = departmentScope(req);
    const input = z.object({
      q: z.string().trim().max(100).optional().default(''),
      departmentId: z.string().uuid().optional(), batchId: z.string().uuid().optional(),
      status: z.enum(['COMPLETED_OPTED_IN', 'COMPLETED_DECLINED', 'PENDING', 'MISSING_BLOOD_GROUP']).optional(),
      page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50),
    }).parse(req.query);
    if (input.departmentId && scope && !scope.includes(input.departmentId)) throw new AppError(403, 'FORBIDDEN', 'You cannot view onboarding records in that department.');
    const conditions = ['($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))'];
    const params: unknown[] = [scope];
    const add = (clause: string, value: unknown) => { params.push(value); conditions.push(clause.replace('?', `$${params.length}`)); };
    if (input.q) {
      const pattern = `%${input.q}%`;
      params.push(pattern, pattern);
      conditions.push(`(v.full_name ILIKE $${params.length - 1} OR v.registration_number ILIKE $${params.length})`);
    }
    if (input.departmentId) add('v.department_id = ?', input.departmentId);
    if (input.batchId) add('v.batch_id = ?', input.batchId);
    if (input.status) {
      const clauses: Record<string, string> = {
        COMPLETED_OPTED_IN: 'v.blood_connect_onboarding_completed_at IS NOT NULL AND v.blood_connect_donor_consent = TRUE',
        COMPLETED_DECLINED: 'v.blood_connect_onboarding_completed_at IS NOT NULL AND v.blood_connect_donor_consent = FALSE',
        PENDING: 'v.blood_connect_onboarding_completed_at IS NULL AND v.blood_group IS NOT NULL',
        MISSING_BLOOD_GROUP: 'v.blood_group IS NULL',
      };
      conditions.push(clauses[input.status]);
    }
    const where = conditions.join(' AND ');
    const count = await req.db.query<{ total: string }>(`SELECT COUNT(*) AS total FROM volunteers v WHERE ${where}`, params);
    const pageParams = [...params, input.pageSize, (input.page - 1) * input.pageSize];
    const rows = await req.db.query(
      `SELECT v.id, v.full_name, v.registration_number, v.blood_group,
              d.id AS department_id, d.name AS department_name, ab.id AS batch_id, ab.batch_code,
              CASE WHEN v.blood_connect_onboarding_completed_at IS NULL THEN 'PENDING'
                   WHEN v.blood_connect_donor_consent THEN 'COMPLETED_OPTED_IN' ELSE 'COMPLETED_DECLINED' END AS onboarding_status,
              v.blood_connect_onboarding_completed_at
       FROM volunteers v JOIN departments d ON d.id = v.department_id
       JOIN academic_batches ab ON ab.id = v.batch_id
       WHERE ${where} ORDER BY v.full_name, v.registration_number
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      pageParams,
    );
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_ONBOARDING_ACCESSED',
      entityType: 'blood_connect_onboarding', metadata: { filters: { departmentId: input.departmentId, batchId: input.batchId, status: input.status }, resultCount: rows.rows.length }, req,
    });
    res.json({ success: true, data: { rows: rows.rows, total: Number(count.rows[0]?.total ?? 0), page: input.page, pageSize: input.pageSize } });
  }),
);

bloodConnectRouter.get(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  asyncHandler(async (req, res) => {
    const days = await getAvailabilityConfirmationDays(req.db);
    res.json({ success: true, data: { availabilityConfirmationDays: days } });
  }),
);

bloodConnectRouter.patch(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  asyncHandler(async (req, res) => {
    const { availabilityConfirmationDays } = z.object({ availabilityConfirmationDays: z.number().int().min(1).max(3650) }).parse(req.body);
    await req.db.query(
      `INSERT INTO system_settings (key, value_json, description, updated_by, updated_at)
       VALUES ('blood_connect_availability_confirmation_days', $1::jsonb,
         'Days after which opted-in donors show as Not Confirmed until they reconfirm availability.', $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json,
         updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(availabilityConfirmationDays), req.authUser!.id],
    );
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id, action: 'BLOOD_CONNECT_AVAILABILITY_PERIOD_UPDATED',
      entityType: 'blood_connect_settings', metadata: { availabilityConfirmationDays }, req,
    });
    res.json({ success: true, data: { availabilityConfirmationDays } });
  }),
);
