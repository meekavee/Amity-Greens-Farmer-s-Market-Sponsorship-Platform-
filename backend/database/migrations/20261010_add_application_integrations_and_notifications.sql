ALTER TABLE sponsorship_applications
  ADD COLUMN company_name VARCHAR(255) NULL AFTER sponsor_id,
  ADD COLUMN representative_name VARCHAR(255) NULL AFTER company_name,
  ADD COLUMN contact_email VARCHAR(255) NULL AFTER representative_name,
  ADD COLUMN phone VARCHAR(40) NULL AFTER contact_email,
  ADD COLUMN google_form_sync_status ENUM('not_configured', 'synced', 'failed') NOT NULL DEFAULT 'not_configured',
  ADD COLUMN google_form_response_id VARCHAR(255) NULL,
  ADD COLUMN google_form_sync_error VARCHAR(500) NULL;

UPDATE sponsorship_applications AS applications
INNER JOIN users ON users.id = applications.sponsor_id
LEFT JOIN sponsor_profiles AS profiles ON profiles.user_id = applications.sponsor_id
SET applications.company_name = COALESCE(profiles.company_name, 'Sponsor'),
    applications.representative_name = COALESCE(profiles.representative_name, 'Sponsor'),
    applications.contact_email = users.email,
    applications.phone = profiles.phone;

ALTER TABLE sponsorship_applications
  MODIFY COLUMN company_name VARCHAR(255) NOT NULL,
  MODIFY COLUMN representative_name VARCHAR(255) NOT NULL,
  MODIFY COLUMN contact_email VARCHAR(255) NOT NULL;

ALTER TABLE calendar_events
  ADD COLUMN application_id BIGINT UNSIGNED NULL AFTER category,
  ADD KEY idx_calendar_application (application_id),
  ADD CONSTRAINT fk_calendar_event_application
    FOREIGN KEY (application_id) REFERENCES sponsorship_applications(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  notification_type VARCHAR(50) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  related_application_id BIGINT UNSIGNED NULL,
  related_calendar_event_id BIGINT UNSIGNED NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user_created (user_id, created_at),
  KEY idx_notifications_user_read (user_id, read_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_application FOREIGN KEY (related_application_id) REFERENCES sponsorship_applications(id) ON DELETE SET NULL,
  CONSTRAINT fk_notifications_calendar_event FOREIGN KEY (related_calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL
);
