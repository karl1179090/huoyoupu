CREATE TABLE import_batches (
  id uuid PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('products', 'salesOrders', 'archivedBills')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committed', 'failed')),
  issues jsonb NOT NULL CHECK (jsonb_typeof(issues) = 'array'),
  source text NOT NULL CHECK (btrim(source) <> ''),
  file_digest text NOT NULL CHECK (file_digest ~ '^[a-f0-9]{64}$'),
  sheet_name text NOT NULL,
  file_name text NOT NULL CHECK (length(btrim(file_name)) > 0),
  format text NOT NULL CHECK (format IN ('csv', 'xlsx')),
  actor_user_id uuid NOT NULL REFERENCES users(id),
  default_warehouse_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  committed_at timestamptz,
  UNIQUE (id, mode),
  CHECK (default_warehouse_id IS NULL OR mode = 'salesOrders'),
  CHECK ((status = 'committed') = (committed_at IS NOT NULL))
);

CREATE TABLE archived_bills (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES import_batches(id),
  original_number text,
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) > 0),
  bill_date date NOT NULL CHECK (isfinite(bill_date)),
  total_amount numeric(20,2) NOT NULL CHECK (total_amount >= 0),
  remark text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, batch_id)
);
CREATE INDEX archived_bills_bill_date_id ON archived_bills (bill_date DESC, id DESC);
CREATE INDEX archived_bills_batch_id ON archived_bills (batch_id);

CREATE TABLE archived_bill_lines (
  id uuid PRIMARY KEY,
  archived_bill_id uuid NOT NULL REFERENCES archived_bills(id),
  source_row integer NOT NULL CHECK (source_row >= 2),
  product_name text,
  unit text,
  quantity numeric,
  unit_price numeric,
  line_amount numeric,
  UNIQUE (archived_bill_id, source_row),
  CHECK (num_nonnulls(product_name, unit, quantity, unit_price, line_amount) > 0)
);

CREATE TABLE import_entries (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL,
  mode text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal > 0),
  source_rows integer[] NOT NULL CHECK (
    cardinality(source_rows) > 0 AND 2 <= ALL (source_rows) AND array_position(source_rows, NULL) IS NULL
  ),
  group_key text,
  source_key text NOT NULL,
  raw_rows jsonb NOT NULL CHECK (jsonb_typeof(raw_rows)='array'),
  order_version integer,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committed', 'failed')),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  issues jsonb NOT NULL CHECK (jsonb_typeof(issues) = 'array'),
  last_error jsonb CHECK (jsonb_typeof(last_error) = 'object'),
  product_id uuid UNIQUE REFERENCES products(id),
  sales_order_id uuid UNIQUE REFERENCES sales_orders(id),
  archived_bill_id uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  committed_at timestamptz,
  FOREIGN KEY (batch_id, mode) REFERENCES import_batches(id, mode),
  FOREIGN KEY (archived_bill_id, batch_id) REFERENCES archived_bills(id, batch_id),
  UNIQUE (batch_id, ordinal),
  UNIQUE (batch_id, group_key),
  CHECK (product_id IS NULL OR mode = 'products'),
  CHECK (sales_order_id IS NULL OR mode = 'salesOrders'),
  CHECK (archived_bill_id IS NULL OR mode = 'archivedBills'),
  CHECK (num_nonnulls(product_id, sales_order_id, archived_bill_id) = CASE WHEN status = 'committed' THEN 1 ELSE 0 END),
  CHECK ((status = 'committed') = (committed_at IS NOT NULL)),
  CHECK (status = 'failed' OR last_error IS NULL)
);

CREATE FUNCTION protect_committed_import_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Committed import entries are immutable' USING ERRCODE = '23514';
END
$$;
CREATE TRIGGER import_entries_committed_immutable
  BEFORE UPDATE OR DELETE ON import_entries
  FOR EACH ROW WHEN (OLD.status = 'committed') EXECUTE FUNCTION protect_committed_import_entry();

CREATE INDEX import_batches_created ON import_batches(created_at DESC,id DESC);
CREATE INDEX import_batches_digest ON import_batches(mode,source,file_digest);
CREATE UNIQUE INDEX import_source_committed ON import_entries(source_key) WHERE status='committed';
