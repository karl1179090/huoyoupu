-- No default role. A DBA provisions each database independently before use.
CREATE TABLE legacy_migration_target (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK(purpose IN ('sandbox','live')),
  database_name text NOT NULL DEFAULT current_database()
);
CREATE TABLE legacy_migration_batches (
  id uuid PRIMARY KEY,
  source text NOT NULL UNIQUE,
  cutoff timestamptz NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  baseline text NOT NULL,
  watermark text NOT NULL,
  approval jsonb NOT NULL,
  report jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE legacy_migration_mapping (
  batch_id uuid NOT NULL REFERENCES legacy_migration_batches(id),
  kind text NOT NULL,
  source_key text NOT NULL,
  target_id uuid NOT NULL,
  evidence jsonb NOT NULL,
  PRIMARY KEY(batch_id,kind,source_key)
);
CREATE TRIGGER legacy_batches_immutable BEFORE UPDATE OR DELETE ON legacy_migration_batches
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER legacy_mapping_immutable BEFORE UPDATE OR DELETE ON legacy_migration_mapping
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
-- Installed within the publishing transaction and removed only after independent verification.
CREATE FUNCTION legacy_block_business_writes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '切换期间暂停写入' USING ERRCODE='55000';
END $$;
