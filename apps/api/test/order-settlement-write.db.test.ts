import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { apiFixture, password, writeHeaders } from './helpers.js';

function payment(detail: SchemaValue<'OrderSettlementDetail'>, receiptAmount: string, balanceAmount = '0.00'): SchemaValue<'OrderSettlementInput'> {
  return {
    customerId: detail.customerId, expectedVersion: detail.orderVersion, expectedAccountVersion: detail.accountVersion,
    receiptAmount, balanceAmount, method: 'wechat', note: '门店结算'
  };
}

async function fixture(t: TestContext) {
  const { app, login, cleanup, pool } = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function post(path: string, payload: object, status = 201) {
    const res = await app.inject({ method: 'POST', url: '/api/v1' + path, headers: writeHeaders(admin), payload });
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  const { id: customerId } = parseSchema('Customer', await post('/customers', { code: 'A', name: '结算客户' }));
  await post('/customers/' + customerId + '/addresses', { contactName: '测试', address: '测试地址', isDefault: true });
  const product = parseSchema('Product', await post('/products', {
    code: 'P', name: '测试商品', baseUnit: { name: '瓶', defaultSalePrice: '10' }
  }));
  const { id: warehouseId } = parseSchema('Warehouse', await post('/warehouses', { code: 'W', name: '仓' }));
  const item = { productId: product.id, unitId: product.baseUnitId };
  await post('/receipts', {
    kind: 'opening', warehouseId, receivedAt: new Date().toISOString(), lines: [{ ...item, quantity: 100, unitCost: '3' }]
  });
  async function order(quantity: number, confirm = true) {
    const draft = parseSchema('OrderAdmin', await post('/orders', {
      customerId, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: [{ ...item, clientLineId: 'line', warehouseId, quantity, unitPrice: '10', allocationMode: 'auto' }]
    }));
    return confirm ? parseSchema('OrderAdmin', await post('/orders/' + draft.id + '/confirm', { expectedVersion: draft.version }, 200)) : draft;
  }
  async function detail(id: string) {
    const res = await app.inject({ url: '/api/v1/orders/' + id + '/settlement', headers: { cookie: admin.cookie } });
    assert.equal(res.statusCode, 200, res.body);
    return parseSchema('OrderSettlementDetail', res.json());
  }
  function settle(id: string, payload: SchemaValue<'OrderSettlementInput'>, headers = writeHeaders(admin)) {
    return app.inject({ method: 'POST', url: '/api/v1/orders/' + id + '/settlements', headers, payload });
  }
  async function opening(amount: string) {
    await post('/customers/' + customerId + '/opening-balance', { amount, effectiveAt: '2025-01-01T00:00:00Z', reason: '余额' });
  }
  async function effects() {
    return (await pool.query(`SELECT
      (SELECT COUNT(*)::int FROM cash_events) AS cash,
      (SELECT COUNT(*)::int FROM customer_ledger_entries) AS ledger,
      (SELECT COUNT(*)::int FROM settlement_allocations) AS allocations,
      (SELECT COUNT(*)::int FROM stock_movements) AS movements,
      (SELECT COUNT(*)::int FROM order_revisions) AS revisions,
      (SELECT COUNT(*)::int FROM audit_events WHERE entity_type='order_settlement') AS settlements`)).rows[0]!;
  }
  return { pool, post, login, admin, order, detail, settle, opening, effects };
}

test('本单抵扣后全收只分配给目标订单，同键重试重放原结算且不重复入账', async t => {
  const f = await fixture(t);
  const early = await f.order(4);
  const { id } = await f.order(50);
  await f.opening('-640.00');
  const before = await f.detail(id);
  assert.equal(before.availableBalance, '100.00');
  const baseline = await f.effects();
  const headers = writeHeaders(f.admin);
  const body = payment(before, '400.00', '100.00');
  const res = await f.settle(id, body, headers);
  assert.equal(res.statusCode, 201, res.body);
  const paid = parseSchema('OrderSettlementDetail', res.json());
  assert.equal(paid.orderVersion, before.orderVersion);
  assert.equal(paid.availableBalance, '0.00');
  assert.deepEqual(paid.summary, {
    totalAmount: '500.00', returnAmount: '0.00', receivableAmount: '500.00', receiptAmount: '400.00',
    balanceAmount: '100.00', outstandingAmount: '0.00', paymentStatus: 'settled'
  });
  assert.deepEqual(paid.records.map(r => [r.fundType, r.amount, r.atConfirmation, r.note]),
    [['balance', '100.00', false, body.note], ['receipt', '400.00', false, body.note]]);
  assert.deepEqual((await f.pool.query('SELECT amount,method,note FROM cash_events')).rows,
    [{ amount: '400.00', method: 'wechat', note: body.note }]);
  const replay = await f.settle(id, body, headers);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.deepEqual(replay.json(), paid);
  assert.equal((await f.settle(id, { ...body, note: '改备注' }, headers)).json().code, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await f.settle(id, payment(paid, '0.01'))).statusCode, 422);
  assert.deepEqual(await f.detail(id), paid);
  const unchanged = await f.detail(early.id);
  assert.equal(unchanged.summary.outstandingAmount, '40.00');
  assert.deepEqual(unchanged.records, []);
  assert.deepEqual(await f.effects(), { ...baseline, ledger: baseline.ledger + 1, cash: 1, allocations: 2, settlements: 1 });
});

test('仅抵扣不产生现金，旧账户版本失效，并发部分收款只生效一次', async t => {
  const f = await fixture(t);
  const { id } = await f.order(5);
  await f.opening('-70.00');
  const before = await f.detail(id);
  const baseline = await f.effects();
  const credit = await f.settle(id, payment(before, '0.00', '20.00'));
  assert.equal(credit.statusCode, 201, credit.body);
  const partial = parseSchema('OrderSettlementDetail', credit.json());
  assert.equal(partial.summary.outstandingAmount, '30.00');
  assert.equal(partial.records[0]!.note, '门店结算');
  assert.deepEqual(await f.effects(), { ...baseline, allocations: 1, settlements: 1 });
  const stale = await f.settle(id, payment(before, '50.00'));
  assert.equal(stale.statusCode, 409);
  assert.deepEqual(stale.json().details, { expectedVersion: before.accountVersion, actualVersion: partial.accountVersion });
  const body = payment(partial, '12.34');
  const results = await Promise.all([f.settle(id, body), f.settle(id, body)]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [201, 409]);
  assert.equal(results.find(r => r.statusCode === 409)!.json().code, 'VERSION_CONFLICT');
  const current = await f.detail(id);
  assert.equal(current.summary.paymentStatus, 'partial');
  assert.equal(current.summary.receiptAmount, '12.34');
  assert.equal(current.summary.outstandingAmount, '17.66');
  assert.deepEqual(await f.effects(), { ...baseline, ledger: baseline.ledger + 1, cash: 1, allocations: 2, settlements: 2 });
});

test('状态、版本、权限、客户及金额校验失败不留下任何资金或库存变动', async t => {
  const f = await fixture(t);
  const draft = await f.order(2, false);
  const { id } = await f.order(5);
  await f.opening('-70.00');
  const before = await f.detail(id);
  const body = payment(before, '30.00', '20.00');
  const baseline = await f.effects();
  await f.post('/users', { loginName: 'worker', role: 'employee', password });
  assert.equal((await f.settle(id, body, writeHeaders(await f.login('worker')))).statusCode, 403);
  assert.equal((await f.settle(id, body, { ...writeHeaders(f.admin), 'x-csrf-token': '' })).statusCode, 403);
  assert.equal((await f.settle(randomUUID(), body)).statusCode, 404);
  assert.equal((await f.settle(draft.id, { ...body, expectedVersion: draft.version })).json().code, 'ORDER_STATE_CONFLICT');
  const stale = await f.settle(id, { ...body, expectedVersion: before.orderVersion - 1 });
  assert.equal(stale.statusCode, 409);
  assert.deepEqual(stale.json().details, { expectedVersion: before.orderVersion - 1, actualVersion: before.orderVersion });
  assert.equal((await f.settle(id, { ...body, customerId: randomUUID() })).json().code, 'INVALID_CUSTOMER_ALLOCATION');
  assert.equal((await f.settle(id, payment(before, '0.00'))).statusCode, 400);
  assert.equal((await f.settle(id, payment(before, '-0.01', '1.00'))).statusCode, 400);
  assert.equal((await f.settle(id, payment(before, '30.01', '20.00'))).json().code, 'INVALID_CUSTOMER_ALLOCATION');
  assert.equal((await f.settle(id, payment(before, '1.00', '20.01'))).json().code, 'INSUFFICIENT_CUSTOMER_CREDIT');
  // Fail the second leg after the first allocation was inserted to exercise transaction rollback.
  await f.pool.query("ALTER TABLE cash_events ADD CONSTRAINT test_reject_receipt CHECK (kind <> 'receipt')");
  assert.equal((await f.settle(id, body)).statusCode, 422);
  assert.deepEqual(await f.effects(), baseline);
  assert.deepEqual(await f.detail(id), before);
  const voided = parseSchema('OrderAdmin', await f.post('/orders/' + id + '/void', { expectedVersion: body.expectedVersion, reason: '取消' }, 200));
  const afterVoid = await f.effects();
  assert.equal((await f.settle(id, { ...body, expectedVersion: voided.version })).json().code, 'ORDER_STATE_CONFLICT');
  assert.deepEqual(await f.effects(), afterVoid);
});
