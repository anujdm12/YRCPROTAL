import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, ROLES, creditRequirementSchema } from '@yrc/shared';
import {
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

      await tx.query(`DELETE FROM credit_requirement_rules WHERE requirement_id = $1`, [reqId]);
      for (const rule of input.rules) {
        await tx.query(
          `INSERT INTO credit_requirement_rules (
             requirement_id, rule_type, category_id, certificate_type, threshold_value, description
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            reqId,
            rule.ruleType,
            rule.categoryId ?? null,
            rule.certificateType ?? null,
            rule.thresholdValue,
            rule.description,
          ],
        );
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
