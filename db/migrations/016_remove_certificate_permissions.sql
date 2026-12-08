-- Certificate records and uploaded files remain retained as historical data.
-- Remove only obsolete authorization entries now that certificate workflows are retired.
DELETE FROM permissions
WHERE code IN ('certificates:submit', 'certificates:verify');
