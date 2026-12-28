import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ContractValidationError, parseOperationRequest, parseOperationResponse, projectOrderResponse, validateSchema
} from '../src/index.js';
import { fixture } from './fixtures.js';

test('order search accepts legacy cursors and page queries separately', () => {
  const query = {
    from: '2026-12-28T00:00:00+08:00', to: '2026-12-29T00:00:00+08:00',
    status: 'confirmed', customerId: fixture('Id'), warehouseId: fixture('Id'), orderNo: 'S-001',
    printStatus: 'reprint_required', paymentStatus: 'partial', page: 2, limit: 20
  };
  parseOperationRequest('listOrders', { query: { cursor: 'opaque', limit: 50, q: '样例' } });
  parseOperationRequest('listOrders', { query });
  parseOperationRequest('listOrderLines', { query: { ...query, product: '00102', productId: fixture('Id') } });
  for (const operation of ['listOrders', 'listOrderLines'] as const) {
    parseOperationRequest(operation, { query: { customerName: '商行', warehouseName: '东仓' } });
    parseOperationRequest(operation, { query: { ...query, customerName: '客'.repeat(200), warehouseName: '仓'.repeat(100) } });
    for (const invalid of [{ customerName: '客'.repeat(201) }, { warehouseName: '仓'.repeat(101) }]) {
      assert.throws(() => parseOperationRequest(operation, { query: invalid }), ContractValidationError);
    }
  }
  for (const invalid of [{ page: 0 }, { page: 1, cursor: 'next' }, { product: '001' }, { paymentStatus: 'pending' }]) {
    assert.throws(() => parseOperationRequest('listOrders', { query: invalid }), ContractValidationError);
  }
  assert.throws(() => parseOperationRequest('listOrderLines', { query: { cursor: 'next' } }), ContractValidationError);
  for (const role of ['admin', 'employee'] as const) {
    parseOperationResponse('listOrders', 200, role, { items: [], nextCursor: null, asOf: fixture('Instant') });
  }
});

test('order and line pages protect settlement, totals and nested return fields', () => {
  const orders = fixture('OrderPageAdmin');
  const publicPage = projectOrderResponse('employee', 'page', orders);
  assert.equal(Object.hasOwn(publicPage.items[0]!, 'settlement'), false);
  assert.equal(Object.hasOwn(publicPage.totals!, 'receiptAmount'), false);
  assert.throws(() => parseOperationResponse('listOrders', 200, 'employee', { ...publicPage, totals: orders.totals }), ContractValidationError);
  const lines = fixture('OrderLinePageAdmin');
  lines.items[0].line.productCode = '00102';
  lines.items[0].line.netAmount = '54.00';
  lines.totals.totalAmount = '90.00';
  lines.total = 2;
  lines.limit = 1;
  const admin = parseOperationResponse('listOrderLines', 200, 'admin', lines);
  assert.ok(admin.items[0]!.settlement);
  assert.throws(() => parseOperationResponse('listOrderLines', 200, 'employee', lines), ContractValidationError);
  const employee = projectOrderResponse('employee', 'lines', lines);
  assert.equal(employee.items[0]!.line.productCode, '00102');
  assert.equal(employee.totals.totalAmount, '90.00');
  assert.equal(Object.hasOwn(employee.items[0]!, 'settlement'), false);
  for (const field of ['costAmount', 'grossProfit', 'returnableQuantityBase', 'returnedNetAmount']) {
    const value = structuredClone(employee);
    Object.assign(value.items[0]!.line, { [field]: fixture('OrderLineAdmin')[field] });
    assert.throws(() => parseOperationResponse('listOrderLines', 200, 'employee', value), ContractValidationError);
  }
  const historical = fixture('OrderAdmin');
  Object.assign(historical, { issuerName: null, customerPhone: null, isCurrentRevision: false });
  historical.lines[0].productCode = null;
  const snapshot = projectOrderResponse('employee', 'revision', historical);
  assert.equal(snapshot.lines[0]?.productCode, null);
  assert.equal(Object.hasOwn(snapshot.lines[0]!, 'returnableQuantityBase'), false);
});

test('targeted settlement validates nonzero amounts, versions, headers and administrator scope', () => {
  const path = { orderId: fixture('Id') };
  const headers = { 'Idempotency-Key': 'settle-example-0001', 'X-CSRF-Token': 'challenge' };
  const body = {
    expectedVersion: 3, expectedAccountVersion: 2, customerId: fixture('Id'),
    receiptAmount: '400.00', balanceAmount: '100.00', method: 'cash', note: '本单收款'
  };
  parseOperationRequest('getOrderSettlement', { path });
  parseOperationRequest('settleOrder', { path, headers, body });
  parseOperationRequest('settleOrder', { path, headers, body: { ...body, receiptAmount: '0.00' } });
  assert.throws(() => parseOperationRequest('settleOrder', { path, body }), ContractValidationError);
  for (const invalid of [
    { expectedVersion: 0 }, { expectedAccountVersion: 0 }, { customerId: '' },
    { receiptAmount: '0.00', balanceAmount: '0.00' }, { receiptAmount: '1.005' }, { balanceAmount: '-1.00' }
  ]) assert.equal(validateSchema('OrderSettlementInput', { ...body, ...invalid }), false);
  const detail = fixture('OrderSettlementDetail');
  parseOperationResponse('getOrderSettlement', 200, 'admin', detail);
  parseOperationResponse('settleOrder', 201, 'admin', detail);
  assert.throws(() => parseOperationResponse('getOrderSettlement', 200, 'employee', detail), /Role cannot access/);
  assert.throws(() => parseOperationResponse('settleOrder', 201, 'employee', detail), /Role cannot access/);
  const error = { code: 'VERSION_CONFLICT', message: '刷新订单', requestId: 'example', retryable: false,
    details: { expectedVersion: 3, actualVersion: 4 } };
  parseOperationResponse('settleOrder', 409, 'admin', error);
  parseOperationResponse('listOrderLines', 403, 'employee', { ...error, code: 'FORBIDDEN', message: '无权筛选', details: {} });
  assert.throws(() => parseOperationResponse('settleOrder', 409, 'admin', {
    ...error, details: { ...error.details, creditBalance: '1.00' }
  }), ContractValidationError);
});

test('administrators can read order activity and return sources without raw audit snapshots', () => {
  const path = { orderId: fixture('Id') };
  parseOperationRequest('listOrderOperations', { path, query: { limit: 10 } });
  const operations = fixture('OrderOperationPage');
  parseOperationResponse('listOrderOperations', 200, 'admin', operations);
  assert.throws(() => parseOperationResponse('listOrderOperations', 200, 'employee', operations), /Role cannot access/);
  operations.items[0].afterSnapshot = { customerId: fixture('Id') };
  assert.throws(() => parseOperationResponse('listOrderOperations', 200, 'admin', operations), ContractValidationError);
  const returns = fixture('ReturnPage');
  returns.items[0].reason = '外包装损坏';
  returns.items[0].lines[0].productName = '样品';
  parseOperationResponse('listOrderReturns', 200, 'admin', returns);
  assert.throws(() => parseOperationResponse('listOrderReturns', 200, 'employee', returns), /Role cannot access/);
  parseOperationResponse('confirmReturn', 422, 'admin', {
    code: 'RETURN_EXCEEDS_SOURCE', message: '超过剩余可退量', requestId: 'example', retryable: false,
    details: { relatedIds: [fixture('Id')] }
  });
});
