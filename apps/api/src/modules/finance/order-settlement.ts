import type { SchemaValue } from '@huoyoupu/contracts';
import { parseMoney } from '@huoyoupu/money';
import { AppError } from '../../lib/errors.js';
import type { OperationContext } from '../../lib/security.js';
import { applyBalance, recordCash } from './cash.js';
import { readBalance } from './core.js';

// The caller holds the order and account locks until commit. Validate against the
// pre-sale credit, then allocate only after the sale creates its own debt.
export async function prepareSettlement(
  context: OperationContext, customerId: string, orderId: string, total: string,
  input: SchemaValue<'OrderSettlement'>
) {
  const receipt = parseMoney(input.receiptAmount);
  const credit = parseMoney(input.balanceAmount);
  if (receipt + credit > parseMoney(total) || receipt + credit === 0n) {
    throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '收款和抵扣合计必须大于零且不超过本单应收');
  }
  const before = await readBalance(context.client, customerId);
  if (before.version !== input.expectedAccountVersion) {
    throw new AppError('VERSION_CONFLICT', 409, '客户账户已变化，请刷新余额并核对收款', {
      expectedVersion: input.expectedAccountVersion, actualVersion: before.version
    });
  }
  if (credit > parseMoney(before.creditBalance) || credit > parseMoney(before.unallocatedAmount)) {
    throw new AppError('INSUFFICIENT_CUSTOMER_CREDIT', 422, '抵扣超过客户可用余额');
  }
  return async (confirmedAt: Date) => {
    let balance = await readBalance(context.client, customerId);
    if (credit > 0n) {
      balance = await applyBalance(context, customerId, {
        expectedVersion: balance.version,
        allocations: [{ orderId, amount: input.balanceAmount }]
      });
    }
    if (receipt > 0n) {
      const event = await recordCash(context, {
        kind: 'receipt', customerId, amount: input.receiptAmount, method: input.method,
        occurredAt: confirmedAt.toISOString(), allocationMode: 'manual',
        allocations: [{ orderId, amount: input.receiptAmount }]
      });
      balance = event.balance;
    }
    return balance;
  };
}
