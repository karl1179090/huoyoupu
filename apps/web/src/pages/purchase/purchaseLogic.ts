import {
  amountForBaseQuantity,
  formatMoney,
  normalizePackageQuantity,
  parseMoney,
  parseUnitPrice,
  toBaseQuantity,
} from '@huoyoupu/money';
import type {
  PackageQuantity,
  PurchaseFee,
  PurchaseQuote,
  Unit,
} from '../../api/types.js';
import { normalizeMoneyInput } from '../sales/components/moneyInput.js';
import { trimTrailingZerosPrice, validateQuantityInput } from '../sales/components/batchPickerLogic.js';

export interface PurchaseLineDraft {
  clientId: string;
  productId: string;
  productName: string;
  specification: string;
  warehouseId: string;
  unitId: string;
  units: Unit[];
  baseUnitId: string;
  quantityRaw: string;
  quantity: PackageQuantity;
  quantityBase: number;
  quantityError?: string;
  unitPrice: string;
  gift: boolean;
  pricing?: boolean;
  priceEdited?: boolean;
  priceOrigin?: 'auto' | 'manual' | 'gift';
  priceVersion?: string;
  priceSource?: string;
  quote?: PurchaseQuote;
  priceConflict?: { message: string; quote?: PurchaseQuote };
  copyIssues?: string[];
}

export interface PurchaseFeeDraft {
  clientId: string;
  name: string;
  amountRaw: string;
  payee: 'supplier' | 'external';
  capitalize: boolean;
  manualAllocation: boolean;
  allocationsRaw: string[];
}

export const PURCHASE_QUOTE_SOURCE_LABELS: Record<PurchaseQuote['source'], string> = {
  purchase: '本店最近进价',
  legacy: '已核实旧单进价',
  default: '商品默认进价',
  manual: '须手填进价',
  ambiguous: '多候选进价请选择',
};

export function validatePurchaseQuantity(raw: string, multiplier: number) {
  return validateQuantityInput(raw, multiplier);
}

export function computeLineGoodsCents(line: Pick<PurchaseLineDraft, 'quantityRaw' | 'unitPrice' | 'units' | 'unitId' | 'gift'>): bigint | null {
  if (line.gift) return 0n;
  const trimmedPrice = line.unitPrice.trim();
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(trimmedPrice)) return null;
  const unit = line.units.find(u => u.id === line.unitId) || line.units[0];
  const multiplier = unit?.multiplierBase || 1;
  try {
    const qty = normalizePackageQuantity(line.quantityRaw.trim());
    const base = toBaseQuantity(qty, multiplier);
    return amountForBaseQuantity(parseUnitPrice(trimmedPrice), BigInt(multiplier), base);
  } catch {
    return null;
  }
}

/**
 * Largest-remainder apportionment matching backend `apportion` in `modules/purchase/documents.ts`.
 */
export function apportionByGoodsAmount(weights: readonly bigint[], amountCents: bigint): bigint[] | null {
  const total = weights.reduce((acc, w) => acc + w, 0n);
  if (total === 0n) return null;
  const rows = weights
    .map((v, i) => ({ i, remainder: (v * amountCents) % total }))
    .sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  const result = weights.map(w => (w * amountCents) / total);
  const allocated = result.reduce((acc, v) => acc + v, 0n);
  const extra = Number(amountCents - allocated);
  for (let i = 0; i < extra; i++) {
    result[rows[i]!.i]! += 1n;
  }
  return result;
}

export interface PurchaseSummaryCalculation {
  valid: boolean;
  errors: string[];
  lineGoodsCents: bigint[];
  lineFeeCents: bigint[];
  lineCostCents: bigint[];
  goodsTotal: string;
  capitalizedFeesTotal: string;
  costTotal: string;
  payableTotal: string;
  apiFees: PurchaseFee[];
}

export function calculatePurchaseSummary(
  lines: readonly PurchaseLineDraft[],
  fees: readonly PurchaseFeeDraft[]
): PurchaseSummaryCalculation {
  const errors: string[] = [];
  const lineGoodsCents: bigint[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.copyIssues && l.copyIssues.length > 0 && (!l.productId || !l.unitId || !l.warehouseId)) {
      errors.push(`第${i + 1}行 [${l.productName || '待匹配商品'}] ${l.copyIssues.join('；')}`);
      lineGoodsCents.push(0n);
      continue;
    }
    if (l.pricing) {
      errors.push(`第${i + 1}行 [${l.productName}] 正在获取报价，请稍候`);
      lineGoodsCents.push(0n);
      continue;
    }
    if (l.priceConflict) {
      errors.push(`第${i + 1}行 [${l.productName}] 自动进价已变更，请采用新报价或转为手填`);
      lineGoodsCents.push(0n);
      continue;
    }
    const unit = l.units.find(u => u.id === l.unitId) || l.units[0];
    const qCheck = validateQuantityInput(l.quantityRaw, unit?.multiplierBase || 1);
    if (l.quantityError || qCheck.quantityError || qCheck.quantityBase <= 0) {
      errors.push(`第${i + 1}行 [${l.productName}] ${l.quantityError || qCheck.quantityError || '数量不合法'}`);
      lineGoodsCents.push(0n);
      continue;
    }
    const c = computeLineGoodsCents(l);
    if (c === null) {
      errors.push(`第${i + 1}行 [${l.productName}] 进价不能为空且须为非负数`);
      lineGoodsCents.push(0n);
    } else {
      lineGoodsCents.push(c);
    }
  }

  const goodsSum = lineGoodsCents.reduce((a, b) => a + b, 0n);
  const lineFeeCents = lines.map(() => 0n);
  let supplierFeeSum = 0n;
  let capitalizedFeeSum = 0n;
  const apiFees: PurchaseFee[] = [];

  for (let idx = 0; idx < fees.length; idx++) {
    const f = fees[idx]!;
    const feeName = f.name.trim();
    const normAmt = normalizeMoneyInput(f.amountRaw);
    if (!feeName) {
      errors.push(`第${idx + 1}项费用请填写费用名称`);
      continue;
    }
    if (normAmt.error || parseMoney(normAmt.value) <= 0n) {
      errors.push(`费用「${feeName}」金额须大于 0`);
      continue;
    }
    const feeCents = parseMoney(normAmt.value);
    if (f.payee === 'supplier') {
      supplierFeeSum += feeCents;
    }
    if (!f.capitalize) {
      apiFees.push({
        name: feeName,
        amount: normAmt.value,
        payee: f.payee,
        capitalize: false,
      });
      continue;
    }

    capitalizedFeeSum += feeCents;
    let allocated: bigint[] | null = null;
    if (f.manualAllocation) {
      if (f.allocationsRaw.length !== lines.length) {
        errors.push(`费用「${feeName}」手动分摊行数不匹配`);
        continue;
      }
      const parsed: bigint[] = [];
      let bad = false;
      for (const raw of f.allocationsRaw) {
        const m = normalizeMoneyInput(raw);
        if (m.error) {
          bad = true;
          break;
        }
        parsed.push(parseMoney(m.value));
      }
      if (bad || parsed.reduce((a, b) => a + b, 0n) !== feeCents) {
        errors.push(`费用「${feeName}」按行手动分摊合计必须等于 ¥${normAmt.value}`);
        continue;
      }
      allocated = parsed;
    } else {
      allocated = apportionByGoodsAmount(lineGoodsCents, feeCents);
      if (!allocated) {
        errors.push(`费用「${feeName}」在全零货款时必须开启并指定手动分摊`);
        continue;
      }
    }

    allocated.forEach((part, i) => {
      lineFeeCents[i]! += part;
    });
    apiFees.push({
      name: feeName,
      amount: normAmt.value,
      payee: f.payee,
      capitalize: true,
      allocations: allocated.map(formatMoney),
    });
  }

  const lineCostCents = lineGoodsCents.map((g, i) => g + (lineFeeCents[i] ?? 0n));
  return {
    valid: lines.length > 0 && errors.length === 0,
    errors,
    lineGoodsCents,
    lineFeeCents,
    lineCostCents,
    goodsTotal: formatMoney(goodsSum),
    capitalizedFeesTotal: formatMoney(capitalizedFeeSum),
    costTotal: formatMoney(goodsSum + capitalizedFeeSum),
    payableTotal: formatMoney(goodsSum + supplierFeeSum),
    apiFees,
  };
}

export function calculatePurchaseConfirmPayment(
  payable: string,
  availableCredit: string | undefined,
  paymentRaw: string,
  creditRaw: string
) {
  const payNorm = normalizeMoneyInput(paymentRaw);
  const creditNorm = normalizeMoneyInput(creditRaw);
  const payableCents = parseMoney(payable);
  const payCents = payNorm.error ? 0n : parseMoney(payNorm.value);
  const creditCents = creditNorm.error ? 0n : parseMoney(creditNorm.value);
  const availCents = availableCredit ? parseMoney(availableCredit) : 0n;

  let error: string | null = payNorm.error || creditNorm.error || null;
  if (!error && creditCents > availCents) {
    error = '预付抵扣超过供应商当前可用余额';
  }
  if (!error && payCents + creditCents > payableCents) {
    error = '本次实付和预付抵扣合计超过本单应付';
  }

  const remainingCents = payableCents - payCents - creditCents;
  const maxCreditCents = availCents < payableCents - payCents ? availCents : payableCents - payCents;

  return {
    error,
    payment: payNorm.value,
    credit: creditNorm.value,
    remaining: error ? '—' : formatMoney(remainingCents),
    fullCredit: maxCreditCents > 0n ? formatMoney(maxCreditCents) : undefined,
    fullPayment: payableCents > creditCents ? formatMoney(payableCents - creditCents) : undefined,
  };
}

export function applyPurchaseQuoteFields(
  quote: PurchaseQuote
): Pick<PurchaseLineDraft, 'unitPrice' | 'priceSource' | 'quote' | 'gift' | 'priceOrigin' | 'priceVersion'> {
  const hasAutoPrice = quote.unitPrice !== null && quote.source !== 'manual' && quote.source !== 'ambiguous';
  return {
    unitPrice: quote.unitPrice ? trimTrailingZerosPrice(quote.unitPrice) : '',
    priceSource: PURCHASE_QUOTE_SOURCE_LABELS[quote.source] ?? quote.source,
    quote,
    gift: false,
    priceOrigin: hasAutoPrice ? 'auto' : 'manual',
    priceVersion: hasAutoPrice ? quote.priceVersion : undefined,
  };
}
