-- Keep public registration requests separate from active volunteer accounts.
CREATE TABLE IF NOT EXISTS volunteer_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  date_of_birth DATE NOT NULL,
  gender VARCHAR(30) CHECK (gender IN ('FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY')),
  registration_number VARCHAR(50) NOT NULL,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  course VARCHAR(120) NOT NULL,
  batch_id UUID NOT NULL REFERENCES academic_batches(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  email VARCHAR(255) NOT NULL,
  mobile_number VARCHAR(30) NOT NULL,
  password_hash TEXT NOT NULL,
  terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
  rejection_reason VARCHAR(500) NOT NULL DEFAULT '',
  volunteer_id UUID REFERENCES volunteers(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_volunteer_applications_reg_no
  ON volunteer_applications (UPPER(registration_number)) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX IF NOT EXISTS uq_volunteer_applications_email
  ON volunteer_applications (LOWER(email)) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX IF NOT EXISTS uq_volunteer_applications_mobile
  ON volunteer_applications (mobile_number) WHERE status <> 'REJECTED';
CREATE INDEX IF NOT EXISTS idx_volunteer_applications_scope
  ON volunteer_applications (department_id, status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS volunteer_application_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES volunteer_applications(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(40) NOT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO permissions (code, module, description)
VALUES ('volunteers:review_registrations', 'volunteers', 'Review and approve volunteer self-registration requests in scope')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN ('SUPER_ADMIN', 'DEPARTMENT_ADMIN', 'DEPARTMENT_LEADER', 'JOINT_SECRETARY')
  AND p.code = 'volunteers:review_registrations'
ON CONFLICT DO NOTHING;
