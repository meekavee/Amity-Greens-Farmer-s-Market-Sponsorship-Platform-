ALTER TABLE calendar_events
  ADD COLUMN availability_application_id BIGINT UNSIGNED NULL AFTER application_id,
  ADD KEY idx_calendar_availability_application (availability_application_id),
  ADD CONSTRAINT fk_calendar_availability_application
    FOREIGN KEY (availability_application_id)
    REFERENCES sponsorship_applications(id) ON DELETE CASCADE;
