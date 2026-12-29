import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseMoney, formatMoney} from '@huoyoupu/money';
import {AppError} from '../../lib/errors.js';
import {activeAllocations, availableSources, orderDebt, signed} from './core.js';
import type {SchemaValue} from '@huoyoupu/contracts';
type Payment = SchemaValue<'PaymentAllocation'>;
interface Target {orderId?:string; openingItemId?:string; refundId?:string; amount:bigint}

export function splitTargets(allocations: readonly Payment[]) {
  return {
    orders: allocations.flatMap(item => 'orderId' in item ? [item.orderId.toLowerCase()] : []),
    items: allocations.flatMap(item => 'openingItemId' in item ? [item.openingItemId.toLowerCase()] : [])
  };
}
export async function lockOrders(client: PoolClient, ids: readonly string[]): Promise<void> {
  for (const id of [...new Set(ids)].sort()) {
    if (!(await client.query('SELECT id FROM sales_orders WHERE id=$1 FOR UPDATE', [id])).rowCount) throw new AppError('NOT_FOUND', 404, '订单不存在');
  }
}
export async function orderOutstanding(client: PoolClient, customerId: string, orderId: string): Promise<bigint> {
  const order = (await client.query('SELECT customer_id,status FROM sales_orders WHERE id=$1', [orderId])).rows[0];
  if (!order || order.customer_id !== customerId || order.status !== 'confirmed') throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '核销订单不属于该客户或状态不符');
  const debt = await orderDebt(client, orderId, customerId);
  const paid = (await activeAllocations(client, customerId)).filter(row => row.target_order_id === orderId).reduce((sum, row) => sum + signed(row.remaining), 0n);
  return debt > paid ? debt - paid : 0n;
}
export async function allocateFunds(client: PoolClient, customerId: string, operationId: string, targets: readonly Target[], sourceIds?: readonly string[]): Promise<void> {
  const sources = (await availableSources(client, customerId)).filter(source => !sourceIds || sourceIds.includes(source.id));
  const total = targets.reduce((sum, target) => sum + target.amount, 0n);
  if (targets.some(target => target.amount <= 0n) || total > sources.reduce((sum, source) => sum + source.available, 0n)) throw new AppError('INSUFFICIENT_CUSTOMER_CREDIT', 422, '可用资金来源不足');
  for (const target of targets) {
    if ([target.orderId,target.refundId,target.openingItemId].filter(Boolean).length !== 1) throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '核销目标不合法');
    if (target.orderId && target.amount > await orderOutstanding(client, customerId, target.orderId)) throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '核销超过订单未结金额');
    if (target.refundId) {
      const refund = (await client.query('SELECT amount,customer_id,kind,status FROM cash_events WHERE id=$1', [target.refundId])).rows[0];
      if (!refund || refund.customer_id !== customerId || refund.kind !== 'refund' || refund.status !== 'active') throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '退款来源不合法');
      const used = (await activeAllocations(client, customerId)).filter(row => row.target_refund_id === target.refundId).reduce((sum, row) => sum + signed(row.remaining), 0n);
      if (used + target.amount > signed(refund.amount)) throw new AppError('INVALID_CUSTOMER_ALLOCATION', 422, '退款核销超过实际金额');
    }
    let needed = target.amount;
    for (const source of sources) {
      if (needed === 0n) break;
      const amount = source.available < needed ? source.available : needed;
      if (amount <= 0n) continue;
      await client.query(`INSERT INTO settlement_allocations
        (id,customer_id,source_ledger_entry_id,target_order_id,target_refund_id,kind,amount,operation_id,target_opening_item_id,source_opening_item_id)
        VALUES ($1,$2,$3,$4,$5,'allocate',$6,$7,$8,$9)`, [randomUUID(), customerId, source.id, target.orderId ?? null, target.refundId ?? null, formatMoney(amount), operationId, target.openingItemId ?? null, source.sourceItemId]);
      source.available -= amount; needed -= amount;
    }
  }
}
export async function manualTargets(client: PoolClient, customerId: string, allocations: readonly Payment[], maximum?: bigint): Promise<Target[]> {
  const {orders,items} = splitTargets(allocations);
  if (new Set(orders).size + new Set(items).size !== allocations.length)
    throw new AppError('INVALID_CUSTOMER_ALLOCATION',422,'同一核销目标不能重复指定');
  const states = await client.query<{id:string;version:string;outstanding:string}>(`SELECT id,version,outstanding FROM customer_opening_state
    WHERE customer_id=$1 AND id=ANY($2::uuid[]) AND amount>0`, [customerId,items]);
  const byId = new Map(states.rows.map(row => [row.id,row]));
  const targets: Target[] = [];
  for (const item of allocations) {
    const amount = parseMoney(item.amount);
    if ('orderId' in item) {
      targets.push({orderId:item.orderId.toLowerCase(),amount});
    } else {
      const state = byId.get(item.openingItemId.toLowerCase());
      if (!state) throw new AppError('INVALID_CUSTOMER_ALLOCATION',422,'期初目标不符');
      if (Number(state.version)!==item.expectedVersion) throw new AppError('VERSION_CONFLICT',409,'期初项已变化，请重新核对未收');
      if (amount>signed(state.outstanding)) throw new AppError('INVALID_CUSTOMER_ALLOCATION',422,'指定核销超过期初未收金额');
      targets.push({openingItemId:state.id,amount});
    }
  }
  if (maximum !== undefined && targets.reduce((sum,item) => sum+item.amount,0n)>maximum)
    throw new AppError('INVALID_CUSTOMER_ALLOCATION',422,'指定核销超过本次可用金额');
  return targets;
}

export async function automaticTargets(client: PoolClient, customerId: string, maximum: bigint, orderIds: string[], openingIds: string[]) {
  const {rows} = await client.query<{id:string;outstanding:string|null}>(`
    SELECT id, confirmed_at AS business_at, NULL::numeric AS outstanding FROM sales_orders
      WHERE customer_id=$1 AND status='confirmed' AND id=ANY($2::uuid[])
    UNION ALL
    SELECT id,business_at,outstanding FROM customer_opening_state
      WHERE customer_id=$1 AND id=ANY($3::uuid[]) AND outstanding>0
    ORDER BY business_at,id,outstanding`, [customerId,orderIds,openingIds]);
  const targets: Target[] = [];
  let remaining = maximum;
  for (const row of rows) {
    if (remaining === 0n) break;
    const due = row.outstanding === null ? await orderOutstanding(client,customerId,row.id) : signed(row.outstanding);
    const amount = due < remaining ? due : remaining;
    if (amount > 0n) targets.push(row.outstanding === null ? {orderId:row.id,amount} : {openingItemId:row.id,amount});
    remaining -= amount;
  }
  return targets;
}
