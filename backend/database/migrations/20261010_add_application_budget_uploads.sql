ALTER TABLE sponsorship_applications
  ADD COLUMN budget_outline_mime_type VARCHAR(100) NULL AFTER budget_reference,
  ADD COLUMN budget_outline_data MEDIUMBLOB NULL AFTER budget_outline_mime_type;
