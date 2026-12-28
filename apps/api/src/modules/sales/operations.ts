import {validateSchema, type OperationRequest, type SchemaValue} from '@huoyoupu/contracts';
import {fail, timestamp, type Sql} from './model.js';

function cursorId(orderId: string, cursor?: string): string | null {
  if (!cursor) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (Array.isArray(value) && value.length === 2 &&
        value[0] === 'operations:' + orderId && validateSchema('Id', value[1])) return value[1];
  } catch { /* report invalid encoding and scope as the same request error */ }
  return fail('INVALID_REQUEST', '订单操作记录游标无效', 400);
}

type OperationRow = Omit<SchemaValue<'OrderOperation'>, 'recordedAt'> & {recordedAt: Date};

export async function listOrderOperations(
  sql: Sql, orderId: string, options: OperationRequest<'listOrderOperations'>['query'] = {}
): Promise<SchemaValue<'OrderOperationPage'>> {
  const limit = options.limit ?? 50;
  const after = cursorId(orderId, options.cursor);
  const order = await sql.query('SELECT id FROM sales_orders WHERE id=$1', [orderId]);
  if (!order.rowCount) fail('NOT_FOUND', '订单不存在', 404);

  // Delivery changes have no commercial revision. Link those by their audit entity.
  // A receipt can settle several orders and each order may have several allocations.
  const {rows} = await sql.query<OperationRow>(`
    WITH returns AS (SELECT id, operation_id FROM sales_returns WHERE order_id=$1),
    refunds AS (SELECT c.operation_id, c.reversed_by_id
                FROM cash_events c JOIN returns r ON r.id=c.related_return_id),
    jobs AS (SELECT id, operation_id FROM print_jobs WHERE order_id=$1),
    linked(operation_id) AS (
      SELECT operation_id FROM order_revisions WHERE order_id=$1
      UNION SELECT void_operation_id FROM sales_orders WHERE id=$1
      UNION SELECT operation_id FROM audit_events WHERE entity_type='setDeliveryStatus' AND entity_id=$1
      UNION SELECT operation_id FROM returns
      UNION SELECT s.operation_id FROM restock_events s JOIN returns r ON r.id=s.return_id
      UNION SELECT operation_id FROM settlement_allocations WHERE target_order_id=$1
      UNION SELECT operation_id FROM refunds
      UNION SELECT cr.operation_id FROM cash_reversals cr JOIN refunds f ON f.reversed_by_id=cr.id
      UNION SELECT operation_id FROM jobs
      UNION SELECT e.operation_id FROM print_job_status_events e JOIN jobs j ON j.id=e.job_id
    ), history AS (
      SELECT op.id, op.kind AS action, op.actor_id AS "actorId", u.login_name AS "actorName",
             op.created_at AS "recordedAt"
      FROM linked l JOIN business_operations op ON op.id=l.operation_id
      JOIN users u ON u.id=op.actor_id
    )
    SELECT * FROM history
    WHERE $2::uuid IS NULL OR ("recordedAt",id) < (SELECT "recordedAt",id FROM history WHERE id=$2)
    ORDER BY "recordedAt" DESC, id DESC LIMIT $3`, [orderId, after, limit + 1]);
  const items = rows.slice(0, limit).map(row => ({...row, recordedAt: timestamp(row.recordedAt)}));
  return {
    items, asOf: new Date().toISOString(),
    nextCursor: rows.length > limit
      ? Buffer.from(JSON.stringify(['operations:' + orderId, items.at(-1)!.id])).toString('base64url')
      : null
  };
}
