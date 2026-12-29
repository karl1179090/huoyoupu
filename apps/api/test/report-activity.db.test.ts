import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import { importLegacyDocument, recordLegacyCoverage } from '../src/modules/legacy/import.js';
import { movementSources, supplierCashSources } from '../src/modules/reporting/activity.js';
import { coverageFor } from '../src/modules/reporting/history.js';
import { normalizeReportQuery } from '../src/modules/reporting/query.js';
import { apiFixture, writeHeaders } from './helpers.js';

const start = '2023-12-31T00:00:00+08:00',
  cutover = '2024-01-01T00:00:00+08:00';
const end = new Date(Date.now() + 86400000).toISOString();
const source = '旧系统',
  businessDate = '2023-12-31';
const period = { mode: 'custom', start, end };
async function setup(t: TestContext) {
  const f = await apiFixture();
  t.after(f.cleanup);
  const admin = await f.login();
  async function write(url: string, payload: object) {
    const res = await f.app.inject({
      url: '/api/v1' + url,
      method: 'POST',
      headers: writeHeaders(admin),
      payload,
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json();
  }
  const supplierId = parseSchema('Supplier', await write('/suppliers', { name: '当前供应商', code: 's' })).id;
  const batchId = randomUUID();
  await withTransaction(f.pool, (client) =>
    recordLegacyCoverage(client, {
      source,
      batchId,
      coveredFrom: start,
      coveredUntil: cutover,
      cutoverAt: cutover,
    })
  );
  return { ...f, write, supplierId, batchId };
}

test('库存变动追溯跨年、重复原行、旧数量缺口与新批次，剔除库存快照和期初', async (t) => {
  const { pool, write, supplierId, batchId } = await setup(t);
  const warehouseId = parseSchema('Warehouse', await write('/warehouses', { code: 'w', name: '主仓' })).id;
  const product = parseSchema(
    'Product',
    await write('/products', { code: 'p', name: '新名', baseUnit: { name: '瓶', defaultSalePrice: '20' } })
  );
  const item = { productId: product.id, unitId: product.baseUnitId };
  const line = {
    ...item,
    productName: '旧名',
    quantityText: '3',
    quantityBase: 3,
    multiplierBase: 1,
    verified: true,
    amount: '20.00',
  };
  const head = { source, batchId, businessDate, originalNo: '00001', warehouseId };
  const oldSale = await withTransaction(pool, async (client) => {
    const id = await importLegacyDocument(client, { ...head, kind: 'sale', lines: [line, line] });
    await importLegacyDocument(client, {
      ...head,
      kind: 'purchase_return',
      lines: [{ ...line, quantityText: '-2', quantityBase: -2, amount: '-10.00' }],
    });
    await importLegacyDocument(client, {
      ...head,
      kind: 'sale_return',
      lines: [{ ...line, quantityText: '-1', quantityBase: -1, amount: '-5.00' }],
    });
    await importLegacyDocument(client, {
      ...head,
      kind: 'transfer',
      lines: [{ productId: item.productId, quantityText: '0.3' }],
    });
    await importLegacyDocument(client, { ...head, kind: 'stock', lines: [line] });
    await importLegacyDocument(client, { ...head, kind: 'purchase', businessDate: '2024-01-01', lines: [line] });
    return id;
  });
  await write('/receipts', {
    kind: 'opening',
    warehouseId,
    receivedAt: cutover,
    lines: [{ ...item, quantity: 2, unitCost: '1' }],
  });
  const purchaseLine = { ...item, quantity: 6, unitPrice: '2' };
  const po = parseSchema(
    'Purchase',
    await write('/purchases', { supplierId, warehouseId, receivedAt: cutover, lines: [purchaseLine] })
  );
  const purchase = parseSchema(
    'Purchase',
    await write('/purchases/' + po.id + '/confirm', { expectedVersion: 1, accountVersion: 1 })
  );
  const stockBatch = purchase.lines[0]!.batchId!;
  await write('/purchases/' + po.id + '/returns', {
    supplierId,
    returnedAt: cutover,
    reason: '合成采购退回',
    accountVersion: 2,
    lines: [
      { ...purchaseLine, quantity: 1, warehouseId, purchaseLineId: purchase.lines[0]!.id, batchId: stockBatch },
    ],
  });
  const query = {
    kind: 'inventory_movements',
    period,
    filters: { warehouseIds: [warehouseId], productIds: [item.productId] },
  };
  const n = normalizeReportQuery(query);
  const coverage = await coverageFor(pool, n);
  const { rows, sources } = await movementSources(pool, n, 7, coverage);
  assert.equal(rows.length, 7);
  assert.deepEqual(
    rows.filter((r) => r.eventId === oldSale).map((r) => [r.productName, r.quantityDeltaBase, r.costDelta]),
    [
      ['旧名', -3, null],
      ['旧名', -3, null],
    ]
  );
  assert.equal(rows.find((r) => r.kind === 'sale_return')?.quantityDeltaBase, 1);
  assert.equal(rows.find((r) => r.kind === 'purchase_return' && r.origin === 'legacy')?.quantityDeltaBase, -2);
  assert.equal(rows.find((r) => r.kind === 'transfer')?.quantityDeltaBase, null);
  assert.equal(coverage.unconvertedLines, 1);
  assert.equal(coverage.missingCosts, 5);
  assert.equal(rows[0]!.at, new Date(start).toISOString());
  assert.deepEqual(
    rows.filter((r) => r.origin === 'current').map((r) => [r.kind, r.quantityDeltaBase, r.costDelta]),
    [
      ['purchase_receipt', 6, '12.00'],
      ['purchase_return', -1, '-2.00'],
    ]
  );
  assert.equal(sources.find((s) => s.id === oldSale)?.batchId, batchId);
  assert.ok(sources.some((s) => s.entityType === 'stock_movement' && s.href.includes(stockBatch)));
  const batch = normalizeReportQuery({ ...query, filters: { batchIds: [stockBatch] } });
  assert.deepEqual(
    (await movementSources(pool, batch, 2, await coverageFor(pool, batch))).rows,
    rows.filter((r) => r.origin === 'current')
  );
  await assert.rejects(movementSources(pool, n, 6, await coverageFor(pool, n)), { code: 'UNSUPPORTED_QUERY' });
});

test('供应商实付、退款与各自冲正分别归期，排除期初和核销，资金头不按重复行倍增', async (t) => {
  const { pool, write, supplierId, batchId } = await setup(t);
  const base = '/suppliers/' + supplierId;
  const head = { source, batchId, kind: 'payment' as const, businessDate, partyName: '旧供货商', supplierId };
  await withTransaction(pool, async (client) => {
    await importLegacyDocument(client, {
      ...head,
      originalNo: '001',
      amount: '12.00',
      lines: [{ amount: '12' }, { amount: '12' }],
    });
    await importLegacyDocument(client, { ...head, originalNo: '002', amount: '-3.00' });
    await importLegacyDocument(client, { ...head, originalNo: '003', amount: null });
    await importLegacyDocument(client, { ...head, originalNo: '004', kind: 'supplier_balance', amount: '9.00' });
  });
  const other = parseSchema('Supplier', await write('/suppliers', { name: '其他', code: 's2' }));
  await write('/suppliers/' + other.id + '/payments', {
    expectedVersion: 1,
    amount: '99.00',
    effectiveAt: cutover,
    prepayment: true,
  });
  await write(base + '/opening', {
    expectedVersion: 1,
    effectiveAt: cutover,
    amount: '9.00',
    reason: '历史结转',
    items: [{ businessDate, amount: '9.00', reason: '已核实差额' }],
  });
  await write(base + '/payments', { expectedVersion: 2, amount: '40.00', effectiveAt: cutover });
  await write(base + '/refunds', {
    expectedVersion: 3,
    amount: '15.00',
    effectiveAt: '2024-01-02T00:00:00+08:00',
  });
  const entries = (
    await pool.query<{ id: string; kind: string }>('SELECT id,kind FROM supplier_entries WHERE supplier_id=$1', [
      supplierId,
    ])
  ).rows;
  const reverse = (kind: string, expectedVersion: number) =>
    write(base + '/entries/' + entries.find((e) => e.kind === kind)!.id + '/reverse', {
      expectedVersion,
      reason: '核实重复',
    });
  await reverse('refund', 4);
  await reverse('payment', 5);
  const query = { kind: 'supplier_cash_flow', period, filters: { supplierIds: [supplierId] } };
  const n = normalizeReportQuery(query);
  const coverage = await coverageFor(pool, n);
  const { rows, sources } = await supplierCashSources(pool, n, 7, coverage);
  assert.equal(coverage.missingAmounts, 1);
  assert.equal(rows.length, 6);
  assert.ok(rows.every((r) => r.supplierId === supplierId));
  assert.deepEqual(
    rows
      .filter((r) => r.origin === 'legacy')
      .map((r) => [r.supplierName, r.kind, r.amount])
      .sort(),
    [
      ['旧供货商', 'payment', '12.00'],
      ['旧供货商', 'refund', '3.00'],
    ]
  );
  assert.deepEqual(
    rows
      .filter((r) => r.origin === 'current')
      .map((r) => [r.kind, r.amount])
      .sort(),
    [
      ['payment', '40.00'],
      ['payment_reversal', '40.00'],
      ['refund', '15.00'],
      ['refund_reversal', '15.00'],
    ]
  );
  assert.equal(sources.filter((s) => s.entityType === 'supplier_entry' && s.href.includes(base)).length, 4);
  assert.equal(sources.filter((s) => s.entityType === 'legacy_document' && s.originalNo).length, 3);
  const single = normalizeReportQuery({
    ...query,
    period: { mode: 'custom', start: cutover, end: '2024-01-02T00:00:00+08:00' },
  });
  const filtered = await supplierCashSources(pool, single, 1, await coverageFor(pool, single));
  assert.deepEqual(
    filtered.rows.map((r) => r.kind),
    ['payment']
  );
  assert.equal(filtered.rows[0]!.at, new Date(cutover).toISOString());
  await assert.rejects(supplierCashSources(pool, n, 6, await coverageFor(pool, n)), { code: 'UNSUPPORTED_QUERY' });
});
