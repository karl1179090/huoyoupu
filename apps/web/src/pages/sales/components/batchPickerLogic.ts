import { normalizePackageQuantity, toBaseQuantity } from '@huoyoupu/money';
import type { Address, AddressSnapshot, Batch, PackageQuantity, PriceQuote, Unit } from '../../../api/types.js';

export interface PriceConflictState {
  message: string;
  quote: PriceQuote;
}

export interface PickerLineItem {
  clientLineId: string;
  productId: string;
  productName: string;
  stockQuantityBase?: number;
  pricing?: boolean;
  specification?: string;
  warehouseId: string;
  unitId: string;
  quantity: PackageQuantity;
  quantityRaw: string;
  quantityBase?: number;
  quantityError?: string;
  unitPrice: string;
  priceEdited?: boolean;
  pricePatched?: boolean;
  priceOrigin?: 'auto' | 'manual' | 'gift' | 'import';
  priceVersion?: string;
  priceQuote?: PriceQuote;
  priceConflict?: PriceConflictState;
  copyIssues?: string[];
  allocationMode: 'auto' | 'manual';
  batchSelections: { batchId: string; quantityBase: number }[];
  batchSelectionsRaw?: Record<string, string>;
  batchSelectionErrors?: Record<string, string>;
  remark?: string;
  units: Unit[];
  baseUnitId?: string;
  priceSource?: string;
  priceNote?: string;
  readOnlyBadgeText?: string;
  returnedQuantityBase?: number;
}

export function trimTrailingZerosPrice(value: string): string {
  return value.replace(/(\.\d{2}\d*?)0+$/, '$1');
}

export function getLineMultiplier(line: Pick<PickerLineItem, 'units' | 'unitId'>): number {
  const unit = line.units.find(u => u.id === line.unitId) || line.units[0];
  return unit?.multiplierBase || 1;
}

/**
 * Computes integer base quantity for a line from its package quantity and unit multiplier.
 * Returns null if the line quantity is invalid or cannot divide into a positive integer base quantity.
 */
export function computeTargetBaseQuantity(line: Pick<PickerLineItem, 'quantityRaw' | 'quantity' | 'units' | 'unitId'>): number | null {
  const multiplier = getLineMultiplier(line);
  try {
    const raw = line.quantityRaw !== undefined ? line.quantityRaw.trim() : String(line.quantity);
    if (!raw || raw === '0') return null;
    return Number(toBaseQuantity(raw, multiplier));
  } catch {
    return null;
  }
}

/**
 * Validates a raw package quantity string against a unit's multiplierBase.
 * Accepts positive safe integers or positive decimal strings ONLY when
 * `quantity * multiplierBase` is an exact positive safe integer (no rounding).
 */
export function validateQuantityInput(
  raw: string,
  multiplier = 1
): { quantity: PackageQuantity; quantityBase: number; quantityError?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { quantity: 0, quantityBase: 0, quantityError: multiplier > 1 ? `按 1:${multiplier} 换算基础量必须为正整数` : '数量必须为正整数' };
  }
  try {
    const normalized = normalizePackageQuantity(trimmed);
    const base = toBaseQuantity(trimmed, multiplier);
    return { quantity: normalized, quantityBase: Number(base), quantityError: undefined };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'Fractional base quantity') {
      return {
        quantity: 0,
        quantityBase: 0,
        quantityError: multiplier === 1 ? '数量必须为正整数' : `按 1:${multiplier} 换算基础量必须为正整数（无法整除）`,
      };
    }
    if (msg === 'Quantity out of range') {
      return { quantity: 0, quantityBase: 0, quantityError: '数量超出有效范围' };
    }
    return {
      quantity: 0,
      quantityBase: 0,
      quantityError: multiplier === 1 ? '数量必须为正整数' : '数量须为正整数或可整除的小数',
    };
  }
}

/**
 * Updates manual batch allocation for a line item.
 * Preserves raw input, validates non-negative integer, rejects decimals like 1.5,
 * and tracks per-batch allocation errors without silent truncation.
 */
export function updateBatchAllocation(
  line: PickerLineItem,
  batchId: string,
  rawInput: string,
  batchMaxQty: number
): PickerLineItem {
  const trimmed = rawInput.trim();
  let error: string | undefined = undefined;
  let numVal = 0;

  if (trimmed === '') {
    numVal = 0;
  } else if (!/^(0|[1-9]\d*)$/.test(trimmed)) {
    error = '批次分配量必须为非负整数';
  } else {
    numVal = Number(trimmed);
    if (!Number.isSafeInteger(numVal)) {
      error = '分配量超出安全数值范围';
    } else if (numVal > batchMaxQty) {
      error = `超出批次余量(${batchMaxQty})`;
    }
  }

  const nextRaw = { ...(line.batchSelectionsRaw || {}), [batchId]: rawInput };
  const nextErrors = { ...(line.batchSelectionErrors || {}) };
  if (error) {
    nextErrors[batchId] = error;
  } else {
    delete nextErrors[batchId];
  }

  let nextSelections = [...line.batchSelections];
  const idx = nextSelections.findIndex(s => s.batchId === batchId);
  if (!error && numVal > 0) {
    if (idx >= 0) {
      nextSelections[idx] = { batchId, quantityBase: numVal };
    } else {
      nextSelections.push({ batchId, quantityBase: numVal });
    }
  } else {
    nextSelections = nextSelections.filter(s => s.batchId !== batchId);
  }

  return {
    ...line,
    batchSelections: nextSelections,
    batchSelectionsRaw: nextRaw,
    batchSelectionErrors: nextErrors,
  };
}

/**
 * Switches a line's allocation mode.
 * When switching to 'auto', clears all batchSelections, raw inputs, and errors
 * so manual residue NEVER blocks auto mode submission.
 */
export function switchAllocationMode(line: PickerLineItem, mode: 'auto' | 'manual'): PickerLineItem {
  if (mode === 'auto') {
    return {
      ...line,
      allocationMode: 'auto',
      batchSelections: [],
      batchSelectionsRaw: {},
      batchSelectionErrors: {},
    };
  }
  return {
    ...line,
    allocationMode: 'manual',
  };
}

/**
 * Validates the entire picker session before committing lines to the order.
 */
export function validateSession(
  sessionLines: PickerLineItem[],
  batchCache: Record<string, Batch[]> = {}
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (sessionLines.length === 0) {
    errors.push('选品清单为空');
    return { valid: false, errors };
  }

  for (let i = 0; i < sessionLines.length; i++) {
    const line = sessionLines[i]!;
    const rowNum = i + 1;
    const multiplier = getLineMultiplier(line);
    const qCheck = validateQuantityInput(line.quantityRaw, multiplier);
    if (line.quantityError || qCheck.quantityError || qCheck.quantityBase <= 0) {
      errors.push(`第${rowNum}行 [${line.productName}] ${line.quantityError || qCheck.quantityError || '数量不合法'}`);
    }
    const trimmedPrice = line.unitPrice.trim();
    if (!trimmedPrice || !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(trimmedPrice)) {
      errors.push(`第${rowNum}行 [${line.productName}] ${line.priceQuote?.status === 'selection_required' ? '存在同日多价，请选择参考价或手填' : '单价不能为空且须为非负数（最多六位小数）'}`);
    }

    if (line.allocationMode === 'manual') {
      if (line.batchSelectionErrors && Object.keys(line.batchSelectionErrors).length > 0) {
        const errList = Object.values(line.batchSelectionErrors);
        errors.push(`第${rowNum}行 [${line.productName}] 批次分配数量错误: ${errList[0]}`);
      }

      const targetBaseQty = qCheck.quantityBase;
      const allocatedBaseQty = line.batchSelections.reduce((acc, b) => acc + b.quantityBase, 0);

      if (targetBaseQty > 0) {
        if (allocatedBaseQty < targetBaseQty) {
          errors.push(`第${rowNum}行 [${line.productName}] 手动批次分配不足（需分配${targetBaseQty}，当前${allocatedBaseQty}）`);
        } else if (allocatedBaseQty > targetBaseQty) {
          errors.push(`第${rowNum}行 [${line.productName}] 手动批次分配超配（需分配${targetBaseQty}，当前${allocatedBaseQty}）`);
        }
      }

      const batchKey = `${line.productId}:${line.warehouseId}`;
      const availableBatches = batchCache[batchKey] || [];
      if (availableBatches.length > 0) {
        for (const sel of line.batchSelections) {
          const matched = availableBatches.find(b => b.id === sel.batchId);
          if (!matched) {
            errors.push(`第${rowNum}行 所选批次不属于当前仓库`);
          } else if (sel.quantityBase > matched.quantityBase) {
            errors.push(`第${rowNum}行 批次超出可用余量 ${matched.quantityBase}`);
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Checks if order lines have any validation errors.
 * Strictly ignores batch errors on lines whose allocationMode === 'auto'.
 */
export function hasLineErrors(lines: PickerLineItem[]): boolean {
  return lines.some(l => {
    if (!l.productId || !l.unitId || !l.warehouseId) return true;
    const multiplier = getLineMultiplier(l);
    const qCheck = validateQuantityInput(l.quantityRaw, multiplier);
    if (l.quantityError || qCheck.quantityError || qCheck.quantityBase <= 0) return true;
    if (l.allocationMode === 'manual') {
      if (l.batchSelectionErrors && Object.keys(l.batchSelectionErrors).length > 0) return true;
      const targetBaseQty = qCheck.quantityBase;
      const allocatedBaseQty = l.batchSelections.reduce((acc, b) => acc + b.quantityBase, 0);
      if (allocatedBaseQty !== targetBaseQty) return true;
    }
    return false;
  });
}

/**
 * Prepares an address payload adhering to backend mutual exclusivity:
 * - If selectedAddress has an ID (existing saved address), wires ONLY addressId.
 * - If custom deliverySnapshot with no selectedAddress ID, wires ONLY deliverySnapshot.
 * - Otherwise wires neither.
 */
export function getAddressPayload(
  selectedAddress?: Address | null,
  deliverySnapshot?: AddressSnapshot | null
): { addressId?: string; deliverySnapshot?: AddressSnapshot } {
  if (selectedAddress?.id) {
    return { addressId: selectedAddress.id, deliverySnapshot: undefined };
  }
  if (deliverySnapshot) {
    return { addressId: undefined, deliverySnapshot };
  }
  return { addressId: undefined, deliverySnapshot: undefined };
}

/**
 * Applies a customer price quote to a line item.
 * Strictly preserves the user's manual price if `priceEdited` is true,
 * or if the response unit does not match current line unit.
 */
export const QUOTE_SOURCE_LABELS: Record<PriceQuote['source'], string> = {
  history: '本店最近成交',
  legacy: '已核实旧单成交',
  customer_rule: '客户专属价',
  tier: '客户等级价',
  default: '默认零售价',
  manual: '须手填单价',
  ambiguous: '同日多价请选择',
};

/**
 * Applies a customer price quote to a line item.
 * Strictly preserves the user's manual price if `priceEdited` is true (recording a conflict
 * prompt instead of silently overwriting), or if the response unit does not match current line unit.
 */
export function applyPriceQuoteToLine(
  line: PickerLineItem,
  quotePriceOrQuote: string | PriceQuote,
  quoteSourceOrTargetUnitId: string,
  maybeTargetUnitId?: string
): PickerLineItem {
  if (typeof quotePriceOrQuote !== 'string') {
    const quote = quotePriceOrQuote;
    const targetUnitId = quoteSourceOrTargetUnitId;
    if (line.unitId !== targetUnitId) return line;
    const formattedPrice = quote.unitPrice ? trimTrailingZerosPrice(quote.unitPrice) : '';
    const sourceLabel = QUOTE_SOURCE_LABELS[quote.source] ?? quote.source;
    if (line.priceEdited) {
      const differs =
        quote.status !== 'quoted' ||
        (formattedPrice !== '' && Number(formattedPrice) !== Number(line.unitPrice || '0'));
      return {
        ...line,
        priceQuote: quote,
        priceConflict: differs
          ? {
              message:
                quote.status === 'quoted'
                  ? `价格有变化（新报价 ¥${formattedPrice} · ${sourceLabel}），请核价`
                  : `价格状态已变更（${sourceLabel}），请核价`,
              quote,
            }
          : undefined,
      };
    }
    return {
      ...line,
      unitPrice: quote.status === 'quoted' ? formattedPrice : '',
      priceSource: sourceLabel,
      priceOrigin: quote.status === 'quoted' ? 'auto' : undefined,
      priceVersion: quote.priceVersion,
      priceQuote: quote,
      priceConflict: undefined,
    };
  }
  const quotePrice = quotePriceOrQuote;
  const quoteSource = quoteSourceOrTargetUnitId;
  const targetUnitId = maybeTargetUnitId!;
  if (line.priceEdited || line.unitId !== targetUnitId) {
    return line; // Protected: do not overwrite user-customized price
  }
  return {
    ...line,
    unitPrice: quotePrice,
    priceSource: quoteSource,
    priceOrigin: 'auto',
    priceConflict: undefined,
  };
}

export interface QuoteState<T = unknown> {
  seq: number;
  loading: boolean;
  dirty: boolean;
  quote: T | null;
  error: string | null;
}

export function createInitialQuoteState<T = unknown>(): QuoteState<T> {
  return {
    seq: 0,
    loading: false,
    dirty: false,
    quote: null,
    error: null,
  };
}

export function invalidateQuoteOnConfigChange<T>(state: QuoteState<T>): QuoteState<T> {
  return {
    ...state,
    seq: state.seq + 1,
    dirty: true,
    loading: true,
    error: null,
  };
}

export function applyQuoteResponse<T>(
  state: QuoteState<T>,
  responseSeq: number,
  quote: T
): QuoteState<T> {
  if (responseSeq !== state.seq) {
    return state; // In-flight response superseded!
  }
  return {
    ...state,
    dirty: false,
    loading: false,
    quote,
    error: null,
  };
}

export function resetQuoteState<T>(state: QuoteState<T>, error?: string | null): QuoteState<T> {
  return {
    ...state,
    seq: state.seq + 1,
    dirty: false,
    loading: false,
    quote: null,
    error: error || null,
  };
}

export function applyQuoteError<T>(
  state: QuoteState<T>,
  responseSeq: number,
  error: string
): QuoteState<T> {
  if (responseSeq !== state.seq) {
    return state;
  }
  return {
    ...state,
    dirty: false,
    loading: false,
    quote: null,
    error,
  };
}

export interface SessionTracker {
  gen: number;
}

export function createSessionTracker(): SessionTracker {
  return { gen: 1 };
}

export function bumpSession(tracker: SessionTracker): number {
  return ++tracker.gen;
}

export function isSessionCurrent(tracker: SessionTracker, gen: number): boolean {
  return tracker.gen === gen;
}

/**
 * Adds a new line item to existing lines in a selection session.
 * Retains each item as an independent line with unique clientLineId,
 * strictly forbidding silent merging even if productId is identical.
 */
export function addLineToSession(
  existingLines: PickerLineItem[],
  newLine: PickerLineItem
): PickerLineItem[] {
  return [...existingLines, { ...newLine }];
}

/**
 * Merges newly picked lines from the modal session into order lines.
 * Retains every selected line independently without deduplicating or merging.
 */
export function addLinesToOrder(
  existingOrderLines: PickerLineItem[],
  incomingLines: PickerLineItem[]
): PickerLineItem[] {
  return [...existingOrderLines, ...incomingLines];
}
