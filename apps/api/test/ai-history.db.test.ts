import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test, {type TestContext} from 'node:test';
import {parseSchema} from '@huoyoupu/contracts';
import {withTransaction} from '@huoyoupu/database';
import {importLegacyDocument, recordLegacyCoverage} from '../src/modules/legacy/import.js';
import {apiFixture, password, writeHeaders, type Credentials} from './helpers.js';

const start = '2023-12-31T16:00:00.000Z';
const cutover = '2024-12-31T16:00:00.000Z';
const end = '2025-12-31T16:00:00.000Z';
const period = {mode: 'custom', start, end};
const supplierQuery = {kind: 'purchase_summary', period, groupBy: ['supplier']};

async function fixture(t: TestContext) {
  const plans: unknown[] = [], explanations: unknown[] = [];
  let intent: unknown;
  const f = await apiFixture({ai: {model: {
    reference: 'local-history-fixture',
    async plan(input) { plans.push(input); return intent; },
    async explain(input) { explanations.push(input); return {summary: '毛利增长率为111%'}; },
  }}});
  t.after(f.cleanup);
  const admin = await f.login();
  async function post(path: string, payload: object, status = 201, user: Credentials = admin) {
    const response = await f.app.inject({method: 'POST', url: '/api/v1' + path, payload, headers: writeHeaders(user)});
    assert.equal(response.statusCode, status, path + ' ' + response.body);
    return response.json<unknown>();
  }
  async function get(path: string, status = 200, user: Credentials = admin) {
    const response = await f.app.inject({url: '/api/v1' + path, headers: {cookie: user.cookie}});
    assert.equal(response.statusCode, status, path + ' ' + response.body);
    return response.json<unknown>();
  }
  function plan(query: object, entities: object[] = []) {
    intent = {action: 'query', query, entities, question: null};
  }
  async function answer(question: string, clarification?: object) {
    const result = parseSchema('AiAnswer', await post('/ai/queries', {question, ...clarification}, 200));
    const fixed = parseSchema('ReportResult', await post('/reports/query', result.query, 200));
    assert.deepEqual(result.report.rows, fixed.rows);
    assert.deepEqual(result.report.coverage, fixed.coverage);
    assert.equal(result.report.sourceWatermark, fixed.sourceWatermark);
    assert.doesNotMatch(result.summary, /111%|null元|undefined/);
    return result;
  }
  const source = 'private-annual-file';
  const batchId = randomUUID();
  const coverage = (coveredFrom = start) => withTransaction(f.pool, client =>
    recordLegacyCoverage(client, {source, batchId, coveredFrom, coveredUntil: cutover, cutoverAt: cutover}));
  const legacy = {source, batchId, businessDate: '2024-12-01', evidence: {memo: '内部核对备注'}};
  return {pool: f.pool, login: f.login, post, get, plan, answer, plans, explanations, legacy, coverage};
}

test('同名供应商经澄清后合并跨年采购，退供只扣一次，采购更新不改已回答的快照', async t => {
  const f = await fixture(t);
  await f.coverage();
  const supplier = async (code: string) => parseSchema('Supplier', await f.post('/suppliers', {
    code, name: '合成商贸', contact: '合成联系人', phone: '000-7700', address: '合成站点', note: '只供内部查看',
  }));
  const a = await supplier('0007'), b = await supplier('0008');
  const historical = {...f.legacy, supplierId: a.id, partyName: '历史商贸名称'};
  const original = await withTransaction(f.pool, async client => {
    const id = await importLegacyDocument(client, {...historical, kind: 'purchase', originalNo: '0002', amount: '100.00'});
    await importLegacyDocument(client, {...historical, kind: 'purchase_return', originalNo: '0003', amount: '-15.00'});
    await importLegacyDocument(client, {...historical, kind: 'payment', originalNo: '0002', amount: '70.00'});
    await importLegacyDocument(client, {...historical, kind: 'purchase', supplierId: b.id, originalNo: '0004', amount: '650.00'});
    return id;
  });
  const warehouse = parseSchema('Warehouse', await f.post('/warehouses', {code: 'A', name: '甲仓'}));
  const product = parseSchema('Product', await f.post('/products', {
    code: '0001', name: '合成商品', baseUnit: {name: '瓶', defaultSalePrice: '20'},
  }));
  const draft = parseSchema('Purchase', await f.post('/purchases', {
    supplierId: a.id, warehouseId: warehouse.id, receivedAt: '2025-01-02T00:00:00+08:00',
    lines: [{productId: product.id, unitId: product.baseUnitId, quantity: 5, unitPrice: '10'}],
  }));
  const purchase = parseSchema('Purchase', await f.post('/purchases/' + draft.id + '/confirm',
    {expectedVersion: draft.version, accountVersion: 1, payment: '30.00'}));
  const question = '核对合成商贸跨年度净采购';
  f.plan(supplierQuery, [{type: 'supplier', term: '合成商贸'}]);
  const pending = parseSchema('AiClarification', await f.post('/ai/queries', {question}, 200));
  assert.deepEqual(pending.choices.map(item => item.id), [a.id, b.id]);
  assert.doesNotMatch(JSON.stringify(pending), /合成联系人|000-7700|合成站点|只供内部查看/);
  await f.post('/ai/queries', {question, clarificationRunId: pending.id, clarificationAnswer: randomUUID()}, 422);
  const result = await f.answer(question, {clarificationRunId: pending.id, clarificationAnswer: a.id});
  assert.equal(f.plans.length, 1);
  const report = parseSchema('Report_purchase_summary', result.report);
  assert.deepEqual(report.normalizedQuery.filters?.supplierIds, [a.id]);
  assert.equal(report.rows.length, 1);
  const row = report.rows[0]!;
  assert.deepEqual([row.supplierId, row.purchaseCount, row.purchaseAmount, row.returnAmount, row.netPurchaseAmount],
    [a.id, 2, '150.00', '15.00', '135.00']);
  assert.match(result.summary, /135\.00/);
  assert.equal(result.evidence.length, 3);
  assert.ok(result.evidence.some(ref => ref.entityType === 'purchase' && ref.id === purchase.id));
  assert.ok(result.evidence.some(ref => ref.entityType === 'legacy_document' && ref.id === original && ref.originalNo === '0002'));
  f.plan({kind: 'supplier_cash_flow', period}, [{type: 'supplier', term: a.code}]);
  const cash = await f.answer('查看编号 0007 供应商的跨年付款');
  const payments = parseSchema('Report_supplier_cash_flow', cash.report).rows;
  assert.deepEqual(payments.map(r => [r.origin, r.supplierId, r.kind, r.amount]), [
    ['legacy', a.id, 'payment', '70.00'], ['current', a.id, 'payment', '30.00'],
  ]);
  assert.equal(cash.evidence.length, 2);
  assert.ok(cash.evidence.some(r => r.entityType === 'legacy_document' && r.id === payments[0]!.eventId && r.id !== original));
  assert.ok(cash.evidence.some(r => r.entityType === 'supplier_entry' && r.id === payments[1]!.eventId));
  assert.doesNotMatch(JSON.stringify([f.plans, f.explanations]), /合成联系人|000-7700|合成站点|只供内部查看|历史商贸名称|内部核对备注|private-annual-file/);

  await withTransaction(f.pool, client =>
    importLegacyDocument(client, {...historical, kind: 'purchase_return', originalNo: '0005', amount: '-1.00'}));
  const current = parseSchema('Report_purchase_summary', await f.post('/reports/query', result.query, 200));
  assert.equal(current.rows[0]!.netPurchaseAmount, '134.00');
  assert.notEqual(current.sourceWatermark, report.sourceWatermark);
  const path = '/report-runs/' + report.id;
  assert.deepEqual(await f.get(path), report);
  const page = parseSchema('SourcePage', await f.get(path + '/sources?limit=1'));
  assert.ok(page.nextCursor);
  const next = parseSchema('SourcePage', await f.get(path + '/sources?limit=2&cursor=' + encodeURIComponent(page.nextCursor)));
  assert.deepEqual([...page.items, ...next.items], result.evidence);
});

test('历史缺期间和未换算明细可见，禁止用默认进价估算毛利或给出虚构同比', async t => {
  const f = await fixture(t);
  await f.coverage('2024-05-31T16:00:00.000Z');
  const customer = parseSchema('Customer', await f.post('/customers', {code: 'C', name: '合成客户', phone: '000-9900'}));
  const product = parseSchema('Product', await f.post('/products', {
    code: 'P', name: '测试饮料', baseUnit: {name: '瓶', defaultSalePrice: '20', defaultReceiptCost: '12'},
  }));
  const item = {productId: product.id, productName: '旧饮料', unitId: product.baseUnitId};
  await withTransaction(f.pool, client => importLegacyDocument(client, {
    ...f.legacy, customerId: customer.id, partyName: '原系统客户', kind: 'sale', originalNo: '0010', amount: '100.00',
    lines: [
      {...item, unitName: '瓶', quantityText: '2', multiplierBase: 1, quantityBase: 2, amount: '40.00', verified: true},
      {...item, unitName: '旧包装', quantityText: '1.5', amount: '60.00', verified: false},
    ],
  }));
  f.plan({kind: 'sales_summary', period: {...period, end: cutover}});
  const historical = await f.answer('查看切换前的销售和毛利');
  const summary = parseSchema('Report_sales_summary', historical.report);
  assert.equal(summary.coverage?.historyGaps, true);
  assert.equal(summary.coverage?.unconvertedLines, 1);
  assert.equal(summary.coverage?.missingCosts, 2);
  const row = summary.rows[0]!;
  assert.deepEqual([row.netSalesAmount, row.salesCostAmount, row.grossProfit, row.grossMarginPercent, row.profitCoverage],
    ['100.00', null, null, null, 'unavailable']);
  assert.match(historical.summary, /毛利.*不可用/);
  assert.match(historical.summary, /缺口/);
  assert.match(historical.summary, /无法核实|未换算/);
  assert.doesNotMatch(historical.summary, /毛利增长|毛利率[0-9]/);
  const compare = {kind: 'customer_product_comparison', quantityBasis: 'net',
    period: {...period, start: cutover, baselineStart: start, baselineEnd: cutover}};
  f.plan(compare);
  const comparison = await f.answer('比较切换前后两年的净销量和毛利');
  const comparisonRow = parseSchema('Report_customer_product_comparison', comparison.report).rows[0]!;
  assert.deepEqual([comparisonRow.baselineNetQuantityBase, comparisonRow.currentNetQuantityBase, comparisonRow.changePercent,
    comparisonRow.unconvertedLines], [2, 0, null, 1]);
  assert.match(comparison.summary, /缺少原始成本.*不估算历史毛利|历史毛利.*不可用/);
  assert.match(comparison.summary, /无法核实|未换算/);
  assert.doesNotMatch(comparison.summary, /-100\.00%|毛利增长/);
  assert.equal(comparison.evidence.length, 1);
  f.plan({...compare, filters: {decreasesOnly: true}});
  const decreases = await f.answer('筛出两年间净销量下降的商品');
  assert.deepEqual(decreases.report.rows, []);
  assert.equal(decreases.report.coverage?.unconvertedLines, 1);
  assert.match(decreases.summary, /无法核实|未换算/);
  f.plan({kind: 'price_trend', period: {...period, start: cutover}});
  const empty = await f.answer('查看切换后的价格趋势');
  assert.deepEqual(empty.report.rows, []);
  assert.deepEqual(empty.evidence, []);
  assert.match(empty.summary, /没有匹配|无数据/);
  assert.doesNotMatch(JSON.stringify([f.plans, f.explanations]), /000-9900|原系统客户|内部核对备注|private-annual-file/);
});

test('旧单缺覆盖记录时仍注明历史缺口，旧主体原文不传给模型', async t => {
  const f = await fixture(t);
  const supplier = parseSchema('Supplier', await f.post('/suppliers', {code: 'S2', name: '验收商贸'}));
  await withTransaction(f.pool, client => importLegacyDocument(client, {
    ...f.legacy, supplierId: supplier.id, kind: 'payment', originalNo: '0050', amount: '15.00',
    partyName: '旧商贸 合成联络号 000-7755',
  }));
  f.plan({kind: 'supplier_cash_flow', period});
  const result = await f.answer('核对跨年度付款明细');
  assert.equal(result.report.rows.length, 1);
  assert.doesNotMatch(JSON.stringify([f.plans, f.explanations]), /000-7755|内部核对备注|private-annual-file/);
  assert.equal(result.report.coverage?.historyGaps, true);
  assert.match(result.summary, /缺口/);
});

test('模型只能按获准维度查询，员工不可调用 AI 或读取已生成的跨期结果和来源', async t => {
  const f = await fixture(t);
  await f.coverage();
  const supplier = parseSchema('Supplier', await f.post('/suppliers', {code: 'S1', name: '验收商贸'}));
  const question = '查看跨年度净采购';
  for (const query of [
    {...supplierQuery, filters: {supplierIds: [supplier.id]}},
    {...supplierQuery, filters: {phone: '000-7700'}},
    {...supplierQuery, groupBy: ['customer']},
    {kind: 'supplier_contacts', period},
  ]) {
    f.plan(query);
    const error = parseSchema('ApiError', await f.post('/ai/queries', {question}, 422));
    assert.equal(error.code, 'UNSUPPORTED_QUERY');
  }
  f.plan(supplierQuery, [{type: 'supplier', term: 'S1'}]);
  const result = await f.answer(question);
  assert.deepEqual(result.report.rows, []);
  await f.post('/users', {loginName: 'history-viewer', password, role: 'employee'});
  const employee = await f.login('history-viewer');
  const calls = f.plans.length;
  const path = '/report-runs/' + result.report.id;
  for (const response of [
    await f.post('/ai/queries', {question}, 403, employee),
    await f.post('/reports/query', supplierQuery, 403, employee),
    await f.get(path, 403, employee),
    await f.get(path + '/sources', 403, employee),
  ]) assert.equal(parseSchema('ApiError', response).code, 'FORBIDDEN');
  assert.equal(f.plans.length, calls);
});
