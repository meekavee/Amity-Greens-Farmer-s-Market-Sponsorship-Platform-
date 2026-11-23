ALTER TABLE budget_transactions
  DROP COLUMN transaction_type,
  ADD COLUMN approval_status ENUM('planned', 'approved') NOT NULL DEFAULT 'planned' AFTER created_by_user_id,
  ADD COLUMN calendar_event_id BIGINT UNSIGNED NULL AFTER transaction_date,
  ADD UNIQUE KEY uq_budget_transaction_calendar_event (calendar_event_id),
  ADD CONSTRAINT fk_budget_transaction_calendar_event
    FOREIGN KEY (calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL;

INSERT INTO budget_transactions
  (created_by_user_id, approval_status, category, amount, description, transaction_date, calendar_event_id)
SELECT events.created_by_user_id,
       'planned',
       COALESCE(NULLIF(events.category, ''), 'Uncategorized'),
       CAST(REPLACE(REPLACE(events.location, '₱', ''), ',', '') AS DECIMAL(12, 2)),
       events.summary,
       DATE(events.starts_at),
       events.id
FROM calendar_events AS events
WHERE TIME(events.starts_at) = '00:00:00'
  AND TIME(events.ends_at) = '00:00:00'
  AND events.location IS NOT NULL
  AND REGEXP_REPLACE(REPLACE(REPLACE(events.location, '₱', ''), ',', ''), '[[:space:]]', '')
      REGEXP '^[0-9]+(\\.[0-9]{1,2})?$'
  AND NOT EXISTS (
    SELECT 1
    FROM budget_transactions AS transactions
    WHERE transactions.calendar_event_id = events.id
  );

INSERT INTO calendar_events
  (created_by_user_id, google_event_id, summary, description, location, category, starts_at, ends_at)
SELECT transactions.created_by_user_id,
       CONCAT('__budget_sync__', transactions.id),
       transactions.description,
       'Imported budget plan',
       CAST(transactions.amount AS CHAR),
       transactions.category,
       CONCAT(transactions.transaction_date, ' 00:00:00'),
       DATE_ADD(CONCAT(transactions.transaction_date, ' 00:00:00'), INTERVAL 1 DAY)
FROM budget_transactions AS transactions
WHERE transactions.calendar_event_id IS NULL;

UPDATE budget_transactions AS transactions
JOIN calendar_events AS events
  ON events.google_event_id = CONCAT('__budget_sync__', transactions.id)
SET transactions.calendar_event_id = events.id;

UPDATE calendar_events
SET google_event_id = NULL
WHERE LEFT(google_event_id, 15) = '__budget_sync__';
