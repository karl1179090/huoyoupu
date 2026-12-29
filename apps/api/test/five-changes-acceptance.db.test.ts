import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test, {type TestContext} from 'node:test';
import {parseSchema} from '@huoyoupu/contracts';
import {migrate, withTransaction} from '@huoyoupu/database';
import {createTestDatabase} from '@huoyoupu/database/testing';
import {canonical, digest, type Manifest, type Sheet} from '../../../scripts/legacy-migration/input.js';
import {inspect} from '../../../scripts/legacy-migration/plan.js';
import {simulate} from '../../../scripts/legacy-migration/runner.js';
import type {ModelAdapter} from '../src/modules/ai/model.js';
import {importLegacyDocument, recordLegacyCoverage} from '../src/modules/legacy/import.js';
import {getReportRun} from '../src/modules/reporting/service.js';
import {shanghaiInstant, shanghaiParts} from '../src/modules/reporting/query.js';
import {apiFixture, password, writeHeaders} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

test('012 旧库增量升级保留原迁移指纹、既有报表和 XC 流水，重跑不重复执行', async t => {
  const old = await mkdtemp(join(tmpdir(), 'huoyoupu-before-upgrade-'));
  t.after(() => rm(old, {recursive: true, force: true}));
  const migrations = new URL('../../../packages/database/migrations/', import.meta.url);
  const names = (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort();
  for (const file of names.filter(name => name < '013_')) {
    await copyFile(new URL(file, migrations), join(old, file));
  }
  const db = await createTestDatabase({migrationsDirectory: old});
  t.after(db.cleanup);
  const prior = async () => (await db.pool.query("SELECT * FROM schema_migrations WHERE name < '013_' ORDER BY name")).rows;
  const baseline = await prior();
  assert.equal(baseline.length, 12);
  await db.pool.query("SELECT setval('sales_order_number_seq', 54321, true)");
  // A report issued before coverage metadata existed must survive without invented coverage.
  const actor = randomUUID(), reportId = randomUUID();
  const row = {
    periodStart: '2024-12-31T16:00:00Z', periodEnd: '2025-01-31T16:00:00Z', orderCount: 1,
    grossSalesAmount: '12.00', returnAmount: '2.00', netSalesAmount: '10.00', grossProfit: '5.00',
    salesCostAmount: '6.00', returnCostCreditAmount: '1.00', receiptAmount: '0.00', refundAmount: '0.00',
  };
  await db.pool.query(`INSERT INTO users(id,login_name,normalized_login_name,password_hash,role)
    VALUES ($1,'old-admin','old-admin','synthetic','admin')`, [actor]);
  await db.pool.query(`INSERT INTO report_runs(id,kind,query_hash,normalized_query,as_of,source_watermark,
    rows_snapshot,source_manifest,created_by,expires_at) VALUES($1,'sales_summary','fixture',
    '{"kind":"sales_summary"}',now(),'original',$2,'[]',$3,now()+interval '1 day')`, [reportId, JSON.stringify([row]), actor]);
  const applied = await migrate(db.pool);
  assert.deepEqual(applied, names.slice(12));
  assert.equal(applied[0]?.slice(0, 4), '013_');
  assert.deepEqual(await migrate(db.pool), []);
  assert.deepEqual(await prior(), baseline);
  const saved = parseSchema('Report_sales_summary', await getReportRun(db.pool, reportId));
  assert.equal(saved.coverage, undefined);
  assert.deepEqual(saved.rows, [row]);
  assert.equal((await db.pool.query("SELECT nextval('sales_order_number_seq') AS serial")).rows[0].serial, '54322');
});

async function setup(t: TestContext, model?: ModelAdapter) {
  const f = await apiFixture(model ? {ai: {model}} : {});
  t.after(f.cleanup);
  const admin = await f.login();
  const submit = (path: string, payload: object, key = randomUUID()) => f.app.inject({
    method: 'POST', url: '/api/v1' + path, headers: writeHeaders(admin, key), payload,
  });
  async function post(path: string, payload: object, status = 201, key = randomUUID()) {
    const response = await submit(path, payload, key);
    assert.equal(response.statusCode, status, path + ' ' + response.body);
    return response.json<unknown>();
  }
  async function read(path: string, cookie = admin.cookie, status = 200) {
    const response = await f.app.inject({url: '/api/v1' + path, headers: {cookie}});
    assert.equal(response.statusCode, status, path + ' ' + response.body);
    return response.json<unknown>();
  }
  async function replay(path: string, payload: object, status = 201) {
    const key = randomUUID();
    const first = await post(path, payload, status, key);
    const second = await submit(path, payload, key);
    assert.equal(second.statusCode, status, second.body);
    assert.equal(second.headers['idempotency-replayed'], 'true');
    assert.deepEqual(second.json(), first);
    return first;
  }
  const customer = parseSchema('Customer', await post('/customers', {code: '0001', name: '验收新名称', priceTier: 'wholesale'}));
  await post('/customers/' + customer.id + '/addresses', {contactName: '验收收货人', address: '合成地址', isDefault: true});
  const product = parseSchema('Product', await post('/products', {
    code: '0009', name: '验收饮料', baseUnit: {name: '瓶', defaultSalePrice: '6'},
    units: [{name: '件', multiplierBase: 12, defaultSalePrice: '38', wholesalePrice: '32'}],
  }));
  const warehouse = parseSchema('Warehouse', await post('/warehouses', {code: 'A', name: '甲仓'}));
  const item = {warehouseId: warehouse.id, productId: product.id, unitId: product.units.find(unit => unit.name === '件')!.id};
  const quote = async (unitId = item.unitId) => parseSchema('PriceQuote',
    await read(`/customers/${customer.id}/price-quote?productId=${product.id}&unitId=${unitId}`));
  const stock = async (warehouseId = warehouse.id) => (await f.pool.query(
    'SELECT quantity_base::int AS quantity, cost_amount AS cost FROM stock_balances WHERE warehouse_id=$1 AND product_id=$2',
    [warehouseId, product.id])).rows;
  const balance = async () => parseSchema('CustomerBalance', await read(`/customers/${customer.id}/balance`));
  const sale = async (quantity: number | string) => parseSchema('OrderAdmin', await post('/orders', {
    customerId: customer.id, discountAmount: '0.00', roundOffAmount: '0.00',
    lines: [{...item, clientLineId: 'pack', allocationMode: 'auto', quantity, unitPrice: '32'}],
  }));
  return {pool: f.pool, login: f.login, read, post, submit, replay, customer, product, item, quote, stock, balance, sale};
}

async function supply(f: Awaited<ReturnType<typeof setup>>) {
  const supplier = parseSchema('Supplier', await f.post('/suppliers', {code: 'S1', name: '验收供货方'}));
  const path = '/suppliers/' + supplier.id;
  const balance = async () => parseSchema('SupplierBalance', await f.read(path + '/balance'));
  const receivedAt = '2025-06-21T00:00:00Z';
  const input = {supplierId: supplier.id, warehouseId: f.item.warehouseId, receivedAt};
  return {path, balance, input};
}

test('预付、分仓及运费入批，销售半件、混合退货和退供退款分别守恒', async t => {
  const f = await setup(t);
  const supplier = await supply(f);
  const warehouse = parseSchema('Warehouse', await f.post('/warehouses', {code: 'B', name: '乙仓'}));
  const prepaid = parseSchema('SupplierBalance', await f.replay(supplier.path + '/payments', {
    expectedVersion: (await supplier.balance()).version, amount: '100.00', prepayment: true, effectiveAt: '2025-05-01T00:00:00Z',
  }));
  assert.equal(prepaid.net, '-100.00');
  const purchase = parseSchema('Purchase', await f.post('/purchases', {
    ...supplier.input, lines: [
      {...f.item, quantity: '2.5', unitPrice: '24'},
      {...f.item, warehouseId: warehouse.id, quantity: 2, unitPrice: '20'},
    ], fees: [{name: '第三方运费', amount: '10.00', payee: 'external', capitalize: true}],
  }));
  assert.deepEqual(await f.stock(), []);
  const original = '/purchases/' + purchase.id;
  const received = parseSchema('Purchase', await f.replay(original + '/confirm', {
    expectedVersion: purchase.version, accountVersion: prepaid.version, credit: '100.00',
  }));
  assert.equal(received.payable, '100.00');
  assert.equal((await supplier.balance()).net, '0.00');
  assert.deepEqual(await f.stock(), [{quantity: 30, cost: '66.00'}]);
  assert.deepEqual(await f.stock(warehouse.id), [{quantity: 24, cost: '44.00'}]);
  const second = received.lines.find(row => row.warehouseId === warehouse.id)!;
  const returned = parseSchema('PurchaseReturn', await f.replay(original + '/returns', {
    supplierId: supplier.input.supplierId, accountVersion: (await supplier.balance()).version,
    returnedAt: '2025-07-01T00:00:00Z', reason: '退乙仓一件',
    lines: [{...f.item, warehouseId: warehouse.id, batchId: second.batchId, purchaseLineId: second.id, quantity: 1, unitPrice: '20'}],
  }));
  assert.deepEqual([returned.amount, returned.costAmount], ['20.00', '22.00']);
  const credit = await supplier.balance();
  assert.equal(credit.net, '-20.00');
  const refund = parseSchema('SupplierBalance', await f.replay(supplier.path + '/refunds', {
    expectedVersion: credit.version, amount: '12.00', effectiveAt: '2025-07-02T00:00:00Z',
  }));
  assert.equal(refund.net, '-8.00');
  assert.deepEqual(await f.stock(warehouse.id), [{quantity: 12, cost: '22.00'}]);

  const offer = await f.quote();
  assert.deepEqual([offer.source, offer.unitPrice], ['tier', '32.000000']);
  const draft = await f.sale('2.5');
  const path = '/orders/' + draft.id;
  const order = parseSchema('OrderAdmin', await f.replay(path + '/confirm', {expectedVersion: draft.version}, 200));
  const line = order.lines[0]!;
  assert.deepEqual([line.quantity, line.quantityBase, line.netAmount, line.costAmount], ['2.5', 30, '80.00', '66.00']);
  assert.equal((await f.balance()).netBalance, '80.00');
  assert.equal((await f.quote()).sourceOrderId, order.id);
  const partial = parseSchema('SalesReturn', await f.replay(path + '/returns', {
    expectedVersion: order.version, reason: '半件退货', lines: [{lineId: line.id, unitId: line.unitId, quantity: '0.5'}],
  }));
  assert.deepEqual([partial.lines[0]!.quantityBase, partial.returnAmount], [6, '16.00']);
  assert.equal((await f.balance()).netBalance, '64.00');
  const rejected = await f.submit(path + '/returns', {
    expectedVersion: partial.orderVersion, reason: '超过剩余可退量', lines: [{lineId: line.id, quantityBase: 25}],
  });
  assert.ok([409, 422].includes(rejected.statusCode), rejected.body);
  const final = parseSchema('SalesReturn', await f.post(path + '/returns', {
    expectedVersion: partial.orderVersion, reason: '余量退清', lines: [{lineId: line.id, quantityBase: 24}],
  }));
  assert.equal(final.returnAmount, '64.00');
  assert.equal((await f.quote()).source, 'tier');
  assert.equal((await f.balance()).netBalance, '0.00');
  assert.deepEqual(await f.stock(), [{quantity: 0, cost: '0.00'}]);
  assert.equal((await supplier.balance()).net, '-8.00');

  const period = {mode: 'custom', start: '2025-04-30T16:00:00Z', end: '2025-07-31T16:00:00Z'};
  const filters = {supplierIds: [supplier.input.supplierId]};
  const summary = parseSchema('Report_purchase_summary', await f.post('/reports/query', {
    kind: 'purchase_summary', period, filters,
  }, 200)).rows[0]!;
  assert.deepEqual([summary.purchaseAmount, summary.returnAmount, summary.netPurchaseAmount], ['100.00', '20.00', '80.00']);
  const paid = parseSchema('Report_supplier_cash_flow', await f.post('/reports/query', {
    kind: 'supplier_cash_flow', period, filters,
  }, 200));
  assert.deepEqual(paid.rows.map(row => [row.kind, row.amount]).sort(), [['payment', '100.00'], ['refund', '12.00']]);
});

test('销售确认和退供同时争用最后一批，只有获胜方产生库存及往来变化', async t => {
  const f = await setup(t);
  const supplier = await supply(f);
  const purchase = parseSchema('Purchase', await f.post('/purchases', {
    ...supplier.input, lines: [{...f.item, quantity: 1, unitPrice: '24'}],
  }));
  const path = '/purchases/' + purchase.id;
  const confirmed = parseSchema('Purchase', await f.post(path + '/confirm', {
    expectedVersion: purchase.version, accountVersion: (await supplier.balance()).version,
  }));
  const line = confirmed.lines[0]!;
  const draft = await f.sale(1);
  const accountVersion = (await supplier.balance()).version;
  const [sale, returned] = await Promise.all([
    f.submit('/orders/' + draft.id + '/confirm', {expectedVersion: draft.version}),
    f.submit(path + '/returns', {
      supplierId: supplier.input.supplierId, accountVersion, returnedAt: '2025-06-22T00:00:00Z', reason: '整批退货',
      lines: [{...f.item, quantity: 1, unitPrice: '24', purchaseLineId: line.id, batchId: line.batchId}],
    }),
  ]);
  const sold = sale.statusCode === 200;
  assert.ok(sold ? [409, 422].includes(returned.statusCode) : returned.statusCode === 201 && [409, 422].includes(sale.statusCode),
    sale.body + '\n' + returned.body);
  assert.deepEqual(await f.stock(), [{quantity: 0, cost: '0.00'}]);
  assert.equal((await f.balance()).netBalance, sold ? '32.00' : '0.00');
  assert.equal((await supplier.balance()).net, sold ? '24.00' : '0.00');
  assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM stock_movements')).rows[0].n, 2);
});

test('历史销售、留档和表格正式销售分开计量，跨期收款、退货和返库只计一次', async t => {
  const {year} = shanghaiParts(new Date());
  const start = shanghaiInstant(year - 1, 1).toISOString();
  const cutover = shanghaiInstant(year, 1).toISOString();
  const end = shanghaiInstant(year + 1, 1).toISOString();
  const sent: unknown[] = [];
  const f = await setup(t, {
    reference: 'synthetic-acceptance',
    async plan(input) {
      sent.push(input);
      return {action: 'query', entities: [], question: null, query: {kind: 'sales_summary', period: {mode: 'custom', start, end}}};
    },
    async explain(input) {
      sent.push(input);
      return {summary: '历史交易毛利率为99%'};
    },
  });
  const customerId = f.customer.id;
  const source = 'annual', batchId = randomUUID(), legacyLineId = randomUUID();
  const businessDate = `${year - 1}-12-31`;
  const legacyDocumentId = await withTransaction(f.pool, async client => {
    await recordLegacyCoverage(client, {source, batchId, coveredFrom: start, coveredUntil: cutover, cutoverAt: cutover});
    return importLegacyDocument(client, {
      source, batchId, businessDate, customerId, kind: 'sale', originalNo: 'XC000001', originalStatus: '未收',
      partyName: '验收旧名称', evidence: {memo: '仅用于内部核对的工作表原文'}, warehouseId: f.item.warehouseId, amount: '100.00',
      lines: [{id: legacyLineId, productId: f.product.id, unitId: f.product.baseUnitId, productName: '旧饮料',
        unitName: '瓶', multiplierBase: 1, quantityText: '5', quantityBase: 5, unitPrice: '20', amount: '100.00', verified: true}],
    });
  });
  const legacyPath = '/legacy-documents/' + legacyDocumentId;
  const adminDoc = parseSchema('LegacyDocumentAdmin', await f.read(legacyPath));
  assert.equal(adminDoc.partyName, '验收旧名称');
  assert.equal((await f.balance()).netBalance, '0.00');
  assert.deepEqual(await f.stock(), []);
  await f.post('/customers/' + customerId + '/opening-balance', {
    amount: '100.00', effectiveAt: cutover, reason: '年末余额核对',
    items: [{legacyDocumentId, businessDate, amount: '100.00', reason: '旧单未收'}],
  });
  await f.post('/receipts', {
    kind: 'opening', warehouseId: f.item.warehouseId, receivedAt: cutover,
    lines: [{productId: f.product.id, unitId: f.product.baseUnitId, quantity: 10, unitCost: '6'}],
  });
  const preview = async (kind: string, csv: string) => parseSchema('TransferImportBatch',
    await f.post('/transfer/imports', {kind, format: 'csv', fileName: kind + '.csv', contentBase64: Buffer.from(csv).toString('base64')}));
  const archive = await preview('archivedBills', [
    '客户名称,账单日期,总金额,原单号,商品名称,单位,数量,单价,行金额',
    `验收新名称,${businessDate},999.00,XC000001,验收饮料,瓶,1,999,999`,
  ].join('\n'));
  const saved = parseSchema('TransferImportBatch', await f.replay('/transfer/imports/' + archive.id + '/commit', {version: archive.version}, 200));
  const archivePath = '/archived-bills/' + saved.items[0]!.result!.id;
  assert.equal(parseSchema('ArchivedBillDetail', await f.read(archivePath)).totalAmount, '999.00');
  const price = await f.quote(f.product.baseUnitId);
  assert.deepEqual([price.source, price.unitPrice], ['legacy', '20.000000']);
  const pending = await preview('salesOrders', '表内订单编号,客户编码,商品编码,数量,仓库编码,单位,单价\nXC000001,0001,0009,5,A,瓶,10');
  const item = pending.items[0]!;
  assert.deepEqual(await f.stock(), [{quantity: 10, cost: '60.00'}]);
  assert.equal((await f.balance()).netBalance, '100.00');
  const committed = parseSchema('TransferImportItem', await f.replay(`/transfer/imports/${pending.id}/items/${item.id}/confirm`,
    {version: item.version}, 200));
  const order = parseSchema('OrderAdmin', await f.read('/orders/' + committed.result!.id));
  assert.equal(order.orderNo, 'XC000001');
  assert.notEqual(order.id, legacyDocumentId);
  assert.equal((await f.quote(f.product.baseUnitId)).sourceOrderId, order.id);
  assert.deepEqual(await f.stock(), [{quantity: 5, cost: '30.00'}]);
  assert.equal((await f.balance()).netBalance, '150.00');

  const payment = parseSchema('CashEvent', await f.replay('/cash-events', {
    kind: 'receipt', method: 'cash', customerId, amount: '125.00', occurredAt: new Date().toISOString(), allocationMode: 'auto',
  }));
  assert.equal(payment.balance.netBalance, '25.00');
  assert.equal(payment.allocations.find(row => row.openingItemId)?.amount, '100.00');
  assert.equal(payment.allocations.find(row => row.orderId === order.id)?.amount, '25.00');
  const returned = parseSchema('IndependentReturn', await f.replay('/independent-returns', {
    kind: 'legacy', customerId, legacyLineId, expectedVersion: 1, quantityBase: 2, reason: '旧售退两瓶', verification: '原单和历史已退核对',
  }));
  assert.deepEqual([returned.amount, returned.originalCost, returned.creditLimit], ['40.00', null, '0.00']);
  assert.equal((await f.balance()).netBalance, '-15.00');
  assert.deepEqual(await f.stock(), [{quantity: 5, cost: '30.00'}]);
  const actual = parseSchema('IndependentReturn', await f.replay('/independent-returns/' + returned.id + '/dispositions', {
    expectedVersion: returned.version, quantityBase: 1, reason: '先返一瓶', warehouseId: f.item.warehouseId, unitCost: '4',
  }));
  assert.equal(actual.pendingBase, 1);
  assert.deepEqual(await f.stock(), [{quantity: 6, cost: '34.00'}]);
  const refund = parseSchema('CashEvent', await f.replay('/cash-events', {
    kind: 'refund', method: 'cash', customerId, amount: '15.00', occurredAt: new Date().toISOString(),
  }));
  assert.equal(refund.balance.netBalance, '0.00');
  await f.post('/users', {loginName: 'acceptance-reader', password, role: 'employee'});
  const employee = await f.login('acceptance-reader');
  const visible = parseSchema('LegacyDocumentPublic', await f.read(legacyPath, employee.cookie));
  assert.equal(visible.originalNo, order.orderNo);
  assert.equal(visible.partyName, '验收旧名称');
  for (const path of [archivePath, '/transfer/imports/' + pending.id, '/purchases', '/suppliers', '/independent-returns/' + returned.id]) {
    const error = parseSchema('ApiError', await f.read(path, employee.cookie, 403));
    assert.equal(error.code, 'FORBIDDEN');
  }
  const template = parseSchema('PrintTemplate', await f.post('/print-templates', {name: '历史联', config: printConfig}));
  const previewPath = legacyPath + '/print-data?templateVersionId=' + template.currentTemplateVersionId;
  const print = parseSchema('LegacyPrintData', await f.read(previewPath, employee.cookie));
  assert.equal(print.label, '历史单据');
  assert.deepEqual(print.document, visible);
  assert.deepEqual(await f.stock(), [{quantity: 6, cost: '34.00'}]);
  assert.equal((await f.balance()).netBalance, '0.00');

  const report = async (from: string, to: string) => parseSchema('Report_sales_summary',
    await f.post('/reports/query', {kind: 'sales_summary', period: {mode: 'custom', start: from, end: to}}, 200)).rows[0]!;
  const old = await report(start, cutover);
  assert.deepEqual([old.grossSalesAmount, old.grossProfit, old.grossMarginPercent, old.profitCoverage],
    ['100.00', null, null, 'unavailable']);
  const current = await report(cutover, end);
  assert.deepEqual([current.netSalesAmount, current.receiptAmount, current.refundAmount], ['10.00', '125.00', '15.00']);
  const total = await report(start, end);
  assert.deepEqual([total.grossSalesAmount, total.returnAmount, total.netSalesAmount, total.grossProfit],
    ['150.00', '40.00', '110.00', '20.00']);
  assert.deepEqual([total.profitSalesAmount, total.grossMarginPercent, total.profitCoverage], ['50.00', '40.00', 'partial']);
  const answer = parseSchema('AiAnswer', await f.post('/ai/queries', {question: '核对跨期销售净额及毛利'}, 200));
  const frozen = parseSchema('Report_sales_summary', answer.report);
  assert.deepEqual(frozen.rows, [total]);
  assert.deepEqual(await f.read('/report-runs/' + frozen.id), frozen);
  assert.ok(answer.evidence.some(ref => ref.entityType === 'legacy_document' && ref.id === legacyDocumentId));
  assert.ok(answer.evidence.some(ref => ref.entityType === 'independent_return' && ref.id === returned.id));
  assert.doesNotMatch(answer.summary, /99%|null元/);
  assert.doesNotMatch(JSON.stringify(sent), /仅用于内部核对的工作表原文|验收收货人|合成地址/);
});

test('两年度试算保留重复明细及同号资金，按最终快照建账并整批回滚', async t => {
  const f = await apiFixture();
  t.after(f.cleanup);
  const target = randomUUID();
  await f.pool.query("INSERT INTO legacy_migration_target(id,purpose) VALUES($1,'sandbox')", [target]);
  const manifest: Manifest = {
    source: 'rehearsal', cutoff: '2025-01-01T00:00:00+08:00', stoppedAt: '2024-12-31T23:59:00+08:00',
    workbooks: [2023, 2024].map(year => ({path: year + '.xlsx', year, from: year + '-01-01', to: year + '-12-31'})),
    adjustments: [],
  };
  function book(year: number): Sheet[] {
    const first = year === 2023;
    const sale = ['0007', '2024-03-01', '2', '瓶', '40.00', '0001', '0009', '20', 'A'];
    const rows: Record<string, string[][]> = {
      客户: [['0001', '样例客户']], 商品: [['0009', '样例商品', '瓶']],
      库存: first ? [['0009', 'A', '瓶', '7', '21']] :
        [['0009', 'A', '瓶', '3', '10'], ['0009', 'B', '瓶', '12', '24']],
      客户欠款: [['0001', first ? '100' : '130']],
      销售出库: first ? [] : [sale, sale], 销售收款: first ? [] : [['0007', '2024-03-02', '50', '0001']],
    };
    // Supply headers independently of the importer, including a different column order on both years.
    const headers = {
      客户: '编号,名称', 供应商: '编号,名称', 商品: '编号,名称,单位',
      销售出库: '单号,日期,数量,单位,金额,客户编号,商品编号,单价,仓库', 采购入库: '日期,单号,金额,单位,数量',
      销售收款: '单号,日期,金额,客户编号', 采购付款: '单号,日期,金额',
      其它入库: '单号,日期', 其它出库: '单号,日期', 生产组装: '日期,单号', 转仓调拨: '日期,单号', 库存调整: '单号,日期',
      库存: '商品编号,仓库,单位,数量,金额', 客户欠款: '客户编号,余额', 供应商欠款: '供应商编号,余额',
    };
    return Object.entries(headers).map(([name, header]) => ({
      name, rows: [header.split(','), ...(rows[name] ?? [])].map((values, index) => ({values, row: index + 1, numericColumns: []})),
    }));
  }
  const books = [book(2023), book(2024)];
  const draft = inspect(manifest, books);
  assert.equal(draft.stats.length, 30);
  const pending = draft.problems.filter(item => item.severity !== 'info');
  assert.equal(pending.length, 1, JSON.stringify(pending));
  const review = pending[0]!;
  assert.equal(review.severity, 'review');
  manifest.adjustments.push({
    key: review.key!, fingerprint: review.fingerprint!, reviewer: '合成验收人', reviewedAt: '2025-01-01T00:10:00+08:00',
    reason: '核对跨年未收', value: {items: [
      {amount: '100.00', businessDate: '2023-12-31', reason: '更早未收，经核实无单号'},
      {amount: '30.00', businessDate: '2024-03-01', originalNo: '0007', reason: '本年部分收款后余额'},
    ]},
  });
  const plan = inspect(manifest, books);
  assert.deepEqual(plan.problems.filter(problem => problem.severity !== 'info'), []);
  assert.equal(plan.stocks[0]!.unitCost, '3.333333');
  assert.equal(plan.accounts.at(-1)!.discrepancy, '0.00');
  const run = {plan, target, actorId: f.admin.id, fingerprint: digest(canonical(plan))};
  const trial = await simulate(f.pool, run);
  assert.deepEqual(await simulate(f.pool, run), trial);
  assert.deepEqual([trial.report.documents, trial.report.lines], [2, 2]);
  assert.deepEqual(trial.report.accounts, [{kind: '客户', code: '0001', balance: '130.00'}]);
  assert.deepEqual(trial.report.stocks, [
    {warehouse: 'A', product: '0009', quantity_base: '3', cost_amount: '10.00'},
    {warehouse: 'B', product: '0009', quantity_base: '12', cost_amount: '24.00'},
  ]);
  assert.equal((await f.pool.query(`SELECT (SELECT count(*) FROM legacy_documents)
    + (SELECT count(*) FROM sales_orders) + (SELECT count(*) FROM cash_events)
    + (SELECT count(*) FROM stock_movements) + (SELECT count(*) FROM customer_ledger_entries)
    + (SELECT count(*) FROM legacy_migration_batches) AS n`)).rows[0].n, '0');
});
