import {isDeepStrictEqual} from 'node:util';
import type { SchemaValue } from '@huoyoupu/contracts';
import { appendAudit } from '../../lib/audit.js';
import { AppError, publicError } from '../../lib/errors.js';
import type { OperationContext } from '../../lib/security.js';
import type { FinancePort } from '../finance/port.js';
import { confirmOrder } from '../sales/confirm.js';
import { createDraft } from '../sales/drafts.js';
import { reviewSalesEdit, saleDraft, type StoredSalesData } from './sales-review.js';
import type { SpreadsheetIssue } from './spreadsheet.js';
import { getImportEntry } from './storage.js';

export { prepareSalesEntries } from './sales-review.js';

async function lockSale(context: OperationContext, batchId: string, itemId: string) {
  const { rows } = await context.client.query<{ issues: SpreadsheetIssue[] }>(`
    SELECT issues FROM import_batches WHERE id=$1 AND mode='salesOrders' FOR UPDATE`, [batchId]);
  if (!rows[0]) throw new AppError('NOT_FOUND', 404, '销售导入批次不存在');
  const { defaultWarehouseId, storedData, kind: _kind, ...item } = await getImportEntry(context.client, batchId, itemId, true);
  return { item, defaultWarehouseId, data: storedData as unknown as StoredSalesData, fileIssues: rows[0].issues };
}

function requireVersion(expectedVersion: number, actualVersion: number) {
  if (actualVersion !== expectedVersion) {
    throw new AppError('VERSION_CONFLICT', 409, '待确认订单已变化，请刷新后重新核对', { expectedVersion, actualVersion });
  }
}

async function refreshBatch(context: OperationContext, batchId: string) {
  await context.client.query(`
    WITH tally AS (
      SELECT bool_and(status='committed') AS all_committed,
             bool_or(status='failed') AS has_failed,
             bool_or(status='pending') AS has_pending
      FROM import_entries WHERE batch_id=$1
    )
    UPDATE import_batches
      SET version=version+1, updated_at=clock_timestamp(),
          status=CASE WHEN tally.all_committed THEN 'committed'
                      WHEN tally.has_failed AND NOT tally.has_pending THEN 'failed'
                      ELSE 'pending' END,
          committed_at=CASE WHEN tally.all_committed THEN clock_timestamp() ELSE NULL END
    FROM tally WHERE id=$1`, [batchId]);
}

type Item = Awaited<ReturnType<typeof lockSale>>['item'];

async function recordResult(context: OperationContext, batchId: string, before: Item) {
  await refreshBatch(context, batchId);
  const { defaultWarehouseId: _warehouse, storedData: _data, kind: _kind, ...item } =
    await getImportEntry(context.client, batchId, before.id);
  await appendAudit(context, {
    entityType: 'import_entry',
    entityId: item.id,
    oldVersion: before.version,
    newVersion: item.version,
    before: { status: before.status },
    after: { status: item.status, resultId: item.result?.id, errorCode: item.lastError?.code },
  });
  return item;
}

export async function editSalesEntry(
  context: OperationContext,
  batchId: string,
  itemId: string,
  edits: SchemaValue<'EditTransferOrderInput'>,
) {
  const { item, defaultWarehouseId, data } = await lockSale(context, batchId, itemId);
  requireVersion(edits.version, item.version);
  if (item.status === 'committed') throw new AppError('ORDER_STATE_CONFLICT', 409, '已提交的订单不能在导入批次中编辑');
  const revised = await reviewSalesEdit(context.client, data, edits, defaultWarehouseId ?? undefined);
  await context.client.query(`
    UPDATE import_entries
      SET data=$2, issues=$3, status='pending', last_error=NULL, version=version+1, updated_at=clock_timestamp()
    WHERE id=$1`, [itemId, JSON.stringify(revised.data), JSON.stringify(revised.issues)]);
  return recordResult(context, batchId, item);
}

export async function confirmSalesEntry(
  context: OperationContext,
  batchId: string,
  itemId: string,
  version: number,
  finance: FinancePort,
) {
  const { item, data, fileIssues, defaultWarehouseId } = await lockSale(context, batchId, itemId);
  if (item.status === 'committed') return item;
  requireVersion(version, item.version);
  const blockingFileIssues = fileIssues.filter(problem => problem.severity === 'error');
  if (blockingFileIssues.length) {
    throw new AppError('INVALID_REQUEST', 422, '文件存在阻塞问题，请修正后重新预检', { batchId, issues: blockingFileIssues });
  }
  const blockingItemIssues = item.issues.filter(problem => problem.severity === 'error');
  if (blockingItemIssues.length) {
    throw new AppError('INVALID_REQUEST', 422, '请先修正待确认订单中的问题', { batchId, issues: blockingItemIssues });
  }

  // Acquire the entry lock before the savepoint. Rollback keeps the lock and the user's edits.
  await context.client.query('SAVEPOINT imported_sale');
  try {
    // Hold the reviewed packaging stable until the draft and inventory issue are both persisted.
    // Lock products before units, in the same order as catalog updates.
    await context.client.query('SELECT id FROM products WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE',
      [data.preview.lines.map(line => line.productId)]);
    await context.client.query('SELECT id FROM product_units WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE',
      [data.preview.lines.map(line => line.unitId)]);
    const current = await reviewSalesEdit(context.client, data, {version}, defaultWarehouseId ?? undefined);
    if (current.issues.some(issue=>issue.severity==='error') || !isDeepStrictEqual(current.data.preview, data.preview)) {
      throw new AppError('VERSION_CONFLICT', 409, '客户、地址、商品、包装或报价已变化，请重新核对');
    }
    const draft = await createDraft(context, saleDraft(data.preview));
    const order = await confirmOrder(context, draft.id, draft.version, finance);
    await context.client.query(`
      UPDATE import_entries
        SET sales_order_id=$2, order_version=$3, status='committed', last_error=NULL, version=version+1,
            committed_at=clock_timestamp(), updated_at=clock_timestamp()
      WHERE id=$1`, [itemId, order.id, order.version]);
  } catch (error) {
    await context.client.query('ROLLBACK TO SAVEPOINT imported_sale');
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (['40001', '40P01'].includes(code)) throw error;
    const duplicate = error && typeof error === 'object' && 'constraint' in error && error.constraint === 'import_source_committed';
    const failure = duplicate ? new AppError('IMPORT_CONFLICT',409,'来源已提交，请核对原导入记录') : error;
    const { code: failureCode, message, details } = publicError(failure, context.operationId).body;
    await context.client.query(`
      UPDATE import_entries
        SET status='failed', last_error=$2, version=version+1, updated_at=clock_timestamp()
      WHERE id=$1`, [itemId, JSON.stringify({ code: failureCode, message, ...(details ? { details } : {}) })]);
  }
  await context.client.query('RELEASE SAVEPOINT imported_sale');
  return recordResult(context, batchId, item);
}
