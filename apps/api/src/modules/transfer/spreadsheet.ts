import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CsvError, parse } from 'csv-parse/sync';
import { normalizePackageQuantity } from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import { readWorkbook, writeWorkbook, SpreadsheetReadError, checkedDecimal, type InputCell, type InputRow } from './spreadsheet-xlsx.js';

export type SpreadsheetKind = SchemaValue<'SpreadsheetKind'>;
export type SpreadsheetFormat = SchemaValue<'SpreadsheetFormat'>;
export type SpreadsheetIssue = SchemaValue<'SpreadsheetIssue'>;
export type SpreadsheetOutputCell = string | number | { decimal: string } | null | undefined;
export type SpreadsheetOutputRows = AsyncIterable<readonly SpreadsheetOutputCell[]> | Iterable<readonly SpreadsheetOutputCell[]>;
export const SPREADSHEET_MAX_FILE_BYTES = 4 * 1024 * 1024;
export const SPREADSHEET_UPLOAD_BODY_LIMIT = 5_600_000;

const maxExpandedBytes = 32 * 1024 * 1024;
const maxRows = 5000;
const maxColumns = 32;
const maxCellLength = 32767;
const dataSheet = '导入数据';

const labels = {
  productCode: '商品编码',
  productName: '商品名称',
  baseUnit: '基础单位',
  barcode: '基础单位条码',
  specification: '规格',
  brand: '品牌',
  category: '分类',
  defaultSalePrice: '零售价',
  wholesalePrice: '批发价',
  keyAccountPrice: '大客户价',
  defaultPurchasePrice: '进价',
  orderKey: '表内订单编号',
  customerCode: '客户编码',
  addressId: '配送地址ID',
  warehouseCode: '仓库编码',
  unit: '单位',
  quantity: '数量',
  unitPrice: '单价',
  discountAmount: '整单优惠',
  roundOffAmount: '抹零',
  remark: '单据备注',
  lineRemark: '行备注',
  originalNumber: '原单号',
  customerName: '客户名称',
  billDate: '账单日期',
  totalAmount: '总金额',
  lineAmount: '行金额'
} as const;

export type SpreadsheetField = keyof typeof labels;
type Values = Partial<Record<SpreadsheetField, string>>;
export interface SpreadsheetRow {
  row: number;
  values: Values;
  rawValues: Values;
}

interface Template {
  fields: readonly SpreadsheetField[];
  requiredColumns: readonly SpreadsheetField[];
  requiredCells: readonly SpreadsheetField[];
  example: Values;
}

const templates: Record<SpreadsheetKind, Template> = {
  products: {
    fields: ['productName', 'baseUnit', 'productCode', 'barcode', 'specification', 'brand', 'defaultSalePrice', 'defaultPurchasePrice', 'category', 'wholesalePrice', 'keyAccountPrice'],
    requiredColumns: ['productName', 'baseUnit'],
    requiredCells: ['productName', 'baseUnit'],
    example: {
      productName: '示例酱油', baseUnit: '瓶', productCode: '000123', barcode: '0000123456789',
      specification: '500ml', brand: '示例品牌', category: '调味品', wholesalePrice: '7.50', keyAccountPrice: '6.50', defaultSalePrice: '8.50', defaultPurchasePrice: '4.80'
    }
  },
  salesOrders: {
    fields: ['orderKey', 'customerCode', 'productCode', 'quantity', 'warehouseCode', 'unit', 'unitPrice', 'addressId', 'discountAmount', 'roundOffAmount', 'remark', 'lineRemark', 'originalNumber'],
    requiredColumns: ['orderKey', 'customerCode', 'productCode', 'quantity'],
    requiredCells: ['orderKey', 'productCode', 'quantity'],
    example: {
      orderKey: '0001', customerCode: '00021', productCode: '000123', quantity: '2',
      warehouseCode: 'WH01', unit: '瓶', discountAmount: '0.00', remark: '请按实际编码修改示例'
    }
  },
  archivedBills: {
    fields: ['customerName', 'billDate', 'totalAmount', 'orderKey', 'originalNumber', 'remark', 'productName', 'unit', 'quantity', 'unitPrice', 'lineAmount'],
    requiredColumns: ['customerName', 'billDate', 'totalAmount'],
    requiredCells: [],
    example: {
      customerName: '历史客户', billDate: '2025-06-01', totalAmount: '100.00', orderKey: '0001', originalNumber: '000098',
      remark: '按原单金额留档', productName: '示例酱油', unit: '瓶', quantity: '2', unitPrice: '20.00', lineAmount: '40.00'
    }
  }
};

export function spreadsheetColumn(_kind: SpreadsheetKind, field: SpreadsheetField): string {
  return labels[field];
}

export function spreadsheetContentType(format: SpreadsheetFormat): string {
  return format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}

function issue(code: string, message: string, row?: number, column?: string): SpreadsheetIssue {
  return { code, message, severity: 'error', ...(row === undefined ? {} : { row }), ...(column === undefined ? {} : { column }) };
}

function readCsv(bytes: Buffer): InputRow[] {
  let row = 1;
  let offset = 0;
  const rows: InputRow[] = [];
  const source = Buffer.from(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  try {
    parse(source, {
      relax_column_count: true,
      max_record_size: (maxCellLength + 2) * maxColumns,
      cast: (text, context) => {
        if (context.index >= maxColumns) throw new SpreadsheetReadError('TOO_MANY_COLUMNS', `每行最多允许 ${maxColumns} 列`, row);
        return text;
      },
      on_record: (record, context) => {
        const sourceRow = row;
        // Count CRLF as a single physical line break, including inside a quoted field.
        while (offset < context.bytes) {
          const byte = source[offset++];
          if (byte === 13) {
            if (source[offset] === 10) offset++;
            row++;
          } else if (byte === 10) row++;
        }
        if (record.some(text => text.trim())) {
          rows.push({ row: sourceRow, cells: record.map(text => ({ text, type: 'text' })) });
          if (rows.length > maxRows + 1) throw new SpreadsheetReadError('TOO_MANY_ROWS', `每份文件最多允许 ${maxRows} 行数据`, sourceRow);
        }
        return null;
      }
    });
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    const column = typeof error.column === 'number' ? `第 ${error.column + 1} 列` : undefined;
    throw error.code === 'CSV_MAX_RECORD_SIZE'
      ? new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', 'CSV 单行内容超过限制', row, column)
      : new SpreadsheetReadError('INVALID_CSV', 'CSV 格式错误', row, column);
  }
  return rows;
}

const identifiers = new Set<SpreadsheetField>(['productCode', 'barcode', 'orderKey', 'customerCode', 'warehouseCode', 'addressId', 'originalNumber']);
const money = new Set<SpreadsheetField>(['discountAmount', 'roundOffAmount', 'totalAmount', 'lineAmount']);
const prices = new Set<SpreadsheetField>(['defaultSalePrice', 'defaultPurchasePrice', 'unitPrice', 'wholesalePrice', 'keyAccountPrice']);
const textLengths: Partial<Record<SpreadsheetField, number>> = {
  productCode: 64, customerCode: 64, warehouseCode: 64, orderKey: 200, originalNumber: 200, barcode: 100,
  productName: 200, specification: 200, brand: 100, category: 100, baseUnit: 30, unit: 30, customerName: 200
};

function decimal(input: string, fractionDigits: number, integerDigits: number, fixed: boolean): string | undefined {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input);
  if (!match?.[1]) return undefined;
  const integer = match[1].replace(/^0+(?=\d)/, '');
  const fraction = match[2] ?? '';
  if (integer.length > integerDigits || fraction.length > fractionDigits) return undefined;
  if (fixed) return `${integer}.${fraction.padEnd(fractionDigits, '0')}`;
  return fraction.length ? `${integer}.${fraction}` : integer;
}

function normalizedDate(cell: InputCell, date1904: boolean): string | undefined {
  if (cell.type === 'number') {
    const serial = Number(cell.text);
    if (!Number.isSafeInteger(serial) || serial < (date1904 ? 0 : 1) || serial > 2_958_465) return undefined;
    if (!date1904 && serial === 60) return undefined;
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
    const days = !date1904 && serial > 60 ? serial - 1 : serial;
    const date = new Date(epoch + days * 86_400_000).toISOString();
    return /^\d{4}-/.test(date) ? date.slice(0, 10) : undefined;
  }
  const text = cell.text.trim();
  const candidate = cell.type === 'date' && /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?Z?$/.test(text) ? text.slice(0, 10) : text;
  const match = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(candidate);
  if (!match?.[1] || match[1] === '0000' || !match[3] || !match[4]) return undefined;
  const date = `${match[1]}-${match[3].padStart(2, '0')}-${match[4].padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : undefined;
}

function expandNumericCell(input: string): string | undefined {
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?[eE]([+-]?\d+)$/.exec(input);
  if (!match) return input;
  const [, sign, integer, fraction = '', exponent] = match;
  const shift = Number(exponent);
  if (integer === undefined || !Number.isSafeInteger(shift) || Math.abs(shift) > 32) return undefined;
  const digits = integer + fraction;
  const split = integer.length + shift;
  if (split <= 0) return `${sign}0.${'0'.repeat(-split)}${digits}`;
  if (split >= digits.length) return `${sign}${digits.padEnd(split, '0')}`;
  return `${sign}${digits.slice(0, split)}.${digits.slice(split)}`;
}

function normalizeCell(kind: SpreadsheetKind, field: SpreadsheetField, cell: InputCell, date1904: boolean): string | undefined {
  if (cell.type === 'invalid') return undefined;
  if (field === 'billDate') return normalizedDate(cell, date1904);
  if (cell.type === 'date') return undefined;
  const trimmed = cell.text.trim();
  if (money.has(field) || prices.has(field) || field === 'quantity') {
    const numeric = cell.type === 'number' ? expandNumericCell(trimmed) : trimmed;
    if (numeric === undefined) return undefined;
    if (money.has(field)) return decimal(numeric, 2, 18, true);
    if (prices.has(field)) return decimal(numeric, 6, 14, false);
    if (kind === 'archivedBills') return /^-?\d{1,18}(?:\.\d{1,6})?$/.test(numeric) ? numeric : undefined;
    const value = decimal(numeric, 52, 16, false);
    if (!value) return undefined;
    try { return String(normalizePackageQuantity(value)); }
    catch { return undefined; }
  }
  if (identifiers.has(field) && cell.type !== 'text') return undefined;
  if (field === 'addressId') {
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trimmed) ? trimmed.toLowerCase() : undefined;
  }
  const normalizedIdentifier = identifiers.has(field) && field !== 'originalNumber';
  const text = normalizedIdentifier || (field === 'unit' && kind === 'salesOrders') ? trimmed : cell.text;
  return Array.from(text).length <= (textLengths[field] ?? 1000) ? text : undefined;
}

function isBlank(cell: InputCell | undefined): boolean {
  return cell === undefined || (cell.type === 'text' && cell.text.trim() === '');
}

interface ParsedSpreadsheet { sheetName?: string; rows: SpreadsheetRow[]; issues: SpreadsheetIssue[] }

export async function parseSpreadsheet(kind: SpreadsheetKind, format: SpreadsheetFormat, bytes: Buffer): Promise<ParsedSpreadsheet> {
  if (bytes.length > SPREADSHEET_MAX_FILE_BYTES) return { rows: [], issues: [issue('FILE_TOO_LARGE', '文件不得超过 4 MiB')] };
  let input: InputRow[];
  let date1904 = false;
  let sheetName = 'CSV';
  try {
    if (format === 'csv') input = readCsv(bytes);
    else {
      ({ rows: input, name: sheetName, date1904 } = await readWorkbook(bytes, dataSheet, {
        maxExpandedBytes, maxColumns, maxRows: maxRows + 1
      }));
    }
  } catch (error) {
    if (error instanceof SpreadsheetReadError) return { rows: [], issues: [issue(error.code, error.message, error.row, error.column)] };
    return { rows: [], issues: [issue('INVALID_SPREADSHEET', format === 'csv' ? '请上传有效的 UTF-8 CSV 文件' : '请上传有效的 .xlsx 文件')] };
  }

  const [header, ...body] = input;
  if (!header) return { rows: [], issues: [issue('MISSING_HEADER', '找不到表头')] };

  const template = templates[kind];
  const issues: SpreadsheetIssue[] = [];
  const fieldByLabel = new Map<string, SpreadsheetField>(template.fields.map(field => [labels[field], field]));
  if (kind === 'products') {
    fieldByLabel.set('默认售价', 'defaultSalePrice');
    fieldByLabel.set('默认进价', 'defaultPurchasePrice');
  }
  const seen = new Set<string>();
  const columns = header.cells.map((cell, index) => {
    const name = cell?.text.trim() ?? '';
    const position = `第 ${index + 1} 列`;
    if (cell?.type === 'formula') issues.push(issue('FORMULA_CELL', '表头不能使用公式', header.row, position));
    if (!name) return undefined;
    if (name.length > 200 || name.includes('\0')) {
      issues.push(issue('INVALID_HEADER', '表头过长或含有不支持的字符', header.row, position));
      return undefined;
    }
    const field = fieldByLabel.get(name);
    if (seen.has(field ? labels[field] : name)) issues.push(issue('DUPLICATE_HEADER', '表头重复', header.row, name));
    else if (field === undefined) issues.push(issue('UNKNOWN_HEADER', '当前模板不支持该列', header.row, name));
    seen.add(field ? labels[field] : name);
    return field;
  });
  for (const field of template.requiredColumns) {
    if (!seen.has(labels[field])) issues.push(issue('MISSING_HEADER', '缺少必填列', header.row, labels[field]));
  }
  if (issues.length) return { sheetName, rows: [], issues };

  const rows = body.map(({ row, cells }) => {
    const values: Values = {};
    const rawValues: Values = {};
    const populatedFields = new Set<SpreadsheetField>();
    cells.forEach((cell, index) => {
      if (!cell || isBlank(cell)) return;
      const field = columns[index];
      const column = field === undefined ? `第 ${index + 1} 列` : labels[field];
      if (field !== undefined) {
        populatedFields.add(field);
        if (cell.text.length <= maxCellLength && !cell.text.includes('\0')) rawValues[field] = cell.text;
      }
      if (cell.type === 'formula' || (format === 'csv' && /^\s*=/.test(cell.text))) {
        issues.push(issue('FORMULA_CELL', '请将公式替换为固定值', row, column));
        return;
      }
      if (field === undefined) {
        issues.push(issue('UNEXPECTED_CELL', '该列没有对应的模板表头', row, column));
        return;
      }
      const value = cell.text.length <= maxCellLength && !cell.text.includes('\0') ? normalizeCell(kind, field, cell, date1904) : undefined;
      if (value !== undefined) {
        values[field] = value;
        return;
      }
      const message = identifiers.has(field) && cell.type !== 'text' ? '请将标识列设置为文本后重新输入，以保留原始字符' :
        field === 'billDate' ? '请输入有效的账单日期，如 2025-06-01' :
        '此单元格不符合模板的字段格式或长度';
      issues.push(issue('INVALID_CELL', message, row, column));
    });
    for (const field of template.requiredCells) {
      if (!populatedFields.has(field)) issues.push(issue('MISSING_VALUE', '请填写必填值', row, labels[field]));
    }
    return { row, values, rawValues };
  });
  if (!rows.length) issues.push(issue('NO_DATA', '请在表头下填写至少一行数据'));
  return { sheetName, rows, issues };
}

function csvCell(value: SpreadsheetOutputCell): string {
  if (value !== null && typeof value === 'object') return checkedDecimal(value.decimal);
  const text = value === null || value === undefined ? '' : String(value);
  const safeText = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safeText) ? `"${safeText.replaceAll('"', '""')}"` : safeText;
}

async function* csvLines(columns: readonly string[], rows: SpreadsheetOutputRows) {
  yield '\uFEFF' + columns.map(csvCell).join(',') + '\r\n';
  for await (const row of rows) yield row.map(csvCell).join(',') + '\r\n';
}

export async function writeSpreadsheetTo(
  format: SpreadsheetFormat, columns: readonly string[], rows: SpreadsheetOutputRows, output: Writable
): Promise<void> {
  if (format === 'csv') {
    await pipeline(Readable.from(csvLines(columns, rows), { objectMode: false }), output);
  } else {
    await writeWorkbook([{ name: '数据', columns, rows }], output);
  }
}

async function collect(write: (output: Writable) => Promise<void>): Promise<Buffer> {
  const parts: Buffer[] = [];
  const output = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      parts.push(chunk);
      callback();
    }
  });
  await write(output);
  return Buffer.concat(parts);
}

export function writeSpreadsheet(format: SpreadsheetFormat, columns: readonly string[], rows: SpreadsheetOutputRows): Promise<Buffer> {
  return collect(output => writeSpreadsheetTo(format, columns, rows, output));
}

export function createSpreadsheetTemplate(kind: SpreadsheetKind, format: SpreadsheetFormat): Promise<Buffer> {
  const template = templates[kind];
  const columns = template.fields.map(field => labels[field]);
  const example = template.fields.map(field => template.example[field]);
  if (format === 'csv') return writeSpreadsheet(format, columns, [example]);
  return collect(output => writeWorkbook([
    { name: dataSheet, columns, rows: [], textColumns: template.fields.flatMap((field, index) => identifiers.has(field) ? [index + 1] : []) },
    { name: '示例', columns, rows: [example] },
    {
      name: '说明',
      columns: ['填写说明'],
      rows: [[`必填列：${template.requiredColumns.map(field => labels[field]).join('、')}`],
        ['每份文件最多 4 MiB，展开后 32 MiB，5000 数据行，32 列。'],
        ['在「导入数据」工作表填写自己的数据，示例工作表不参与导入。'],
        ['每个销售文件和留档文件内按表内订单编号组单。原单号用于同来源跨文件防重。'],
        ['商品未填售价时需要开单核价。销售数量必须精确换算为整数基础量，销售单价空白自动报价，零价按原值保留。'],
        ['留档仅记录原文和原总额，不影响库存、应收或经营统计。'],
        ['请保留标识的文本格式，日期填写为 YYYY-MM-DD，金额输入十进制数，公式请转换为固定值。']]
    }
  ], output));
}
