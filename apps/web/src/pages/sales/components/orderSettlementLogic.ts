import type { OrderSettlementDetail, OrderSettlementInput } from '../../../api/types.js';
import { moneyToCentsBigInt as cents, centsBigIntToMoney as money } from '../../finance/financeLogic.js';
import { normalizeMoneyInput } from './moneyInput.js';

export type SettlementDraft = Pick<OrderSettlementInput, 'receiptAmount' | 'balanceAmount' | 'method' | 'note'>;

export function calculateOrderSettlement(detail: OrderSettlementDetail, draft: SettlementDraft) {
  const due = cents(detail.summary.outstandingAmount);
  const receipt = normalizeMoneyInput(draft.receiptAmount);
  const credit = normalizeMoneyInput(draft.balanceAmount);
  const applied = cents(credit.value);
  const received = cents(receipt.value);
  const creditError = credit.error || (applied > cents(detail.availableBalance) || applied > due
    ? '抵扣金额超过本单可抵扣余额' : null);
  const error = creditError || receipt.error ||
    (applied + received === 0n ? '实收和抵扣不能同时为零' :
      applied + received > due ? '实收和抵扣合计不能超过本单未收' : null);
  const input: OrderSettlementInput | undefined = error ? undefined : {
    expectedVersion: detail.orderVersion,
    expectedAccountVersion: detail.accountVersion,
    customerId: detail.customerId,
    receiptAmount: receipt.value,
    balanceAmount: credit.value,
    method: draft.method,
    note: draft.note?.trim(),
  };
  return {
    error, input,
    fullReceipt: creditError ? undefined : money(due - applied),
    remaining: error ? undefined : money(due - applied - received),
    hasReceipt: received > 0n,
  };
}
