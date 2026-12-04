import { Router } from 'express';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import {
  assertDepartmentAccess,
  isSuperAdmin,
  requireAnyPermission,
  requireAuth,
} from '../middleware/auth.js';
import { memoryUpload, verifyMagicBytes } from '../middleware/upload.js';
import { recalculateVolunteerEligibility } from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import { generateQrToken, hashPassword } from '../utils/crypto.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const volunteersRouter = Router();

volunteersRouter.use(requireAuth);

// List/search volunteers (strictly scoped by department unless Super Admin)
volunteersRouter.get(
  '/',
  requireAnyPermission([PERMISSIONS.VOLUNTEERS_VIEW_ALL, PERMISSIONS.VOLUNTEERS_VIEW_DEPT]),
  asyncHandler(async (req, res) => {
    const user = req.authUser!;
    const search = (req.query.search as string | undefined)?.trim() ?? '';
    const departmentId = (req.query.departmentId as string | undefined)?.trim() ?? '';
    const batchId = (req.query.batchId as string | undefined)?.trim() ?? '';
    const semesterId = (req.query.semesterId as string | undefined)?.trim() ?? '';
    const status = (req.query.status as string | undefined)?.trim() ?? '';

    const params: unknown[] = [];
    const where: string[] = [];

    if (!isSuperAdmin(user)) {
      if (user.departmentIds.length === 0) {
        return res.json({ success: true, data: [] });
      }
      if (departmentId) {
        assertDepartmentAccess(user, departmentId);
        params.push(departmentId);
        where.push(`v.department_id = $${params.length}`);
      } else {
        params.push(user.departmentIds);
        where.push(`v.department_id = ANY($${params.length}::uuid[])`);
      }
    } else if (departmentId) {
      params.push(departmentId);
      where.push(`v.department_id = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      where.push(
        `(v.full_name ILIKE $${params.length} OR v.registration_number ILIKE $${params.length} OR v.email ILIKE $${params.length})`,
      );
    }
    if (batchId) {
      params.push(batchId);
      where.push(`v.batch_id = $${params.length}`);
    }
    if (semesterId) {
      params.push(semesterId);
      where.push(`v.current_semester_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      where.push(`v.account_status = $${params.length}`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await req.db.query(
      `SELECT v.id, v.user_id, v.full_name, v.registration_number, v.course,
              v.email, v.mobile_number, v.gender, v.qr_token, v.account_status, v.registered_at,
              d.id AS department_id, d.code AS department_code, d.name AS department_name,
              ab.id AS batch_id, ab.batch_code, ab.name AS batch_name,
              s.id AS semester_id, s.semester_number, s.label AS semester_label,
              er.status AS eligibility_status,
              COALESCE(er.activities_completed, 0)::int AS activities_completed
       FROM volunteers v
       JOIN departments d ON d.id = v.department_id
       JOIN academic_batches ab ON ab.id = v.batch_id
       JOIN semesters s ON s.id = v.current_semester_id
       LEFT JOIN batch_semesters bs ON bs.batch_id = v.batch_id AND bs.semester_id = v.current_semester_id
       LEFT JOIN eligibility_records er ON er.volunteer_id = v.id AND er.batch_semester_id = bs.id AND er.is_snapshot = FALSE
       ${whereSql}
       ORDER BY v.full_name ASC`,
      params,
    );

    res.json({ success: true, data: rows.rows });
  }),
);

// Individual volunteer registration by authorized admin/secretary
volunteersRouter.post(
  '/',
  requireAnyPermission([PERMISSIONS.VOLUNTEERS_CREATE_EDIT_DEPT]),
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        fullName: z.string().trim().min(2).max(150),
        registrationNumber: z.string().trim().min(4).max(50).regex(/^[A-Za-z0-9_-]+$/),
        departmentId: z.string().uuid(),
        course: z.string().trim().min(2).max(120),
        batchId: z.string().uuid(),
        semesterId: z.string().uuid().optional(),
        email: z.string().trim().email(),
        mobileNumber: z.string().trim().min(10).max(20),
        gender: z.enum(['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY']).optional(),
        password: z.string().min(8).max(128).default('KjuYrc@2026'),
      })
      .parse(req.body);

    assertDepartmentAccess(req.authUser!, input.departmentId);
    const regNo = input.registrationNumber.toUpperCase();

    const volunteerId = await req.db.withTransaction(async (tx) => {
      const roleRes = await tx.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [
        ROLES.VOLUNTEER,
      ]);

      const bsRes = input.semesterId
        ? await tx.query<{ id: string; semester_id: string }>(
            `SELECT id, semester_id FROM batch_semesters WHERE batch_id = $1 AND semester_id = $2 LIMIT 1`,
            [input.batchId, input.semesterId],
          )
        : await tx.query<{ id: string; semester_id: string }>(
            `SELECT id, semester_id FROM batch_semesters WHERE batch_id = $1 AND is_current = TRUE LIMIT 1`,
            [input.batchId],
          );

      if (!bsRes.rows[0]) {
        throw new AppError(400, 'INVALID_BATCH_SEMESTER', 'No matching batch semester found.');
      }

      const passwordHash = await hashPassword(input.password);
      const userRes = await tx.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, role_id, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING id`,
        [input.email.toLowerCase(), passwordHash, input.fullName, roleRes.rows[0].id],
      );
      const userId = userRes.rows[0].id;
      const qrToken = generateQrToken(regNo);

      const volRes = await tx.query<{ id: string }>(
        `INSERT INTO volunteers (
          user_id, full_name, registration_number, department_id, course,
          batch_id, current_semester_id, email, mobile_number, gender, qr_token, account_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE') RETURNING id`,
        [
          userId,
          input.fullName,
          regNo,
          input.departmentId,
          input.course,
          input.batchId,
          bsRes.rows[0].semester_id,
          input.email.toLowerCase(),
          input.mobileNumber,
          input.gender ?? null,
          qrToken,
        ],
      );

      await tx.query(
        `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
         VALUES ($1, $2, $3, $4, 'ENROLLED')`,
        [volRes.rows[0].id, input.batchId, bsRes.rows[0].semester_id, bsRes.rows[0].id],
      );

      await recalculateVolunteerEligibility(tx, volRes.rows[0].id, bsRes.rows[0].id);

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'VOLUNTEER_CREATED',
        entityType: 'volunteer',
        entityId: volRes.rows[0].id,
        metadata: { registrationNumber: regNo, departmentId: input.departmentId },
        req,
      });

      return volRes.rows[0].id;
    });

    res.status(201).json({ success: true, data: { id: volunteerId } });
  }),
);

// Bulk import volunteers via Excel (.xlsx) or CSV
volunteersRouter.post(
  '/bulk-import',
  requireAnyPermission([PERMISSIONS.VOLUNTEERS_CREATE_EDIT_DEPT]),
  memoryUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'FILE_REQUIRED', 'Please upload a CSV or XLSX file.');
    if (!verifyMagicBytes(req.file.buffer, req.file.mimetype)) {
      throw new AppError(400, 'INVALID_FILE', 'File signature validation failed.');
    }

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

    if (rows.length === 0) throw new AppError(400, 'EMPTY_FILE', 'Uploaded spreadsheet has no rows.');
    if (rows.length > 1000) throw new AppError(400, 'TOO_MANY_ROWS', 'Maximum 1000 rows per bulk import.');

    const [deptsRes, batchesRes, roleRes] = await Promise.all([
      req.db.query<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM departments`),
      req.db.query<{ id: string; batch_code: string; bs_id: string; semester_id: string }>(
        `SELECT ab.id, ab.batch_code, bs.id AS bs_id, bs.semester_id
         FROM academic_batches ab
         JOIN batch_semesters bs ON bs.batch_id = ab.id AND bs.is_current = TRUE`,
      ),
      req.db.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [ROLES.VOLUNTEER]),
    ]);

    const deptByCodeOrName = new Map<string, string>();
    for (const d of deptsRes.rows) {
      deptByCodeOrName.set(d.code.toUpperCase(), d.id);
      deptByCodeOrName.set(d.name.toUpperCase(), d.id);
    }
    const batchByCode = new Map(batchesRes.rows.map((b) => [b.batch_code.toUpperCase(), b]));
    const volunteerRoleId = roleRes.rows[0].id;

    let imported = 0;
    const errors: Array<{ row: number; registrationNumber?: string; reason: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const fullName = String(r.fullName ?? r.full_name ?? r['Full Name'] ?? '').trim();
      const regNo = String(r.registrationNumber ?? r.registration_number ?? r['Registration Number'] ?? '')
        .trim()
        .toUpperCase();
      const deptKey = String(r.departmentCode ?? r.department ?? r.Department ?? '').trim().toUpperCase();
      const course = String(r.course ?? r.Course ?? '').trim();
      const batchCode = String(r.batchCode ?? r.batch ?? r.Batch ?? '').trim().toUpperCase();
      const email = String(r.email ?? r.Email ?? '').trim().toLowerCase();
      const mobile = String(r.mobileNumber ?? r.mobile_number ?? r.Mobile ?? '').trim();
      const genderRaw = String(r.gender ?? r.Gender ?? '').trim().toUpperCase();
      const gender = ['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY'].includes(genderRaw)
        ? genderRaw
        : null;

      const departmentId = deptByCodeOrName.get(deptKey);
      const batch = batchByCode.get(batchCode);

      if (!fullName || !regNo || !departmentId || !batch || !email || !mobile || !course) {
        errors.push({ row: i + 2, registrationNumber: regNo || undefined, reason: 'Missing or invalid required fields / department / active batch.' });
        continue;
      }

      try {
        assertDepartmentAccess(req.authUser!, departmentId);
      } catch {
        errors.push({ row: i + 2, registrationNumber: regNo, reason: 'Department outside your authorized scope.' });
        continue;
      }

      try {
        await req.db.withTransaction(async (tx) => {
          const passwordHash = await hashPassword(`KjuYrc@${regNo}`);
          const userRes = await tx.query<{ id: string }>(
            `INSERT INTO users (email, password_hash, full_name, role_id, status)
             VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING id`,
            [email, passwordHash, fullName, volunteerRoleId],
          );
          const qrToken = generateQrToken(regNo);
          const volRes = await tx.query<{ id: string }>(
            `INSERT INTO volunteers (
              user_id, full_name, registration_number, department_id, course,
              batch_id, current_semester_id, email, mobile_number, gender, qr_token, account_status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE') RETURNING id`,
            [userRes.rows[0].id, fullName, regNo, departmentId, course, batch.id, batch.semester_id, email, mobile, gender, qrToken],
          );
          await tx.query(
            `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
             VALUES ($1, $2, $3, $4, 'ENROLLED')`,
            [volRes.rows[0].id, batch.id, batch.semester_id, batch.bs_id],
          );
          await recalculateVolunteerEligibility(tx, volRes.rows[0].id, batch.bs_id);
        });
        imported++;
      } catch (err) {
        errors.push({
          row: i + 2,
          registrationNumber: regNo,
          reason: (err as { code?: string })?.code === '23505' ? 'Duplicate registration number or email.' : 'Database insert failed.',
        });
      }
    }

    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id,
      action: 'VOLUNTEERS_BULK_IMPORTED',
      entityType: 'volunteer',
      metadata: { totalRows: rows.length, imported, failed: errors.length },
      req,
    });

    res.json({
      success: true,
      data: { totalRows: rows.length, imported, failed: errors.length, errors },
    });
  }),
);

// Individual volunteer profile + participation history + eligibility
volunteersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const volunteerId = z.string().uuid().parse(req.params.id);
    const volRes = await req.db.query<{ department_id: string; user_id: string }>(
      `SELECT v.*, d.code AS department_code, d.name AS department_name,
              ab.batch_code, ab.name AS batch_name,
              s.semester_number, s.label AS semester_label,
              bs.id AS batch_semester_id
       FROM volunteers v
       JOIN departments d ON d.id = v.department_id
       JOIN academic_batches ab ON ab.id = v.batch_id
       JOIN semesters s ON s.id = v.current_semester_id
       LEFT JOIN batch_semesters bs ON bs.batch_id = v.batch_id AND bs.semester_id = v.current_semester_id
       WHERE v.id = $1`,
      [volunteerId],
    );
    const vol = volRes.rows[0];
    if (!vol) throw new AppError(404, 'NOT_FOUND', 'Volunteer not found.');

    if (req.authUser!.role === ROLES.VOLUNTEER) {
      if (req.authUser!.volunteerId !== volunteerId) {
        throw new AppError(403, 'FORBIDDEN', 'Volunteers can only view their own profile.');
      }
    } else {
      assertDepartmentAccess(req.authUser!, vol.department_id);
    }

    const [enrollments, participation, certificates] = await Promise.all([
      req.db.query(
        `SELECT ae.*, s.label AS semester_label, s.semester_number, bs.academic_year,
                er.status AS eligibility_status, er.activities_completed, er.activities_required
         FROM academic_enrollments ae
         JOIN semesters s ON s.id = ae.semester_id
         JOIN batch_semesters bs ON bs.id = ae.batch_semester_id
         LEFT JOIN eligibility_records er ON er.volunteer_id = ae.volunteer_id AND er.batch_semester_id = ae.batch_semester_id AND er.is_snapshot = FALSE
         WHERE ae.volunteer_id = $1
         ORDER BY s.semester_number ASC`,
        [volunteerId],
      ),
      req.db.query(
        `SELECT ar.id, ar.method, ar.status AS attendance_status, ar.marked_at,
                e.id AS event_id, e.title AS event_title, e.event_date, e.location,
                ec.name AS category_name, s.label AS credited_semester_label
         FROM attendance_records ar
         JOIN events e ON e.id = ar.event_id
         JOIN event_categories ec ON ec.id = e.category_id
         JOIN batch_semesters bs ON bs.id = ar.batch_semester_id
         JOIN semesters s ON s.id = bs.semester_id
         WHERE ar.volunteer_id = $1
         ORDER BY e.event_date DESC`,
        [volunteerId],
      ),
      req.db.query(
        `SELECT c.*, s.label AS semester_label
         FROM certificates c
         JOIN batch_semesters bs ON bs.id = c.batch_semester_id
         JOIN semesters s ON s.id = bs.semester_id
         WHERE c.volunteer_id = $1
         ORDER BY c.submitted_at DESC`,
        [volunteerId],
      ),
    ]);

    res.json({
      success: true,
      data: {
        volunteer: vol,
        enrollments: enrollments.rows,
        participation: participation.rows,
        certificates: certificates.rows,
      },
    });
  }),
);

// Edit volunteer information or assign to batch (never hard-deletes history)
volunteersRouter.patch(
  '/:id',
  requireAnyPermission([PERMISSIONS.VOLUNTEERS_CREATE_EDIT_DEPT]),
  asyncHandler(async (req, res) => {
    const volunteerId = z.string().uuid().parse(req.params.id);
    const existing = await req.db.query<{ department_id: string; user_id: string; batch_id: string }>(
      `SELECT department_id, user_id, batch_id FROM volunteers WHERE id = $1`,
      [volunteerId],
    );
    if (!existing.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Volunteer not found.');
    assertDepartmentAccess(req.authUser!, existing.rows[0].department_id);

    const input = z
      .object({
        fullName: z.string().trim().min(2).max(150).optional(),
        course: z.string().trim().min(2).max(120).optional(),
        mobileNumber: z.string().trim().min(10).max(20).optional(),
        gender: z.enum(['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY']).nullable().optional(),
        departmentId: z.string().uuid().optional(),
        batchId: z.string().uuid().optional(),
        accountStatus: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
      })
      .parse(req.body);

    if (input.departmentId) {
      assertDepartmentAccess(req.authUser!, input.departmentId);
    }

    await req.db.withTransaction(async (tx) => {
      const updates: string[] = [];
      const params: unknown[] = [];

      if (input.fullName) {
        params.push(input.fullName);
        updates.push(`full_name = $${params.length}`);
        await tx.query(`UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2`, [
          input.fullName,
          existing.rows[0].user_id,
        ]);
      }
      if (input.course) {
        params.push(input.course);
        updates.push(`course = $${params.length}`);
      }
      if (input.mobileNumber) {
        params.push(input.mobileNumber);
        updates.push(`mobile_number = $${params.length}`);
      }
      if (input.gender !== undefined) {
        params.push(input.gender);
        updates.push(`gender = $${params.length}`);
      }
      if (input.departmentId) {
        params.push(input.departmentId);
        updates.push(`department_id = $${params.length}`);
      }
      if (input.batchId && input.batchId !== existing.rows[0].batch_id) {
        const bsRes = await tx.query<{ id: string; semester_id: string }>(
          `SELECT id, semester_id FROM batch_semesters WHERE batch_id = $1 AND is_current = TRUE LIMIT 1`,
          [input.batchId],
        );
        if (!bsRes.rows[0]) throw new AppError(400, 'INVALID_BATCH', 'Target batch has no active semester.');
        params.push(input.batchId);
        updates.push(`batch_id = $${params.length}`);
        params.push(bsRes.rows[0].semester_id);
        updates.push(`current_semester_id = $${params.length}`);

        await tx.query(
          `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
           VALUES ($1, $2, $3, $4, 'ENROLLED') ON CONFLICT DO NOTHING`,
          [volunteerId, input.batchId, bsRes.rows[0].semester_id, bsRes.rows[0].id],
        );
      }
      if (input.accountStatus) {
        params.push(input.accountStatus);
        updates.push(`account_status = $${params.length}`);
        if (input.accountStatus === 'ACTIVE') {
          updates.push(`deactivated_at = NULL`);
          await tx.query(`UPDATE users SET status = 'ACTIVE', updated_at = NOW() WHERE id = $1`, [
            existing.rows[0].user_id,
          ]);
        } else {
          updates.push(`deactivated_at = NOW()`);
          const userStatus = input.accountStatus === 'SUSPENDED' ? 'SUSPENDED' : 'DEACTIVATED';
          await tx.query(
            `UPDATE users SET status = $1, token_version = token_version + 1, updated_at = NOW() WHERE id = $2`,
            [userStatus, existing.rows[0].user_id],
          );
        }
      }

      if (updates.length > 0) {
        params.push(volunteerId);
        await tx.query(
          `UPDATE volunteers SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`,
          params,
        );
      }

      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: input.accountStatus ? `VOLUNTEER_STATUS_${input.accountStatus}` : 'VOLUNTEER_UPDATED',
        entityType: 'volunteer',
        entityId: volunteerId,
        metadata: input,
        req,
      });
    });

    res.json({ success: true, message: 'Volunteer updated successfully (historical records preserved).' });
  }),
);
