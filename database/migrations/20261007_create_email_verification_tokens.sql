CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_email_verification_token_hash (token_hash),
  KEY idx_email_verification_user (user_id),
  CONSTRAINT fk_email_verification_tokens_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT INTO email_verification_tokens (user_id, token_hash, expires_at, used_at, created_at)
SELECT legacy.user_id, legacy.token_hash, legacy.expires_at, legacy.used_at, legacy.created_at
FROM email_verification AS legacy
WHERE NOT EXISTS (
  SELECT 1
  FROM email_verification_tokens AS tokens
  WHERE tokens.token_hash = legacy.token_hash
);
