import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test, {type TestContext} from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {printConfig} from './printing-fixtures.js';
import {apiFixture, password, writeHeaders, type Credentials} from './helpers.js';

async function fixture(t: TestContext) {
  const {app, pool, login, cleanup} = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  function submit(path: string, payload: object, headers = writeHeaders(admin)) {
    return app.inject({method: 'POST', url: '/api/v1' + path, headers, payload});
  }
  async function post(path: string, payload: object, status = 201, headers = writeHeaders(admin)) {
    const response = await submit(path, payload, headers);
    assert.equal(response.statusCode, status, response.body);
    return response.json<unknown>();
  }
  async function get(path: string, status = 200, user: Credentials = admin) {
    const response = await app.inject({url: '/api/v1' + path, headers: {cookie: user.cookie}});
    assert.equal(response.statusCode, status, response.body);
    return response.json<unknown>();
  }
  const customer = parseSchema('Customer', await post('/customers', {code: 'C', name: '客户'}));
  await post('/customers/' + customer.id + '/addresses', {contactName: '客户', address: '测试地址', isDefault: true});
  const product = parseSchema('Product', await post('/products', {
    code: 'P', name: '原商品', baseUnit: {name: '瓶', defaultSalePrice: '10'}
  }));
  const item = {productId: product.id, unitId: product.baseUnitId};
  const lines: SchemaValue<'NewOrderLine'>[] = [];
  for (const [code, quantity, unitPrice] of [['甲', 5, '10'], ['乙', 3, '20']] as const) {
    const warehouse = parseSchema('Warehouse', await post('/warehouses', {code, name: code + '仓'}));
    await post('/receipts', {kind: 'opening', warehouseId: warehouse.id, receivedAt: new Date().toISOString(),
      lines: [{...item, quantity: 20, unitCost: '3'}]});
    lines.push({...item, clientLineId: code, warehouseId: warehouse.id, quantity, unitPrice, allocationMode: 'auto'});
  }
  async function create() {
    const draft = parseSchema('OrderAdmin', await post('/orders', {
      customerId: customer.id, lines, discountAmount: '11.00', roundOffAmount: '0.00'
    }));
    assert.deepEqual(draft.lines.map(l => l.returnableQuantityBase), [0, 0]);
    const path = '/orders/' + draft.id;
    const order = parseSchema('OrderAdmin', await post(path + '/confirm', {expectedVersion: draft.version}, 200));
    return {order, path, first: order.lines[0]!.id, second: order.lines[1]!.id};
  }
  async function effects() {
    return (await pool.query(`SELECT
      (SELECT array_agg(quantity_base ORDER BY warehouse_id) FROM stock_balances) AS stock,
      (SELECT count(*) FROM stock_movements) AS movements, (SELECT count(*) FROM sales_returns) AS returns,
      (SELECT count(*) FROM cash_events) AS cash, (SELECT count(*) FROM customer_ledger_entries) AS ledger,
      (SELECT net_balance FROM customer_accounts WHERE customer_id=$1) AS balance,
      (SELECT count(*) FROM order_revisions) AS revisions, (SELECT count(*) FROM audit_events) AS audits`,
    [customer.id])).rows[0]!;
  }
  return {app, admin, login, post, get, pool, submit, create, effects};
}

test('同品分仓按原行净额退货，历史来源不随改名或拆行变化，配送后仍可退但不可作废', async t => {
  const f = await fixture(t);
  const {order, path, first} = await f.create();
  assert.deepEqual(order.lines.map(l => l.returnableQuantityBase), [5, 3]);
  const baseline = await f.effects();
  await f.get(path);
  await f.get(path + '/returns');
  await f.get(path + '/operations');
  assert.deepEqual(await f.effects(), baseline);
  const headers = writeHeaders(f.admin);
  const input = {expectedVersion: order.version, reason: '甲仓退两瓶', lines: [{lineId: first, quantityBase: 2}]};
  const returned = parseSchema('SalesReturn', await f.post(path + '/returns', input, 201, headers));
  assert.deepEqual(await f.post(path + '/returns', input, 201, headers), returned);
  assert.equal(returned.returnAmount, '18.00');
  assert.equal(returned.refundedAmount, '0.00');
  assert.equal(returned.lines[0]!.restockDisposition, 'pending');
  assert.equal(returned.lines[0]!.restockedQuantityBase, 0);
  assert.equal(returned.lines[0]!.allocations[0]!.warehouseId, order.lines[0]!.warehouseId);
  const updated = parseSchema('OrderAdmin', await f.get(path));
  assert.deepEqual(updated.lines.map(l => [l.returnableQuantityBase, l.returnedNetAmount]), [[3, '18.00'], [3, '0.00']]);
  const delivered = parseSchema('OrderAdmin', await f.post(path + '/delivery',
    {expectedVersion: updated.version, deliveryStatus: 'delivered'}, 200));
  const stale = parseSchema('ApiError', await f.post(path + '/returns', {...input, expectedVersion: updated.version}, 409));
  assert.equal(stale.code, 'VERSION_CONFLICT');
  const blocked = parseSchema('ApiError', await f.post(path + '/void', {expectedVersion: delivered.version, reason: '撤销'}, 409));
  assert.equal(blocked.code, 'ORDER_STATE_CONFLICT');
  const again = parseSchema('SalesReturn', await f.post(path + '/returns',
    {expectedVersion: delivered.version, reason: '再退一瓶', lines: [{lineId: first, quantityBase: 1}]}));
  const current = parseSchema('OrderAdmin', await f.get(path));
  assert.equal(current.totalAmount, '99.00');
  assert.equal(current.returnAmount, '27.00');
  assert.deepEqual(current.lines.map(l => l.returnableQuantityBase), [2, 3]);
  const after = await f.effects();
  assert.equal(after.balance, '72.00');
  assert.equal(after.cash, '0');
  assert.equal(after.returns, '2');
  assert.deepEqual(after.stock, baseline.stock);
  assert.equal(after.movements, baseline.movements);
  const revised = parseSchema('OrderAdmin', await f.post(path + '/revisions',
    {expectedVersion: current.version, reason: '拆行', lineChanges: [], remark: '已配送'}));
  assert.deepEqual(revised.lines.map(l => [l.readOnly, l.returnableQuantityBase, l.returnedNetAmount]),
    [[true, 0, '27.00'], [false, 2, '0.00'], [false, 3, '0.00']]);
  const history = parseSchema('OrderAdmin', await f.get(path + '/revisions/' + order.revisionId));
  assert.deepEqual(history.lines.map(l => l.returnableQuantityBase), [0, 0]);
  const rejected = parseSchema('ApiError', await f.post(path + '/returns', {...input, expectedVersion: revised.version}, 409));
  assert.deepEqual(rejected.details?.relatedIds, [first]);
  await f.pool.query("UPDATE products SET name='更名商品'");
  await f.pool.query("UPDATE product_units SET name='更名单位'");
  await f.pool.query("UPDATE warehouses SET name=code || '新仓'");
  const latest = parseSchema('ReturnPage', await f.get(path + '/returns?limit=1'));
  assert.equal(latest.items[0]!.id, again.id);
  const prior = parseSchema('ReturnPage', await f.get(path + '/returns?limit=1&cursor=' + latest.nextCursor));
  const record = prior.items[0]!;
  assert.equal(record.id, returned.id);
  assert.equal(record.reason, input.reason);
  assert.deepEqual([record.lines[0]!.productName, record.lines[0]!.unitName, record.lines[0]!.warehouseName],
    ['原商品', '瓶', '甲仓']);
  assert.deepEqual(record, await f.get('/returns/' + record.id));
  assert.equal(prior.nextCursor, null);
});

test('并发超退能定位冲突行，整次失败不会扣减另一仓可退量', async t => {
  const f = await fixture(t);
  const {path, order, first, second} = await f.create();
  const input = {expectedVersion: order.version, reason: '分仓退货',
    lines: [{lineId: second, quantityBase: 1}, {lineId: first, quantityBase: 4}]};
  const url = path + '/returns';
  const results = await Promise.all([f.submit(url, input), f.submit(url, input)]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [201, 422]);
  const failed = parseSchema('ApiError', results.find(r => r.statusCode === 422)!.json());
  assert.equal(failed.code, 'RETURN_EXCEEDS_SOURCE');
  assert.deepEqual(failed.details?.relatedIds, [first]);
  const current = parseSchema('OrderAdmin', await f.get(path));
  assert.deepEqual(current.lines.map(l => l.returnableQuantityBase), [1, 2]);
  assert.equal(current.returnAmount, '54.00');
  const baseline = await f.effects();
  assert.equal(baseline.returns, '1');
  assert.equal(baseline.balance, '45.00');
  const over = parseSchema('ApiError', await f.post(url, {...input, expectedVersion: current.version,
    lines: [{lineId: first, quantityBase: 2}, {lineId: second, quantityBase: 3}]}, 422));
  assert.deepEqual(over.details?.relatedIds, [first, second]);
  const wrongWarehouse = parseSchema('ApiError', await f.post(url, {...input, expectedVersion: current.version,
    lines: [{lineId: first, quantityBase: 1, allocationSelections: [
      {saleAllocationId: current.lines[1]!.allocations[0]!.id, quantityBase: 1}]}]}, 422));
  assert.deepEqual(wrongWarehouse.details?.relatedIds, [first]);
  assert.deepEqual(await f.effects(), baseline);
});

test('本单操作记录跨业务去重并按游标隔离，返库与退款独立、作废吸收余量，员工不可见', async t => {
  const f = await fixture(t);
  const {order, path, first} = await f.create();
  const detail = parseSchema('OrderSettlementDetail', await f.get(path + '/settlement'));
  await f.post(path + '/settlements', {
    expectedVersion: order.version, customerId: order.customerId, expectedAccountVersion: detail.accountVersion,
    receiptAmount: order.totalAmount, balanceAmount: '0.00', method: 'cash', note: '内部结算备注'
  });
  const returned = parseSchema('SalesReturn', await f.post(path + '/returns', {
    expectedVersion: order.version, reason: '部分退货', lines: [{lineId: first, quantityBase: 2}]
  }));
  const refund = parseSchema('CashEvent', await f.post('/cash-events', {
    customerId: order.customerId, kind: 'refund', relatedReturnId: returned.id, method: 'cash',
    amount: '9.00', occurredAt: new Date().toISOString()
  }));
  const read = async () => parseSchema('SalesReturn', await f.get('/returns/' + returned.id));
  const refunded = await read();
  assert.equal(refunded.refundedAmount, '9.00');
  assert.equal(refunded.lines[0]!.restockedQuantityBase, 0);
  await f.post('/cash-events/' + refund.id + '/reverse', {expectedVersion: refund.version, reason: '登记有误'}, 200);
  await f.post('/returns/' + returned.id + '/restocks', {
    expectedVersion: returned.version, restockedAt: new Date().toISOString(),
    lines: [{returnAllocationId: returned.lines[0]!.allocations[0]!.id, quantityBase: 1}]
  });
  const restocked = await read();
  assert.equal(restocked.refundedAmount, '0.00');
  assert.equal(restocked.lines[0]!.restockedQuantityBase, 1);
  const revised = parseSchema('OrderAdmin', await f.post(path + '/revisions', {
    expectedVersion: returned.orderVersion, reason: '修改', lineChanges: [], remark: '修订内容'
  }));
  const delivery = parseSchema('OrderAdmin', await f.post(path + '/delivery',
    {expectedVersion: revised.version, deliveryStatus: 'not_delivered'}, 200));
  await f.post(path + '/void', {expectedVersion: revised.version, reason: '旧版本'}, 409);
  const voided = parseSchema('OrderAdmin', await f.post(path + '/void',
    {expectedVersion: delivery.version, reason: '订单作废'}, 200));
  assert.equal(voided.status, 'voided');
  assert.ok(voided.lines.every(l => l.returnableQuantityBase === 0));
  assert.equal((await read()).status, 'absorbed_by_void');
  const other = await f.create();
  const operations = path + '/operations';
  const all = parseSchema('OrderOperationPage', await f.get(operations));
  assert.deepEqual(all.items.map(r => r.action), [
    'voidOrder', 'setDeliveryStatus', 'reviseOrder', 'recordRestock', 'reverseCashEvent',
    'recordCashEvent', 'confirmReturn', 'settleOrder', 'confirmOrder', 'createOrderDraft'
  ]);
  for (const item of all.items) {
    assert.deepEqual(Object.keys(item).sort(), ['action', 'actorId', 'actorName', 'id', 'recordedAt']);
    assert.equal(item.actorId, f.admin.user.id);
    assert.equal(item.actorName, 'admin');
  }
  const paged: SchemaValue<'OrderOperation'>[] = [];
  let cursor: string | null = null;
  do {
    const page: SchemaValue<'OrderOperationPage'> = parseSchema('OrderOperationPage',
      await f.get(operations + '?limit=3' + (cursor ? '&cursor=' + cursor : '')));
    if (!paged.length) {
      assert.ok(page.nextCursor);
      await f.get(other.path + '/operations?cursor=' + page.nextCursor, 400);
    }
    paged.push(...page.items);
    assert.ok(paged.length <= all.items.length);
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(paged, all.items);
  await f.get('/orders/' + randomUUID() + '/operations', 404);
  await f.get(operations + '?cursor=invalid', 400);
  await f.post('/users', {loginName: 'worker', password, role: 'employee'});
  const employee = await f.login('worker');
  await f.get(operations, 403, employee);
  await f.get(path + '/returns', 403, employee);
  const visible = parseSchema('OrderPublic', await f.get(other.path, 200, employee));
  assert.ok(visible.lines.every(l => !('returnableQuantityBase' in l) && !('returnedNetAmount' in l)));
  await f.post(other.path + '/returns', {expectedVersion: other.order.version, reason: '员工不可退',
    lines: [{lineId: other.first, quantityBase: 1}]}, 403, writeHeaders(employee));
});

test('一款多单只关联受影响的订单，打印任务和状态只进入对应单据的操作记录', async t => {
  const f = await fixture(t);
  const a = await f.create(), b = await f.create(), c = await f.create();
  const cash = parseSchema('CashEvent', await f.post('/cash-events', {
    kind: 'receipt', customerId: a.order.customerId, amount: '100.00', method: 'cash',
    occurredAt: new Date().toISOString(), allocationMode: 'manual',
    allocations: [{orderId: a.order.id, amount: '40.00'}, {orderId: b.order.id, amount: '60.00'}]
  }));
  await f.post('/cash-events/' + cash.id + '/reverse', {expectedVersion: cash.version, reason: '收款纠错'}, 200);
  const template = parseSchema('PrintTemplate', await f.post('/print-templates', {name: '配送单', config: printConfig}));
  const job = parseSchema('PrintJob', await f.post(a.path + '/print-jobs', {
    orderRevisionId: a.order.revisionId, templateVersionId: template.currentTemplateVersionId, clientPlatform: 'desktop_web'
  }));
  const result = await f.app.inject({method: 'PATCH', url: '/api/v1/print-jobs/' + job.id + '/status',
    headers: writeHeaders(f.admin), payload: {status: 'user_confirmed', note: '核验'}});
  assert.equal(result.statusCode, 200, result.body);
  const operations = async (path: string) => parseSchema('OrderOperationPage', await f.get(path + '/operations')).items;
  const one = await operations(a.path), two = await operations(b.path), other = await operations(c.path);
  assert.deepEqual(one.map(op => op.action), [
    'setPrintJobStatus', 'createPrintJob', 'reverseCashEvent', 'recordCashEvent', 'confirmOrder', 'createOrderDraft'
  ]);
  assert.deepEqual(two.slice(0, 2), one.slice(2, 4));
  assert.deepEqual(two.map(op => op.action), ['reverseCashEvent', 'recordCashEvent', 'confirmOrder', 'createOrderDraft']);
  assert.deepEqual(other.map(op => op.action), ['confirmOrder', 'createOrderDraft']);
});
