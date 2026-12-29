-- Do not use numeric(p,s): PostgreSQL would round before checking divisibility.
DROP VIEW inventory_receipt_data;
ALTER TABLE receipt_lines
  DROP CONSTRAINT receipt_lines_quantity_check,
  ALTER COLUMN quantity TYPE numeric,
  ADD CONSTRAINT receipt_lines_quantity_check CHECK (quantity > 0 AND quantity <= 9007199254740991 AND scale(quantity) <= 52);
-- The original receipt_lines quantity * multiplier_snapshot = quantity_base check remains in force.
ALTER TABLE revision_lines
  ALTER COLUMN input_quantity TYPE numeric,
  ADD CONSTRAINT revision_lines_exact_quantity CHECK (
    input_quantity IS NULL OR
    (input_quantity > 0 AND scale(input_quantity) <= 52 AND input_quantity * multiplier_snapshot = quantity_base)
  );

-- NULL denotes a return entered as an integer base quantity, including pre-upgrade records.
ALTER TABLE return_lines
  ADD COLUMN input_quantity numeric,
  ADD COLUMN input_unit_id uuid REFERENCES product_units(id),
  ADD COLUMN multiplier_snapshot bigint,
  ADD CONSTRAINT return_lines_exact_quantity CHECK (
    (input_quantity IS NULL AND input_unit_id IS NULL AND multiplier_snapshot IS NULL) OR
    (input_quantity IS NOT NULL AND input_unit_id IS NOT NULL AND multiplier_snapshot IS NOT NULL
      AND multiplier_snapshot BETWEEN 1 AND 9007199254740991 AND input_quantity > 0
      AND scale(input_quantity) <= 52 AND input_quantity * multiplier_snapshot = quantity_base)
  );

-- JSON numbers are safe only for integer counts. Fractional counts must survive the pg JSON parser.
CREATE FUNCTION package_quantity_json(q numeric) RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN trunc(q) = q THEN to_jsonb(q::bigint) ELSE to_jsonb(trim_scale(q)::text) END;
$$;

CREATE VIEW inventory_receipt_data AS SELECT r.id,
 jsonb_build_object('id',r.id,'receiptNo',r.receipt_no,'kind',r.kind,'warehouseId',r.warehouse_id,
 'receivedAt',r.received_at,'recordedAt',r.recorded_at,'supplierReference',r.supplier_reference,
 'lines',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l.id,'productId',l.product_id,'unitId',l.unit_id,
   'quantity',package_quantity_json(l.quantity),'multiplierBase',l.multiplier_snapshot,'quantityBase',l.quantity_base,
   'unitCost',l.input_unit_cost::text,'costAmount',l.cost_amount::text,'batchId',b.id) ORDER BY l.id)
 FROM receipt_lines l JOIN inventory_batches b ON b.receipt_line_id=l.id WHERE l.receipt_id=r.id),'[]'::jsonb)) AS data FROM receipts r;
