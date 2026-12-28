import assert from 'node:assert/strict';
import test from 'node:test';
import type { OrderSettlementDetail } from '../src/api/types.js';
import { calculateOrderSettlement } from '../src/pages/sales/components/orderSettlementLogic.js';

const detail: OrderSettlementDetail = {
  orderId: 'order', orderVersion: 3, accountVersion: 7, customerId: 'customer',
  availableBalance: '0.20', records: [],
  summary: { totalAmount: '1.00', returnAmount: '0.30', receivableAmount: '0.70',
    receiptAmount: '0.40', balanceAmount: '0.00', outstandingAmount: '0.30', paymentStatus: 'partial' },
};
const draft = { receiptAmount: '0.1', balanceAmount: '0.2', method: 'wechat', note: '  测试  ' } as const;

test('全收按未收减抵扣计算，提交双版本、客户、方式及两位金额', () => {
  const result = calculateOrderSettlement(detail, draft);
  assert.equal(result.fullReceipt, '0.10');
  assert.equal(result.remaining, '0.00');
  assert.deepEqual(result.input, {
    expectedVersion: 3, expectedAccountVersion: 7, customerId: 'customer',
    receiptAmount: '0.10', balanceAmount: '0.20', method: 'wechat', note: '测试',
  });
  const credit = calculateOrderSettlement(detail, { ...draft, receiptAmount: '' });
  assert.equal(credit.input?.receiptAmount, '0.00');
  assert.equal(credit.remaining, '0.10');
  const large = calculateOrderSettlement({
    ...detail, summary: { ...detail.summary, outstandingAmount: '999999999999999999.99' },
  }, draft);
  assert.equal(large.fullReceipt, '999999999999999999.79');
  assert.equal(large.remaining, '999999999999999999.69');
});

test('非法金额、双零、余额不足、超额均禁止提交，同时保留合法抵扣后的全收入口', () => {
  for (const [receiptAmount, balanceAmount] of [
    ['0', ''], ['', '-1'], ['-1', ''], ['0.001', ''], ['1e1', '0'], ['', '0.21'], ['0.11', '0.2'],
  ] as const) {
    const result = calculateOrderSettlement(detail, { ...draft, receiptAmount, balanceAmount });
    assert.ok(result.error);
    assert.equal(result.input, undefined);
  }
  assert.equal(calculateOrderSettlement(detail, { ...draft, receiptAmount: '0.30' }).fullReceipt, '0.10');
  assert.equal(calculateOrderSettlement(detail, { ...draft, balanceAmount: '0.21' }).fullReceipt, undefined);
});
