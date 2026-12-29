import { formatMoney, parseMoney, toBaseQuantity } from '@huoyoupu/money';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { parseSchema, type OperationRequest, type Role, type SchemaValue } from '@huoyoupu/contracts';
import { AppError } from '../../lib/errors.js';
import { appendAudit } from '../../lib/audit.js';
import type { OperationContext } from '../../lib/security.js';

type Sql = Pick<PoolClient, 'query'>;
type Query = NonNullable<OperationRequest<'listLegacyDocuments'>['query']>;
type Head = SchemaValue<'LegacySummaryAdmin'>;
type Line = SchemaValue<'LegacyLineAdmin'>;
const missing = () => new AppError('NOT_FOUND', 404, '历史凭据不存在或不可见');
function headFields(role: Role) {
  return (
    `d.id,d.source,d.kind,d.original_no AS "originalNo",d.business_date::text AS "businessDate",
    to_char(d.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt",
    d.customer_id AS "customerId",d.warehouse_id AS "warehouseId",d.party_name AS "partyName",d.amount` +
    (role === 'admin'
      ? ',d.supplier_id AS "supplierId",d.original_status AS "originalStatus",d.batch_id AS "batchId"'
      : '')
  );
}
function lineFields(role: Role) {
  return (
    `l.id,l.position,l.product_id AS "productId",l.unit_id AS "unitId",l.warehouse_id AS "warehouseId",
    l.product_name AS "productName",l.specification,l.unit_name AS "unitName",l.quantity_text AS "quantityText",
    l.quantity_base::float8 AS "quantityBase",l.multiplier_base::float8 AS "multiplierBase",
    l.unit_price AS "unitPrice",l.amount` +
    (role === 'admin'
      ? `,l.verified,l.returned_quantity_base::float8 AS "returnedQuantityBase",
        l.returned_amount AS "returnedAmount",l.evidence::text AS evidence,l.review_version AS "reviewVersion"`
      : '')
  );
}

export async function listDocuments(sql: Sql, role: Role, query: Query = {}) {
  if (role === 'employee' && ((query.kind && query.kind !== 'sale') || query.supplierId)) {
    throw new AppError('FORBIDDEN', 403, '员工只能查询历史销售单');
  }
  const kind = role === 'employee' ? 'sale' : query.kind;
  if (query.from && query.to && query.from > query.to)
    throw new AppError('INVALID_REQUEST', 400, '起始日期不能晚于结束日期');
  const filters = [
    query.source,
    kind,
    query.originalNo,
    query.from,
    query.to,
    query.partyName,
    query.customerId,
    query.supplierId,
    query.productId,
    query.warehouseId,
  ];
  const scope = createHash('sha256')
    .update(JSON.stringify([role, filters]))
    .digest('hex');
  let key: { date: string; id: string } | undefined;
  if (query.cursor) {
    try {
      const value = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
      if (
        value.scope !== scope ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value.date) ||
        !Number.isFinite(Date.parse(value.date)) ||
        new Date(value.date).toISOString().slice(0, 10) !== value.date
      )
        throw new Error();
      key = { date: value.date, id: parseSchema('Id', value.id) };
    } catch {
      throw new AppError('INVALID_REQUEST', 400, '凭据游标与筛选条件不符');
    }
  }
  const where = `FROM legacy_documents d WHERE ($1::text IS NULL OR d.source=$1)
    AND ($2::text IS NULL OR d.kind=$2) AND ($3::text IS NULL OR strpos(d.original_no,$3)>0)
    AND ($4::date IS NULL OR d.business_date>=$4) AND ($5::date IS NULL OR d.business_date<=$5)
    AND ($6::text IS NULL OR strpos(d.party_name,$6)>0) AND ($7::uuid IS NULL OR d.customer_id=$7)
    AND ($8::uuid IS NULL OR d.supplier_id=$8)
    AND (($9::uuid IS NULL AND ($10::uuid IS NULL OR d.warehouse_id=$10)) OR EXISTS (
       SELECT 1 FROM legacy_lines l WHERE l.document_id=d.id AND ($9 IS NULL OR l.product_id=$9)
       AND ($10 IS NULL OR COALESCE(l.warehouse_id,d.warehouse_id)=$10)))`;
  const totals = (
    await sql.query(
      `SELECT count(*)::int AS total,
    CASE WHEN count(amount)=count(*) AND count(DISTINCT kind)<=1 THEN COALESCE(sum(amount),0.00)::text END AS "totalAmount"
    ${where}`,
      filters
    )
  ).rows[0]!;
  const limit = query.limit ?? 50;
  const { rows } = await sql.query<Head>(
    `SELECT ${headFields(role)} ${where}
    AND ($11::date IS NULL OR (d.business_date,d.id)<($11,$12::uuid))
    ORDER BY d.business_date DESC,d.id DESC LIMIT $13`,
    [...filters, key?.date, key?.id, limit + 1]
  );
  const last = rows[limit - 1];
  return {
    ...totals,
    items: rows.slice(0, limit),
    nextCursor:
      last && rows.length > limit
        ? Buffer.from(JSON.stringify({ scope, date: last.businessDate, id: last.id })).toString('base64url')
        : null,
  };
}

async function settlement(sql: Sql, id: string) {
  const item = (
    await sql.query<{ id: string; outstanding: string }>(
      `
    SELECT i.id,i.outstanding::text FROM customer_opening_state i WHERE i.legacy_document_id=$1
    UNION ALL SELECT i.id,greatest(0.00,i.amount-COALESCE((SELECT sum(a.amount)
      FROM supplier_allocations a WHERE a.target_id=i.id),0))::text
      FROM supplier_entries i WHERE i.legacy_document_id=$1`,
      [id]
    )
  ).rows[0];
  const allocations = item
    ? (
        await sql.query(
          `
    SELECT id,kind,amount,source_ledger_entry_id AS "sourceId",recorded_at AS "recordedAt"
      FROM settlement_allocations WHERE target_opening_item_id=$1
    UNION ALL SELECT id,CASE WHEN releases_id IS NULL THEN 'allocate' ELSE 'release' END,
      abs(amount),source_id,recorded_at FROM supplier_allocations WHERE target_id=$1
    ORDER BY "recordedAt",id`,
          [item.id]
        )
      ).rows.map((a) => ({ ...a, recordedAt: a.recordedAt.toISOString() }))
    : [];
  const returns = (
    await sql.query<SchemaValue<'LegacyDocumentAdmin'>['returns'][number]>(
      `SELECT r.id,l.id AS "lineId",r.amount,r.quantity_base::float8 AS "quantityBase"
    FROM independent_returns r JOIN legacy_lines l ON l.id=r.legacy_line_id
    WHERE l.document_id=$1 ORDER BY r.recorded_at,r.id`,
      [id]
    )
  ).rows;
  const links = (
    await sql.query(
      `SELECT d.id,d.kind,d.original_no AS "originalNo",a.verified
    FROM legacy_document_links a JOIN legacy_documents d
    ON d.id=CASE WHEN a.document_id=$1 THEN a.related_id ELSE a.document_id END
    WHERE a.document_id=$1 OR a.related_id=$1 ORDER BY d.business_date,d.id`,
      [id]
    )
  ).rows;
  return { openingItemId: item?.id ?? null, outstanding: item?.outstanding ?? null, allocations, returns, links };
}

export async function document(sql: Sql, id: string, role: Role) {
  const admin = role === 'admin';
  const head = (
    await sql.query<Head>(
      `SELECT ${headFields(role)} ${admin ? ',d.evidence::text AS evidence' : ''}
    FROM legacy_documents d WHERE d.id=$1 ${admin ? '' : "AND d.kind='sale'"}`,
      [id]
    )
  ).rows[0];
  if (!head) throw missing();
  const { rows: lines } = await sql.query<Line>(
    `SELECT ${lineFields(role)}
    FROM ${admin ? 'verified_legacy_lines' : 'legacy_lines'} l WHERE l.document_id=$1 ORDER BY l.position`,
    [id]
  );
  if (!admin) return { ...head, lines };
  const state = await settlement(sql, id);
  if (head.kind === 'sale' && head.customerId) {
    // Use the same repeatable-read snapshot as the evidence on this page. Review
    // versions alone cannot detect an intervening return on the same old line.
    const totals = new Map<string, {count: number; units: number; cents: bigint}>();
    for (const event of state.returns) {
      const value = totals.get(event.lineId) ?? {count: 0, units: 0, cents: 0n};
      value.count++;
      value.units += event.quantityBase;
      value.cents += parseMoney(event.amount);
      totals.set(event.lineId, value);
    }
    for (const line of lines) {
      if (!line.verified || !line.unitId || !line.productId || !line.quantityBase || line.quantityBase <= 0 ||
          line.unitPrice === null || !line.amount || line.amount.startsWith('-')) continue;
      const current = totals.get(line.id);
      const cents = parseMoney(line.amount) - parseMoney(line.returnedAmount) - (current?.cents ?? 0n);
      const units = line.quantityBase - line.returnedQuantityBase - (current?.units ?? 0);
      line.returnState = {
        expectedVersion: 1 + line.reviewVersion + (current?.count ?? 0),
        returnableQuantityBase: cents > 0n ? Math.max(0, units) : 0,
        returnableAmount: formatMoney(units > 0 && cents > 0n ? cents : 0n),
      };
    }
  }
  return { ...head, lines, ...state };
}

export async function copyInput(sql: Sql, id: string) {
  const head = (
    await sql.query<Head & { active: boolean; hasAddress: boolean }>(
      `SELECT ${headFields('admin')},
      EXISTS(SELECT 1 FROM customer_addresses a WHERE a.customer_id=d.customer_id AND a.active AND a.is_default) AS "hasAddress",
      CASE WHEN d.kind='sale' THEN c.active ELSE s.active END AS active
    FROM legacy_documents d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN suppliers s ON s.id=d.supplier_id
    WHERE d.id=$1 AND d.kind IN ('sale','purchase')`,
      [id]
    )
  ).rows[0];
  if (!head) throw missing();
  const { rows } = await sql.query<
    Line & { productActive: boolean; unitActive: boolean; warehouseActive: boolean }
  >(
    `
    SELECT ${lineFields('admin')},p.active AS "productActive",
      (u.active AND u.multiplier_base=l.multiplier_base) AS "unitActive",w.active AS "warehouseActive"
    FROM verified_legacy_lines l LEFT JOIN products p ON p.id=l.product_id
    LEFT JOIN product_units u ON u.id=l.unit_id LEFT JOIN warehouses w ON w.id=l.warehouse_id
    WHERE l.document_id=$1 ORDER BY l.position`,
    [id]
  );
  const issues: string[] = [];
  if (!head.active) issues.push('往来方未映射或已停用');
  if (head.kind === 'sale' && !head.hasAddress) issues.push('请重新选择配送地址或填写配送资料');
  if (!rows.length) issues.push('缺少商品明细');
  const lines = rows.map((l) => {
    const issues: string[] = [];
    if (!l.productActive) issues.push('商品未映射或已停用');
    let usableUnit = false;
    if (l.verified && l.unitActive && l.multiplierBase) {
      try {
        usableUnit = Number(toBaseQuantity(l.quantityText, l.multiplierBase)) === l.quantityBase;
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
      }
    }
    if (!usableUnit) issues.push('单位、倍率或数量需复核');
    if (!l.warehouseActive) issues.push('仓库未映射或已停用');
    if (l.unitPrice === null) issues.push('缺少单价');
    return {
      sourceLineId: l.id,
      productId: l.productActive ? l.productId : null,
      unitId: usableUnit ? l.unitId : null,
      warehouseId: l.warehouseActive ? l.warehouseId : null,
      quantity: l.quantityText,
      unitPrice: l.unitPrice,
      issues,
    };
  });
  return {
    kind: head.kind,
    customerId: head.active ? head.customerId : null,
    supplierId: head.active ? head.supplierId : null,
    warehouseId: lines[0]?.warehouseId ?? null,
    lines,
    issues,
  };
}

export async function reviewLine(
  context: OperationContext,
  documentId: string,
  lineId: string,
  input: SchemaValue<'LegacyReviewInput'>
) {
  const { client } = context;
  const row = (
    await client.query(
      `SELECT l.id FROM legacy_lines l JOIN legacy_documents d ON d.id=l.document_id
    WHERE l.document_id=$1 AND l.id=$2 AND d.kind IN ('sale','purchase') FOR UPDATE OF l`,
      [documentId, lineId]
    )
  ).rows[0];
  if (!row) throw missing();
  const current = (
    await client.query(
      `SELECT l.review_version,
    (l.unit_id IS NOT NULL AND l.quantity_base>0 AND l.multiplier_base IS NOT NULL
      AND l.quantity_base >= $2::bigint+COALESCE(sum(r.quantity_base),0)
      AND l.amount >= $3::numeric+COALESCE(sum(r.amount),0)) AS valid
    FROM verified_legacy_lines l LEFT JOIN independent_returns r ON r.legacy_line_id=l.id
    WHERE l.id=$1 GROUP BY l.review_version,l.unit_id,l.quantity_base,l.multiplier_base,l.amount`,
      [lineId, input.returnedQuantityBase, input.returnedAmount]
    )
  ).rows[0]!;
  if (input.expectedVersion !== current.review_version)
    throw new AppError('VERSION_CONFLICT', 409, '该行核实记录已更新');
  if (!current.valid || !input.reason.trim())
    throw new AppError('INVALID_REQUEST', 422, '映射不完整、退货超额或缺少核实依据');
  const version = input.expectedVersion + 1;
  await client.query(
    `INSERT INTO legacy_line_reviews
    (line_id,version,verified,returned_quantity_base,returned_amount,reason,actor_id,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      lineId,
      version,
      input.verified,
      input.returnedQuantityBase,
      input.returnedAmount,
      input.reason,
      context.actor.id,
      context.operationId,
    ]
  );
  await appendAudit(context, {
    entityType: 'legacy_line_review',
    entityId: lineId,
    newVersion: version,
    after: input,
  });
  return (
    await client.query<Line>(`SELECT ${lineFields('admin')} FROM verified_legacy_lines l WHERE l.id=$1`, [lineId])
  ).rows[0]!;
}
