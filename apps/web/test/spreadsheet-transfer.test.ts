import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  arrayBufferToStandardBase64,
  buildPreviewPayload,
  detectFileFormat,
  extractLastErrorIssues,
  formatIssueLocation,
  hasBlockingIssues,
  inferBatchStep,
  isConfirmSuccess,
  isItemEditable,
  isSalesItemSelectable,
  MAX_TRANSFER_FILE_BYTES,
  partitionIssues,
} from '../src/pages/transfer/transferLogic.js';
import { KIND_ALLOWED_FILTERS } from '../src/pages/reports/reportHelpers.js';
import { ADMIN_ONLY_PAGES, resolveSourceHref } from '../src/navigation.js';
import type { TransferImportBatch, TransferImportItem } from '../src/api/types.js';

describe('Stage 3: Spreadsheet Data Transfer Logic & Navigation Unit Tests', () => {
  it('1. arrayBufferToStandardBase64 produces standard padded Base64 and enforces 4 MiB limit', () => {
    const bytes = new TextEncoder().encode('hello');
    const b64 = arrayBufferToStandardBase64(bytes.buffer);
    assert.equal(b64, 'aGVsbG8=');
    assert.ok(!b64.includes('\n'));
    assert.ok(!b64.startsWith('data:'));

    assert.throws(() => arrayBufferToStandardBase64(new ArrayBuffer(0)), /不能为空/);
    assert.throws(() => arrayBufferToStandardBase64(new ArrayBuffer(MAX_TRANSFER_FILE_BYTES + 1)), /4 MiB/);
  });

  it('2. detectFileFormat & buildPreviewPayload enforce salesOrders-only defaultWarehouseId', () => {
    assert.equal(detectFileFormat('orders.xlsx'), 'xlsx');
    assert.equal(detectFileFormat('PRODUCTS.CSV'), 'csv');
    assert.equal(detectFileFormat('notes.txt'), null);

    const salesPayload = buildPreviewPayload({
      kind: 'salesOrders',
      format: 'csv',
      fileName: 's.csv',
      contentBase64: 'YWJjZA==',
      source: 'wechat',
      defaultWarehouseId: 'wh-1',
    });
    assert.equal(salesPayload.defaultWarehouseId, 'wh-1');
    assert.equal(salesPayload.source, 'wechat');

    const prodPayload = buildPreviewPayload({
      kind: 'products',
      format: 'csv',
      fileName: 'p.csv',
      contentBase64: 'YWJjZA==',
      defaultWarehouseId: 'wh-1',
    });
    assert.equal('defaultWarehouseId' in prodPayload, false);

    const archPayload = buildPreviewPayload({
      kind: 'archivedBills',
      format: 'csv',
      fileName: 'a.csv',
      contentBase64: 'YWJjZA==',
      defaultWarehouseId: 'wh-1',
    });
    assert.equal('defaultWarehouseId' in archPayload, false);
  });

  it('3. Issue severity partition, location formatting & blocking detection', () => {
    const split = partitionIssues([
      { row: 8, column: '单位', code: 'UNIT_MISSING', message: '请选择销售单位', severity: 'error' },
      { column: '表头', code: 'HINT', message: '多余列已忽略', severity: 'warning' },
    ]);
    assert.equal(split.errors.length, 1);
    assert.equal(split.warnings.length, 1);
    assert.equal(formatIssueLocation(split.errors[0]!), '第 8 行 [单位]');
    assert.equal(formatIssueLocation({ code: 'EMPTY', message: 'empty', severity: 'error' }), '整文件');

    const batch: Pick<TransferImportBatch, 'issues' | 'summary' | 'status'> = {
      status: 'pending',
      issues: [],
      summary: { total: 2, pending: 2, committed: 0, failed: 0, blocked: 1 },
    };
    assert.equal(hasBlockingIssues(batch), true);
  });

  it('4. Batch steps and committed sales item read-only lock', () => {
    assert.equal(inferBatchStep(null), 0);
    const pendingItem = { status: 'pending' } as TransferImportItem;
    const failedItem = { status: 'failed' } as TransferImportItem;
    const committedItem = { status: 'committed' } as TransferImportItem;
    assert.equal(isItemEditable(pendingItem), true);
    assert.equal(isItemEditable(failedItem), true);
    assert.equal(isItemEditable(committedItem), false);
  });

  it('5. Navigation routes and admin-only gating for transfer and archived-bills', () => {
    assert.ok(ADMIN_ONLY_PAGES.has('transfer'));
    const bTarget = resolveSourceHref('/api/v1/transfer/imports/batch-9');
    assert.equal(bTarget?.page, 'transfer');
    assert.equal(bTarget?.transferBatchId, 'batch-9');
    assert.equal(bTarget?.transferTab, 'import');

    const aTarget = resolveSourceHref('/archived-bills/bill-42');
    assert.equal(aTarget?.page, 'transfer');
    assert.equal(aTarget?.archivedBillId, 'bill-42');
    assert.equal(aTarget?.transferTab, 'archived');
  });

  it('6. Confirm success check rejects HTTP 200 status=failed & reports price_trend filter contract', () => {
    const failedHttp200 = {
      id: 'it-1',
      status: 'failed',
      result: null,
      issues: [],
      lastError: {
        code: 'INSUFFICIENT_STOCK',
        message: '库存不足',
        details: { issues: [{ row: 3, column: '数量', code: 'NO_STOCK', message: '缺货', severity: 'error' }] },
      },
    } as unknown as TransferImportItem;
    assert.equal(isConfirmSuccess(failedHttp200), false);
    assert.equal(isSalesItemSelectable(failedHttp200), true);
    assert.equal(extractLastErrorIssues(failedHttp200).length, 1);

    const committedOk = {
      id: 'it-2',
      status: 'committed',
      result: { id: 'ord-2', number: 'XC000002' },
      issues: [],
      lastError: null,
    } as unknown as TransferImportItem;
    assert.equal(isConfirmSuccess(committedOk), true);
    assert.equal(isSalesItemSelectable(committedOk), false);

    assert.deepEqual(KIND_ALLOWED_FILTERS.price_trend, {
      customers: false,
      products: true,
      warehouses: true,
      suppliers: false,
    });
  });
});
