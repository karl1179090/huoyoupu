import type { SchemaValue } from '@huoyoupu/contracts';
import { formatMoney, parseMoney } from '@huoyoupu/money';
import { appendAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { OperationContext } from '../../lib/security.js';
import { lockOrder, requireState } from '../sales/model.js';
import { applyBalance, recordCash } from './cash.js';
import { lockAccounts, readBalance } from './core.js';
import { getOrderSettlement } from './order-settlement-read.js';
import { orderOutstanding } from './settlements.js';

// The caller holds both locks until commit. At confirmation, validate against
// pre-sale credit and defer allocation until the sale creates its own debt.
export async function prepareSettlement(
  context: OperationContext, customerId: string, orderId: string, total: string,
  input: SchemaValue<'OrderSettlement'> & { note?: string }
) {
  const before = await readBalance(context.client, customerId);
  if (before.version !== input.expectedAccountVersion) {
    throw new AppError('VERSION_CONFLICT', 409, '客户账户已变化，请刷新余额并核对收款', {
      expectedVersion: input.expectedAccountVersion, actualVersion: before.version
    });
  }
  const receipt = parseMoney(input.receiptAmount);
  const credit = parseMoney(input.balanceAmount);
  if (receipt + credit > parseMoney(total) || receipt + credit === 0n) {
    throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '收款和抵扣合计必须大于零且不超过本单未收金额');
  }
  if (credit > parseMoney(before.creditBalance) || credit > parseMoney(before.unallocatedAmount)) {
    throw new AppError('INSUFFICIENT_CUSTOMER_CREDIT', 422, '抵扣超过客户可用余额');
  }
  return async (occurredAt: Date) => {
    let balance = await readBalance(context.client, customerId);
    if (credit > 0n) {
      balance = await applyBalance(context, customerId, {
        expectedVersion: balance.version,
        allocations: [{ orderId, amount: input.balanceAmount }]
      }, parseMoney(before.creditBalance));
    }
    if (receipt > 0n) {
      const event = await recordCash(context, {
        kind: 'receipt', customerId, amount: input.receiptAmount, method: input.method,
        occurredAt: occurredAt.toISOString(), allocationMode: 'manual', note: input.note ?? '',
        allocations: [{ orderId, amount: input.receiptAmount }]
      });
      balance = event.balance;
    }
    return balance;
  };
}

export async function settleOrder(
  context: OperationContext, orderId: string, input: SchemaValue<'OrderSettlementInput'>
): Promise<SchemaValue<'OrderSettlementDetail'>> {
  const { client } = context;
  const order = await lockOrder(client, orderId, input.expectedVersion);
  requireState(order, 'confirmed');
  if (order.customer_id !== input.customerId) {
    throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '订单客户不匹配，请刷新订单');
  }
  await lockAccounts(client, [order.customer_id]);
  const due = await orderOutstanding(client, order.customer_id, order.id);
  const settle = await prepareSettlement(context, order.customer_id, order.id, formatMoney(due), input);
  const balance = await settle(new Date());
  await appendAudit(context, {
    entityType: 'order_settlement', entityId: order.id,
    before: { outstandingAmount: formatMoney(due), accountVersion: input.expectedAccountVersion },
    after: {
      customerId: order.customer_id, accountVersion: balance.version, receiptAmount: input.receiptAmount,
      balanceAmount: input.balanceAmount, note: input.note ?? ''
    }
  });
  return getOrderSettlement(client, order.id);
}
