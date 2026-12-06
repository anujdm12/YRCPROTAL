-- Let department administrators manage batches within their authorized scope.
-- Department leaders and joint secretaries retain view-only access.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'batches:manage'
WHERE r.code = 'DEPARTMENT_ADMIN'
ON CONFLICT DO NOTHING;
