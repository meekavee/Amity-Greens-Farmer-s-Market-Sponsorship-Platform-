ALTER TABLE budget_transactions
  ADD COLUMN sponsor_name VARCHAR(255) NOT NULL DEFAULT '' AFTER approval_status;

UPDATE budget_transactions AS transactions
JOIN calendar_events AS events ON events.id = transactions.calendar_event_id
SET transactions.sponsor_name = events.summary
WHERE transactions.sponsor_name = '';

UPDATE budget_transactions
SET description = ''
WHERE description = sponsor_name;
