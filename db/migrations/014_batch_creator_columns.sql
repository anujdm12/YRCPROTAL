-- Keep batch creation compatible with databases that predate creator tracking.
-- Both columns are optional metadata; existing records remain unchanged.
ALTER TABLE academic_batches
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE credit_requirements
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
