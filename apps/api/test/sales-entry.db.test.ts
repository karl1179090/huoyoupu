import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseSchema } from '@huoyoupu/contracts';
import { apiFixture, password, writeHeaders } from './helpers.js';

test('开单联想、精确扫码、原子抵扣收款和幂等重放', async () => {
  const { app, login, cleanup, pool } = await apiFixture();
  try {
    const admin = await login();
    async function post(url: string, payload: object, status = 201, key = randomUUID()) {
      const res = await app.inject({ method: 'POST', url: '/api/v1' + url, headers: writeHeaders(admin, key), payload });
      assert.equal(res.statusCode, status, res.body);
      return res.json();
    }
    async function get(url: string) {
      const res = await app.inject({ url: '/api/v1' + url, headers: { cookie: admin.cookie } });
      assert.equal(res.statusCode, 200, res.body);
      return res.json();
    }
    const customer = parseSchema('Customer', await post('/customers', { code: 'C01', name: '春和便利店' }));
    const path = '/customers/' + customer.id;
    const address = await post(path + '/addresses', { contactName: '测试', phone: '000123456', address: '测试地址', isDefault: true });
    for (const q of ['CHBLD', '123456']) {
      assert.equal((await get('/customers?activeOnly=true&q=' + q)).items[0].id, customer.id);
    }
    const product = parseSchema('Product', await post('/products', { code: 'P01', name: '茶', specification: '250ml',
      baseUnit: { name: '瓶', defaultSalePrice: '5' }, barcodes: [{ unitName: '瓶', value: '001239' }] }));
    const warehouse = await post('/warehouses', { code: 'W01', name: '主仓' });
    const lookup = '/products?warehouseId=' + warehouse.id;
    const history = lookup + '&historyCustomerId=' + customer.id;
    assert.equal((await get(lookup + '&barcode=1239')).items.length, 0);
    assert.equal((await get(lookup + '&barcode=001239')).items[0].stockQuantityBase, 0);
    assert.equal((await get(lookup + '&inStockOnly=true')).items.length, 0);
    const item = { productId: product.id, unitId: product.baseUnitId, quantity: 20 };
    const now = new Date().toISOString();
    await post('/receipts', { kind: 'opening', warehouseId: warehouse.id, receivedAt: now, lines: [{ ...item, unitCost: '2' }] });
    assert.equal((await get(lookup + '&q=250ml&inStockOnly=true')).items[0].stockQuantityBase, 20);
    const draft = await post('/orders', { customerId: customer.id, addressId: address.id, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: [{ ...item, warehouseId: warehouse.id, unitPrice: '5', clientLineId: 'first', allocationMode: 'auto' }] });
    assert.equal(draft.lines[0].allocationMode, 'auto');
    assert.ok(!('batchSelections' in draft.lines[0]));
    const confirm = '/orders/' + draft.id + '/confirm';
    const stale = await get(path + '/balance');
    await post('/cash-events', { kind: 'receipt', amount: '20.00', allocationMode: 'auto', customerId: customer.id, method: 'cash', occurredAt: now });
    const before = await get(path + '/balance');
    const settlement = { receiptAmount: '80.00', balanceAmount: '20.00', method: 'wechat', expectedAccountVersion: before.version };
    const body = { expectedVersion: draft.version, settlement };
    await post(confirm, { ...body, settlement: { ...settlement, expectedAccountVersion: stale.version } }, 409);
    await post(confirm, { ...body, settlement: { ...settlement, receiptAmount: '80.01' } }, 422);
    await post(confirm, { ...body, settlement: { ...settlement, receiptAmount: '0.00', balanceAmount: '21.00' } }, 422);
    assert.equal((await get(history)).items.length, 0);
    assert.equal((await get(lookup)).items[0].stockQuantityBase, 20);
    assert.equal((await get(path + '/balance')).version, before.version);
    const key = randomUUID();
    const result = await post(confirm, body, 200, key);
    assert.deepEqual(await post(confirm, body, 200, key), result);
    assert.equal(result.accountChanges[0].afterNetBalance, '0.00');
    assert.equal((await get(history)).items[0].stockQuantityBase, 0);
    assert.equal((await get(path + '/balance')).unallocatedAmount, '0.00');
    assert.equal((await pool.query("SELECT count(*) FROM cash_events WHERE method='wechat' AND amount=80")).rows[0].count, '1');
    assert.equal((await pool.query('SELECT sum(amount) FROM settlement_allocations WHERE target_order_id=$1', [draft.id])).rows[0].sum, '100.00');
  } finally { await cleanup(); }
});

test('重开草稿改价保留手选批次，确认前停用客户不得出库或记账', async t => {
  const { app, login, cleanup, pool } = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function write(path: string, payload: object, status = 201, method: 'POST' | 'PATCH' = 'POST', key = randomUUID()) {
    const res = await app.inject({ method, url: '/api/v1' + path, headers: writeHeaders(admin, key), payload });
    assert.equal(res.statusCode, status, res.body);
    return res.json();
  }
  async function get(path: string, cookie = admin.cookie) {
    const res = await app.inject({ url: '/api/v1' + path, headers: { cookie } });
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  }
  await write('/users', { loginName: 'worker', password, role: 'employee' });
  const employee = await login('worker');
  const customer = await write('/customers', { code: 'C1', name: '测试客户' });
  const customerPath = '/customers/' + customer.id;
  const address = await write(customerPath + '/addresses', { contactName: '测试', address: '测试地址', isDefault: true });
  const warehouse = await write('/warehouses', { code: 'W1', name: '主仓' });
  const product = parseSchema('Product', await write('/products', { code: 'P1', name: '茶',
    baseUnit: { name: '瓶', defaultSalePrice: '5' }, units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '60' }] }));
  const item = { productId: product.id, warehouseId: warehouse.id };
  const receive = (receivedAt: string, unitCost: string) => write('/receipts', {
    kind: 'opening', warehouseId: warehouse.id, receivedAt, lines: [{ productId: product.id, unitId: product.baseUnitId, quantity: 12, unitCost }]
  });
  await receive('2026-01-01T00:00:00Z', '1');
  const later = await receive('2026-01-02T00:00:00Z', '2');
  const batchSelections = [{ batchId: later.lines[0].batchId, quantityBase: 6 }];
  const line = { ...item, clientLineId: 'manual-1', unitId: product.units.find(u => u.name === '件')!.id,
    quantity: '0.5', unitPrice: '60', priceOrigin: 'manual', allocationMode: 'manual', batchSelections };
  const draft = await write('/orders', { customerId: customer.id, addressId: address.id,
    discountAmount: '0.00', roundOffAmount: '0.00', lines: [line] });
  const path = '/orders/' + draft.id;
  const original = path + '/revisions/' + draft.revisionId;
  function assertDraft(order: unknown) {
    const saved = parseSchema('OrderAdmin', order).lines[0]!;
    assert.equal(saved.clientLineId, line.clientLineId);
    assert.equal(saved.allocationMode, 'manual');
    assert.deepEqual(saved.batchSelections, batchSelections);
    assert.deepEqual(saved.allocations, []);
    return saved;
  }
  function assertNoDraftFields(saved: object) {
    for (const key of ['clientLineId', 'allocationMode', 'batchSelections']) assert.ok(!(key in saved), key);
  }
  assertDraft(draft);
  assertNoDraftFields((await get(path, employee.cookie)).lines[0]);
  const { clientLineId, allocationMode, batchSelections: selected } = assertDraft(await get(path));
  const edited = await write(path, { expectedVersion: draft.version,
    lines: [{ ...line, clientLineId, allocationMode, batchSelections: selected, unitPrice: '50' }] }, 200, 'PATCH');
  assertDraft(edited);

  const setActive = async (active: boolean) => write(customerPath,
    { expectedVersion: (await get(customerPath)).version, active }, 200, 'PATCH');
  await setActive(false);
  const confirm = path + '/confirm';
  const body = { expectedVersion: edited.version };
  const key = randomUUID();
  const blocked = await write(confirm, body, 409, 'POST', key);
  assert.equal(blocked.code, 'RELATED_RECORD_CONFLICT');
  assert.deepEqual(await get(path), edited);
  assert.equal((await pool.query('SELECT quantity_base FROM stock_balances')).rows[0].quantity_base, '24');
  assert.equal((await pool.query('SELECT count(*) FROM customer_ledger_entries')).rows[0].count, '0');
  await setActive(true);
  assert.equal((await write(confirm, body, 409, 'POST', key)).code, blocked.code);
  const sale = await write(confirm, body, 200);
  assert.equal(sale.totalAmount, '25.00');
  assert.equal(sale.costAmount, '12.00');
  assertNoDraftFields(sale.lines[0]);
  assert.equal(sale.lines[0].allocations.length, 1);
  assert.equal(sale.lines[0].allocations[0].batchId, later.lines[0].batchId);
  assert.equal(sale.lines[0].allocations[0].quantityBase, 6);
  assertDraft(await get(original));
  assertNoDraftFields((await get(original, employee.cookie)).lines[0]);
});
