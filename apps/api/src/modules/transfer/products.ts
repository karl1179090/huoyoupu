import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {AppError} from '../../lib/errors.js';
import {createProduct} from '../catalog/service.js';
import {spreadsheetColumn, type SpreadsheetField, type SpreadsheetIssue} from './spreadsheet.js';
import {groupIssuesByRow, type ParsedSpreadsheet, type PreparedEntry, type Sql} from './storage.js';

export interface ProductData extends Record<string, unknown> {
  productCode?: string;
  generatedProductCode: boolean;
  productName?: string;
  baseUnit?: string;
  barcode?: string;
  specification?: string;
  brand?: string;
  category?: string;
  wholesalePrice?: string;
  keyAccountPrice?: string;
  defaultSalePrice?: string;
  defaultPurchasePrice?: string;
}

const newProductCode = () => `IMP-${randomUUID().replaceAll('-', '')}`;

function productIssue(row: number, field: SpreadsheetField, code: string, message: string, severity: SpreadsheetIssue['severity'] = 'error'): SpreadsheetIssue {
  return {row, column: spreadsheetColumn('products', field), code, message, severity};
}

interface ProductRow {
  sourceRow: number;
  data: ProductData;
}

interface Match {
  position: number;
  code_duplicate: boolean;
  code_used: boolean;
  barcode_duplicate: boolean;
  barcode_used: boolean;
  same_name_unit: boolean;
}

async function findMatches(sql: Sql, entries: ProductRow[], includeNameWarnings: boolean): Promise<Match[]> {
  const result = await sql.query<Match>(`
    WITH candidates AS (
      SELECT position, lower(btrim(code)) AS code, barcode, name, unit
      FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
        WITH ORDINALITY AS fields(code, barcode, name, unit, position)
    )
    SELECT c.position::integer,
           c.code IS NOT NULL AND count(*) OVER (PARTITION BY c.code) > 1 AS code_duplicate,
           p.id IS NOT NULL AS code_used,
           c.barcode IS NOT NULL AND count(*) OVER (PARTITION BY c.barcode) > 1 AS barcode_duplicate,
           b.barcode_value IS NOT NULL AS barcode_used,
           $5::boolean AND c.name IS NOT NULL AND c.unit IS NOT NULL AND (
             count(*) OVER (PARTITION BY c.name, c.unit) > 1 OR EXISTS (
               SELECT 1 FROM products existing JOIN product_units u ON u.id = existing.base_unit_id
               WHERE existing.name = c.name AND u.name = c.unit
             )
           ) AS same_name_unit
    FROM candidates c
    LEFT JOIN products p ON p.normalized_code = c.code
    LEFT JOIN product_barcodes b ON b.barcode_value = c.barcode
    ORDER BY c.position
  `, [
    entries.map(({data}) => data.productCode ?? null),
    entries.map(({data}) => data.barcode ?? null),
    entries.map(({data}) => data.productName ?? null),
    entries.map(({data}) => data.baseUnit ?? null),
    includeNameWarnings,
  ]);
  return result.rows;
}

export async function checkProductConflicts(sql: Sql, entries: ProductRow[], includeNameWarnings = false): Promise<SpreadsheetIssue[]> {
  if (!entries.length) return [];
  let matches = await findMatches(sql, entries, includeNameWarnings);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const replace = matches.filter(match => (match.code_used || match.code_duplicate) && entries[match.position - 1]!.data.generatedProductCode);
    if (!replace.length) break;
    for (const match of replace) entries[match.position - 1]!.data.productCode = newProductCode();
    matches = await findMatches(sql, entries, includeNameWarnings);
  }
  return matches.flatMap(match => {
    const row = entries[match.position - 1]!.sourceRow;
    const issues: SpreadsheetIssue[] = [];
    if (match.code_duplicate || match.code_used) {
      issues.push(productIssue(row, 'productCode', 'PRODUCT_CODE_CONFLICT', match.code_duplicate ? '文件内商品编码重复' : '商品编码已被目录中的商品使用'));
    }
    if (match.barcode_duplicate || match.barcode_used) {
      issues.push(productIssue(row, 'barcode', 'PRODUCT_BARCODE_CONFLICT', match.barcode_duplicate ? '文件内商品条码重复' : '条码已被目录中的商品使用'));
    }
    if (match.same_name_unit) {
      issues.push(productIssue(row, 'productName', 'SAME_PRODUCT_NAME_AND_UNIT', '存在同名且基础单位相同的商品，请核对后提交', 'warning'));
    }
    return issues;
  });
}

export async function prepareProductEntries(sql: Sql, parsed: ParsedSpreadsheet): Promise<PreparedEntry<ProductData>[]> {
  const rowIssues = groupIssuesByRow(parsed.issues);
  const entries = parsed.rows.map(({row, values}) => {
    const issues = [...(rowIssues.get(row) ?? [])];
    const hasError = (field: SpreadsheetField) => (
      issues.some(issue => issue.severity === 'error' && issue.column === spreadsheetColumn('products', field))
    );
    const data: ProductData = {generatedProductCode: false};
    for (const field of ['productCode', 'productName', 'baseUnit', 'barcode', 'specification', 'brand', 'category', 'wholesalePrice', 'keyAccountPrice', 'defaultSalePrice', 'defaultPurchasePrice'] as const) {
      const value = values[field];
      if (value !== undefined) data[field] = field === 'productName' || field === 'baseUnit' ? value.trim() : value;
    }
    if (data.productCode === undefined && !hasError('productCode')) {
      data.productCode = newProductCode();
      data.generatedProductCode = true;
      issues.push(productIssue(row, 'productCode', 'PRODUCT_CODE_GENERATED', '已自动生成商品编码', 'warning'));
    }
    if (data.defaultSalePrice === undefined && !hasError('defaultSalePrice')) {
      issues.push(productIssue(row, 'defaultSalePrice', 'PRODUCT_DEFAULT_PRICE', '售价待定，开单时需核价', 'warning'));
    }
    return {sourceRows: [row], data, issues};
  });
  const conflicts = groupIssuesByRow(await checkProductConflicts(sql, entries.map(entry => ({sourceRow: entry.sourceRows[0]!, data: entry.data})), true));
  for (const entry of entries) entry.issues.push(...(conflicts.get(entry.sourceRows[0]!) ?? []));
  return entries;
}

export class ProductImportConflict extends AppError {
  constructor(readonly issue: SpreadsheetIssue) {
    super('IMPORT_CONFLICT', 409, '商品目录已变化，整批未写入');
  }
}

export async function createImportedProduct(client: PoolClient, row: ProductRow): Promise<string> {
  const {data, sourceRow} = row;
  try {
    const product = await createProduct(client, {
      code: data.productCode!, name: data.productName!, specification: data.specification ?? '', brand: data.brand ?? '', category: data.category ?? '',
      baseUnit: {name: data.baseUnit!, defaultSalePrice: data.defaultSalePrice ?? null,
        wholesalePrice: data.wholesalePrice ?? null, keyAccountPrice: data.keyAccountPrice ?? null, defaultReceiptCost: data.defaultPurchasePrice ?? null},
      barcodes: data.barcode ? [{unitName: data.baseUnit!, value: data.barcode}] : [],
    });
    return product.id;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505' && 'constraint' in error) {
      const issue = error.constraint === 'products_normalized_code_key'
        ? productIssue(sourceRow, 'productCode', 'PRODUCT_CODE_CONFLICT', '商品编码已被其他操作使用')
        : error.constraint === 'product_barcodes_pkey'
          ? productIssue(sourceRow, 'barcode', 'PRODUCT_BARCODE_CONFLICT', '商品条码已被其他操作使用')
          : undefined;
      if (issue) throw new ProductImportConflict(issue);
    }
    throw error;
  }
}
