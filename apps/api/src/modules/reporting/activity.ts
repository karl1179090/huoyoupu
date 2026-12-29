import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { historicalRows, type Coverage, type HistoryRow } from './history.js';
import type { NormalizedReport } from './query.js';
import { assertBound, iso, source, type SourceSet, type Sql } from './sources.js';

type Movement = SchemaValue<'InventoryMovementRow'>;
type Payment = SchemaValue<'SupplierCashFlowRow'>;

function chronological(a: Movement | Payment, b: Movement | Payment) {
  // Stable sorting retains the database's microsecond and line order within a millisecond.
  return a.at.localeCompare(b.at);
}

// The old sales and purchase sheets use commercial signs. Transfer/assembly/adjustment
// rows already carry their own per-warehouse movement sign when the mapping is verified.
function historicalDelta(row: HistoryRow): number | null {
  if (row.quantity === null) return null;
  switch (row.kind) {
    case 'sale':
    case 'purchase_return':
    case 'other_out':
      return -Math.abs(row.quantity);
    case 'purchase':
    case 'sale_return':
    case 'other_in':
      return Math.abs(row.quantity);
    case 'transfer':
    case 'assembly':
    case 'adjustment':
      return row.warehouse_id ? row.quantity : null;
    default:
      return null;
  }
}

export async function movementSources(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  coverage: Coverage
): Promise<SourceSet<Movement>> {
  const period = n.currentPeriod!;
  const filters = n.query.filters;
  // Stock takes effect when movement is recorded. Later issues from an opening batch still count.
  const { rows } = await sql.query<Omit<Movement, 'at' | 'origin'> & { at: Date }>(
    `
    SELECT m.id AS "eventId",m.recorded_at AS at,m.source_kind AS kind,
      m.product_id AS "productId",p.name AS "productName",m.warehouse_id AS "warehouseId",
      m.batch_id AS "batchId",m.quantity_delta_base::float8 AS "quantityDeltaBase",m.cost_delta_amount AS "costDelta"
    FROM stock_movements m JOIN products p ON p.id=m.product_id
    WHERE m.recorded_at >= $1 AND m.recorded_at < $2 AND m.source_kind <> 'opening_receipt'
      AND ($3::uuid[] IS NULL OR m.product_id = ANY($3))
      AND ($4::uuid[] IS NULL OR m.warehouse_id = ANY($4))
      AND ($5::uuid[] IS NULL OR m.batch_id = ANY($5))
    ORDER BY m.recorded_at,m.id LIMIT $6`,
    [period.start, period.end, filters?.productIds, filters?.warehouseIds, filters?.batchIds, max + 1]
  );
  assertBound(rows.length, max);
  const set: SourceSet<Movement> = {
    rows: rows.map((row) => parseSchema('InventoryMovementRow', { ...row, origin: 'current', at: iso(row.at) })),
    sources: rows.map((row) =>
      source(
        'stock_movement',
        row.eventId,
        row.at,
        null,
        `/api/v1/inventory/movements?batchId=${row.batchId}#${row.eventId}`
      )
    ),
  };
  // Only current stock movements have a physical batch ID.
  if (filters?.batchIds) return set;
  const history = await historicalRows(
    sql,
    n,
    [
      'sale',
      'sale_return',
      'purchase',
      'purchase_return',
      'other_in',
      'other_out',
      'assembly',
      'transfer',
      'adjustment',
    ],
    max - rows.length,
    coverage,
    set.sources
  );
  for (const row of history) {
    const quantityDeltaBase = historicalDelta(row);
    if (quantityDeltaBase === null) coverage.unconvertedLines++;
    // Historical trade amounts cannot establish stock costs.
    coverage.missingCosts++;
    set.rows.push(
      parseSchema('InventoryMovementRow', {
        origin: 'legacy',
        ...(row.day_end ? { businessDate: row.business_date } : {}),
        eventId: row.id,
        kind: row.kind,
        at: iso(row.at),
        productId: row.product_id,
        productName: row.product_name ?? '',
        warehouseId: row.warehouse_id,
        batchId: null,
        quantityDeltaBase,
        costDelta: null,
      })
    );
  }
  set.rows.sort(chronological);
  return set;
}

export async function supplierCashSources(
  sql: Sql,
  n: NormalizedReport,
  max: number,
  coverage: Coverage
): Promise<SourceSet<Payment>> {
  const period = n.currentPeriod!;
  // Preserve both the original and the later reversal, even in separate periods.
  // Payment reduces payables, whereas the cash-flow report displays positive magnitudes.
  const { rows } = await sql.query<Omit<Payment, 'at' | 'origin'> & { at: Date; recorded_at: Date }>(
    `
    SELECT e.id AS "eventId",e.supplier_id AS "supplierId",s.name AS "supplierName",
      e.effective_at AS at,e.recorded_at,abs(e.amount)::text AS amount,
      CASE WHEN e.kind='reversal' THEN original.kind || '_reversal' ELSE e.kind END AS kind
    FROM supplier_entries e JOIN suppliers s ON s.id=e.supplier_id
    LEFT JOIN supplier_entries original ON original.id=e.reverses_id AND original.supplier_id=e.supplier_id
    WHERE e.effective_at >= $1 AND e.effective_at < $2
      AND (e.kind IN ('payment','refund') OR (e.kind='reversal' AND original.kind IN ('payment','refund')))
      AND ($3::uuid[] IS NULL OR e.supplier_id = ANY($3))
    ORDER BY e.effective_at,e.id LIMIT $4`,
    [period.start, period.end, n.query.filters?.supplierIds, max + 1]
  );
  assertBound(rows.length, max);
  const set: SourceSet<Payment> = {
    rows: rows.map(({ recorded_at, ...row }) =>
      parseSchema('SupplierCashFlowRow', { ...row, origin: 'current', at: iso(row.at) })
    ),
    sources: rows.map((row) =>
      source(
        'supplier_entry',
        row.eventId,
        row.recorded_at,
        null,
        `/api/v1/suppliers/${row.supplierId}/ledger#${row.eventId}`
      )
    ),
  };
  const history = await historicalRows(sql, n, ['payment'], max - rows.length, coverage, set.sources);
  for (const row of history) {
    if (row.amount === null || !row.party_id) {
      coverage.missingAmounts++;
      continue;
    }
    if (row.amount === '0.00') continue;
    set.rows.push(
      parseSchema('SupplierCashFlowRow', {
        origin: 'legacy',
        ...(row.day_end ? { businessDate: row.business_date } : {}),
        eventId: row.id,
        at: iso(row.at),
        supplierId: row.party_id,
        supplierName: row.party_name,
        kind: row.amount.startsWith('-') ? 'refund' : 'payment',
        amount: row.amount.replace(/^-/, ''),
      })
    );
  }
  set.rows.sort(chronological);
  return set;
}
