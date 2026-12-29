import type {
  LegacyDocumentAdmin,
  LegacyDocumentAny,
  LegacyKind,
  LegacyLineAdmin,
  LegacyLineAny,
} from '../../api/types.js';

export const LEGACY_KIND_LABELS: Record<LegacyKind, string> = {
  sale: '历史销售单',
  purchase: '历史采购单',
  sale_return: '历史销售退货',
  purchase_return: '历史采购退货',
  receipt: '历史收款',
  payment: '历史付款',
  other_in: '历史其他入库',
  other_out: '历史其他出库',
  assembly: '历史组装',
  transfer: '历史调拨',
  adjustment: '历史调整',
  stock: '历史库存快照',
  customer_balance: '历史客户余额',
  supplier_balance: '历史供应商余额',
};

export function isLegacyAdminDoc(doc: LegacyDocumentAny): doc is LegacyDocumentAdmin {
  return 'evidence' in doc && 'allocations' in doc;
}

export function isLegacyAdminLine(line: LegacyLineAny): line is LegacyLineAdmin {
  return 'verified' in line && 'reviewVersion' in line;
}

export function formatLegacyLineConversion(line: LegacyLineAny): string {
  const mult = line.multiplierBase ? ` · 1:${line.multiplierBase}` : '';
  if (isLegacyAdminLine(line)) {
    if (!line.verified || line.quantityBase === null) {
      return '未核实（不参与自动换算）';
    }
    return `已核实 · 基础量 ${line.quantityBase}${mult}`;
  }
  if (line.quantityBase === null) {
    return '原文展示（不参与自动换算）';
  }
  return `基础量 ${line.quantityBase}${mult}`;
}

export function getRemainingReturnableBase(line: LegacyLineAdmin): number {
  if (!line.verified || line.quantityBase === null || line.quantityBase <= 0 || !line.returnState) return 0;
  if (line.unitPrice === null || line.amount === null) return 0;
  return Math.max(0, line.returnState.returnableQuantityBase);
}

export function canStartLegacyIndependentReturn(doc: LegacyDocumentAny, line: LegacyLineAny): boolean {
  if (doc.kind !== 'sale' || !doc.customerId) return false;
  if (!isLegacyAdminLine(line)) return false;
  return (
    line.verified &&
    line.productId !== null &&
    line.unitId !== null &&
    line.unitPrice !== null &&
    line.amount !== null &&
    Boolean(line.returnState) &&
    line.returnState!.returnableQuantityBase > 0
  );
}
