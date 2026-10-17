CREATE TABLE IF NOT EXISTS application_schedule_options (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  application_id BIGINT UNSIGNED NOT NULL,
  organizer_id BIGINT UNSIGNED NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  selected_at TIMESTAMP NULL,
  calendar_event_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_application_schedule_option (application_id, starts_at),
  KEY idx_application_schedule_options_application (application_id, starts_at),
  CONSTRAINT fk_application_schedule_options_application FOREIGN KEY (application_id) REFERENCES sponsorship_applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_application_schedule_options_organizer FOREIGN KEY (organizer_id) REFERENCES users(id),
  CONSTRAINT fk_application_schedule_options_calendar_event FOREIGN KEY (calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL
);
