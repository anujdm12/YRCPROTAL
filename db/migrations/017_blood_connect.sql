-- Blood Connect donor directory. This migration only adds nullable/defaulted
-- fields and new permission/settings records; it preserves all existing data.

ALTER TABLE volunteers
  ADD COLUMN IF NOT EXISTS blood_group VARCHAR(10),
  ADD COLUMN IF NOT EXISTS blood_connect_onboarding_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS blood_connect_donor_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS blood_connect_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS blood_connect_consent_withdrawn_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS blood_connect_availability VARCHAR(20) NOT NULL DEFAULT 'NOT_CONFIRMED',
  ADD COLUMN IF NOT EXISTS blood_connect_availability_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_blood_donation_date DATE;

ALTER TABLE volunteer_applications
  ADD COLUMN IF NOT EXISTS blood_group VARCHAR(10),
  ADD COLUMN IF NOT EXISTS blood_connect_donor_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS blood_connect_consent_answered_at TIMESTAMPTZ;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteers_blood_group_check' AND conrelid = 'volunteers'::regclass) THEN
    ALTER TABLE volunteers ADD CONSTRAINT volunteers_blood_group_check
      CHECK (blood_group IS NULL OR blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteers_blood_connect_availability_check' AND conrelid = 'volunteers'::regclass) THEN
    ALTER TABLE volunteers ADD CONSTRAINT volunteers_blood_connect_availability_check
      CHECK (blood_connect_availability IN ('AVAILABLE', 'UNAVAILABLE', 'NOT_CONFIRMED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteer_applications_blood_group_check' AND conrelid = 'volunteer_applications'::regclass) THEN
    ALTER TABLE volunteer_applications ADD CONSTRAINT volunteer_applications_blood_group_check
      CHECK (blood_group IS NULL OR blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteers_blood_connect_consent_check' AND conrelid = 'volunteers'::regclass) THEN
    ALTER TABLE volunteers ADD CONSTRAINT volunteers_blood_connect_consent_check
      CHECK (NOT blood_connect_donor_consent OR
             (blood_connect_onboarding_completed_at IS NOT NULL AND blood_connect_consent_at IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteers_blood_connect_availability_timestamp_check' AND conrelid = 'volunteers'::regclass) THEN
    ALTER TABLE volunteers ADD CONSTRAINT volunteers_blood_connect_availability_timestamp_check
      CHECK (blood_connect_availability = 'NOT_CONFIRMED' OR blood_connect_availability_confirmed_at IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'volunteer_applications_blood_connect_consent_check' AND conrelid = 'volunteer_applications'::regclass) THEN
    ALTER TABLE volunteer_applications ADD CONSTRAINT volunteer_applications_blood_connect_consent_check
      CHECK (NOT blood_connect_donor_consent OR blood_connect_consent_answered_at IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_volunteers_blood_connect_directory
  ON volunteers (blood_group, department_id, batch_id)
  WHERE blood_connect_donor_consent = TRUE AND account_status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_volunteers_blood_connect_onboarding
  ON volunteers (department_id, batch_id, blood_connect_onboarding_completed_at);

INSERT INTO permissions (code, module, description)
VALUES ('blood_connect:view_directory', 'blood_connect', 'View the consent-based Blood Connect directory and onboarding status in authorized department scope')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('SUPER_ADMIN', 'DEPARTMENT_ADMIN', 'DEPARTMENT_LEADER', 'JOINT_SECRETARY')
  AND p.code = 'blood_connect:view_directory'
ON CONFLICT DO NOTHING;

INSERT INTO system_settings (key, value_json, description)
VALUES ('blood_connect_availability_confirmation_days', '90'::jsonb,
        'Days after which opted-in donors show as Not Confirmed until they reconfirm availability.')
ON CONFLICT (key) DO NOTHING;
