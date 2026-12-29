import {createHash, randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {AppError} from '../../lib/errors.js';
import {createArchivedBill, prepareArchiveEntries, type ArchiveData} from './archives.js';
import {checkProductConflicts, createImportedProduct, prepareProductEntries, ProductImportConflict, type ProductData} from './products.js';
import type {StoredSalesData} from './sales-review.js';
import {prepareSalesEntries} from './sales-import.js';
import type {SpreadsheetIssue} from './spreadsheet.js';
import {
  getImportBatch, groupIssuesByRow,
  type BatchRow, type CommitEntry, type ImportFormat, type ImportKind, type ParsedSpreadsheet, type PreparedEntry,
} from './storage.js';

export {getImportBatch};

interface ImportFileOptions {
  source: string;
  fileDigest: string;
  fileName: string;
  format: ImportFormat;
  defaultWarehouseId?: string;
}

export async function precheckImport(client: PoolClient, actorUserId: string, kind: ImportKind, parsed: ParsedSpreadsheet, file: ImportFileOptions) {
  if (!file.fileName.trim()) throw new AppError('INVALID_REQUEST', 400, '文件名不能为空');
  if (kind !== 'salesOrders' && file.defaultWarehouseId !== undefined) {
    throw new AppError('INVALID_REQUEST', 400, '只有参与计算的订单导入可以指定默认仓库');
  }
  const {source, fileDigest} = file;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify([kind, source, fileDigest])]);
  const existing = await client.query<{id: string}>(`
    SELECT b.id FROM import_batches b WHERE b.mode=$1 AND b.source=$2 AND b.file_digest=$3
      AND b.default_warehouse_id IS NOT DISTINCT FROM $4::uuid
      AND (b.status='committed' OR (b.mode='salesOrders' AND EXISTS (
        SELECT 1 FROM import_entries e WHERE e.batch_id=b.id AND e.status='committed'
      )))
    ORDER BY (b.status='committed') DESC,b.created_at DESC LIMIT 1
  `, [kind, source, fileDigest, file.defaultWarehouseId ?? null]);
  if (existing.rows[0]) return getImportBatch(client, existing.rows[0].id);
  let entries: PreparedEntry[];
  switch (kind) {
    case 'products': entries = await prepareProductEntries(client, parsed); break;
    case 'archivedBills': entries = prepareArchiveEntries(parsed); break;
    case 'salesOrders': entries = await prepareSalesEntries(client, parsed, file.defaultWarehouseId); break;
  }
  const sourceRows = new Set(entries.flatMap(entry => entry.sourceRows));
  const issues = parsed.issues.filter(issue => issue.row === undefined || !sourceRows.has(issue.row));
  if (!entries.length && !issues.some(issue => issue.severity === 'error')) {
    issues.push({code: 'EMPTY_IMPORT', message: '文件中没有可导入的数据行', severity: 'error'});
  }
  const id = randomUUID();
  await client.query(`
    INSERT INTO import_batches (id, mode, actor_user_id, issues, file_name, format, default_warehouse_id, source, file_digest, sheet_name)
    VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10)
  `, [id, kind, actorUserId, JSON.stringify(issues), file.fileName, file.format, file.defaultWarehouseId ?? null,
    source, fileDigest, parsed.sheetName ?? file.format]);
  if (entries.length) {
    const raw = new Map(parsed.rows.map(row => [row.row, row.rawValues]));
    const rows = entries.map((entry, index) => {
      const original = kind === 'archivedBills' ? (entry.data as ArchiveData).originalNumber?.trim() : entry.originalNumber?.trim();
      const identity = original ? ['original', original] : [fileDigest, entry.groupKey ?? index];
      const sourceKey = createHash('sha256').update(JSON.stringify([kind, source, ...identity])).digest('hex');
      return {id: randomUUID(), ordinal: index+1, sourceKey, rawRows: entry.sourceRows.map(row => raw.get(row)), ...entry};
    });
    const matches = await client.query<{source_key: string; batch_id: string; id: string}>(`
      SELECT source_key, batch_id, id FROM import_entries WHERE source_key=ANY($1::text[]) AND status='committed'
    `, [rows.map(row=>row.sourceKey)]);
    const prior = new Map(matches.rows.map(row=>[row.source_key,row]));
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.sourceKey, (counts.get(row.sourceKey) ?? 0)+1);
    for (const row of rows) {
      const match = prior.get(row.sourceKey);
      if (!match && counts.get(row.sourceKey) === 1) continue;
      const issue: SpreadsheetIssue = {
        row: row.sourceRows[0]!, column: kind === 'archivedBills' || row.originalNumber ? '原单号' : '表内订单编号',
        severity: 'error', code: 'DUPLICATE_SOURCE',
        message: match ? `来源已提交，请核对批次 ${match.batch_id} 条目 ${match.id}` : '文件内同一原单号不能重复入账',
      };
      row.issues.push(issue);
      // Edits must not clear a blocking source match.
      if (kind === 'salesOrders') (row.data as unknown as StoredSalesData).sourceIssues.push(issue);
    }
    await client.query(`
      INSERT INTO import_entries (id, batch_id, mode, ordinal, source_rows, group_key, source_key, raw_rows, data, issues)
      SELECT id, $1, $2, ordinal, "sourceRows", "groupKey", "sourceKey", "rawRows", data, issues
      FROM jsonb_to_recordset($3::jsonb) AS entry (
        id uuid, ordinal integer, "sourceRows" integer[], "groupKey" text, "sourceKey" text, "rawRows" jsonb, data jsonb, issues jsonb
      )
    `, [id, kind, JSON.stringify(rows)]);
  }
  return getImportBatch(client, id);
}

async function failBatch(client: PoolClient, batchId: string, entries: CommitEntry[], code: string, message: string, status: number, issues: SpreadsheetIssue[]) {
  const byRow = groupIssuesByRow(issues);
  const errors = entries.map(entry => {
    const entryIssues = entry.source_rows.flatMap(row => byRow.get(row) ?? []);
    return {id: entry.id, error: {code, message, ...(entryIssues.length ? {details: {issues: entryIssues}} : {})}};
  });
  await client.query(`
    UPDATE import_entries e
    SET status = 'failed', last_error = results.error, version = e.version + 1, updated_at = clock_timestamp()
    FROM jsonb_to_recordset($1::jsonb) AS results(id uuid, error jsonb)
    WHERE e.id = results.id
  `, [JSON.stringify(errors)]);
  await client.query(`
    UPDATE import_batches SET status = 'failed', version = version + 1, updated_at = clock_timestamp() WHERE id = $1
  `, [batchId]);
  const error = new AppError(code, status, message, {batchId, issues});
  return {batch: await getImportBatch(client, batchId), error};
}

export async function commitImportBatch(client: PoolClient, batchId: string, expectedVersion: number) {
  const batchResult = await client.query<BatchRow>('SELECT * FROM import_batches WHERE id = $1 FOR UPDATE', [batchId]);
  const batch = batchResult.rows[0];
  if (!batch) throw new AppError('NOT_FOUND', 404, '导入批次不存在');
  if (batch.mode === 'salesOrders') throw new AppError('INVALID_REQUEST', 400, '参与计算的订单需要逐单确认');
  if (batch.status === 'committed') return {batch: await getImportBatch(client, batchId), error: null};
  if (batch.version !== expectedVersion) {
    throw new AppError('VERSION_CONFLICT', 409, '导入批次已变化，请刷新', {expectedVersion, actualVersion: batch.version});
  }
  const {rows: entries} = await client.query<CommitEntry>(`
    SELECT id, source_rows, data, issues FROM import_entries WHERE batch_id = $1 ORDER BY ordinal
  `, [batchId]);
  const unresolved = [...batch.issues, ...entries.flatMap(entry => entry.issues)].filter(issue => issue.severity === 'error');
  if (unresolved.length) return failBatch(client, batchId, entries, 'IMPORT_BLOCKED', '导入批次有待修正的问题', 422, unresolved);

  const products = batch.mode === 'products'
    ? entries.map(entry => ({sourceRow: entry.source_rows[0]!, data: entry.data as ProductData}))
    : [];
  const conflicts = await checkProductConflicts(client, products);
  if (conflicts.length) return failBatch(client, batchId, entries, 'IMPORT_CONFLICT', '商品目录已变化，整批未写入', 409, conflicts);

  await client.query('SAVEPOINT transfer_batch_write');
  try {
    const results: {id: string; resultId: string; data: Record<string, unknown>}[] = [];
    for (const [index, entry] of entries.entries()) {
      const resultId = batch.mode === 'products'
        ? await createImportedProduct(client, products[index]!)
        : await createArchivedBill(client, batchId, entry.data as ArchiveData);
      results.push({id: entry.id, resultId, data: entry.data});
    }
    const resultColumn = batch.mode === 'products' ? 'product_id' : 'archived_bill_id';
    await client.query(`
      UPDATE import_entries e
      SET status = 'committed', ${resultColumn} = results."resultId", data = results.data, last_error = NULL,
          version = e.version + 1, committed_at = statement_timestamp(), updated_at = statement_timestamp()
      FROM jsonb_to_recordset($1::jsonb) AS results(id uuid, "resultId" uuid, data jsonb)
      WHERE e.id = results.id
    `, [JSON.stringify(results)]);
    await client.query(`
      UPDATE import_batches
      SET status = 'committed', version = version + 1, committed_at = statement_timestamp(), updated_at = statement_timestamp()
      WHERE id = $1
    `, [batchId]);
    await client.query('RELEASE SAVEPOINT transfer_batch_write');
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT transfer_batch_write');
    await client.query('RELEASE SAVEPOINT transfer_batch_write');
    if (error && typeof error === 'object' && 'constraint' in error && error.constraint === 'import_source_committed') {
      return failBatch(client, batchId, entries, 'IMPORT_CONFLICT', '已有并发批次提交该来源，请重新预检', 409, []);
    }
    if (error instanceof ProductImportConflict) {
      return failBatch(client, batchId, entries, error.code, error.message, error.status, [error.issue]);
    }
    throw error;
  }
  return {batch: await getImportBatch(client, batchId), error: null};
}
