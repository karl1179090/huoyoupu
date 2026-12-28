-- Historical catalogue and user values cannot be reconstructed from today's records.
ALTER TABLE order_revisions
  ADD COLUMN customer_phone_snapshot varchar(40),
  ADD COLUMN issuer_name_snapshot varchar(80);

ALTER TABLE revision_lines
  ADD COLUMN product_code_snapshot varchar(64),
  ADD CONSTRAINT revision_line_product_code_matches_snapshot
    CHECK (product_code_snapshot IS NOT DISTINCT FROM (snapshot->>'productCode'));
