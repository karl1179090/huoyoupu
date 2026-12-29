import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

export interface LegacyImport {
  id?: string;
  source: string;
  kind:
    | 'sale'
    | 'purchase'
    | 'sale_return'
    | 'purchase_return'
    | 'receipt'
    | 'payment'
    | 'other_in'
    | 'other_out'
    | 'assembly'
    | 'transfer'
    | 'adjustment'
    | 'stock'
    | 'customer_balance'
    | 'supplier_balance';
  originalNo: string;
  businessDate: string;
  occurredAt?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
  warehouseId?: string | null;
  partyName?: string;
  amount?: string | null;
  originalStatus?: string;
  evidence?: object;
  batchId?: string | null;
  lines?: {
    id?: string;
    position?: number;
    productId?: string | null;
    unitId?: string | null;
    warehouseId?: string | null;
    productName?: string;
    specification?: string;
    unitName?: string;
    quantityText?: string;
    quantityBase?: number | null;
    multiplierBase?: number | null;
    unitPrice?: string | null;
    amount?: string | null;
    verified?: boolean;
    returnedQuantityBase?: number;
    returnedAmount?: string;
    evidence?: object;
  }[];
}

function decimal(value: string | null | undefined, scale = 2) {
  if (value == null) return null;
  if (!/^-?[0-9]+(?:\.[0-9]+)?$/.test(value) || (value.split('.')[1]?.length ?? 0) > scale) {
    throw new RangeError('历史金额或单价格式、精度无效');
  }
  return value;
}

/** The caller owns the transaction, approval, source deduplication and cutover boundary. */
export async function importLegacyDocument(client: PoolClient, input: LegacyImport): Promise<string> {
  const id = input.id ?? randomUUID();
  const lines = (input.lines ?? []).map((line, index) => ({
    id: line.id ?? randomUUID(),
    position: line.position ?? index + 1,
    product_id: line.productId,
    unit_id: line.unitId,
    warehouse_id: line.warehouseId ?? input.warehouseId,
    product_name: line.productName ?? '',
    specification: line.specification ?? '',
    unit_name: line.unitName ?? '',
    quantity_text: line.quantityText ?? '',
    quantity_base: line.quantityBase,
    multiplier_base: line.multiplierBase,
    unit_price: decimal(line.unitPrice, 6),
    amount: decimal(line.amount),
    verified: line.verified ?? false,
    returned_quantity_base: line.returnedQuantityBase ?? 0,
    returned_amount: decimal(line.returnedAmount) ?? '0',
    evidence: line.evidence ?? {},
  }));
  await client.query(
    `INSERT INTO legacy_documents
    (id,batch_id,source,kind,original_no,business_date,occurred_at,customer_id,supplier_id,warehouse_id,
     party_name,amount,original_status,evidence)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      id,
      input.batchId,
      input.source,
      input.kind,
      input.originalNo,
      input.businessDate,
      input.occurredAt,
      input.customerId,
      input.supplierId,
      input.warehouseId,
      input.partyName ?? '',
      decimal(input.amount),
      input.originalStatus ?? '',
      input.evidence ?? {},
    ]
  );
  if (lines.length)
    await client.query(
      `INSERT INTO legacy_lines
    (document_id,id,position,product_id,unit_id,warehouse_id,product_name,specification,unit_name,quantity_text,
     quantity_base,multiplier_base,unit_price,amount,verified,returned_quantity_base,returned_amount,evidence)
    SELECT $1, r.* FROM jsonb_to_recordset($2::jsonb) AS r(
      id uuid,position integer,product_id uuid,unit_id uuid,warehouse_id uuid,product_name text,specification text,
      unit_name text,quantity_text text,quantity_base bigint,multiplier_base bigint,unit_price numeric,amount numeric,
      verified boolean,returned_quantity_base bigint,returned_amount numeric,evidence jsonb)`,
      [id, JSON.stringify(lines)]
    );
  return id;
}

export async function recordLegacyCoverage(
  client: PoolClient,
  input: {
    source: string;
    batchId: string;
    coveredFrom: string;
    coveredUntil: string;
    cutoverAt: string;
  }
) {
  await client.query(
    `INSERT INTO legacy_coverage(source,batch_id,covered_from,covered_until,cutover_at)
    VALUES($1,$2,$3,$4,$5)`,
    [input.source, input.batchId, input.coveredFrom, input.coveredUntil, input.cutoverAt]
  );
}

/** A shared number is never enough to establish a receipt, refund or return relationship. */
export async function linkLegacyDocuments(
  client: PoolClient,
  input: {
    documentId: string;
    relatedId: string;
    verified: boolean;
    reason: string;
  }
) {
  await client.query(
    `INSERT INTO legacy_document_links(document_id,related_id,verified,reason)
    VALUES($1,$2,$3,$4)`,
    [input.documentId, input.relatedId, input.verified, input.reason]
  );
}
