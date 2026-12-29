import {sumPackageQuantities} from '@huoyoupu/money';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {projectOrderResponse, type SchemaValue} from '@huoyoupu/contracts';
import {appendAudit} from '../../lib/audit.js';
import {AppError} from '../../lib/errors.js';
import type {OperationContext} from '../../lib/security.js';
import {getPrintBatch} from './recovery.js';
import {printSummaryFromRow, printSummarySql} from './state.js';
import {getCompany, getTemplateVersion} from './templates.js';

type Sql = Pick<PoolClient, 'query'>;
type Order = SchemaValue<'OrderPublic'>;
type OrderRef = Pick<Order, 'id' | 'orderNo' | 'status' | 'revisionId'>;

function uniqueIds(ids: string[]): string[] {
  const normalized = ids.map(id => id.toLowerCase());
  if (new Set(normalized).size !== ids.length) {
    throw new AppError('INVALID_REQUEST', 400, '同一订单不能在打印批次内重复出现');
  }
  return normalized;
}

async function batchTemplate(sql: Sql, versionId: string, lock: boolean) {
  // A newer default does not invalidate a preview of an immutable, explicitly selected version.
  const version = await getTemplateVersion(sql, versionId);
  const {rowCount} = await sql.query(
    'SELECT id FROM print_templates WHERE id=$1 AND active' + (lock ? ' FOR SHARE' : ''), [version.templateId]);
  if (!rowCount) throw new AppError('PRINT_LAYOUT_INVALID', 422, '打印模板已停用，请重新选择');
  return version;
}

function conflict(orders: OrderRef[], message: string, code = 'ORDER_STATE_CONFLICT') {
  if (!orders.length) return;
  // Keep ApiError.message below 1000 characters and include every affected ID in details.
  let numbers = '';
  for (const {orderNo} of orders) {
    if (numbers.length + orderNo.length > 900) {
      numbers += `等 ${orders.length} 单`;
      break;
    }
    numbers += (numbers ? '、' : '') + orderNo;
  }
  throw new AppError(code, 409, `订单 ${numbers}${message}，请刷新预览`, {
    relatedIds: orders.map(order => order.id),
  });
}

function inRequestOrder<T extends OrderRef>(ids: string[], rows: T[]): T[] {
  const indexed = new Map(rows.map(row => [row.id, row]));
  const missing = ids.filter(id => !indexed.has(id));
  if (missing.length) throw new AppError('NOT_FOUND', 404, '所选订单不存在，请刷新', {relatedIds: missing});
  const ordered = ids.map(id => indexed.get(id)!);
  conflict(ordered.filter(row => row.status !== 'confirmed'), '尚未确认或已作废');
  return ordered;
}

type PreviewRow = Omit<Order, 'printSummary' | 'isCurrentRevision' | 'isDraftRevision' | 'confirmedAt' | 'deliveredAt' | 'createdAt' | 'updatedAt'>
  & Parameters<typeof printSummaryFromRow>[0]
  & {confirmedAt: Date | null; deliveredAt: Date | null; createdAt: Date; updatedAt: Date};

export async function previewPrintBatch(
  sql: Sql, input: SchemaValue<'PrintBatchPreviewInput'>,
): Promise<SchemaValue<'PrintBatchPreview'>> {
  const ids = uniqueIds(input.orderIds);
  const template = await batchTemplate(sql, input.templateVersionId, false);
  const company = await getCompany(sql);
  // Read all current snapshots in one query. Keep money as decimal strings, including the return sum.
  const {rows} = await sql.query<PreviewRow>(`
    SELECT o.id, o.order_no AS "orderNo", o.status, o.version::float8 AS version,
           r.id AS "revisionId", r.revision_no::float8 AS "revisionNo", r.customer_id AS "customerId",
           r.customer_phone_snapshot AS "customerPhone", r.issuer_name_snapshot AS "issuerName",
           r.address_snapshot AS "deliverySnapshot", o.confirmed_at AS "confirmedAt",
           o.delivery_status AS "deliveryStatus", o.delivered_at AS "deliveredAt",
           r.subtotal_amount AS "subtotalAmount", r.discount_amount AS "discountAmount",
           r.round_off_amount AS "roundOffAmount", r.total_amount AS "totalAmount", r.remark,
           o.created_at AS "createdAt", o.updated_at AS "updatedAt", detail.*,
           ps.status AS print_status, ps.confirmed_count, ps.last_confirmed_at, ps.last_attempt_status,
           ps.current_revision_print_status AS "currentRevisionPrintStatus"
    FROM sales_orders o JOIN order_revisions r ON r.id=o.current_revision_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(l.returned_net_amount), 0.00) AS "returnAmount",
             COALESCE(jsonb_agg(l.snapshot || jsonb_build_object(
               'productCode', l.product_code_snapshot, 'returnedQuantityBase', l.returned_quantity_base
             ) ORDER BY l.position), '[]') AS lines
      FROM revision_lines l WHERE l.revision_id=r.id
    ) detail
    CROSS JOIN LATERAL (${printSummarySql('o.id', 'r.id')}) ps
    WHERE o.id=ANY($1::uuid[])`, [ids]);

  const items = inRequestOrder(ids, rows).map(row => ({
    // Snapshots include internal fields. Enforce the same public allowlist for both roles.
    order: projectOrderResponse('employee', 'detail', {
      ...row, isCurrentRevision: true, isDraftRevision: false, printSummary: printSummaryFromRow(row),
      confirmedAt: row.confirmedAt?.toISOString() ?? null, deliveredAt: row.deliveredAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    }),
    quantityTotal: sumPackageQuantities(row.lines.map(l => l.quantity ?? l.quantityBase)),
    company, templateVersionId: template.id, templateVersionNo: template.versionNo,
    config: template.config, isCurrentOrderRevision: true,
  }));
  return {items};
}

export async function createPrintBatch(
  context: OperationContext, input: SchemaValue<'PrintBatchInput'>,
): Promise<SchemaValue<'PrintBatch'>> {
  const {client, actor, operationId} = context;
  const ids = uniqueIds(input.items.map(item => item.orderId));
  const template = await batchTemplate(client, input.templateVersionId, true);
  const {rows} = await client.query<OrderRef>(`
    SELECT id, order_no AS "orderNo", status, current_revision_id AS "revisionId"
    FROM sales_orders WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ids]);
  const orders = inRequestOrder(ids, rows);
  conflict(orders.filter((row, i) => row.revisionId !== input.items[i]!.orderRevisionId.toLowerCase()),
    '版本已变化', 'VERSION_CONFLICT');

  // Status reports also lock the order. A separate statement sees confirmations committed while waiting.
  const confirmed = await client.query<{order_id: string}>(`
    SELECT DISTINCT order_id FROM print_jobs WHERE order_id=ANY($1::uuid[]) AND status='user_confirmed'`, [ids]);
  const printed = new Set(confirmed.rows.map(row => row.order_id));
  conflict(orders.filter((row, i) => printed.has(row.id) && !input.items[i]!.reprintConfirmed),
    '已有打印记录，需确认重打');

  const id = randomUUID();
  await client.query('INSERT INTO print_batches(id,operation_id,operator_id,template_version_id) VALUES($1,$2,$3,$4)',
    [id, operationId, actor.id, template.id]);
  await client.query(`
    INSERT INTO print_jobs(id,order_id,order_revision_id,template_version_id,operator_id,
                           client_platform,operation_id,batch_id,batch_position)
    SELECT gen_random_uuid(), item.order_id, item.revision_id, $3, $4, $5, $6, $7, item.position
    FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS item(order_id,revision_id,position)`,
    [ids, orders.map(row => row.revisionId), template.id, actor.id, input.clientPlatform, operationId, id]);
  const batch = await getPrintBatch(client, id, actor);
  await appendAudit(context, {entityType: 'print_batch', entityId: id, after: batch});
  return batch;
}
