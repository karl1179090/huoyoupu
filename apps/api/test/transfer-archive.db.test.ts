import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {withTransaction} from '@huoyoupu/database';
import type {OperationContext} from '../src/lib/security.js';
import type {ModelAdapter} from '../src/modules/ai/model.js';
import * as catalog from '../src/modules/catalog/service.js';
import {recordCash} from '../src/modules/finance/cash.js';
import {financePort, readBalance} from '../src/modules/finance/core.js';
import {createReceipt} from '../src/modules/inventory/service.js';
import {shanghaiInstant, shanghaiParts} from '../src/modules/reporting/query.js';
import {queryReport} from '../src/modules/reporting/service.js';
import {confirmOrder} from '../src/modules/sales/confirm.js';
import {createDraft} from '../src/modules/sales/drafts.js';
import {historicalPrice} from '../src/modules/sales/reads.js';
import {apiFixture, writeHeaders} from './helpers.js';

type Fixture = Awaited<ReturnType<typeof apiFixture>>;

async function archiveApi(f: Fixture) {
  const credentials = await f.login();
  const read = (url: string) => f.app.inject({url: `/api/v1${url}`, headers: {cookie: credentials.cookie}});
  const write = (url: string, payload: object) => f.app.inject({
    method: 'POST', url: `/api/v1${url}`, headers: writeHeaders(credentials), payload,
  });
  const preview = async (csv: string) => {
    const response = await write('/transfer/imports', {
      kind: 'archivedBills', format: 'csv', fileName: '历史账单.csv', contentBase64: Buffer.from(csv).toString('base64'),
    });
    assert.equal(response.statusCode, 201, response.body);
    return parseSchema('TransferImportBatch', response.json());
  };
  const commit = (batch: SchemaValue<'TransferImportBatch'>) => write(`/transfer/imports/${batch.id}/commit`, {version: batch.version});
  const submitted = async (batch: SchemaValue<'TransferImportBatch'>) => {
    const response = await commit(batch);
    assert.equal(response.statusCode, 200, response.body);
    return parseSchema('TransferImportBatch', response.json());
  };
  const list = async (query = '') => {
    const response = await read(`/archived-bills${query}`);
    assert.equal(response.statusCode, 200, response.body);
    return parseSchema('ArchivedBillPage', response.json());
  };
  const detail = async (id: string) => {
    const response = await read(`/archived-bills/${id}`);
    assert.equal(response.statusCode, 200, response.body);
    return parseSchema('ArchivedBillDetail', response.json());
  };
  return {read, write, preview, commit, submitted, list, detail};
}

test('archive imports retain original headers and optional lines, with stable date and text filters', async t => {
  const f = await apiFixture();
  t.after(f.cleanup);
  const api = await archiveApi(f);
  const minimal = await api.preview('客户名称,账单日期,总金额\n未建档甲,2020-02-28,0\n');
  assert.deepEqual(await api.list(), {items: [], nextCursor: null});
  const first = await api.submitted(minimal);
  const firstDetail = await api.detail(first.items[0]!.result!.id);
  assert.equal(firstDetail.customerName, '未建档甲');
  assert.equal(firstDetail.billDate, '2020-02-28');
  assert.equal(firstDetail.totalAmount, '0.00');
  assert.ok(Date.parse(firstDetail.createdAt) > Date.parse(firstDetail.billDate));
  assert.equal(firstDetail.originalNumber, null);
  assert.equal(firstDetail.remark, null);
  assert.equal(firstDetail.hasLines, false);
  assert.deepEqual(firstDetail.lines, []);
  assert.deepEqual(await api.submitted(minimal), first);

  const groupedCsv = [
    '客户名称,账单日期,总金额,表内订单编号,原单号,单据备注,商品名称,单位,数量,单价,行金额',
    ',2020/2/29,100.00,001, 000099 ,"保留备注,原文", 未建档商品 , 件 ,1.500,33.326667,49.99',
    ' 未建档客户 ,2020-02-29,100,001,,,,盒,1.000,50,50',
    '未建档丙,2020-02-28,17.90,,other,,',
  ].join('\n');
  const preview = await api.preview(groupedCsv);
  assert.deepEqual(preview.items.map(item => item.sourceRows), [[2, 3], [4]]);
  assert.deepEqual(preview.items.map(item => item.issues.map(issue=>issue.code)), [['ARCHIVE_TOTAL_MISMATCH'], []]);
  const committed = await api.submitted(preview);
  const id = committed.items[0]!.result!.id;
  const bill = await api.detail(id);
  assert.equal(bill.originalNumber, ' 000099 ');
  assert.equal(bill.customerName, ' 未建档客户 ');
  assert.equal(bill.billDate, '2020-02-29');
  assert.equal(bill.totalAmount, '100.00');
  assert.equal(bill.remark, '保留备注,原文');
  assert.equal(bill.hasLines, true);
  assert.deepEqual(bill.lines.map(({id: _id, ...line}) => line), [
    {sourceRow: 2, productName: ' 未建档商品 ', unit: ' 件 ', quantity: '1.500', unitPrice: '33.326667', lineAmount: '49.99'},
    {sourceRow: 3, productName: null, unit: '盒', quantity: '1.000', unitPrice: '50', lineAmount: '50.00'},
  ]);
  const query = new URLSearchParams({dateFrom: '2020-02-29', dateTo: '2020-02-29', customerName: '档客户', originalNumber: '0099'});
  const filtered = await api.list(`?${query}`);
  assert.deepEqual(filtered.items.map(item => item.id), [id]);
  const firstPage = await api.list('?limit=1');
  assert.deepEqual(firstPage.items.map(item => item.id), [id]);
  assert.ok(firstPage.nextCursor);
  const secondPage = await api.list(`?limit=2&cursor=${firstPage.nextCursor}`);
  assert.equal(new Set([...firstPage.items, ...secondPage.items].map(item => item.id)).size, 3);
  assert.equal((await api.read('/archived-bills?dateFrom=2020-03-01&dateTo=2020-02-29')).statusCode, 400);
  assert.equal((await api.read('/archived-bills?dateFrom=2020-02-30')).statusCode, 400);
  assert.equal((await api.read(`/archived-bills?originalNumber=99&cursor=${firstPage.nextCursor}`)).statusCode, 400);

  const independent = await api.submitted(await api.preview(groupedCsv));
  assert.equal(independent.items[0]?.result?.id, id);
  assert.equal((await f.pool.query('SELECT id FROM customers')).rowCount, 0);
  assert.equal((await f.pool.query('SELECT id FROM products')).rowCount, 0);
});

test('invalid archive dates and conflicting grouped headers keep the entire batch uncommitted', async t => {
  const f = await apiFixture();
  t.after(f.cleanup);
  const api = await archiveApi(f);
  const batch = await api.preview([
    '客户名称,账单日期,总金额,表内订单编号',
    '有效客户,2020-02-29,10,',
    '无效日期,2021-02-29,10,',
    '冲突一,2020-02-29,20,01',
    '冲突二,2020-02-29,30,01',
  ].join('\n'));
  const response = await api.commit(batch);
  assert.equal(response.statusCode, 422, response.body);
  const error = parseSchema('ApiError', response.json());
  assert.ok(error.details?.issues?.some(issue => issue.row === 3 && issue.column === '账单日期'));
  assert.ok(error.details?.issues?.some(issue => issue.row === 4 && issue.column === '客户名称'));
  assert.ok(error.details?.issues?.some(issue => issue.row === 5 && issue.column === '总金额'));
  const reloaded = parseSchema('TransferImportBatch', (await api.read(`/transfer/imports/${batch.id}`)).json());
  assert.equal(reloaded.status, 'failed');
  assert.equal(reloaded.summary.failed, 3);
  assert.ok(reloaded.items.every(item => item.result === null));
  assert.deepEqual(await api.list(), {items: [], nextCursor: null});
  assert.equal((await f.pool.query('SELECT id FROM archived_bill_lines')).rowCount, 0);
});

function operations(f: Fixture) {
  return <T>(work: (context: OperationContext) => Promise<T>) => withTransaction(f.pool, async client => {
    const operationId = randomUUID();
    await client.query("INSERT INTO business_operations (id, kind, actor_id) VALUES ($1, 'archive_fixture', $2)", [operationId, f.admin.id]);
    return work({client, actor: f.admin, operationId});
  });
}

test('archive data stays outside sales, stock, receivables, settlement, prices, and operating and AI reports', async t => {
  const current = shanghaiParts(new Date());
  const previous = shanghaiInstant(current.year, current.month - 1);
  const end = shanghaiInstant(current.year, current.month + 1);
  const query = {
    kind: 'sales_summary',
    period: {mode: 'custom', start: previous.toISOString(), end: end.toISOString()},
  } as const;
  const model: ModelAdapter = {
    reference: 'archive-isolation-fixture',
    async plan() { return {action: 'query', query, entities: [], question: null}; },
    async explain() { return {summary: '按日汇总销售'}; },
  };
  const f = await apiFixture({ai: {model}});
  t.after(f.cleanup);
  const api = await archiveApi(f);
  const operation = operations(f);
  const product = await withTransaction(f.pool, client => catalog.createProduct(client, {
    name: '真实库存酱油', code: 'REAL', baseUnit: {name: '瓶', defaultSalePrice: '3'},
  }));
  const customer = await withTransaction(f.pool, client => catalog.createCustomer(client, {code: 'REAL-C', name: '已建档客户'}));
  const warehouse = await withTransaction(f.pool, client => catalog.createWarehouse(client, {code: 'REAL-W', name: '主仓'}));
  const address = await withTransaction(f.pool, client => catalog.createAddress(client, customer.id, {
    contactName: '测试联系人', address: '测试地址', isDefault: true,
  }));
  await operation(context => createReceipt(context, {
    kind: 'opening', warehouseId: warehouse.id, receivedAt: '2020-01-01T00:00:00Z',
    lines: [{productId: product.id, unitId: product.baseUnitId, quantity: 5, unitCost: '1'}],
  }));
  const draft = await operation(context => createDraft(context, {
    customerId: customer.id, addressId: address.id, discountAmount: '0.00', roundOffAmount: '0.00',
    lines: [{clientLineId: 'actual-sale', productId: product.id, unitId: product.baseUnitId,
      warehouseId: warehouse.id, quantity: 2, unitPrice: '4', allocationMode: 'auto'}],
  }));
  const realOrder = await operation(context => confirmOrder(context, draft.id, draft.version, financePort));

  const stockTables = ['stock_balances', 'stock_movements', 'inventory_batches', 'sales_orders',
    'order_revisions', 'customer_ledger_entries', 'settlement_allocations', 'cash_events'];
  const businessSnapshot = async () => {
    const {asOf: _asOf, ...balance} = await readBalance(f.pool, customer.id);
    return {
      tables: await Promise.all(stockTables.map(async table => (
        await f.pool.query(`SELECT to_jsonb(source) AS row FROM ${table} AS source ORDER BY to_jsonb(source)`)
      ).rows)),
      balance,
      price: await historicalPrice(f.pool, customer.id, product.id, product.baseUnitId),
    };
  };
  const automaticSettlement = () => operation(async context => {
    await context.client.query('SAVEPOINT settlement_probe');
    const cash = await recordCash(context, {
      customerId: customer.id, kind: 'receipt', amount: '20.00', occurredAt: new Date().toISOString(), method: 'cash', allocationMode: 'auto',
    });
    const allocations = await context.client.query(`
      SELECT target_order_id, amount::text FROM settlement_allocations
      WHERE source_ledger_entry_id = (SELECT ledger_entry_id FROM cash_events WHERE id = $1)
    `, [cash.id]);
    await context.client.query('ROLLBACK TO SAVEPOINT settlement_probe');
    return allocations.rows;
  });
  const reports = async () => {
    const result = await queryReport(f.pool, f.admin.id, query);
    const response = await api.write('/ai/queries', {question: '这段时间的销售额是多少？'});
    assert.equal(response.statusCode, 200, response.body);
    const ai = parseSchema('AiAnswer', response.json());
    return {
      business: {rows: result.rows, watermark: result.sourceWatermark},
      ai: {rows: ai.report.rows, watermark: ai.report.sourceWatermark, evidence: ai.evidence},
    };
  };
  const before = await businessSnapshot();
  const beforeSettlement = await automaticSettlement();
  const beforeReports = await reports();
  assert.deepEqual(beforeSettlement, [{target_order_id: realOrder.id, amount: '8.00'}]);
  assert.ok(before.price);
  const businessDate = shanghaiParts(previous);
  const billDate = `${businessDate.year}-${String(businessDate.month).padStart(2, '0')}-01`;
  const archive = await api.submitted(await api.preview(
    `客户名称,账单日期,总金额,商品名称,单位,数量,单价\n${customer.name},${billDate},999.00,${product.name},瓶,9,111\n`,
  ));
  const archiveId = archive.items[0]!.result!.id;
  assert.deepEqual((await api.list(`?dateFrom=${billDate}&dateTo=${billDate}`)).items.map(item => item.id), [archiveId]);
  assert.deepEqual(await businessSnapshot(), before);
  assert.deepEqual(await automaticSettlement(), beforeSettlement);
  assert.deepEqual(await reports(), beforeReports);

  for (const path of [`/orders/${archiveId}`, `/orders/${archiveId}/print-data`]) {
    const response = await api.read(path);
    assert.equal(response.statusCode, 404, response.body);
  }
  for (const [path, payload] of [
    [`/orders/${archiveId}/confirm`, {expectedVersion: 1}],
    [`/orders/${archiveId}/void`, {expectedVersion: 1, reason: '拒绝留档单'}],
    [`/orders/${archiveId}/delivery`, {expectedVersion: 1, deliveryStatus: 'delivered'}],
    [`/orders/${archiveId}/revisions`, {expectedVersion: 1, reason: '拒绝留档单',
      lineChanges: [{op: 'set', lineId: realOrder.lines[0]!.id, unitPrice: '6'}]}],
    [`/orders/${archiveId}/returns`, {expectedVersion: 1, reason: '拒绝留档单', lines: [{lineId: realOrder.lines[0]!.id, quantityBase: 1}]}],
    [`/customers/${customer.id}/balance-applications`, {expectedVersion: before.balance.version, allocations: [{orderId: archiveId, amount: '1.00'}]}],
    ['/cash-events', {customerId: customer.id, kind: 'receipt', amount: '1.00', occurredAt: new Date().toISOString(),
      method: 'cash', allocationMode: 'manual', allocations: [{orderId: archiveId, amount: '1.00'}]}],
  ] as const) {
    const response = await api.write(path, payload);
    assert.equal(response.statusCode, 404, response.body);
  }
  assert.deepEqual(await businessSnapshot(), before);
});
