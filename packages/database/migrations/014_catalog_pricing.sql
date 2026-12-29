ALTER TABLE products ADD COLUMN category varchar(100) NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN price_tier text NOT NULL DEFAULT 'retail'
  CHECK (price_tier IN ('retail','wholesale','key_account'));
ALTER TABLE product_units
  ADD COLUMN default_sale_price_set boolean NOT NULL DEFAULT true,
  ADD COLUMN wholesale_price numeric(20,6) CHECK (wholesale_price >= 0),
  ADD COLUMN key_account_price numeric(20,6) CHECK (key_account_price >= 0),
  ADD CHECK (default_sale_price_set OR default_sale_price = 0);

-- Candidates are evidence only. A mapping is usable once its exact unit is reviewed.
CREATE TABLE packaging_candidates (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  source varchar(200) NOT NULL CHECK (btrim(source)<>''),
  specification varchar(200) NOT NULL,
  unit_name varchar(30) NOT NULL CHECK (btrim(unit_name)<>''),
  affected_rows text[] NOT NULL,
  product_version bigint NOT NULL CHECK (product_version>0),
  suggested_multiplier bigint CHECK (suggested_multiplier BETWEEN 1 AND 9007199254740991),
  unit_id uuid,
  unit_version bigint,
  multiplier_base bigint,
  version bigint NOT NULL DEFAULT 1 CHECK (version>0),
  FOREIGN KEY (unit_id,product_id) REFERENCES product_units(id,product_id),
  CHECK ((unit_id IS NULL AND unit_version IS NULL AND multiplier_base IS NULL)
      OR (unit_id IS NOT NULL AND unit_version IS NOT NULL AND multiplier_base IS NOT NULL)),
  UNIQUE(product_id,source,specification,unit_name,product_version)
);

CREATE OR REPLACE VIEW catalog_units AS SELECT u.id, u.product_id,
  jsonb_build_object('id', u.id, 'productId', u.product_id, 'name', u.name,
    'multiplierBase', u.multiplier_base, 'defaultSalePrice', u.default_sale_price::text,
    'wholesalePrice', u.wholesale_price::text, 'keyAccountPrice', u.key_account_price::text,
    'defaultSalePriceSet', u.default_sale_price_set, 'defaultReceiptCost', u.default_receipt_cost::text, 'active', u.active, 'version', u.version) AS data
FROM product_units u;

CREATE OR REPLACE VIEW catalog_products AS SELECT p.id,
  jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'specification', p.specification,
    'category', p.category, 'brand', p.brand, 'generatedMnemonicCode', p.generated_mnemonic,
    'mnemonicCodeOverride', p.mnemonic_override, 'mnemonicCode', p.effective_mnemonic,
    'baseUnitId', p.base_unit_id, 'active', p.active, 'version', p.version,
    'units', COALESCE((SELECT jsonb_agg(u.data ORDER BY u.id) FROM catalog_units u WHERE u.product_id=p.id), '[]'::jsonb),
    'barcodes', COALESCE((SELECT jsonb_agg(jsonb_build_object('value', b.barcode_value, 'unitId', b.unit_id) ORDER BY b.barcode_value)
      FROM product_barcodes b WHERE b.product_id=p.id), '[]'::jsonb)) AS data
FROM products p;

CREATE OR REPLACE VIEW catalog_customers AS SELECT c.id,
  jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'contactName', c.contact_name, 'phone', c.phone,
    'priceTier', c.price_tier, 'notes', c.notes, 'active', c.active, 'version', c.version,
    'addresses', COALESCE((SELECT jsonb_agg(a.data ORDER BY a.id) FROM catalog_addresses a WHERE a.customer_id=c.id), '[]'::jsonb)) AS data
FROM customers c;
