ALTER TABLE volunteer_applications
  ADD COLUMN email_verified_at TIMESTAMPTZ,
  ADD COLUMN email_verified_by UUID REFERENCES users(id) ON DELETE SET NULL;
