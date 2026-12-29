-- The parent entry is the only accounting movement. Items describe its provenance.
ALTER TABLE opening_balances DROP CONSTRAINT opening_balances_amount_check,
  ADD COLUMN itemized boolean NOT NULL DEFAULT false,
  ADD CHECK (amount <> 0 OR itemized),
  ADD UNIQUE (id,customer_id);
CREATE UNIQUE INDEX customer_cutover ON opening_balances(customer_id) WHERE itemized;
CREATE TABLE customer_opening_items (
  id uuid PRIMARY KEY,
  opening_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  legacy_document_id uuid UNIQUE REFERENCES legacy_documents(id),
  business_date date NOT NULL,
  amount numeric(20,2) NOT NULL CHECK (amount <> 0),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  UNIQUE (id,customer_id),
  FOREIGN KEY(opening_id,customer_id) REFERENCES opening_balances(id,customer_id),
  CHECK (legacy_document_id IS NULL OR amount > 0)
);
-- Existing positive openings gain a target without replaying their ledger entry.
-- Existing negative openings keep their original ledger as their only funding source.
INSERT INTO customer_opening_items(id,opening_id,customer_id,business_date,amount,reason)
SELECT gen_random_uuid(),id,customer_id,(effective_at AT TIME ZONE 'Asia/Shanghai')::date,amount,
  COALESCE(NULLIF(btrim(reason),''),'原期初应收')
FROM opening_balances WHERE amount>0;
CREATE INDEX customer_opening_group ON customer_opening_items(opening_id);
CREATE INDEX customer_opening_by_account ON customer_opening_items(customer_id,business_date,id);
CREATE TRIGGER customer_opening_immutable BEFORE UPDATE OR DELETE ON customer_opening_items
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE FUNCTION validate_opening_group() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount <> COALESCE((SELECT sum(amount) FROM customer_opening_items WHERE opening_id=NEW.id),0) THEN
    RAISE EXCEPTION 'Opening details do not reconcile' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER opening_group_total AFTER INSERT ON opening_balances
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.itemized)
  EXECUTE FUNCTION validate_opening_group();

ALTER TABLE settlement_allocations DROP CONSTRAINT settlement_allocations_check,
  ADD COLUMN target_opening_item_id uuid,
  ADD COLUMN source_opening_item_id uuid,
  ADD FOREIGN KEY(target_opening_item_id,customer_id) REFERENCES customer_opening_items(id,customer_id),
  ADD FOREIGN KEY(source_opening_item_id,customer_id) REFERENCES customer_opening_items(id,customer_id),
  ADD CHECK (num_nonnulls(target_order_id,target_refund_id,target_opening_item_id)=1);
CREATE INDEX settlement_opening_target ON settlement_allocations(target_opening_item_id);
CREATE INDEX settlement_opening_source ON settlement_allocations(source_opening_item_id);

ALTER TABLE customer_ledger_entries DROP CONSTRAINT customer_ledger_entries_check,
  ADD CHECK (CASE WHEN source_type='independent_return' THEN category='return' AND order_id IS NULL
             ELSE (category IN ('sale','return')) = (order_id IS NOT NULL) END);
CREATE TABLE independent_returns (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id),
  legacy_line_id uuid REFERENCES legacy_lines(id),
  opening_item_id uuid,
  product_id uuid NOT NULL REFERENCES products(id),
  unit_id uuid NOT NULL,
  quantity_base bigint NOT NULL CHECK (quantity_base BETWEEN 1 AND 9007199254740991),
  unit_price numeric(20,6) NOT NULL CHECK (unit_price>=0),
  amount numeric(20,2) NOT NULL CHECK (amount>0),
  reason text NOT NULL CHECK (btrim(reason)<>''),
  verification text NOT NULL CHECK (btrim(verification)<>''),
  payment_evidence text UNIQUE,
  credit_limit numeric(20,2) NOT NULL CHECK (credit_limit BETWEEN 0 AND amount),
  ledger_entry_id uuid NOT NULL UNIQUE REFERENCES customer_ledger_entries(id),
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id),
  operator_id uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (unit_id,product_id) REFERENCES product_units(id,product_id),
  FOREIGN KEY (opening_item_id,customer_id) REFERENCES customer_opening_items(id,customer_id),
  CHECK (credit_limit = 0 OR nullif(btrim(payment_evidence),'') IS NOT NULL)
);
CREATE INDEX independent_return_line ON independent_returns(legacy_line_id);
CREATE INDEX independent_return_opening ON independent_returns(opening_item_id);
CREATE TRIGGER independent_returns_immutable BEFORE UPDATE OR DELETE ON independent_returns
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE TABLE independent_return_dispositions (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES independent_returns(id),
  quantity_base bigint NOT NULL CHECK (quantity_base BETWEEN 1 AND 9007199254740991),
  warehouse_id uuid REFERENCES warehouses(id),
  unit_cost numeric(20,6) CHECK (unit_cost>=0),
  reason text NOT NULL,
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id),
  operator_id uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((warehouse_id IS NULL)=(unit_cost IS NULL))
);
CREATE INDEX independent_dispositions_source ON independent_return_dispositions(return_id);
CREATE TRIGGER independent_dispositions_immutable BEFORE UPDATE OR DELETE ON independent_return_dispositions
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
ALTER TABLE inventory_batches DROP CONSTRAINT inventory_batches_source_kind_check,
  DROP CONSTRAINT inventory_batches_check,
  ADD COLUMN independent_disposition_id uuid UNIQUE REFERENCES independent_return_dispositions(id),
  ADD CHECK ((source_kind='receipt' AND receipt_line_id IS NOT NULL AND stocktake_line_id IS NULL AND independent_disposition_id IS NULL)
          OR (source_kind='stocktake_gain' AND stocktake_line_id IS NOT NULL AND receipt_line_id IS NULL AND independent_disposition_id IS NULL)
          OR (source_kind='independent_return' AND independent_disposition_id IS NOT NULL AND receipt_line_id IS NULL AND stocktake_line_id IS NULL));

-- Remaining capacity and version are derived from immutable facts. No duplicate balance to drift.
CREATE VIEW customer_opening_state AS
SELECT i.*, b.effective_at, b.ledger_entry_id, d.original_no, d.original_status,
  COALESCE(d.occurred_at,i.business_date::timestamp AT TIME ZONE 'Asia/Shanghai') AS business_at,
  r.return_amount, GREATEST(i.amount-r.return_amount-a.settled,0.00) AS outstanding,
  GREATEST(-i.amount-s.used,0.00) AS available,
  1+r.entries+a.entries+s.entries AS version
FROM customer_opening_items i JOIN opening_balances b ON b.id=i.opening_id
LEFT JOIN legacy_documents d ON d.id=i.legacy_document_id
CROSS JOIN LATERAL (SELECT COALESCE(sum(amount),0.00) AS return_amount,count(*) AS entries
  FROM independent_returns WHERE opening_item_id=i.id) r
CROSS JOIN LATERAL (SELECT COALESCE(sum(CASE WHEN kind='allocate' THEN amount ELSE -amount END),0.00) AS settled,count(*) AS entries
  FROM settlement_allocations WHERE target_opening_item_id=i.id) a
CROSS JOIN LATERAL (SELECT COALESCE(sum(CASE WHEN kind='allocate' THEN amount ELSE -amount END),0.00) AS used,count(*) AS entries
  FROM settlement_allocations WHERE source_opening_item_id=i.id) s;
