import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePayment, emptyPayment } from '../src/pages/sales/components/entryLogic.js';

const balance = { customerId: 'test', version: 9, netBalance: '-1.20', creditBalance: '1.20',
  receivableBalance: '0.00', unallocatedAmount: '5.00', asOf: '2026-01-01T00:00:00Z' };

test('挂账不附带资金参数，抵扣受净余额与资金来源双重约束', () => {
  assert.equal(calculatePayment('10.00', undefined, emptyPayment).settlement, undefined);
  assert.equal(calculatePayment('10.00', balance, emptyPayment).fullCredit, '1.20');
  assert.equal(calculatePayment('10.00', { ...balance, unallocatedAmount: '0.50' }, emptyPayment).fullCredit, '0.50');
  assert.equal(calculatePayment('0.30', balance, { ...emptyPayment, receipt: '0.1' }).fullCredit, '0.20');
});

test('全收按分扣减，收款无效或超额不生成结算请求', () => {
  const paid = calculatePayment('0.30', balance, { ...emptyPayment, receipt: '0.1', credit: '0.2' });
  assert.equal(paid.fullReceipt, '0.10');
  assert.equal(paid.remaining, '0.00');
  assert.equal(paid.settlement?.expectedAccountVersion, 9);
  for (const receipt of ['0.301', '-1', '0.31']) {
    const result = calculatePayment('0.30', balance, { ...emptyPayment, receipt });
    assert.ok(result.error);
    assert.equal(result.settlement, undefined);
  }
});
