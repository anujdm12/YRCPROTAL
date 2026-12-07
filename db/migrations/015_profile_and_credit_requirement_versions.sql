-- Add optional contact number for non-volunteer accounts without rewriting existing rows.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20);

-- Preserve an immutable audit trail when administrators revise a batch-semester requirement.
CREATE TABLE IF NOT EXISTS credit_requirement_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id UUID NOT NULL REFERENCES credit_requirements(id) ON DELETE RESTRICT,
  version_number INT NOT NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT', 'PUBLISHED')),
  configuration JSONB NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  UNIQUE (requirement_id, version_number)
);
