-- 005 did not name its balance check. Locate that check only, leaving the
-- period and non-negative activity checks in place.
DO $$
DECLARE balance_check name;
BEGIN
  SELECT c.conname INTO STRICT balance_check
  FROM pg_constraint c JOIN pg_attribute a
    ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
  WHERE c.conrelid='statement_snapshots'::regclass AND c.contype='c'
    AND a.attname='closing_balance';
  EXECUTE format('ALTER TABLE statement_snapshots DROP CONSTRAINT %I',balance_check);
END $$;

-- Older snapshots folded differences into opening_balance. Only snapshots
-- carrying the new coverage flag apply a separate period reconciliation.
ALTER TABLE statement_snapshots ADD CONSTRAINT statement_balance_check CHECK (
  closing_balance=opening_balance+sales_amount-return_amount-receipt_amount+refund_amount+
    CASE WHEN query_snapshot->'cutover' ? 'historyGaps'
      THEN (query_snapshot#>>'{cutover,reconciliationDifference}')::numeric
      ELSE 0 END
  IS TRUE
);
