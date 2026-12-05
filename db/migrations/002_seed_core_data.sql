-- ============================================================================
-- YRC SYS 2.0 — Kristu Jayanti University (KJU), Bengaluru
-- Migration 002: Core Institutional Roles, Permissions, Semesters, Categories
-- ============================================================================

-- 1. ROLES
INSERT INTO roles (code, name, description, hierarchy_rank) VALUES
  ('SUPER_ADMIN', 'Super Admin', 'University-wide YRC administrator with unrestricted institutional governance', 1),
  ('DEPARTMENT_ADMIN', 'Department Admin', 'Department-level faculty/coordinator administrator scoped to assigned department', 2),
  ('DEPARTMENT_LEADER', 'Department Leader', 'Student department leader monitoring volunteers, participation, and announcements', 3),
  ('JOINT_SECRETARY', 'Joint Secretary', 'Department joint secretary assisting with coordination and attendance monitoring', 4),
  ('VOLUNTEER', 'Volunteer', 'YRC student volunteer at Kristu Jayanti University', 5)
ON CONFLICT (code) DO NOTHING;

-- 2. PERMISSIONS
INSERT INTO permissions (code, module, description) VALUES
  ('users:manage', 'users', 'Create, edit, suspend, and manage user accounts'),
  ('departments:create_edit', 'departments', 'Create and edit academic departments'),
  ('departments:view_all', 'departments', 'View full university-wide department metrics'),
  ('departments:manage_assigned', 'departments', 'Assign department leaders and joint secretaries within assigned department'),
  ('volunteers:view_all', 'volunteers', 'View volunteers across all departments'),
  ('volunteers:view_dept', 'volunteers', 'View volunteers within assigned department'),
  ('volunteers:create_edit_dept', 'volunteers', 'Register, edit, import, and toggle volunteers in scope'),
  ('volunteers:review_registrations', 'volunteers', 'Review and approve volunteer self-registration requests in scope'),
  ('volunteers:self_profile_edit', 'volunteers', 'Update permitted personal profile details'),
  ('batches:manage', 'batches', 'Create and manage academic batches and semester progression'),
  ('batches:assign_volunteers', 'batches', 'Assign volunteers to academic batches'),
  ('events:create_university', 'events', 'Create university-wide events'),
  ('events:create_department', 'events', 'Create department-scoped events'),
  ('events:manage_categories', 'events', 'Add and manage event categories'),
  ('events:coordinate', 'events', 'Coordinate events and view participant statistics'),
  ('events:register_self', 'events', 'Register for eligible events as a volunteer'),
  ('attendance:scan_qr', 'attendance', 'Mark attendance using QR scanner'),
  ('attendance:manual_mark', 'attendance', 'Mark attendance manually as authorized coordinator'),
  ('attendance:correct_audit', 'attendance', 'Modify/revoke attendance records with audit reason'),
  ('certificates:submit', 'certificates', 'Submit ICRC and YRC certificates for verification'),
  ('certificates:verify', 'certificates', 'Verify or reject submitted volunteer certificates'),
  ('eligibility:configure_rules', 'eligibility', 'Configure semester credit eligibility requirements'),
  ('eligibility:view_breakdown', 'eligibility', 'View detailed credit eligibility breakdowns'),
  ('eligibility:view_own', 'eligibility', 'View own semester credit eligibility status'),
  ('announcements:publish_university', 'announcements', 'Publish university-wide announcements'),
  ('announcements:publish_department', 'announcements', 'Publish department-scoped announcements'),
  ('reports:export_university', 'reports', 'Export university-wide institutional reports'),
  ('reports:export_department', 'reports', 'Export department-scoped reports'),
  ('settings:manage', 'settings', 'Manage university-wide system settings'),
  ('audit_logs:view', 'audit', 'View system and attendance audit logs')
ON CONFLICT (code) DO NOTHING;

-- 3. ROLE-PERMISSION MAPPING
-- SUPER_ADMIN gets all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

-- DEPARTMENT_ADMIN
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'departments:manage_assigned',
  'volunteers:view_dept',
  'volunteers:create_edit_dept',
  'volunteers:review_registrations',
  'volunteers:self_profile_edit',
  'batches:assign_volunteers',
  'events:create_department',
  'events:coordinate',
  'attendance:scan_qr',
  'attendance:manual_mark',
  'attendance:correct_audit',
  'certificates:verify',
  'eligibility:configure_rules',
  'eligibility:view_breakdown',
  'eligibility:view_own',
  'announcements:publish_department',
  'reports:export_department',
  'audit_logs:view'
) WHERE r.code = 'DEPARTMENT_ADMIN'
ON CONFLICT DO NOTHING;

-- DEPARTMENT_LEADER
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'volunteers:view_dept',
  'volunteers:review_registrations',
  'volunteers:self_profile_edit',
  'events:coordinate',
  'attendance:scan_qr',
  'attendance:manual_mark',
  'certificates:verify',
  'eligibility:view_breakdown',
  'eligibility:view_own',
  'announcements:publish_department',
  'reports:export_department'
) WHERE r.code = 'DEPARTMENT_LEADER'
ON CONFLICT DO NOTHING;

-- JOINT_SECRETARY
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'volunteers:view_dept',
  'volunteers:review_registrations',
  'volunteers:create_edit_dept',
  'volunteers:self_profile_edit',
  'events:coordinate',
  'attendance:scan_qr',
  'attendance:manual_mark',
  'eligibility:view_breakdown',
  'eligibility:view_own',
  'announcements:publish_department'
) WHERE r.code = 'JOINT_SECRETARY'
ON CONFLICT DO NOTHING;

-- VOLUNTEER
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'volunteers:self_profile_edit',
  'events:register_self',
  'certificates:submit',
  'eligibility:view_own'
) WHERE r.code = 'VOLUNTEER'
ON CONFLICT DO NOTHING;

-- 4. STANDARD SEMESTERS (1 to 8)
INSERT INTO semesters (semester_number, label) VALUES
  (1, '1st Semester'),
  (2, '2nd Semester'),
  (3, '3rd Semester'),
  (4, '4th Semester'),
  (5, '5th Semester'),
  (6, '6th Semester'),
  (7, '7th Semester'),
  (8, '8th Semester')
ON CONFLICT (semester_number) DO NOTHING;

-- 5. EVENT CATEGORIES (Configurable by authorized admins)
INSERT INTO event_categories (name, slug, description, is_active) VALUES
  ('Blood Donation Camp', 'blood-donation-camp', 'Voluntary blood donation drives organized with certified blood banks', TRUE),
  ('Park Cleaning', 'park-cleaning', 'Urban environmental sanitation and public park restoration drives', TRUE),
  ('TATVAM', 'tatvam', 'Annual YRC inter-departmental social awareness and leadership fest', TRUE),
  ('Ethnic Day', 'ethnic-day', 'Cultural heritage celebration and YRC outreach stalls', TRUE),
  ('Diabetes Walk', 'diabetes-walk', 'Public health awareness walkathon on diabetes prevention', TRUE),
  ('Orientation', 'orientation', 'Freshers YRC induction, Red Cross principles, and credit briefing', TRUE),
  ('First Aid', 'first-aid', 'Certified emergency response and basic life support training', TRUE),
  ('Drug Awareness', 'drug-awareness', 'Anti-narcotics and substance abuse awareness campaigns', TRUE),
  ('EUNOIA', 'eunoia', 'Mental wellbeing, empathy, and student support initiative', TRUE),
  ('Charity Stalls', 'charity-stalls', 'Fundraising stalls supporting community welfare causes', TRUE),
  ('Suicide Prevention', 'suicide-prevention', 'Campus mental health advocacy and helpline awareness', TRUE),
  ('Good Touch Bad Touch', 'good-touch-bad-touch', 'Child safety outreach workshops in local schools', TRUE),
  ('Reel Making', 'reel-making', 'Digital social awareness short-video campaign', TRUE),
  ('Karnataka Rajyotsava', 'karnataka-rajyotsava', 'State formation day civic and cultural service activities', TRUE),
  ('Community Outreach', 'community-outreach', 'Rural and urban neighborhood service visits and relief drives', TRUE),
  ('Other YRC Activities', 'other-yrc-activities', 'Authorized special YRC institutional initiatives', TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 6. PERMANENT INSTITUTIONAL SYSTEM SETTINGS
INSERT INTO system_settings (key, value_json, description) VALUES
  ('institution_name', '"Kristu Jayanti University (KJU), Bengaluru"'::jsonb, 'Permanent university name for YRC SYS 2.0'),
  ('institution_short_name', '"KJU Bengaluru"'::jsonb, 'Short institutional label'),
  ('default_min_activities', '2'::jsonb, 'Default minimum approved YRC activities required per semester'),
  ('allow_volunteer_self_registration', 'true'::jsonb, 'Controls whether public volunteer self-registration is enabled'),
  ('qr_attendance_window_hours_before', '2'::jsonb, 'Hours before event start when QR scanning opens'),
  ('qr_attendance_window_hours_after', '12'::jsonb, 'Hours after event start when QR scanning closes')
ON CONFLICT (key) DO NOTHING;
