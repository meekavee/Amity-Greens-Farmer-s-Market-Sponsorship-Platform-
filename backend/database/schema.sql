CREATE DATABASE IF NOT EXISTS amity_greens
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE amity_greens;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('sponsor', 'organizer') NOT NULL DEFAULT 'sponsor',
  profile_image_data MEDIUMBLOB NULL,
  profile_image_mime_type VARCHAR(100) NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_verification_created (email_verified, created_at)
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  purpose ENUM('email_verification', 'password_reset') NOT NULL DEFAULT 'email_verification',
  expires_at DATETIME NOT NULL,
  attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  locked_at DATETIME NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_email_verification_token_hash (token_hash),
  KEY idx_email_verification_user (user_id),
  KEY idx_email_verification_purpose (user_id, purpose, used_at),
  KEY idx_email_verification_created_at (created_at),
  CONSTRAINT fk_email_verification_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sponsor_profiles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  representative_name VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NULL,
  website VARCHAR(255) NULL,
  address TEXT NULL,
  logo_reference VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sponsor_profiles_user (user_id),
  CONSTRAINT fk_sponsor_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sponsorship_applications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sponsor_id BIGINT UNSIGNED NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  representative_name VARCHAR(255) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NULL,
  category VARCHAR(100) NOT NULL,
  details TEXT NOT NULL,
  proposed_amount DECIMAL(12, 2) NULL,
  budget_reference VARCHAR(500) NULL,
  budget_outline_mime_type VARCHAR(100) NULL,
  budget_outline_data MEDIUMBLOB NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  archived_at DATETIME NULL,
  archive_reason ENUM('pending_timeout', 'resolved_timeout') NULL,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_applications_sponsor (sponsor_id),
  KEY idx_applications_status (status),
  KEY idx_applications_submitted_at (submitted_at),
  KEY idx_applications_archived (archived_at),
  CONSTRAINT fk_applications_sponsor FOREIGN KEY (sponsor_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS application_status_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  application_id BIGINT UNSIGNED NOT NULL,
  changed_by_user_id BIGINT UNSIGNED NOT NULL,
  previous_status VARCHAR(30) NULL,
  new_status VARCHAR(30) NOT NULL,
  remarks TEXT NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_status_history_application (application_id),
  CONSTRAINT fk_status_history_application FOREIGN KEY (application_id) REFERENCES sponsorship_applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_status_history_user FOREIGN KEY (changed_by_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS google_calendar_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expiry_date BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_google_calendar_user (user_id),
  CONSTRAINT fk_google_calendar_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  google_event_id VARCHAR(255) NULL,
  summary VARCHAR(255) NOT NULL,
  description TEXT NULL,
  location VARCHAR(255) NULL,
  category VARCHAR(100) NULL,
  application_id BIGINT UNSIGNED NULL,
  availability_application_id BIGINT UNSIGNED NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_calendar_google_event (google_event_id),
  KEY idx_calendar_starts_at (starts_at),
  KEY idx_calendar_application (application_id),
  KEY idx_calendar_availability_application (availability_application_id),
  CONSTRAINT fk_calendar_event_application FOREIGN KEY (application_id) REFERENCES sponsorship_applications(id) ON DELETE SET NULL,
  CONSTRAINT fk_calendar_availability_application FOREIGN KEY (availability_application_id) REFERENCES sponsorship_applications(id) ON DELETE CASCADE,
  CONSTRAINT fk_calendar_event_user FOREIGN KEY (created_by_user_id) REFERENCES users(id)
);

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

CREATE TABLE IF NOT EXISTS budget_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  approval_status ENUM('planned', 'approved') NOT NULL DEFAULT 'planned',
  sponsor_name VARCHAR(255) NOT NULL,
  category VARCHAR(100) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  description VARCHAR(255) NOT NULL,
  transaction_date DATE NOT NULL,
  calendar_event_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_budget_transaction_calendar_event (calendar_event_id),
  KEY idx_budget_transactions_date (transaction_date, id),
  CONSTRAINT fk_budget_transaction_user FOREIGN KEY (created_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_budget_transaction_calendar_event FOREIGN KEY (calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL
);
