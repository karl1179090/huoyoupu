-- Existing result snapshots remain readable without inferred coverage.
ALTER TABLE report_runs DROP CONSTRAINT report_runs_kind_check,
  ADD CONSTRAINT report_runs_kind_check CHECK (kind IN (
    'sales_summary','customer_product_comparison','inventory','customer_balances','cash_flow','inventory_loss',
    'purchase_summary','sales_ranking','price_trend','inventory_movements','supplier_cash_flow')),
  ADD COLUMN coverage jsonb CHECK (jsonb_typeof(coverage)='object');
ALTER TABLE legacy_documents ADD COLUMN recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp();
CREATE INDEX legacy_report_period ON legacy_documents
  (kind, (COALESCE(occurred_at, business_date::timestamp AT TIME ZONE 'Asia/Shanghai')));
