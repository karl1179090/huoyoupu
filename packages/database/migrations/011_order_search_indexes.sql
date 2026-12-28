-- Include drafts in the same range as confirmed and voided sales.
CREATE INDEX sales_orders_business_time ON sales_orders (COALESCE(confirmed_at, created_at) DESC, id DESC);
CREATE INDEX revision_lines_warehouse_revision ON revision_lines (warehouse_id, revision_id);
CREATE INDEX print_events_last_confirmation ON print_job_status_events (job_id, recorded_at DESC)
  WHERE new_status = 'user_confirmed' AND old_status <> 'user_confirmed';
