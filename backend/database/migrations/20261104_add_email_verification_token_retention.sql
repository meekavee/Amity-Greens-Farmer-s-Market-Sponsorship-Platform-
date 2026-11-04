ALTER TABLE email_verification_tokens
  ADD KEY idx_email_verification_created_at (created_at);
