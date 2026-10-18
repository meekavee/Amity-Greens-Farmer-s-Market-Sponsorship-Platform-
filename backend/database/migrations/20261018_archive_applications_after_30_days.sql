ALTER TABLE sponsorship_applications
  ADD COLUMN archived_at DATETIME NULL AFTER status,
  ADD COLUMN archive_reason ENUM('pending_timeout', 'resolved_timeout') NULL AFTER archived_at,
  ADD KEY idx_applications_archived (archived_at);
