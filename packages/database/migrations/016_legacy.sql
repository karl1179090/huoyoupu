-- Historical facts are never replayed through sales, stock or cash posting.
CREATE TABLE legacy_documents (
  id uuid PRIMARY KEY,
  batch_id uuid,
  source text NOT NULL CHECK (length(btrim(source))>0),
  kind text NOT NULL CHECK (kind IN ('sale','purchase','sale_return','purchase_return','receipt','payment',
    'other_in','other_out','assembly','transfer','adjustment','stock','customer_balance','supplier_balance')),
  original_no text NOT NULL CHECK (length(btrim(original_no))>0),
  business_date date NOT NULL,
  occurred_at timestamptz CHECK ((occurred_at AT TIME ZONE 'Asia/Shanghai')::date=business_date),
  customer_id uuid REFERENCES customers(id),
  supplier_id uuid REFERENCES suppliers(id),
  warehouse_id uuid REFERENCES warehouses(id),
  party_name text NOT NULL DEFAULT '',
  amount numeric(20,2),
  original_status text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence)='object'),
  UNIQUE(source,kind,original_no),
  CHECK (customer_id IS NULL OR supplier_id IS NULL),
  CHECK (kind NOT IN ('sale','purchase') OR amount>=0),
  CHECK (kind NOT IN ('sale_return','purchase_return') OR amount<=0)
);
CREATE INDEX legacy_document_timeline ON legacy_documents(business_date DESC,id DESC);
CREATE INDEX legacy_document_customer ON legacy_documents(customer_id,kind,business_date DESC);
CREATE INDEX legacy_document_supplier ON legacy_documents(supplier_id,kind,business_date DESC);
CREATE TABLE legacy_lines (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES legacy_documents(id),
  position integer NOT NULL CHECK (position>0),
  product_id uuid REFERENCES products(id),
  unit_id uuid,
  warehouse_id uuid REFERENCES warehouses(id),
  product_name text NOT NULL DEFAULT '',
  specification text NOT NULL DEFAULT '',
  unit_name text NOT NULL DEFAULT '',
  quantity_text text NOT NULL DEFAULT '',
  quantity_base bigint CHECK (quantity_base BETWEEN -9007199254740991 AND 9007199254740991),
  multiplier_base bigint CHECK (multiplier_base BETWEEN 1 AND 9007199254740991),
  unit_price numeric(20,6),
  amount numeric(20,2),
  verified boolean NOT NULL DEFAULT false,
  returned_quantity_base bigint NOT NULL DEFAULT 0 CHECK (returned_quantity_base>=0 AND (returned_quantity_base=0 OR (quantity_base IS NOT NULL AND returned_quantity_base<=quantity_base))),
  returned_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (returned_amount>=0 AND (returned_amount=0 OR (amount IS NOT NULL AND returned_amount<=amount))),
  evidence jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence)='object'),
  UNIQUE(document_id,position),
  FOREIGN KEY (unit_id,product_id) REFERENCES product_units(id,product_id),
  CHECK (unit_id IS NULL OR product_id IS NOT NULL),
  CHECK (NOT verified OR (unit_id IS NOT NULL AND quantity_base IS NOT NULL AND multiplier_base IS NOT NULL))
);
CREATE INDEX legacy_lines_product ON legacy_lines(product_id,document_id);
CREATE TRIGGER legacy_documents_immutable BEFORE UPDATE OR DELETE ON legacy_documents
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER legacy_lines_immutable BEFORE UPDATE OR DELETE ON legacy_lines
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

ALTER TABLE print_jobs ALTER COLUMN order_id DROP NOT NULL, ALTER COLUMN order_revision_id DROP NOT NULL,
  ADD COLUMN legacy_document_id uuid REFERENCES legacy_documents(id),
  ADD CONSTRAINT print_jobs_exact_target CHECK (
    (legacy_document_id IS NULL AND order_id IS NOT NULL AND order_revision_id IS NOT NULL)
    OR (legacy_document_id IS NOT NULL AND order_id IS NULL AND order_revision_id IS NULL AND batch_id IS NULL)
  );
CREATE INDEX print_jobs_legacy ON print_jobs(legacy_document_id,requested_at DESC,id DESC)
  WHERE legacy_document_id IS NOT NULL;

CREATE TABLE legacy_coverage (
  source text NOT NULL CHECK (length(btrim(source))>0),
  batch_id uuid NOT NULL,
  covered_from timestamptz NOT NULL,
  covered_until timestamptz NOT NULL,
  cutover_at timestamptz NOT NULL,
  PRIMARY KEY (source,batch_id,covered_from),
  CHECK (covered_from < covered_until AND covered_until <= cutover_at)
);
CREATE TRIGGER legacy_coverage_immutable BEFORE UPDATE OR DELETE ON legacy_coverage
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE TABLE legacy_line_reviews (
  line_id uuid NOT NULL REFERENCES legacy_lines(id),
  version integer NOT NULL CHECK (version > 0),
  verified boolean NOT NULL,
  returned_quantity_base bigint NOT NULL CHECK (returned_quantity_base>=0),
  returned_amount numeric(20,2) NOT NULL CHECK (returned_amount>=0),
  reason text NOT NULL CHECK (length(btrim(reason))>0),
  actor_id uuid NOT NULL REFERENCES users(id),
  operation_id uuid UNIQUE NOT NULL REFERENCES business_operations(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(line_id,version)
);
CREATE TRIGGER legacy_line_reviews_immutable BEFORE UPDATE OR DELETE ON legacy_line_reviews
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE VIEW verified_legacy_lines AS
 SELECT l.id,l.document_id,l.position,l.product_id,l.unit_id,l.warehouse_id,l.product_name,l.specification,
        l.unit_name,l.quantity_text,l.quantity_base,l.multiplier_base,l.unit_price,l.amount,l.evidence,
        COALESCE(r.verified,l.verified) AS verified,
        COALESCE(r.returned_quantity_base,l.returned_quantity_base) AS returned_quantity_base,
        COALESCE(r.returned_amount,l.returned_amount) AS returned_amount,
        COALESCE(r.version,0) AS review_version
 FROM legacy_lines l LEFT JOIN LATERAL (
   SELECT * FROM legacy_line_reviews WHERE line_id=l.id ORDER BY version DESC LIMIT 1
 ) r ON true;

CREATE TABLE legacy_document_links (
  document_id uuid NOT NULL REFERENCES legacy_documents(id),
  related_id uuid NOT NULL REFERENCES legacy_documents(id),
  verified boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason))>0),
  PRIMARY KEY (document_id,related_id),
  CHECK (document_id<>related_id)
);
CREATE TRIGGER legacy_document_links_immutable BEFORE UPDATE OR DELETE ON legacy_document_links
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
