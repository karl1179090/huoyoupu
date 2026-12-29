import {PassThrough} from 'node:stream';
import {parseSchema, type OperationRequest, type SchemaValue} from '@huoyoupu/contracts';
import type {FastifyReply} from 'fastify';
import type {Pool, PoolClient} from 'pg';
import {AppError} from '../../lib/errors.js';
import {listCatalog} from '../catalog/service.js';
import {businessTime, filters as orderFilters, printJoin} from '../sales/order-search.js';
import {orderSettlementJoin} from '../finance/order-settlement-read.js';
import {listArchivedBills, validateArchivedBillDateRange} from './archives.js';
import {
  spreadsheetContentType, writeSpreadsheetTo, type SpreadsheetOutputCell,
} from './spreadsheet.js';

type Format = SchemaValue<'SpreadsheetFormat'>;
type ProductQuery = NonNullable<OperationRequest<'exportProducts'>['query']>;
type SalesQuery = NonNullable<OperationRequest<'exportOrders'>['query']>;
type ArchiveQuery = NonNullable<OperationRequest<'exportArchivedBills'>['query']>;
type Row = readonly SpreadsheetOutputCell[];
export interface ExportPlan {
  filename: string;
  format: Format;
  columns: readonly string[];
  rows: (client: PoolClient, signal: AbortSignal) => AsyncIterable<Row>;
}
const pageSize = 200;
const orderStatuses = {draft: '草稿', confirmed: '已确认', voided: '已作废'} as const;
function decimal(value: string | null | undefined): SpreadsheetOutputCell {
  return value == null ? null : {decimal: value};
}

export function productExport({format, ...filters}: ProductQuery): ExportPlan {
  // Validate before the download starts so callers get the same JSON error as the list.
  if (filters.inStockOnly && !filters.warehouseId) {
    throw new AppError('INVALID_REQUEST', 400, '筛选有货商品需要指定仓库');
  }
  return {
    filename: '商品', format,
    columns: ['商品编码', '商品名称', '规格', '品牌', '基础单位', '默认售价', '默认进价', '基础单位条码', '全部条码', '状态', '分类', '批发价', '大客户价'],
    async *rows(client, signal) {
      let cursor: string | null = null;
      do {
        signal.throwIfAborted();
        const page: SchemaValue<'ProductPage'> = parseSchema('ProductPage', await listCatalog(client, 'Product', {
          ...filters, limit: pageSize, ...(cursor ? {cursor} : {}),
        }));
        for (const product of page.items) {
          const unit = product.units.find(item => item.id === product.baseUnitId);
          const baseBarcodes = product.barcodes.filter(barcode => barcode.unitId === product.baseUnitId);
          yield [
            product.code, product.name, product.specification, product.brand, unit?.name,
            decimal(unit?.defaultSalePriceSet ? unit.defaultSalePrice : null), decimal(unit?.defaultReceiptCost), baseBarcodes.map(item => item.value).join('\n'),
            product.barcodes.map(item => item.value).join('\n'), product.active ? '启用' : '停用',
            product.category, decimal(unit?.wholesalePrice), decimal(unit?.keyAccountPrice),
          ];
        }
        cursor = page.nextCursor;
      } while (cursor);
    },
  };
}

export function salesExport({format, view, ...filters}: SalesQuery): ExportPlan {
  const summary = view === 'summary';
  return {
    filename: summary ? '销售订单汇总' : '销售订单商品明细', format,
    columns: summary
      ? ['销售单号', '客户名称', '状态', '确认时间', '总金额', '原单号']
      : ['销售单号', '客户名称', '确认时间', '商品名称', '规格', '仓库', '单位', '数量', '单价', '行金额', '原单号', '商品编码', '包装倍率', '基础量'],
    async *rows(client, signal) {
      const values: string[] = [];
      const where = orderFilters(filters, !summary, value => '$' + values.push(value));
      // Use the search predicates without recalculating the complete list's totals on every page.
      await client.query(`
        DECLARE transfer_sales NO SCROLL CURSOR FOR
        SELECT o.order_no, o.status, o.confirmed_at, imported.data->'preview'->>'originalNumber' AS original_number,
               r.address_snapshot->>'customerName' AS customer_name,
               ${summary ? 'r.total_amount' : `l.snapshot->>'productName' AS product_name,
                 l.snapshot->>'specification' AS specification, l.snapshot->>'warehouseName' AS warehouse_name,
                 l.snapshot->>'unitName' AS unit_name, l.input_quantity, l.unit_price, l.net_amount,
                 l.product_code_snapshot, l.multiplier_snapshot, l.quantity_base`}
        FROM sales_orders o JOIN order_revisions r ON r.id=o.current_revision_id AND r.order_id=o.id
        LEFT JOIN import_entries imported ON imported.sales_order_id=o.id
        ${summary ? '' : 'JOIN revision_lines l ON l.revision_id=r.id'}
        ${filters.paymentStatus ? orderSettlementJoin : ''}
        ${filters.printStatus ? printJoin : ''}
        ${where}
        ORDER BY ${businessTime} DESC, o.id DESC ${summary ? '' : ', l.position'}
      `, values);
      for (;;) {
        signal.throwIfAborted();
        const {rows} = await client.query<{
          order_no: string; status: keyof typeof orderStatuses; confirmed_at: Date | null;
          original_number: string | null; product_code_snapshot?: string | null; multiplier_snapshot?: string; quantity_base?: string;
          customer_name: string; total_amount?: string; product_name?: string; specification?: string;
          warehouse_name?: string; unit_name?: string; input_quantity?: string; unit_price?: string; net_amount?: string;
        }>(`FETCH FORWARD ${pageSize} FROM transfer_sales`);
        for (const row of rows) {
          const date = row.confirmed_at?.toISOString();
          yield summary
            ? [row.order_no, row.customer_name, orderStatuses[row.status], date, decimal(row.total_amount), row.original_number ?? '']
            : [row.order_no, row.customer_name, date, row.product_name, row.specification, row.warehouse_name,
              row.unit_name, decimal(row.input_quantity), decimal(row.unit_price), decimal(row.net_amount),
              row.original_number, row.product_code_snapshot, decimal(row.multiplier_snapshot), decimal(row.quantity_base)];
        }
        if (rows.length < pageSize) break;
      }
      await client.query('CLOSE transfer_sales');
    },
  };
}

export function archiveExport({format, view, ...filters}: ArchiveQuery): ExportPlan {
  validateArchivedBillDateRange(filters);
  const summary = view === 'summary';
  return {
    filename: summary ? '留档账单汇总' : '留档账单商品明细', format,
    columns: summary
      ? ['留档标识', '原单号', '客户名称', '原账单日期', '登记时间', '原总金额', '备注']
      : ['留档标识', '原单号', '客户名称', '原账单日期', '商品名称', '单位', '数量', '单价', '行金额'],
    async *rows(client, signal) {
      let cursor: string | null = null;
      do {
        signal.throwIfAborted();
        const page: SchemaValue<'ArchivedBillPage'> =
          await listArchivedBills(client, {...filters, limit: pageSize, ...(cursor ? {cursor} : {})});
        if (summary) {
          for (const bill of page.items) {
            yield [bill.id, bill.originalNumber, bill.customerName, bill.billDate, bill.createdAt, decimal(bill.totalAmount), bill.remark];
          }
        } else {
          const bills = new Map(page.items.filter(bill => bill.hasLines).map(bill => [bill.id, bill]));
          if (bills.size) {
            const lines = await client.query<{
              archived_bill_id: string;
              product_name: string | null;
              unit: string | null;
              quantity: string | null;
              unit_price: string | null;
              line_amount: string | null;
            }>(`
              SELECT l.archived_bill_id,l.product_name,l.unit,l.quantity,l.unit_price,l.line_amount
              FROM archived_bill_lines l
              JOIN archived_bills b ON b.id=l.archived_bill_id
              WHERE l.archived_bill_id=ANY($1::uuid[])
              ORDER BY b.bill_date DESC,b.id DESC,l.source_row
            `, [[...bills.keys()]]);
            for (const line of lines.rows) {
              const bill = bills.get(line.archived_bill_id)!;
              yield [
                bill.id, bill.originalNumber, bill.customerName, bill.billDate,
                line.product_name, line.unit, decimal(line.quantity), decimal(line.unit_price), decimal(line.line_amount),
              ];
            }
          }
        }
        cursor = page.nextCursor;
      } while (cursor);
    },
  };
}

async function* consistentRows(pool: Pool, plan: ExportPlan, signal: AbortSignal): AsyncIterable<Row> {
  signal.throwIfAborted();
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    signal.throwIfAborted();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for await (const row of plan.rows(client, signal)) {
      signal.throwIfAborted();
      yield row;
    }
  } finally {
    try { await client.query('ROLLBACK'); }
    catch (error) { releaseError = error instanceof Error ? error : new Error('Cannot close export transaction'); }
    client.release(releaseError);
  }
}

export function fileHeaders(reply: FastifyReply, format: Format, filename: string): FastifyReply {
  return reply.type(spreadsheetContentType(format))
    .header('Cache-Control', 'no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Disposition', `attachment; filename="spreadsheet.${format}"; filename*=UTF-8''${encodeURIComponent(filename)}.${format}`);
}

export function streamExport(pool: Pool, reply: FastifyReply, plan: ExportPlan): FastifyReply {
  const output = new PassThrough();
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
    output.destroy();
  };
  reply.raw.once('close', abort);
  output.once('close', () => {
    controller.abort();
    reply.raw.off('close', abort);
  });
  const response = fileHeaders(reply, plan.format, plan.filename).send(output);
  void writeSpreadsheetTo(plan.format, plan.columns, consistentRows(pool, plan, controller.signal), output)
    .catch((error: unknown) => {
      if (!controller.signal.aborted) {
        reply.log.error({err: error}, 'Spreadsheet export failed');
        output.destroy(error instanceof Error ? error : new Error('Spreadsheet export failed'));
      }
    });
  return response;
}
