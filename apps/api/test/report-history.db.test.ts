import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import { canonicalSummary } from '../src/modules/ai/summary.js';
import { importLegacyDocument, recordLegacyCoverage } from '../src/modules/legacy/import.js';
import { getReportRun, getReportSources, queryReport } from '../src/modules/reporting/service.js';
import { apiFixture, writeHeaders } from './helpers.js';

const start = '2023-12-31T16:00:00.000Z';
const end = '2024-12-31T16:00:00.000Z';
const period = { mode: 'custom', start, end };

async function setup(t: TestContext) {
  const f = await apiFixture();
  t.after(f.cleanup);
  const admin = await f.login();
  async function post(path: string, payload: object, status = 201) {
    const response = await f.app.inject({
      url: '/api/v1' + path,
      method: 'POST',
      headers: writeHeaders(admin),
      payload,
    });
    assert.equal(response.statusCode, status, response.body);
    return response.json<unknown>();
  }
  const customer = parseSchema('Customer', await post('/customers', { name: '验收客户', code: '001' }));
  const product = parseSchema(
    'Product',
    await post('/products', { code: '002', name: '茶饮', baseUnit: { name: '瓶', defaultSalePrice: '25' } })
  );
  const header = {
    source: '测试源',
    batchId: randomUUID(),
    businessDate: '2024-12-31',
    customerId: customer.id,
    partyName: '旧名称',
  };
  const line = {
    productId: product.id,
    unitId: product.baseUnitId,
    productName: '茶饮',
    unitName: '瓶',
    quantityText: '2',
    quantityBase: 2,
    multiplierBase: 1,
    verified: true,
    amount: '4.00',
  };
  await withTransaction(f.pool, (client) =>
    recordLegacyCoverage(client, {
      source: header.source,
      batchId: header.batchId,
      coveredFrom: start,
      coveredUntil: end,
      cutoverAt: end,
    })
  );
  const query = (input: object, maxSourceRows = 100) => queryReport(f.pool, f.admin.id, input, { maxSourceRows });
  return { pool: f.pool, post, query, header, line };
}

test('已核实重复行按量加权，未核实的行只计金额，重新核实不污染原快照和来源', async (t) => {
  const { pool, post, query, header, line } = await setup(t);
  const pending = randomUUID();
  const id = await withTransaction(pool, async (client) => {
    const doc = await importLegacyDocument(client, {
      ...header,
      kind: 'sale',
      originalNo: 'S1',
      amount: '23.00',
      lines: [
        line,
        line,
        { ...line, quantityText: '3', quantityBase: 3, amount: '10.00' },
        { ...line, id: pending, verified: false, amount: '5.00' },
      ],
    });
    await importLegacyDocument(client, {
      ...header,
      kind: 'sale_return',
      originalNo: 'R1',
      amount: '-2.00',
      lines: [{ ...line, quantityText: '-1', quantityBase: -1, amount: '-2.00' }],
    });
    await importLegacyDocument(client, {
      source: header.source,
      batchId: header.batchId,
      businessDate: header.businessDate,
      kind: 'purchase',
      originalNo: 'S1',
      amount: '7.00',
      lines: [{ ...line, amount: '7.00' }],
    });
    return doc;
  });
  const trend = async () =>
    parseSchema('Report_price_trend', await query({ kind: 'price_trend', period, groupBy: ['day', 'product'] }));
  const original = await trend();
  assert.deepEqual(
    original.rows.map((row) => [
      row.kind,
      row.quantityBase,
      row.amount,
      row.averageBasePrice,
      row.unconvertedLines,
    ]),
    [
      ['purchase', 2, '7.00', '3.500000', 0],
      ['sale', 7, '18.00', '2.571429', 1],
    ]
  );
  assert.equal(original.rows[0]?.periodStart, '2024-12-30T16:00:00.000Z');
  const ranking = parseSchema(
    'Report_sales_ranking',
    await query({ kind: 'sales_ranking', period, groupBy: ['product'] })
  );
  const row = ranking.rows[0]!;
  assert.deepEqual(
    [row.orderCount, row.netQuantityBase, row.netSalesAmount, row.unconvertedLines],
    [1, 6, '21.00', 1]
  );
  await post('/legacy-documents/' + id + '/lines/' + pending + '/reviews', {
    expectedVersion: 0,
    verified: true,
    returnedQuantityBase: 0,
    returnedAmount: '0.00',
    reason: '核对当年包装倍率',
  });
  const updated = await trend();
  assert.equal(updated.rows.find((r) => r.kind === 'sale')?.averageBasePrice, '2.555556');
  assert.notEqual(updated.sourceWatermark, original.sourceWatermark);
  assert.deepEqual(await getReportRun(pool, original.id), original);
  const refs = (await getReportSources(pool, updated.id)).items.filter((s) => s.id === id);
  assert.deepEqual(
    refs.map((s) => [s.version, s.originalNo, s.batchId]),
    [[1, 'S1', header.batchId]]
  );
});

test('缺行金额时单头仅计一次，商品筛选及价格样本不能虚构分摊，同名未映射供应商不合并', async (t) => {
  const { pool, query, header, line } = await setup(t);
  const lines = [line, { ...line, amount: null }, { ...line, amount: null }];
  await withTransaction(pool, async (client) => {
    await importLegacyDocument(client, { ...header, kind: 'sale', originalNo: 'S1', amount: '19.00', lines });
    for (const originalNo of ['P1', 'P2'])
      await importLegacyDocument(client, {
        ...header,
        customerId: null,
        partyName: '同名',
        kind: 'purchase',
        originalNo,
        amount: '11.00',
        lines,
      });
  });
  const all = parseSchema('Report_sales_summary', await query({ kind: 'sales_summary', period }));
  assert.equal(all.coverage?.missingAmounts, 2);
  assert.deepEqual(
    [all.rows[0]?.grossSalesAmount, all.rows[0]?.orderCount, all.rows[0]?.grossProfit],
    ['19.00', 1, null]
  );
  const scoped = parseSchema(
    'Report_sales_summary',
    await query({ kind: 'sales_summary', period, filters: { productIds: [line.productId] } })
  );
  assert.equal(scoped.rows[0]?.grossSalesAmount, '4.00');
  assert.equal(scoped.coverage?.missingAmounts, 2);
  const prices = parseSchema('Report_price_trend', await query({ kind: 'price_trend', period }));
  assert.deepEqual(
    prices.rows.map((r) => [r.kind, r.amount, r.quantityBase, r.averageBasePrice]),
    [
      ['purchase', '8.00', 4, '2.000000'],
      ['sale', '4.00', 2, '2.000000'],
    ]
  );
  const suppliers = parseSchema(
    'Report_purchase_summary',
    await query({ kind: 'purchase_summary', period, groupBy: ['supplier'] })
  );
  assert.deepEqual(
    suppliers.rows.map((r) => [r.supplierId, r.purchaseCount, r.purchaseAmount]),
    [
      [null, 1, '11.00'],
      [null, 1, '11.00'],
    ]
  );
  const stock = await query({ kind: 'inventory', pointAsOf: '2024-12-10T12:00:00Z' });
  assert.deepEqual(stock.rows, []);
  assert.equal(stock.coverage?.historyGaps, true);
});

test('不连续的比较期仅引用两期来源，中间正式交易不占查询上限，空分母不显示毛利率', async (t) => {
  const { pool, post, query, header, line } = await setup(t);
  const wh = parseSchema('Warehouse', await post('/warehouses', { code: 'W', name: '仓库' }));
  const item = { productId: line.productId, unitId: line.unitId, quantity: 1 };
  await post('/customers/' + header.customerId + '/addresses', {
    contactName: '测试',
    address: '测试地址',
    isDefault: true,
  });
  await post('/receipts', {
    kind: 'opening',
    warehouseId: wh.id,
    receivedAt: end,
    lines: [{ ...item, unitCost: '5' }],
  });
  const draft = parseSchema(
    'OrderAdmin',
    await post('/orders', {
      customerId: header.customerId,
      discountAmount: '0.00',
      roundOffAmount: '0.00',
      lines: [
        {
          ...item,
          clientLineId: 'gift',
          allocationMode: 'auto',
          warehouseId: wh.id,
          unitPrice: '0',
          priceOrigin: 'gift',
        },
      ],
    })
  );
  await post('/orders/' + draft.id + '/confirm', { expectedVersion: draft.version }, 200);
  const after = new Date(Date.now() + 86400000);
  const zero = parseSchema(
    'Report_sales_summary',
    await query({ kind: 'sales_summary', period: { mode: 'custom', start: end, end: after.toISOString() } })
  );
  assert.deepEqual([zero.rows[0]?.grossProfit, zero.rows[0]?.grossMarginPercent], ['-5.00', null]);
  const doc = await withTransaction(pool, (client) =>
    importLegacyDocument(client, { ...header, kind: 'sale', originalNo: 'S2', amount: '4.00', lines: [line] })
  );
  const comparison = parseSchema(
    'Report_customer_product_comparison',
    await query(
      {
        kind: 'customer_product_comparison',
        period: {
          mode: 'custom',
          baselineStart: start,
          baselineEnd: end,
          start: after.toISOString(),
          end: new Date(+after + 86400000).toISOString(),
        },
      },
      1
    )
  );
  assert.deepEqual(
    comparison.rows.map((r) => [r.baselineOrderedQuantityBase, r.currentOrderedQuantityBase]),
    [[2, 0]]
  );
  assert.deepEqual(
    (await getReportSources(pool, comparison.id)).items.map((s) => s.id),
    [doc]
  );
});

test('仅有日期的销售只在整日计入，日内区间保留证据，不得据空白判断下降', async (t) => {
  const { pool, query, header, line } = await setup(t);
  const morning = '2024-12-30T16:00:00.000Z';
  const noon = '2024-12-31T04:00:00.000Z';
  const old = await withTransaction(pool, async (client) => {
    const entry = {
      ...header,
      kind: 'sale' as const,
      partyName: '',
      amount: '4.00',
      lines: [{ ...line, productName: '' }],
    };
    const id = await importLegacyDocument(client, { ...entry, originalNo: 'no-time' });
    await importLegacyDocument(client, { ...entry, originalNo: 'timed', occurredAt: noon });
    return id;
  });
  const summary = async (start: string, end: string) =>
    parseSchema(
      'Report_sales_summary',
      await query({ kind: 'sales_summary', period: { mode: 'custom', start, end } })
    );
  const before = await summary(morning, noon);
  const after = await summary(noon, end);
  const day = await summary(morning, end);
  assert.deepEqual(
    [before, after, day].map((r) => [
      r.rows[0]?.grossSalesAmount,
      r.coverage?.historyGaps,
      r.coverage?.impreciseDateLines ?? 0,
    ]),
    [
      ['0.00', true, 1],
      ['4.00', true, 1],
      ['8.00', false, 0],
    ]
  );
  assert.match(canonicalSummary(before), /1 行仅有业务日期/);
  for (const result of [before, after, day])
    assert.ok((await getReportSources(pool, result.id)).items.some((r) => r.id === old));
  const compare = {
    kind: 'customer_product_comparison',
    groupBy: ['customer', 'product'],
    period: { mode: 'custom', start: morning, end: noon, baselineStart: morning, baselineEnd: end },
  };
  const change = parseSchema('Report_customer_product_comparison', await query(compare));
  assert.deepEqual(
    change.rows.map((r) => [
      r.customerName,
      r.productName,
      r.currentNetQuantityBase,
      r.baselineNetQuantityBase,
      r.trend,
      r.changePercent,
    ]),
    [['001', '002', 0, 4, 'no_baseline', null]]
  );
  assert.deepEqual((await query({ ...compare, filters: { decreasesOnly: true } })).rows, []);
  assert.match(canonicalSummary(change), /无法判断增减/);
  const complete = await summary(noon, noon);
  assert.equal(complete.coverage?.historyGaps, false);
  const movements = parseSchema(
    'Report_inventory_movements',
    await query({ kind: 'inventory_movements', period })
  );
  assert.deepEqual(
    movements.rows.map((r) => r.businessDate),
    [header.businessDate, undefined]
  );
  const grouped = await query({
    kind: 'sales_summary',
    period: { ...period, end: '2025-01-31T16:00:00.000Z' },
    groupBy: ['month'],
  });
  assert.match(canonicalSummary(grouped), /2024年12月，销售额8\.00元.*2025年1月，销售额0\.00元/);
});

test('历史收付款保留日期精度，往来方缺名称时显示核准编码，原凭据不补写', async (t) => {
  const { pool, post, query, header } = await setup(t);
  const supplier = parseSchema('Supplier', await post('/suppliers', { code: 'S-002', name: '合成供应商' }));
  const id = await withTransaction(pool, async (client) => {
    await importLegacyDocument(client, {
      ...header,
      kind: 'receipt',
      originalNo: 'C1',
      amount: '6.00',
      partyName: '',
    });
    return importLegacyDocument(client, {
      ...header,
      customerId: null,
      supplierId: supplier.id,
      kind: 'payment',
      originalNo: 'P1',
      amount: '12.00',
      partyName: '',
    });
  });
  const cash = parseSchema('Report_cash_flow', await query({ kind: 'cash_flow', period }));
  const payments = parseSchema('Report_supplier_cash_flow', await query({ kind: 'supplier_cash_flow', period }));
  assert.equal(cash.rows[0]?.businessDate, header.businessDate);
  assert.equal(payments.rows[0]?.businessDate, header.businessDate);
  assert.match(canonicalSummary(cash), /001.*业务日2024-12-31（仅日期）/);
  assert.match(canonicalSummary(payments), /2024-12-31（仅日期） S-002付款12.00元/);
  assert.equal(
    (await pool.query('SELECT party_name FROM legacy_documents WHERE id=$1', [id])).rows[0].party_name,
    ''
  );
});
