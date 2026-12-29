import {parseMoney} from '@huoyoupu/money';
import {randomUUID} from 'node:crypto';
import {validateSchema} from '@huoyoupu/contracts';
import type {PoolClient} from 'pg';
import {AppError} from '../../lib/errors.js';
import {spreadsheetColumn, type SpreadsheetIssue} from './spreadsheet.js';
import {
  decodePageCursor, encodePageCursor, groupIssuesByRow, pageLimit,
  type PageOptions, type ParsedSpreadsheet, type PreparedEntry, type Sql,
} from './storage.js';

const headerFields = ['originalNumber', 'customerName', 'billDate', 'totalAmount', 'remark'] as const;
const requiredHeaderFields = ['customerName', 'billDate', 'totalAmount'] as const;
const lineFields = ['productName', 'unit', 'quantity', 'unitPrice', 'lineAmount'] as const;
type HeaderField = typeof headerFields[number];
type LineField = typeof lineFields[number];
type ArchiveLineData = Partial<Record<LineField, string>> & {sourceRow: number};
export type ArchiveData = Partial<Record<HeaderField, string>> & {lines: ArchiveLineData[]};

function archiveIssue(row: number, field: HeaderField, code: string, message: string): SpreadsheetIssue {
  return {row, column: spreadsheetColumn('archivedBills', field), code, message, severity: 'error'};
}

export function prepareArchiveEntries(parsed: ParsedSpreadsheet): PreparedEntry<ArchiveData>[] {
  const rowIssues = groupIssuesByRow(parsed.issues);
  const groups = new Map<string | number, ParsedSpreadsheet['rows']>();
  for (const row of parsed.rows) {
    const key = row.values.orderKey ?? row.row;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups, ([key, rows]) => {
    const data: ArchiveData = {lines: []};
    const issues = rows.flatMap(({row}) => rowIssues.get(row) ?? []);
    for (const field of headerFields) {
      const populated = rows.flatMap(({row, values}) => {
        const value = values[field];
        return value === undefined ? [] : [{row, value}];
      });
      if (!populated.length) continue;
      data[field] = populated[0]!.value;
      if (new Set(populated.map(cell => cell.value)).size > 1) {
        issues.push(...populated.map(cell => archiveIssue(cell.row, field, 'ARCHIVE_HEADER_CONFLICT', '同一账单的此列填写了不同的值')));
      }
    }
    for (const field of requiredHeaderFields) {
      if (data[field] === undefined && !issues.some(issue => issue.severity === 'error' && issue.column === spreadsheetColumn('archivedBills', field))) {
        issues.push(archiveIssue(rows[0]!.row, field, 'REQUIRED_VALUE', '同一账单至少有一行须填写此项'));
      }
    }
    for (const {row, values} of rows) {
      const line: ArchiveLineData = {sourceRow: row};
      for (const field of lineFields) if (values[field] !== undefined) line[field] = values[field];
      if (lineFields.some(field => line[field] !== undefined)) data.lines.push(line);
    }
    if (data.totalAmount && data.lines.length && data.lines.every(line=>line.lineAmount !== undefined)) {
      const sum = data.lines.reduce((amount,line)=>amount+parseMoney(line.lineAmount!),0n);
      if (sum !== parseMoney(data.totalAmount)) issues.push({
        ...archiveIssue(rows[0]!.row,'totalAmount','ARCHIVE_TOTAL_MISMATCH','明细合计与原总金额不符，请核对。留档保留原总额'),
        severity: 'warning',
      });
    }
    return {sourceRows: rows.map(({row}) => row), ...(typeof key === 'string' ? {groupKey: key} : {}), data, issues};
  });
}

export async function createArchivedBill(client: PoolClient, batchId: string, data: ArchiveData): Promise<string> {
  const id = randomUUID();
  await client.query(`
    INSERT INTO archived_bills (id, batch_id, original_number, customer_name, bill_date, total_amount, remark)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [id, batchId, data.originalNumber ?? null, data.customerName, data.billDate, data.totalAmount, data.remark ?? null]);
  if (data.lines.length) {
    const lines = data.lines.map(line => ({id: randomUUID(), ...line}));
    await client.query(`
      INSERT INTO archived_bill_lines (id, archived_bill_id, source_row, product_name, unit, quantity, unit_price, line_amount)
      SELECT id, $1, "sourceRow", "productName", unit, quantity, "unitPrice", "lineAmount"
      FROM jsonb_to_recordset($2::jsonb) AS line (
        id uuid, "sourceRow" integer, "productName" text, unit text, quantity numeric, "unitPrice" numeric, "lineAmount" numeric
      )
    `, [id, JSON.stringify(lines)]);
  }
  return id;
}

interface ArchivedBillRow {
  id: string;
  batch_id: string;
  original_number: string | null;
  customer_name: string;
  bill_date: string;
  total_amount: string;
  remark: string | null;
  created_at: Date;
  has_lines: boolean;
}

const summaryColumns = `b.id, b.batch_id, b.original_number, b.customer_name,
  to_char(b.bill_date, 'YYYY-MM-DD') AS bill_date, b.total_amount::text, b.remark,
  b.created_at, EXISTS(SELECT 1 FROM archived_bill_lines l WHERE l.archived_bill_id = b.id) AS has_lines`;

function projectBill(row: ArchivedBillRow) {
  return {
    id: row.id, batchId: row.batch_id, originalNumber: row.original_number, customerName: row.customer_name,
    billDate: row.bill_date, totalAmount: row.total_amount, remark: row.remark, createdAt: row.created_at.toISOString(),
    hasLines: row.has_lines,
  };
}

export interface ArchivedBillListOptions extends PageOptions {
  dateFrom?: string;
  dateTo?: string;
  customerName?: string;
  originalNumber?: string;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

interface ArchiveCursor {date: string; id: string}
function isArchiveCursor(value: unknown): value is ArchiveCursor {
  return !!value && typeof value === 'object' && 'date' in value && typeof value.date === 'string'
    && isCalendarDate(value.date) && 'id' in value && validateSchema('Id', value.id);
}

export function validateArchivedBillDateRange({dateFrom, dateTo}: Pick<ArchivedBillListOptions, 'dateFrom' | 'dateTo'>): void {
  if ((dateFrom !== undefined && !isCalendarDate(dateFrom)) || (dateTo !== undefined && !isCalendarDate(dateTo))
      || (dateFrom && dateTo && dateFrom > dateTo)) {
    throw new AppError('INVALID_REQUEST', 400, '原账单日期区间无效');
  }
}

export async function listArchivedBills(sql: Sql, options: ArchivedBillListOptions = {}) {
  validateArchivedBillDateRange(options);
  const {customerName, originalNumber, dateFrom, dateTo} = options;
  const limit = pageLimit(options.limit);
  const scope = JSON.stringify(['archivedBills', customerName, originalNumber, dateFrom, dateTo]);
  const after = decodePageCursor(scope, options.cursor, isArchiveCursor);
  const result = await sql.query<ArchivedBillRow>(`
    SELECT ${summaryColumns} FROM archived_bills b
    WHERE ($1::date IS NULL OR b.bill_date >= $1)
      AND ($2::date IS NULL OR b.bill_date <= $2)
      AND ($3::text IS NULL OR position(lower($3) IN lower(b.customer_name)) > 0)
      AND ($4::text IS NULL OR position(lower($4) IN lower(b.original_number)) > 0)
      AND ($5::date IS NULL OR (b.bill_date, b.id) < ($5::date, $6::uuid))
    ORDER BY b.bill_date DESC, b.id DESC LIMIT $7
  `, [dateFrom ?? null, dateTo ?? null, customerName ?? null, originalNumber ?? null, after?.date ?? null, after?.id ?? null, limit + 1]);
  const items = result.rows.slice(0, limit).map(projectBill);
  const last = items.at(-1);
  return {
    items,
    nextCursor: result.rows.length > limit && last ? encodePageCursor(scope, {date: last.billDate, id: last.id}) : null,
  };
}

interface ArchivedLineRow {
  id: string;
  source_row: number;
  product_name: string | null;
  unit: string | null;
  quantity: string | null;
  unit_price: string | null;
  line_amount: string | null;
}

export async function getArchivedBill(sql: Sql, id: string) {
  const result = await sql.query<ArchivedBillRow>(`SELECT ${summaryColumns} FROM archived_bills b WHERE b.id = $1`, [id]);
  const bill = result.rows[0];
  if (!bill) throw new AppError('NOT_FOUND', 404, '留档账单不存在');
  const lines = await sql.query<ArchivedLineRow>(`
    SELECT id, source_row, product_name, unit, quantity::text, unit_price::text, line_amount::text
    FROM archived_bill_lines WHERE archived_bill_id = $1 ORDER BY source_row
  `, [id]);
  return {
    ...projectBill(bill),
    lines: lines.rows.map(row => ({
      id: row.id, sourceRow: row.source_row, productName: row.product_name, unit: row.unit,
      quantity: row.quantity, unitPrice: row.unit_price, lineAmount: row.line_amount,
    })),
  };
}
