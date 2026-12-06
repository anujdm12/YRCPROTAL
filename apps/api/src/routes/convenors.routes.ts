import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS } from '@yrc/shared';
import { assertDepartmentAccess, isSuperAdmin, requireAnyPermission, requireAuth } from '../middleware/auth.js';
import { memoryUpload, verifyMagicBytes } from '../middleware/upload.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const convenorsRouter = Router();
convenorsRouter.use(requireAuth);

const profileInput = z.object({
  departmentId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(150),
  designation: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).or(z.literal('')).optional(),
  phone: z.string().trim().max(40).optional(),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
  active: z.enum(['true', 'false']).optional(),
  clearPhoto: z.enum(['true', 'false']).optional(),
});
const imageMimeTypes = new Set(['image/jpeg', 'image/png']);

convenorsRouter.get('/', asyncHandler(async (req, res) => {
  const user = req.authUser!;
  const askedDepartment = req.query.departmentId ? z.string().uuid().parse(req.query.departmentId) : undefined;
  if (askedDepartment) assertDepartmentAccess(user, askedDepartment);
  if (!isSuperAdmin(user) && user.departmentIds.length === 0) return res.json({ success: true, data: [] });
  const deptIds = isSuperAdmin(user) ? (askedDepartment ? [askedDepartment] : null) : (askedDepartment ? [askedDepartment] : user.departmentIds);
  const showInactive = isSuperAdmin(user) && req.query.includeInactive === 'true';
  const result = await req.db.query(
    `SELECT c.id, c.department_id, c.name, c.designation, c.email, c.phone,
            c.photo_mime_type, c.sort_order, c.is_active, c.updated_at, d.name AS department_name
     FROM department_convenors c JOIN departments d ON d.id = c.department_id
     WHERE d.status = 'ACTIVE' AND ($1::uuid[] IS NULL OR c.department_id = ANY($1::uuid[]))
       AND ($2::boolean OR c.is_active = TRUE)
     ORDER BY d.name, c.sort_order, c.name`, [deptIds, showInactive],
  );
  res.json({ success: true, data: result.rows });
}));

convenorsRouter.get('/:id/photo', asyncHandler(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const result = await req.db.query<{ department_id: string; photo_data: Buffer | null; photo_mime_type: string | null; is_active: boolean }>(
    `SELECT department_id, photo_data, photo_mime_type, is_active FROM department_convenors WHERE id = $1`, [id],
  );
  const row = result.rows[0];
  if (!row || (!row.is_active && !isSuperAdmin(req.authUser!))) throw new AppError(404, 'NOT_FOUND', 'Convenor photo not found.');
  assertDepartmentAccess(req.authUser!, row.department_id);
  if (!row.photo_data || !row.photo_mime_type) throw new AppError(404, 'NOT_FOUND', 'Convenor photo not found.');
  res.setHeader('Content-Type', row.photo_mime_type);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(row.photo_data);
}));

convenorsRouter.post('/', requireAnyPermission([PERMISSIONS.DEPARTMENTS_CREATE_EDIT, PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED]), memoryUpload.single('photo'), asyncHandler(async (req, res) => {
  const input = profileInput.parse(req.body);
  const departmentId = input.departmentId;
  if (!departmentId) throw new AppError(400, 'DEPARTMENT_REQUIRED', 'Choose a department.');
  assertDepartmentAccess(req.authUser!, departmentId);
  if (req.file && (!imageMimeTypes.has(req.file.mimetype) || req.file.size > 1024 * 1024 || !verifyMagicBytes(req.file.buffer, req.file.mimetype))) {
    throw new AppError(400, 'INVALID_PHOTO', 'Photo must be a PNG or JPEG under 1 MB.');
  }
  const result = await req.db.query(
    `INSERT INTO department_convenors (department_id, name, designation, email, phone, sort_order, created_by, photo_data, photo_mime_type)
     VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7,$8,$9)
     RETURNING id, department_id, name, designation, email, phone, photo_mime_type, sort_order, is_active, updated_at`,
    [departmentId, input.name, input.designation, input.email ?? '', input.phone ?? '', input.sortOrder, req.authUser!.id, req.file?.buffer ?? null, req.file?.mimetype ?? null],
  );
  res.status(201).json({ success: true, data: result.rows[0] });
}));

convenorsRouter.patch('/:id', requireAnyPermission([PERMISSIONS.DEPARTMENTS_CREATE_EDIT, PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED]), memoryUpload.single('photo'), asyncHandler(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const input = profileInput.omit({ departmentId: true }).partial().parse(req.body);
  const existing = await req.db.query<{ department_id: string }>('SELECT department_id FROM department_convenors WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Convenor contact not found.');
  assertDepartmentAccess(req.authUser!, existing.rows[0].department_id);
  if (req.file && (!imageMimeTypes.has(req.file.mimetype) || req.file.size > 1024 * 1024 || !verifyMagicBytes(req.file.buffer, req.file.mimetype))) {
    throw new AppError(400, 'INVALID_PHOTO', 'Photo must be a PNG or JPEG under 1 MB.');
  }
  const result = await req.db.query(
    `UPDATE department_convenors SET
       name=COALESCE($2,name), designation=COALESCE($3,designation),
       email=CASE WHEN $4::text IS NULL THEN email ELSE NULLIF($4,'') END,
       phone=CASE WHEN $5::text IS NULL THEN phone ELSE NULLIF($5,'') END,
       sort_order=COALESCE($6,sort_order), is_active=COALESCE($7,is_active),
       photo_data=CASE WHEN $8::boolean THEN NULL WHEN $9::bytea IS NOT NULL THEN $9 ELSE photo_data END,
       photo_mime_type=CASE WHEN $8::boolean THEN NULL WHEN $10::text IS NOT NULL THEN $10 ELSE photo_mime_type END,
       updated_at=NOW()
     WHERE id=$1
     RETURNING id, department_id, name, designation, email, phone, photo_mime_type, sort_order, is_active, updated_at`,
    [id, input.name ?? null, input.designation ?? null, input.email ?? null, input.phone ?? null, input.sortOrder ?? null,
      input.active === undefined ? null : input.active === 'true', input.clearPhoto === 'true', req.file?.buffer ?? null, req.file?.mimetype ?? null],
  );
  res.json({ success: true, data: result.rows[0] });
}));

convenorsRouter.delete('/:id', requireAnyPermission([PERMISSIONS.DEPARTMENTS_CREATE_EDIT, PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED]), asyncHandler(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const existing = await req.db.query<{ department_id: string }>('SELECT department_id FROM department_convenors WHERE id=$1', [id]);
  if (!existing.rows[0]) throw new AppError(404, 'NOT_FOUND', 'Convenor contact not found.');
  assertDepartmentAccess(req.authUser!, existing.rows[0].department_id);
  const result = await req.db.query<{ department_id: string }>('UPDATE department_convenors SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING department_id', [id]);
  res.json({ success: true, data: { id, active: false } });
}));
