import { createHash, randomUUID } from 'node:crypto';
import { parseUnitPrice } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import type { PoolClient } from 'pg';
import { AppError } from '../../lib/errors.js';

type Supplier = SchemaValue<'Supplier'>;
export function conflict(message: string): never {
  throw new AppError('RELATED_RECORD_CONFLICT', 409, message);
}
export function invalid(message: string): never {
  throw new AppError('INVALID_REQUEST', 422, message);
}
export function checkVersion(expectedVersion: number, actualVersion: number): void {
  if (expectedVersion !== actualVersion)
    throw new AppError('VERSION_CONFLICT', 409, '版本已变更，请刷新', { expectedVersion, actualVersion });
}
export function validateTime(instant: string): void {
  if (!(Date.parse(instant) <= Date.now())) invalid('业务时间不能晚于当前时间');
}
const columns = 'id,code,name,contact,phone,address,note,active,version::float8 AS version';
export async function getSupplier(client: PoolClient, id: string, lock = false): Promise<Supplier> {
  const row = (
    await client.query<Supplier>(`SELECT ${columns} FROM suppliers WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id])
  ).rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404, '找不到供应商');
  return row;
}
export async function saveSupplier(
  client: PoolClient,
  data: SchemaValue<'SupplierCreate'> | SchemaValue<'SupplierUpdate'>,
  supplierId?: string
): Promise<Supplier> {
  const id = supplierId ?? randomUUID();
  const previous = supplierId ? await getSupplier(client, id, true) : undefined;
  if (previous && 'expectedVersion' in data) checkVersion(data.expectedVersion, previous.version);
  const s = { contact: '', phone: '', note: '', address: '', active: true, ...previous, ...data };
  if (!s.code?.trim() || !s.name?.trim()) invalid('编码和名称不能为空');
  const args = [id, s.code, s.name, s.contact, s.phone, s.address, s.note, s.active];
  try {
    await client.query(
      previous
        ? 'UPDATE suppliers SET code=$2,name=$3,contact=$4,phone=$5,address=$6,note=$7,active=$8,version=version+1 WHERE id=$1'
        : 'INSERT INTO suppliers(id,code,name,contact,phone,address,note,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      args
    );
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === '23505') conflict('供应商编码已使用');
    throw e;
  }
  return getSupplier(client, id);
}

type Filter = {
  q?: string;
  active?: boolean;
  limit?: number;
  cursor?: string;
  number?: string;
  warehouseId?: string;
  productId?: string;
  supplierId?: string;
  from?: string;
  to?: string;
  status?: string;
};
export async function list(client: PoolClient, kind: 'suppliers' | 'purchases' | 'purchase_returns', filter: Filter) {
  const limit = filter.limit ?? 50;
  const params: unknown[] = [];
  const where = ['TRUE'];
  function bind(value: unknown) {
    params.push(value);
    return '$' + params.length;
  }
  let select = columns,
    sort = 'id';
  if (kind === 'suppliers') {
    if (filter.q) where.push(`concat_ws(' ',code,name,contact,phone,address) ILIKE '%'||${bind(filter.q)}||'%'`);
    if (filter.active !== undefined) where.push('active=' + bind(filter.active));
  } else {
    const time = kind === 'purchases' ? 'received_at' : 'returned_at';
    select = 'snapshot';
    sort = time + ' DESC,id';
    if (filter.number) where.push((kind === 'purchases' ? 'purchase_no' : 'return_no') + '=' + bind(filter.number));
    if (filter.from && filter.to && Date.parse(filter.from) > Date.parse(filter.to)) invalid('日期范围无效');
    if (filter.from) where.push(time + '>=' + bind(filter.from));
    if (filter.to) where.push(time + '<' + bind(filter.to));
    if (filter.supplierId) where.push('supplier_id=' + bind(filter.supplierId));
    if (filter.status) where.push('status=' + bind(filter.status));
    if (filter.productId || filter.warehouseId) {
      const line = {
        ...(filter.productId ? { productId: filter.productId.toLowerCase() } : {}),
        ...(filter.warehouseId ? { warehouseId: filter.warehouseId.toLowerCase() } : {}),
      };
      where.push(`snapshot->'lines' @> ${bind(JSON.stringify([line]))}::jsonb`);
    }
  }
  if (filter.cursor !== undefined && !/^(0|[1-9][0-9]{0,8})$/.test(filter.cursor)) invalid('翻页位置无效');
  const offset = Number(filter.cursor ?? 0);
  const rows = await client.query(
    `SELECT ${select} FROM ${kind} WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ${bind(limit + 1)} OFFSET ${bind(offset)}`,
    params
  );
  return {
    items: rows.rows.slice(0, limit).map((row) => row.snapshot ?? row),
    nextCursor: rows.rows.length > limit ? String(offset + limit) : null,
    asOf: new Date().toISOString(),
  };
}

export async function quote(
  client: PoolClient,
  supplierId: string,
  productId: string,
  unitId: string
): Promise<SchemaValue<'PurchaseQuote'>> {
  const supplier = await getSupplier(client, supplierId);
  if (!supplier.active) conflict('供应商已停用');
  const unit = (
    await client.query<{ cost: string | null; unit_version: string; product_version: string }>(
      `SELECT u.default_receipt_cost::text AS cost,u.version AS unit_version,p.version AS product_version FROM product_units u JOIN products p ON p.id=u.product_id
    WHERE u.id=$1 AND p.id=$2 AND p.active AND u.active`,
      [unitId, productId]
    )
  ).rows[0];
  if (!unit) conflict('商品或单位不可用');
  const args = [supplierId, productId, unitId];
  const current = await client.query<{ price: string }>(
    `SELECT * FROM (
    SELECT l.unit_price::text price,l.id,l.returned_quantity_base,l.returned_amount FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id
    WHERE p.supplier_id=$1 AND l.product_id=$2 AND l.unit_id=$3 AND p.status='confirmed' AND l.unit_price>0
      AND l.quantity_base>l.returned_quantity_base AND (l.amount=0 OR l.amount>l.returned_amount)
    ORDER BY p.received_at DESC FETCH FIRST 1 ROW WITH TIES) q ORDER BY price,id`,
    args
  );
  const prices = current.rowCount
    ? current
    : await client.query<{ price: string }>(
        `WITH history AS (
    SELECT l.unit_price::text price,l.id,l.review_version,d.business_date,d.occurred_at FROM legacy_documents d JOIN verified_legacy_lines l ON l.document_id=d.id
    JOIN product_units u ON u.id=l.unit_id AND u.multiplier_base=l.multiplier_base
    WHERE lower(btrim(d.original_status)) NOT IN ('作废','已作废','取消','已取消','void','voided','canceled','cancelled')
      AND d.supplier_id=$1 AND l.product_id=$2 AND l.unit_id=$3 AND d.kind='purchase' AND l.verified AND l.unit_price>0
      AND l.quantity_base>l.returned_quantity_base AND l.amount>l.returned_amount
    ORDER BY d.business_date DESC FETCH FIRST 1 ROW WITH TIES)
    SELECT price,id,review_version FROM history WHERE occurred_at IS NULL
      OR occurred_at=(SELECT max(occurred_at) FROM history) ORDER BY price,id`,
        args
      );
  const candidates = [...new Set(prices.rows.map((r) => r.price))];
  const defaultCost = unit.cost && parseUnitPrice(unit.cost) > 0n ? unit.cost : null;
  const unitPrice = candidates.length > 1 ? null : (candidates[0] ?? defaultCost);
  const source =
    candidates.length > 1
      ? 'ambiguous'
      : current.rowCount
        ? 'purchase'
        : candidates.length
          ? 'legacy'
          : defaultCost === null
            ? 'manual'
            : 'default';
  // Tie the quote to the actual source lines, even when a later purchase has the same price.
  const priceVersion = createHash('sha256')
    .update(
      JSON.stringify([
        supplier.id,
        supplier.version,
        productId.toLowerCase(),
        unitId.toLowerCase(),
        unit.product_version,
        unit.unit_version,
        source,
        unitPrice,
        prices.rows,
      ])
    )
    .digest('hex');
  return { supplierId, productId, unitId, candidates, unitPrice, source, priceVersion };
}

export async function verifyPurchasePrices(
  client: PoolClient,
  supplierId: string,
  lines: SchemaValue<'PurchaseLineInput'>[]
) {
  const cache = new Map<string, SchemaValue<'PurchaseQuote'>>();
  for (const [index, line] of lines.entries()) {
    if (line.priceOrigin !== 'auto') continue;
    const key = line.productId + ':' + line.unitId;
    let current = cache.get(key);
    if (!current) {
      current = await quote(client, supplierId, line.productId, line.unitId);
      cache.set(key, current);
    }
    if (
      !current.unitPrice ||
      line.priceVersion !== current.priceVersion ||
      parseUnitPrice(line.unitPrice) !== parseUnitPrice(current.unitPrice)
    ) {
      const message = `第 ${index + 1} 行自动进价需要复核，原价 ${line.unitPrice}，当前${current.unitPrice ?? '须人工核价'}`;
      throw new AppError('VERSION_CONFLICT', 409, message, {
        relatedIds: [line.productId, line.unitId],
        fieldErrors: [{ field: `lines.${index}.unitPrice`, code: 'PRICE_CHANGED', message }],
      });
    }
  }
}
