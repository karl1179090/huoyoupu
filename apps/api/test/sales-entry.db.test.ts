import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseSchema } from '@huoyoupu/contracts';
import { apiFixture, writeHeaders } from './helpers.js';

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
    await post('/receipts', { kind: 'purchase', warehouseId: warehouse.id, receivedAt: now, lines: [{ ...item, unitCost: '2' }] });
    assert.equal((await get(lookup + '&q=250ml&inStockOnly=true')).items[0].stockQuantityBase, 20);
    const draft = await post('/orders', { customerId: customer.id, addressId: address.id, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: [{ ...item, warehouseId: warehouse.id, unitPrice: '5', clientLineId: 'first', allocationMode: 'auto' }] });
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
