import { formatMoney, parseMoney, roundHalfUp, MAX_SAFE_QUANTITY } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import { AppError } from '../../lib/errors.js';
import { shanghaiParts, shanghaiInstant, type NormalizedReport, type Period } from './query.js';
export interface CommercialFact {
  kind: 'sale' | 'return';
  orderId: string;
  at: string;
  dayEnd?: string;
  customerId: string | null;
  customerName: string;
  productId: string | null;
  productName: string;
  baseUnitName: string;
  warehouseId: string | null;
  quantityBase: number | null;
  amount: string;
  costAmount: string | null;
  missingAmount?: boolean;
}
export type CashFact = SchemaValue<'CashFlowRow'>;
function inPeriod({ at, dayEnd }: CommercialFact, period: Period): boolean {
  // Overlapping comparison periods may contain different portions of the same day.
  return (
    Date.parse(at) >= Date.parse(period.start) &&
    Date.parse(at) < Date.parse(period.end) &&
    (!dayEnd || dayEnd <= period.end)
  );
}
export function safeCount(value: bigint, signed = false): number {
  if (value > MAX_SAFE_QUANTITY || value < (signed ? -MAX_SAFE_QUANTITY : 0n))
    throw new AppError('UNSUPPORTED_QUERY', 422, '统计数量超出安全整数范围');
  return Number(value);
}
export function summarizeSales(
  normalized: NormalizedReport,
  facts: CommercialFact[],
  cash: CashFact[],
  cutover?: string
): SchemaValue<'SalesSummaryRow'>[] {
  const current = normalized.currentPeriod!;
  const group = normalized.query.groupBy?.[0];
  const periods: Period[] = [];
  if (!group) periods.push(current);
  else {
    let cursor = new Date(current.start);
    const p = shanghaiParts(cursor);
    cursor = shanghaiInstant(p.year, p.month, group === 'day' ? p.day : 1);
    while (cursor.getTime() < Date.parse(current.end)) {
      const p = shanghaiParts(cursor);
      const next = shanghaiInstant(
        p.year,
        group === 'day' ? p.month : p.month + 1,
        group === 'day' ? p.day + 1 : 1
      );
      periods.push({
        start: new Date(Math.max(cursor.getTime(), Date.parse(current.start))).toISOString(),
        end: new Date(Math.min(next.getTime(), Date.parse(current.end))).toISOString(),
      });
      cursor = next;
      if (periods.length > 10000) throw new AppError('UNSUPPORTED_QUERY', 422, '期间分组过多，请缩小查询范围');
    }
  }
  // Both sources can span years. Locate each fact once instead of rescanning
  // every document for each output day. Periods are ordered and contiguous.
  const buckets = periods.map((period) => ({
    period,
    end: Date.parse(period.end),
    selected: [] as CommercialFact[],
    receipt: 0n,
    refund: 0n,
  }));
  const start = Date.parse(current.start);
  function bucketAt(instant: string) {
    const at = Date.parse(instant);
    if (at < start) return;
    let lo = 0,
      hi = buckets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (at < buckets[mid]!.end) hi = mid;
      else lo = mid + 1;
    }
    return buckets[lo];
  }
  for (const fact of facts) bucketAt(fact.at)?.selected.push(fact);
  for (const payment of cash) {
    const bucket = bucketAt(payment.occurredAt);
    if (bucket) bucket[payment.kind] += parseMoney(payment.amount);
  }
  const cutoverTime = cutover ? Date.parse(cutover) : null;
  return buckets.map(({ period, selected, receipt, refund }) => {
    let sales = 0n,
      returns = 0n,
      cost = 0n,
      credits = 0n,
      coveredSales = 0n,
      excluded = 0,
      unconverted = 0;
    const orders = new Set<string>();
    for (const fact of selected) {
      const amount = parseMoney(fact.amount),
        sale = fact.kind === 'sale';
      if (sale) {
        sales += amount;
        orders.add(fact.orderId);
      } else returns += amount;
      if (fact.quantityBase === null) unconverted++;
      if (
        fact.costAmount === null ||
        fact.missingAmount ||
        (cutoverTime !== null && Date.parse(fact.at) < cutoverTime)
      ) {
        excluded++;
        continue;
      }
      if (sale) {
        cost += parseMoney(fact.costAmount);
        coveredSales += amount;
      } else {
        credits += parseMoney(fact.costAmount);
        coveredSales -= amount;
      }
    }
    const unavailable = excluded === selected.length && (excluded > 0 || (!!cutover && period.end <= cutover));
    const partial = excluded > 0 || (!!cutover && period.start < cutover);
    const profit = coveredSales - cost + credits;
    const absolute = (value: bigint) => (value < 0n ? -value : value);
    const percent =
      unavailable || !coveredSales
        ? null
        : formatMoney(
            (profit * coveredSales < 0n ? -1n : 1n) *
              roundHalfUp(absolute(profit) * 10000n, absolute(coveredSales))
          );
    const filter = normalized.query.filters;
    const cashApplicable = filter?.productIds === undefined && filter?.warehouseIds === undefined;
    return {
      periodStart: period.start,
      periodEnd: period.end,
      grossSalesAmount: formatMoney(sales),
      returnAmount: formatMoney(returns),
      netSalesAmount: formatMoney(sales - returns),
      salesCostAmount: unavailable ? null : formatMoney(cost),
      returnCostCreditAmount: unavailable ? null : formatMoney(credits),
      grossProfit: unavailable ? null : formatMoney(profit),
      grossMarginPercent: percent,
      profitSalesAmount: unavailable ? null : formatMoney(coveredSales),
      profitCoverage: unavailable ? 'unavailable' : partial ? 'partial' : 'full',
      unconvertedLines: unconverted,
      excludedCostLines: excluded,
      orderCount: safeCount(BigInt(orders.size)),
      receiptAmount: cashApplicable ? formatMoney(receipt) : null,
      refundAmount: cashApplicable ? formatMoney(refund) : null,
    };
  });
}
export function compareProducts(
  normalized: NormalizedReport,
  facts: CommercialFact[],
  historyGaps = false
): SchemaValue<'CustomerProductRow'>[] {
  type Counters = { ordered: bigint; returned: bigint; amount: bigint; excluded: number };
  const empty = (): Counters => ({ ordered: 0n, returned: 0n, amount: 0n, excluded: 0 });
  const grouped = new Map<string, { fact: CommercialFact; current: Counters; baseline: Counters }>();
  const customer = normalized.query.groupBy!.includes('customer');
  for (const fact of facts) {
    if (!fact.productId || (customer && !fact.customerId)) continue;
    const sides = (['current', 'baseline'] as const).filter((side) =>
      inPeriod(fact, side === 'current' ? normalized.currentPeriod! : normalized.baselinePeriod!)
    );
    if (!sides.length) continue;
    const key = JSON.stringify([customer ? fact.customerId : null, fact.productId]);
    let row = grouped.get(key);
    if (!row) {
      row = { fact, current: empty(), baseline: empty() };
      grouped.set(key, row);
    }
    for (const side of sides) {
      const values = row[side];
      if (fact.quantityBase === null) values.excluded++;
      const quantity = BigInt(fact.quantityBase ?? 0);
      if (fact.kind === 'sale') {
        values.ordered += quantity;
        values.amount += parseMoney(fact.amount);
      } else {
        values.returned += quantity;
        values.amount -= parseMoney(fact.amount);
      }
    }
  }
  const rows = [...grouped.values()].map(({ fact, current, baseline }): SchemaValue<'CustomerProductRow'> => {
    const net = normalized.query.quantityBasis === 'net';
    const a = net ? current.ordered - current.returned : current.ordered,
      b = net ? baseline.ordered - baseline.returned : baseline.ordered;
    const change = a - b;
    const unconvertedLines = current.excluded + baseline.excluded;
    const percent =
      !historyGaps && !unconvertedLines && b > 0n
        ? formatMoney((change < 0n ? -1n : 1n) * roundHalfUp((change < 0n ? -change : change) * 10000n, b))
        : null;
    const trend =
      historyGaps || unconvertedLines
        ? 'no_baseline'
        : b <= 0n
          ? b === 0n && a > 0n
            ? 'new'
            : 'no_baseline'
          : change < 0n
            ? 'decreased'
            : change > 0n
              ? 'increased'
              : 'unchanged';
    return {
      customerId: customer ? fact.customerId : null,
      customerName: customer ? fact.customerName : null,
      productId: fact.productId!,
      unconvertedLines,
      productName: fact.productName,
      baseUnitName: fact.baseUnitName,
      currentOrderedQuantityBase: safeCount(current.ordered),
      baselineOrderedQuantityBase: safeCount(baseline.ordered),
      currentReturnQuantityBase: safeCount(current.returned),
      baselineReturnQuantityBase: safeCount(baseline.returned),
      currentNetQuantityBase: safeCount(current.ordered - current.returned, true),
      baselineNetQuantityBase: safeCount(baseline.ordered - baseline.returned, true),
      quantityChangeBase: safeCount(change, true),
      changePercent: percent,
      trend,
      currentNetSalesAmount: formatMoney(current.amount),
      baselineNetSalesAmount: formatMoney(baseline.amount),
    };
  });
  const filter = normalized.query.filters;
  return rows
    .filter((row) => {
      if (
        (historyGaps || row.unconvertedLines) &&
        (filter?.decreasesOnly ||
          filter?.minDecreaseQuantityBase !== undefined ||
          filter?.minDecreasePercent !== undefined)
      )
        return false;
      if (filter?.decreasesOnly && row.quantityChangeBase >= 0) return false;
      if (
        filter?.minDecreaseQuantityBase !== undefined &&
        -row.quantityChangeBase < filter.minDecreaseQuantityBase
      )
        return false;
      if (filter?.minDecreasePercent !== undefined) {
        const raw = filter.minDecreasePercent;
        const threshold = parseMoney(
          raw.includes('.') ? raw.split('.')[0] + '.' + raw.split('.')[1]!.padEnd(2, '0') : raw + '.00'
        );
        const baseline = BigInt(
          normalized.query.quantityBasis === 'net' ? row.baselineNetQuantityBase : row.baselineOrderedQuantityBase
        );
        // Filter the original ratio, never its rounded display percentage.
        if (baseline <= 0n || -BigInt(row.quantityChangeBase) * 10000n < threshold * baseline) return false;
      }
      return true;
    })
    .sort(
      (a, b) => (a.customerId ?? '').localeCompare(b.customerId ?? '') || a.productId.localeCompare(b.productId)
    );
}
