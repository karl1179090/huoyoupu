CREATE TABLE print_batches (
  id uuid PRIMARY KEY,
  operation_id uuid NOT NULL UNIQUE REFERENCES business_operations(id),
  operator_id uuid NOT NULL REFERENCES users(id),
  template_version_id uuid NOT NULL REFERENCES print_template_versions(id),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT print_batches_job_owner UNIQUE (id, operation_id, operator_id, template_version_id)
);

-- Existing jobs remain standalone. Batched jobs share their batch's operation.
ALTER TABLE print_jobs
  DROP CONSTRAINT print_jobs_operation_id_key,
  ADD COLUMN batch_id uuid,
  ADD COLUMN batch_position smallint,
  ADD CONSTRAINT print_jobs_batch_position_check CHECK (
    (batch_id IS NULL) = (batch_position IS NULL)
    AND (batch_position IS NULL OR batch_position BETWEEN 1 AND 200)
  ),
  ADD CONSTRAINT print_jobs_batch_fk
    FOREIGN KEY (batch_id, operation_id, operator_id, template_version_id)
    REFERENCES print_batches (id, operation_id, operator_id, template_version_id);

CREATE UNIQUE INDEX print_jobs_single_operation ON print_jobs (operation_id) WHERE batch_id IS NULL;
CREATE UNIQUE INDEX print_jobs_batch_order ON print_jobs (batch_id, order_id) WHERE batch_id IS NOT NULL;
CREATE UNIQUE INDEX print_jobs_batch_position ON print_jobs (batch_id, batch_position) WHERE batch_id IS NOT NULL;
