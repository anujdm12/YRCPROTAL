import { Router, type Request } from 'express';
import { z } from 'zod';
import { PERMISSIONS, createBatchSchema } from '@yrc/shared';
import {
  assertDepartmentAccess,
  isSuperAdmin,
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import {
  recalculateVolunteerEligibility,
  snapshotBatchSemesterEligibility,
} from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const batchesRouter = Router();

async function assertBatchDepartmentScope(req: Request, batchId: string) {
  const user = req.authUser!;
  if (isSuperAdmin(user)) return;
  const scope = user.departmentIds;
  const result = await req.db.query<{ total: number; in_scope: number; created_by: boolean }>(
    `SELECT COUNT(v.id)::int AS total,
            COUNT(v.id) FILTER (WHERE v.department_id = ANY($3::uuid[]))::int AS in_scope,
            (to_jsonb(ab)->>'created_by' = $2::text OR EXISTS (
              SELECT 1 FROM audit_logs al
              WHERE al.actor_user_id = $2::uuid AND al.action = 'BATCH_CREATED'
                AND al.entity_type = 'academic_batch' AND al.entity_id = ab.id::text
            )) AS created_by
     FROM academic_batches ab LEFT JOIN volunteers v ON v.batch_id = ab.id
     WHERE ab.id = $1 GROUP BY ab.id`,
    [batchId, user.id, scope],
  );
  const batch = result.rows[0];
  if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', 'Academic batch not found.');
  if (Number(batch.total) === 0 && batch.created_by) return;
  if (Number(batch.in_scope) === 0 || Number(batch.total) !== Number(batch.in_scope)) {
    throw new AppError(403, 'DEPARTMENT_ISOLATION_VIOLATION', 'This batch includes students outside your authorized department scope.');
  }
}

async function changeBatchSemester(
  req: Request,
  batchId: string,
  targetSemesterNumber: number,
  action: 'ADVANCE' | 'SET',
) {
  return req.db.withTransaction(async (tx) => {
    const batchRes = await tx.query<{ id: string; status: string }>(
      'SELECT id, status FROM academic_batches WHERE id = $1 FOR UPDATE',
      [batchId],
    );
    const batch = batchRes.rows[0];
    if (!batch) throw new AppError(404, 'NOT_FOUND', 'Academic batch not found.');
    if (batch.status === 'ARCHIVED' || batch.status === 'GRADUATED') {
      throw new AppError(409, 'BATCH_INACTIVE', 'Activate this batch before changing its semester.');
    }

    const currentRes = await tx.query<{ id: string; semester_id: string; semester_number: number }>(
      `SELECT bs.id, bs.semester_id, s.semester_number
       FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND bs.is_current = TRUE
       FOR UPDATE OF bs`,
      [batchId],
    );
    const current = currentRes.rows[0];
    if (action === 'ADVANCE' && !current) {
      throw new AppError(409, 'CURRENT_SEMESTER_MISSING', 'Set the batch current semester before advancing it.');
    }
    if (action === 'ADVANCE' && current!.semester_number >= 6) {
      throw new AppError(409, 'SEMESTER_LIMIT_REACHED', 'Semester 6 is the final semester for this batch.');
    }
    if (action === 'ADVANCE' && targetSemesterNumber !== current!.semester_number + 1) {
      throw new AppError(409, 'ADVANCE_MUST_BE_NEXT_SEMESTER', 'Advance Semester moves the batch forward by exactly one semester.');
    }

    const targetRes = await tx.query<{ id: string; semester_id: string; semester_number: number }>(
      `SELECT bs.id, bs.semester_id, s.semester_number
       FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND s.semester_number = $2
       FOR UPDATE OF bs`,
      [batchId, targetSemesterNumber],
    );
    const target = targetRes.rows[0];
    if (!target) throw new AppError(409, 'SEMESTER_SLOT_MISSING', 'This batch is missing one of its six semester slots. Apply the latest database migration.');
    if (current?.id === target.id) throw new AppError(409, 'ALREADY_CURRENT', 'This is already the batch current semester.');

    let snapshotted = 0;
    if (current) {
      snapshotted = await snapshotBatchSemesterEligibility(
        tx,
        current.id,
        `${action === 'ADVANCE' ? 'Semester progression' : 'Direct semester change'} to semester ${target.semester_number}`,
      );
    }

    await tx.query(`UPDATE batch_semesters SET is_current = FALSE WHERE batch_id = $1 AND is_current = TRUE`, [batchId]);
    await tx.query(
      `UPDATE batch_semesters bs
       SET is_current = (s.semester_number = $2),
           status = CASE WHEN s.semester_number < $2 THEN 'COMPLETED'
                         WHEN s.semester_number = $2 THEN 'ACTIVE'
                         ELSE 'UPCOMING' END,
           updated_at = NOW()
       FROM semesters s
       WHERE bs.semester_id = s.id AND bs.batch_id = $1 AND s.semester_number BETWEEN 1 AND 6`,
      [batchId, targetSemesterNumber],
    );

    await tx.query(
      `UPDATE academic_enrollments
       SET status = 'COMPLETED', completed_at = COALESCE(completed_at, NOW())
       WHERE batch_id = $1 AND status = 'ENROLLED' AND batch_semester_id <> $2`,
      [batchId, target.id],
    );
    const updatedStudents = await tx.query<{ id: string; account_status: string }>(
      `UPDATE volunteers SET current_semester_id = $1, updated_at = NOW()
       WHERE batch_id = $2 RETURNING id, account_status`,
      [target.semester_id, batchId],
    );
    for (const student of updatedStudents.rows) {
      if (student.account_status === 'ACTIVE') {
        await tx.query(
          `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
           VALUES ($1, $2, $3, $4, 'ENROLLED')
           ON CONFLICT (volunteer_id, batch_semester_id)
           DO UPDATE SET status = 'ENROLLED', completed_at = NULL`,
          [student.id, batchId, target.semester_id, target.id],
        );
      }
      await recalculateVolunteerEligibility(tx, student.id, target.id);
    }

    if (batch.status === 'UPCOMING') {
      await tx.query(`UPDATE academic_batches SET status = 'ACTIVE', updated_at = NOW() WHERE id = $1`, [batchId]);
    }

    // Refresh live ODD / EVEN / ALL eligibility from the new current semester.
    // event_participants.batch_semester_id remains the immutable participation snapshot.
    await tx.query(
      `DELETE FROM event_batch_semesters ebs USING events e
       WHERE ebs.event_id = e.id AND ebs.batch_id = $1
         AND e.semester_applicability IN ('ODD', 'EVEN', 'ALL')
         AND e.status IN ('DRAFT', 'PUBLISHED')`,
      [batchId],
    );
    await tx.query(
      `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
       SELECT e.id, $1, target.semester_id, target.id
       FROM events e
       JOIN batch_semesters target ON target.batch_id = $1 AND target.is_current = TRUE
       JOIN semesters s ON s.id = target.semester_id
       WHERE e.status IN ('DRAFT', 'PUBLISHED')
         AND (e.semester_applicability = 'ALL'
          OR (e.semester_applicability = 'ODD' AND s.semester_number IN (1, 3, 5))
          OR (e.semester_applicability = 'EVEN' AND s.semester_number IN (2, 4, 6))
         )
         AND (
           (e.department_id IS NULL AND NOT EXISTS (
             SELECT 1 FROM event_departments ed WHERE ed.event_id = e.id
           ))
           OR EXISTS (
             SELECT 1 FROM volunteers v
             WHERE v.batch_id = $1
               AND (v.department_id = e.department_id OR EXISTS (
                 SELECT 1 FROM event_departments ed
                 WHERE ed.event_id = e.id AND ed.department_id = v.department_id
               ))
           )
         )
       ON CONFLICT (event_id, batch_id) DO UPDATE
       SET semester_id = EXCLUDED.semester_id, batch_semester_id = EXCLUDED.batch_semester_id`,
      [batchId],
    );
    await recordAuditLog(tx, {
      actorUserId: req.authUser!.id,
      action: action === 'ADVANCE' ? 'BATCH_SEMESTER_ADVANCED' : 'BATCH_SEMESTER_SET',
      entityType: 'academic_batch',
      entityId: batchId,
      metadata: {
        previousSemesterNumber: current?.semester_number ?? null,
        newSemesterNumber: target.semester_number,
        snapshottedCount: snapshotted,
        studentsProgressed: updatedStudents.rows.length,
      },
      req,
    });
    return { snapshotted, studentsProgressed: updatedStudents.rows.length, currentSemester: target.semester_number };
  });
}

batchesRouter.use(requireAuth);

// List all academic batches with their independent batch-semester progression
batchesRouter.get(
  '/',
  requireAnyPermission([
    PERMISSIONS.BATCHES_MANAGE,
    PERMISSIONS.VOLUNTEERS_VIEW_ALL,
    PERMISSIONS.VOLUNTEERS_VIEW_DEPT,
    PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES,
  ]),
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const requestedDepartmentId = req.query.departmentId
      ? z.string().uuid().parse(req.query.departmentId)
      : undefined;
    if (requestedDepartmentId) assertDepartmentAccess(user, requestedDepartmentId);
    const departmentScope = isSuperAdmin(user)
      ? requestedDepartmentId ? [requestedDepartmentId] : null
      : requestedDepartmentId ? [requestedDepartmentId] : user.departmentIds;
    const canManageBatches = isSuperAdmin(user) || user.permissions.includes(PERMISSIONS.BATCHES_MANAGE);

    const [batchesRes, semestersRes, bsRes] = await Promise.all([
      req.db.query(
        `SELECT ab.*,
                COUNT(DISTINCT v.id) FILTER (WHERE v.account_status = 'ACTIVE')::int AS active_volunteers,
                COUNT(DISTINCT v.id)::int AS total_volunteers
         FROM academic_batches ab
         LEFT JOIN volunteers v ON v.batch_id = ab.id
           AND ($1::uuid[] IS NULL OR v.department_id = ANY($1::uuid[]))
        WHERE $1::uuid[] IS NULL OR EXISTS (
           SELECT 1 FROM volunteers scoped WHERE scoped.batch_id = ab.id AND scoped.department_id = ANY($1::uuid[])
         ) OR ($2::boolean AND (
           to_jsonb(ab)->>'created_by' = $3::text
           OR EXISTS (
             SELECT 1 FROM audit_logs al
             WHERE al.actor_user_id = $3::uuid AND al.action = 'BATCH_CREATED'
               AND al.entity_type = 'academic_batch' AND al.entity_id = ab.id::text
           )
         ))
         GROUP BY ab.id
         ORDER BY ab.start_year DESC, ab.batch_code DESC`,
        [departmentScope, canManageBatches, user.id],
      ),
      req.db.query(`SELECT * FROM semesters WHERE semester_number BETWEEN 1 AND 6 ORDER BY semester_number ASC`),
      req.db.query(
        `SELECT bs.*, s.semester_number, s.label AS semester_label,
                cr.min_approved_activities, cr.require_icrc_certificate,
                bs.start_date::text AS start_date_calendar,
                bs.end_date::text AS end_date_calendar
         FROM batch_semesters bs
         JOIN semesters s ON s.id = bs.semester_id
         LEFT JOIN credit_requirements cr ON cr.batch_semester_id = bs.id
         WHERE s.semester_number BETWEEN 1 AND 6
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
      return { ...b, total_students: b.total_volunteers, semesters: sems, currentSemester: current };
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
      // Older installations may not have applied the six-semester data migration yet.
      // Ensure the shared definitions exist before creating this batch's six slots.
      await tx.query(
        `INSERT INTO semesters (semester_number, label) VALUES
           (1, '1st Semester'), (2, '2nd Semester'), (3, '3rd Semester'),
           (4, '4th Semester'), (5, '5th Semester'), (6, '6th Semester')
         ON CONFLICT DO NOTHING`,
      );
      const sems = await tx.query<{ id: string; semester_number: number }>(
        `SELECT id, semester_number FROM semesters WHERE semester_number BETWEEN 1 AND 6 ORDER BY semester_number ASC`,
      );
      if (sems.rows.length !== 6) throw new AppError(409, 'SEMESTER_DEFINITIONS_INCOMPLETE', 'The six required semester definitions could not be prepared. Contact the system administrator.');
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

      await tx.query(
        `INSERT INTO event_batch_semesters (event_id, batch_id, semester_id, batch_semester_id)
         SELECT e.id, $1, target.semester_id, target.id
         FROM events e
         JOIN batch_semesters target ON target.batch_id = $1 AND target.is_current = TRUE
         JOIN semesters s ON s.id = target.semester_id
         WHERE e.status IN ('DRAFT', 'PUBLISHED')
           AND (e.semester_applicability = 'ALL'
             OR (e.semester_applicability = 'ODD' AND s.semester_number IN (1, 3, 5))
             OR (e.semester_applicability = 'EVEN' AND s.semester_number IN (2, 4, 6)))
           AND (
             (e.department_id IS NULL AND NOT EXISTS (
               SELECT 1 FROM event_departments ed WHERE ed.event_id = e.id
             ))
             OR EXISTS (
               SELECT 1 FROM volunteers v
               WHERE v.batch_id = $1
                 AND (v.department_id = e.department_id OR EXISTS (
                   SELECT 1 FROM event_departments ed
                   WHERE ed.event_id = e.id AND ed.department_id = v.department_id
                 ))
             )
           )
         ON CONFLICT (event_id, batch_id) DO UPDATE
         SET semester_id = EXCLUDED.semester_id, batch_semester_id = EXCLUDED.batch_semester_id`,
        [id],
      );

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
    await assertBatchDepartmentScope(req, batchId);
    const input = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        startYear: z.number().int().min(2000).max(2100).optional(),
        endYear: z.number().int().min(2000).max(2100).optional(),
        status: z.enum(['UPCOMING', 'ACTIVE', 'GRADUATED', 'ARCHIVED']).optional(),
      })
      .parse(req.body);

    if (input.startYear !== undefined && input.endYear !== undefined && input.endYear < input.startYear) {
      throw new AppError(400, 'INVALID_YEARS', 'End year must be greater than or equal to admission year.');
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    if (input.name) {
      params.push(input.name);
      updates.push(`name = $${params.length}`);
    }
    if (input.startYear !== undefined) { params.push(input.startYear); updates.push(`start_year = $${params.length}`); }
    if (input.endYear !== undefined) { params.push(input.endYear); updates.push(`end_year = $${params.length}`); }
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

// Semester slots are fixed; validate the request before rejecting changes.
batchesRouter.post(
  '/:id/semesters',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const input = z.object({
      semesterId: z.string().uuid(),
      academicYear: z.string().trim().min(4).max(20),
    }).parse(req.body);

    const batch = await req.db.query<{ id: string }>(
      'SELECT id FROM academic_batches WHERE id = $1',
      [batchId],
    );
    if (!batch.rows[0]) throw new AppError(404, 'BATCH_NOT_FOUND', 'Academic batch not found.');
    const definition = await req.db.query<{ id: string; semester_number: number }>(
      'SELECT id, semester_number FROM semesters WHERE id = $1',
      [input.semesterId],
    );
    if (!definition.rows[0]) throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester definition not found.');
    if (definition.rows[0].semester_number > 6) {
      throw new AppError(400, 'SEMESTER_LIMIT_REACHED', 'Admission batches have exactly six semesters.');
    }
    throw new AppError(409, 'SIX_SEMESTER_STRUCTURE_FIXED', 'Each admission batch already has its six semester slots.');
  }),
);

// Semester slots cannot be deleted from a fixed six-semester batch.
batchesRouter.delete(
  '/:id/semesters/:batchSemesterId',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, _res) => {
    throw new AppError(409, 'SIX_SEMESTER_STRUCTURE_FIXED', 'Semester slots cannot be deleted from a six-semester batch.');
  }),
);

// Advance one semester only; direct placement uses the separately confirmed set-semester endpoint.
batchesRouter.post(
  '/:id/advance-semester',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const body = z.object({ targetSemesterId: z.string().uuid().optional() }).parse(req.body ?? {});
    const target = body.targetSemesterId
      ? await req.db.query<{ semester_number: number }>(
          `SELECT s.semester_number FROM batch_semesters bs
           JOIN semesters s ON s.id = bs.semester_id
           WHERE bs.batch_id = $1 AND bs.semester_id = $2 AND s.semester_number BETWEEN 1 AND 6`,
          [batchId, body.targetSemesterId],
        )
      : null;
    if (body.targetSemesterId && !target?.rows[0]) {
      throw new AppError(404, 'NOT_FOUND', 'Target semester slot not found for this batch.');
    }
    const current = await req.db.query<{ semester_number: number }>(
      `SELECT s.semester_number FROM batch_semesters bs JOIN semesters s ON s.id = bs.semester_id
       WHERE bs.batch_id = $1 AND bs.is_current = TRUE`,
      [batchId],
    );
    if (!current.rows[0]) throw new AppError(409, 'CURRENT_SEMESTER_MISSING', 'Set the batch current semester before advancing it.');
    const targetSemesterNumber = target?.rows[0]?.semester_number ?? current.rows[0].semester_number + 1;
    const outcome = await changeBatchSemester(req, batchId, targetSemesterNumber, 'ADVANCE');
    res.json({ success: true, data: outcome });
  }),
);

batchesRouter.post(
  '/:id/set-semester',
  requirePermission(PERMISSIONS.BATCHES_MANAGE),
  asyncHandler(async (req, res) => {
    const batchId = z.string().uuid().parse(req.params.id);
    const { semesterNumber } = z.object({ semesterNumber: z.number().int().min(1).max(6) }).parse(req.body);
    await assertBatchDepartmentScope(req, batchId);
    const outcome = await changeBatchSemester(req, batchId, semesterNumber, 'SET');
    res.json({ success: true, data: outcome });
  }),
);
