import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import { fromBufferPromise } from 'yauzl';
import { ZipFile } from 'yazl';
import {
  createSpreadsheetTemplate, parseSpreadsheet, SPREADSHEET_MAX_FILE_BYTES, writeSpreadsheet,
  writeSpreadsheetTo, type SpreadsheetFormat, type SpreadsheetKind
} from '../src/modules/transfer/spreadsheet.js';
import { writeWorkbook } from '../src/modules/transfer/spreadsheet-xlsx.js';

async function workbookParts(bytes: Buffer): Promise<Map<string, Buffer>> {
  const zip = await fromBufferPromise(bytes, { autoClose: false });
  const parts = new Map<string, Buffer>();
  try {
    for await (const entry of zip.eachEntry()) {
      const stream = await zip.openReadStreamPromise(entry);
      const contents: Buffer[] = [];
      for await (const chunk of stream) contents.push(chunk as Buffer);
      parts.set(entry.fileName, Buffer.concat(contents));
    }
    return parts;
  } finally {
    zip.close();
  }
}

async function compress(parts: Map<string, Buffer>): Promise<Buffer> {
  const zip = new ZipFile();
  for (const [path, content] of parts) zip.addBuffer(content, path);
  zip.end();
  const contents: Buffer[] = [];
  for await (const chunk of zip.outputStream) contents.push(chunk as Buffer);
  return Buffer.concat(contents);
}

const sheetPart = 'xl/worksheets/sheet1.xml';

test('CSV and XLSX templates use the same headers, with a separate example in XLSX', async () => {
  const kinds: SpreadsheetKind[] = ['products', 'salesOrders', 'archivedBills'];
  for (const kind of kinds) {
    const csv = await parseSpreadsheet(kind, 'csv', await createSpreadsheetTemplate(kind, 'csv'));
    assert.deepEqual(csv.issues, []);
    assert.equal(csv.rows.length, 1);

    const bytes = await createSpreadsheetTemplate(kind, 'xlsx');
    const xlsx = await parseSpreadsheet(kind, 'xlsx', bytes);
    assert.deepEqual(xlsx.issues.map(issue => issue.code), ['NO_DATA']);
    const parts = await workbookParts(bytes);
    assert.match(parts.get('xl/workbook.xml')!.toString(), /name="导入数据".*name="示例".*name="说明"/);
    assert.match(parts.get(sheetPart)!.toString(), /style="1"/);
  }
});

test('CSV uses physical source lines and preserves Chinese names, quotes, line breaks and zero-prefixed identifiers', async () => {
  const text = '\uFEFF商品编码,商品名称,基础单位,规格\r\n\r\n00001,"酱油,\r\n""老字号""",瓶,"500ml"\r\n00002,金针菇,盒,\r\n';
  const { rows, issues } = await parseSpreadsheet('products', 'csv', Buffer.from(text));
  assert.deepEqual(issues, []);
  assert.equal(rows[0]!.row, 3);
  assert.deepEqual(rows[0]!.values, { productCode: '00001', productName: '酱油,\r\n"老字号"', baseUnit: '瓶', specification: '500ml' });
  assert.equal(rows[1]!.row, 5);
  assert.equal(rows[1]!.values.productCode, '00002');
});

test('CSV reports structure and value faults with source positions and keeps invalid input separately', async () => {
  const headers = await parseSpreadsheet('products', 'csv', Buffer.from('商品名称,商品名称,未知列\n'));
  assert.deepEqual(headers.issues.map(({ code, row, column }) => [code, row, column]), [
    ['DUPLICATE_HEADER', 1, '商品名称'], ['UNKNOWN_HEADER', 1, '未知列'], ['MISSING_HEADER', 1, '基础单位']
  ]);
  const invalid = await parseSpreadsheet('products', 'csv', Buffer.from('商品名称,基础单位,默认售价\n小米,,1.0000001\n=SUM(1),袋,8\n'));
  assert.deepEqual(invalid.issues.map(({ code, row, column }) => [code, row, column]), [
    ['INVALID_CELL', 2, '零售价'], ['MISSING_VALUE', 2, '基础单位'], ['FORMULA_CELL', 3, '商品名称']
  ]);
  assert.equal(invalid.rows[0]!.values.defaultSalePrice, undefined);
  assert.equal(invalid.rows[0]!.rawValues.defaultSalePrice, '1.0000001');
  assert.equal((await parseSpreadsheet('products', 'csv', Buffer.from('商品名称,基础单位\n"引号没结束,瓶'))).issues[0]!.code, 'INVALID_CSV');
  assert.equal((await parseSpreadsheet('products', 'csv', Buffer.from([0xff, 0xfe]))).issues[0]!.code, 'INVALID_SPREADSHEET');
});

test('XLSX rejects cached formulas and numeric identifiers, while preserving explicit text cells', async () => {
  const bytes = await writeSpreadsheet('xlsx', ['商品名称', '基础单位', '商品编码', '基础单位条码'], [
    ['商品A', '袋', '000123', '000987'],
    ['商品B', '箱', 42, '=这个是正文']
  ]);
  const initial = await parseSpreadsheet('products', 'xlsx', bytes);
  assert.deepEqual(initial.rows[0]!.values, { productName: '商品A', baseUnit: '袋', productCode: '000123', barcode: '000987' });
  assert.equal(initial.rows[1]!.values.barcode, '=这个是正文');
  assert.deepEqual(initial.issues.map(({ code, row, column }) => [code, row, column]), [['INVALID_CELL', 3, '商品编码']]);

  const parts = await workbookParts(bytes);
  parts.set(sheetPart, Buffer.from(parts.get(sheetPart)!.toString()
    .replace('<c r="C2" t="inlineStr"><is><t xml:space="preserve">000123</t></is></c>', '<c r="C2" t="str"><f>TEXT(123,"000000")</f><v>000123</v></c>')));
  const formula = await parseSpreadsheet('products', 'xlsx', await compress(parts));
  assert.equal(formula.rows[0]!.values.productCode, undefined);
  assert.deepEqual(formula.issues[0], { code: 'FORMULA_CELL', severity: 'error', message: '请将公式替换为固定值', row: 2, column: '商品编码' });
});

test('XLSX dates use the workbook epoch, and archive totals keep two decimal places including zero', async () => {
  const bytes = await writeSpreadsheet('xlsx', ['客户名称', '账单日期', '总金额'], [
    ['甲客户', 59, { decimal: '49.90' }],
    ['乙客户', 60, { decimal: '0.00' }],
    ['丙客户', 61, { decimal: '109.02' }]
  ]);
  const standard = await parseSpreadsheet('archivedBills', 'xlsx', bytes);
  assert.deepEqual(standard.rows.map(({ values }) => values.billDate), ['1900-02-28', undefined, '1900-03-01']);
  assert.deepEqual(standard.rows.map(({ values }) => values.totalAmount), ['49.90', '0.00', '109.02']);
  assert.deepEqual(standard.issues.map(({ row, column, code }) => [row, column, code]), [[3, '账单日期', 'INVALID_CELL']]);

  const parts = await workbookParts(bytes);
  const workbookPart = 'xl/workbook.xml';
  parts.set(workbookPart, Buffer.from(parts.get(workbookPart)!.toString().replace('<sheets>', '<workbookPr date1904="true"/><sheets>')));
  const alternate = await parseSpreadsheet('archivedBills', 'xlsx', await compress(parts));
  assert.deepEqual(alternate.rows.map(({ values }) => values.billDate), ['1904-02-29', '1904-03-01', '1904-03-02']);
  assert.deepEqual(alternate.issues, []);

  const csv = await parseSpreadsheet('archivedBills', 'csv', Buffer.from('客户名称,账单日期,总金额\n临时客户,2025/2/3,1.2\n临时客户,2025-02-30,100\n'));
  assert.deepEqual(csv.rows[0]!.values, { customerName: '临时客户', billDate: '2025-02-03', totalAmount: '1.20' });
  assert.equal(csv.issues[0]?.column, '账单日期');
});

test('oversize files, expanded workbooks, columns and data rows return explicit issues without partial data', async () => {
  const large = await parseSpreadsheet('products', 'csv', Buffer.alloc(SPREADSHEET_MAX_FILE_BYTES + 1));
  assert.deepEqual(large.issues.map(({ code }) => code), ['FILE_TOO_LARGE']);

  const many = await parseSpreadsheet('products', 'csv', Buffer.from('商品名称,基础单位\n' + '货品,个\n'.repeat(5001)));
  assert.equal(many.rows.length, 0);
  assert.equal(many.issues[0]!.code, 'TOO_MANY_ROWS');
  const wide = await parseSpreadsheet('products', 'csv', Buffer.from('商品名称,基础单位' + ',空列'.repeat(31)));
  assert.equal(wide.issues[0]!.code, 'TOO_MANY_COLUMNS');

  const workbook = await createSpreadsheetTemplate('products', 'xlsx');
  const parts = await workbookParts(workbook);
  parts.set('xl/bulk.xml', Buffer.alloc(32 * 1024 * 1024 + 1, 65));
  const expanded = await parseSpreadsheet('products', 'xlsx', await compress(parts));
  assert.equal(expanded.issues[0]!.code, 'FILE_LIMIT_EXCEEDED');
});

test('download cells are safe strings or decimal values and do not truncate requested rows', async () => {
  const rows = [['0001', ' \t=1+1', { decimal: '100.00' }, { decimal: '1234567890123456.99' }]] as const;
  const columns = ['编码', '备注', '金额', '高精度金额'];
  const csv = await writeSpreadsheet('csv', columns, rows);
  assert.match(csv.toString(), /0001,' \t=1\+1,100\.00,1234567890123456\.99/);

  const parts = await workbookParts(await writeSpreadsheet('xlsx', columns, rows));
  const worksheet = parts.get(sheetPart)!.toString();
  assert.match(worksheet, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">0001<\/t>/);
  assert.doesNotMatch(worksheet, /<f>/);
  assert.match(worksheet, /<c r="C2" s="4"><v>100.00<\/v>/);
  assert.match(worksheet, /<c r="D2" t="inlineStr"><is><t xml:space="preserve">1234567890123456.99<\/t>/);

  async function* allRows() {
    for (let index = 1; index <= 54_750; index++) yield [index];
  }
  const largeWorkbook = await workbookParts(await writeSpreadsheet('xlsx', ['序号'], allRows()));
  assert.match(largeWorkbook.get(sheetPart)!.toString(), /<c r="A54751"><v>54750<\/v>/);
});

test('a broken download releases the row iterator for CSV and XLSX', { timeout: 5000 }, async () => {
  for (const format of ['csv', 'xlsx'] as SpreadsheetFormat[]) {
    let started!: () => void;
    let released!: () => void;
    const done = new Promise<void>(resolve => { released = resolve; });
    const running = new Promise<void>(resolve => { started = resolve; });
    async function* rows() {
      try {
        started();
        for (let i = 0; i < 10_000; i++) yield [i, '包含若干字符以达到流式缓冲上限'];
      } finally {
        released();
      }
    }
    const output = new Writable({
      highWaterMark: 64,
      write(_chunk, _encoding, callback) { setTimeout(callback, 5); }
    });
    const result = writeSpreadsheetTo(format, ['编码', '内容'], rows(), output);
    await running;
    output.destroy();
    await assert.rejects(result);
    await done;
  }
});

test('XLSX continues the same row stream across worksheets and repeats the header', async () => {
  for (const count of [0, 4, 5]) {
    const chunks: Buffer[] = [];
    const output = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk);
        callback();
      }
    });
    let iterations = 0;
    const rows = {
      async *[Symbol.asyncIterator]() {
        iterations++;
        for (let value = 1; value <= count; value++) yield [value];
      }
    };
    await writeWorkbook([{ name: '数据', columns: ['序号'], rows }], output, 3);
    assert.equal(iterations, 1);

    const parts = await workbookParts(Buffer.concat(chunks));
    const sheetCount = Math.max(1, Math.ceil(count / 2));
    const workbook = parts.get('xl/workbook.xml')!.toString();
    const relationships = parts.get('xl/_rels/workbook.xml.rels')!.toString();
    const contentTypes = parts.get('[Content_Types].xml')!.toString();
    assert.equal([...workbook.matchAll(/<sheet name="数据(?: \d+)?" /g)].length, sheetCount);

    const exported: number[] = [];
    for (let id = 1; id <= sheetCount; id++) {
      const path = `worksheets/sheet${id}.xml`;
      const worksheet = parts.get(`xl/${path}`)!.toString();
      assert.ok(relationships.includes(`Target="${path}"`));
      assert.ok(contentTypes.includes(`PartName="/xl/${path}"`));
      assert.match(worksheet, /<row r="1"><c r="A1" t="inlineStr"><is><t xml:space="preserve">序号<\/t>/);
      assert.ok([...worksheet.matchAll(/<row r="/g)].length <= 3);
      exported.push(...[...worksheet.matchAll(/<v>(\d+)<\/v>/g)].map(match => Number(match[1])));
    }
    assert.equal(parts.has(`xl/worksheets/sheet${sheetCount + 1}.xml`), false);
    assert.deepEqual(exported, Array.from({ length: count }, (_, index) => index + 1));
  }
});

test('单页日常导入与年度多页读取独立设限，忽略错误的 A1 使用范围', async () => {
  const {readXlsx} = await import('../src/modules/transfer/spreadsheet-xlsx.js');
  const chunks: Buffer[]=[];
  await writeWorkbook(['导入数据','销售出库'].map(name=>({
    name,columns:['商品编码','数量'],rows:[['0001',2],['0002',3]],
  })),new Writable({write(chunk,_,callback){chunks.push(chunk);callback()}}));
  const parts = await workbookParts(Buffer.concat(chunks));
  parts.set(sheetPart,Buffer.from(parts.get(sheetPart)!.toString().replace('<sheetData>','<dimension ref="A1"/><sheetData>')));
  const file = await compress(parts);
  assert.equal((await parseSpreadsheet('products','xlsx',file)).issues[0]?.code,'MISSING_WORKSHEET');
  await assert.rejects(readXlsx(file,{maxSheets:2,maxRows:2}),/最多/);
  const sheets = await readXlsx(file,{maxSheets:2,maxRows:3});
  assert.deepEqual(sheets.map(sheet=>sheet.name),['导入数据','销售出库']);
  assert.deepEqual(sheets[0]?.rows.at(-1),{row:3,values:['0002','3'],numericColumns:[1]});
});
