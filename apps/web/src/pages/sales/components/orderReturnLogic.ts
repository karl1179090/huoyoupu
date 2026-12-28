import { formatMoney, parseMoney, returnFromSource, roundHalfUp } from '@huoyoupu/money';
import type { OrderLineAdmin, ReturnInput } from '../../../api/types.js';

type ReturnLine = ReturnInput['lines'][number];
export type ReturnDraft = {
  quantity?: string;
  disposition?: ReturnLine['restockDisposition'];
  allocationId?: string;
};

export function previewReturn(line: OrderLineAdmin, draft: ReturnDraft) {
  const remaining = line.quantityBase - line.returnedQuantityBase;
  const limit = line.readOnly || line.kind === 'return_history' ? 0
    : Math.max(0, Math.min(remaining, line.returnableQuantityBase ?? remaining));
  const raw = draft.quantity?.trim();
  const result: { limit: number; input?: ReturnLine; error?: string; value: bigint } = { limit, value: 0n };
  if (!raw) return result;
  const quantityBase = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(quantityBase)) {
    result.error = '请输入正整数基础量';
  } else if (quantityBase > limit) {
    result.error = `剩余可退 ${limit}，请减少数量`;
  } else if (draft.allocationId && !line.allocations.some(
    a => a.id === draft.allocationId && quantityBase <= a.quantityBase && a.warehouseId === line.warehouseId
  )) {
    result.error = '所选批次数量不足，请减少数量或改用自动分配';
  } else {
    const amount = parseMoney(line.netAmount);
    const quantity = BigInt(line.quantityBase);
    const allocatedQuantity = BigInt(line.returnedQuantityBase);
    // 兼容未带累计退货金额的旧响应，和服务端按同一原行累计分摊。
    const allocatedAmount = line.returnedNetAmount === undefined
      ? roundHalfUp(amount * allocatedQuantity, quantity) : parseMoney(line.returnedNetAmount);
    try {
      result.value = returnFromSource({ amount, quantity, allocatedQuantity, allocatedAmount }, BigInt(quantityBase)).amount;
      result.input = {
        lineId: line.id,
        quantityBase,
        restockDisposition: draft.disposition ?? 'pending',
        ...(draft.allocationId ? { allocationSelections: [{ saleAllocationId: draft.allocationId, quantityBase }] } : {}),
      };
    } catch {
      result.error = '原单退货记录不一致，请刷新后核对';
    }
  }
  return result;
}

export function prepareReturn(lines: OrderLineAdmin[], drafts: Record<string, ReturnDraft>) {
  const rows = lines.map(line => ({ line, ...previewReturn(line, drafts[line.id] ?? {}) }));
  const inputs = rows.flatMap(row => row.input ? [row.input] : []);
  const valid = inputs.length > 0 && rows.every(row => !row.error);
  const total = formatMoney(rows.reduce((sum, row) => sum + row.value, 0n));
  return { rows, inputs, valid, total };
}
