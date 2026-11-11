ALTER TABLE users
  ADD KEY idx_users_verification_created (email_verified, created_at);
