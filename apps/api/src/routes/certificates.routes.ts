import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import {
  assertDepartmentAccess,
  isSuperAdmin,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import { memoryUpload, persistVerifiedUpload } from '../middleware/upload.js';
import { recalculateVolunteerEligibility } from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const certificatesRouter = Router();

certificatesRouter.use(requireAuth);

// List certificates (volunteers see own; dept roles see own dept; super admin sees all)
certificatesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const statusFilter = (req.query.status as string | undefined)?.trim() ?? '';
    const params: unknown[] = [];
    const where: string[] = [];

    if (user.role === ROLES.VOLUNTEER) {
      if (!user.volunteerId) return res.json({ success: true, data: [] });
      params.push(user.volunteerId);
      where.push(`c.volunteer_id = $${params.length}`);
    } else if (!isSuperAdmin(user)) {
      if (user.departmentIds.length === 0) return res.json({ success: true, data: [] });
      params.push(user.departmentIds);
      where.push(`v.department_id = ANY($${params.length}::uuid[])`);
    }

    if (statusFilter) {
      params.push(statusFilter);
      where.push(`c.verification_status = $${params.length}`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await req.db.query(
      `SELECT c.*, v.full_name AS volunteer_name, v.registration_number, v.department_id,
              d.name AS department_name, ab.batch_code, s.label AS semester_label,
              verifier.full_name AS verified_by_name
       FROM certificates c
       JOIN volunteers v ON v.id = c.volunteer_id
       JOIN departments d ON d.id = v.department_id
       JOIN batch_semesters bs ON bs.id = c.batch_semester_id
       JOIN academic_batches ab ON ab.id = bs.batch_id
       JOIN semesters s ON s.id = bs.semester_id
       LEFT JOIN users verifier ON verifier.id = c.verified_by
       ${whereSql}
       ORDER BY c.submitted_at DESC`,
      params,
    );

    res.json({ success: true, data: rows.rows });
  }),
);

// Submit ICRC / YRC certificate for current active semester
certificatesRouter.post(
  '/',
  requirePermission(PERMISSIONS.CERTIFICATES_SUBMIT),
  memoryUpload.single('file'),
  asyncHandler(async (req, res) => {
    const volunteerId = req.authUser!.volunteerId;
    if (!volunteerId) throw new AppError(403, 'FORBIDDEN', 'Only volunteers can submit certificates.');

    const input = z
      .object({
        title: z.string().trim().min(3).max(200).default('ICRC Humanitarian Law & Red Cross Principles Certificate'),
        certificateType: z.string().trim().min(2).max(50).default('ICRC'),
        issuer: z.string().trim().min(2).max(150).default('International Committee of the Red Cross (ICRC)'),
        certificateNumber: z.string().trim().max(120).optional(),
        fileUrl: z.string().trim().url().optional().or(z.literal('')),
        batchSemesterId: z.string().uuid().optional(),
      })
      .parse(req.body);

    const certId = await req.db.withTransaction(async (tx) => {
      const volRes = await tx.query<{ batch_id: string; current_semester_id: string; account_status: string }>(
        `SELECT batch_id, current_semester_id, account_status FROM volunteers WHERE id = $1`,
        [volunteerId],
      );
      if (!volRes.rows[0] || volRes.rows[0].account_status !== 'ACTIVE') {
        throw new AppError(403, 'ACCOUNT_INACTIVE', 'Active volunteer profile required.');
      }

      let bsId = input.batchSemesterId;
      if (!bsId) {
        const bsRes = await tx.query<{ id: string }>(
          `SELECT id FROM batch_semesters WHERE batch_id = $1 AND semester_id = $2 LIMIT 1`,
          [volRes.rows[0].batch_id, volRes.rows[0].current_semester_id],
        );
        bsId = bsRes.rows[0]?.id;
      }
      if (!bsId) throw new AppError(400, 'NO_ACTIVE_SEMESTER', 'No active batch semester found.');

      let fileId: string | null = null;
      if (req.file) {
        const stored = persistVerifiedUpload(req.file, 'certificates');
        const ufRes = await tx.query<{ id: string }>(
          `INSERT INTO uploaded_files (
             original_name, stored_name, mime_type, size_bytes, storage_path, entity_type, uploaded_by
           ) VALUES ($1, $2, $3, $4, $5, 'certificate', $6) RETURNING id`,
          [
            req.file.originalname,
            stored.storedName,
            req.file.mimetype,
            req.file.size,
            stored.storagePath,
            req.authUser!.id,
          ],
        );
        fileId = ufRes.rows[0].id;
      }

      const certRes = await tx.query<{ id: string }>(
        `INSERT INTO certificates (
           volunteer_id, batch_semester_id, title, certificate_type, issuer,
           certificate_number, file_id, file_url, verification_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING') RETURNING id`,
        [
          volunteerId,
          bsId,
          input.title,
          input.certificateType.toUpperCase(),
          input.issuer,
          input.certificateNumber ?? null,
          fileId,
          input.fileUrl || null,
        ],
      );

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'CERTIFICATE_SUBMITTED',
        entityType: 'certificate',
        entityId: certRes.rows[0].id,
        metadata: { certificateType: input.certificateType, batchSemesterId: bsId },
        req,
      });

      return certRes.rows[0].id;
    });

    res.status(201).json({ success: true, data: { id: certId } });
  }),
);

// Verify or Reject certificate (triggers automatic credit eligibility recalculation!)
certificatesRouter.patch(
  '/:id/verify',
  requirePermission(PERMISSIONS.CERTIFICATES_VERIFY),
  asyncHandler(async (req, res) => {
    const certId = z.string().uuid().parse(req.params.id);
    const input = z
      .object({
        decision: z.enum(['VERIFIED', 'REJECTED']),
        rejectionReason: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    if (input.decision === 'REJECTED' && !input.rejectionReason) {
      throw new AppError(400, 'REASON_REQUIRED', 'Please specify a rejection reason.');
    }

    const result = await req.db.withTransaction(async (tx) => {
      const certRes = await tx.query<{
        id: string;
        volunteer_id: string;
        batch_semester_id: string;
        department_id: string;
      }>(
        `SELECT c.id, c.volunteer_id, c.batch_semester_id, v.department_id
         FROM certificates c
         JOIN volunteers v ON v.id = c.volunteer_id
         WHERE c.id = $1`,
        [certId],
      );
      if (!certRes.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Certificate not found.');
      assertDepartmentAccess(req.authUser!, certRes.rows[0].department_id);

      await tx.query(
        `UPDATE certificates
         SET verification_status = $1,
             verified_by = $2,
             verified_at = NOW(),
             rejection_reason = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [input.decision, req.authUser!.id, input.decision === 'REJECTED' ? input.rejectionReason : null, certId],
      );

      const eligibility = await recalculateVolunteerEligibility(
        tx,
        certRes.rows[0].volunteer_id,
        certRes.rows[0].batch_semester_id,
      );

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: `CERTIFICATE_${input.decision}`,
        entityType: 'certificate',
        entityId: certId,
        metadata: { decision: input.decision, eligibilityStatus: eligibility.status },
        req,
      });

      return { id: certId, verificationStatus: input.decision, eligibilityStatus: eligibility.status };
    });

    res.json({ success: true, data: result });
  }),
);
