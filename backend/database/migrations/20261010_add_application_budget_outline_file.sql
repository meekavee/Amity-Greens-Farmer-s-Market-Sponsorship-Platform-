ALTER TABLE sponsorship_applications
  ADD COLUMN budget_file LONGBLOB NULL AFTER budget_reference,
  ADD COLUMN budget_content_type VARCHAR(127) NULL AFTER budget_file;
