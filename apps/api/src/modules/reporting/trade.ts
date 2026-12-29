import { formatMoney, parseMoney, roundHalfUp } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import { shanghaiParts, shanghaiInstant, type NormalizedReport } from './query.js';
import { assertBound, iso, source, type Sql, type SourceSet } from './sources.js';
import { historicalRows, historicalAmounts, type Coverage } from './history.js';
import { safeCount, type CommercialFact } from './metrics.js';

interface PurchaseFact {
  kind: 'purchase' | 'purchase_return';
  id: string;
  at: string;
  supplierId: string | null;
  supplierName: string;
  productId: string | null;
  productName: string;
  baseUnitName: string;
  quantityBase: number | null;
  amount: string;
  missingAmount?: boolean;
}

export async function purchaseSources(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  coverage: Coverage
): Promise<SourceSet<PurchaseFact>> {
  const p = n.currentPeriod!,
    f = n.query.filters;
  const result = await sql.query<PurchaseFact & { version: number | null; recorded: Date }>(
    `
 WITH lines AS (
  SELECT 'purchase' AS kind,t.id,t.received_at AS at,t.supplier_id,l.product_id,l.warehouse_id,l.quantity_base,
    l.amount,t.version::float8 AS version,t.operation_id
  FROM purchases t JOIN purchase_lines l ON t.id=l.purchase_id WHERE t.status='confirmed'
  UNION ALL
  SELECT 'purchase_return',r.id,r.returned_at,r.supplier_id,b.product_id,b.warehouse_id,l.quantity_base,
    l.amount,NULL,r.operation_id
  FROM purchase_returns r JOIN purchase_return_lines l ON l.return_id=r.id JOIN inventory_batches b ON b.id=l.batch_id
 )
 SELECT l.kind,l.id,l.at,l.supplier_id AS "supplierId",s.name AS "supplierName",p.id AS "productId",
  p.name AS "productName",u.name AS "baseUnitName",l.quantity_base::float8 AS "quantityBase",l.amount,l.version,o.created_at AS recorded
 FROM lines l JOIN suppliers s ON s.id=l.supplier_id JOIN products p ON p.id=l.product_id JOIN product_units u ON u.id=p.base_unit_id
 JOIN business_operations o ON o.id=l.operation_id
 WHERE l.at>=$1 AND l.at<$2 AND ($3::uuid[] IS NULL OR l.supplier_id=ANY($3))
 AND ($4::uuid[] IS NULL OR l.product_id=ANY($4)) AND ($5::uuid[] IS NULL OR l.warehouse_id=ANY($5))
 ORDER BY l.at,l.id,p.id LIMIT $6`,
    [p.start, p.end, f?.supplierIds ?? null, f?.productIds ?? null, f?.warehouseIds ?? null, max + 1]
  );
  assertBound(result.rows.length, max);
  const rows: PurchaseFact[] = result.rows.map((item) => ({ ...item, at: iso(item.at) }));
  const sources = result.rows.map((r) =>
    source(
      r.kind,
      r.id,
      r.recorded,
      r.version,
      '/api/v1/' + (r.kind === 'purchase' ? 'purchases/' : 'purchase-returns/') + r.id
    )
  );
  const old = await historicalRows(sql, n, ['purchase', 'purchase_return'], max - rows.length, coverage, sources);
  const amounts = historicalAmounts(n, old);
  for (const [index, r] of old.entries()) {
    rows.push({
      kind: r.kind === 'purchase' ? 'purchase' : 'purchase_return',
      id: r.id,
      at: iso(r.at),
      supplierId: r.party_id,
      supplierName: r.party_name,
      productId: r.product_id,
      productName: r.product_name ?? '',
      baseUnitName: r.base_unit,
      quantityBase: r.quantity === null ? null : Math.abs(r.quantity),
      amount: amounts[index]!,
      missingAmount: r.amount === null,
    });
    if (r.quantity === null) coverage.unconvertedLines++;
    if (r.amount === null) coverage.missingAmounts++;
  }
  return { rows, sources };
}

export function summarizePurchases(
  n: NormalizedReport,
  facts: PurchaseFact[]
): SchemaValue<'PurchaseSummaryRow'>[] {
  const bySupplier = n.query.groupBy!.includes('supplier');
  const group = (supplierId: string | null, supplierName: string | null) => ({
    supplierId,
    supplierName,
    purchases: 0n,
    returns: 0n,
    ids: new Set<string>(),
  });
  const groups = new Map<string, ReturnType<typeof group>>();
  if (!bySupplier) groups.set('', group(null, null));
  for (const fact of facts) {
    const key = bySupplier ? (fact.supplierId ?? 'unmapped:' + fact.id) : '';
    const row = groups.get(key) ?? group(fact.supplierId, fact.supplierName);
    if (fact.kind === 'purchase') {
      row.purchases += parseMoney(fact.amount);
      row.ids.add(fact.id);
    } else row.returns += parseMoney(fact.amount);
    groups.set(key, row);
  }
  return [...groups.keys()]
    .sort()
    .map((key) => groups.get(key)!)
    .map((row) => ({
      supplierId: row.supplierId,
      supplierName: row.supplierName,
      purchaseAmount: formatMoney(row.purchases),
      returnAmount: formatMoney(row.returns),
      netPurchaseAmount: formatMoney(row.purchases - row.returns),
      purchaseCount: row.ids.size,
    }));
}

export function rankSales(n: NormalizedReport, facts: CommercialFact[]): SchemaValue<'SalesRankingRow'>[] {
  const dimension = n.query.groupBy![0] === 'product' ? 'product' : 'customer';
  const product = dimension === 'product';
  const groups = new Map<
    string,
    {
      id: string | null;
      name: string;
      unit: string | null;
      net: bigint;
      qty: bigint;
      excluded: number;
      orders: Set<string>;
    }
  >();
  for (const fact of facts) {
    const id = product ? fact.productId : fact.customerId;
    const name = product ? fact.productName : fact.customerName;
    // Do not merge unverified entities on names alone.
    const key = id ?? 'unmapped:' + fact.orderId;
    const row = groups.get(key) ?? {
      id,
      name,
      unit: product && id ? fact.baseUnitName : null,
      net: 0n,
      qty: 0n,
      excluded: 0,
      orders: new Set<string>(),
    };
    const sign = fact.kind === 'sale' ? 1n : -1n;
    if (sign > 0n) row.orders.add(fact.orderId);
    row.net += sign * parseMoney(fact.amount);
    if (fact.quantityBase === null) row.excluded++;
    else if (product) row.qty += sign * BigInt(fact.quantityBase);
    groups.set(key, row);
  }
  return [...groups.values()]
    .sort((a, b) => (a.net === b.net ? (a.id ?? a.name).localeCompare(b.id ?? b.name) : a.net > b.net ? -1 : 1))
    .map((r) => ({
      dimension,
      entityId: r.id,
      name: r.name,
      netSalesAmount: formatMoney(r.net),
      orderCount: r.orders.size,
      netQuantityBase: product && r.id ? safeCount(r.qty, true) : null,
      baseUnitName: r.unit,
      unconvertedLines: r.excluded,
    }));
}

/** Weighted deal prices use known positive quantities and their amounts, never a list price. */
export function priceTrends(
  n: NormalizedReport,
  sales: CommercialFact[],
  purchases: PurchaseFact[]
): SchemaValue<'PriceTrendRow'>[] {
  const groups = new Map<
    string,
    {
      productId: string;
      productName: string;
      baseUnitName: string;
      periodStart: string;
      kind: 'sale' | 'purchase';
      amount: bigint;
      qty: bigint;
      excluded: number;
    }
  >();
  for (const fact of [...sales, ...purchases]) {
    if (!fact.productId || (fact.kind !== 'sale' && fact.kind !== 'purchase')) continue;
    const p = shanghaiParts(new Date(fact.at));
    const periodStart = shanghaiInstant(
      p.year,
      p.month,
      n.query.groupBy!.includes('day') ? p.day : 1
    ).toISOString();
    const key = [periodStart, fact.productId, fact.kind].join('/');
    const group = groups.get(key) ?? {
      periodStart,
      kind: fact.kind,
      productId: fact.productId,
      productName: fact.productName,
      baseUnitName: fact.baseUnitName,
      qty: 0n,
      amount: 0n,
      excluded: 0,
    };
    if (!fact.quantityBase || fact.missingAmount) group.excluded++;
    else {
      group.qty += BigInt(fact.quantityBase);
      group.amount += parseMoney(fact.amount);
    }
    groups.set(key, group);
  }
  return [...groups.keys()].sort().map((key) => {
    const { qty, amount, excluded, ...row } = groups.get(key)!;
    const price = qty ? roundHalfUp(amount * 10000n, qty) : null;
    const averageBasePrice =
      price === null ? null : String(price / 1000000n) + '.' + String(price % 1000000n).padStart(6, '0');
    return {
      ...row,
      quantityBase: safeCount(qty),
      amount: formatMoney(amount),
      averageBasePrice,
      unconvertedLines: excluded,
    };
  });
}
