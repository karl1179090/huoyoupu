import type { SchemaValue } from '@huoyoupu/contracts';
import { formatMoney, parseMoney } from '@huoyoupu/money';
import { AppError } from '../../lib/errors.js';
import { instant, readBalance, type Sql } from './core.js';

// A release belongs to the same funding category as its original allocation.
// Reusing a previously received payment in a later operation is a balance offset.
const allocationSource = `
  FROM settlement_allocations a
  JOIN customer_ledger_entries src ON src.id = a.source_ledger_entry_id
  LEFT JOIN settlement_allocations original ON original.id = a.reverses_allocation_id`;
const newReceipt = `src.kind = 'receipt' AND src.operation_id = COALESCE(original.operation_id, a.operation_id)`;

// Append after sales_orders o. Aggregate the two histories independently so that
// multiple returns and allocations cannot multiply one another in the list.
export const orderSettlementJoin = `
  LEFT JOIN LATERAL (
    SELECT debt.*, paid.*, outstanding_amount,
      CASE WHEN outstanding_amount = 0 THEN 'settled'
           WHEN receipt_amount + balance_amount = 0 THEN 'unpaid'
           ELSE 'partial' END AS payment_status
    FROM (
      SELECT
        COALESCE(SUM(amount_signed) FILTER (WHERE category = 'sale'), 0.00) AS total_amount,
        -COALESCE(SUM(amount_signed) FILTER (WHERE category = 'return'), 0.00) AS return_amount,
        GREATEST(SUM(amount_signed), 0.00) AS receivable_amount
      FROM customer_ledger_entries
      WHERE order_id = o.id AND customer_id = o.customer_id AND category IN ('sale', 'return')
    ) debt
    CROSS JOIN (
      SELECT
        COALESCE(SUM(net) FILTER (WHERE is_receipt), 0.00) AS receipt_amount,
        COALESCE(SUM(net) FILTER (WHERE NOT is_receipt), 0.00) AS balance_amount
      FROM (
        SELECT ${newReceipt} AS is_receipt,
          CASE WHEN a.kind = 'allocate' THEN a.amount ELSE -a.amount END AS net
        ${allocationSource}
        WHERE a.target_order_id = o.id AND a.customer_id = o.customer_id
      ) funds
    ) paid
    CROSS JOIN LATERAL (SELECT GREATEST(receivable_amount - receipt_amount - balance_amount, 0.00) AS outstanding_amount) due
    WHERE o.status = 'confirmed'
  ) settlement ON true`;

export const orderSettlementJson = `
  CASE WHEN settlement.payment_status IS NOT NULL THEN jsonb_build_object(
    'totalAmount', settlement.total_amount::text,
    'returnAmount', settlement.return_amount::text,
    'receivableAmount', settlement.receivable_amount::text,
    'receiptAmount', settlement.receipt_amount::text,
    'balanceAmount', settlement.balance_amount::text,
    'outstandingAmount', settlement.outstanding_amount::text,
    'paymentStatus', settlement.payment_status) END`;

type SettlementRecord = SchemaValue<'OrderSettlementRecord'>;
type RecordRow = Omit<SettlementRecord, 'recordedAt' | 'occurredAt'> & {
  recordedAt: Date;
  occurredAt: Date | null;
};

async function readRecords(sql: Sql, orderId: string): Promise<SettlementRecord[]> {
  // Keep the old customer's history when an order changes hands.
  const { rows } = await sql.query<RecordRow>(`
    SELECT a.id, a.customer_id AS "customerId", src.id AS "sourceEntryId",
      c.id AS "receiptId", c.amount AS "receiptAmount", a.kind, a.amount,
      CASE WHEN ${newReceipt} THEN 'receipt' ELSE 'balance' END AS "fundType",
      op.kind = 'confirmOrder' AS "atConfirmation", a.recorded_at AS "recordedAt",
      c.occurred_at AS "occurredAt", a.reverses_allocation_id AS "reversesAllocationId",
      COALESCE(c.status = 'reversed', false) AS reversed,
      COALESCE((
        SELECT NULLIF(ev.after_snapshot->>'note', '') FROM audit_events ev
        WHERE ev.operation_id = a.operation_id AND ev.entity_type = 'order_settlement'
          AND ev.entity_id = a.target_order_id
        ORDER BY ev.recorded_at DESC, ev.id DESC LIMIT 1
      ), c.note, '') AS note
    ${allocationSource}
    JOIN business_operations op ON op.id = a.operation_id
    LEFT JOIN cash_events c ON c.ledger_entry_id = src.id
    WHERE a.target_order_id = $1
    ORDER BY a.recorded_at, a.id`, [orderId]);
  return rows.map(row => ({
    ...row, recordedAt: instant(row.recordedAt),
    occurredAt: row.occurredAt ? instant(row.occurredAt) : null
  }));
}

// Call with the same snapshot as the GET, or the locked transaction of the POST.
export async function getOrderSettlement(sql: Sql, orderId: string): Promise<SchemaValue<'OrderSettlementDetail'>> {
  const { rows: [order] } = await sql.query<{
    id: string; customer_id: string; version: string; summary: SchemaValue<'OrderSettlementSummary'> | null;
  }>(`SELECT o.id, o.customer_id, o.version, ${orderSettlementJson} AS summary
    FROM sales_orders o ${orderSettlementJoin} WHERE o.id = $1`, [orderId]);
  if (!order) throw new AppError('NOT_FOUND', 404, '订单不存在');
  if (!order.summary) throw new AppError('ORDER_STATE_CONFLICT', 409, '仅已确认订单可查询当前结算');

  const account = await readBalance(sql, order.customer_id);
  const available = [account.creditBalance, account.unallocatedAmount, order.summary.outstandingAmount]
    .map(parseMoney).reduce((a, b) => a < b ? a : b);
  return {
    orderId: order.id, customerId: order.customer_id, orderVersion: Number(order.version),
    accountVersion: account.version, availableBalance: formatMoney(available),
    summary: order.summary, records: await readRecords(sql, order.id)
  };
}
