INSERT INTO google_calendar_tokens (user_id, access_token, refresh_token, expiry_date, created_at, updated_at)
SELECT legacy.user_id, legacy.access_token, legacy.refresh_token, legacy.expiry_date, legacy.created_at, legacy.updated_at
FROM google_calendar AS legacy
WHERE NOT EXISTS (
  SELECT 1
  FROM google_calendar_tokens AS tokens
  WHERE tokens.user_id = legacy.user_id
);
