import { once } from 'node:events';
import { posix } from 'node:path';
import { PassThrough, type Readable, type Writable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import { ZipFile as ZipWriter } from 'yazl';
import type { SpreadsheetOutputCell, SpreadsheetOutputRows } from './spreadsheet.js';

export interface InputCell {
  text: string;
  type: 'text' | 'number' | 'date' | 'formula' | 'invalid';
}

export interface InputRow {
  row: number;
  cells: (InputCell | undefined)[];
}

export class SpreadsheetReadError extends Error {
  constructor(readonly code: string, message: string, readonly row?: number, readonly column?: string) {
    super(message);
  }
}

interface Limits {
  maxExpandedBytes: number;
  maxRows: number;
  maxColumns: number;
  maxCellLength?: number;
  maxSheets?: number;
  maxBytes?: number;
}

const spreadsheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const documentRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';

class WorkbookArchive {
  constructor(private readonly zip: ZipFile, private readonly entries: Map<string, Entry>) {}

  async xml(path: string, configure: (parser: SaxesParser<{ xmlns: true }>) => void): Promise<void> {
    const entry = this.entries.get(path);
    if (!entry) throw new Error('Workbook part is missing');
    const parser = new SaxesParser({ xmlns: true });
    parser.on('doctype', () => { throw new Error('DOCTYPE is not supported'); });
    configure(parser);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const stream = await this.zip.openReadStreamPromise(entry);
    for await (const part of stream) parser.write(decoder.decode(part as Buffer, { stream: true }));
    parser.write(decoder.decode()).close();
  }

  async relationships(part: string): Promise<Map<string, { target: string; type: string }>> {
    const result = new Map<string, { target: string; type: string }>();
    const base = part ? posix.dirname(part) : '';
    const path = part ? posix.join(base, '_rels', `${posix.basename(part)}.rels`) : '_rels/.rels';
    await this.xml(path, parser => parser.on('opentag', tag => {
      if (tag.local !== 'Relationship' || tag.uri !== packageRelationships) return;
      if (attr(tag, 'TargetMode') === 'External') throw new Error('工作簿包含外部链接');
      const id = attr(tag, 'Id');
      const type = attr(tag, 'Type');
      const target = attr(tag, 'Target');
      if (!id || !target || !type || result.has(id)) throw new Error('Invalid workbook relationship');
      result.set(id, { type, target: target.startsWith('/') ? posix.normalize(target.slice(1)) : posix.join(base, target) });
    }));
    return result;
  }
}

function attr(tag: SaxesTagNS, name: string): string | undefined {
  return tag.attributes[name]?.value;
}

function decodeCellText(text: string): string {
  return text.replace(/_x([0-9a-f]{4})_/gi, (_escape, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

async function sharedStrings(archive: WorkbookArchive, part: string, limits: Limits): Promise<string[]> {
  const strings: string[] = [];
  let value: string | undefined;
  let text = false;
  let phonetic = false;
  await archive.xml(part, parser => {
    parser.on('opentag', tag => {
      if (tag.local === 'si') value = '';
      if (tag.local === 'rPh') phonetic = true;
      if (tag.local === 't') text = !phonetic;
    });
    const append = (chunk: string) => {
      if (text && value !== undefined) value += chunk;
    };
    parser.on('text', append);
    parser.on('cdata', append);
    parser.on('closetag', tag => {
      if (tag.local === 't') text = false;
      if (tag.local === 'rPh') phonetic = false;
      if (tag.local === 'si' && value !== undefined) {
        if (value.length > (limits.maxCellLength ?? 32767)) throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '共享文本超过长度限制');
        strings.push(decodeCellText(value));
        if (strings.length > limits.maxRows * limits.maxColumns * 2) {
          throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '工作簿中的字符串数量超过限制');
        }
        value = undefined;
      }
    });
  });
  return strings;
}

function cellColumn(reference: string, row: number): number {
  const match = /^([A-Z]{1,3})([1-9]\d*)$/.exec(reference);
  if (!match?.[1] || Number(match[2]) !== row) throw new Error('Invalid cell reference');
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  return column;
}

function readCell(text: string, type: string | undefined, formula: boolean, strings: string[]): InputCell | undefined {
  if (formula) return { text, type: 'formula' };
  if (type === 's') {
    const value = /^\d+$/.test(text) ? strings[Number(text)] : undefined;
    if (value === undefined) throw new Error('Invalid shared string reference');
    return { text: value, type: 'text' };
  }
  if (type === 'inlineStr' || type === 'str') return { text: decodeCellText(text), type: 'text' };
  if (!text) return undefined;
  if (type === 'd') return { text, type: 'date' };
  if (!type || type === 'n') return { text, type: 'number' };
  return { text, type: 'invalid' };
}

async function readRows(archive: WorkbookArchive, part: string, strings: string[], limits: Limits, dateStyles: boolean[], date1904: boolean): Promise<InputRow[]> {
  const rows: InputRow[] = [];
  let cellBytes = 0;
  let row: InputRow | undefined;
  let rowNumber = 0;
  let column = 0;
  let cell: { text: string; type: string | undefined; formula: boolean; style: number } | undefined;
  let capturing = false;
  let inSheetData = false;
  let phonetic = false;
  await archive.xml(part, parser => {
    parser.on('opentag', tag => {
      if (tag.local === 'sheetData') inSheetData = true;
      if (!inSheetData) return;
      switch (tag.local) {
        case 'row': {
          const number = attr(tag, 'r') === undefined ? rowNumber + 1 : Number(attr(tag, 'r'));
          if (!Number.isSafeInteger(number) || number <= rowNumber || number > 1_048_576) throw new Error('Invalid row number');
          rowNumber = number;
          column = 0;
          row = { row: number, cells: [] };
          break;
        }
        case 'c': {
          const reference = attr(tag, 'r');
          const next = reference ? cellColumn(reference, rowNumber) : column + 1;
          if (!row || next <= column || next > 16_384) throw new Error('Invalid worksheet cell order');
          column = next;
          cell = { text: '', type: attr(tag, 't'), formula: false, style: Number(attr(tag,'s') ?? 0) };
          break;
        }
        case 'f':
          if (cell) cell.formula = true;
          break;
        case 'rPh':
          phonetic = true;
          break;
        case 't':
        case 'v':
          capturing = !phonetic;
          break;
      }
    });
    const append = (text: string) => { if (capturing && cell) cell.text += text; };
    parser.on('text', append);
    parser.on('cdata', append);
    parser.on('closetag', tag => {
      if (!inSheetData) return;
      switch (tag.local) {
        case 't':
        case 'v':
          capturing = false;
          break;
        case 'rPh':
          phonetic = false;
          break;
        case 'c': {
          if (!cell || !row) throw new Error('Invalid worksheet cell');
          const value = readCell(cell.text, cell.type, cell.formula, strings);
          if (value && value.text.length > (limits.maxCellLength ?? 32767)) throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '单元格内容过长', rowNumber);
          if (value?.type === 'number' && dateStyles[cell.style]) {
            value.text = dateValue(value.text, date1904);
            value.type = 'date';
          }
          if (value && (value.type !== 'text' || value.text.trim())) {
            if (column > limits.maxColumns) throw new SpreadsheetReadError('TOO_MANY_COLUMNS', `每行最多允许 ${limits.maxColumns} 列`, rowNumber);
            // A single shared string can be referenced by thousands of cells.
            cellBytes += Buffer.byteLength(value.text);
            if (cellBytes > limits.maxExpandedBytes) throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '单元格展开后内容过大', rowNumber);
            row.cells[column - 1] = value;
          }
          cell = undefined;
          break;
        }
        case 'row':
          if (row?.cells.length) {
            rows.push(row);
            if (rows.length > limits.maxRows) throw new SpreadsheetReadError('TOO_MANY_ROWS', `每份文件最多允许 ${limits.maxRows - 1} 行数据`, row.row);
          }
          row = undefined;
          break;
        case 'sheetData':
          inSheetData = false;
          break;
      }
    });
  });
  return rows;
}

async function workbook(bytes: Buffer, limits: Limits, dataSheet?: string) {
  if (bytes.length > (limits.maxBytes ?? Infinity)) throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '工作簿超过容量限制');
  const zip = await fromBufferPromise(bytes, { autoClose: false, lazyEntries: true, validateEntrySizes: true, strictFileNames: true });
  try {
    const entries = new Map<string, Entry>();
    let expandedBytes = 0;
    if (zip.entryCount > 256) throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '工作簿的内部文件数量超过限制');
    for await (const entry of zip.eachEntry()) {
      expandedBytes += entry.uncompressedSize;
      if (expandedBytes > limits.maxExpandedBytes || entry.uncompressedSize > 1024 * Math.max(1, entry.compressedSize)) {
        throw new SpreadsheetReadError('FILE_LIMIT_EXCEEDED', '工作簿展开量或压缩比超限');
      }
      if (entry.isEncrypted() || /externalLinks\/|vbaProject/i.test(entry.fileName)) throw new Error('不支持加密、宏或外链');
      if (entries.has(entry.fileName)) throw new Error('Duplicate workbook part');
      entries.set(entry.fileName, entry);
    }
    const archive = new WorkbookArchive(zip, entries);
    const office = [...(await archive.relationships('')).values()].find(rel => rel.type.endsWith('/officeDocument'));
    if (!office) throw new Error('Workbook relationship is missing');
    const relationships = await archive.relationships(office.target);
    const sheets: { name: string; target: string }[] = [];
    let date1904 = false;
    await archive.xml(office.target, parser => parser.on('opentag', tag => {
      if (tag.local === 'workbookPr') date1904 = ['1', 'true'].includes(attr(tag, 'date1904') ?? '');
      if (tag.local === 'sheet') {
        const name = attr(tag, 'name');
        const relationshipId = Object.values(tag.attributes).find(a => a.local === 'id' && a.uri.endsWith('/relationships'))?.value;
        const relationship = relationships.get(relationshipId ?? '');
        if (!name || name.length > 100 || !relationship?.type.endsWith('/worksheet') || sheets.some(s=>s.name===name || s.target===relationship.target)) throw new Error('工作表重复或格式不受支持');
        sheets.push({ name, target: relationship.target });
      }
    }));
    const selected = dataSheet && sheets.length > 1 ? sheets.filter(s => !['示例','说明'].includes(s.name)) : sheets;
    if (!selected.length || selected.length > (limits.maxSheets ?? 1) || (dataSheet && sheets.length > 1 && selected[0]?.name !== dataSheet)) {
      throw new SpreadsheetReadError('MISSING_WORKSHEET', '工作表数量不符合模板。日常导入限一个数据页，年度文件请使用迁移工具');
    }
    const stringsPart = [...relationships.values()].find(rel => rel.type.endsWith('/sharedStrings'))?.target;
    const strings = stringsPart ? await sharedStrings(archive, stringsPart, limits) : [];
    const styles = [...relationships.values()].find(rel => rel.type.endsWith('/styles'))?.target;
    const dateStyles: boolean[] = [];
    if (styles && !dataSheet) {
      let cellStyle = false;
      const formats = new Set([14,15,16,17,22,27,28,29,30,31,34,35,36,50,51,52,53,54,55,56,57,58]);
      await archive.xml(styles, parser => {
        parser.on('opentag', tag => {
          const id = Number(attr(tag, 'numFmtId'));
          if (tag.local === 'numFmt' && /y+|d+/i.test((attr(tag,'formatCode') ?? '').replace(/"[^"]*"/g,''))) formats.add(id);
          if (tag.local === 'cellXfs') cellStyle = true;
          if (tag.local === 'xf' && cellStyle) dateStyles.push(formats.has(id));
        });
        parser.on('closetag', tag => { if (tag.local === 'cellXfs') cellStyle = false; });
      });
    }
    const result = [];
    for (const sheet of selected) {
      const rows = await readRows(archive, sheet.target, strings, limits, dateStyles, date1904);
      result.push({name: sheet.name, rows, date1904});
    }
    return result;
  } finally {
    zip.close();
  }
}

function dateValue(raw:string, date1904:boolean) {
  const serial = Number(raw);
  if (!(serial >= 0 && serial < 2958466 && (date1904 || Math.floor(serial)!==60))) throw new Error('Excel 日期不合法');
  const offset = date1904 ? 24107 : serial < 60 ? 25568 : 25569;
  const iso = new Date(Math.round((serial-offset)*86400000)).toISOString();
  return iso.slice(0,Number.isInteger(serial)?10:19);
}

export async function readWorkbook(bytes: Buffer, dataSheet: string, limits: Limits) {
  return (await workbook(bytes, limits, dataSheet))[0]!;
}

export interface SheetRow {row: number; values: string[]; numericColumns: number[]}
export interface Worksheet {name: string; rows: SheetRow[]}

// Annual files may contain multiple business sheets. Require explicit capacity overrides.
export async function readXlsx(data: Buffer, options: Partial<Limits> = {}): Promise<Worksheet[]> {
  const sheets = await workbook(data, {
    maxBytes: 4 * 1024 ** 2, maxExpandedBytes: 32 * 1024 ** 2, maxSheets: 1,
    maxRows: 5001, maxColumns: 32, maxCellLength: 32767, ...options,
  });
  return sheets.map(({name, rows}) => ({name, rows: rows.map(({row, cells}) => {
    const numericColumns: number[] = [];
    const values = Array.from(cells, (cell,index) => {
      if (cell?.type === 'formula' || cell?.type === 'invalid') {
        throw new SpreadsheetReadError('INVALID_CELL', name+' 第 '+row+' 行含公式或错误单元格', row, String(index + 1));
      }
      if (cell?.type === 'number') numericColumns.push(index);
      return cell?.text ?? '';
    });
    return {row, values, numericColumns};
  })}));
}

interface OutputSheet {
  name: string;
  columns: readonly string[];
  rows: SpreadsheetOutputRows;
  textColumns?: readonly number[];
}

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const contentTypesNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types';
const excelMaxRows = 1_048_576;
const maxDisplayDecimals = 15;
const decimalFormats = Array.from({ length: maxDisplayDecimals + 1 }, (_, digits) => ({
  id: 164 + digits, format: digits ? `0.${'0'.repeat(digits)}` : '0'
}));

export function checkedDecimal(text: string): string {
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) throw new Error('Invalid decimal export value');
  return text;
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[value]!);
}

function encodeCellText(text: string): string {
  const escapedLiteral = text.replace(/_x[0-9a-f]{4}_/gi, value => `_x005F_${value.slice(1)}`);
  const escapedCodepoints = escapedLiteral.replace(/[\u0000-\u0008\u000B-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, value =>
    `_x${value.charCodeAt(0).toString(16).padStart(4, '0')}_`);
  return escapeXml(escapedCodepoints);
}

function xmlRow(number: number, cells: readonly SpreadsheetOutputCell[]): string {
  const xmlCells = cells.map((cell, index) => {
    if (cell === null || cell === undefined) return '';
    let letters = '';
    for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
      letters = String.fromCharCode(65 + (column - 1) % 26) + letters;
    }
    const reference = `${letters}${number}`;
    if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${reference}"><v>${cell}</v></c>`;
    let text = String(cell);
    if (typeof cell === 'object') {
      text = checkedDecimal(cell.decimal);
      const fractionalDigits = text.split('.')[1]?.length ?? 0;
      const significantDigits = text.replace(/[.-]/g, '').replace(/^0+|0+$/g, '').length;
      if (significantDigits <= 15 && fractionalDigits <= maxDisplayDecimals && Number.isFinite(Number(text))) {
        return `<c r="${reference}" s="${2 + fractionalDigits}"><v>${text}</v></c>`;
      }
    }
    return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${encodeCellText(text)}</t></is></c>`;
  });
  return `<row r="${number}">${xmlCells.join('')}</row>`;
}

function worksheetHeader(sheet: OutputSheet): string {
  const textColumns = sheet.textColumns?.map(column =>
    `<col min="${column}" max="${column}" style="1" width="16" customWidth="1"/>`).join('');
  return `${declaration}<worksheet xmlns="${spreadsheetNamespace}">${textColumns ? `<cols>${textColumns}</cols>` : ''}<sheetData>${xmlRow(1, sheet.columns)}`;
}

async function endWorksheet(stream: PassThrough): Promise<void> {
  stream.end('</sheetData></worksheet>');
  await finished(stream, { cleanup: true });
}

const workbookStyles = `${declaration}<styleSheet xmlns="${spreadsheetNamespace}"><numFmts count="${decimalFormats.length}">${decimalFormats.map(({ id, format }) => `<numFmt numFmtId="${id}" formatCode="${format}"/>`).join('')}</numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${2 + decimalFormats.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${decimalFormats.map(({ id }) => `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export async function writeWorkbook(
  sheets: readonly OutputSheet[], output: Writable, maxRowsPerSheet = excelMaxRows
): Promise<void> {
  if (!Number.isInteger(maxRowsPerSheet) || maxRowsPerSheet < 2 || maxRowsPerSheet > excelMaxRows) {
    throw new RangeError('Invalid worksheet row limit');
  }
  const zip = new ZipWriter();
  const archive = zip.outputStream as Readable;
  zip.on('error', error => archive.destroy(error));
  let activeSheet: PassThrough | undefined;
  const sent = pipeline(archive, output);
  void sent.catch((error: Error) => activeSheet?.destroy(error));

  const sheetResources: { name: string; id: number; path: string }[] = [];
  const addWorksheet = (sheet: OutputSheet, name: string) => {
    if (archive.destroyed) throw new Error('工作簿下载已中断');
    const id = sheetResources.length + 1;
    const path = `worksheets/sheet${id}.xml`;
    sheetResources.push({ name, id, path });
    const stream = new PassThrough();
    stream.on('error', error => archive.destroy(error));
    activeSheet = stream;
    zip.addReadStream(stream, `xl/${path}`);
    stream.write(worksheetHeader(sheet));
    return stream;
  };

  try {
    const xml = (path: string, content: string) => zip.addBuffer(Buffer.from(content, 'utf8'), path);
    xml('_rels/.rels', `${declaration}<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    xml('xl/styles.xml', workbookStyles);

    for (const sheet of sheets) {
      let page = 1;
      let number = 1;
      let stream = addWorksheet(sheet, sheet.name);
      for await (const row of sheet.rows) {
        if (number === maxRowsPerSheet) {
          await endWorksheet(stream);
          stream = addWorksheet(sheet, `${sheet.name} ${++page}`);
          number = 1;
        }
        if (stream.destroyed) throw new Error('工作簿下载已中断');
        if (!stream.write(xmlRow(++number, row))) await once(stream, 'drain');
      }
      await endWorksheet(stream);
      activeSheet = undefined;
    }

    xml('[Content_Types].xml', `${declaration}<Types xmlns="${contentTypesNamespace}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetResources.map(({ path }) => `<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
    xml('xl/workbook.xml', `${declaration}<workbook xmlns="${spreadsheetNamespace}" xmlns:r="${documentRelationships}"><sheets>${sheetResources.map(({ name, id }) => `<sheet name="${escapeXml(name)}" sheetId="${id}" r:id="rId${id}"/>`).join('')}</sheets></workbook>`);
    xml('xl/_rels/workbook.xml.rels', `${declaration}<Relationships xmlns="${packageRelationships}">${sheetResources.map(({ id, path }) => `<Relationship Id="rId${id}" Type="${documentRelationships}/worksheet" Target="${path}"/>`).join('')}<Relationship Id="rIdStyles" Type="${documentRelationships}/styles" Target="styles.xml"/></Relationships>`);
    zip.end();
  } catch (error) {
    archive.destroy(error instanceof Error ? error : new Error('工作簿生成失败'));
  } finally {
    activeSheet?.destroy();
  }
  await sent;
}
