import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {formatMoney} from '@huoyoupu/money';
import type {SchemaValue} from '@huoyoupu/contracts';
import {AppError} from '../../lib/errors.js';
import {allocationDto, appendLedger, assertCustomer, lockAccounts, signed, type Sql} from './core.js';
import {decodeCursor, encodeCursor, queryHash} from './queries.js';

interface OpeningGroup {
  amount: string;
  effectiveAt: string;
  reason: string;
  items: SchemaValue<'CustomerOpeningItemInput'>[];
}

// The importer and the admin endpoint both call this inside their own operation transaction.
export async function recordOpeningItems(client: PoolClient, operationId: string, customerId: string, input: OpeningGroup): Promise<string> {
  const amount = signed(input.amount);
  const effectiveAt = new Date(input.effectiveAt);
  if (!input.reason.trim() || !Number.isFinite(effectiveAt.getTime()) || effectiveAt.getTime() > Date.now() + 1000)
    throw new AppError('INVALID_REQUEST', 422, '请核对切换时间及期初依据');
  const items = input.items.map(item => ({
    id: randomUUID(), document: item.legacyDocumentId?.toLowerCase() ?? null,
    date: item.businessDate, reason: item.reason.trim(), amount: formatMoney(signed(item.amount))
  }));
  if (items.some(item => !item.reason || item.amount === '0.00') || items.reduce((sum, item) => sum + signed(item.amount), 0n) !== amount)
    throw new AppError('INVALID_REQUEST', 422, '期初分项须有非零金额和依据，分项之和须等于期初净额');
  const documentIds = items.flatMap(item => item.document ? [item.document] : []);
  if (new Set(documentIds).size !== documentIds.length)
    throw new AppError('INVALID_REQUEST', 422, '同张历史单不能重复登记期初');
  await lockAccounts(client, [customerId]);
  if ((await client.query('SELECT 1 FROM opening_balances WHERE customer_id=$1', [customerId])).rowCount)
    throw new AppError('OPENING_EXISTS', 409, '该客户已登记切换期初');

  const data = JSON.stringify(items);
  const rows = 'jsonb_to_recordset($1::jsonb) AS x(id uuid,document uuid,date date,reason text,amount numeric)';
  const invalid = await client.query(`SELECT 1 FROM ${rows} LEFT JOIN legacy_documents d ON d.id=x.document
    WHERE x.date>($2::timestamptz AT TIME ZONE 'Asia/Shanghai')::date
       OR (x.document IS NOT NULL AND (d.id IS NULL OR d.customer_id IS DISTINCT FROM $3 OR d.kind<>'sale'
         OR d.business_date<>x.date OR COALESCE(d.occurred_at,d.business_date::timestamp AT TIME ZONE 'Asia/Shanghai')>=$2 OR x.amount<=0 OR d.amount IS NULL
         OR x.amount>d.amount-COALESCE((SELECT sum(l.returned_amount) FROM verified_legacy_lines l WHERE l.document_id=d.id),0)))
    LIMIT 1`, [data, effectiveAt, customerId]);
  if (invalid.rowCount) throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '分项日期、原销售、客户或未收金额不符');

  const id = randomUUID();
  const ledgerId = await appendLedger(client, {customerId, operationId, kind:'opening', category:'opening',
    sourceType:'opening_balance', sourceId:id, amountSigned:amount, effectiveAt});
  await client.query(`INSERT INTO opening_balances(id,customer_id,amount,effective_at,reason,ledger_entry_id,operation_id,itemized)
    VALUES ($1,$2,$3,$4,$5,$6,$7,true)`, [id,customerId,formatMoney(amount),effectiveAt,input.reason.trim(),ledgerId,operationId]);
  await client.query(`INSERT INTO customer_opening_items(id,opening_id,customer_id,legacy_document_id,business_date,amount,reason)
    SELECT x.id,$2,$3,x.document,x.date,x.amount,x.reason FROM ${rows}`, [data,id,customerId]);
  return id;
}

export async function lockOpeningItems(client: PoolClient, customerId: string, ids?: string[]) {
  if (!ids || ids.length) {
    const result = await client.query<{id:string}>(`SELECT id FROM customer_opening_items WHERE customer_id=$1
      AND amount>0 AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY id FOR UPDATE`, [customerId,ids ?? null]);
    if (ids && result.rows.length !== new Set(ids).size) throw new AppError('INVALID_CUSTOMER_ALLOCATION',422,'期初项不存在或客户不符');
    return result.rows.map(row => row.id);
  }
  return [];
}

export async function listCustomerOpeningItems(sql: Sql, customerId: string, query: {cursor?: string; limit?: number}): Promise<SchemaValue<'CustomerOpeningItemPage'>> {
  await assertCustomer(sql,customerId);
  const scope = queryHash({openingItems:customerId});
  const offset = decodeCursor(scope,query.cursor,(v): v is number => Number.isSafeInteger(v) && Number(v)>=0) ?? 0;
  const limit = query.limit ?? 50;
  const {rows} = await sql.query(`SELECT *,business_date::text AS day FROM customer_opening_state
    WHERE customer_id=$1 ORDER BY business_at,id LIMIT $2 OFFSET $3`, [customerId,limit+1,offset]);
  const page = rows.slice(0,limit), ids = page.map(row => row.id);
  const allocations = await sql.query(`SELECT * FROM settlement_allocations
    WHERE target_opening_item_id=ANY($1::uuid[]) OR source_opening_item_id=ANY($1::uuid[]) ORDER BY recorded_at,id`, [ids]);
  return {
    items: page.map(row => ({id: row.id, legacyDocumentId: row.legacy_document_id, businessDate: row.day, originalNo: row.original_no,
      originalStatus: row.original_status, amount: row.amount, reason: row.reason, version: Number(row.version),
      returnAmount: row.return_amount, outstandingAmount: row.outstanding, availableAmount: row.available,
      allocations: allocations.rows.filter(a => a.target_opening_item_id===row.id || a.source_opening_item_id===row.id).map(allocationDto)})),
    nextCursor: rows.length > limit ? encodeCursor(scope,offset+limit) : null, asOf:new Date().toISOString()
  };
}
