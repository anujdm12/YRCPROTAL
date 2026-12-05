-- Replace the starter department set with the full university directory.
-- Keep existing department IDs so volunteers, events, and assignments retain
-- their historical relationships.
-- A custom CSTD department may coexist with the starter CS department. Merge
-- its references into CS before renaming the starter row to CSTD.
DO $$
DECLARE
  starter_cs_id UUID;
  custom_cstd_id UUID;
  starter_hum_id UUID;
  custom_ssl_id UUID;
BEGIN
  SELECT id INTO starter_cs_id FROM departments WHERE code = 'CS';
  SELECT id INTO custom_cstd_id FROM departments WHERE code = 'CSTD';

  IF starter_cs_id IS NOT NULL AND custom_cstd_id IS NOT NULL THEN
    UPDATE volunteers SET department_id = starter_cs_id WHERE department_id = custom_cstd_id;
    UPDATE events SET department_id = starter_cs_id WHERE department_id = custom_cstd_id;
    UPDATE announcement_targets SET department_id = starter_cs_id WHERE department_id = custom_cstd_id;
    IF to_regclass('volunteer_applications') IS NOT NULL THEN
      EXECUTE 'UPDATE volunteer_applications SET department_id = $1 WHERE department_id = $2'
        USING starter_cs_id, custom_cstd_id;
    END IF;

    INSERT INTO department_assignments (
      user_id, department_id, role_id, is_active, assigned_by, assigned_at, revoked_at
    )
    SELECT user_id, starter_cs_id, role_id, is_active, assigned_by, assigned_at, revoked_at
    FROM department_assignments
    WHERE department_id = custom_cstd_id
    ON CONFLICT (user_id, department_id, role_id) DO UPDATE
    SET is_active = department_assignments.is_active OR EXCLUDED.is_active,
        assigned_by = COALESCE(department_assignments.assigned_by, EXCLUDED.assigned_by),
        assigned_at = LEAST(department_assignments.assigned_at, EXCLUDED.assigned_at),
        revoked_at = CASE
          WHEN department_assignments.is_active OR EXCLUDED.is_active THEN NULL
          ELSE LEAST(department_assignments.revoked_at, EXCLUDED.revoked_at)
        END;
    DELETE FROM department_assignments WHERE department_id = custom_cstd_id;

    INSERT INTO event_departments (event_id, department_id)
    SELECT event_id, starter_cs_id
    FROM event_departments
    WHERE department_id = custom_cstd_id
    ON CONFLICT (event_id, department_id) DO NOTHING;
    DELETE FROM event_departments WHERE department_id = custom_cstd_id;

    DELETE FROM departments WHERE id = custom_cstd_id;
  END IF;

  SELECT id INTO starter_hum_id FROM departments WHERE code = 'HUM';
  SELECT id INTO custom_ssl_id FROM departments WHERE code = 'SSL';

  IF starter_hum_id IS NOT NULL AND custom_ssl_id IS NOT NULL THEN
    UPDATE volunteers SET department_id = starter_hum_id WHERE department_id = custom_ssl_id;
    UPDATE events SET department_id = starter_hum_id WHERE department_id = custom_ssl_id;
    UPDATE announcement_targets SET department_id = starter_hum_id WHERE department_id = custom_ssl_id;
    IF to_regclass('volunteer_applications') IS NOT NULL THEN
      EXECUTE 'UPDATE volunteer_applications SET department_id = $1 WHERE department_id = $2'
        USING starter_hum_id, custom_ssl_id;
    END IF;

    INSERT INTO department_assignments (
      user_id, department_id, role_id, is_active, assigned_by, assigned_at, revoked_at
    )
    SELECT user_id, starter_hum_id, role_id, is_active, assigned_by, assigned_at, revoked_at
    FROM department_assignments
    WHERE department_id = custom_ssl_id
    ON CONFLICT (user_id, department_id, role_id) DO UPDATE
    SET is_active = department_assignments.is_active OR EXCLUDED.is_active,
        assigned_by = COALESCE(department_assignments.assigned_by, EXCLUDED.assigned_by),
        assigned_at = LEAST(department_assignments.assigned_at, EXCLUDED.assigned_at),
        revoked_at = CASE
          WHEN department_assignments.is_active OR EXCLUDED.is_active THEN NULL
          ELSE LEAST(department_assignments.revoked_at, EXCLUDED.revoked_at)
        END;
    DELETE FROM department_assignments WHERE department_id = custom_ssl_id;

    INSERT INTO event_departments (event_id, department_id)
    SELECT event_id, starter_hum_id
    FROM event_departments
    WHERE department_id = custom_ssl_id
    ON CONFLICT (event_id, department_id) DO NOTHING;
    DELETE FROM event_departments WHERE department_id = custom_ssl_id;

    DELETE FROM departments WHERE id = custom_ssl_id;
  END IF;
END $$;

UPDATE departments
SET status = 'INACTIVE', updated_at = NOW();

UPDATE departments
SET code = CASE code
      WHEN 'CS' THEN 'CSTD'
      WHEN 'HUM' THEN 'SSL'
      ELSE code
    END,
    name = CASE code
      WHEN 'CS' THEN 'Department of Computational Studies'
      WHEN 'COMM' THEN 'Department of Commerce'
      WHEN 'MGMT' THEN 'Department of Management'
      WHEN 'LS' THEN 'Department of Life Sciences'
      WHEN 'HUM' THEN 'Department of Social Sciences and Languages'
      WHEN 'LAW' THEN 'Department of Law'
    END,
    status = 'ACTIVE',
    updated_at = NOW()
WHERE code IN ('CS', 'COMM', 'MGMT', 'LS', 'HUM', 'LAW');

INSERT INTO departments (code, name, status)
VALUES
  ('COMM', 'Department of Commerce', 'ACTIVE'),
  ('CSTD', 'Department of Computational Studies', 'ACTIVE'),
  ('MGMT', 'Department of Management', 'ACTIVE'),
  ('LS', 'Department of Life Sciences', 'ACTIVE'),
  ('SSL', 'Department of Social Sciences and Languages', 'ACTIVE'),
  ('LAW', 'Department of Law', 'ACTIVE'),
  ('PAF', 'Department of Professional Accounting & Finance', 'ACTIVE'),
  ('ECON', 'Department of Economics', 'ACTIVE'),
  ('PMS', 'Department of Professional Management Studies', 'ACTIVE'),
  ('PSY', 'Department of Psychology', 'ACTIVE'),
  ('MEDIA', 'Department of Media Studies', 'ACTIVE'),
  ('ENG', 'Department of English', 'ACTIVE'),
  ('FS', 'Department of Forensic Science', 'ACTIVE'),
  ('PHY', 'Department of Physical Sciences', 'ACTIVE'),
  ('CA', 'Department of Computer Applications', 'ACTIVE')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    status = 'ACTIVE',
    updated_at = NOW();
