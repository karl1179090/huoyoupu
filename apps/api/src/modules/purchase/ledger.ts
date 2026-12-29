import { randomUUID } from 'node:crypto';
import { formatMoney, parseMoney } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import type { PoolClient } from 'pg';
import { AppError } from '../../lib/errors.js';
import { checkVersion, conflict, getSupplier, invalid, validateTime } from './suppliers.js';

export type Entry = SchemaValue<'SupplierEntry'>;
export type Allocation = SchemaValue<'SupplierAllocation'>;
export type Writer = { client: PoolClient; operationId: string };
export const signed = (s: string) => (s.startsWith('-') ? -parseMoney(s.slice(1)) : parseMoney(s));
export const min = (a: bigint, b: bigint) => (a < b ? a : b);
export const sum = (items: readonly bigint[]) => items.reduce((a, b) => a + b, 0n);

export async function lockAccount(client: PoolClient, id: string, expectedVersion?: number) {
  const row = (
    await client.query<{ version: number }>(
      'SELECT account_version::float8 AS version FROM suppliers WHERE id=$1 FOR UPDATE',
      [id]
    )
  ).rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404, '供应商不存在');
  if (expectedVersion !== undefined) checkVersion(expectedVersion, row.version);
  await client.query('UPDATE suppliers SET account_version=account_version+1 WHERE id=$1', [id]);
}

export async function readLedger(
  client: PoolClient,
  supplierId: string,
  onlyUnpaid = false,
  until?: string
): Promise<SchemaValue<'SupplierLedger'>> {
  const supplier = (
    await client.query<{ version: number; id: string }>(
      'SELECT id,account_version::float8 AS version FROM suppliers WHERE id=$1',
      [supplierId]
    )
  ).rows[0];
  if (!supplier) throw new AppError('NOT_FOUND', 404, '供应商不存在');
  const entries = (
    await client.query<Entry>(
      `SELECT e.id,e.supplier_id AS "supplierId",e.kind,e.amount,e.document_id AS "documentId",e.legacy_document_id AS "legacyDocumentId",
    e.reverses_id AS "reversesId",e.business_date::text AS "businessDate",e.effective_at AS "effectiveAt",e.note
    FROM supplier_entries e LEFT JOIN legacy_documents d ON d.id=e.legacy_document_id
    WHERE e.supplier_id=$1 AND ($2::timestamptz IS NULL OR e.effective_at<$2)
    ORDER BY e.business_date,CASE WHEN e.kind='opening' THEN COALESCE(d.occurred_at,e.business_date::timestamp AT TIME ZONE 'Asia/Shanghai')
        ELSE e.effective_at END,COALESCE(d.id,e.id)`,
      [supplierId, until ?? null]
    )
  ).rows;
  const allocations = (
    await client.query<Allocation>(
      `SELECT id,source_id AS "sourceId",target_id AS "targetId",amount,releases_id AS "releasesId",
    effective_at AS "effectiveAt" FROM supplier_allocations WHERE supplier_id=$1 AND ($2::timestamptz IS NULL OR effective_at<$2)
    ORDER BY effective_at,recorded_at,id`,
      [supplierId, until ?? null]
    )
  ).rows;
  const allocated = new Map<string, bigint>();
  for (const a of allocations) {
    if (!a.releasesId) delete a.releasesId;
    a.effectiveAt = new Date(a.effectiveAt).toISOString();
    for (const key of [a.sourceId, a.targetId]) allocated.set(key, (allocated.get(key) ?? 0n) + signed(a.amount));
  }
  let unpaid = 0n,
    available = 0n;
  for (const e of entries) {
    if (!e.documentId) delete e.documentId;
    if (!e.legacyDocumentId) delete e.legacyDocumentId;
    if (!e.reversesId) delete e.reversesId;
    e.effectiveAt = new Date(e.effectiveAt).toISOString();
    const amount = signed(e.amount),
      remaining = (amount < 0n ? -amount : amount) - (allocated.get(e.id) ?? 0n);
    if (remaining < 0n) conflict('往来分配超过来源金额');
    e.remaining = formatMoney(remaining);
    if (amount < 0n) available += remaining;
    else unpaid += remaining;
  }
  const balance = {
    id: supplier.id,
    supplierId: supplier.id,
    version: supplier.version,
    net: formatMoney(unpaid - available),
    unpaid: formatMoney(unpaid),
    available: formatMoney(available),
    refundable: formatMoney(available > unpaid ? available - unpaid : 0n),
  };
  return {
    balance,
    entries: onlyUnpaid ? entries.filter((e) => signed(e.amount) > 0n && parseMoney(e.remaining) > 0n) : entries,
    allocations,
  };
}

export async function addEntry(
  writer: Writer,
  supplierId: string,
  kind: Exclude<Entry['kind'], 'opening'>,
  amount: bigint,
  effectiveAt: string,
  options: {
    documentId?: string;
    reversesId?: string;
    note?: string;
  } = {}
) {
  validateTime(effectiveAt);
  // The account row is locked by the caller. Backdating across the opening
  // boundary would book business already included in the approved net balance.
  const prior = await writer.client.query(
    `SELECT 1 FROM supplier_openings WHERE supplier_id=$1 AND effective_at>$2
    UNION ALL SELECT 1 FROM legacy_coverage WHERE cutover_at>$2 LIMIT 1`,
    [supplierId, effectiveAt]
  );
  if (prior.rowCount) conflict('该笔业务早于供应商期初，请核对历史记录');
  const id = randomUUID();
  await writer.client.query(
    `INSERT INTO supplier_entries(id,supplier_id,kind,amount,effective_at,business_date,document_id,reverses_id,note,operation_id)
    VALUES($1,$2,$3,$4,$5,($5::timestamptz AT TIME ZONE 'Asia/Shanghai')::date,$6,$7,$8,$9)`,
    [
      id,
      supplierId,
      kind,
      formatMoney(amount),
      effectiveAt,
      options.documentId ?? null,
      options.reversesId ?? null,
      options.note ?? '',
      writer.operationId,
    ]
  );
  return id;
}

// A backdated allocation can reuse released credit only after the release.
// Otherwise an earlier month could show two matches against the same money.
export async function link(
  writer: Writer,
  supplierId: string,
  source: string,
  target: string,
  amount: bigint,
  at: string,
  releasesId?: string
) {
  if (amount === 0n) return;
  await writer.client.query(
    `INSERT INTO supplier_allocations(id,supplier_id,source_id,target_id,amount,effective_at,releases_id,operation_id)
    VALUES($1,$2,$3,$4,$5,GREATEST($6::timestamptz,(SELECT max(effective_at) FROM supplier_entries WHERE id IN ($3,$4)),
      (SELECT effective_at FROM supplier_allocations WHERE id=$7),
      (SELECT max(effective_at) FROM supplier_allocations WHERE supplier_id=$2 AND amount<0 AND (source_id=$3 OR target_id=$4))
    ),$7,$8)`,
    [randomUUID(), supplierId, source, target, formatMoney(amount), at, releasesId ?? null, writer.operationId]
  );
}

export async function createStatement(writer: Writer, supplierId: string, input: SchemaValue<'SupplierStatementInput'>) {
  const { client } = writer,
    { month } = input;
  const supplier = await getSupplier(client, supplierId, true);
  await lockAccount(client, supplierId, input.expectedVersion);
  const period = (
    await client.query<{ start: Date; end: Date; version: number }>(
      `SELECT
    ($2||'-01')::date::timestamp AT TIME ZONE 'Asia/Shanghai' AS start,
    (($2||'-01')::date+interval '1 month') AT TIME ZONE 'Asia/Shanghai' AS end,
    (COALESCE(max(version),0)+1)::float8 AS version FROM supplier_statements WHERE supplier_id=$1 AND month=$2`,
      [supplierId, month]
    )
  ).rows[0]!;
  if (period.start.getTime() > Date.now()) invalid('不能生成未来期间的对账单');
  const ledger = await readLedger(client, supplierId, false, period.end.toISOString());
  const entries = ledger.entries.filter((e) => Date.parse(e.effectiveAt) >= period.start.getTime());
  const allocations = ledger.allocations.filter((a) => Date.parse(a.effectiveAt) >= period.start.getTime());
  const byId = new Map(ledger.entries.map((e) => [e.id, e]));
  const total = (kind: Entry['kind']) =>
    sum(entries.filter((e) => (e.reversesId ? byId.get(e.reversesId)?.kind : e.kind) === kind).map((e) => signed(e.amount)));
  const opening = signed(ledger.balance.net) - sum(entries.map((e) => signed(e.amount)));
  const statement: SchemaValue<'SupplierStatement'> = {
    id: randomUUID(),
    supplier,
    month,
    version: period.version,
    createdAt: new Date().toISOString(),
    entries,
    allocations,
    opening: formatMoney(opening),
    purchases: formatMoney(total('purchase')),
    returns: formatMoney(-total('return')),
    payments: formatMoney(-total('payment')),
    refunds: formatMoney(total('refund')),
    adjustments: formatMoney(total('opening')),
    closing: ledger.balance.net,
  };
  await client.query(
    'INSERT INTO supplier_statements(id,supplier_id,month,version,snapshot,operation_id) VALUES($1,$2,$3,$4,$5,$6)',
    [statement.id, supplierId, month, statement.version, statement, writer.operationId]
  );
  return statement;
}
export async function listStatements(client: PoolClient, id: string, month?: string) {
  await getSupplier(client, id);
  const result = await client.query(
    'SELECT snapshot FROM supplier_statements WHERE supplier_id=$1 AND ($2::text IS NULL OR month=$2) ORDER BY month DESC,version DESC',
    [id, month ?? null]
  );
  return { items: result.rows.map((r) => r.snapshot) };
}
