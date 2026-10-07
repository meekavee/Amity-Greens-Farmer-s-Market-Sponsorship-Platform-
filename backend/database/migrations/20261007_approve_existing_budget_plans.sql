UPDATE budget_transactions
SET approval_status = 'approved'
WHERE approval_status = 'planned';
