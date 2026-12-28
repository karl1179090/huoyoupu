import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {apiFixture, password, writeHeaders} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

type Order = SchemaValue<'OrderAdmin'>;
const zero = {totalAmount: '0.00', returnAmount: '0.00'};

async function fixture(t: TestContext) {
  const {app, login, pool, cleanup} = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function write(path: string, payload: object, status = 201, method: 'POST' | 'PATCH' = 'POST') {
    const res = await app.inject({method, url: '/api/v1' + path, headers: writeHeaders(admin), payload});
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  async function get(path: string, cookie = admin.cookie, status = 200) {
    const res = await app.inject({url: '/api/v1' + path, headers: {cookie}});
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  const orders = async (query = '') => parseSchema('OrderPageAdmin', await get('/orders?' + query));
  const lines = async (query = '') => parseSchema('OrderLinePageAdmin', await get('/order-lines?' + query));
  const customer = parseSchema('Customer', await write('/customers', {code: 'C', name: '示例商行'}));
  await write('/customers/' + customer.id + '/addresses', {contactName: '联系人', address: '测试地址', isDefault: true});
  const product = parseSchema('Product', await write('/products', {
    code: '00102', name: '青茶', baseUnit: {name: '瓶', defaultSalePrice: '10'}
  }));
  const item = {productId: product.id, unitId: product.baseUnitId};
  const items: SchemaValue<'NewOrderLine'>[] = [];
  for (const [code, quantity] of [['东', 6], ['西', 4]] as const) {
    const {id: warehouseId} = parseSchema('Warehouse', await write('/warehouses', {code, name: code + '仓'}));
    await write('/receipts', {kind: 'opening', warehouseId, receivedAt: new Date().toISOString(),
      lines: [{...item, quantity: 100, unitCost: '3'}]});
    items.push({...item, warehouseId, clientLineId: code, allocationMode: 'auto', unitPrice: '10', quantity});
  }
  async function create(draftOnly = false) {
    const draft = parseSchema('OrderAdmin', await write('/orders', {
      customerId: customer.id, lines: items, discountAmount: '10.00', roundOffAmount: '0.00', remark: '分仓发货'
    }));
    return draftOnly ? draft : parseSchema('OrderAdmin', await write('/orders/' + draft.id + '/confirm',
      {expectedVersion: draft.version}, 200));
  }
  return {get, write, orders, lines, login, pool, create};
}

test('优惠按行分摊，跨页合计与整单分仓筛选独立，员工可查快照但不能查资金', async t => {
  const f = await fixture(t);
  const order = await f.create();
  const [east, west] = order.lines;
  const query = 'customerId=' + order.customerId + '&productId=' + east!.productId + '&limit=1';
  for (const page of [1, 2]) {
    const result = await f.lines(query + '&page=' + page);
    assert.deepEqual([result.page, result.total, result.limit], [page, 2, 1]);
    assert.deepEqual(result.totals, {...zero, totalAmount: '90.00'});
    assert.equal(result.items[0]!.line.netAmount, page === 1 ? '54.00' : '36.00');
    assert.equal(result.items[0]!.position, page - 1);
    assert.equal(result.items[0]!.settlement?.outstandingAmount, '90.00');
  }
  const filter = 'warehouseId=' + east!.warehouseId + '&orderNo=' + order.orderNo.toLowerCase().slice(-8);
  const all = await f.orders(filter);
  assert.equal(all.total, 1);
  assert.equal(all.totals?.totalAmount, '90.00');
  assert.deepEqual(all.items[0]!.warehouses?.map(w => w.name), ['东仓', '西仓']);
  assert.equal(all.items[0]!.remark, '分仓发货');
  assert.equal((await f.orders(filter + '&warehouseName=西')).total, 0);
  const eastPage = await f.lines(filter + '&product=青');
  assert.equal(eastPage.total, 1);
  assert.equal(eastPage.totals.totalAmount, '54.00');
  assert.equal((await f.lines(query + '&page=3')).total, 2);
  assert.deepEqual((await f.lines('product=缺货')).totals, zero);
  assert.equal((await f.orders('q=无此客户')).total, 0);
  await f.pool.query("UPDATE products SET code='00200', name='改名'");
  await f.pool.query("UPDATE warehouses SET name='现用仓' WHERE id=$1", [west!.warehouseId]);
  await f.pool.query("UPDATE customers SET name='新名称'");
  await f.write('/users', {loginName: 'worker', role: 'employee', password});
  const {cookie} = await f.login('worker');
  const publicQuery = '?customerName=商行&warehouseName=西&q=示例';
  const publicOrders = parseSchema('OrderPagePublic', await f.get('/orders' + publicQuery, cookie));
  const publicLines = parseSchema('OrderLinePagePublic', await f.get('/order-lines' + publicQuery + '&product=00102', cookie));
  assert.deepEqual(publicOrders.totals, {...zero, totalAmount: '90.00'});
  assert.deepEqual(publicLines.totals, {...zero, totalAmount: '36.00'});
  assert.equal(publicLines.items[0]!.line.productCode, '00102');
  assert.equal(publicLines.items[0]!.line.warehouseId, west!.warehouseId);
  assert.equal((await f.lines('product=00200')).total, 0);
  for (const path of ['/orders', '/order-lines']) {
    await f.get(path + '?paymentStatus=unpaid', cookie, 403);
    await f.get(path + '?page=0', cookie, 400);
  }
});

test('按上海日期左闭右开，草稿取创建时间，作废与草稿不计成交，兼容新旧游标', async t => {
  const f = await fixture(t);
  const first = await f.create(), second = await f.create(), draft = await f.create(true), voided = await f.create();
  await f.write('/orders/' + voided.id + '/void', {expectedVersion: voided.version, reason: '撤销'}, 200);
  await f.pool.query(`UPDATE sales_orders SET created_at='2026-12-28T23:59:59.999999+08',
    confirmed_at=CASE WHEN id=$1 THEN '2026-12-29T00:00:00+08'::timestamptz
                      WHEN status='confirmed' THEN '2026-12-28T00:00:00+08'::timestamptz END`, [voided.id]);
  const dates = new URLSearchParams({from: '2026-12-28T00:00:00+08:00', to: '2026-12-29T00:00:00+08:00'}).toString();
  const ids = [draft.id, ...[first.id, second.id].sort().reverse()];
  const selected = [first.id, draft.id, second.id, voided.id].join(',');
  const checked = await f.orders('page=1&limit=1&selectedIds=' + selected);
  assert.equal(checked.total, 4);
  assert.equal(checked.items.length, 1);
  assert.deepEqual(checked.matchingSelectedIds?.sort(), [first.id, second.id].sort());
  await f.get('/orders?selectedIds=invalid', undefined, 400);
  const result = await f.orders(dates);
  assert.deepEqual(result.items.map(o => o.id), ids);
  assert.deepEqual(result.items.map(o => o.dateSource), ['created', 'confirmed', 'confirmed']);
  assert.equal(result.items[0]!.settlement, null);
  assert.equal(result.items[1]!.businessAt, '2026-12-27T16:00:00.000Z');
  assert.equal((await f.orders()).total, 4);
  assert.equal((await f.orders()).totals?.totalAmount, '180.00');
  assert.equal((await f.orders('status=voided')).totals?.outstandingAmount, '0.00');
  assert.deepEqual((await f.lines('status=draft')).totals, zero);
  assert.deepEqual((await f.lines()).totals, {...zero, totalAmount: '180.00'});
  assert.deepEqual((await f.lines(dates)).items.map(l => l.orderId), ids.flatMap(id => [id, id]));
  let cursor = '';
  for (const [index, id] of ids.entries()) {
    const page = await f.orders(dates + '&limit=1' + cursor);
    assert.equal(page.items[0]!.id, id);
    assert.equal(page.total, 3);
    assert.equal(page.totals?.totalAmount, '180.00');
    assert.equal((await f.orders(dates + '&limit=1&page=' + (index + 1))).items[0]!.id, id);
    cursor = page.nextCursor ? '&cursor=' + page.nextCursor : '';
    if (cursor) await f.get('/orders?' + dates + cursor + '&q=新条件', undefined, 400);
  }
  assert.equal(cursor, '');
  const sorted = [...ids, voided.id].sort();
  const old = Buffer.from(JSON.stringify([JSON.stringify(['orders', null, null, null, null, null]), sorted[0]])).toString('base64url');
  assert.deepEqual((await f.orders('cursor=' + old)).items.map(o => o.id), sorted.slice(1));
  await f.get('/orders?cursor=' + old + '&page=1', undefined, 400);
  await f.get('/orders?cursor=broken', undefined, 400);
});

test('多笔核销、退货、补打与改版不放大金额，收款和打印条件同步生效', async t => {
  const f = await fixture(t);
  const order = await f.create();
  const path = '/orders/' + order.id;
  await f.create(true);
  const template = parseSchema('PrintTemplate', await f.write('/print-templates', {name: '出货单', config: printConfig}));
  async function print(current: Order, status: 'user_cancelled' | 'user_confirmed') {
    const job = parseSchema('PrintJob', await f.write(path + '/print-jobs', {
      templateVersionId: template.currentTemplateVersionId, orderRevisionId: current.revisionId,
      clientPlatform: 'desktop_web', expectedVersion: current.version, reprintConfirmed: true
    }));
    await f.write('/print-jobs/' + job.id + '/status', {status, note: ''}, 200, 'PATCH');
  }
  const settlement = async () => parseSchema('OrderSettlementDetail', await f.get(path + '/settlement'));
  async function pay(receiptAmount: string) {
    const before = await settlement();
    await f.write(path + '/settlements', {customerId: order.customerId, receiptAmount, balanceAmount: '0.00',
      expectedVersion: before.orderVersion, expectedAccountVersion: before.accountVersion, method: 'cash'});
  }
  const unpaid = await f.orders('paymentStatus=unpaid');
  assert.equal(unpaid.total, 1);
  assert.equal(unpaid.items[0]!.id, order.id);
  await pay('10.00');
  await pay('20.00');
  for (const reason of ['第一次退货', '再次退货']) {
    await f.write(path + '/returns', {reason, expectedVersion: (await settlement()).orderVersion,
      lines: [{lineId: order.lines[0]!.id, quantityBase: 1}]});
  }
  const returned = parseSchema('OrderAdmin', await f.get(path));
  const unprinted = () => f.orders('printStatus=unprinted&selectedIds=' + order.id);
  assert.deepEqual((await unprinted()).matchingSelectedIds, [order.id]);
  await print(returned, 'user_confirmed');
  assert.deepEqual((await unprinted()).matchingSelectedIds, []);
  await print(returned, 'user_confirmed');
  await print(returned, 'user_cancelled');
  const partial = await f.orders('paymentStatus=partial&printStatus=printed');
  assert.equal(partial.total, 1);
  assert.equal(partial.items[0]!.printSummary?.confirmedCount, 2);
  assert.equal(partial.items[0]!.printSummary?.lastAttemptStatus, 'user_cancelled');
  assert.deepEqual(partial.items[0]!.settlement, (await settlement()).summary);
  assert.deepEqual(partial.totals, {
    totalAmount: '90.00', returnAmount: '18.00', receivableAmount: '72.00',
    receiptAmount: '30.00', balanceAmount: '0.00', outstandingAmount: '42.00'
  });
  const revised = parseSchema('OrderAdmin', await f.write(path + '/revisions', {
    expectedVersion: returned.version, lineChanges: [], reason: '拆分已退段', remark: '更正备注'
  }));
  assert.equal((await f.orders('printStatus=printed')).total, 0);
  assert.deepEqual((await f.orders('printStatus=reprint_required')).totals, partial.totals);
  const segments = await f.lines('printStatus=unprinted&paymentStatus=partial');
  assert.equal(segments.total, 3);
  assert.deepEqual(segments.totals, {totalAmount: '90.00', returnAmount: '18.00'});
  assert.deepEqual(segments.items.map(item => [item.line.kind, item.line.readOnly, item.returnAmount]), [
    ['return_history', true, '18.00'], ['derived', false, '0.00'], ['normal', false, '0.00']
  ]);
  assert.ok(segments.items.every(item => item.revisionId === revised.revisionId && item.printSummary.status === 'reprint_required'));
  assert.equal((await f.lines('printStatus=reprint_required&warehouseName=西')).totals.returnAmount, '0.00');
  await pay('42.00');
  assert.equal((await f.orders('paymentStatus=partial')).total, 0);
  assert.equal((await f.lines('paymentStatus=settled')).total, 3);
  await print(revised, 'user_confirmed');
  assert.equal((await f.orders('paymentStatus=settled&printStatus=printed')).items[0]!.printSummary?.confirmedCount, 3);
  assert.equal((await f.orders('printStatus=reprint_required')).total, 0);
});
