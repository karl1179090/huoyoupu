import type {PoolClient} from 'pg';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import type {Actor} from '../../lib/security.js';
import {AppError} from '../../lib/errors.js';

export interface PrintJobRow {
  id: string;
  order_id: string;
  order_revision_id: string;
  template_version_id: string;
  status: SchemaValue<'PrintJob'>['status'];
  operator_id: string;
  requested_at: Date;
  user_note: string;
  batch_id: string | null;
  batch_position: number | null;
}

export function jobFromRow(row: PrintJobRow): SchemaValue<'PrintJob'> {
  return parseSchema('PrintJob', {
    id: row.id, orderId: row.order_id, orderRevisionId: row.order_revision_id,
    templateVersionId: row.template_version_id, status: row.status, operatorId: row.operator_id,
    requestedAt: row.requested_at.toISOString(), note: row.user_note,
    ...(row.batch_id ? {batchId: row.batch_id, batchPosition: row.batch_position} : {}),
  });
}

export async function getPrintBatch(
  sql: Pick<PoolClient, 'query'>, batchId: string, actor: Actor,
): Promise<SchemaValue<'PrintBatch'>> {
  // One snapshot preserves the original order and the latest results, including pending jobs.
  const {rows} = await sql.query<PrintJobRow & {batch_requested_at: Date}>(`
    SELECT j.*, b.requested_at AS batch_requested_at
    FROM print_batches b JOIN print_jobs j ON j.batch_id=b.id
    WHERE b.id=$1 ORDER BY j.batch_position`, [batchId]);
  const first = rows[0];
  if (!first) throw new AppError('NOT_FOUND', 404, '打印批次不存在');
  // The composite foreign key pins every job to the same operator and template as the batch.
  if (actor.role !== 'admin' && first.operator_id !== actor.id) {
    throw new AppError('FORBIDDEN', 403, '只能恢复本人发起的打印批次');
  }
  return parseSchema('PrintBatch', {
    id: first.batch_id, operatorId: first.operator_id, templateVersionId: first.template_version_id,
    requestedAt: first.batch_requested_at.toISOString(), jobs: rows.map(jobFromRow),
  });
}
