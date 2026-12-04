import { Router } from 'express';
import { z } from 'zod';
import {
  ROLES,
  loginSchema,
  selfRegisterVolunteerSchema,
} from '@yrc/shared';
import { env } from '../config/env.js';
import { loadAuthenticatedUser, requireAuth } from '../middleware/auth.js';
import { recalculateVolunteerEligibility } from '../services/eligibility.service.js';
import { recordAuditLog } from '../utils/audit.js';
import {
  generateQrToken,
  generateResetToken,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../utils/crypto.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const authRouter = Router();

function setAuthCookies(res: import('express').Response, accessToken: string, refreshToken: string) {
  const baseOpts = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
  };
  res.cookie('yrc_access_token', accessToken, { ...baseOpts, maxAge: 15 * 60 * 1000 });
  res.cookie('yrc_refresh_token', refreshToken, { ...baseOpts, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

// Public lookup options for self-registration (active departments & batches only, zero PII)
authRouter.get(
  '/registration-options',
  asyncHandler(async (req, res) => {
    const settingRes = await req.db.query<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = 'allow_volunteer_self_registration'`,
    );
    const allowSelfReg = settingRes.rows[0]?.value_json !== false;

    const [depts, batches] = await Promise.all([
      req.db.query(`SELECT id, code, name FROM departments WHERE status = 'ACTIVE' ORDER BY name ASC`),
      req.db.query(
        `SELECT ab.id, ab.batch_code, ab.name, s.id AS current_semester_id, s.label AS current_semester_label
         FROM academic_batches ab
         LEFT JOIN batch_semesters bs ON bs.batch_id = ab.id AND bs.is_current = TRUE
         LEFT JOIN semesters s ON s.id = bs.semester_id
         WHERE ab.status IN ('ACTIVE', 'UPCOMING')
         ORDER BY ab.start_year DESC`,
      ),
    ]);

    res.json({
      success: true,
      data: {
        allowSelfRegistration: allowSelfReg,
        departments: depts.rows,
        batches: batches.rows,
      },
    });
  }),
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const userRes = await req.db.query<{
      id: string;
      password_hash: string;
      status: string;
      token_version: number;
    }>(
      `SELECT id, password_hash, status, token_version FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email],
    );

    const row = userRes.rows[0];
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (row.status !== 'ACTIVE') {
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        `Your account is currently ${row.status.toLowerCase()}. Please contact the YRC office.`,
      );
    }

    await req.db.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [row.id]);
    const user = await loadAuthenticatedUser(req.db, row.id);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'User profile unavailable.');

    const accessToken = signAccessToken(row.id, row.token_version);
    const refreshToken = signRefreshToken(row.id, row.token_version);
    setAuthCookies(res, accessToken, refreshToken);

    await recordAuditLog(req.db, {
      actorUserId: row.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: row.id,
      req,
    });

    const { tokenVersion: _tv, ...safeUser } = user;
    res.json({
      success: true,
      data: { accessToken, user: safeUser },
    });
  }),
);

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const settingRes = await req.db.query<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = 'allow_volunteer_self_registration'`,
    );
    if (settingRes.rows[0]?.value_json === false) {
      throw new AppError(403, 'REGISTRATION_DISABLED', 'Volunteer self-registration is currently closed.');
    }

    const input = selfRegisterVolunteerSchema.parse(req.body);
    const regNo = input.registrationNumber.toUpperCase();

    const result = await req.db.withTransaction(async (tx) => {
      const roleRes = await tx.query<{ id: string }>(
        `SELECT id FROM roles WHERE code = $1 LIMIT 1`,
        [ROLES.VOLUNTEER],
      );
      if (!roleRes.rows[0]) throw new AppError(500, 'CONFIG_ERROR', 'Volunteer role not configured.');

      const deptCheck = await tx.query<{ id: string }>(
        `SELECT id FROM departments WHERE id = $1 AND status = 'ACTIVE'`,
        [input.departmentId],
      );
      if (!deptCheck.rows[0]) throw new AppError(400, 'INVALID_DEPARTMENT', 'Selected department is invalid or inactive.');

      const bsRes = await tx.query<{ id: string; semester_id: string }>(
        `SELECT bs.id, bs.semester_id
         FROM batch_semesters bs
         JOIN academic_batches ab ON ab.id = bs.batch_id
         WHERE ab.id = $1 AND bs.is_current = TRUE AND ab.status IN ('ACTIVE', 'UPCOMING')
         LIMIT 1`,
        [input.batchId],
      );
      if (!bsRes.rows[0]) {
        throw new AppError(400, 'INVALID_BATCH', 'Selected academic batch does not have an active semester.');
      }

      const passwordHash = await hashPassword(input.password);
      const userRes = await tx.query<{ id: string; token_version: number }>(
        `INSERT INTO users (email, password_hash, full_name, role_id, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         RETURNING id, token_version`,
        [input.email.toLowerCase(), passwordHash, input.fullName, roleRes.rows[0].id],
      );
      const userId = userRes.rows[0].id;
      const qrToken = generateQrToken(regNo);

      const volRes = await tx.query<{ id: string }>(
        `INSERT INTO volunteers (
           user_id, full_name, registration_number, department_id, course,
           batch_id, current_semester_id, email, mobile_number, gender, qr_token, account_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE')
         RETURNING id`,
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
      const volunteerId = volRes.rows[0].id;

      await tx.query(
        `INSERT INTO academic_enrollments (volunteer_id, batch_id, semester_id, batch_semester_id, status)
         VALUES ($1, $2, $3, $4, 'ENROLLED')`,
        [volunteerId, input.batchId, bsRes.rows[0].semester_id, bsRes.rows[0].id],
      );

      await recalculateVolunteerEligibility(tx, volunteerId, bsRes.rows[0].id);

      await recordAuditLog(tx, {
        actorUserId: userId,
        action: 'VOLUNTEER_SELF_REGISTERED',
        entityType: 'volunteer',
        entityId: volunteerId,
        metadata: { registrationNumber: regNo, departmentId: input.departmentId, batchId: input.batchId },
        req,
      });

      return { userId, tokenVersion: userRes.rows[0].token_version };
    });

    const user = await loadAuthenticatedUser(req.db, result.userId);
    const accessToken = signAccessToken(result.userId, result.tokenVersion);
    const refreshToken = signRefreshToken(result.userId, result.tokenVersion);
    setAuthCookies(res, accessToken, refreshToken);

    const { tokenVersion: _tv, ...safeUser } = user!;
    res.status(201).json({
      success: true,
      data: { accessToken, user: safeUser },
    });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const cookieHeader = req.headers.cookie ?? '';
    const match = cookieHeader.match(/(?:^|;\s*)yrc_refresh_token=([^;]+)/);
    const token = match ? decodeURIComponent(match[1]) : null;
    if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Refresh token missing.');

    let decoded;
    try {
      decoded = verifyRefreshToken(token);
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Refresh token expired or invalid.');
    }

    const user = await loadAuthenticatedUser(req.db, decoded.sub);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== decoded.tv) {
      throw new AppError(401, 'SESSION_REVOKED', 'Session invalidated.');
    }

    const accessToken = signAccessToken(user.id, user.tokenVersion);
    const refreshToken = signRefreshToken(user.id, user.tokenVersion);
    setAuthCookies(res, accessToken, refreshToken);

    const { tokenVersion: _tv, ...safeUser } = user;
    res.json({ success: true, data: { accessToken, user: safeUser } });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    let volunteerProfile = null;
    if (req.authUser?.volunteerId) {
      const vRes = await req.db.query(
        `SELECT v.id, v.full_name, v.registration_number, v.course, v.email, v.mobile_number,
                v.gender, v.qr_token, v.account_status, v.registered_at,
                d.id AS department_id, d.name AS department_name, d.code AS department_code,
                ab.id AS batch_id, ab.batch_code, ab.name AS batch_name,
                s.id AS semester_id, s.semester_number, s.label AS semester_label,
                bs.id AS batch_semester_id
         FROM volunteers v
         JOIN departments d ON d.id = v.department_id
         JOIN academic_batches ab ON ab.id = v.batch_id
         JOIN semesters s ON s.id = v.current_semester_id
         LEFT JOIN batch_semesters bs ON bs.batch_id = v.batch_id AND bs.semester_id = v.current_semester_id
         WHERE v.id = $1`,
        [req.authUser.volunteerId],
      );
      volunteerProfile = vRes.rows[0] ?? null;
    }

    res.json({
      success: true,
      data: {
        user: req.authUser,
        volunteerProfile,
      },
    });
  }),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await req.db.query(`UPDATE users SET token_version = token_version + 1 WHERE id = $1`, [
      req.authUser!.id,
    ]);
    res.clearCookie('yrc_access_token', { path: '/' });
    res.clearCookie('yrc_refresh_token', { path: '/' });
    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id,
      action: 'AUTH_LOGOUT',
      entityType: 'user',
      entityId: req.authUser!.id,
      req,
    });
    res.json({ success: true, message: 'Logged out and active tokens invalidated.' });
  }),
);

authRouter.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const userRes = await req.db.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND status = 'ACTIVE' LIMIT 1`,
      [email],
    );

    let devResetToken: string | undefined;
    if (userRes.rows[0]) {
      const { raw, hash } = generateResetToken();
      await req.db.query(
        `UPDATE users
         SET password_reset_token_hash = $1,
             password_reset_expires_at = NOW() + INTERVAL '30 minutes'
         WHERE id = $2`,
        [hash, userRes.rows[0].id],
      );
      await recordAuditLog(req.db, {
        actorUserId: userRes.rows[0].id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: userRes.rows[0].id,
        req,
      });
      if (!env.isProd) {
        devResetToken = raw;
      }
    }

    // Always return identical success message to prevent user enumeration
    res.json({
      success: true,
      message: 'If an active KJU YRC account exists for this email, password recovery instructions have been issued.',
      data: {
        ...(devResetToken ? { devResetToken } : {}),
      },
    });
  }),
);

authRouter.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const { token, newPassword } = z
      .object({
        token: z.string().min(16),
        newPassword: z.string().min(8).max(128),
      })
      .parse(req.body);

    const tokenHash = hashToken(token);
    const userRes = await req.db.query<{ id: string }>(
      `SELECT id FROM users
       WHERE password_reset_token_hash = $1
         AND password_reset_expires_at > NOW()
         AND status = 'ACTIVE'
       LIMIT 1`,
      [tokenHash],
    );

    if (!userRes.rows[0]) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or has expired.');
    }

    const passwordHash = await hashPassword(newPassword);
    await req.db.query(
      `UPDATE users
       SET password_hash = $1,
           password_reset_token_hash = NULL,
           password_reset_expires_at = NULL,
           token_version = token_version + 1,
           updated_at = NOW()
       WHERE id = $2`,
      [passwordHash, userRes.rows[0].id],
    );

    await recordAuditLog(req.db, {
      actorUserId: userRes.rows[0].id,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: userRes.rows[0].id,
      req,
    });

    res.json({ success: true, message: 'Password reset successfully. Please sign in with your new password.' });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      })
      .parse(req.body);

    const userRes = await req.db.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [req.authUser!.id],
    );
    if (!userRes.rows[0] || !(await verifyPassword(currentPassword, userRes.rows[0].password_hash))) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Current password is incorrect.');
    }

    const passwordHash = await hashPassword(newPassword);
    await req.db.query(
      `UPDATE users SET password_hash = $1, token_version = token_version + 1, updated_at = NOW() WHERE id = $2`,
      [passwordHash, req.authUser!.id],
    );

    await recordAuditLog(req.db, {
      actorUserId: req.authUser!.id,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: req.authUser!.id,
      req,
    });

    res.json({ success: true, message: 'Password updated successfully.' });
  }),
);

authRouter.patch(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        fullName: z.string().trim().min(2).max(150).optional(),
        mobileNumber: z.string().trim().min(10).max(20).optional(),
        gender: z.enum(['FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY']).optional(),
      })
      .parse(req.body);

    await req.db.withTransaction(async (tx) => {
      if (input.fullName) {
        await tx.query(`UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2`, [
          input.fullName,
          req.authUser!.id,
        ]);
      }
      if (req.authUser!.volunteerId) {
        const updates: string[] = [];
        const params: unknown[] = [];
        if (input.fullName) {
          params.push(input.fullName);
          updates.push(`full_name = $${params.length}`);
        }
        if (input.mobileNumber) {
          params.push(input.mobileNumber);
          updates.push(`mobile_number = $${params.length}`);
        }
        if (input.gender) {
          params.push(input.gender);
          updates.push(`gender = $${params.length}`);
        }
        if (updates.length > 0) {
          params.push(req.authUser!.volunteerId);
          await tx.query(
            `UPDATE volunteers SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`,
            params,
          );
        }
      }
    });

    res.json({ success: true, message: 'Profile updated successfully.' });
  }),
);
