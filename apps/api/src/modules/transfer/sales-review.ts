import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { normalizePackageQuantity } from '@huoyoupu/money';
import { AppError } from '../../lib/errors.js';
import { quoteCustomerPrice, resolveDeliverySnapshot } from '../catalog/service.js';
import { historicalPrice } from '../sales/reads.js';
import { baseCount, calculate, prepareCatalogLine, type NewLine, type PreparedLine, type Sql } from '../sales/model.js';
import { spreadsheetColumn, type SpreadsheetField, type SpreadsheetIssue } from './spreadsheet.js';
import { groupIssuesByRow, type ParsedSpreadsheet } from './storage.js';

type SpreadsheetRow = ParsedSpreadsheet['rows'][number];
type SalesData = SchemaValue<'SalesImportData'>;
type SalesLine = SchemaValue<'SalesImportLine'>;
type EditSalesInput = SchemaValue<'EditTransferOrderInput'>;
type AddressSnapshot = SchemaValue<'AddressSnapshot'>;

const headerFields = ['originalNumber', 'customerCode', 'addressId', 'discountAmount', 'roundOffAmount', 'remark'] as const;
type HeaderField = typeof headerFields[number];

interface LineSelection {
  sourceRow: number;
  productCode?: string;
  productId?: string;
  warehouseCode?: string;
  warehouseId?: string;
  unit?: string;
  unitId?: string;
  quantity?: number | string;
  unitPrice?: string;
  priceSource?: 'file' | 'manual';
  remark: string;
}

interface OrderSelection {
  originalNumber?: string;
  customerCode?: string;
  customerId?: string;
  addressId?: string;
  addressSource?: 'file' | 'manual';
  deliverySnapshot?: AddressSnapshot;
  discountAmount: string;
  roundOffAmount: string;
  remark: string;
  lines: LineSelection[];
}

export interface StoredSalesData {
  selection: OrderSelection;
  headerRows: Partial<Record<HeaderField, number>>;
  sourceIssues: SpreadsheetIssue[];
  preview: SalesData;
}

const column = (field: SpreadsheetField) => spreadsheetColumn('salesOrders', field);
function issue(row: number, field: SpreadsheetField, code: string, message: string): SpreadsheetIssue {
  return { row, column: column(field), code, message, severity: 'error' };
}

const catalog = {
  Customer: ['customers', 'catalog_customers', 'lower(btrim(master.code))'],
  Product: ['products', 'catalog_products', 'master.normalized_code'],
  Warehouse: ['warehouses', 'catalog_warehouses', 'lower(btrim(master.code))'],
} as const;
type CatalogKind = keyof typeof catalog;

function catalogReader(sql: Sql, defaultWarehouseId?: string) {
  const cache = new Map<string, Promise<unknown>>();
  function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key) as Promise<T>;
  }
  async function lookup<K extends CatalogKind>(kind: K, id?: string, code?: string): Promise<SchemaValue<K> | undefined> {
    if (!id && !code) return undefined;
    return cached(`${kind}:${id ? 'id' : 'code'}:${id ?? code}`, async () => {
      const [table, view, normalizedCode] = catalog[kind];
      const predicate = id ? 'master.id=$1' : `${normalizedCode}=lower(btrim($1))`;
      const { rows } = await sql.query<{ data: unknown }>(
        `SELECT projection.data FROM ${table} master JOIN ${view} projection USING(id) WHERE ${predicate} AND master.active`,
        [id ?? code],
      );
      return rows[0] ? parseSchema(kind, rows[0].data) : undefined;
    });
  }
  async function fallbackWarehouse() {
    if (defaultWarehouseId) return lookup('Warehouse', defaultWarehouseId);
    return cached('sole-warehouse', async () => {
      const { rows } = await sql.query<{ data: unknown }>(`
        SELECT projection.data FROM (SELECT id FROM warehouses WHERE active LIMIT 2) master
        JOIN catalog_warehouses projection USING(id)`);
      return rows.length === 1 ? parseSchema('Warehouse', rows[0]!.data) : undefined;
    });
  }
  function quote(customerId: string, productId: string, unitId: string) {
    return cached(`quote:${customerId}:${productId}:${unitId}`, () =>
      quoteCustomerPrice(sql, customerId, productId, unitId, historicalPrice));
  }
  return { lookup, fallbackWarehouse, quote, defaultWarehouseId };
}

function candidateFor(rows: SpreadsheetRow[], sourceIssues: SpreadsheetIssue[]) {
  const headerRows: StoredSalesData['headerRows'] = {};
  const header: Partial<Record<HeaderField, string>> = {};
  for (const field of headerFields) {
    for (const { row, values } of rows) {
      const value = values[field];
      if (value === undefined) continue;
      if (header[field] === undefined) {
        header[field] = value;
        headerRows[field] = row;
      } else if (field === 'customerCode' || field === 'addressId'
        ? header[field]?.toLowerCase() !== value.toLowerCase()
        : header[field] !== value) {
        sourceIssues.push(issue(row, field, 'CONFLICTING_ORDER_FIELD', '同一订单的整单字段填写不一致'));
      }
    }
  }
  const selection: OrderSelection = {
    ...(header.originalNumber ? {originalNumber: header.originalNumber} : {}),
    ...(header.customerCode !== undefined ? { customerCode: header.customerCode } : {}),
    ...(header.addressId !== undefined ? { addressId: header.addressId, addressSource: 'file' } : {}),
    discountAmount: header.discountAmount ?? '0.00',
    roundOffAmount: header.roundOffAmount ?? '0.00',
    remark: header.remark ?? '',
    lines: rows.map(({ row, values }) => ({
      sourceRow: row,
      ...(values.productCode !== undefined ? { productCode: values.productCode } : {}),
      ...(values.warehouseCode !== undefined ? { warehouseCode: values.warehouseCode } : {}),
      ...(values.unit !== undefined ? { unit: values.unit } : {}),
      ...(values.quantity !== undefined ? { quantity: normalizePackageQuantity(values.quantity) } : {}),
      ...(values.unitPrice !== undefined ? { unitPrice: values.unitPrice, priceSource: 'file' } : {}),
      remark: values.lineRemark ?? '',
    })),
  };
  return { selection, headerRows, sourceIssues };
}

export async function prepareSalesEntries(sql: Sql, parsed: ParsedSpreadsheet, defaultWarehouseId?: string) {
  const grouped = new Map<string | number, SpreadsheetRow[]>();
  const issueRows = groupIssuesByRow(parsed.issues);
  for (const row of parsed.rows) {
    const key = row.values.orderKey ?? row.row;
    const existing = grouped.get(key);
    if (existing) existing.push(row);
    else grouped.set(key, [row]);
  }

  const reader = catalogReader(sql, defaultWarehouseId);
  const entries = [];
  for (const [key, rows] of grouped) {
    const sourceRows = rows.map(({ row }) => row);
    const candidate = candidateFor(rows, sourceRows.flatMap(row => issueRows.get(row) ?? []));
    if (typeof key === 'number' && !candidate.sourceIssues.some(problem => problem.column === column('orderKey'))) {
      candidate.sourceIssues.push(issue(key, 'orderKey', 'REQUIRED_FIELD', '请输入表内订单编号'));
    }
    const { preview, issues } = await reviewSale(sql, candidate, reader);
    entries.push({
      sourceRows,
      ...(candidate.selection.originalNumber ? {originalNumber: candidate.selection.originalNumber} : {}),
      ...(typeof key === 'string' ? { groupKey: key } : {}),
      data: { ...candidate, preview } satisfies StoredSalesData,
      issues,
    });
  }
  return entries;
}

function missingReference(row: number, field: SpreadsheetField, message: string) {
  return issue(row, field, 'ORDER_IMPORT_REFERENCE', message);
}

async function reviewSale(
  sql: Sql,
  candidate: Omit<StoredSalesData, 'preview'>,
  reader: ReturnType<typeof catalogReader>,
) {
  const { selection, headerRows, sourceIssues } = candidate;
  const start = selection.lines[0]!.sourceRow;
  const issues = [...sourceIssues];
  const sourceErrors = sourceIssues.filter(problem => problem.severity === 'error');
  const blockedColumns = new Set(sourceErrors.map(problem => problem.column));
  const blockedCells = new Set(sourceErrors.map(problem => `${problem.row}:${problem.column}`));
  const blocked = (field: SpreadsheetField, row?: number) => row === undefined
    ? blockedColumns.has(column(field))
    : blockedCells.has(`${row}:${column(field)}`);

  const customer = !blocked('customerCode')
    ? await reader.lookup('Customer', selection.customerId, selection.customerCode)
    : undefined;
  if (!customer && !blocked('customerCode')) {
    issues.push(missingReference(headerRows.customerCode ?? start, 'customerCode',
      selection.customerId || selection.customerCode ? '未找到有效客户' : '请输入客户编码或选择客户'));
  }

  let addressId: string | undefined;
  let deliverySnapshot: AddressSnapshot | undefined;
  let addressSource: SalesData['addressSource'];
  if (customer && !blocked('addressId')) {
    const address = selection.addressId
      ? customer.addresses.find(value => value.id === selection.addressId?.toLowerCase() && value.active)
      : customer.addresses.find(value => value.active && value.isDefault);
    if (selection.deliverySnapshot || address) {
      addressId = selection.deliverySnapshot ? undefined : address?.id;
      deliverySnapshot = await resolveDeliverySnapshot(sql, customer.id, addressId, selection.deliverySnapshot);
      addressSource = selection.addressSource ?? 'default';
    } else {
      issues.push(missingReference(headerRows.addressId ?? start, 'addressId',
        selection.addressId ? '配送地址无效或不属于该客户' : '没有有效默认配送地址，请选择配送地址或填写配送快照'));
    }
  }

  const lines: SalesLine[] = [];
  const prepared: PreparedLine[] = [];
  for (const selected of selection.lines) {
    const { sourceRow } = selected;
    const product = !blocked('productCode', sourceRow)
      ? await reader.lookup('Product', selected.productId, selected.productCode)
      : undefined;
    if (!product && !blocked('productCode', sourceRow)) {
      issues.push(missingReference(sourceRow, 'productCode',
        selected.productId || selected.productCode ? '未找到有效商品' : '请输入商品编码或选择商品'));
    }

    let warehouse: SchemaValue<'Warehouse'> | undefined;
    let warehouseSource: SalesLine['warehouseSource'];
    if (!blocked('warehouseCode', sourceRow)) {
      const explicit = selected.warehouseId || selected.warehouseCode;
      warehouse = explicit
        ? await reader.lookup('Warehouse', selected.warehouseId, selected.warehouseCode)
        : await reader.fallbackWarehouse();
      if (warehouse) {
        warehouseSource = selected.warehouseId ? 'manual' : selected.warehouseCode
          ? 'file' : reader.defaultWarehouseId ? 'batch_default' : 'only_active';
      } else {
        issues.push(missingReference(sourceRow, 'warehouseCode', explicit ? '未找到有效仓库'
          : reader.defaultWarehouseId ? '导入默认仓库无效，请选择有效仓库' : '无法自动确定仓库，请选择仓库'));
      }
    }

    let unit: SchemaValue<'Unit'> | undefined;
    let unitSource: SalesLine['unitSource'];
    if (product && !blocked('unit', sourceRow)) {
      const active = product.units.filter(value => value.active);
      unit = selected.unitId ? active.find(value => value.id === selected.unitId?.toLowerCase())
        : selected.unit ? active.find(value => value.name === selected.unit)
        : active.length === 1 ? active[0] : undefined;
      if (unit) {
        unitSource = selected.unitId ? 'manual' : selected.unit ? 'file' : 'only_active';
      } else {
        issues.push(missingReference(sourceRow, 'unit', selected.unitId || selected.unit
          ? '单位无效或不属于该商品' : '无法自动确定单位，请选择销售单位'));
      }
    }

    const quantity = selected.quantity;
    if (quantity === undefined && !blocked('quantity', sourceRow)) {
      issues.push(issue(sourceRow, 'quantity', 'REQUIRED_FIELD', '请输入可换算为整数基础量的正数'));
    }
    let { unitPrice, priceSource } = {
      unitPrice: selected.unitPrice,
      priceSource: selected.priceSource as SalesLine['priceSource'],
    };
    let priceVersion: string | undefined;
    if (unitPrice === undefined && !blocked('unitPrice', sourceRow) && customer && product && unit) {
      const quote = await reader.quote(customer.id, product.id, unit.id);
      if (quote.status === 'quoted' && quote.source !== 'ambiguous' && quote.source !== 'manual') {
        unitPrice = quote.unitPrice;
        priceSource = quote.source;
        priceVersion = quote.priceVersion;
      } else {
        issues.push(issue(sourceRow, 'unitPrice', 'PRICE_REQUIRED', '售价待定或存在多个候选，请核实后填写单价'));
      }
    }

    let subtotalAmount: string | undefined;
    let quantityBase: number | undefined;
    if (product && unit && quantity !== undefined) {
      try {
        if (warehouse && unitPrice !== undefined) {
          const line = prepareCatalogLine(newLine(sourceRow, product.id, warehouse.id, unit.id, quantity, unitPrice, selected.remark),
            product, unit, warehouse);
          prepared.push(line);
          subtotalAmount = line.dto.subtotalAmount;
          quantityBase = line.dto.quantityBase;
        } else {
          quantityBase = baseCount(quantity, unit.multiplierBase);
        }
      } catch (error) {
        if (error instanceof AppError && error.code === 'INVALID_QUANTITY') {
          issues.push(issue(sourceRow, 'quantity', error.code, error.message));
        } else if (error instanceof RangeError) {
          issues.push(issue(sourceRow, 'unitPrice', 'INVALID_AMOUNT', '单价与数量计算所得金额超出范围'));
        } else throw error;
      }
    }

    lines.push({
      sourceRow,
      ...(selected.productCode !== undefined ? { productCode: selected.productCode } : {}),
      ...(product ? { productId: product.id, productName: product.name } : selected.productId ? { productId: selected.productId } : {}),
      ...(selected.warehouseCode !== undefined ? { warehouseCode: selected.warehouseCode } : {}),
      ...(warehouse ? { warehouseId: warehouse.id, warehouseName: warehouse.name } : selected.warehouseId ? { warehouseId: selected.warehouseId } : {}),
      ...(warehouseSource ? { warehouseSource } : {}),
      ...(selected.unit !== undefined ? { unit: selected.unit } : {}),
      ...(unit ? { unitId: unit.id, unitName: unit.name, unitVersion: unit.version, multiplierBase: unit.multiplierBase } : selected.unitId ? { unitId: selected.unitId } : {}),
      ...(unitSource ? { unitSource } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(quantityBase !== undefined ? { quantityBase } : {}),
      ...(unitPrice !== undefined ? { unitPrice } : {}),
      ...(priceVersion ? {priceVersion} : {}),
      ...(priceSource ? { priceSource } : {}),
      ...(subtotalAmount !== undefined ? { subtotalAmount } : {}),
      remark: selected.remark,
    });
  }

  if (selection.lines.length > 1_000) {
    issues.push(issue(start, 'orderKey', 'TOO_MANY_ORDER_LINES', '单张销售订单最多允许 1000 行明细'));
  }
  let totalAmount: string | undefined;
  if (prepared.length === lines.length && !blocked('discountAmount') && !blocked('roundOffAmount')) {
    try {
      totalAmount = calculate(prepared, selection.discountAmount, selection.roundOffAmount).totalAmount;
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_QUANTITY') {
        issues.push(issue(start, 'quantity', error.code, error.message));
      } else if (error instanceof AppError || error instanceof RangeError) {
        const field = headerRows.discountAmount === undefined && headerRows.roundOffAmount !== undefined
          ? 'roundOffAmount' : 'discountAmount';
        issues.push(issue(headerRows[field] ?? start, field, 'INVALID_ORDER_AMOUNT', '整单金额超出范围，或优惠与抹零合计超过商品金额'));
      } else throw error;
    }
  }

  const selectedAddress = addressId ?? selection.addressId;
  const preview: SalesData = {
    ...(selection.originalNumber ? {originalNumber: selection.originalNumber} : {}),
    ...(selection.customerCode !== undefined ? { customerCode: selection.customerCode } : {}),
    ...(customer ? { customerId: customer.id, customerName: customer.name } : selection.customerId ? { customerId: selection.customerId } : {}),
    ...(selectedAddress ? { addressId: selectedAddress } : {}),
    ...(deliverySnapshot ? { deliverySnapshot } : {}),
    ...(addressSource ? { addressSource } : {}),
    discountAmount: selection.discountAmount,
    roundOffAmount: selection.roundOffAmount,
    remark: selection.remark,
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    lines,
  };
  return { preview, issues };
}

function newLine(sourceRow: number, productId: string, warehouseId: string, unitId: string, quantity: number | string, unitPrice: string, remark: string): NewLine {
  return { clientLineId: String(sourceRow), productId, warehouseId, unitId, quantity, unitPrice, allocationMode: 'auto', remark };
}

export async function reviewSalesEdit(sql: Sql, stored: StoredSalesData, edits: EditSalesInput, defaultWarehouseId?: string) {
  const { selection, headerRows, sourceIssues } = structuredClone(stored);
  const correctedHeader = new Set<string>();
  if (edits.customerId !== undefined) {
    if (stored.preview.customerId && stored.preview.customerId !== edits.customerId.toLowerCase()) {
      correctedHeader.add(column('addressId'));
      delete selection.addressId;
      delete selection.addressSource;
      delete selection.deliverySnapshot;
    }
    delete selection.customerCode;
    selection.customerId = edits.customerId;
    correctedHeader.add(column('customerCode'));
  }
  if (edits.addressId !== undefined || edits.deliverySnapshot !== undefined) {
    if (edits.addressId && edits.deliverySnapshot) {
      throw new AppError('INVALID_REQUEST', 400, '地址和配送快照不能同时指定');
    }
    delete selection.addressId;
    delete selection.deliverySnapshot;
    delete selection.addressSource;
    if (edits.addressId) selection.addressId = edits.addressId;
    if (edits.deliverySnapshot) selection.deliverySnapshot = edits.deliverySnapshot;
    if (edits.addressId || edits.deliverySnapshot) selection.addressSource = 'manual';
    correctedHeader.add(column('addressId'));
  }
  for (const field of ['discountAmount', 'roundOffAmount', 'remark'] as const) {
    const value = edits[field];
    if (value === undefined) continue;
    selection[field] = value;
    correctedHeader.add(column(field));
  }

  const selectedLines = new Map(selection.lines.map(line => [line.sourceRow, line]));
  const correctedLines = new Map<number, Set<string>>();
  for (const change of edits.lines ?? []) {
    const line = selectedLines.get(change.sourceRow);
    if (!line || correctedLines.has(change.sourceRow)) {
      throw new AppError('INVALID_REQUEST', 400, '修改包含未知或重复的源文件行');
    }
    const correctedColumns = new Set<string>();
    correctedLines.set(change.sourceRow, correctedColumns);
    if (change.productId !== undefined) {
      const previous = stored.preview.lines.find(value => value.sourceRow === change.sourceRow);
      if (previous?.productId !== change.productId.toLowerCase()) delete line.unitId;
      delete line.productCode;
      line.productId = change.productId;
      correctedColumns.add(column('productCode'));
    }
    if (change.warehouseId !== undefined) {
      delete line.warehouseCode;
      if (change.warehouseId === null) delete line.warehouseId;
      else line.warehouseId = change.warehouseId;
      correctedColumns.add(column('warehouseCode'));
    }
    if (change.unitId !== undefined) {
      delete line.unit;
      if (change.unitId === null) delete line.unitId;
      else line.unitId = change.unitId;
      correctedColumns.add(column('unit'));
    }
    if (change.quantity !== undefined) {
      line.quantity = change.quantity;
      correctedColumns.add(column('quantity'));
    }
    if (change.unitPrice !== undefined) {
      if (change.unitPrice === null) {
        delete line.unitPrice;
        delete line.priceSource;
      } else {
        line.unitPrice = change.unitPrice;
        line.priceSource = 'manual';
      }
      correctedColumns.add(column('unitPrice'));
    }
    if (change.remark !== undefined) {
      line.remark = change.remark;
      correctedColumns.add(column('lineRemark'));
    }
  }

  const candidate = {
    selection,
    headerRows,
    sourceIssues: sourceIssues.filter(problem => problem.column === undefined
      || (!correctedHeader.has(problem.column) && !correctedLines.get(problem.row ?? 0)?.has(problem.column))),
  };
  const { preview, issues } = await reviewSale(sql, candidate, catalogReader(sql, defaultWarehouseId));
  return { data: { ...candidate, preview } satisfies StoredSalesData, issues };
}

export function saleDraft(preview: SalesData): SchemaValue<'OrderDraftInput'> {
  const { customerId, addressId, deliverySnapshot, discountAmount, roundOffAmount, remark } = preview;
  return parseSchema('OrderDraftInput', {
    customerId,
    ...(addressId ? { addressId } : { deliverySnapshot }),
    discountAmount,
    roundOffAmount,
    remark,
    lines: preview.lines.map(line => ({...newLine(line.sourceRow, line.productId!, line.warehouseId!, line.unitId!,
      line.quantity!, line.unitPrice!, line.remark),
      priceOrigin: line.priceSource === 'file' ? 'import' : line.priceSource === 'manual' ? 'manual' : 'auto',
      ...(line.priceVersion ? {priceVersion: line.priceVersion} : {}),
    })),
  });
}
