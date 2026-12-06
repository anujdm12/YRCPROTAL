import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, ROLES, creditRequirementSchema } from '@yrc/shared';
import {
  assertDepartmentAccess,
  isSuperAdmin,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import {
  recalculateBatchSemesterEligibility,
  recalculateVolunteerEligibility,
  snapshotBatchSemesterEligibility,
} from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const eligibilityRouter = Router();

eligibilityRouter.use(requireAuth);

// Semester-wise administrative report. All data is keyed by batch_semester_id so
// activities and configured rules from another semester can never be included.
eligibilityRouter.get(
  '/semester-report/options',
  requirePermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN),
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const scope = isSuperAdmin(user) ? null : user.departmentIds;
    const batches = await req.db.query(
      `SELECT DISTINCT ab.id, ab.batch_code, ab.name
       FROM academic_batches ab
       WHERE EXISTS (SELECT 1 FROM volunteers v WHERE (v.batch_id = ab.id OR EXISTS (
           SELECT 1 FROM academic_enrollments ae WHERE ae.volunteer_id = v.id AND ae.batch_id = ab.id
         )) AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[])))
       ORDER BY ab.batch_code DESC`,
      [scope],
    );
    const semesters = await req.db.query(
      `SELECT s.id, s.label, s.semester_number FROM semesters s
       WHERE s.semester_number BETWEEN 1 AND 6
         AND EXISTS (SELECT 1 FROM academic_batches ab JOIN volunteers v ON (v.batch_id = ab.id OR EXISTS (
           SELECT 1 FROM academic_enrollments ae WHERE ae.volunteer_id = v.id AND ae.batch_id = ab.id
         ))
           WHERE ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[])))
       ORDER BY s.semester_number`,
      [scope],
    );
    const departments = await req.db.query(
      `SELECT id, name, code FROM departments
       WHERE ($1::uuid[] IS NULL OR id = ANY($1::uuid[])) AND status = 'ACTIVE'
       ORDER BY name`,
      [scope],
    );
    const slots = await req.db.query(
      `SELECT bs.id AS batch_semester_id, bs.batch_id, bs.semester_id,
              bs.academic_year, bs.is_current, bs.status AS semester_status,
              ab.batch_code, s.label AS semester_label, s.semester_number
       FROM batch_semesters bs
       JOIN academic_batches ab ON ab.id = bs.batch_id
       JOIN semesters s ON s.id = bs.semester_id
       WHERE s.semester_number BETWEEN 1 AND 6 AND EXISTS (
         SELECT 1 FROM volunteers v WHERE (v.batch_id = bs.batch_id OR EXISTS (
           SELECT 1 FROM academic_enrollments ae WHERE ae.volunteer_id = v.id AND ae.batch_semester_id = bs.id
         ))
           AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
       )
       ORDER BY s.semester_number, ab.batch_code`,
      [scope],
    );
    res.json({ success: true, data: { batches: batches.rows, semesters: semesters.rows, departments: departments.rows, slots: slots.rows } });
  }),
);

eligibilityRouter.get(
  '/semester-report',
  requirePermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN),
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const semesterId = z.string().uuid().parse(req.query.semesterId);
    const batchId = req.query.batchId ? z.string().uuid().parse(req.query.batchId) : undefined;
    const departmentId = req.query.departmentId ? z.string().uuid().parse(req.query.departmentId) : undefined;
    const search = String(req.query.search ?? '').trim().slice(0, 120);
    const format = String(req.query.format ?? 'json').toLowerCase();
    if (!['json', 'csv'].includes(format)) throw new AppError(400, 'INVALID_FORMAT', 'Format must be json or csv.');
    if (departmentId) assertDepartmentAccess(user, departmentId);
    if (format === 'csv' && !isSuperAdmin(user) &&
        !user.permissions.includes(PERMISSIONS.REPORTS_EXPORT_DEPARTMENT) &&
        !user.permissions.includes(PERMISSIONS.REPORTS_EXPORT_UNIVERSITY)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to export reports.');
    }

    const scopedDepartmentIds = isSuperAdmin(user)
      ? departmentId ? [departmentId] : null
      : departmentId ? [departmentId] : user.departmentIds;
    if (!isSuperAdmin(user) && scopedDepartmentIds && scopedDepartmentIds.length === 0) {
      return res.json({ success: true, data: { rows: [], summary: { total: 0, eligible: 0, notEligible: 0, percentage: 0 } } });
    }
    const params: unknown[] = [semesterId, scopedDepartmentIds, batchId ?? null, search ? `%${search}%` : null];
    const fetchRows = () => req.db.query<any>(
      `SELECT v.id AS volunteer_id, bs.id AS batch_semester_id, v.full_name, v.registration_number,
              v.account_status, d.id AS department_id, d.name AS department_name,
              ab.id AS batch_id, ab.batch_code, bs.academic_year,
              s.id AS semester_id, s.label AS semester_label, s.semester_number,
              er.id AS eligibility_record_id, er.status AS eligibility_status,
              er.activities_completed, er.activities_required, er.certificate_completed,
              er.calculated_at, er.is_snapshot, er.breakdown_json
       FROM batch_semesters bs
       JOIN semesters s ON s.id = bs.semester_id
       JOIN academic_batches ab ON ab.id = bs.batch_id
       JOIN volunteers v ON (
         EXISTS (
           SELECT 1 FROM academic_enrollments historical
           WHERE historical.volunteer_id = v.id AND historical.batch_semester_id = bs.id
             AND historical.status IN ('ENROLLED', 'COMPLETED')
         )
         OR EXISTS (
           SELECT 1 FROM eligibility_records historical_snapshot
           WHERE historical_snapshot.volunteer_id = v.id
             AND historical_snapshot.batch_semester_id = bs.id
             AND historical_snapshot.is_snapshot = TRUE
         )
         OR (bs.is_current = TRUE AND v.batch_id = bs.batch_id)
       )
       JOIN departments d ON d.id = v.department_id
       LEFT JOIN LATERAL (
         SELECT candidate.* FROM eligibility_records candidate
         WHERE candidate.volunteer_id = v.id
           AND candidate.batch_semester_id = bs.id
         ORDER BY CASE WHEN bs.is_current THEN candidate.is_snapshot ELSE NOT candidate.is_snapshot END,
                  candidate.calculated_at DESC
         LIMIT 1
       ) er ON TRUE
       WHERE bs.semester_id = $1
         AND ($2::uuid[] IS NULL OR v.department_id = ANY($2::uuid[]))
         AND ($3::uuid IS NULL OR bs.batch_id = $3::uuid)
         AND ($4::text IS NULL OR v.full_name ILIKE $4 OR v.registration_number ILIKE $4)
       ORDER BY ab.batch_code, d.name, v.full_name`,
      params,
    );
    let result = await fetchRows();
    // Legacy/enrolled rows without a stored result are initialized through the same
    // semester-scoped eligibility service used by attendance and rule changes.
    for (const row of result.rows) {
      if (!row.eligibility_record_id) {
        await recalculateVolunteerEligibility(req.db, row.volunteer_id, row.batch_semester_id);
      }
    }
    if (result.rows.some((row: any) => !row.eligibility_record_id)) result = await fetchRows();

    const rows = result.rows.map((row: any, index: number) => ({
      serial_number: index + 1,
      volunteer_name: row.full_name,
      registration_number: row.registration_number,
      department: row.department_name,
      department_id: row.department_id,
      academic_batch: row.batch_code,
      academic_year: row.academic_year,
      semester: row.semester_label,
      semester_id: row.semester_id,
      batch_semester_id: row.batch_semester_id,
      eligibility: row.eligibility_status ?? 'NOT_ELIGIBLE',
      status: row.account_status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      activities_completed: row.activities_completed ?? 0,
      activities_required: row.activities_required ?? 0,
      certificate_completed: Boolean(row.certificate_completed),
      criteria: (typeof row.breakdown_json === 'string' ? JSON.parse(row.breakdown_json) : row.breakdown_json)?.rulesEvaluated ?? [],
      missing_items: (typeof row.breakdown_json === 'string' ? JSON.parse(row.breakdown_json) : row.breakdown_json)?.missingItems ?? [],
      is_snapshot: Boolean(row.is_snapshot),
      calculated_at: row.calculated_at,
    }));
    const eligible = rows.filter((row) => row.eligibility === 'ELIGIBLE').length;
    const summary = { total: rows.length, eligible, notEligible: rows.length - eligible, percentage: rows.length ? Math.round((eligible / rows.length) * 1000) / 10 : 0 };

    if (format === 'csv') {
      const columns: Array<[string, keyof (typeof rows)[number]]> = [
        ['Sl. No.', 'serial_number'], ['Volunteer Name', 'volunteer_name'],
        ['Registration Number', 'registration_number'], ['Department', 'department'],
        ['Academic Batch', 'academic_batch'], ['Semester', 'semester'],
        ['Credit Eligibility', 'eligibility'], ['Status', 'status'],
        ['Activities', 'activities_completed'], ['Activities Required', 'activities_required'],
        ['Certificate Verified', 'certificate_completed'], ['Outstanding Criteria', 'missing_items'],
      ];
      const csvCell = (value: unknown) => {
        const text = String(value ?? '');
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const content = [columns.map(([heading]) => csvCell(heading)).join(','), ...rows.map((row) => columns.map(([, field]) => csvCell(Array.isArray(row[field]) ? row[field].join('; ') : row[field])).join(','))].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="yrc-semester-eligibility.csv"');
      return res.send(`\uFEFF${content}`);
    }
    res.json({ success: true, data: { rows, summary } });
  }),
);

// Volunteer-facing endpoint: strictly returns ELIGIBLE or NOT_ELIGIBLE (no complex rule breakdown exposed per spec)
eligibilityRouter.get(
  '/my-status',
  asyncHandler(async (req, res) => {
    const volunteerId = req.authUser!.volunteerId;
    if (!volunteerId) {
      throw new AppError(403, 'FORBIDDEN', 'Only volunteer accounts have personal credit eligibility.');
    }

    const volRes = await req.db.query<{
      batch_id: string;
      current_semester_id: string;
      batch_semester_id: string;
      batch_code: string;
      semester_label: string;
    }>(
      `SELECT v.batch_id, v.current_semester_id, bs.id AS batch_semester_id,
              ab.batch_code, s.label AS semester_label
       FROM volunteers v
       JOIN academic_batches ab ON ab.id = v.batch_id
       JOIN semesters s ON s.id = v.current_semester_id
       JOIN batch_semesters bs ON bs.batch_id = v.batch_id AND bs.semester_id = v.current_semester_id
       WHERE v.id = $1`,
      [volunteerId],
    );
    const vol = volRes.rows[0];
    if (!vol) throw new AppError(404, 'NOT_FOUND', 'Active semester enrollment not found.');

    const calculated = await recalculateVolunteerEligibility(req.db, volunteerId, vol.batch_semester_id);

    const historyRes = await req.db.query(
      `SELECT er.status, er.calculated_at, er.is_snapshot, s.label AS semester_label, ab.batch_code
       FROM eligibility_records er
       JOIN batch_semesters bs ON bs.id = er.batch_semester_id
       JOIN semesters s ON s.id = bs.semester_id
       JOIN academic_batches ab ON ab.id = bs.batch_id
       WHERE er.volunteer_id = $1
       ORDER BY s.semester_number DESC, er.is_snapshot ASC`,
      [volunteerId],
    );

    res.json({
      success: true,
      data: {
        currentSemester: {
          batchCode: vol.batch_code,
          semesterLabel: vol.semester_label,
          status: calculated.status,
        },
        history: historyRes.rows,
      },
    });
  }),
);

// Admin & Leader detailed breakdown directory
eligibilityRouter.get(
  '/records',
  requirePermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN),
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const batchSemesterId = (req.query.batchSemesterId as string | undefined)?.trim() ?? '';
    const departmentId = (req.query.departmentId as string | undefined)?.trim() ?? '';
    const statusFilter = (req.query.status as string | undefined)?.trim() ?? '';

    const params: unknown[] = [];
    const where: string[] = [`er.is_snapshot = FALSE`];

    if (!isSuperAdmin(user)) {
      if (user.departmentIds.length === 0) return res.json({ success: true, data: [] });
      params.push(user.departmentIds);
      where.push(`v.department_id = ANY($${params.length}::uuid[])`);
    } else if (departmentId) {
      params.push(departmentId);
      where.push(`v.department_id = $${params.length}`);
    }

    if (batchSemesterId) {
      params.push(batchSemesterId);
      where.push(`er.batch_semester_id = $${params.length}`);
    }
    if (statusFilter) {
      params.push(statusFilter);
      where.push(`er.status = $${params.length}`);
    }

    const rows = await req.db.query(
      `SELECT er.*, v.full_name, v.registration_number, v.account_status,
              d.id AS department_id, d.name AS department_name, d.code AS department_code,
              ab.batch_code, s.label AS semester_label, s.semester_number
       FROM eligibility_records er
       JOIN volunteers v ON v.id = er.volunteer_id
       JOIN departments d ON d.id = v.department_id
       JOIN batch_semesters bs ON bs.id = er.batch_semester_id
       JOIN academic_batches ab ON ab.id = bs.batch_id
       JOIN semesters s ON s.id = bs.semester_id
       WHERE ${where.join(' AND ')}
       ORDER BY er.status ASC, v.full_name ASC`,
      params,
    );

    res.json({ success: true, data: rows.rows });
  }),
);

// List configurable credit requirements
eligibilityRouter.get(
  '/requirements',
  requirePermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN),
  asyncHandler(async (req, res) => {
    const reqs = await req.db.query(
      `SELECT cr.*, ab.batch_code, ab.name AS batch_name, s.label AS semester_label, s.semester_number,
              COALESCE(
                JSON_AGG(
                  JSONB_BUILD_OBJECT(
                    'id', crr.id, 'ruleType', crr.rule_type, 'categoryId', crr.category_id,
                    'certificateType', crr.certificate_type, 'thresholdValue', crr.threshold_value,
                    'description', crr.description
                  )
                ) FILTER (WHERE crr.id IS NOT NULL),
                '[]'::json
              ) AS rules
       FROM credit_requirements cr
       JOIN batch_semesters bs ON bs.id = cr.batch_semester_id
       JOIN academic_batches ab ON ab.id = bs.batch_id
       JOIN semesters s ON s.id = bs.semester_id
       LEFT JOIN credit_requirement_rules crr ON crr.requirement_id = cr.id
       GROUP BY cr.id, ab.batch_code, ab.name, s.label, s.semester_number
       ORDER BY ab.start_year DESC, s.semester_number ASC`,
    );
    res.json({ success: true, data: reqs.rows });
  }),
);

// Configure / update credit requirement for a batch_semester and recalculate all enrolled volunteers
eligibilityRouter.post(
  '/requirements',
  requirePermission(PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES),
  asyncHandler(async (req, res) => {
    const input = creditRequirementSchema.parse(req.body);

    const result = await req.db.withTransaction(async (tx) => {
      const bsRes = await tx.query<{ batch_id: string; semester_id: string }>(
        `SELECT batch_id, semester_id FROM batch_semesters WHERE id = $1`,
        [input.batchSemesterId],
      );
      if (!bsRes.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Batch semester not found.');

      const upsert = await tx.query<{ id: string }>(
        `INSERT INTO credit_requirements (
           name, batch_id, semester_id, batch_semester_id,
           min_approved_activities, require_icrc_certificate, is_active, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)
         ON CONFLICT (batch_semester_id)
         DO UPDATE SET
           name = EXCLUDED.name,
           min_approved_activities = EXCLUDED.min_approved_activities,
           require_icrc_certificate = EXCLUDED.require_icrc_certificate,
           updated_at = NOW()
         RETURNING id`,
        [
          input.name,
          bsRes.rows[0].batch_id,
          bsRes.rows[0].semester_id,
          input.batchSemesterId,
          input.minApprovedActivities,
          input.requireIcrcCertificate,
          req.authUser!.id,
        ],
      );
      const reqId = upsert.rows[0].id;

      if (input.rules !== undefined) {
        await tx.query(`DELETE FROM credit_requirement_rules WHERE requirement_id = $1`, [reqId]);
        for (const rule of input.rules) {
          await tx.query(
            `INSERT INTO credit_requirement_rules (
               requirement_id, rule_type, category_id, certificate_type, threshold_value, description
             ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [reqId, rule.ruleType, rule.categoryId ?? null, rule.certificateType ?? null, rule.thresholdValue, rule.description],
          );
        }
      }

      const recalculatedCount = await recalculateBatchSemesterEligibility(tx, input.batchSemesterId);

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'CREDIT_REQUIREMENT_CONFIGURED',
        entityType: 'credit_requirement',
        entityId: reqId,
        metadata: { ...input, recalculatedCount },
        req,
      });

      return { requirementId: reqId, recalculatedCount };
    });

    res.json({ success: true, data: result });
  }),
);

// Trigger snapshot preservation for a batch_semester
eligibilityRouter.post(
  '/snapshot',
  requirePermission(PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES),
  asyncHandler(async (req, res) => {
    const { batchSemesterId, reason } = z
      .object({
        batchSemesterId: z.string().uuid(),
        reason: z.string().trim().min(3).max(120).default('Institutional audit snapshot'),
      })
      .parse(req.body);

    const count = await req.db.withTransaction((tx) =>
      snapshotBatchSemesterEligibility(tx, batchSemesterId, reason),
    );

    res.status(201).json({ success: true, data: { snapshottedCount: count } });
  }),
);
