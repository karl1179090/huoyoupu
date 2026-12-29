import type { SchemaValue } from '@huoyoupu/contracts';
import type { CommercialFact, CashFact } from './metrics.js';
import type { NormalizedReport, Period } from './query.js';
import { assertBound, entityFilters, iso, source, type SourceRef, type Sql, type SourceSet } from './sources.js';

export type Coverage = SchemaValue<'ReportCoverage'>;
type Interval = Coverage['legacyIntervals'][number];
export type HistoryRow = {
  id: string;
  source: string;
  kind: SchemaValue<'LegacySummaryAdmin'>['kind'];
  original_no: string;
  batch_id: string | null;
  business_date: string;
  at: Date;
  day_end: Date | null;
  recorded_at: Date;
  party_id: string | null;
  party_name: string;
  product_id: string | null;
  product_name: string;
  base_unit: string;
  warehouse_id: string | null;
  quantity: number | null;
  amount: string | null;
  header_amount: string | null;
  review_version: number;
};
export function historicalSource(row: HistoryRow): SourceRef {
  return {
    ...source(
      'legacy_document',
      row.id,
      row.recorded_at,
      row.review_version || null,
      '/api/v1/legacy-documents/' + row.id
    ),
    source: row.source,
    batchId: row.batch_id,
    originalNo: row.original_no,
    businessDate: row.business_date,
  };
}
function hasGap(period: Period, intervals: Interval[]): boolean {
  let at = period.start;
  for (const part of intervals) {
    if (at >= period.end || at >= part.cutoverAt) break;
    if (part.start > at) return true;
    if (part.end > at) at = part.end;
  }
  return intervals.some((part) => at < part.cutoverAt && at < period.end);
}
export async function coverageFor(sql: Sql, n: NormalizedReport): Promise<Coverage> {
  const { rows } = await sql.query<Interval>(`SELECT source,batch_id AS "batchId",covered_from AS start,
  covered_until AS "end",cutover_at AS "cutoverAt" FROM legacy_coverage ORDER BY covered_from,source,batch_id`);
  const legacyIntervals = rows.map((row) => ({
    ...row,
    start: iso(row.start),
    end: iso(row.end),
    cutoverAt: iso(row.cutoverAt),
  }));
  const bySource = new Map<string, Interval[]>();
  for (const part of legacyIntervals) {
    const list = bySource.get(part.source) ?? [];
    list.push(part);
    bySource.set(part.source, list);
  }
  const historyGaps = Array.from(bySource.values()).some(
    (parts) =>
      (!!n.currentPeriod && hasGap(n.currentPeriod, parts)) ||
      (!!n.baselinePeriod && hasGap(n.baselinePeriod, parts))
  );
  return { legacyIntervals, historyGaps, missingAmounts: 0, unconvertedLines: 0, missingCosts: 0 };
}

/** Date-only facts use the Shanghai business day. Do not infer an intraday ordering.
 * A document header contributes once when it has no lines. An unknown line amount
 * stays unknown. In particular it must never duplicate the document total. */
export async function historicalRows(
  sql: Sql,
  n: NormalizedReport,
  kinds: HistoryRow['kind'][],
  max: number,
  coverage: Coverage,
  sources: SourceRef[]
): Promise<HistoryRow[]> {
  const f = n.query.filters,
    p = n.currentPeriod!,
    b = n.baselinePeriod;
  // Fetch intersecting days as evidence even when neither midnight is in the query.
  const intersects = (start: string, end: string) =>
    `(${start}<${end} AND t.at<${end} AND (t.at>=${start} OR t.day_end>${start}))`;
  const { rows } = await sql.query<HistoryRow>(
    `SELECT d.id,d.source,d.kind,d.original_no,d.batch_id,d.business_date::text,
  t.at,t.day_end,d.recorded_at,coalesce(d.customer_id,d.supplier_id) AS party_id,
  coalesce(nullif(btrim(d.party_name),''),c.code,s.code,'未映射往来方 ' || d.original_no) AS party_name,
  l.product_id,coalesce(nullif(btrim(l.product_name),''),p.code,'未映射商品 ' || d.original_no) AS product_name,
  coalesce(u.name,'') AS base_unit,coalesce(l.warehouse_id,d.warehouse_id) AS warehouse_id,
  CASE WHEN l.verified THEN l.quantity_base::float8 END AS quantity,
  CASE WHEN l.id IS NULL THEN d.amount ELSE l.amount END AS amount,d.amount AS header_amount,
  (sum(l.review_version) OVER (PARTITION BY d.id))::float8 AS review_version
 FROM legacy_documents d
 LEFT JOIN verified_legacy_lines l ON l.document_id=d.id AND d.kind NOT IN ('receipt','payment')
 LEFT JOIN products p ON p.id=l.product_id LEFT JOIN product_units u ON u.id=p.base_unit_id
 LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN suppliers s ON s.id=d.supplier_id
 LEFT JOIN (SELECT source,min(cutover_at) AS cutover FROM legacy_coverage GROUP BY source) m ON m.source=d.source
 CROSS JOIN LATERAL (
   SELECT coalesce(d.occurred_at,d.business_date::timestamp AT TIME ZONE 'Asia/Shanghai') AS at,
     CASE WHEN d.occurred_at IS NULL THEN
       least((d.business_date+1)::timestamp AT TIME ZONE 'Asia/Shanghai',m.cutover) END AS day_end
 ) t
 WHERE d.kind=ANY($1::text[]) AND (${intersects('$2::timestamptz', '$3::timestamptz')} OR ${intersects('$4::timestamptz', '$5::timestamptz')})
 AND ($6::uuid[] IS NULL OR d.customer_id=ANY($6)) AND ($7::uuid[] IS NULL OR d.supplier_id=ANY($7))
 AND ($8::uuid[] IS NULL OR l.product_id=ANY($8)) AND ($9::uuid[] IS NULL OR coalesce(l.warehouse_id,d.warehouse_id)=ANY($9))
 AND (m.cutover IS NULL OR t.at<m.cutover)
 ORDER BY at,d.id,l.position LIMIT $10`,
    [
      kinds,
      p.start,
      p.end,
      b?.start,
      b?.end,
      f?.customerIds ?? null,
      f?.supplierIds ?? null,
      f?.productIds ?? null,
      f?.warehouseIds ?? null,
      max + 1,
    ]
  );
  assertBound(rows.length, max);
  const periods = (b ? [p, b] : [p]).map(({ start, end }) => ({ start: Date.parse(start), end: Date.parse(end) }));
  const batches = new Set(coverage.legacyIntervals.map((i) => JSON.stringify([i.source, i.batchId])));
  return rows.filter((row) => {
    sources.push(historicalSource(row));
    if (!batches.has(JSON.stringify([row.source, row.batch_id]))) coverage.historyGaps = true;
    if (!row.day_end) return true;
    const start = row.at.getTime(),
      end = row.day_end.getTime();
    let included = false,
      ambiguous = false;
    for (const period of periods) {
      if (period.start >= period.end || start >= period.end || end <= period.start) continue;
      if (period.start <= start && period.end >= end) included = true;
      else ambiguous = true;
    }
    if (ambiguous) {
      coverage.historyGaps = true;
      coverage.impreciseDateLines = (coverage.impreciseDateLines ?? 0) + 1;
    }
    return included;
  });
}

// With a missing line amount, a known header is still an exact document total.
// Use it once only for whole-document aggregates. Never assign that total to a
// product, warehouse, price sample or individual detail with an unknown amount.
export function historicalAmounts(n: NormalizedReport, rows: HistoryRow[]) {
  const f = n.query.filters;
  const wholeDocument =
    !f?.productIds &&
    !f?.warehouseIds &&
    (n.query.kind === 'sales_summary' ||
      n.query.kind === 'purchase_summary' ||
      (n.query.kind === 'sales_ranking' && n.query.groupBy!.includes('customer')));
  const incomplete = new Set(
    wholeDocument ? rows.filter((r) => r.amount === null && r.header_amount !== null).map((r) => r.id) : []
  );
  const accounted = new Set<string>();
  return rows.map((row) => {
    let amount = row.amount;
    if (incomplete.has(row.id)) {
      amount = accounted.has(row.id) ? '0.00' : row.header_amount;
      accounted.add(row.id);
    }
    return amount?.replace(/^-/, '') ?? '0.00';
  });
}

export async function appendHistoricalSales(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  set: SourceSet<CommercialFact>,
  coverage: Coverage
) {
  const rows = await historicalRows(sql, n, ['sale', 'sale_return'], max - set.rows.length, coverage, set.sources);
  const amounts = historicalAmounts(n, rows);
  for (const [index, row] of rows.entries()) {
    set.rows.push({
      kind: row.kind === 'sale' ? 'sale' : 'return',
      orderId: row.id,
      at: iso(row.at),
      ...(row.day_end ? { dayEnd: iso(row.day_end) } : {}),
      customerId: row.party_id,
      customerName: row.party_name,
      productId: row.product_id,
      productName: row.product_name ?? '',
      baseUnitName: row.base_unit,
      warehouseId: row.warehouse_id,
      quantityBase: row.quantity === null ? null : Math.abs(row.quantity),
      amount: amounts[index]!,
      costAmount: null,
      missingAmount: row.amount === null,
    });
  }
  const p = n.currentPeriod!,
    b = n.baselinePeriod;
  const returns = await sql.query<{
    id: string;
    at: Date;
    customer_id: string;
    name: string;
    product_id: string;
    product_name: string;
    unit: string;
    warehouse_id: string | null;
    amount: string;
    quantity: number;
    document_id: string | null;
  }>(
    `
 SELECT r.id,r.recorded_at AS at,r.customer_id,c.name,r.product_id,p.name AS product_name,u.name AS unit,
  coalesce(l.warehouse_id,d.warehouse_id) warehouse_id,r.amount,r.quantity_base::float8 AS quantity,d.id AS document_id
 FROM independent_returns r JOIN customers c ON r.customer_id=c.id JOIN products p ON p.id=r.product_id
 JOIN product_units u ON u.id=p.base_unit_id LEFT JOIN legacy_lines l ON l.id=r.legacy_line_id
 LEFT JOIN legacy_documents d ON d.id=l.document_id
 WHERE ($1::uuid[] IS NULL OR r.customer_id=ANY($1)) AND ($2::uuid[] IS NULL OR r.product_id=ANY($2))
 AND ($3::uuid[] IS NULL OR coalesce(l.warehouse_id,d.warehouse_id)=ANY($3))
 AND ((r.recorded_at>=$4 AND r.recorded_at<$5) OR (r.recorded_at>=$6 AND r.recorded_at<$7))
 ORDER BY r.recorded_at,r.id LIMIT $8`,
    [...entityFilters(n), p.start, p.end, b?.start, b?.end, max - set.sources.length + 1]
  );
  assertBound(returns.rows.length + set.sources.length, max);
  for (const row of returns.rows) {
    set.rows.push({
      kind: 'return',
      orderId: row.document_id ?? row.id,
      at: iso(row.at),
      customerId: row.customer_id,
      customerName: row.name,
      productId: row.product_id,
      productName: row.product_name,
      baseUnitName: row.unit,
      warehouseId: row.warehouse_id,
      quantityBase: row.quantity,
      amount: row.amount,
      costAmount: null,
    });
    set.sources.push(source('independent_return', row.id, row.at, null, '/api/v1/independent-returns/' + row.id));
  }
  coverage.unconvertedLines += rows.filter((row) => row.quantity === null).length;
  coverage.missingAmounts += rows.filter((row) => row.amount === null).length;
  const cutover = coverage.legacyIntervals
    .map((i) => i.cutoverAt)
    .sort()
    .at(-1);
  coverage.missingCosts += set.rows.filter(
    (row) => row.costAmount === null || (!!cutover && row.at < cutover)
  ).length;
  return set;
}

export async function appendHistoricalCash(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  set: SourceSet<CashFact>,
  coverage: Coverage
) {
  const rows = await historicalRows(sql, n, ['receipt'], max - set.rows.length, coverage, set.sources);
  for (const r of rows) {
    if (!r.amount || !r.party_id) {
      coverage.missingAmounts++;
      continue;
    }
    if (r.amount === '0.00') continue;
    set.rows.push({
      origin: 'legacy',
      ...(r.day_end ? { businessDate: r.business_date } : {}),
      eventId: r.id,
      customerId: r.party_id,
      customerName: r.party_name,
      kind: r.amount.startsWith('-') ? 'refund' : 'receipt',
      amount: r.amount.replace(/^-/, ''),
      occurredAt: iso(r.at),
      recordedAt: iso(r.recorded_at),
      method: 'legacy',
    });
  }
  set.rows.sort(
    (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.eventId.localeCompare(b.eventId)
  );
  return set;
}
