-- Let department administrators, department leaders, and joint secretaries
-- reset passwords for any account through the dedicated password reset screen.
INSERT INTO permissions (code, module, description)
VALUES ('users:reset_passwords', 'users', 'Reset passwords for any user account')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN ('DEPARTMENT_ADMIN', 'DEPARTMENT_LEADER', 'JOINT_SECRETARY')
  AND p.code = 'users:reset_passwords'
ON CONFLICT DO NOTHING;
