import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@yrc/shared';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { recordAuditLog } from '../utils/audit.js';
import { hashPassword } from '../utils/crypto.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const passwordResetsRouter = Router();
passwordResetsRouter.use(requireAuth, requirePermission(PERMISSIONS.USERS_RESET_PASSWORDS));

passwordResetsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = await req.db.query(
      `SELECT u.id, u.full_name, u.email, u.status, r.name AS role_name,
              COALESCE(STRING_AGG(DISTINCT d.name, ', '), '') AS departments
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN department_assignments da ON da.user_id = u.id AND da.is_active = TRUE
       LEFT JOIN departments d ON d.id = da.department_id
       GROUP BY u.id, r.name
       ORDER BY u.full_name ASC`,
    );
    res.json({ success: true, data: users.rows });
  }),
);

passwordResetsRouter.post(
  '/:id',
  asyncHandler(async (req, res) => {
    const userId = z.string().uuid().parse(req.params.id);
    const { password } = z.object({ password: z.string().min(8).max(128) }).parse(req.body);
    if (userId === req.authUser!.id) {
      throw new AppError(400, 'SELF_RESET_NOT_ALLOWED', 'Use the change password option in your profile to update your own password.');
    }

    const passwordHash = await hashPassword(password);
    await req.db.withTransaction(async (tx) => {
      const updated = await tx.query(
        `UPDATE users
         SET password_hash = $1, token_version = token_version + 1,
             password_reset_token_hash = NULL, password_reset_expires_at = NULL,
             updated_at = NOW()
         WHERE id = $2
         RETURNING id`,
        [passwordHash, userId],
      );
      if (!updated.rows[0]) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      await recordAuditLog(tx, {
        actorUserId: req.authUser!.id,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'user',
        entityId: userId,
        metadata: {},
        req,
      });
    });

    res.json({ success: true, message: 'Password reset. Share the temporary password securely.' });
  }),
);
