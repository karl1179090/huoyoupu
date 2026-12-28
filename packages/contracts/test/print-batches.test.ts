import assert from 'node:assert/strict';
import test from 'node:test';
import { ContractValidationError, parseOperationRequest, parseOperationResponse, parseSchema, validateSchema, type SchemaValue } from '../src/index.js';
import { fixture } from './fixtures.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const csrf = { 'X-CSRF-Token': 'challenge' };
const headers = { ...csrf, 'Idempotency-Key': 'print-example-0001' };
const legacy: SchemaValue<'PrintConfig'> = {
  paper: { size: 'A4', orientation: 'portrait', marginMm: 10 },
  headerFields: ['orderNo', 'phone'],
  columns: [{ field: 'productName', label: '商品名称', widthMm: 60, align: 'left' }],
  minRowHeightMm: 6, showRemark: true,
};

test('legacy A4, A5, 241 mm templates and individual print jobs remain valid', () => {
  for (const paper of [legacy.paper, { ...legacy.paper, size: 'A5' },
    { size: 'custom', orientation: 'landscape', widthMm: 241, heightMm: 93, marginMm: 5 }]) {
    const value = { ...legacy, paper };
    assert.deepEqual(parseSchema('PrintConfig', value), value);
    assert.ok(!Object.hasOwn(value, 'layout'));
  }
  const body = { orderRevisionId: id(1), templateVersionId: id(2), clientPlatform: 'desktop_web' };
  parseOperationRequest('createPrintJob', { path: { orderId: id(3) }, headers, body });
  for (const reprintConfirmed of [false, true]) {
    parseOperationRequest('createPrintJob', { path: { orderId: id(3) }, headers, body: { ...body, expectedVersion: 3, reprintConfirmed } });
  }
  for (const invalid of [{ expectedVersion: 0 }, { expectedVersion: 1.5 }, { expectedVersion: '3' }, { reprintConfirmed: 'false' }]) {
    assert.equal(validateSchema('PrintJobInput', { ...body, ...invalid }), false);
  }
  parseOperationResponse('createPrintJob', 409, 'employee', {
    ...fixture('ApiError'), code: 'VERSION_CONFLICT', details: { expectedVersion: 3, actualVersion: 4 },
  });
  const { batchId, batchPosition, ...single } = fixture('PrintJob');
  parseOperationResponse('createPrintJob', 201, 'employee', single);
  assert.equal(validateSchema('PrintJob', { ...single, batchId }), false);
  assert.equal(validateSchema('PrintJob', { ...single, batchPosition }), false);
});

test('dispatch preset accepts the nine columns and rejects invalid margins, font sizes and private fields', () => {
  const fields = ['lineNo', 'productCode', 'productName', 'quantity', 'unitName', 'specification', 'unitPrice', 'netAmount', 'remark'] as const;
  const widths = [10, 26, 60, 10, 12, 13, 18, 22, 40];
  const config: SchemaValue<'PrintConfig'> = {
    ...legacy, layout: 'dispatch', fontSizePt: 10,
    paper: { size: 'custom', orientation: 'landscape', widthMm: 240, heightMm: 93, marginMm: 0, marginsMm: { top: 0, right: 0, bottom: 2, left: 0 } },
    headerFields: ['customerName', 'customerPhone', 'confirmedAt', 'orderNo'],
    footerFields: ['customerSignature', 'deliverySignature', 'issuerName', 'companyPhone'],
    columns: fields.map((field, i) => ({ field, label: field, widthMm: widths[i]!, align: 'left' })),
  };
  parseSchema('PrintConfig', config);
  for (const fontSizePt of [0, 5, 37, '10']) assert.equal(validateSchema('PrintConfig', { ...config, fontSizePt }), false);
  for (const marginsMm of [{ top: 0 }, { ...config.paper.marginsMm, left: -1 }, { ...config.paper.marginsMm, right: 51 }]) {
    assert.equal(validateSchema('PrintConfig', { ...config, paper: { ...config.paper, marginsMm } }), false);
  }
  for (const field of ['receiptAmount', 'balanceAmount', 'outstandingAmount', 'availableBalance', 'costAmount', 'grossProfit']) {
    for (const invalid of [{ headerFields: [field] }, { footerFields: [field] }, { columns: [{ ...config.columns[0], field }] }]) {
      assert.equal(validateSchema('PrintConfig', { ...config, ...invalid }), false);
    }
  }
});

test('batch preview requires CSRF, unique ordered IDs and a public order projection for both roles', () => {
  const orderIds = Array.from({ length: 20 }, (_, i) => id(20 - i));
  const body = { templateVersionId: id(21), orderIds };
  const input = parseOperationRequest('previewPrintBatch', { headers: csrf, body });
  assert.deepEqual(input.body?.orderIds, orderIds);
  assert.throws(() => parseOperationRequest('previewPrintBatch', { body }), ContractValidationError);
  for (const invalid of [[], [id(1), id(1)], Array.from({ length: 201 }, (_, i) => id(i))]) {
    assert.throws(() => parseOperationRequest('previewPrintBatch', { headers: csrf, body: { ...body, orderIds: invalid } }), ContractValidationError);
  }
  for (const role of ['admin', 'employee'] as const) {
    const data = fixture('PrintData');
    data.order.printSummary = { status: 'printed', confirmedCount: 1, lastConfirmedAt: fixture('Instant'), lastAttemptStatus: 'user_cancelled' };
    parseOperationResponse('previewPrintBatch', 200, role, { items: [data] });
    const incomplete = structuredClone(data);
    delete incomplete.order.printSummary;
    assert.throws(() => parseOperationResponse('previewPrintBatch', 200, role, { items: [incomplete] }), ContractValidationError);
    data.order.lines[0].costAmount = '12.00';
    assert.throws(() => parseOperationResponse('previewPrintBatch', 200, role, { items: [data] }), ContractValidationError);
  }
});

test('creation, replay, recovery and manual results use the same ordered job IDs', () => {
  const batchId = id(10), templateVersionId = id(11);
  const items = [3, 1, 2].map(n => ({ orderId: id(n), orderRevisionId: id(20 + n), reprintConfirmed: n === 1 }));
  const body = { templateVersionId, clientPlatform: 'mobile_web', items };
  parseOperationRequest('createPrintBatch', { headers, body });
  assert.throws(() => parseOperationRequest('createPrintBatch', { headers: csrf, body }), ContractValidationError);
  assert.throws(() => parseOperationRequest('createPrintBatch', { headers, body: { ...body, items: [...items, items[0]] } }), ContractValidationError);
  const jobs = items.map(({ orderId, orderRevisionId }, i) => ({
    ...fixture('PrintJob'), id: id(30 + i), orderId, orderRevisionId, templateVersionId, batchId, batchPosition: i + 1, status: 'requested',
  }));
  const batch = { ...fixture('PrintBatch'), id: batchId, templateVersionId, jobs };
  const created = parseOperationResponse('createPrintBatch', 201, 'employee', batch);
  const orphaned = structuredClone(batch);
  delete orphaned.jobs[0].batchId;
  delete orphaned.jobs[0].batchPosition;
  assert.throws(() => parseOperationResponse('getPrintBatch', 200, 'admin', orphaned), ContractValidationError);
  assert.deepEqual(parseOperationResponse('createPrintBatch', 201, 'employee', structuredClone(batch)), created);
  parseOperationRequest('getPrintBatch', { path: { batchId } });
  const statuses = ['user_confirmed', 'user_cancelled', 'client_error'] as const;
  const updated = jobs.map((job, i) => {
    const status = statuses[i]!;
    parseOperationRequest('setPrintJobStatus', { path: { printJobId: job.id }, headers: { ...csrf, 'Idempotency-Key': id(40 + i) }, body: { status, note: '' } });
    return parseOperationResponse('setPrintJobStatus', 200, 'employee', { ...job, status });
  });
  const restored = parseOperationResponse('getPrintBatch', 200, 'admin', { ...batch, jobs: updated });
  assert.deepEqual(restored.jobs.map(job => job.id), created.jobs.map(job => job.id));
  assert.deepEqual(restored.jobs.map(job => job.status), statuses);
  parseOperationResponse('createPrintBatch', 409, 'employee', { ...fixture('ApiError'), details: { relatedIds: [id(1)] } });
  parseOperationResponse('getPrintBatch', 403, 'employee', fixture('ApiError'));
});
