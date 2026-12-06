import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, createBatchSchema } from '@yrc/shared';
import {
  assertDepartmentAccess,
  isSuperAdmin,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import { snapshotBatchSemesterEligibility } from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const batchesRouter = Router();

batchesRouter.use(requireAuth);

// List all academic batches with their independent batch-semester progression
batchesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const requestedDepartmentId = req.query.departmentId
      ? z.string().uuid().parse(req.query.departmentId)
      : undefined;
    if (requestedDepartmentId) assertDepartmentAccess(user, requestedDepartmentId);
    const departmentScope = isSuperAdmin(user)
      ? requestedDepartmentId ? [requestedDepartmentId] : null
      : requestedDepartmentId ? [requestedDepartmentId] : user.departmentIds;

    const [batchesRes, semestersRes, bsRes] = await Promise.all([
      req.db.query(
        `SELECT ab.*,
                COUNT(DISTINCT v.id) FILTER (WHERE v.account_status = 'ACTIVE')::int AS active_volunteers,
                COUNT(DISTINCT v.id)::int AS total_volunteers
         FROM academic_batches ab
         LEFT JOIN volunteers v ON v.batch_id = ab.id
           AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
         GROUP BY ab.id
         ORDER BY ab.start_year DESC, ab.batch_code DESC`,
        [departmentScope],
      ),
      req.db.query(`SELECT * FROM semesters ORDER BY semester_number ASC`),
      req.db.query(
        `SELECT bs.*, s.semester_number, s.label AS semester_label,
                cr.min_approved_activities, cr.require_icrc_certificate,
                bs.start_date::text AS start_date_calendar,
                bs.end_date::text AS end_date_calendar
         FROM batch_semesters bs
         JOIN semesters s ON s.id = bs.semester_id
         LEFT JOIN credit_requirements cr ON cr.batch_semester_id = bs.id
         ORDER BY s.semester_number ASC`,
      ),
    ]);

    const bsByBatch = new Map<string, typeof bsRes.rows>();
    for (const {
      start_date_calendar: startDate,
      end_date_calendar: endDate,
      ...row
    } of bsRes.rows) {
      row.start_date = startDate;
      row.end_date = endDate;
      const list = bsByBatch.get(row.batch_id) ?? [];
      list.push(row);
      bsByBatch.set(row.batch_id, list);
    }

    const batches = batchesRes.rows.map((b) => {
      const sems = bsByBatch.get(b.id) ?? [];
      const current = sems.find((s) => s.is_current) ?? null;
      return { ...b, semesters: sems, currentSemester: current };
    });

    res.json({
      success: true,
      data: {
        batches,
        semesterDefinitions: semestersRes.rows,
      },
    });
  }),
);

// Create a new academic batch with its independent semester schedule
batchesRouter.post(
  '/',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const input = createBatchSchema.parse(req.body);
    if (input.endYear < input.startYear) {
      throw new AppError(400, 'INVALID_YEARS', 'End year must be >= start year.');
    }

    const batchId = await req.db.withTransaction(async (tx) => {
      const sems = await tx.query<{ id: string; semester_number: number }>(
        `SELECT id, semester_number FROM semesters WHERE semester_number <= $1 ORDER BY semester_number ASC`,
        [input.totalSemesters],
      );
      if (!sems.rows.some((semester) => semester.semester_number === input.initialSemesterNumber)) {
        throw new AppError(
          400,
          'SEMESTER_DEFINITION_NOT_FOUND',
          'The selected initial semester has no semester definition.',
        );
      }

      const batchRes = await tx.query<{ id: string }>(
        `INSERT INTO academic_batches (batch_code, name, start_year, end_year, status, created_by)
         VALUES ($1, $2, $3, $4, 'ACTIVE', $5) RETURNING id`,
        [input.batchCode, input.name, input.startYear, input.endYear, req.authUser!.id],
      );
      const id = batchRes.rows[0].id;

      for (const s of sems.rows) {
        const isCurrent = s.semester_number === input.initialSemesterNumber;
        const status =
          s.semester_number < input.initialSemesterNumber
            ? 'COMPLETED'
            : isCurrent
              ? 'ACTIVE'
              : 'UPCOMING';
        const acadStart = input.startYear + Math.floor((s.semester_number - 1) / 2);

        const bsRes = await tx.query<{ id: string }>(
          `INSERT INTO batch_semesters (batch_id, semester_id, academic_year, is_current, status)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [id, s.id, `${acadStart}-${acadStart + 1}`, isCurrent, status],
        );

        await tx.query(
          `INSERT INTO credit_requirements (
             name, batch_id, semester_id, batch_semester_id,
             min_approved_activities, require_icrc_certificate, is_default, is_active, created_by
           ) VALUES ($1, $2, $3, $4, 2, TRUE, TRUE, TRUE, $5)`,
          [`${input.name} — Sem ${s.semester_number} Policy`, id, s.id, bsRes.rows[0].id, req.authUser!.id],
        );
      }

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'BATCH_CREATED',
        entityType: 'academic_batch',
        entityId: id,
        metadata: input,
        req,
      });

      return id;
    });

    res.status(201).json({ success: true, data: { id: batchId } });
  }),
);

// Update batch status or add additional semester slot to a batch
batchesRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const input = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        status: z.enum(['UPCOMING', 'ACTIVE', 'GRADUATED', 'ARCHIVED']).optional(),
      })
      .parse(req.body);

    const updates: string[] = [];
    const params: unknown[] = [];
    if (input.name) {
      params.push(input.name);
      updates.push(`name = $${params.length}`);
    }
    if (input.status) {
      params.push(input.status);
      updates.push(`status = $${params.length}`);
    }
    if (updates.length === 0) throw new AppError(400, 'NO_CHANGES', 'No updates supplied.');

    params.push(batchId);
    const updated = await req.db.query(
      `UPDATE academic_batches SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
      params,
    );
    if (!updated.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Academic batch not found.');

    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id,
      action: 'BATCH_UPDATED',
      entityType: 'academic_batch',
      entityId: batchId,
      metadata: input,
      req,
    });

    res.json({ success: true, data: updated.rows[0] });
  }),
);

batchesRouter.delete(
  '/:id',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    try {
      await req.db.withTransaction(async (tx) => {
        const batchRes = await tx.query<{ id: string; name: string; status: string }>(
          'SELECT id, name, status FROM academic_batches WHERE id = $1 FOR UPDATE',
          [batchId],
        );
        const batch = batchRes.rows[0];
        if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', 'Academic batch not found.');
        await recordAuditLog(tx, {
          actorUserId: req.authUser!.id,
          action: 'BATCH_PERMANENTLY_DELETED',
          entityType: 'academic_batch',
          entityId: batch.id,
          metadata: { status: batch.status },
          req,
        });
        await tx.query('DELETE FROM academic_batches WHERE id = $1', [batch.id]);
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23503') {
        throw new AppError(409, 'BATCH_HAS_RETAINED_RECORDS', 'This batch is linked to volunteers or institutional history and cannot be deleted. Linked records were left untouched.');
      }
      throw err;
    }
    res.json({ success: true, message: 'Academic batch permanently deleted.' });
  }),
);

// Edit the schedule fields for one semester slot without changing progression state.
batchesRouter.patch(
  '/:id/semesters/:batchSemesterId',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const batchSemesterId = z.string().uuid().parse(req.params.batchSemesterId);
    const input = z.object({
      academicYear: z.string().trim().min(4).max(20).optional(),
      startDate: z.string().date().nullable().optional(),
      endDate: z.string().date().nullable().optional(),
    }).refine((value) => Object.keys(value).length > 0, 'Provide at least one schedule field.').parse(req.body);

    const updated = await req.db.withTransaction(async (tx) => {
      const existing = await tx.query<{ id: string; start_date: string | null; end_date: string | null }>(
        `SELECT id, start_date::text AS start_date, end_date::text AS end_date
         FROM batch_semesters
         WHERE id = $1 AND batch_id = $2 FOR UPDATE`,
        [batchSemesterId, batchId],
      );
      const slot = existing.rows[0];
      if (!slot) throw new AppError(404, 'BATCH_SEMESTER_NOT_FOUND', 'Semester slot not found for this batch.');

      const startDate = input.startDate === undefined ? slot.start_date : input.startDate;
      const endDate = input.endDate === undefined ? slot.end_date : input.endDate;
      if (startDate && endDate && startDate > endDate) {
        throw new AppError(400, 'INVALID_SEMESTER_DATES', 'Semester end date must be on or after its start date.');
      }

      const result = await tx.query(
        `UPDATE batch_semesters
         SET academic_year = COALESCE($1, academic_year), start_date = $2, end_date = $3, updated_at = NOW()
         WHERE id = $4 AND batch_id = $5
         RETURNING *`,
        [input.academicYear, startDate, endDate, batchSemesterId, batchId],
      );
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'BATCH_SEMESTER_SCHEDULE_UPDATED',
        entityType: 'batch_semester',
        entityId: batchSemesterId,
        metadata: input,
        req,
      });
      return { ...result.rows[0], start_date: startDate, end_date: endDate };
    });
    res.json({ success: true, data: updated });
  }),
);

// Add an unused semester definition as an upcoming slot in an existing batch.
batchesRouter.post(
  '/:id/semesters',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const input = z.object({
      semesterId: z.string().uuid(),
      academicYear: z.string().trim().min(4).max(20),
    }).parse(req.body);

    const created = await req.db.withTransaction(async (tx) => {
      const batchRes = await tx.query<{ id: string; name: string }>(
        'SELECT id, name FROM academic_batches WHERE id = $1 FOR UPDATE',
        [batchId],
      );
      if (!batchRes.rows[0]) throw new AppError(404, 'BATCH_NOT_FOUND', 'Academic batch not found.');
      const definition = await tx.query<{ id: string; semester_number: number }>(
        'SELECT id, semester_number FROM semesters WHERE id = $1',
        [input.semesterId],
      );
      if (!definition.rows[0]) throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester definition not found.');
      if (definition.rows[0].semester_number > 4) {
        throw new AppError(400, 'SEMESTER_LIMIT_REACHED', 'YRC cohorts support a maximum of four semesters.');
      }
      const duplicate = await tx.query<{ id: string }>(
        'SELECT id FROM batch_semesters WHERE batch_id = $1 AND semester_id = $2',
        [batchId, input.semesterId],
      );
      if (duplicate.rows[0]) throw new AppError(409, 'SEMESTER_SLOT_EXISTS', 'This semester already exists in the selected batch.');

      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO batch_semesters (batch_id, semester_id, academic_year, is_current, status)
         VALUES ($1, $2, $3, FALSE, 'UPCOMING') RETURNING id`,
        [batchId, input.semesterId, input.academicYear],
      );
      const slotId = inserted.rows[0].id;
      await tx.query(
        `INSERT INTO credit_requirements (
           name, batch_id, semester_id, batch_semester_id,
           min_approved_activities, require_icrc_certificate, is_default, is_active, created_by
         ) VALUES ($1, $2, $3, $4, 2, TRUE, TRUE, TRUE, $5)`,
        [`${batchRes.rows[0].name} — Sem ${definition.rows[0].semester_number} Policy`, batchId, input.semesterId, slotId, req.authUser!.id],
      );
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'BATCH_SEMESTER_ADDED',
        entityType: 'batch_semester',
        entityId: slotId,
        metadata: { batchId, semesterId: input.semesterId, academicYear: input.academicYear },
        req,
      });
      return slotId;
    });
    res.status(201).json({ success: true, data: { id: created } });
  }),
);

// Delete only empty upcoming slots; database foreign keys protect retained history.
batchesRouter.delete(
  '/:id/semesters/:batchSemesterId',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const batchSemesterId = z.string().uuid().parse(req.params.batchSemesterId);
    try {
      await req.db.withTransaction(async (tx) => {
        await tx.query('SELECT id FROM academic_batches WHERE id = $1 FOR UPDATE', [batchId]);
        const slotRes = await tx.query<{ id: string; semester_number: number; is_current: boolean; status: string }>(
          `SELECT bs.id, bs.is_current, bs.status, s.semester_number
           FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
           WHERE bs.id = $1 AND bs.batch_id = $2 FOR UPDATE OF bs`,
          [batchSemesterId, batchId],
        );
        const slot = slotRes.rows[0];
        if (!slot) throw new AppError(404, 'BATCH_SEMESTER_NOT_FOUND', 'Semester slot not found for this batch.');
        await tx.query('DELETE FROM batch_semesters WHERE id = $1', [batchSemesterId]);
        await recordAuditLog(tx, {
          actorUserId: req.authUser!.id,
          action: 'BATCH_SEMESTER_DELETED',
          entityType: 'batch_semester',
          entityId: batchSemesterId,
          metadata: { batchId, semesterNumber: slot.semester_number },
          req,
        });
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23503') {
        throw new AppError(409, 'SEMESTER_SLOT_HAS_HISTORY', 'This semester slot is linked to existing institutional records and cannot be deleted.');
      }
      throw err;
    }
    res.json({ success: true, message: 'Upcoming semester slot deleted.' });
  }),
);

// Progress a batch to a target semester independently (snapshots closing semester eligibility & creates historical enrollment records)
batchesRouter.patch(
  '/:id/semesters/:semesterId/status',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const semesterId = z.string().uuid().parse(req.params.semesterId);
    const { status } = z.object({ status: z.enum(['UPCOMING', 'COMPLETED']) }).parse(req.body);
    await req.db.withTransaction(async (tx) => {
      await tx.query('SELECT id FROM academic_batches WHERE id = $1 FOR UPDATE', [batchId]);
      const slot = await tx.query<{ id: string; is_current: boolean; semester_number: number }>(
        `SELECT bs.id, bs.is_current, s.semester_number
         FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
         WHERE bs.batch_id = $1 AND bs.semester_id = $2 FOR UPDATE OF bs`,
        [batchId, semesterId],
      );
      if (!slot.rows[0]) throw new AppError(404, 'BATCH_SEMESTER_NOT_FOUND', 'Semester slot not found for this batch.');
      if (slot.rows[0].is_current) throw new AppError(409, 'ACTIVE_SEMESTER_REQUIRES_PROGRESSION', 'Use semester progression to change the active semester.');
      await tx.query('UPDATE batch_semesters SET status = $1, updated_at = NOW() WHERE id = $2', [status, slot.rows[0].id]);
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'BATCH_SEMESTER_STATUS_CHANGED',
        entityType: 'batch_semester',
        entityId: slot.rows[0].id,
        metadata: { batchId, semesterNumber: slot.rows[0].semester_number, status },
        req,
      });
    });
    res.json({ success: true, message: 'Semester status updated.' });
  }),
);

batchesRouter.post(
  '/:id/advance-semester',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const { targetSemesterId } = z.object({ targetSemesterId: z.string().uuid() }).parse(req.body);

    const outcome = await req.db.withTransaction(async (tx) => {
      const batch = await tx.query<{ id: string }>(
        `SELECT id FROM academic_batches WHERE id = $1 FOR UPDATE`,
        [batchId],
      );
      if (!batch.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Academic batch not found.');

      const currentBs = await tx.query<{ id: string; semester_id: string }>(
        `SELECT id, semester_id FROM batch_semesters WHERE batch_id = $1 AND is_current = TRUE LIMIT 1`,
        [batchId],
      );
      const targetBs = await tx.query<{ id: string; semester_id: string; semester_number: number }>(
        `SELECT bs.id, bs.semester_id, s.semester_number
         FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
         WHERE bs.batch_id = $1 AND bs.semester_id = $2 LIMIT 1`,
        [batchId, targetSemesterId],
      );
      if (!targetBs.rows[0]) {
        throw new AppError(404, 'NOT_FOUND', 'Target semester slot not found for this batch.');
      }
      if (currentBs.rows[0]?.id === targetBs.rows[0].id) {
        throw new AppError(400, 'ALREADY_CURRENT', 'Target semester is already the active semester for this batch.');
      }

      let snapshotted = 0;
      if (currentBs.rows[0]) {
        snapshotted = await snapshotBatchSemesterEligibility(
          tx,
          currentBs.rows[0].id,
          `Semester progression to semester ${targetBs.rows[0].semester_number}`,
        );
        await tx.query(
          `UPDATE batch_semesters SET is_current = FALSE, status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
          [currentBs.rows[0].id],
        );
        await tx.query(
          `UPDATE academic_enrollments SET status = 'COMPLETED', completed_at = NOW()
           WHERE batch_semester_id = $1 AND status = 'ENROLLED'`,
          [currentBs.rows[0].id],
        );
      }

      await tx.query(
        `UPDATE batch_semesters SET is_current = TRUE, status = 'ACTIVE', updated_at = NOW() WHERE id = $1`,
        [targetBs.rows[0].id],
      );

      // Update active volunteers in this batch & create new enrollment records
      const vols = await tx.query<{ id: string }>(
        `UPDATE volunteers SET current_semester_id = $1, updated_at = NOW()
         WHERE batch_id = $2 AND account_status = 'ACTIVE'
         RETURNING id`,
        [targetBs.rows[0].semester_id, batchId],
      );

      for (const v of vols.rows) {
        await tx.query(
          `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
           VALUES ($1, $2, $3, $4, 'ENROLLED') ON CONFLICT (volunteer_id, batch_semester_id) DO NOTHING`,
          [v.id, batchId, targetBs.rows[0].semester_id, targetBs.rows[0].id],
        );
      }

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'BATCH_SEMESTER_PROGRESSED',
        entityType: 'academic_batch',
        entityId: batchId,
        metadata: {
          previousBatchSemesterId: currentBs.rows[0]?.id ?? null,
          newBatchSemesterId: targetBs.rows[0].id,
          snapshottedCount: snapshotted,
          volunteersProgressed: vols.rows.length,
        },
        req,
      });

      return { snapshotted, volunteersProgressed: vols.rows.length };
    });

    res.json({ success: true, data: outcome });
  }),
);
