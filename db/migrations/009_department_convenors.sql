CREATE TABLE IF NOT EXISTS department_convenors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  designation VARCHAR(120) NOT NULL,
  email VARCHAR(254),
  phone VARCHAR(40),
  photo_data BYTEA,
  photo_mime_type VARCHAR(30),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_department_convenors_visible
  ON department_convenors (department_id, is_active, sort_order, name);
