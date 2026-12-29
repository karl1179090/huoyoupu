import type {Pool, PoolClient} from 'pg';
import {AppError} from '../../lib/errors.js';
import type {parseSpreadsheet, SpreadsheetIssue} from './spreadsheet.js';

export type Sql = Pick<Pool | PoolClient, 'query'>;
export type ParsedSpreadsheet = Awaited<ReturnType<typeof parseSpreadsheet>>;
export type ImportKind = Parameters<typeof parseSpreadsheet>[0];
export type ImportFormat = Parameters<typeof parseSpreadsheet>[1];
type ImportStatus = 'pending' | 'committed' | 'failed';

export interface PreparedEntry<Data extends Record<string, unknown> = Record<string, unknown>> {
  sourceRows: number[];
  groupKey?: string;
  originalNumber?: string;
  data: Data;
  issues: SpreadsheetIssue[];
}

export interface EntryError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

interface EntryRow {
  id: string;
  mode: ImportKind;
  ordinal: number;
  source_rows: number[];
  group_key: string | null;
  version: number;
  status: ImportStatus;
  data: Record<string, unknown>;
  issues: SpreadsheetIssue[];
  last_error: EntryError | null;
  product_id: string | null;
  sales_order_id: string | null;
  archived_bill_id: string | null;
  order_version?: number | null;
  order_no?: string | null;
}

export type CommitEntry = Pick<EntryRow, 'id' | 'source_rows' | 'data' | 'issues'>;

export interface BatchRow {
  id: string;
  mode: ImportKind;
  version: number;
  status: ImportStatus;
  issues: SpreadsheetIssue[];
  source: string;
  file_digest: string;
  sheet_name: string;
  file_name: string;
  format: ImportFormat;
  default_warehouse_id: string | null;
  created_at: Date;
  updated_at: Date;
  committed_at: Date | null;
}

export interface PageOptions {
  limit?: number;
  cursor?: string;
}

export function pageLimit(limit = 50): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new AppError('INVALID_REQUEST', 400, '分页数量无效');
  }
  return limit;
}

export function encodePageCursor(scope: string, value: unknown): string {
  return Buffer.from(JSON.stringify([scope, value])).toString('base64url');
}

export function decodePageCursor<T>(scope: string, cursor: string | undefined, validate: (value: unknown) => value is T): T | undefined {
  if (!cursor) return undefined;
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(value) && value.length === 2 && value[0] === scope && validate(value[1])) return value[1];
  } catch {
    // Invalid cursor encoding and mismatched query scopes are indistinguishable to callers.
  }
  throw new AppError('INVALID_REQUEST', 400, '分页游标无效或查询条件已变更');
}

export function groupIssuesByRow(issues: SpreadsheetIssue[]): Map<number, SpreadsheetIssue[]> {
  const byRow = new Map<number, SpreadsheetIssue[]>();
  for (const issue of issues) {
    if (issue.row === undefined) continue;
    const existing = byRow.get(issue.row);
    if (existing) existing.push(issue);
    else byRow.set(issue.row, [issue]);
  }
  return byRow;
}

function projectEntry(row: EntryRow) {
  const resultId = row.product_id ?? row.sales_order_id ?? row.archived_bill_id;
  return {
    id: row.id, ordinal: row.ordinal, sourceRows: row.source_rows, groupKey: row.group_key,
    version: row.version, status: row.status,
    data: row.mode === 'salesOrders' ? row.data.preview as Record<string, unknown> : row.data,
    issues: row.issues, lastError: row.last_error,
    result: resultId ? {id: resultId, ...(row.order_no ? {number: row.order_no, version: row.order_version!} : {})} : null,
  };
}

export async function getImportEntry(sql: Sql, batchId: string, entryId: string, lock = false) {
  const result = await sql.query<EntryRow & {default_warehouse_id: string | null}>(`
    SELECT e.*, b.default_warehouse_id, o.order_no
    FROM import_entries e
    JOIN import_batches b ON b.id = e.batch_id
    LEFT JOIN sales_orders o ON o.id = e.sales_order_id
    WHERE e.batch_id = $1 AND e.id = $2
    ${lock ? 'FOR UPDATE OF e' : ''}
  `, [batchId, entryId]);
  const row = result.rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404, '导入条目不存在');
  return {...projectEntry(row), kind: row.mode, defaultWarehouseId: row.default_warehouse_id, storedData: row.data};
}

export interface Summary {
  total: number;
  pending: number;
  committed: number;
  failed: number;
  blocked: number;
}

export async function getImportBatch(sql: Sql, batchId: string, options: PageOptions = {}) {
  const limit = pageLimit(options.limit);
  const scope = JSON.stringify(['importBatch', batchId]);
  const after = decodePageCursor(scope, options.cursor, (value): value is number => (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
  ));
  const result = await sql.query<BatchRow & {entries: EntryRow[]; summary: Summary}>(`
    SELECT b.*, page.entries, totals.summary
    FROM import_batches b
    CROSS JOIN LATERAL (
      SELECT coalesce(jsonb_agg(page_row ORDER BY page_row.ordinal), '[]'::jsonb) AS entries
      FROM (
        SELECT e.id, e.mode, e.ordinal, e.source_rows, e.group_key, e.version, e.status, e.data,
               e.order_version, e.issues, e.last_error, e.product_id, e.sales_order_id, e.archived_bill_id, o.order_no
        FROM import_entries e LEFT JOIN sales_orders o ON o.id = e.sales_order_id
        WHERE e.batch_id = b.id AND e.ordinal > $2
        ORDER BY e.ordinal
        LIMIT $3
      ) page_row
    ) page
    CROSS JOIN LATERAL (
      SELECT jsonb_build_object(
        'total', count(*),
        'pending', count(*) FILTER (WHERE status = 'pending'),
        'committed', count(*) FILTER (WHERE status = 'committed'),
        'failed', count(*) FILTER (WHERE status = 'failed'),
        'blocked', count(*) FILTER (WHERE issues @> '[{"severity":"error"}]'::jsonb)
      ) AS summary
      FROM import_entries WHERE batch_id = b.id
    ) totals
    WHERE b.id = $1
  `, [batchId, after ?? 0, limit + 1]);
  const row = result.rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404, '导入批次不存在');
  const items = row.entries.slice(0, limit).map(projectEntry);
  return {
    ...batchSummary(row),
    issues: row.issues, summary: row.summary, items,
    nextCursor: row.entries.length > limit ? encodePageCursor(scope, items.at(-1)!.ordinal) : null,
  };
}

function batchSummary(row: BatchRow) {
  return {
    id: row.id, kind: row.mode, status: row.status, version: row.version, source: row.source,
    fileName: row.file_name, fileDigest: row.file_digest, sheetName: row.sheet_name, format: row.format,
    defaultWarehouseId: row.default_warehouse_id, createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(), committedAt: row.committed_at?.toISOString() ?? null,
  };
}

export async function listImportBatches(sql: Sql, options: PageOptions) {
  const limit = pageLimit(options.limit);
  const after = decodePageCursor('batches', options.cursor, (value): value is string =>
    typeof value === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value));
  const {rows} = await sql.query<BatchRow>(`
    SELECT id, mode, status, version, source, file_name, file_digest, sheet_name, format, default_warehouse_id,
           created_at, updated_at, committed_at FROM import_batches
    WHERE $1::uuid IS NULL OR (created_at,id) < (SELECT created_at,id FROM import_batches WHERE id=$1)
    ORDER BY created_at DESC,id DESC LIMIT $2
  `, [after ?? null, limit+1]);
  return {
    items: rows.slice(0,limit).map(batchSummary),
    nextCursor: rows.length > limit ? encodePageCursor('batches', rows[limit-1]!.id) : null,
  };
}
