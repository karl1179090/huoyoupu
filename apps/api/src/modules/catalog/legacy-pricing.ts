import type { SchemaValue } from '@huoyoupu/contracts';
import type { Pool } from 'pg';

// One read model for quoting and the customer purchase filter. Independent returns
// only consume a legacy line when their evidence explicitly links to that line.
export const legacySales = `
  SELECT d.customer_id,l.product_id,l.unit_id,d.id AS document_id,d.original_no,d.business_date,d.occurred_at,
    l.id AS line_id,l.unit_price,(l.amount-l.returned_amount-r.amount)::numeric(20,2) AS net
  FROM legacy_documents d JOIN verified_legacy_lines l ON l.document_id=d.id
  JOIN product_units u ON u.id=l.unit_id AND u.multiplier_base=l.multiplier_base
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(quantity_base),0) AS qty,coalesce(sum(amount),0) AS amount
    FROM independent_returns WHERE legacy_line_id=l.id
  ) r
  WHERE d.kind='sale' AND l.verified AND l.unit_price>0
    AND lower(btrim(d.original_status)) NOT IN ('作废','已作废','取消','已取消','void','voided','canceled','cancelled')
    AND l.quantity_base>l.returned_quantity_base+r.qty AND l.amount>l.returned_amount+r.amount`;

type RecordPrice = SchemaValue<'PriceHistoryRecord'>;
interface LegacyPriceRow {
  document_id: string; original_no: string; line_id: string; unit_price: string; net: string;
  date_text: string; occurred_at: Date | null; latest: boolean;
}
export async function legacyPrices(sql: Pick<Pool, 'query'>, customerId: string, productId: string, unitId: string) {
  // Include the entire newest day even when it exceeds the recent-history limit.
  // IDs stabilize display only. Where time is missing we cannot infer chronology.
  const rows = await sql.query<LegacyPriceRow>(`
    WITH ranked AS (
      SELECT *,rank() OVER (ORDER BY business_date DESC) AS day_rank,
        max(occurred_at) OVER (PARTITION BY business_date) AS last_at
      FROM (${legacySales}) sales WHERE customer_id=$1 AND product_id=$2 AND unit_id=$3
    )
    SELECT *,business_date::text AS date_text,day_rank=1 AND (occurred_at IS NULL OR occurred_at=last_at) AS latest
    FROM ranked WHERE day_rank<=10 ORDER BY business_date DESC,occurred_at DESC NULLS LAST,document_id,line_id`,
    [customerId, productId, unitId]);
  const recent: RecordPrice[] = [];
  const latest: RecordPrice[] = [];
  for (const row of rows.rows) {
    const price: RecordPrice = {
      source: 'legacy', unitPrice: row.unit_price, sourceOrderId: row.document_id, sourceOrderNo: row.original_no,
      sourceRevisionId: null, sourceLineId: row.line_id, sourceDate: row.date_text, sourceNetAmount: row.net,
      sourceConfirmedAt: row.occurred_at?.toISOString() ?? null, sourcePrecision: row.occurred_at ? 'instant' : 'date',
    };
    if (row.latest) latest.push(price);
    if (recent.length < 10) recent.push(price);
  }
  const ambiguous = new Set(latest.map(price => price.unitPrice)).size > 1;
  return { recent, candidates: ambiguous ? latest : [], selected: ambiguous ? undefined : latest[0] };
}
