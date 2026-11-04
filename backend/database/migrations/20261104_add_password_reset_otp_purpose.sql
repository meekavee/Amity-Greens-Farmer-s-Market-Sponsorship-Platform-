ALTER TABLE email_verification_tokens
  ADD COLUMN purpose ENUM('email_verification', 'password_reset')
    NOT NULL DEFAULT 'email_verification' AFTER token_hash,
  ADD KEY idx_email_verification_purpose (user_id, purpose, used_at);
