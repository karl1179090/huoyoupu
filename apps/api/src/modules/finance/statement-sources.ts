import type {SchemaValue} from '@huoyoupu/contracts';
import {formatMoney} from '@huoyoupu/money';
import {historicalBalanceSources} from '../reporting/historical-balances.js';
import {coverageFor,type Coverage} from '../reporting/history.js';
import {normalizeReportQuery} from '../reporting/query.js';
import {allocationDto,instant,signed,type Sql} from './core.js';
import {queryHash} from './queries.js';

export type StatementRow = Record<string,unknown> & {
  id:string; effective_at:Date; amount_signed:string; category:string;
  operation_id?:string; allocations?:SchemaValue<'AllocationReadCash'>[];
};

// Statements are half-open. Reuse the balance report's inclusive point in
// time, including its source, coverage and date-only ambiguity checks.
async function priorBalance(sql:Sql, customerId:string, end:number, ids:string[], coverage:Coverage) {
  const pointAsOf=new Date(end-1).toISOString();
  const query=normalizeReportQuery({kind:'customer_balances',pointAsOf,filters:{customerIds:[customerId]}});
  const result=await historicalBalanceSources(sql,query,Number.MAX_SAFE_INTEGER-1,coverage);
  if (!result?.rows[0]) return null;
  for (const source of result.sources) ids.push(source.id);
  return signed(result.rows[0].netBalance);
}

export async function statementSources(sql:Sql, customerId:string, from:string, to:string) {
  const {rows} = await sql.query<StatementRow>(`SELECT * FROM customer_ledger_entries
    WHERE customer_id=$1 AND effective_at<$2 ORDER BY effective_at,recorded_at,id`,[customerId,to]);
  const {rows:[boundary]} = await sql.query<{at:Date;amount:string;entry:string;covered_from:Date|null}>(`
    SELECT b.effective_at AS at,b.amount,b.ledger_entry_id AS entry,
      (SELECT min(covered_from) FROM legacy_coverage c WHERE c.cutover_at=b.effective_at AND EXISTS (
        SELECT 1 FROM legacy_documents d WHERE d.customer_id=b.customer_id AND d.source=c.source
      )) AS covered_from
    FROM opening_balances b WHERE b.customer_id=$1 AND b.itemized`,[customerId]);
  const ids = rows.map(row=>row.id);
  const {rows:allocations} = await sql.query(`SELECT a.*,e.id AS entry_id FROM settlement_allocations a
    LEFT JOIN LATERAL (SELECT id,effective_at FROM customer_ledger_entries
      WHERE operation_id=a.operation_id AND customer_id=a.customer_id
      ORDER BY (category IN ('receipt','refund')) DESC,effect_slot LIMIT 1) e ON true
    WHERE a.customer_id=$1 AND COALESCE(e.effective_at,a.recorded_at)>=$2 AND COALESCE(e.effective_at,a.recorded_at)<$3
    ORDER BY a.recorded_at,a.id`,[customerId,from,to]);
  const byId = new Map(rows.map(row=>[row.id,row]));
  for (const allocation of allocations) {
    ids.push(allocation.id);
    const entry = byId.get(allocation.entry_id);
    if (entry) (entry.allocations??=[]).push(allocationDto(allocation));
    else rows.push({id:allocation.id,customer_id:customerId,kind:'allocation',category:'allocation',amount_signed:'0.00',
      source_type:'settlement_allocation',source_id:allocation.id,effective_at:allocation.recorded_at,recorded_at:allocation.recorded_at,
      allocations:[allocationDto(allocation)]});
  }
  let cutover:SchemaValue<'Statement'>['cutover'], adjustment=0n, difference=0n, missingClosing=false;
  if (boundary) {
    const start=Date.parse(from), end=Date.parse(to), at=boundary.at.getTime();
    const carry=signed(boundary.amount);
    const opening=byId.get(boundary.entry);
    if (opening) opening.category='carry';
    let sales=0n,returns=0n,receipts=0n,refunds=0n,historyGaps=false;
    if (start>=at) {
      // The cutover entry remains visible but is counted only once.
      adjustment=carry;
    } else {
      const until=Math.min(at,end);
      const coverage=await coverageFor(sql,normalizeReportQuery({
        kind:'cash_flow',filters:{customerIds:[customerId]},period:{mode:'custom',start:from,end:new Date(until).toISOString()},
      }));
      const prior=await priorBalance(sql,customerId,start,ids,coverage);
      const closing=end>=at ? carry : await priorBalance(sql,customerId,until,ids,coverage);
      missingClosing=closing===null;
      historyGaps=coverage.historyGaps || prior===null || missingClosing;
      adjustment=prior??0n;
      const {rows:history}=await sql.query<StatementRow>(`
        SELECT id,customer_id,kind,'legacy_'||kind AS source_type,id AS source_id,
          CASE WHEN kind='sale_return' THEN 'return' WHEN kind='receipt' AND amount<0 THEN 'refund' ELSE kind END AS category,
          (CASE WHEN kind='receipt' THEN -amount ELSE amount END)::text AS amount_signed,
          COALESCE(occurred_at,business_date::timestamp AT TIME ZONE 'Asia/Shanghai') AS effective_at,
          recorded_at
        FROM legacy_documents WHERE customer_id=$1 AND kind IN ('sale','sale_return','receipt')
          AND COALESCE(occurred_at,business_date::timestamp AT TIME ZONE 'Asia/Shanghai')>=$2
          AND COALESCE(occurred_at,business_date::timestamp AT TIME ZONE 'Asia/Shanghai')<$3
        ORDER BY effective_at,id`,[customerId,from,new Date(until)]);
      for (const row of history) {
        ids.push(row.id);
        if (row.amount_signed===null) {historyGaps=true;continue;}
        rows.push(row);
        const amount=signed(row.amount_signed);
        switch(row.category) {
          case 'sale':sales+=amount;break;
          case 'return':returns-=amount;break;
          case 'receipt':receipts-=amount;break;
          case 'refund':refunds+=amount;break;
        }
      }
      // Never move an unexplained difference into an earlier opening or
      // manufacture a cash/commerce row to balance the statement.
      if (closing!==null) difference=closing-adjustment-sales+returns+receipts-refunds;
    }
    cutover={effectiveAt:instant(boundary.at),carryAmount:boundary.amount,legacySales:formatMoney(sales),legacyReturns:formatMoney(returns),
      legacyReceipts:formatMoney(receipts),legacyRefunds:formatMoney(refunds),coverageStart:boundary.covered_from ? instant(boundary.covered_from) : null,
      historyGaps,historicalAllocationGap:true,reconciliationDifference:formatMoney(difference)};
    ids.push(queryHash({cutover,missingClosing}));
  }
  rows.sort((a,b)=>a.effective_at.getTime()-b.effective_at.getTime());
  return {rows,adjustment,difference,missingClosing,cutover,watermark:queryHash(ids)};
}
