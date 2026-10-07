ALTER TABLE budget_transactions
  ADD COLUMN category VARCHAR(100) NOT NULL DEFAULT 'Uncategorized' AFTER transaction_type;
