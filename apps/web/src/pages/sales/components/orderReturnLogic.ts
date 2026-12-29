import { formatMoney, normalizePackageQuantity, parseMoney, returnFromSource, roundHalfUp, toBaseQuantity } from '@huoyoupu/money';
import type { OrderLineAdmin, ReturnInput } from '../../../api/types.js';

type ReturnLine = ReturnInput['lines'][number];
export type ReturnDraft = {
  quantity?: string;
  mode?: 'package' | 'base';
  disposition?: ReturnLine['restockDisposition'];
  allocationId?: string;
};

export function previewReturn(line: OrderLineAdmin, draft: ReturnDraft) {
  const remaining = line.quantityBase - line.returnedQuantityBase;
  const limit = line.readOnly || line.kind === 'return_history' ? 0
    : Math.max(0, Math.min(remaining, line.returnableQuantityBase ?? remaining));
  const usePackage = (draft.mode ?? (line.multiplierBase > 1 && line.quantity != null ? 'package' : 'base')) === 'package' && line.multiplierBase > 1;
  const raw = draft.quantity?.trim();
  const result: { limit: number; usePackage: boolean; quantityBase?: number; input?: ReturnLine; error?: string; value: bigint } = {
    limit,
    usePackage,
    value: 0n,
  };
  if (!raw) return result;

  let quantityBase = 0;
  let normalizedPackage: number | string | undefined;

  if (usePackage) {
    try {
      normalizedPackage = normalizePackageQuantity(raw);
      quantityBase = Number(toBaseQuantity(raw, line.multiplierBase));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      result.error = msg === 'Fractional base quantity'
        ? `按 1:${line.multiplierBase} 换算基础量必须为正整数（不能整除）`
        : '请输入合法的包装数量（正整数或可整除小数）';
      return result;
    }
  } else {
    quantityBase = Number(raw);
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(quantityBase)) {
      result.error = '请输入正整数基础量';
      return result;
    }
  }

  result.quantityBase = quantityBase;
  if (quantityBase > limit) {
    result.error = `剩余可退 ${limit} 基础单位，请减少数量`;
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
      const selections = draft.allocationId
        ? { allocationSelections: [{ saleAllocationId: draft.allocationId, quantityBase }] }
        : {};
      result.input = usePackage
        ? {
            lineId: line.id,
            unitId: line.unitId,
            quantity: normalizedPackage!,
            restockDisposition: draft.disposition ?? 'pending',
            ...selections,
          }
        : {
            lineId: line.id,
            quantityBase,
            restockDisposition: draft.disposition ?? 'pending',
            ...selections,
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
