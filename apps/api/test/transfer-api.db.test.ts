import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {get} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import test, {type TestContext} from 'node:test';
import {parse} from 'csv-parse/sync';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {apiFixture, password, writeHeaders} from './helpers.js';
import {readWorkbook} from '../src/modules/transfer/spreadsheet-xlsx.js';
import {SPREADSHEET_MAX_FILE_BYTES, SPREADSHEET_UPLOAD_BODY_LIMIT} from '../src/modules/transfer/spreadsheet.js';
import {streamExport} from '../src/modules/transfer/exports.js';

const batchPath = '/api/v1/transfer/imports';
type Kind = SchemaValue<'SpreadsheetKind'>;
type Format = SchemaValue<'SpreadsheetFormat'>;

async function transferFixture(t: TestContext) {
  const f = await apiFixture();
  t.after(f.cleanup);
  const admin = await f.login();
  const read = (url: string) => f.app.inject({url, headers: {cookie: admin.cookie}});
  const write = (url: string, payload: object, key?: ReturnType<typeof randomUUID>) =>
    f.app.inject({method: 'POST', url, headers: writeHeaders(admin, key), payload});
  async function preview(kind: Kind, csv: string) {
    const response = await write(batchPath, csvPayload(kind, csv));
    assert.equal(response.statusCode, 201, response.body);
    return parseSchema('TransferImportBatch', response.json());
  }
  async function commit(batch: SchemaValue<'TransferImportBatch'>) {
    const response = await write(`${batchPath}/${batch.id}/commit`, {version: batch.version});
    assert.equal(response.statusCode, 200, response.body);
    return parseSchema('TransferImportBatch', response.json());
  }
  async function file(path: string, format: Format) {
    const result = await read(path + (path.includes('?') ? '&' : '?') + `format=${format}`);
    assert.equal(result.statusCode, 200, result.statusCode === 200 ? '' : result.body);
    assert.match(String(result.headers['content-disposition']), /attachment;.*filename\*=UTF-8''/);
    assert.equal(result.headers['cache-control'], 'no-store');
    if (format === 'csv') {
      assert.match(String(result.headers['content-type']), /^text\/csv/);
      return {values: parse(result.rawPayload, {bom: true}) as string[][], cells: undefined};
    }
    assert.equal(result.headers['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const workbook = await readWorkbook(result.rawPayload, '数据', {maxExpandedBytes: 32 * 1024 * 1024, maxRows: 1000, maxColumns: 32});
    return {values: workbook.rows.map(row => row.cells.map(cell => cell?.text ?? '')), cells: workbook.rows};
  }
  return {...f, admin, read, write, preview, commit, file};
}

function csvPayload(kind: Kind, csv: string) {
  return {kind, format: 'csv', fileName: '导入文件.csv', contentBase64: Buffer.from(csv).toString('base64')};
}

test('transfer preview and reads are admin-only, auditable, paged and idempotent', async t => {
  const f = await transferFixture(t);
  const created = await f.write('/api/v1/users', {loginName: 'worker', password, role: 'employee'});
  assert.equal(created.statusCode, 201, created.body);
  const employee = await f.login('worker');
  const payload = csvPayload('products', '商品名称,基础单位,默认售价\n饼干,盒,garbage\n米,袋,\n');
  const key = randomUUID();
  const unauthorized = await f.app.inject({method: 'POST', url: batchPath, headers: writeHeaders(employee, key), payload});
  assert.equal(unauthorized.statusCode, 403);
  const noCsrf = await f.app.inject({
    method: 'POST', url: batchPath, headers: {...writeHeaders(f.admin, key), 'x-csrf-token': 'invalid'}, payload,
  });
  assert.equal(noCsrf.statusCode, 403);
  assert.equal(noCsrf.json().code, 'CSRF_INVALID');
  const missingKey = await f.app.inject({
    method: 'POST', url: batchPath, headers: {cookie: f.admin.cookie, origin: writeHeaders(f.admin).origin, 'x-csrf-token': f.admin.csrf},
    payload,
  });
  assert.equal(missingKey.statusCode, 400);
  const first = await f.write(batchPath, payload, key);
  assert.equal(first.statusCode, 201, first.body);
  const batch = parseSchema('TransferImportBatch', first.json());
  assert.deepEqual(batch.summary, {total: 2, pending: 2, failed: 0, committed: 0, blocked: 1});
  assert.ok(batch.items[0]?.issues.some(issue => issue.row === 2 && issue.column === '零售价' && issue.severity === 'error'));
  assert.ok(batch.items[1]?.issues.some(issue => issue.row === 3 && issue.column === '零售价' && issue.severity === 'warning'));
  const replay = await f.write(batchPath, payload, key);
  assert.equal(replay.statusCode, 201, replay.body);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.deepEqual(replay.json(), first.json());
  const changed = await f.write(batchPath, {...payload, fileName: '另一个名称.csv'}, key);
  assert.equal(changed.statusCode, 409);
  assert.equal(changed.json().code, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await f.pool.query('SELECT id FROM import_batches')).rowCount, 1);
  for (const table of ['products', 'sales_orders', 'archived_bills']) {
    assert.equal((await f.pool.query(`SELECT id FROM ${table}`)).rowCount, 0);
  }
  const audit = await f.pool.query(`SELECT a.entity_id
    FROM audit_events a JOIN business_operations o ON o.id=a.operation_id
    WHERE a.entity_type='import_batch' AND o.kind='previewTransferImport' AND a.actor_id=$1`, [f.admin.user.id]);
  assert.deepEqual(audit.rows, [{entity_id: batch.id}]);
  const page = parseSchema('TransferImportBatch', (await f.read(`${batchPath}/${batch.id}?limit=1`)).json());
  assert.equal(page.items[0]?.id, batch.items[0]?.id);
  assert.ok(page.nextCursor);
  assert.equal(parseSchema('TransferImportBatch', (await f.read(
    `${batchPath}/${batch.id}?limit=1&cursor=${encodeURIComponent(page.nextCursor)}`,
  )).json()).items[0]?.id, batch.items[1]?.id);
  const outsideFirstPage = await f.preview('products', [
    '商品名称,基础单位,默认售价',
    ...Array.from({length: 50}, (_, index) => `测试商品${index},盒,1.00`),
    '非首屏商品,盒,无效',
  ].join('\n'));
  assert.equal(outsideFirstPage.items.length, 50);
  assert.ok(outsideFirstPage.items.every(item => item.issues.every(issue => issue.severity !== 'error')));
  assert.equal(outsideFirstPage.summary.blocked, 1);
  const denied = [
    `${batchPath}/${batch.id}`,
    '/api/v1/transfer/templates/products?format=csv',
    '/api/v1/products/export?format=csv',
    '/api/v1/orders/export?format=xlsx&view=summary',
    '/api/v1/archived-bills',
    `/api/v1/archived-bills/${randomUUID()}`,
    '/api/v1/archived-bills/export?format=xlsx&view=lines',
  ];
  for (const url of denied) {
    const response = await f.app.inject({url, headers: {cookie: employee.cookie}});
    assert.equal(response.statusCode, 403, url);
    assert.equal(response.headers['content-disposition'], undefined);
  }
  for (const contentBase64 of [
    Buffer.alloc(SPREADSHEET_MAX_FILE_BYTES + 1).toString('base64'),
    Buffer.alloc(SPREADSHEET_MAX_FILE_BYTES + 3).toString('base64'),
    'A'.repeat(SPREADSHEET_UPLOAD_BODY_LIMIT),
  ]) {
    const oversized = await f.write(batchPath, {...payload, contentBase64});
    assert.equal(oversized.statusCode, 413, oversized.body);
    assert.match(oversized.json().message, /4 MiB/);
  }
});

test('filtered product and archived-bill exports include all pages and preserve text and amounts', async t => {
  const f = await transferFixture(t);
  const products = Array.from({length: 205}, (_, i) => {
    const id = String(i + 1).padStart(5, '0');
    return `商品 A${i},个,${id},00${id}`;
  });
  const productBatch = await f.preview('products', [
    '商品名称,基础单位,商品编码,基础单位条码', ...products,
    '其他,瓶,88888,',
  ].join('\n'));
  const productResult = await f.commit(productBatch);
  assert.equal(productResult.summary.committed, 206);
  const formulaText = await f.write('/api/v1/products', {
    code: '99999', name: '=商品 A公式', baseUnit: {name: '箱', defaultSalePrice: '0'},
  });
  assert.equal(formulaText.statusCode, 201, formulaText.body);
  const disabledItem = productResult.items.find(item => item.sourceRows[0] === 2);
  assert.ok(disabledItem?.result);
  const disabled = await f.app.inject({
    method: 'PATCH', url: `/api/v1/products/${disabledItem.result.id}`,
    headers: writeHeaders(f.admin), payload: {expectedVersion: 1, active: false},
  });
  assert.equal(disabled.statusCode, 200, disabled.body);
  const bills = Array.from({length: 204}, (_, i) => `历史商店,${String(i + 10).padStart(6, '0')},2023-01-08,100.00,`);
  const archiveResult = await f.commit(await f.preview('archivedBills', [
    '客户名称,原单号,账单日期,总金额,商品名称,行金额',
    ...bills, '历史商店,000001,2023-01-08,100.00,原商品,99.99', '历史商店,000999,2024-01-08,1.00,',
  ].join('\n')));
  assert.equal(archiveResult.summary.committed, 206);
  for (const format of ['csv', 'xlsx'] as const) {
    const productsExport = await f.file('/api/v1/products/export?q=%E5%95%86%E5%93%81%20A&includeInactive=false', format);
    assert.equal(productsExport.values.length, 206);
    const codeRow = productsExport.values.findIndex(row => row[0] === '00002');
    assert.ok(codeRow > 0);
    assert.equal(productsExport.values[codeRow]?.[7], '0000002');
    const affixed = productsExport.values.find(row => row[0] === '99999');
    assert.equal(affixed?.[1], format === 'csv' ? "'=商品 A公式" : '=商品 A公式');
    if (format === 'xlsx') {
      assert.equal(productsExport.cells?.[codeRow]?.cells[0]?.type, 'text');
      assert.equal(productsExport.cells?.[codeRow]?.cells[7]?.type, 'text');
    }
    const dateFilter = 'dateFrom=2023-01-08&dateTo=2023-01-08';
    const summary = await f.file(`/api/v1/archived-bills/export?view=summary&${dateFilter}`, format);
    assert.equal(summary.values.length, 206);
    assert.equal(new Set(summary.values.slice(1).map(row => row[0])).size, 205);
    const originalIndex = summary.values.findIndex(row => row[1] === '000001');
    const original = summary.values[originalIndex]!;
    assert.deepEqual(original.slice(1, 4), ['000001', '历史商店', '2023-01-08']);
    assert.equal(original[5], '100.00');
    if (format === 'xlsx') assert.equal(summary.cells?.[originalIndex]?.cells[5]?.type, 'number');
    const detail = await f.file(`/api/v1/archived-bills/export?view=lines&${dateFilter}`, format);
    assert.equal(detail.values.length, 2);
    assert.equal(detail.values[1]?.[0], original[0]);
    assert.equal(detail.values[1]?.[4], '原商品');
    assert.equal(detail.values[1]?.[8], '99.99');
    const empty = await f.file('/api/v1/archived-bills/export?view=summary&dateFrom=2032-01-08', format);
    assert.deepEqual(empty.values, [summary.values[0]]);
  }
  const invalidFilter = await f.read('/api/v1/archived-bills/export?view=summary&format=csv&dateFrom=2024-01-01&dateTo=2023-12-31');
  assert.equal(invalidFilter.statusCode, 400);
  assert.equal(invalidFilter.headers['content-disposition'], undefined);
});

test('sales exports use the current revision snapshots and confirmation-date boundaries', async t => {
  const f = await transferFixture(t);
  const buyer = parseSchema('Customer', (await f.write('/api/v1/customers', {code: 'C', name: '原客户'})).json());
  const address = await f.write(`/api/v1/customers/${buyer.id}/addresses`, {
    address: '测试街道', contactName: '测试联系人', isDefault: true,
  });
  assert.equal(address.statusCode, 201, address.body);
  const warehouse = parseSchema('Warehouse', (await f.write('/api/v1/warehouses', {code: 'W', name: '原仓库'})).json());
  const product = parseSchema('Product', (await f.write('/api/v1/products', {
    code: '00123', name: '原商品', specification: '原规格', baseUnit: {name: '盒', defaultSalePrice: '2'},
  })).json());
  const received = await f.write('/api/v1/receipts', {
    kind: 'opening', warehouseId: warehouse.id, receivedAt: '2022-01-01T00:00:00Z',
    lines: [{productId: product.id, unitId: product.baseUnitId, quantity: 20, unitCost: '1'}],
  });
  assert.equal(received.statusCode, 201, received.body);
  const options = {
    customerId: buyer.id, discountAmount: '0.00', roundOffAmount: '0.00',
    lines: [1, 2].map((quantity, i) => ({
      clientLineId: `line-${i}`, productId: product.id, unitId: product.baseUnitId,
      warehouseId: warehouse.id, unitPrice: '2.00', quantity, allocationMode: 'auto',
    })),
  };
  const confirmed: SchemaValue<'OrderAdmin'>[] = [];
  for (let i = 0; i < 2; i++) {
    const draftResponse = await f.write('/api/v1/orders', options);
    assert.equal(draftResponse.statusCode, 201, draftResponse.body);
    const draft = parseSchema('OrderAdmin', draftResponse.json());
    const response = await f.write(`/api/v1/orders/${draft.id}/confirm`, {expectedVersion: draft.version});
    assert.equal(response.statusCode, 200, response.body);
    confirmed.push(parseSchema('OrderAdmin', response.json()));
  }
  const [included, boundary] = confirmed;
  assert.ok(included && boundary);
  await f.pool.query(`UPDATE sales_orders SET confirmed_at = CASE WHEN id=$1 THEN '2023-01-01T00:00:00Z'::timestamptz
    ELSE '2023-02-01T00:00:00Z'::timestamptz END WHERE id=ANY($2::uuid[])`, [
    included.id, [included.id, boundary.id],
  ]);
  const renamed = await f.app.inject({
    method: 'PATCH', url: `/api/v1/products/${product.id}`, headers: writeHeaders(f.admin),
    payload: {expectedVersion: product.version, name: '当前名称', specification: '当前规格'},
  });
  assert.equal(renamed.statusCode, 200, renamed.body);
  const filters = new URLSearchParams({
    status: 'confirmed', customerId: buyer.id, q: '原客户', from: '2023-01-01T00:00:00Z', to: '2023-02-01T00:00:00Z',
  });
  const page = parseSchema('OrderPageAdmin', (await f.read(`/api/v1/orders?${filters}`)).json());
  assert.deepEqual(page.items.map(order => order.id), [included.id]);
  for (const format of ['csv', 'xlsx'] as const) {
    const summary = await f.file(`/api/v1/orders/export?view=summary&${filters}`, format);
    assert.equal(summary.values.length, 2);
    assert.deepEqual(summary.values[1]?.slice(0, 5), [included.orderNo, '原客户', '已确认', '2023-01-01T00:00:00.000Z', '6.00']);
    assert.equal(summary.values[1]?.[5] ?? '', '');
    const detail = await f.file(`/api/v1/orders/export?view=lines&${filters}`, format);
    assert.equal(detail.values.length, 3);
    assert.deepEqual(detail.values.slice(1).map(row => [row[0], row[3], row[4], row[5], row[6], row[7], row[9]]), [
      [included.orderNo, '原商品', '原规格', '原仓库', '盒', '1', '2.00'],
      [included.orderNo, '原商品', '原规格', '原仓库', '盒', '2', '4.00'],
    ]);
  }
});

test('disconnecting a spreadsheet download closes its iterator and PostgreSQL transaction for both formats', {timeout: 10000}, async t => {
  const f = await apiFixture();
  t.after(f.cleanup);
  const readiness = new Map<Format, {consuming: Promise<void>; closed: Promise<void>}>();
  for (const format of ['csv', 'xlsx'] as const) {
    let started: (() => void) | undefined;
    let stopped: (() => void) | undefined;
    const consuming = new Promise<void>(resolve => {started = resolve;});
    const closed = new Promise<void>(resolve => {stopped = resolve;});
    f.app.get(`/testing-export-${format}`, async (_request, reply) => streamExport(f.pool, reply, {
      filename: '中止测试', format, columns: ['值'],
      async *rows(client, signal) {
        assert.equal((await client.query('SHOW transaction_read_only')).rows[0]?.transaction_read_only, 'on');
        started?.();
        try {
          while (!signal.aborted) {
            yield [randomUUID()];
            await delay(10);
          }
        } finally { stopped?.(); }
      },
    }));
    readiness.set(format, {consuming, closed});
  }
  const address = await f.app.listen({host: '127.0.0.1', port: 0});
  for (const format of ['csv', 'xlsx'] as const) {
    const {consuming, closed} = readiness.get(format)!;
    const request = get(`${address}/testing-export-${format}`, response => response.resume());
    request.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ECONNRESET') throw error;
    });
    await consuming;
    request.destroy();
    await closed;
    for (let attempt = 0; attempt < 30 && f.pool.totalCount !== f.pool.idleCount; attempt++) await delay(10);
    assert.equal(f.pool.totalCount, f.pool.idleCount, format);
  }
});

test('管理员按页恢复批次，留档原单号按来源去重，同一来源并发提交只写一次', async t=>{
  const f = await transferFixture(t);
  const header = '原单号,客户名称,账单日期,总金额\n';
  const first = await f.preview('archivedBills',header+'0001,甲,2024-01-01,5');
  const rival = await f.preview('archivedBills',header+'0001,甲,2024-01-01,6');
  const result = await Promise.all([first,rival].map(batch=>f.write(`${batchPath}/${batch.id}/commit`,{version:batch.version})));
  assert.deepEqual(result.map(response=>response.statusCode).sort(),[200,409]);
  assert.equal((await f.pool.query('SELECT id FROM archived_bills')).rowCount,1);
  const conflict = await f.preview('archivedBills',header+'0001,甲,2024-01-01,7');
  assert.equal(conflict.items[0]?.issues[0]?.code,'DUPLICATE_SOURCE');
  const different = await f.write(batchPath,{...csvPayload('archivedBills',header+'0001,甲,2024-01-01,5'),source:'另一来源'});
  const batch = parseSchema('TransferImportBatch',different.json());
  assert.equal(batch.summary.blocked,0);
  await f.commit(batch);
  const page = parseSchema('TransferBatchPage',(await f.read(batchPath+'?limit=1')).json());
  assert.equal(page.items[0]?.source,'另一来源');
  assert.equal(page.items[0]?.fileDigest,first.fileDigest);
  assert.ok(page.nextCursor);
  const next = parseSchema('TransferBatchPage',(await f.read(batchPath+'?limit=1&cursor='+page.nextCursor)).json());
  assert.equal(next.items[0]?.id,conflict.id);
});

test('商品导出和列表都在缺少仓库时拒绝按有货筛选', async t => {
  const f = await transferFixture(t);
  for (const url of ['/api/v1/products?inStockOnly=true', '/api/v1/products/export?format=csv&inStockOnly=true']) {
    const response = await f.app.inject({url, headers: {cookie: f.admin.cookie}});
    assert.equal(response.statusCode, 400, url);
    assert.equal(response.headers['content-disposition'], undefined);
    assert.equal(response.json().code, 'INVALID_REQUEST');
  }
});
