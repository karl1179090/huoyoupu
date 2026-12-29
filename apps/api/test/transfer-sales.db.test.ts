import assert from 'node:assert/strict';
import { parse } from 'csv-parse/sync';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { apiFixture, writeHeaders } from './helpers.js';

const transfer = '/api/v1/transfer/imports';
type Item = SchemaValue<'TransferImportItem'>;
type SalesData = SchemaValue<'SalesImportData'>;

async function salesFixture(t: TestContext) {
  const fixture = await apiFixture();
  t.after(fixture.cleanup);
  const credentials = await fixture.login();
  async function write(url: string, payload: object, status = 201, method: 'POST' | 'PATCH' | 'PUT' = 'POST', key?: ReturnType<typeof randomUUID>) {
    const result = await fixture.app.inject({ url, method, headers: writeHeaders(credentials, key), payload });
    assert.equal(result.statusCode, status, result.body);
    return result.json();
  }
  async function preview(csv: string, defaultWarehouseId?: string) {
    return parseSchema('TransferImportBatch', await write(transfer, {
      kind: 'salesOrders', format: 'csv', fileName: '销售导入.csv',
      contentBase64: Buffer.from(csv).toString('base64'),
      ...(defaultWarehouseId ? { defaultWarehouseId } : {}),
    }));
  }
  async function customer(code: string, withAddress: boolean) {
    const buyer = parseSchema('Customer', await write('/api/v1/customers', { code, name: `客户 ${code}` }));
    if (withAddress) {
      await write(`/api/v1/customers/${buyer.id}/addresses`, {
        contactName: '测试联系人', address: '测试地址', isDefault: true,
      });
    }
    return buyer;
  }
  async function price(customerId: string, productId: string, unitId: string, unitPrice: string, expectedVersion = 0) {
    await write(`/api/v1/customers/${customerId}/price-rules/${productId}/${unitId}`,
      { expectedVersion, unitPrice }, 200, 'PUT');
  }
  async function confirm(batchId: string, item: Item, key?: ReturnType<typeof randomUUID>) {
    return parseSchema('TransferImportItem',
      await write(`${transfer}/${batchId}/items/${item.id}/confirm`, { version: item.version }, 200, 'POST', key));
  }
  return { ...fixture, credentials, write, preview, customer, price, confirm };
}

test('sales import retains source lines, fills prices and permits versioned corrections without business writes', async t => {
  const f = await salesFixture(t);
  const noAddress = await f.customer('0001', false);
  const correctedBuyer = await f.customer('0002', true);
  const product = parseSchema('Product', await f.write('/api/v1/products', {
    code: '0012-A', name: '原商品', baseUnit: { name: '瓶', defaultSalePrice: '2' },
    units: [{ name: '箱', multiplierBase: 12, defaultSalePrice: '24' }],
  }));
  const correctedProduct = parseSchema('Product', await f.write('/api/v1/products', {
    code: '0013', name: '更正商品', baseUnit: { name: '袋', defaultSalePrice: '2.25' },
  }));
  const warehouse = parseSchema('Warehouse', await f.write('/api/v1/warehouses', { code: 'W01', name: '主仓' }));
  await f.price(noAddress.id, product.id, product.baseUnitId, '7.5');
  await f.price(correctedBuyer.id, product.id, product.baseUnitId, '8.125');

  const batch = await f.preview([
    '表内订单编号,客户编码,商品编码,数量,仓库编码,单位,单价',
    'A,,0012-a,1,,瓶,',
    'A,0001,0012-A,1,w01,箱,0',
    'B,0002,0013,1,,,',
    'A,,不存在,无效,,,',
  ].join('\r\n'));
  assert.deepEqual(batch.items.map(item => item.sourceRows), [[2, 3, 5], [4]]);
  const [item] = batch.items;
  assert.ok(item);
  const data = parseSchema('SalesImportData', item.data);
  assert.equal(data.customerId, noAddress.id);
  assert.ok(item.issues.some(problem => problem.row === 2 && problem.column === '配送地址ID'));
  assert.ok(item.issues.some(problem => problem.row === 5 && problem.column === '商品编码'));
  assert.ok(item.issues.some(problem => problem.row === 5 && problem.column === '数量'));
  const blocked = await f.write(`${transfer}/${batch.id}/items/${item.id}/confirm`, { version: item.version }, 422);
  assert.deepEqual(blocked.details, { batchId: batch.id, issues: item.issues.filter(problem => problem.severity === 'error') });
  assert.deepEqual(data.lines.slice(0, 2).map(line => [
    line.sourceRow, line.productId, line.unitName, line.warehouseId, line.warehouseSource,
    Number(line.unitPrice), line.priceSource,
  ]), [
    [2, product.id, '瓶', warehouse.id, 'only_active', 7.5, 'customer_rule'],
    [3, product.id, '箱', warehouse.id, 'file', 0, 'file'],
  ]);

  const itemUrl = `${transfer}/${batch.id}/items/${item.id}`;
  const edited = parseSchema('TransferImportItem', await f.write(itemUrl, {
    version: item.version, customerId: correctedBuyer.id,
    lines: [{ sourceRow: 5, productId: correctedProduct.id, quantity: 2 }],
  }, 200, 'PATCH'));
  assert.equal(edited.version, item.version + 1);
  assert.deepEqual(edited.issues, []);
  const updated: SalesData = parseSchema('SalesImportData', edited.data);
  assert.equal(updated.customerId, correctedBuyer.id);
  assert.equal(updated.addressSource, 'default');
  assert.equal(updated.totalAmount, '12.63');
  assert.deepEqual(updated.lines.map(line => [line.unitSource, Number(line.unitPrice), line.priceSource]), [
    ['file', 8.125, 'customer_rule'], ['file', 0, 'file'], ['only_active', 2.25, 'default'],
  ]);

  const staleEdit = await f.write(itemUrl, { version: item.version, remark: '过期修改' }, 409, 'PATCH');
  assert.equal(staleEdit.code, 'VERSION_CONFLICT');
  const staleConfirm = await f.write(`${itemUrl}/confirm`, { version: item.version }, 409);
  assert.equal(staleConfirm.code, 'VERSION_CONFLICT');

  await f.write('/api/v1/warehouses', { code: 'W02', name: '备用仓' });
  const ambiguous = await f.preview('表内订单编号,客户编码,商品编码,数量\nA,0001,0012-A,1');
  const [unresolved] = ambiguous.items;
  assert.ok(unresolved);
  assert.deepEqual(unresolved.issues.map(problem => problem.column), ['配送地址ID', '仓库编码', '单位']);
  const deliverySnapshot = { customerName: '临时配送客户', contactName: '测试联系人', phone: '', address: '测试配送地址' };
  const resolved = parseSchema('TransferImportItem', await f.write(`${transfer}/${ambiguous.id}/items/${unresolved.id}`, {
    version: unresolved.version,
    deliverySnapshot,
    lines: [{ sourceRow: 2, warehouseId: warehouse.id, unitId: product.baseUnitId }],
  }, 200, 'PATCH'));
  assert.deepEqual(resolved.issues, []);
  const resolvedData = parseSchema('SalesImportData', resolved.data);
  assert.deepEqual(resolvedData.deliverySnapshot, deliverySnapshot);
  assert.equal(resolvedData.addressSource, 'manual');
  assert.equal(resolvedData.lines[0]?.warehouseSource, 'manual');
  assert.equal(resolvedData.lines[0]?.unitSource, 'manual');
  assert.equal((await f.pool.query('SELECT id FROM sales_orders')).rowCount, 0);
  assert.equal((await f.pool.query('SELECT id FROM stock_movements')).rowCount, 0);
  assert.equal((await f.pool.query('SELECT id FROM customer_ledger_entries')).rowCount, 0);
});

test('sales import assigns the confirmed order and receivable to the corrected customer', async t => {
  const f = await salesFixture(t);
  const originalBuyer = await f.customer('A', true);
  const correctedBuyer = await f.customer('B', true);
  const product = parseSchema('Product', await f.write('/api/v1/products', {
    code: 'P', name: '导入商品', baseUnit: { name: '瓶', defaultSalePrice: '7.50' },
  }));
  const warehouse = parseSchema('Warehouse', await f.write('/api/v1/warehouses', { code: 'W', name: '主仓' }));
  await f.write('/api/v1/receipts', {
    kind: 'opening', warehouseId: warehouse.id, receivedAt: '2026-01-01T00:00:00Z',
    lines: [{ productId: product.id, unitId: product.baseUnitId, quantity: 5, unitCost: '1' }],
  });
  const batch = await f.preview('表内订单编号,客户编码,商品编码,数量\nimported,A,P,2', warehouse.id);
  const [item] = batch.items;
  assert.ok(item);
  assert.equal(parseSchema('SalesImportData', item.data).customerId, originalBuyer.id);

  const itemUrl = `${transfer}/${batch.id}/items/${item.id}`;
  const edited = parseSchema('TransferImportItem', await f.write(itemUrl, {
    version: item.version, customerId: correctedBuyer.id,
  }, 200, 'PATCH'));
  const committed = await f.confirm(batch.id, edited);
  assert.equal(committed.status, 'committed');
  assert.equal(parseSchema('SalesImportData', committed.data).customerId, correctedBuyer.id);
  assert.ok(committed.result);

  const orderUrl = `/api/v1/orders/${committed.result.id}`;
  async function readOrder() {
    const response = await f.app.inject({ url: orderUrl, headers: { cookie: f.credentials.cookie } });
    assert.equal(response.statusCode, 200, response.body);
    return parseSchema('OrderAdmin', response.json());
  }
  const order = await readOrder();
  assert.equal(order.status, 'confirmed');
  assert.equal(order.customerId, correctedBuyer.id);
  assert.equal(order.orderNo, committed.result.number);
  async function receivables() {
    const { rows } = await f.pool.query(
      'SELECT customer_id, category, amount_signed FROM customer_ledger_entries WHERE order_id=$1', [order.id]);
    return rows;
  }
  const expectedReceivables = [{ customer_id: correctedBuyer.id, category: 'sale', amount_signed: '15.00' }];
  assert.deepEqual(await receivables(), expectedReceivables);

  const itemConflict = parseSchema('ApiError', await f.write(itemUrl, {
    version: committed.version, customerId: originalBuyer.id,
  }, 409, 'PATCH'));
  assert.equal(itemConflict.code, 'ORDER_STATE_CONFLICT');
  // Imported sales follow the ordinary revision rules, while the transfer result remains immutable.
  const revision = {expectedVersion: order.version, reason: '换回文件客户', customerId: originalBuyer.id};
  const conflict = await f.write(`${orderUrl}/revisions`, {...revision,lineChanges:[]},409);
  assert.equal(conflict.code,'VERSION_CONFLICT');
  await f.write(`${orderUrl}/revisions`, {
    ...revision, lineChanges:[{op:'set',lineId:order.lines[0]!.id,unitPrice:'7.50',priceOrigin:'manual'}],
  });
  const revised = await readOrder();
  assert.equal(revised.customerId, originalBuyer.id);
  assert.equal(revised.version, order.version + 1);
  assert.equal(committed.result.version, order.version);
  assert.deepEqual(await f.confirm(batch.id, edited), committed);
  const net = await f.pool.query(`
    SELECT customer_id, sum(amount_signed)::text AS amount
    FROM customer_ledger_entries WHERE order_id=$1 GROUP BY customer_id
  `, [order.id]);
  assert.deepEqual(Object.fromEntries(net.rows.map(row=>[row.customer_id,row.amount])),
    {[originalBuyer.id]:'15.00',[correctedBuyer.id]:'0.00'});
});

test('sales import rolls back a failed order and preserves edits through restock and concurrent confirmation', async t => {
  const f = await salesFixture(t);
  const customer = await f.customer('C', true);
  const product = parseSchema('Product', await f.write('/api/v1/products', {
    code: 'P', name: '有货商品', baseUnit: { name: '瓶', defaultSalePrice: '5' },
  }));
  const shortage = parseSchema('Product', await f.write('/api/v1/products', {
    code: 'S', name: '缺货商品', baseUnit: { name: '袋', defaultSalePrice: '3' },
  }));
  const warehouse = parseSchema('Warehouse', await f.write('/api/v1/warehouses', { code: 'W1', name: '主仓' }));
  await f.write('/api/v1/warehouses', { code: 'W2', name: '其他仓' });
  async function receive(item: typeof product, quantity: number) {
    await f.write('/api/v1/receipts', {
      kind: 'opening', warehouseId: warehouse.id, receivedAt: '2026-01-01T00:00:00Z',
      lines: [{ productId: item.id, unitId: item.baseUnitId, quantity, unitCost: '1' }],
    });
  }
  await receive(product, 5);
  const csv = [
    '表内订单编号,客户编码,商品编码,数量',
    'first,C,P,1',
    'second,,P,2',
    'second,C,S,1',
    'unselected,C,P,1',
  ].join('\n');
  const batch = await f.preview(csv, warehouse.id);
  const [first, second, unselected] = batch.items;
  assert.ok(first && second && unselected);
  assert.ok(batch.items.every(item => !item.issues.length));
  const edited = parseSchema('TransferImportItem', await f.write(`${transfer}/${batch.id}/items/${second.id}`, {
    version: second.version, remark: '核对保存的单据备注',
    lines: [{ sourceRow: 3, quantity: 3, unitPrice: '6.25', remark: '核对保存的行备注' }],
  }, 200, 'PATCH'));
  const successful = await f.confirm(batch.id, first);
  assert.equal(successful.status, 'committed');
  assert.match(successful.result?.number ?? '', /^XC/);
  const failedKey = randomUUID();
  const failed = await f.confirm(batch.id, edited, failedKey);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.lastError?.code, 'INSUFFICIENT_STOCK');
  assert.equal(failed.result, null);
  assert.deepEqual(failed.data, edited.data);
  // Uploading the original file after a partial success must recover all prior work.
  const recovered = await f.preview(csv, warehouse.id);
  assert.equal(recovered.id, batch.id);
  assert.deepEqual(recovered.items, [successful, failed, unselected]);

  async function stock() {
    const result = await f.pool.query<{ product_id: string; quantity_base: string }>(
      'SELECT product_id,quantity_base FROM stock_balances WHERE warehouse_id=$1', [warehouse.id]);
    return new Map(result.rows.map(row => [row.product_id, row.quantity_base]));
  }
  async function transactionCounts() {
    const { rows } = await f.pool.query(`
      SELECT (SELECT count(*)::int FROM sales_orders) AS orders,
             (SELECT count(*)::int FROM sales_orders WHERE status='draft') AS drafts,
             (SELECT count(*)::int FROM sale_allocations) AS allocations,
             (SELECT count(*)::int FROM customer_ledger_entries) AS ledger`);
    return rows[0];
  }
  assert.equal((await stock()).get(product.id), '4');
  assert.deepEqual(await transactionCounts(), { orders: 1, drafts: 0, allocations: 1, ledger: 1 });

  await receive(shortage, 2);
  const [left, right] = await Promise.all([f.confirm(batch.id, failed), f.confirm(batch.id, failed)]);
  assert.equal(left.status, 'committed');
  assert.deepEqual(left, right);
  assert.deepEqual(await f.confirm(batch.id, edited, failedKey), failed);
  assert.ok(left.result);
  assert.deepEqual(await transactionCounts(), { orders: 2, drafts: 0, allocations: 3, ledger: 2 });
  const available = await stock();
  assert.equal(available.get(product.id), '1');
  assert.equal(available.get(shortage.id), '1');
  const order = await f.app.inject({ url: `/api/v1/orders/${left.result.id}`, headers: { cookie: f.credentials.cookie } });
  assert.equal(order.statusCode, 200, order.body);
  const confirmed = parseSchema('OrderAdmin', order.json());
  assert.equal(confirmed.totalAmount, '21.75');
  assert.equal(confirmed.remark, '核对保存的单据备注');
  assert.equal(confirmed.lines[0]?.remark, '核对保存的行备注');

  const refreshed = await f.app.inject({ url: `${transfer}/${batch.id}`, headers: { cookie: f.credentials.cookie } });
  assert.equal(refreshed.statusCode, 200, refreshed.body);
  const current = parseSchema('TransferImportBatch', refreshed.json());
  assert.deepEqual(current.summary, { total: 3, pending: 1, committed: 2, failed: 0, blocked: 0 });
  assert.deepEqual(current.items[2], unselected);

  const { rows: changes } = await f.pool.query(`
    SELECT old_version::int, new_version::int, after_snapshot->>'status' AS status
    FROM audit_events WHERE entity_type='import_entry' AND entity_id=$1 ORDER BY new_version`, [second.id]);
  assert.deepEqual(changes, [
    { old_version: 1, new_version: 2, status: 'pending' },
    { old_version: 2, new_version: 3, status: 'failed' },
    { old_version: 3, new_version: 4, status: 'committed' },
  ]);
});

test('表格半件精确换算，报价过期须复核，原单号保留且不能跨文件重复', async t => {
  const f = await salesFixture(t);
  const buyer = await f.customer('C',true);
  const product = parseSchema('Product',await f.write('/api/v1/products',{
    code:'P', name:'半件测试', baseUnit:{name:'瓶'},
    units:[{name:'箱',multiplierBase:12,defaultSalePrice:'24'}],
  }));
  const unit = product.units.find(item=>item.name==='箱')!;
  const warehouse = parseSchema('Warehouse',await f.write('/api/v1/warehouses',{code:'W',name:'主仓'}));
  await f.write('/api/v1/receipts',{
    kind:'opening',warehouseId:warehouse.id,receivedAt:'2026-01-01T00:00:00Z',
    lines:[{productId:product.id,unitId:product.baseUnitId,quantity:12,unitCost:'1'}],
  });
  const header = '表内订单编号,客户编码,商品编码,数量,单位,单价,原单号\n';
  const csv = header + 'A,C,P,0.50,箱,,00001';
  const batch = await f.preview(csv);
  const item = batch.items[0]!;
  const data = parseSchema('SalesImportData',item.data);
  assert.equal(data.lines[0]?.quantity,'0.5');
  assert.equal(data.totalAmount,'12.00');
  await f.price(buyer.id,product.id,unit.id,'30');
  const stale = await f.confirm(batch.id,item);
  assert.equal(stale.lastError?.code,'VERSION_CONFLICT');
  assert.equal((await f.pool.query('SELECT id FROM sales_orders')).rowCount,0);
  const edited = parseSchema('TransferImportItem', await f.write(`${transfer}/${batch.id}/items/${item.id}`,{
    version:stale.version,lines:[{sourceRow:2,unitPrice:null}],
  },200,'PATCH'));
  assert.equal(parseSchema('SalesImportData',edited.data).totalAmount,'15.00');
  const done = await f.confirm(batch.id,edited);
  assert.equal(done.status,'committed');
  assert.equal((await f.preview(csv)).id,batch.id);
  for (const view of ['summary', 'lines']) {
    const response = await f.app.inject({url: '/api/v1/orders/export?view=' + view + '&format=csv&productId=' + product.id,
      headers: {cookie: f.credentials.cookie}});
    assert.equal(response.statusCode, 200);
    const records = parse(response.rawPayload, {bom: true, columns: true}) as Record<string,string>[];
    assert.equal(records.length, 1);
    assert.equal(records[0]?.原单号, '00001');
    assert.equal(records[0]?.销售单号, done.result?.number);
    if (view === 'lines') {
      assert.equal(records[0]?.商品编码, 'P');
      assert.equal(records[0]?.数量, '0.5');
      assert.equal(records[0]?.包装倍率, '12');
      assert.equal(records[0]?.基础量, '6');
    }
  }
  const conflict = await f.preview(header + 'B,C,P,0.5,箱,0,00001');
  assert.equal(conflict.items[0]?.issues[0]?.code,'DUPLICATE_SOURCE');
  const zero = await f.preview(header + 'C,C,P,0.5,箱,0,00002');
  assert.equal((await f.confirm(zero.id,zero.items[0]!)).status,'committed');
  assert.equal((await f.pool.query('SELECT quantity_base FROM stock_balances')).rows[0]?.quantity_base,'0');
  const invalid = await f.preview(header + 'D,C,P,0.1,箱,2,00003');
  assert.equal(invalid.items[0]?.issues[0]?.code,'INVALID_QUANTITY');
  const rows = await f.pool.query('SELECT raw_rows FROM import_entries WHERE id=$1',[item.id]);
  assert.equal(rows.rows[0].raw_rows[0].quantity,'0.50');
});

test('显式表格单价也须锁定预检包装倍率，复核后才按新倍率扣减', async t => {
  const f = await salesFixture(t);
  await f.customer('C', true);
  const product = parseSchema('Product', await f.write('/api/v1/products', {
    code: 'PACK', name: '包装变更', baseUnit: { name: '瓶' }, units: [{ name: '箱', multiplierBase: 12 }],
  }));
  const pack = product.units.find(unit => unit.name === '箱')!;
  const warehouse = await f.write('/api/v1/warehouses', { code: 'W', name: '仓库' });
  await f.write('/api/v1/receipts', { kind: 'opening', warehouseId: warehouse.id, receivedAt: '2026-01-01T00:00:00Z',
    lines: [{ productId: product.id, unitId: product.baseUnitId, quantity: 60, unitCost: '1' }] });
  const batch = await f.preview('表内订单编号,客户编码,商品编码,数量,单位,单价\nA,C,PACK,0.5,箱,35');
  const item = batch.items[0]!;
  const before = parseSchema('SalesImportData', item.data).lines[0]!;
  assert.deepEqual([before.multiplierBase, before.quantityBase, before.unitVersion], [12, 6, 1]);
  await f.write('/api/v1/products/' + product.id + '/units/' + pack.id, {
    expectedVersion: pack.version, multiplierBase: 24,
  }, 200, 'PATCH');
  const stale = await f.confirm(batch.id, item);
  assert.equal(stale.lastError?.code, 'VERSION_CONFLICT');
  assert.equal((await f.pool.query('SELECT id FROM sales_orders')).rowCount, 0);
  assert.equal((await f.pool.query('SELECT quantity_base FROM stock_balances')).rows[0].quantity_base, '60');
  const reviewed = parseSchema('TransferImportItem', await f.write(transfer + '/' + batch.id + '/items/' + item.id, {
    version: stale.version,
  }, 200, 'PATCH'));
  const after = parseSchema('SalesImportData', reviewed.data).lines[0]!;
  assert.deepEqual([after.multiplierBase, after.quantityBase, after.unitVersion], [24, 12, 2]);
  assert.equal((await f.confirm(batch.id, reviewed)).status, 'committed');
  assert.equal((await f.pool.query('SELECT quantity_base FROM stock_balances')).rows[0].quantity_base, '48');
});
