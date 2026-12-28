import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { apiFixture, password, writeHeaders } from './helpers.js';

async function fixture(t: TestContext) {
  const { app, login, cleanup, pool } = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function post(path: string, payload: object, status = 201) {
    const res = await app.inject({ method: 'POST', url: '/api/v1' + path, headers: writeHeaders(admin), payload });
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  function read(id: string, cookie = admin.cookie) {
    return app.inject({ url: '/api/v1/orders/' + id + '/settlement', headers: { cookie } });
  }
  async function detail(id: string) {
    const res = await read(id);
    assert.equal(res.statusCode, 200, res.body);
    return parseSchema('OrderSettlementDetail', res.json());
  }
  async function customer(code: string) {
    const { id } = parseSchema('Customer', await post('/customers', { code, name: '测试客户' + code }));
    await post('/customers/' + id + '/addresses', { contactName: '测试', address: '测试地址', isDefault: true });
    return id;
  }
  const customerId = await customer('A');
  const product = parseSchema('Product', await post('/products', {
    code: 'P', name: '测试商品', baseUnit: { name: '瓶', defaultSalePrice: '10' }
  }));
  const warehouse = parseSchema('Warehouse', await post('/warehouses', { code: 'W', name: '仓' }));
  const item = { productId: product.id, unitId: product.baseUnitId };
  const occurredAt = new Date().toISOString();
  await post('/receipts', {
    kind: 'opening', warehouseId: warehouse.id, receivedAt: occurredAt, lines: [{ ...item, quantity: 100, unitCost: '3' }]
  });
  async function draft(quantity = 10) {
    return parseSchema('OrderAdmin', await post('/orders', {
      customerId, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: [{ ...item, clientLineId: 'line', warehouseId: warehouse.id, quantity, unitPrice: '10', allocationMode: 'auto' }]
    }));
  }
  async function confirm(order: SchemaValue<'OrderAdmin'>, settlement?: SchemaValue<'OrderSettlement'>) {
    return parseSchema('OrderAdmin', await post('/orders/' + order.id + '/confirm',
      { expectedVersion: order.version, settlement }, 200));
  }
  async function receipt(amount: string, allocations?: SchemaValue<'PaymentAllocation'>[]) {
    return parseSchema('CashEvent', await post('/cash-events', {
      kind: 'receipt', customerId, amount, occurredAt, method: 'cash', allocationMode: 'manual', allocations, note: '原实收备注'
    }));
  }
  async function returnGoods(order: SchemaValue<'OrderAdmin'>, quantityBase: number) {
    return parseSchema('SalesReturn', await post('/orders/' + order.id + '/returns', {
      expectedVersion: order.version, reason: '测试退货', lines: [{ lineId: order.lines[0]!.id, quantityBase }]
    }));
  }
  return { post, login, customer, customerId, pool, draft, confirm, receipt, returnGoods, read, detail };
}

test('本单仅计一款多单中的分配金额，冲正后保留分配和释放，员工无权查阅', async t => {
  const f = await fixture(t);
  const draft = await f.draft(4);
  assert.equal((await f.read(draft.id)).statusCode, 409);
  assert.equal((await f.read(randomUUID())).statusCode, 404);
  const first = await f.confirm(draft);
  const second = await f.confirm(await f.draft());
  const cash = await f.receipt('100.00', [{ orderId: first.id, amount: '40.00' }, { orderId: second.id, amount: '60.00' }]);
  const a = await f.detail(first.id);
  const b = await f.detail(second.id);
  assert.equal(a.summary.receiptAmount, '40.00');
  assert.equal(a.summary.paymentStatus, 'settled');
  assert.deepEqual(b.summary, {
    totalAmount: '100.00', returnAmount: '0.00', receivableAmount: '100.00', receiptAmount: '60.00',
    balanceAmount: '0.00', outstandingAmount: '40.00', paymentStatus: 'partial'
  });
  assert.equal(b.accountVersion, cash.balance.version);
  assert.equal(b.orderVersion, second.version);
  assert.deepEqual(b.records.map(r => [r.receiptId, r.receiptAmount, r.amount, r.occurredAt, r.note, r.atConfirmation]),
    [[cash.id, '100.00', '60.00', cash.occurredAt, '原实收备注', false]]);
  await f.post('/users', { loginName: 'worker', role: 'employee', password });
  const worker = await f.login('worker');
  for (const id of [second.id, randomUUID()]) assert.equal((await f.read(id, worker.cookie)).statusCode, 403);

  await f.post('/cash-events/' + cash.id + '/reverse', { expectedVersion: cash.version, reason: '错误登记' }, 200);
  const reversed = await f.detail(second.id);
  assert.equal(reversed.summary.paymentStatus, 'unpaid');
  assert.equal(reversed.summary.outstandingAmount, '100.00');
  assert.deepEqual(reversed.records.map(r => [r.kind, r.fundType, r.reversed, r.amount, r.reversesAllocationId]),
    [['allocate', 'receipt', true, '60.00', null], ['release', 'receipt', true, '60.00', b.records[0]!.id]]);
  await f.post('/orders/' + first.id + '/void', { expectedVersion: first.version, reason: '取消' }, 200);
  assert.equal((await f.read(first.id)).statusCode, 409);
});

test('期初与历史实收抵扣可与开单实收、后续实收并存，换客户只保留旧核销轨迹', async t => {
  const f = await fixture(t);
  await f.post('/customers/' + f.customerId + '/opening-balance', {
    amount: '-10.00', effectiveAt: '2025-01-01T00:00:00Z', reason: '期初'
  });
  const prepaid = await f.receipt('10.00');
  const order = await f.confirm(await f.draft(), {
    expectedAccountVersion: prepaid.balance.version, receiptAmount: '30.00', balanceAmount: '20.00', method: 'cash'
  });
  const later = await f.receipt('10.00', [{ orderId: order.id, amount: '10.00' }]);
  const detail = await f.detail(order.id);
  assert.equal(detail.summary.receiptAmount, '40.00');
  assert.equal(detail.summary.balanceAmount, '20.00');
  assert.equal(detail.summary.outstandingAmount, '40.00');
  assert.deepEqual(detail.records.map(r => [r.fundType, r.amount, r.atConfirmation]),
    [['balance', '10.00', true], ['balance', '10.00', true], ['receipt', '30.00', true], ['receipt', '10.00', false]]);
  assert.equal(detail.records[0]!.receiptId, null);
  assert.equal(detail.records[0]!.receiptAmount, null);
  assert.equal(detail.records[0]!.occurredAt, null);
  assert.equal(detail.records[1]!.receiptId, prepaid.id);
  assert.equal(detail.records[3]!.receiptId, later.id);
  const customerId = await f.customer('B');
  await f.post('/orders/' + order.id + '/revisions', {
    expectedVersion: order.version, customerId, reason: '更正客户', lineChanges: []
  });
  const moved = await f.detail(order.id);
  assert.equal(moved.customerId, customerId);
  assert.equal(moved.summary.outstandingAmount, '100.00');
  assert.equal(moved.summary.paymentStatus, 'unpaid');
  assert.equal(moved.records.length, 8);
  assert.ok(moved.records.every(r => r.customerId === f.customerId));
  for (const original of detail.records) {
    const release = moved.records.find(r => r.reversesAllocationId === original.id);
    assert.equal(release?.fundType, original.fundType);
    assert.equal(release.atConfirmation, false);
  }
});

test('已收齐后退货只释放核销，不改变原收款或登记退款，零应收算结清', async t => {
  const f = await fixture(t);
  const order = await f.confirm(await f.draft());
  const cash = await f.receipt('100.00', [{ orderId: order.id, amount: '100.00' }]);
  const returned = await f.returnGoods(order, 3);
  const detail = await f.detail(order.id);
  assert.deepEqual(detail.summary, {
    totalAmount: '100.00', returnAmount: '30.00', receivableAmount: '70.00',
    receiptAmount: '70.00', balanceAmount: '0.00', outstandingAmount: '0.00', paymentStatus: 'settled'
  });
  assert.equal(detail.orderVersion, returned.orderVersion);
  assert.equal(detail.availableBalance, '0.00');
  assert.deepEqual(detail.records.map(r => [r.kind, r.receiptId, r.receiptAmount, r.amount, r.reversed]),
    [['allocate', cash.id, '100.00', '100.00', false], ['release', cash.id, '100.00', '30.00', false]]);
  await f.returnGoods({ ...order, version: returned.orderVersion }, 7);
  const zero = await f.detail(order.id);
  assert.equal(zero.summary.receivableAmount, '0.00');
  assert.equal(zero.summary.receiptAmount, '0.00');
  assert.equal(zero.summary.paymentStatus, 'settled');
  assert.equal((await f.pool.query('SELECT * FROM cash_events')).rowCount, 1);
  const next = await f.confirm(await f.draft(6));
  assert.equal((await f.detail(next.id)).availableBalance, '40.00');
  await f.receipt('100.00');
  assert.equal((await f.detail(next.id)).availableBalance, '60.00');
});

test('同一收款先实收再抵扣，退货分别按原核销类别释放', async t => {
  const f = await fixture(t);
  const order = await f.confirm(await f.draft());
  const cash = await f.receipt('150.00', [{ orderId: order.id, amount: '60.01' }]);
  await f.post('/customers/' + f.customerId + '/balance-applications', {
    expectedVersion: cash.balance.version, allocations: [{ orderId: order.id, amount: '39.99' }]
  });
  const paid = await f.detail(order.id);
  assert.equal(paid.summary.receiptAmount, '60.01');
  assert.equal(paid.summary.balanceAmount, '39.99');
  assert.equal(paid.summary.paymentStatus, 'settled');
  await f.returnGoods(order, 5);
  const detail = await f.detail(order.id);
  assert.equal(detail.summary.receiptAmount, '50.00');
  assert.equal(detail.summary.balanceAmount, '0.00');
  assert.equal(detail.summary.outstandingAmount, '0.00');
  assert.ok(detail.records.every(r => r.receiptId === cash.id && !r.atConfirmation));
  assert.deepEqual(detail.records.filter(r => r.kind === 'release').map(r => [r.fundType, r.amount]),
    [['balance', '39.99'], ['receipt', '10.01']]);
});
