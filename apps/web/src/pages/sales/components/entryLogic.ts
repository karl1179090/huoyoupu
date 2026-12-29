import type { CustomerBalance, CustomerPriceTier, PriceQuote, Product, Schemas } from '../../../api/types.js';
import * as api from '../../../api/client.js';
import { normalizeMoneyInput } from './moneyInput.js';
import { QUOTE_SOURCE_LABELS, trimTrailingZerosPrice, type PickerLineItem } from './batchPickerLogic.js';

export type Settlement = Schemas['OrderSettlement'];
export const emptyPayment = { receipt: '', credit: '', method: 'cash' as Settlement['method'] };

export const PRICE_TIER_LABELS: Record<CustomerPriceTier, string> = {
  retail: '零售',
  wholesale: '批发',
  key_account: '大客户',
};

const cents = (amount: string) => BigInt(amount.replace('.', '') || '0');
const money = (value: bigint) => String(value / 100n) + '.' + String(value % 100n).padStart(2, '0');
const min = (a: bigint, b: bigint) => a < b ? a : b;

export function calculatePayment(total: string | undefined, balance: CustomerBalance | undefined, payment: typeof emptyPayment) {
  const receipt = normalizeMoneyInput(payment.receipt);
  const credit = normalizeMoneyInput(payment.credit);
  const received = cents(receipt.value);
  const applied = cents(credit.value);
  const available = balance ? min(cents(balance.unallocatedAmount), cents(balance.creditBalance)) : 0n;
  const due = cents(total ?? '');
  const hasPayment = received + applied > 0n;
  const error = receipt.error || credit.error ||
    (hasPayment && !balance ? '请先刷新客户余额' :
      applied > available ? '抵扣金额超过可用余额' :
      total && received + applied > due ? '本次收款和抵扣合计超过本单应收' : null);
  const settlement: Settlement | undefined = !error && balance && hasPayment ? {
    receiptAmount: receipt.value, balanceAmount: credit.value, method: payment.method,
    expectedAccountVersion: balance.version,
  } : undefined;
  return {
    error, settlement, available: money(available),
    remaining: total && !error ? money(due - applied - received) : undefined,
    fullReceipt: total && credit.valid && applied <= due ? money(due - applied) : undefined,
    fullCredit: total && receipt.valid && received <= due ? money(min(available, due - received)) : undefined,
  };
}

export function stockText(item: Pick<PickerLineItem, 'units' | 'stockQuantityBase' | 'baseUnitId'>) {
  return item.stockQuantityBase == null ? '—' :
    String(item.stockQuantityBase) + (item.units.find(u => u.id === item.baseUnitId)?.name ?? '');
}

export function quoteToLineFields(q: PriceQuote): Pick<
  PickerLineItem,
  'unitPrice' | 'priceSource' | 'priceOrigin' | 'priceVersion' | 'priceQuote' | 'priceConflict'
> {
  const unitPrice = q.status === 'quoted' && q.unitPrice ? trimTrailingZerosPrice(q.unitPrice) : '';
  return {
    unitPrice,
    priceSource: QUOTE_SOURCE_LABELS[q.source] ?? q.source,
    priceOrigin: q.status === 'quoted' ? 'auto' : undefined,
    priceVersion: q.priceVersion,
    priceQuote: q,
    priceConflict: undefined,
  };
}

export async function priceFor(customerId: string, productId: string, unitId: string) {
  const q = await api.getCustomerPriceQuote(customerId, { productId, unitId });
  return quoteToLineFields(q);
}

export async function quickLine(product: Product, warehouseId: string, customerId: string, barcode?: string): Promise<PickerLineItem> {
  const unitId = barcode ? product.barcodes.find(b => b.value === barcode)?.unitId : product.baseUnitId;
  if (!unitId || !product.units.some(u => u.id === unitId && u.active)) throw new Error('销售单位不可用，请检查商品资料');
  const unit = product.units.find(u => u.id === unitId)!;
  return {
    clientLineId: api.generateIdempotencyKey(), productId: product.id, productName: product.name,
    specification: product.specification, warehouseId, unitId, quantity: 1, quantityRaw: '1',
    quantityBase: unit.multiplierBase,
    allocationMode: 'auto', batchSelections: [], units: product.units.filter(u => u.active),
    baseUnitId: product.baseUnitId, stockQuantityBase: product.stockQuantityBase,
    ...await priceFor(customerId, product.id, unitId),
  };
}
