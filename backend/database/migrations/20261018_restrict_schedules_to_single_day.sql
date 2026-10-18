-- OBSOLETE: Do not apply. This migration permanently shortens multi-day
-- schedules and is incompatible with the current multi-day scheduling behavior.

UPDATE calendar_events AS events
INNER JOIN budget_transactions AS transactions
  ON transactions.calendar_event_id = events.id
SET events.ends_at = DATE_ADD(DATE(events.starts_at), INTERVAL 1 DAY)
WHERE events.ends_at <> DATE_ADD(DATE(events.starts_at), INTERVAL 1 DAY);

UPDATE calendar_events AS events
LEFT JOIN budget_transactions AS transactions
  ON transactions.calendar_event_id = events.id
SET events.ends_at = CASE
  WHEN TIME(events.ends_at) > TIME(events.starts_at)
    THEN TIMESTAMP(DATE(events.starts_at), TIME(events.ends_at))
  WHEN TIME(events.starts_at) <= '22:59:59'
    THEN DATE_ADD(events.starts_at, INTERVAL 1 HOUR)
  ELSE TIMESTAMP(DATE(events.starts_at), '23:59:59')
END
WHERE transactions.id IS NULL
  AND DATE(events.ends_at) <> DATE(events.starts_at);
