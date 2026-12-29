import type {PoolClient} from 'pg';
import {canonical,cents,digest,money} from './input.js';
import {finalAccounts} from './publish.js';
import {validDocuments,type Plan} from './plan.js';

export async function tables(client:PoolClient) {
  const result=await client.query<{name:string}>(`SELECT format('%I.%I',schemaname,tablename) AS name
    FROM pg_tables WHERE schemaname=current_schema() AND tablename NOT IN
    ('legacy_migration_target','legacy_migration_batches','legacy_migration_mapping') ORDER BY tablename`);
  return result.rows.map(r=>r.name);
}

// Compare all application rows, including audit, background work and schema migration checksums.
// Only one digest per table crosses the connection. No credentials appear in reports.
export async function watermark(client:PoolClient,names:string[]) {
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const sums:string[]=[];
  for (const name of names) {
    const sql=`SELECT encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex') AS sum
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h FROM ${name} t) x`;
    sums.push(name+':'+(await client.query<{sum:string}>(sql)).rows[0]!.sum);
  }
  // nextval survives a failed transaction, including one that never inserted an order.
  const sequences=await client.query<{name:string}>(`SELECT format('%I.%I',schemaname,sequencename) AS name
    FROM pg_sequences WHERE schemaname=current_schema() ORDER BY sequencename`);
  for (const {name} of sequences.rows) {
    const seq=await client.query<{value:string;called:boolean}>(`SELECT last_value::text AS value,is_called AS called FROM ${name}`);
    sums.push(name+':'+canonical(seq.rows[0]));
  }
  return digest(canonical(sums));
}

export async function blank(client:PoolClient) {
  const result=await client.query(`SELECT 1 WHERE EXISTS(SELECT FROM legacy_documents)
    OR EXISTS(SELECT FROM legacy_migration_batches) OR EXISTS(SELECT FROM legacy_coverage)
    OR EXISTS(SELECT FROM sales_orders) OR EXISTS(SELECT FROM purchases) OR EXISTS(SELECT FROM stock_movements)
    OR EXISTS(SELECT FROM stock_balances) OR EXISTS(SELECT FROM inventory_batches)
    OR EXISTS(SELECT FROM stocktakes) OR EXISTS(SELECT FROM receipts) OR EXISTS(SELECT FROM supplier_entries)
    OR EXISTS(SELECT FROM customer_ledger_entries) OR EXISTS(SELECT FROM opening_balances)
    OR EXISTS(SELECT FROM supplier_openings) OR EXISTS(SELECT FROM cash_events)`);
  if (result.rowCount) throw Error('目标已有业务或切换记录');
}

function compare(left:unknown[],right:unknown[],what:string) {
  const sorted=(rows:unknown[])=>rows.map(canonical).sort();
  if (canonical(sorted(left))!==canonical(sorted(right))) throw Error(what+'核验差异');
}

export async function readback(client:PoolClient,plan:Plan,batchId:string) {
  const active=validDocuments(plan);
  const docs=await client.query(`SELECT d.kind,d.original_no,d.business_date::text,d.amount::text,
    coalesce(c.code,s.code) party FROM legacy_documents d
    LEFT JOIN customers c ON d.customer_id=c.id LEFT JOIN suppliers s ON d.supplier_id=s.id
    WHERE d.batch_id=$1 AND d.kind NOT IN ('stock','customer_balance','supplier_balance')`,[batchId]);
  compare(active.map(d=>[d.kind,d.originalNo,d.date,d.amount,d.party]),
    docs.rows.map(d=>[d.kind,d.original_no,d.business_date,d.amount,d.party]),'历史单头');
  const snapshots=await client.query(`SELECT evidence FROM legacy_documents WHERE batch_id=$1 AND kind IN
    ('stock','customer_balance','supplier_balance')`,[batchId]);
  compare(plan.snapshots.map(s=>s.row),snapshots.rows.map(r=>r.evidence),'年度快照');
  const lines=await client.query(`SELECT d.kind,d.original_no,l.position,p.code,l.quantity_text,l.quantity_base::text,l.amount::text
    FROM legacy_lines l JOIN legacy_documents d ON l.document_id=d.id JOIN products p ON p.id=l.product_id WHERE d.batch_id=$1 AND d.kind<>'stock'`,[batchId]);
  compare(active.flatMap(d=>d.lines.map((l,i)=>[d.kind,d.originalNo,i+1,l.product,l.row.fields.数量,
    l.quantityBase?.toString()??null,money(cents(l.row.fields.金额!))])),
    lines.rows.map(l=>[l.kind,l.original_no,l.position,l.code,l.quantity_text,l.quantity_base,l.amount]),'历史明细');
  const inventory=await client.query(`SELECT w.code warehouse,p.code product,s.quantity_base::text,s.cost_amount::text
    FROM stock_balances s JOIN products p ON p.id=s.product_id JOIN warehouses w ON w.id=s.warehouse_id ORDER BY w.code,p.code`);
  compare(plan.stocks.filter(s=>s.quantityBase>0).map(s=>[s.warehouse,s.product,String(s.quantityBase),s.amount]),
    inventory.rows.map(r=>[r.warehouse,r.product,r.quantity_base,r.cost_amount]),'期初库存');
  const accounts=await client.query(`SELECT '客户' kind,c.code,coalesce(a.net_balance,0.00)::text balance FROM customers c
    LEFT JOIN customer_accounts a ON a.customer_id=c.id UNION ALL
    SELECT '供应商',s.code,coalesce(sum(e.amount),0.00)::text FROM suppliers s
    LEFT JOIN supplier_entries e ON e.supplier_id=s.id GROUP BY s.id ORDER BY 1,2`);
  const balances=new Map(accounts.rows.map(r=>[canonical([r.kind,r.code]),r.balance]));
  for (const a of finalAccounts(plan)) {
    if (balances.get(canonical([a.account,a.party]))!==a.closing) throw Error('往来余额核验差异');
  }
  const entries=await client.query(`SELECT '客户' kind,c.code,d.original_no,i.amount::text,i.business_date::text
    FROM customer_opening_items i JOIN customers c ON c.id=i.customer_id
    LEFT JOIN legacy_documents d ON d.id=i.legacy_document_id UNION ALL
    SELECT '供应商',s.code,d.original_no,e.amount::text,e.business_date::text
    FROM supplier_entries e JOIN suppliers s ON s.id=e.supplier_id
    LEFT JOIN legacy_documents d ON d.id=e.legacy_document_id WHERE e.kind='opening'`);
  compare(finalAccounts(plan).flatMap(a=>a.items.map(i=>[a.account,a.party,i.originalNo??null,money(cents(i.amount)),i.businessDate])),
    entries.rows.map(i=>[i.kind,i.code,i.original_no,i.amount,i.business_date]),'期初分项');
  const unexpected=await client.query(`SELECT 1 WHERE EXISTS(SELECT FROM sales_orders)
    OR EXISTS(SELECT FROM purchases) OR EXISTS(SELECT FROM cash_events)
    OR EXISTS(SELECT FROM supplier_entries WHERE kind<>'opening')
    OR EXISTS(SELECT FROM customer_ledger_entries WHERE kind<>'opening')
    OR EXISTS(SELECT FROM stock_movements WHERE source_kind<>'opening_receipt')`);
  if (unexpected.rowCount) throw Error('期初以外发生记账');
  return {documents:docs.rowCount,lines:lines.rowCount,snapshots:snapshots.rowCount,
    stocks:inventory.rows,accounts:accounts.rows,duplicates:plan.duplicates};
}
