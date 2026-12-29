CREATE TABLE suppliers (
  id uuid PRIMARY KEY,
  code varchar(64) NOT NULL CHECK (length(btrim(code))>0),
  name varchar(200) NOT NULL CHECK (length(btrim(name))>0),
  contact varchar(80) NOT NULL DEFAULT '',
  phone varchar(40) NOT NULL DEFAULT '',
  address varchar(500) NOT NULL DEFAULT '',
  note varchar(1000) NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  account_version bigint NOT NULL DEFAULT 1 CHECK (account_version BETWEEN 1 AND 9007199254740991)
);
CREATE UNIQUE INDEX suppliers_normalized_code ON suppliers(lower(btrim(code)));

CREATE TABLE purchases (
  id uuid PRIMARY KEY,
  purchase_no text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  status text NOT NULL CHECK (status IN ('draft','confirmed')),
  received_at timestamptz NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  payable numeric(20,2) NOT NULL CHECK (payable>=0),
  version bigint NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id)
);
CREATE INDEX purchases_lookup ON purchases(supplier_id,received_at DESC,id);
CREATE INDEX purchases_time ON purchases(received_at DESC,id);
CREATE TABLE purchase_revisions (
  purchase_id uuid NOT NULL REFERENCES purchases(id),
  version bigint NOT NULL,
  snapshot jsonb NOT NULL,
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id),
  PRIMARY KEY(purchase_id,version)
);
CREATE TRIGGER purchase_revisions_immutable BEFORE UPDATE OR DELETE ON purchase_revisions FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
ALTER TABLE receipts DROP CONSTRAINT receipts_operation_id_key;
ALTER TABLE receipts ADD UNIQUE(operation_id,warehouse_id);
ALTER TABLE receipts ADD COLUMN purchase_id uuid REFERENCES purchases(id);
ALTER TABLE receipts ADD UNIQUE(purchase_id,warehouse_id);
CREATE TABLE purchase_lines (
  id uuid PRIMARY KEY,
  purchase_id uuid NOT NULL REFERENCES purchases(id),
  position integer NOT NULL CHECK(position>0),
  product_id uuid NOT NULL REFERENCES products(id),
  unit_id uuid NOT NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  quantity_base bigint NOT NULL CHECK(quantity_base>0),
  unit_price numeric(20,6) NOT NULL CHECK(unit_price>=0),
  amount numeric(20,2) NOT NULL CHECK(amount>=0),
  batch_id uuid NOT NULL UNIQUE REFERENCES inventory_batches(id),
  returned_quantity_base bigint NOT NULL DEFAULT 0 CHECK(returned_quantity_base BETWEEN 0 AND quantity_base),
  returned_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK(returned_amount BETWEEN 0 AND amount),
  UNIQUE(purchase_id,position),
  FOREIGN KEY(unit_id,product_id) REFERENCES product_units(id,product_id),
  FOREIGN KEY(batch_id,product_id,warehouse_id) REFERENCES inventory_batches(id,product_id,warehouse_id)
);
CREATE INDEX purchase_price_lookup ON purchase_lines(product_id,unit_id,purchase_id) WHERE unit_price>0;
CREATE TABLE purchase_returns (
  id uuid PRIMARY KEY,
  return_no text NOT NULL UNIQUE,
  purchase_id uuid REFERENCES purchases(id),
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  returned_at timestamptz NOT NULL,
  amount numeric(20,2) NOT NULL CHECK(amount>=0),
  cost_amount numeric(20,2) NOT NULL CHECK(cost_amount>=0),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id)
);
CREATE INDEX purchase_returns_lookup ON purchase_returns(supplier_id,returned_at DESC,id);
CREATE TABLE purchase_return_lines (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES purchase_returns(id),
  purchase_line_id uuid REFERENCES purchase_lines(id),
  batch_id uuid NOT NULL REFERENCES inventory_batches(id),
  quantity_base bigint NOT NULL CHECK(quantity_base>0),
  amount numeric(20,2) NOT NULL CHECK(amount>=0),
  cost_amount numeric(20,2) NOT NULL CHECK(cost_amount>=0)
);
CREATE TRIGGER purchase_returns_immutable BEFORE UPDATE OR DELETE ON purchase_returns FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER purchase_return_lines_immutable BEFORE UPDATE OR DELETE ON purchase_return_lines FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- Positive entries consume credit, negative entries provide credit. Only allocations
-- (including signed releases) can match them. Neither side is rewritten.
CREATE TABLE supplier_openings (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL UNIQUE REFERENCES suppliers(id),
  amount numeric(20,2) NOT NULL,
  effective_at timestamptz NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason))>0),
  operation_id uuid NOT NULL REFERENCES business_operations(id)
);
CREATE TABLE supplier_entries (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  kind text NOT NULL CHECK (kind IN ('opening','purchase','return','payment','refund','reversal')),
  amount numeric(20,2) NOT NULL,
  document_id uuid,
  legacy_document_id uuid UNIQUE,
  reverses_id uuid UNIQUE,
  business_date date NOT NULL,
  effective_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  note text NOT NULL DEFAULT '',
  operation_id uuid NOT NULL REFERENCES business_operations(id),
  UNIQUE(id,supplier_id),
  FOREIGN KEY(reverses_id,supplier_id) REFERENCES supplier_entries(id,supplier_id),
  CHECK ((kind='reversal')=(reverses_id IS NOT NULL)),
  CHECK (legacy_document_id IS NULL OR kind='opening'),
  CHECK (effective_at<=recorded_at),
  CHECK (CASE kind WHEN 'purchase' THEN amount>=0 WHEN 'return' THEN amount<=0
    WHEN 'payment' THEN amount<0 WHEN 'refund' THEN amount>0 ELSE amount<>0 END)
);
CREATE INDEX supplier_entries_lookup ON supplier_entries(supplier_id,business_date,effective_at,id);
CREATE UNIQUE INDEX supplier_commercial_entries ON supplier_entries(kind,document_id) WHERE kind IN ('purchase','return');
CREATE TABLE supplier_allocations (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  source_id uuid NOT NULL,
  target_id uuid NOT NULL,
  amount numeric(20,2) NOT NULL CHECK(amount<>0),
  releases_id uuid,
  effective_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES business_operations(id),
  UNIQUE(id,supplier_id),
  FOREIGN KEY(source_id,supplier_id) REFERENCES supplier_entries(id,supplier_id),
  FOREIGN KEY(target_id,supplier_id) REFERENCES supplier_entries(id,supplier_id),
  FOREIGN KEY(releases_id,supplier_id) REFERENCES supplier_allocations(id,supplier_id),
  CHECK (source_id<>target_id AND (amount<0)=(releases_id IS NOT NULL))
);
CREATE INDEX supplier_allocations_lookup ON supplier_allocations(supplier_id,effective_at,id);
CREATE TABLE supplier_statements (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  month char(7) NOT NULL,
  version bigint NOT NULL CHECK(version>0),
  snapshot jsonb NOT NULL,
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id),
  UNIQUE (supplier_id,month,version)
);
CREATE TRIGGER supplier_entries_immutable BEFORE UPDATE OR DELETE ON supplier_entries FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER supplier_allocations_immutable BEFORE UPDATE OR DELETE ON supplier_allocations FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER supplier_openings_immutable BEFORE UPDATE OR DELETE ON supplier_openings FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER supplier_statements_immutable BEFORE UPDATE OR DELETE ON supplier_statements FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
