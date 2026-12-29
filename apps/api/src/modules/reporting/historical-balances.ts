import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { formatMoney } from '@huoyoupu/money';
import { signed } from '../finance/core.js';
import type { Coverage } from './history.js';
import type { NormalizedReport } from './query.js';
import { assertBound, source, type SourceSet, type Sql } from './sources.js';

type Balance = SchemaValue<'CustomerBalanceRow'>;
interface Fact {
  customer_id: string;
  customer_name: string;
  id: string;
  source: string;
  batch_id: string | null;
  original_no: string;
  business_date: string;
  recorded_at: Date;
  at: Date;
  kind: 'customer_balance' | 'sale' | 'sale_return' | 'receipt';
  amount: string | null;
  ambiguous: boolean;
}

// A gap in a different customer's source must not fill a gap in this one.
function covered(coverage: Coverage, snapshot: Fact, point: string) {
  let start = snapshot.at.toISOString();
  for (const interval of coverage.legacyIntervals) {
    if (interval.source !== snapshot.source || (snapshot.batch_id && interval.batchId !== snapshot.batch_id)) continue;
    if (interval.start > start || interval.cutoverAt <= point) return false;
    if (interval.end > point) return true;
    if (interval.end > start) start = interval.end;
  }
  return false;
}

/** Return null only when the normal ledger is authoritative. A missing historical
 * balance is an omitted row with a coverage gap, never a zero or a later opening. */
export async function historicalBalanceSources(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  coverage: Coverage
): Promise<SourceSet<Balance> | null> {
  const point = n.pointAsOf!;
  const ids = n.query.filters?.customerIds ?? null;
  if (!coverage.legacyIntervals.some((i) => point < i.cutoverAt)) {
    if (coverage.legacyIntervals.length) return null;
    // A manually registered cutover may lack an imported coverage manifest.
    const prior = await sql.query(
      'SELECT 1 FROM opening_balances WHERE itemized AND effective_at>$1 AND ($2::uuid[] IS NULL OR customer_id=ANY($2)) LIMIT 1',
      [point, ids]
    );
    if (!prior.rowCount) return null;
    coverage.historyGaps = true;
    return { rows: [], sources: [] };
  }

  // Workbooks provide end-of-day balances. Date-only activity cannot be located
  // on either side of an intraday cutoff. Only whole document amounts are used.
  const { rows } = await sql.query<Fact>(
    `WITH facts AS (
       SELECT d.customer_id,d.id,d.source,d.batch_id,d.original_no,d.business_date,d.recorded_at,
         d.kind,d.amount,d.occurred_at IS NULL AS date_only,
         COALESCE(d.occurred_at, ((d.business_date+1)::timestamp AT TIME ZONE 'Asia/Shanghai') - interval '1 millisecond') AS at,
         d.business_date::timestamp AT TIME ZONE 'Asia/Shanghai' AS day_start
       FROM legacy_documents d
       WHERE d.customer_id IS NOT NULL AND ($2::uuid[] IS NULL OR d.customer_id=ANY($2))
         AND d.kind IN ('customer_balance','sale','sale_return','receipt')
     ), latest AS (
       SELECT customer_id,max(at) FILTER (WHERE kind='customer_balance' AND at<=$1) AS anchor
       FROM facts GROUP BY customer_id
     )
     SELECT c.id AS customer_id,c.name AS customer_name,
       d.id,d.source,d.batch_id,d.original_no,d.business_date::text,d.recorded_at,d.at,d.kind,d.amount,
       d.date_only AND d.kind<>'customer_balance' AND (d.at>$1 OR d.day_start<=l.anchor) AS ambiguous
     FROM customers c LEFT JOIN latest l ON l.customer_id=c.id
     LEFT JOIN facts d ON d.customer_id=c.id AND (
       (d.kind='customer_balance' AND d.at=l.anchor) OR
       (d.kind<>'customer_balance' AND d.at>l.anchor AND (d.at<=$1 OR (d.date_only AND d.day_start<=$1)))
     )
     WHERE ($2::uuid[] IS NOT NULL AND c.id=ANY($2)) OR ($2::uuid[] IS NULL AND l.customer_id IS NOT NULL)
     ORDER BY c.id,d.at,d.id LIMIT $3`,
    [point, ids, max + 1]
  );
  assertBound(rows.length, max);
  const groups = new Map<string, Fact[]>();
  for (const row of rows) {
    const group = groups.get(row.customer_id) ?? [];
    if (row.id) group.push(row);
    groups.set(row.customer_id, group);
  }
  const result: SourceSet<Balance> = { rows: [], sources: [] };
  if (!groups.size) coverage.historyGaps = true;
  for (const group of groups.values()) {
    const snapshot = group[0];
    const missing = group.filter((f) => f.amount === null).length;
    coverage.missingAmounts += missing;
    if (!snapshot || snapshot.kind !== 'customer_balance' || missing || !covered(coverage, snapshot, point) ||
        group.some((f, i) => f.ambiguous || (i > 0 && f.kind === 'customer_balance') ||
          f.source !== snapshot.source || f.batch_id !== snapshot.batch_id)) {
      coverage.historyGaps = true;
      continue;
    }
    // Source signs follow the legacy statement: returns and refunds are negative.
    const net = group.reduce((sum, f) => sum + (f.kind === 'receipt' ? -1n : 1n) * signed(f.amount!), 0n);
    result.rows.push(parseSchema('CustomerBalanceRow', {
      customerId: snapshot.customer_id, customerName: snapshot.customer_name, asOf: point,
      netBalance: formatMoney(net), receivableBalance: formatMoney(net > 0n ? net : 0n),
      creditBalance: formatMoney(net < 0n ? -net : 0n), version: group.length,
      unallocatedAmount: null,
    }));
    for (const f of group) {
      result.sources.push({
        ...source('legacy_document', f.id, f.recorded_at, null, '/api/v1/legacy-documents/' + f.id),
        source: f.source, batchId: f.batch_id, originalNo: f.original_no, businessDate: f.business_date,
      });
    }
  }
  return result;
}
