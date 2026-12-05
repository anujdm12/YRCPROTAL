CREATE TABLE IF NOT EXISTS department_access_group_members (
  group_code VARCHAR(60) NOT NULL,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (group_code, department_id, role_id)
);

INSERT INTO department_access_group_members (group_code, department_id, role_id)
SELECT 'CA_CSTD_LEADERSHIP', d.id, r.id
FROM departments d
CROSS JOIN roles r
WHERE d.code IN ('CA', 'CSTD')
  AND r.code IN ('DEPARTMENT_LEADER', 'JOINT_SECRETARY')
ON CONFLICT DO NOTHING;
