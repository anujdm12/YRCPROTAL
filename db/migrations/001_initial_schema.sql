-- ============================================================================
-- YRC SYS 2.0 — Kristu Jayanti University (KJU), Bengaluru
-- Migration 001: Initial Normalized PostgreSQL Schema
-- ============================================================================

-- 1. ROLES & PERMISSIONS
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  hierarchy_rank INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) NOT NULL UNIQUE,
  module VARCHAR(60) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

-- 2. USERS & AUTHENTICATION
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'DEACTIVATED')),
  token_version INT NOT NULL DEFAULT 1,
  password_reset_token_hash TEXT,
  password_reset_expires_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- 3. DEPARTMENTS & ASSIGNMENTS
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL UNIQUE,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT uq_dept_assignment UNIQUE (user_id, department_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_dept_assignments_user ON department_assignments(user_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_dept_assignments_dept ON department_assignments(department_id) WHERE is_active = TRUE;

-- 4. ACADEMIC BATCHES & SEMESTERS (BATCH-RELATIVE ARCHITECTURE)
CREATE TABLE IF NOT EXISTS academic_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code VARCHAR(30) NOT NULL UNIQUE, -- e.g. '2026', '2027'
  name VARCHAR(100) NOT NULL,             -- e.g. '2026 Admission Batch'
  start_year INT NOT NULL,
  end_year INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('UPCOMING', 'ACTIVE', 'GRADUATED', 'ARCHIVED')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_batch_years CHECK (end_year >= start_year)
);

CREATE TABLE IF NOT EXISTS semesters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  semester_number INT NOT NULL UNIQUE CHECK (semester_number BETWEEN 1 AND 10),
  label VARCHAR(50) NOT NULL UNIQUE -- e.g. '1st Semester'
);

CREATE TABLE IF NOT EXISTS batch_semesters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES academic_batches(id) ON DELETE CASCADE,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  academic_year VARCHAR(20) NOT NULL, -- e.g. '2026-2027'
  start_date DATE,
  end_date DATE,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'UPCOMING'
    CHECK (status IN ('UPCOMING', 'ACTIVE', 'COMPLETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_batch_semester UNIQUE (batch_id, semester_id)
);

-- Guarantee at most ONE active/current semester per batch independently
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_current_semester_per_batch
  ON batch_semesters(batch_id) WHERE is_current = TRUE;
CREATE INDEX IF NOT EXISTS idx_batch_semesters_status ON batch_semesters(status);

-- 5. VOLUNTEERS & HISTORICAL ENROLLMENTS
CREATE TABLE IF NOT EXISTS volunteers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  full_name VARCHAR(150) NOT NULL,
  registration_number VARCHAR(50) NOT NULL UNIQUE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  course VARCHAR(120) NOT NULL,
  batch_id UUID NOT NULL REFERENCES academic_batches(id) ON DELETE RESTRICT,
  current_semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  email VARCHAR(255) NOT NULL UNIQUE,
  mobile_number VARCHAR(20) NOT NULL,
  gender VARCHAR(30) CHECK (gender IN ('FEMALE', 'MALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY')),
  qr_token VARCHAR(128) NOT NULL UNIQUE,
  account_status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_volunteers_dept ON volunteers(department_id);
CREATE INDEX IF NOT EXISTS idx_volunteers_batch ON volunteers(batch_id);
CREATE INDEX IF NOT EXISTS idx_volunteers_semester ON volunteers(current_semester_id);
CREATE INDEX IF NOT EXISTS idx_volunteers_status ON volunteers(account_status);
CREATE INDEX IF NOT EXISTS idx_volunteers_reg_no ON volunteers(registration_number);

CREATE TABLE IF NOT EXISTS academic_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES academic_batches(id) ON DELETE RESTRICT,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'ENROLLED'
    CHECK (status IN ('ENROLLED', 'COMPLETED', 'DROPPED')),
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT uq_volunteer_batch_semester_enrollment UNIQUE (volunteer_id, batch_semester_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_volunteer ON academic_enrollments(volunteer_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_batch_sem ON academic_enrollments(batch_semester_id);

-- 6. EVENTS & BATCH-RELATIVE SEMESTER MAPPING
CREATE TABLE IF NOT EXISTS event_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES event_categories(id) ON DELETE RESTRICT,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL, -- NULL = university-wide
  event_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ,
  location VARCHAR(200) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'COMPLETED', 'CANCELLED')),
  is_compulsory BOOLEAN NOT NULL DEFAULT FALSE,
  max_participants INT CHECK (max_participants IS NULL OR max_participants > 0),
  credits_weight INT NOT NULL DEFAULT 1 CHECK (credits_weight >= 1),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date DESC);
CREATE INDEX IF NOT EXISTS idx_events_category ON events(category_id);
CREATE INDEX IF NOT EXISTS idx_events_dept ON events(department_id);

CREATE TABLE IF NOT EXISTS event_departments (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, department_id)
);

CREATE TABLE IF NOT EXISTS event_coordinators (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, user_id)
);

-- Critical Table: Maps a single event to different semesters per batch!
CREATE TABLE IF NOT EXISTS event_batch_semesters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES academic_batches(id) ON DELETE RESTRICT,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  CONSTRAINT uq_event_batch_mapping UNIQUE (event_id, batch_id)
);

CREATE INDEX IF NOT EXISTS idx_ebs_batch_semester ON event_batch_semesters(batch_semester_id);
CREATE INDEX IF NOT EXISTS idx_ebs_event ON event_batch_semesters(event_id);

CREATE TABLE IF NOT EXISTS event_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  registration_status VARCHAR(20) NOT NULL DEFAULT 'REGISTERED'
    CHECK (registration_status IN ('REGISTERED', 'CANCELLED', 'WAITLISTED')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_event_participant UNIQUE (event_id, volunteer_id)
);

CREATE INDEX IF NOT EXISTS idx_ep_volunteer ON event_participants(volunteer_id);

-- 7. ATTENDANCE & AUDIT TRAIL
CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  method VARCHAR(20) NOT NULL CHECK (method IN ('QR', 'MANUAL')),
  status VARCHAR(20) NOT NULL DEFAULT 'PRESENT'
    CHECK (status IN ('PRESENT', 'EXCUSED', 'REVOKED')),
  marked_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  device_info VARCHAR(255),
  CONSTRAINT uq_attendance_event_volunteer UNIQUE (event_id, volunteer_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_volunteer ON attendance_records(volunteer_id);
CREATE INDEX IF NOT EXISTS idx_attendance_event ON attendance_records(event_id);
CREATE INDEX IF NOT EXISTS idx_attendance_batch_sem ON attendance_records(batch_semester_id);

CREATE TABLE IF NOT EXISTS attendance_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_record_id UUID NOT NULL REFERENCES attendance_records(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  action VARCHAR(40) NOT NULL, -- 'MARKED_QR', 'MARKED_MANUAL', 'CORRECTED', 'REVOKED'
  previous_status VARCHAR(20),
  new_status VARCHAR(20) NOT NULL,
  reason TEXT NOT NULL,
  performed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  performed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_att_audit_record ON attendance_audit_logs(attendance_record_id);

-- 8. CERTIFICATES, ACTIVITIES & CREDIT ELIGIBILITY ENGINE
CREATE TABLE IF NOT EXISTS uploaded_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes INT NOT NULL,
  storage_path TEXT NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id UUID,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  certificate_type VARCHAR(50) NOT NULL DEFAULT 'ICRC', -- e.g. 'ICRC', 'FIRST_AID', 'OTHER'
  issuer VARCHAR(150) NOT NULL DEFAULT 'International Committee of the Red Cross (ICRC)',
  certificate_number VARCHAR(120),
  file_id UUID REFERENCES uploaded_files(id) ON DELETE SET NULL,
  file_url TEXT,
  verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_certificates_volunteer ON certificates(volunteer_id);
CREATE INDEX IF NOT EXISTS idx_certificates_batch_sem ON certificates(batch_semester_id);
CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(verification_status);

CREATE TABLE IF NOT EXISTS credit_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  batch_id UUID REFERENCES academic_batches(id) ON DELETE CASCADE,
  semester_id UUID REFERENCES semesters(id) ON DELETE RESTRICT,
  batch_semester_id UUID UNIQUE REFERENCES batch_semesters(id) ON DELETE CASCADE,
  min_approved_activities INT NOT NULL DEFAULT 2 CHECK (min_approved_activities >= 0),
  require_icrc_certificate BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_requirement_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id UUID NOT NULL REFERENCES credit_requirements(id) ON DELETE CASCADE,
  rule_type VARCHAR(40) NOT NULL
    CHECK (rule_type IN ('MIN_ACTIVITIES', 'REQUIRED_CATEGORY', 'CERTIFICATE_REQUIRED', 'COMPULSORY_EVENTS')),
  category_id UUID REFERENCES event_categories(id) ON DELETE RESTRICT,
  certificate_type VARCHAR(50),
  threshold_value INT NOT NULL DEFAULT 1,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS volunteer_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  attendance_id UUID NOT NULL UNIQUE REFERENCES attendance_records(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'APPROVED'
    CHECK (status IN ('APPROVED', 'PENDING', 'REVOKED')),
  credits_earned INT NOT NULL DEFAULT 1,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_volunteer_event_activity UNIQUE (volunteer_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_vol_activities_lookup ON volunteer_activities(volunteer_id, batch_semester_id, status);

CREATE TABLE IF NOT EXISTS eligibility_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id UUID NOT NULL REFERENCES volunteers(id) ON DELETE RESTRICT,
  batch_semester_id UUID NOT NULL REFERENCES batch_semesters(id) ON DELETE RESTRICT,
  requirement_id UUID REFERENCES credit_requirements(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('ELIGIBLE', 'NOT_ELIGIBLE')),
  activities_completed INT NOT NULL DEFAULT 0,
  activities_required INT NOT NULL DEFAULT 2,
  certificate_completed BOOLEAN NOT NULL DEFAULT FALSE,
  certificate_required BOOLEAN NOT NULL DEFAULT TRUE,
  breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
  snapshot_reason VARCHAR(120),
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Live (non-snapshot) record is unique per volunteer + batch_semester; historical snapshots are preserved
CREATE UNIQUE INDEX IF NOT EXISTS uq_live_eligibility_per_vol_sem
  ON eligibility_records(volunteer_id, batch_semester_id) WHERE is_snapshot = FALSE;
CREATE INDEX IF NOT EXISTS idx_eligibility_status ON eligibility_records(batch_semester_id, status);

-- 9. ANNOUNCEMENTS & NOTIFICATIONS
CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  scope VARCHAR(30) NOT NULL CHECK (scope IN ('UNIVERSITY', 'DEPARTMENT', 'BATCH', 'EVENT')),
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcement_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES academic_batches(id) ON DELETE CASCADE,
  event_id UUID REFERENCES events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ann_targets_ann ON announcement_targets(announcement_id);

CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(40) NOT NULL DEFAULT 'INFO',
  link VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);

-- 10. AUDIT LOGS & SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(120),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(120) PRIMARY KEY,
  value_json JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
