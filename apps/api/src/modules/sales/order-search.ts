import {createHash} from 'node:crypto';
import {projectOrderResponse, type OperationRequest, type Role, type SchemaValue} from '@huoyoupu/contracts';
import {orderSettlementJoin, orderSettlementJson} from '../finance/order-settlement-read.js';
import {printSummaryFromRow, printSummarySql, type CurrentPrintStatus} from '../printing/state.js';
import {fail, timestamp, type OrderRow, type Sql} from './model.js';

type OrderQuery = NonNullable<OperationRequest<'listOrders'>['query']>;
type LineQuery = NonNullable<OperationRequest<'listOrderLines'>['query']>;
type Query = OrderQuery & LineQuery;
type SearchRow = Pick<OrderRow, 'id' | 'order_no' | 'status' | 'customer_id' | 'version' | 'confirmed_at' | 'delivery_status' | 'updated_at'>
  & Parameters<typeof printSummaryFromRow>[0] & {
    matching_selected_ids?: string[] | null; total: string; totals: SchemaValue<'OrderTotalsPublic'> | SchemaValue<'OrderTotalsAdmin'>; as_of: Date;
    business_at: Date; cursor_time: string; customer_name: string; revision_id: string; revision_no: string;
    amount: string; returned: string; position: number; current_revision_print_status: CurrentPrintStatus;
    warehouses?: SchemaValue<'OrderSummaryPublic'>['warehouses']; remark?: string;
    cost_amount?: string; gross_profit?: string; settlement?: SchemaValue<'OrderSettlementSummary'> | null;
    snapshot?: SchemaValue<'OrderLinePublic'>; product_code_snapshot?: string | null; returned_quantity_base?: string;
  };

export const businessTime = 'COALESCE(o.confirmed_at, o.created_at)';
export const printJoin = `CROSS JOIN LATERAL (${printSummarySql('o.id', 'o.current_revision_id')}) ps`;

function pagination(q: Query) {
  const limit = q.limit ?? 50;
  const old = ['orders', q.customerId, q.status, q.from, q.to, q.q];
  const extra = [q.warehouseId, q.warehouseName, q.customerName, q.orderNo, q.paymentStatus, q.printStatus];
  // A bounded scope also fits the cursor contract for long non-ASCII filters.
  const scope = createHash('sha256').update(JSON.stringify([...old, ...extra])).digest('base64url');
  if (!q.cursor) return {scope, limit, page: q.page ?? 1};
  try {
    const token: unknown = JSON.parse(Buffer.from(q.cursor, 'base64url').toString());
    if (!Array.isArray(token) || q.page !== undefined) throw new Error();
    const [key, id, at, page] = token;
    if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw new Error();
    // Finish an in-flight, pre-upgrade traversal in its original UUID order.
    if (token.length === 2 && key === JSON.stringify(old) && extra.every(v => v === undefined)) {
      return {scope: key, limit, page: 1, after: id, legacy: true};
    }
    if (key !== scope || token.length !== 4 || !Number.isSafeInteger(page) || page < 2
        || typeof at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(at)
        || !Number.isFinite(Date.parse(at))) throw new Error();
    return {scope, limit, page: Number(page), after: id, at};
  } catch {
    return fail('INVALID_REQUEST', '分页游标无效或条件已变化', 400);
  }
}

export function filters(q: Query, lines: boolean, bind: (value: string) => string) {
  const order: string[] = [], line: string[] = [];
  const contains = (sql: string, value: string) => `strpos(lower(${sql}),lower(${bind(value)})) > 0`;
  const name = "r.address_snapshot->>'customerName'";
  if (q.customerId) order.push(`o.customer_id = ${bind(q.customerId)}`);
  if (q.status) order.push(`o.status = ${bind(q.status)}`);
  if (q.from) order.push(`${businessTime} >= ${bind(q.from)}::timestamptz`);
  if (q.to) order.push(`${businessTime} < ${bind(q.to)}::timestamptz`);
  if (q.q) order.push(contains(`o.order_no || ' ' || (${name})`, q.q));
  if (q.customerName) order.push(contains(name, q.customerName));
  if (q.orderNo) order.push(contains('o.order_no', q.orderNo));
  if (q.paymentStatus) order.push(`settlement.payment_status = ${bind(q.paymentStatus)}`);
  if (q.printStatus) order.push(q.printStatus === 'unprinted' ? "ps.status <> 'printed'" : `ps.status = ${bind(q.printStatus)}`);
  if (q.warehouseId) line.push(`l.warehouse_id = ${bind(q.warehouseId)}`);
  if (q.warehouseName) line.push(contains("l.snapshot->>'warehouseName'", q.warehouseName));
  if (q.productId) line.push(`l.product_id = ${bind(q.productId)}`);
  if (q.product) line.push(`(${contains("l.snapshot->>'productName'", q.product)} OR ${contains('l.product_code_snapshot', q.product)})`);
  if (lines) order.push(...line);
  else if (line.length) order.push(`EXISTS (SELECT 1 FROM revision_lines l WHERE l.revision_id = r.id AND ${line.join(' AND ')})`);
  return order.length ? 'WHERE ' + order.join(' AND ') : '';
}

// The carried return_history segment has its own net amount and return amount.
// Sum only current revision lines, never join historical return records to sales rows.
const orderReturns = `SELECT coalesce(sum(rl.returned_net_amount), 0.00)
  FROM revision_lines rl WHERE rl.revision_id = r.id`;
const warehouses = `SELECT jsonb_agg(jsonb_build_object('id', warehouse_id, 'name', name) ORDER BY first_position)
  FROM (SELECT warehouse_id, (array_agg(snapshot->>'warehouseName' ORDER BY position))[1] AS name,
               min(position) AS first_position
        FROM revision_lines WHERE revision_id = r.id GROUP BY warehouse_id) w`;

async function search(sql: Sql, role: Role, q: Query, lines: boolean) {
  const admin = role === 'admin';
  if (!admin && q.paymentStatus) fail('FORBIDDEN', '仅管理员可按收款状态查询', 403);
  const {limit, page, scope, after, legacy, at} = pagination(q);
  const values: string[] = [];
  const bind = (v: string) => '$' + values.push(v);
  const where = filters(q, lines, bind);
  const selection = q.selectedIds
    ? `, array_agg(id) FILTER (WHERE status='confirmed' AND id = ANY(string_to_array(${bind(q.selectedIds)}, ',')::uuid[])) AS matching_selected_ids`
    : '';
  const orderBy = legacy ? 'id ASC' : 'business_at DESC, id DESC, position ASC';
  const seek = !after ? '' : legacy ? `WHERE id > ${bind(after)}`
    : `WHERE (business_at,id) < (${bind(at!)}::timestamptz,${bind(after)}::uuid)`;
  const offset = after ? 0n : BigInt(page - 1) * BigInt(limit);
  const funds = admin && !lines;
  const amount = (column: string) => `COALESCE(sum(${column}) FILTER (WHERE status='confirmed'), 0.00)::text`;

  // Keep full snapshots and print history out of pagination and totals. Only
  // evaluate print/settlement filters before paging when needed for membership.
  const {rows} = await sql.query<SearchRow>(`
    WITH matched AS (
      SELECT o.id, o.status, ${businessTime} AS business_at,
        ${lines ? 'l.position, l.net_amount' : '0 AS position, r.total_amount'} AS amount,
        CASE WHEN o.status = 'confirmed' THEN ${lines ? 'l.returned_net_amount' : `(${orderReturns})`} ELSE 0.00 END AS returned
        ${funds ? `, settlement.total_amount, settlement.return_amount, settlement.receivable_amount,
          settlement.receipt_amount, settlement.balance_amount, settlement.outstanding_amount, settlement.payment_status` : ''}
      FROM sales_orders o JOIN order_revisions r ON r.id = o.current_revision_id AND r.order_id = o.id
      ${lines ? 'JOIN revision_lines l ON l.revision_id = r.id' : ''}
      ${funds || q.paymentStatus ? orderSettlementJoin : ''}
      ${q.printStatus ? printJoin : ''}
      ${where}
    ), stats AS (
      SELECT count(*) AS total, transaction_timestamp() AS as_of, jsonb_build_object(
        'totalAmount', ${amount('amount')}, 'returnAmount', ${amount('returned')}
        ${funds ? `, 'receivableAmount', ${amount('receivable_amount')}, 'receiptAmount', ${amount('receipt_amount')},
          'balanceAmount', ${amount('balance_amount')}, 'outstandingAmount', ${amount('outstanding_amount')}` : ''}
      ) AS totals${selection} FROM matched
    ), selected AS (
      SELECT * ${funds ? `, ${orderSettlementJson} AS settlement` : ''}
      FROM matched settlement ${seek} ORDER BY ${orderBy}
      LIMIT ${bind(String(limit + (lines ? 0 : 1)))} OFFSET ${bind(String(offset))}
    ), headers AS MATERIALIZED (
      SELECT o.id, o.order_no, o.customer_id, o.version, o.confirmed_at, o.delivery_status, o.updated_at,
        r.id AS revision_id, r.revision_no, r.address_snapshot->>'customerName' AS customer_name,
        ps.status AS print_status, ps.confirmed_count, ps.last_confirmed_at, ps.last_attempt_status, ps.current_revision_print_status
        ${lines ? '' : `, r.remark, COALESCE((${warehouses}), '[]'::jsonb) AS warehouses`}
        ${funds ? ', r.cost_amount, r.gross_profit' : ''}
        ${admin && lines ? `, ${orderSettlementJson} AS settlement` : ''}
      FROM (SELECT DISTINCT id FROM selected) ids
      JOIN sales_orders o USING (id) JOIN order_revisions r ON r.id = o.current_revision_id AND r.order_id = o.id
      ${printJoin}
      ${admin && lines ? orderSettlementJoin : ''}
    ), results AS (
      SELECT h.*, s.position, s.status, s.business_at, s.amount, s.returned,
        to_char(s.business_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
        ${funds ? ', s.settlement' : ''}
        ${lines ? `, l.snapshot - ARRAY['allocations','costAmount','grossProfit'] AS snapshot,
          l.product_code_snapshot, l.returned_quantity_base` : ''}
      FROM selected s JOIN headers h USING (id)
      ${lines ? 'JOIN revision_lines l ON l.revision_id = h.revision_id AND l.position = s.position' : ''}
    )
    SELECT * FROM stats LEFT JOIN results ON true ORDER BY ${orderBy}`, values);
  const meta = rows[0]!;
  const data = meta.id ? rows.slice(0, limit) : [];
  const items = data.map(row => ({
    orderNo: row.order_no, status: row.status, customerId: row.customer_id, customerName: row.customer_name,
    version: Number(row.version), revisionId: row.revision_id, revisionNo: Number(row.revision_no),
    businessAt: timestamp(row.business_at), dateSource: row.confirmed_at ? 'confirmed' : 'created',
    deliveryStatus: row.delivery_status, returnAmount: row.returned, printSummary: printSummaryFromRow(row),
    ...(admin ? {settlement: row.settlement} : {}),
    ...(lines ? {
      orderId: row.id, position: row.position,
      line: {...row.snapshot, productCode: row.product_code_snapshot, returnedQuantityBase: Number(row.returned_quantity_base)}
    } : {
      id: row.id, totalAmount: row.amount, confirmedAt: row.confirmed_at ? timestamp(row.confirmed_at) : null,
      updatedAt: timestamp(row.updated_at), currentRevisionPrintStatus: row.current_revision_print_status,
      warehouses: row.warehouses, remark: row.remark,
      ...(admin ? {costAmount: row.cost_amount, grossProfit: row.gross_profit} : {})
    })
  }));
  const last = data.at(-1);
  const nextCursor = !lines && rows.length > limit && last
    ? Buffer.from(JSON.stringify(legacy ? [scope, last.id] : [scope, last.id, last.cursor_time, page + 1])).toString('base64url')
    : null;
  return {
    items, nextCursor, page, limit, total: Number(meta.total), totals: meta.totals, asOf: timestamp(meta.as_of),
    ...(q.selectedIds ? {matchingSelectedIds: meta.matching_selected_ids ?? []} : {})
  };
}

export async function listOrders(sql: Sql, role: Role, query: OrderQuery = {}) {
  return projectOrderResponse(role, 'page', await search(sql, role, query, false));
}

export async function listOrderLines(sql: Sql, role: Role, query: LineQuery = {}) {
  return projectOrderResponse(role, 'lines', await search(sql, role, query, true));
}
