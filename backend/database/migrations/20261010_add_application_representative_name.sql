ALTER TABLE sponsorship_applications
  ADD COLUMN representative_name VARCHAR(255) NULL AFTER sponsor_id;

UPDATE sponsorship_applications a
INNER JOIN sponsor_profiles p ON p.user_id = a.sponsor_id
SET a.representative_name = p.representative_name
WHERE a.representative_name IS NULL;