import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { formatMoney, parseMoney } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import {
  addEntry,
  link,
  lockAccount,
  min,
  readLedger,
  signed,
  sum,
  type Allocation,
  type Entry,
  type Writer,
} from './ledger.js';
import { conflict, invalid, validateTime } from './suppliers.js';

type Opening = Omit<SchemaValue<'SupplierOpening'>, 'expectedVersion'>;
type Target = SchemaValue<'SupplierTarget'>;
type Ledger = SchemaValue<'SupplierLedger'>;
const now = () => new Date().toISOString();
export async function recordSupplierOpeningItems(
  client: PoolClient,
  operationId: string,
  supplierId: string,
  input: Opening,
  expectedVersion?: number
): Promise<string> {
  await lockAccount(client, supplierId, expectedVersion);
  validateTime(input.effectiveAt);
  if (!input.reason.trim() || !input.items.length || sum(input.items.map((i) => signed(i.amount))) !== signed(input.amount))
    invalid('期初分项与核准净额不一致，或缺少依据');
  const prior = await client.query('SELECT 1 FROM supplier_entries WHERE supplier_id=$1 AND effective_at<$2 LIMIT 1', [
    supplierId,
    input.effectiveAt,
  ]);
  if (prior.rowCount) conflict('切换时间前已有正式供应商往来，不能重复计入期初');
  const items = input.items.map((item) => ({
    id: randomUUID(),
    legacy_id: item.legacyDocumentId?.toLowerCase() ?? null,
    amount: formatMoney(signed(item.amount)),
    business_date: item.businessDate,
    note: item.reason.trim(),
  }));
  const legacyIds = items.flatMap((item) => (item.legacy_id ? [item.legacy_id] : []));
  if (new Set(legacyIds).size !== legacyIds.length) invalid('同一旧采购只能登记一次期初');
  const data = JSON.stringify(items);
  const rows = 'jsonb_to_recordset($1::jsonb) AS i(id uuid,legacy_id uuid,amount numeric,business_date date,note text)';
  const invalidItems = await client.query(
    `SELECT 1 FROM ${rows} LEFT JOIN legacy_documents d ON d.id=i.legacy_id
    WHERE i.amount=0 OR i.note='' OR i.business_date>($2::timestamptz AT TIME ZONE 'Asia/Shanghai')::date
      OR (i.legacy_id IS NOT NULL AND (d.id IS NULL OR d.supplier_id IS DISTINCT FROM $3 OR d.kind<>'purchase'
        OR lower(btrim(d.original_status)) IN ('作废','已作废','取消','已取消','void','voided','canceled','cancelled')
        OR d.business_date<>i.business_date OR COALESCE(d.occurred_at,d.business_date::timestamp AT TIME ZONE 'Asia/Shanghai')>=$2
        OR i.amount<=0 OR d.amount IS NULL
        OR i.amount>d.amount-COALESCE((SELECT sum(l.returned_amount) FROM verified_legacy_lines l WHERE l.document_id=d.id),0)))
    LIMIT 1`,
    [data, input.effectiveAt, supplierId]
  );
  if (invalidItems.rowCount) invalid('期初分项日期、依据、供应商或原采购未付额度不符');
  const id = randomUUID();
  const result = await client.query(
    `INSERT INTO supplier_openings(id,supplier_id,amount,effective_at,reason,operation_id)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(supplier_id) DO NOTHING`,
    [id, supplierId, input.amount, input.effectiveAt, input.reason, operationId]
  );
  if (!result.rowCount) conflict('该供应商已有期初');
  await client.query(
    `INSERT INTO supplier_entries(id,supplier_id,kind,amount,effective_at,business_date,document_id,legacy_document_id,note,operation_id)
    SELECT i.id,$2,'opening',i.amount,$3,i.business_date,$4,i.legacy_id,i.note,$5 FROM ${rows}`,
    [data, supplierId, input.effectiveAt, id, operationId]
  );
  return id;
}

function openDebits(ledger: Ledger) {
  return ledger.entries.filter(
    (e) => signed(e.amount) > 0n && parseMoney(e.remaining) > 0n && ['purchase', 'opening'].includes(e.kind)
  );
}
function openCredits(ledger: Ledger, sourceId?: string) {
  return ledger.entries.filter(
    (e) => signed(e.amount) < 0n && parseMoney(e.remaining) > 0n && (!sourceId || e.id === sourceId.toLowerCase())
  );
}
function targets(ledger: Ledger, plan: Target[]) {
  const debts = openDebits(ledger);
  for (const item of plan) {
    const target = debts.find((e) => e.id === item.targetId.toLowerCase());
    const amount = parseMoney(item.amount);
    if (!target || amount > parseMoney(target.remaining)) conflict('目标不属于该供应商或超过未付金额');
    target.remaining = formatMoney(parseMoney(target.remaining) - amount);
  }
}
async function apply(writer: Writer, ledger: Ledger, plan: Target[], at: string, sourceId?: string) {
  const sources = openCredits(ledger, sourceId);
  for (const target of plan) {
    let due = parseMoney(target.amount);
    for (const source of sources) {
      const amount = min(due, parseMoney(source.remaining));
      await link(writer, ledger.balance.supplierId, source.id, target.targetId, amount, at);
      due -= amount;
      source.remaining = formatMoney(parseMoney(source.remaining) - amount);
      if (!due) break;
    }
    if (due) conflict('供应商可用余额不足');
  }
}
async function balance(w: Writer, id: string) {
  return (await readLedger(w.client, id)).balance;
}

export async function pay(w: Writer, id: string, input: SchemaValue<'SupplierPayment'>) {
  await lockAccount(w.client, id, input.expectedVersion);
  const ledger = await readLedger(w.client, id);
  const amount = parseMoney(input.amount);
  const source = await addEntry(w, id, 'payment', -amount, input.effectiveAt, { note: input.note ?? '' });
  if (input.targets) {
    if (input.prepayment || sum(input.targets.map((t) => parseMoney(t.amount))) !== amount)
      invalid('指定分配须等于实付，独立预付不指定目标');
    targets(ledger, input.targets);
    for (const item of input.targets) await link(w, id, source, item.targetId, parseMoney(item.amount), input.effectiveAt);
  } else if (!input.prepayment) {
    let available = amount;
    for (const target of openDebits(ledger)) {
      const part = min(available, parseMoney(target.remaining));
      await link(w, id, source, target.id, part, input.effectiveAt);
      available -= part;
      if (!available) break;
    }
  }
  return balance(w, id);
}
export async function refund(w: Writer, id: string, input: SchemaValue<'SupplierRefund'>) {
  await lockAccount(w.client, id, input.expectedVersion);
  const ledger = await readLedger(w.client, id);
  const amount = parseMoney(input.amount);
  validateTime(input.effectiveAt);
  const historical = await readLedger(w.client, id, false, new Date(Date.parse(input.effectiveAt) + 1).toISOString());
  if (amount > min(parseMoney(ledger.balance.refundable), parseMoney(historical.balance.refundable)))
    conflict('实退超过可退净余额');
  const atRefund = new Map(openCredits(historical).map((e) => [e.id, parseMoney(e.remaining)]));
  for (const source of openCredits(ledger)) {
    source.remaining = formatMoney(min(parseMoney(source.remaining), atRefund.get(source.id) ?? 0n));
  }
  const targetId = await addEntry(w, id, 'refund', amount, input.effectiveAt, { note: input.note ?? '' });
  await apply(w, ledger, [{ targetId, amount: input.amount }], input.effectiveAt);
  return balance(w, id);
}
export async function offset(w: Writer, id: string, input: SchemaValue<'SupplierApply'>) {
  await lockAccount(w.client, id, input.expectedVersion);
  const ledger = await readLedger(w.client, id);
  targets(ledger, input.targets);
  await apply(w, ledger, input.targets, now(), input.sourceId);
  return balance(w, id);
}

function outstanding(ledger: Ledger, entry: Entry) {
  const releases = new Map<string, bigint>();
  for (const a of ledger.allocations)
    if (a.releasesId) releases.set(a.releasesId, (releases.get(a.releasesId) ?? 0n) - signed(a.amount));
  return ledger.allocations
    .filter((a) => !a.releasesId && (a.targetId === entry.id || a.sourceId === entry.id))
    .map((a) => ({ allocation: a, amount: signed(a.amount) - (releases.get(a.id) ?? 0n) }))
    .filter((a) => a.amount > 0n);
}
async function release(w: Writer, id: string, a: Allocation, amount: bigint, at: string) {
  await link(w, id, a.sourceId, a.targetId, -amount, at, a.id);
}
export async function reverse(w: Writer, id: string, entryId: string, input: SchemaValue<'SupplierReverse'>) {
  await lockAccount(w.client, id, input.expectedVersion);
  const ledger = await readLedger(w.client, id);
  const entry = ledger.entries.find((e) => e.id === entryId.toLowerCase());
  if (!entry || !['payment', 'refund'].includes(entry.kind) || ledger.entries.some((e) => e.reversesId === entry.id))
    conflict('原资金记录不存在或已冲正');
  const at = now();
  for (const { allocation: a, amount } of outstanding(ledger, entry)) {
    if (entry.kind === 'payment' && ledger.entries.some((e) => e.id === a.targetId && e.kind === 'refund'))
      conflict('请先冲正关联的退款');
    await release(w, id, a, amount, at);
  }
  const amount = -signed(entry.amount);
  const reversal = await addEntry(w, id, 'reversal', amount, at, { reversesId: entry.id, note: input.reason });
  if (amount > 0n) await link(w, id, entry.id, reversal, amount, at);
  else await link(w, id, reversal, entry.id, -amount, at);
  return balance(w, id);
}

// Callers already hold the supplier account lock across the stock transaction.
export async function postPurchase(w: Writer, doc: SchemaValue<'Purchase'>) {
  const { supplierId: id, receivedAt: at } = doc;
  const due = parseMoney(doc.payable),
    payment = parseMoney(doc.payment),
    credit = parseMoney(doc.credit);
  if (payment + credit > due) invalid('本次付款与抵扣超过本单应付');
  const targetId = await addEntry(w, id, 'purchase', due, at, { documentId: doc.id });
  if (credit) await apply(w, await readLedger(w.client, id), [{ targetId, amount: doc.credit }], at);
  if (payment) {
    const source = await addEntry(w, id, 'payment', -payment, at, { documentId: doc.id });
    await link(w, id, source, targetId, payment, at);
  }
}
export async function postReturn(w: Writer, doc: SchemaValue<'PurchaseReturn'>) {
  const { supplierId: id, returnedAt: at } = doc;
  const amount = parseMoney(doc.amount);
  const ledger = await readLedger(w.client, id);
  const source = await addEntry(w, id, 'return', -amount, at, { documentId: doc.id });
  if (!amount) return;
  if (!doc.purchaseId) {
    let remain = amount;
    for (const target of openDebits(ledger)) {
      const part = min(remain, parseMoney(target.remaining));
      await link(w, id, source, target.id, part, at);
      remain -= part;
      if (!remain) break;
    }
    return;
  }
  const target = ledger.entries.find((e) => e.kind === 'purchase' && e.documentId === doc.purchaseId);
  if (!target) conflict('原采购应付不存在');
  let excess = amount - parseMoney(target.remaining);
  const entries = new Map(ledger.entries.map((e) => [e.id, e]));
  for (const { allocation: a, amount: allocated } of outstanding(ledger, target).reverse()) {
    if (excess <= 0n) break;
    const origin = entries.get(a.sourceId);
    if (
      origin?.kind === 'return' &&
      origin.documentId &&
      (
        await w.client.query('SELECT 1 FROM purchase_returns WHERE id=$1 AND purchase_id=$2', [
          origin.documentId,
          doc.purchaseId,
        ])
      ).rowCount
    )
      continue;
    const part = min(excess, allocated);
    await release(w, id, a, part, at);
    excess -= part;
  }
  if (excess > 0n) conflict('累计退货金额超过原采购净额');
  await link(w, id, source, target.id, amount, at);
}
