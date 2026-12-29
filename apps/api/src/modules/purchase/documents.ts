import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  allocateFromSource,
  roundHalfUp,
  amountForBaseQuantity,
  formatMoney,
  normalizePackageQuantity,
  parseMoney,
  parseUnitPrice,
  toBaseQuantity,
} from '@huoyoupu/money';
import type { SchemaValue } from '@huoyoupu/contracts';
import type { OperationContext } from '../../lib/security.js';
import { AppError } from '../../lib/errors.js';
import { insertBatch } from '../inventory/service.js';
import { issueInventory, lockStockBalances, recordMovement } from '../inventory/stock.js';
import { checkVersion, conflict, getSupplier, invalid, quote, validateTime, verifyPurchasePrices } from './suppliers.js';
import { lockAccount, sum } from './ledger.js';
import { postPurchase, postReturn } from './settlements.js';

type Purchase = SchemaValue<'Purchase'>;
type Input = SchemaValue<'PurchaseInput'>;
type Line = SchemaValue<'PurchaseLine'>;
type ReturnDoc = SchemaValue<'PurchaseReturn'>;
export async function getPurchase(client: PoolClient, id: string, lock = false): Promise<Purchase> {
  const doc = (
    await client.query<{ snapshot: Purchase }>('SELECT snapshot FROM purchases WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [
      id,
    ])
  ).rows[0]?.snapshot;
  if (!doc) throw new AppError('NOT_FOUND', 404, '采购单不存在');
  return doc;
}
export async function getReturn(client: PoolClient, id: string): Promise<ReturnDoc> {
  const doc = (await client.query<{ snapshot: ReturnDoc }>('SELECT snapshot FROM purchase_returns WHERE id=$1', [id]))
    .rows[0]?.snapshot;
  if (!doc) throw new AppError('NOT_FOUND', 404, '采购退货单不存在');
  return doc;
}
async function draft(client: PoolClient, id: string, expectedVersion: number) {
  const doc = await getPurchase(client, id, true);
  checkVersion(expectedVersion, doc.version);
  if (doc.status !== 'draft') conflict('采购单已确认');
  return doc;
}
async function prepare(client: PoolClient, items: Input['lines'], warehouseId?: string) {
  const warehouses = items.map((l) => (l.warehouseId ?? warehouseId)!.toLowerCase());
  if (warehouseId) warehouses.push(warehouseId.toLowerCase());
  const valid = await client.query<{ id: string; name: string }>(
    'SELECT id,name FROM warehouses WHERE id=ANY($1) AND active ORDER BY id FOR SHARE',
    [warehouses]
  );
  const names = new Map(valid.rows.map((r) => [r.id, r.name]));
  if (names.size !== new Set(warehouses).size) conflict('仓库不存在或已停用');
  const units = await client.query<{
    product_id: string;
    id: string;
    product_name: string;
    name: string;
    specification: string;
    multiplier_base: string;
  }>(
    `
    SELECT u.id,u.product_id,p.name product_name,p.specification,u.name,u.multiplier_base FROM product_units u JOIN products p ON p.id=u.product_id
    WHERE u.id=ANY($1) AND u.active AND p.active ORDER BY p.id,u.id FOR SHARE OF p,u`,
    [items.map((i) => i.unitId)]
  );
  const byId = new Map(units.rows.map((u) => [u.id, u]));
  return items.map((l, i) => {
    const unit = byId.get(l.unitId.toLowerCase());
    if (!unit || unit.product_id !== l.productId.toLowerCase()) conflict(`第 ${i + 1} 行商品或单位已停用或不匹配`);
    const gift = l.gift === true || l.priceOrigin === 'gift';
    if (gift && l.priceOrigin === 'auto') invalid(`第 ${i + 1} 行赠品不能使用自动进价`);
    const priceOrigin = gift ? 'gift' : (l.priceOrigin ?? (l.priceVersion ? 'auto' : 'manual'));
    if (gift && parseUnitPrice(l.unitPrice) !== 0n) invalid(`第 ${i + 1} 行赠品价格必须为零`);
    try {
      const quantity = normalizePackageQuantity(l.quantity);
      const multiplier = BigInt(unit.multiplier_base),
        count = toBaseQuantity(quantity, multiplier);
      const amount = amountForBaseQuantity(parseUnitPrice(l.unitPrice), multiplier, count);
      return {
        id: randomUUID(),
        productId: unit.product_id,
        unitId: unit.id,
        warehouseId: warehouses[i]!,
        unitPrice: l.unitPrice,
        gift,
        ...(warehouseId
          ? { priceOrigin, ...(priceOrigin === 'auto' && l.priceVersion ? { priceVersion: l.priceVersion } : {}) }
          : {}),
        productName: unit.product_name,
        specification: unit.specification,
        unitName: unit.name,
        warehouseName: names.get(warehouses[i]!)!,
        quantity,
        quantityBase: Number(count),
        multiplierBase: Number(multiplier),
        amount: formatMoney(amount),
      };
    } catch (e) {
      if (e instanceof RangeError) invalid(`第 ${i + 1} 行数量无法准确换算或金额越界`);
      throw e;
    }
  });
}

// Largest-remainder apportionment also handles freight exceeding the goods value.
function apportion(weights: bigint[], amount: bigint): bigint[] {
  const total = sum(weights);
  if (!total) invalid('全零货款需要明确指定费用分配');
  const rows = weights
    .map((v, i) => ({ i, remainder: (v * amount) % total }))
    .sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  const result = weights.map((w) => (w * amount) / total);
  for (let i = 0, extra = Number(amount - sum(result)); i < extra; i++) result[rows[i]!.i]!++;
  return result;
}
function cost(lines: Awaited<ReturnType<typeof prepare>>, fees: Purchase['fees']) {
  const amounts = lines.map((l) => parseMoney(l.amount)),
    costs = amounts.slice();
  let payable = sum(amounts);
  const allocated = fees.map((f) => {
    if (!f.name.trim()) invalid('请填写费用名称');
    const amount = parseMoney(f.amount);
    if (f.payee === 'supplier') payable += amount;
    if (!f.capitalize) {
      if (f.allocations) invalid('未计入成本的费用不能分配');
      return f;
    }
    const parts = f.allocations?.map(parseMoney) ?? apportion(amounts, amount);
    if (parts.length !== lines.length || sum(parts) !== amount) invalid('费用按行分配的合计必须与费用金额一致');
    parts.forEach((p, i) => {
      costs[i]! += p;
    });
    return { ...f, allocations: parts.map(formatMoney) };
  });
  return {
    fees: allocated,
    amount: formatMoney(sum(amounts)),
    payable: formatMoney(payable),
    lines: lines.map(
      (l, i): Line => ({
        ...l,
        capitalizedFees: formatMoney(costs[i]! - amounts[i]!),
        costAmount: formatMoney(costs[i]!),
        returnedQuantityBase: 0,
        returnedAmount: '0.00',
      })
    ),
  };
}

async function persist(context: OperationContext, doc: Purchase) {
  const { client, operationId } = context;
  await client.query(
    `INSERT INTO purchases(id,purchase_no,supplier_id,status,received_at,warehouse_id,snapshot,payable,version,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO UPDATE SET supplier_id=excluded.supplier_id,status=excluded.status,
    received_at=excluded.received_at,warehouse_id=excluded.warehouse_id,snapshot=excluded.snapshot,payable=excluded.payable,version=excluded.version,
    operation_id=CASE WHEN purchases.status='confirmed' THEN purchases.operation_id ELSE excluded.operation_id END`,
    [
      doc.id,
      doc.purchaseNo,
      doc.supplierId,
      doc.status,
      doc.receivedAt,
      doc.warehouseId,
      doc,
      doc.payable,
      doc.version,
      operationId,
    ]
  );
  await client.query('INSERT INTO purchase_revisions(purchase_id,version,snapshot,operation_id) VALUES($1,$2,$3,$4)', [
    doc.id,
    doc.version,
    doc,
    operationId,
  ]);
  return doc;
}

export async function createPurchase(
  context: OperationContext,
  input: Input,
  update?: { id: string; expectedVersion: number }
): Promise<Purchase> {
  const { client } = context;
  const previous = update ? await draft(client, update.id, update.expectedVersion) : undefined;
  const id = previous?.id ?? randomUUID();
  const supplier = await getSupplier(client, input.supplierId, true);
  if (!supplier.active) conflict('供应商已停用');
  validateTime(input.receivedAt);
  const lines = await prepare(client, input.lines, input.warehouseId);
  await verifyPurchasePrices(client, supplier.id, lines);
  return persist(context, {
    id,
    purchaseNo: 'CG-' + id,
    supplier,
    supplierId: supplier.id,
    warehouseId: input.warehouseId.toLowerCase(),
    receivedAt: input.receivedAt,
    note: input.note ?? '',
    version: (previous?.version ?? 0) + 1,
    status: 'draft',
    ...cost(lines, input.fees ?? []),
    payment: '0.00',
    credit: '0.00',
  });
}

export async function copyPurchase(ctx: OperationContext, id: string, expectedVersion: number) {
  const doc = await getPurchase(ctx.client, id, true);
  checkVersion(expectedVersion, doc.version);
  const lines: Input['lines'] = [];
  for (const line of doc.lines) {
    const { productId, unitId, warehouseId, quantity, gift } = line;
    const enabled = await ctx.client.query(
      `SELECT 1 FROM warehouses w,product_units u,products p WHERE w.id=$1 AND w.active AND u.id=$2 AND u.active AND p.id=u.product_id AND p.active`,
      [warehouseId, unitId]
    );
    if (!enabled.rowCount) continue;
    const base = { productId, unitId, warehouseId, quantity, gift };
    if (gift || line.priceOrigin === 'manual' || !parseUnitPrice(line.unitPrice)) {
      lines.push({ ...base, unitPrice: line.unitPrice, priceOrigin: gift ? 'gift' : 'manual' });
      continue;
    }
    const suggested = await quote(ctx.client, doc.supplierId, productId, unitId);
    if (suggested.unitPrice === null) conflict('复制时存在无有效报价的行，请重新选品核价');
    lines.push({ ...base, unitPrice: suggested.unitPrice, priceOrigin: 'auto', priceVersion: suggested.priceVersion });
  }
  if (!lines.length) conflict('没有可复制的有效明细');
  return createPurchase(ctx, {
    supplierId: doc.supplierId,
    warehouseId: lines[0]!.warehouseId!,
    receivedAt: new Date().toISOString(),
    lines,
    note: doc.note,
  });
}

export async function confirm(ctx: OperationContext, id: string, input: SchemaValue<'PurchaseConfirm'>) {
  const { client } = ctx;
  const doc = await draft(client, id, input.expectedVersion);
  await lockAccount(client, doc.supplierId, input.accountVersion);
  doc.supplier = await getSupplier(client, doc.supplierId);
  if (!doc.supplier.active) conflict('供应商已停用');
  const checked = await prepare(client, doc.lines, doc.warehouseId);
  for (const [i, l] of doc.lines.entries()) {
    if (l.multiplierBase !== checked[i]!.multiplierBase) conflict('换算比例已变更，请重新保存草稿');
    Object.assign(l, checked[i], { id: l.id });
  }
  await verifyPurchasePrices(client, doc.supplierId, doc.lines);
  await lockStockBalances(client, doc.lines);
  const receivedAt = new Date(doc.receivedAt),
    receipts = new Map<string, string>();
  for (const [i, l] of doc.lines.entries()) {
    const { warehouseId, productId, unitId, unitPrice } = l;
    let receiptId = receipts.get(warehouseId);
    if (!receiptId) {
      receiptId = randomUUID();
      receipts.set(warehouseId, receiptId);
      await client.query(
        `INSERT INTO receipts(id,receipt_no,kind,warehouse_id,supplier_reference,received_at,operator_id,operation_id,purchase_id)
        VALUES($1,$2,'purchase',$3,$4,$5,$6,$7,$8)`,
        [receiptId, 'RK-' + receiptId, warehouseId, doc.supplier.name, receivedAt, ctx.actor.id, ctx.operationId, doc.id]
      );
    }
    const lineId = randomUUID();
    await client.query(
      `INSERT INTO receipt_lines(id,receipt_id,product_id,unit_id,quantity,multiplier_snapshot,quantity_base,input_unit_cost,cost_amount)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [lineId, receiptId, productId, unitId, l.quantity, l.multiplierBase, l.quantityBase, unitPrice, l.costAmount]
    );
    const count = BigInt(l.quantityBase),
      amount = parseMoney(l.costAmount);
    const batch = await insertBatch(ctx, {
      productId,
      unitId,
      warehouseId,
      sourceKind: 'receipt',
      sourceLineId: lineId,
      receivedAt,
      multiplier: BigInt(l.multiplierBase),
      inputCost: unitPrice,
      quantityBase: count,
      cost: amount,
    });
    await recordMovement(ctx, {
      batch,
      quantityDelta: count,
      costDelta: amount,
      sourceKind: 'purchase_receipt',
      sourceId: receiptId,
      sourceLineId: lineId,
      effectSlot: 'receipt',
    });
    l.batchId = batch.id;
    l.receiptId = receiptId;
    await client.query(
      `INSERT INTO purchase_lines(id,purchase_id,position,product_id,unit_id,warehouse_id,quantity_base,unit_price,amount,batch_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [l.id, doc.id, i + 1, productId, unitId, warehouseId, l.quantityBase, unitPrice, l.amount, batch.id]
    );
  }
  doc.version++;
  doc.status = 'confirmed';
  doc.payment = input.payment ?? '0.00';
  doc.credit = input.credit ?? '0.00';
  await postPurchase(ctx, doc);
  return persist(ctx, doc);
}

export async function returnGoods(ctx: OperationContext, input: SchemaValue<'PurchaseReturnInput'>, purchaseId?: string) {
  const { client } = ctx;
  const original = purchaseId ? await getPurchase(client, purchaseId, true) : undefined;
  if (original && (original.status !== 'confirmed' || original.supplierId !== input.supplierId.toLowerCase()))
    conflict('退货需关联同一供应商的已确认采购');
  validateTime(input.returnedAt);
  if (original && Date.parse(input.returnedAt) < Date.parse(original.receivedAt)) invalid('退货时间不能早于原采购');
  if (!original && !input.reason.trim()) invalid('无原单退货必须说明原因');
  await lockAccount(client, input.supplierId, input.accountVersion);
  const supplier = await getSupplier(client, input.supplierId);
  const prepared = await prepare(client, input.lines);
  const lines: ReturnDoc['lines'] = [];
  for (const [i, preparedLine] of prepared.entries()) {
    const item = input.lines[i]!;
    if (Boolean(original) !== Boolean(item.purchaseLineId)) invalid('每行须与退货类型一致');
    if (original) {
      const line = original.lines.find((l) => l.id === item.purchaseLineId?.toLowerCase());
      if (!line || line.productId !== preparedLine.productId) conflict('退货行不属于原采购商品');
      if (preparedLine.quantityBase > line.quantityBase - line.returnedQuantityBase)
        conflict(`第 ${i + 1} 行退货数量超过原行剩余可退上限`);
      // Preserve the original total to the cent across split, same-price returns.
      const source = {
        quantity: BigInt(line.quantityBase),
        amount: parseMoney(line.amount),
        allocatedQuantity: BigInt(line.returnedQuantityBase),
        allocatedAmount: parseMoney(line.returnedAmount),
      };
      const samePrice =
        parseUnitPrice(line.unitPrice) * BigInt(preparedLine.multiplierBase) ===
        parseUnitPrice(preparedLine.unitPrice) * BigInt(line.multiplierBase);
      if (samePrice && roundHalfUp(source.amount * source.allocatedQuantity, source.quantity) === source.allocatedAmount) {
        preparedLine.amount = formatMoney(allocateFromSource(source, BigInt(preparedLine.quantityBase)).amount);
      }
      if (parseMoney(preparedLine.amount) > source.amount - source.allocatedAmount)
        conflict(`第 ${i + 1} 行退货数量或金额超过原行剩余可退上限`);
      line.returnedAmount = formatMoney(parseMoney(line.returnedAmount) + parseMoney(preparedLine.amount));
      line.returnedQuantityBase += preparedLine.quantityBase;
      await client.query('UPDATE purchase_lines SET returned_quantity_base=$2,returned_amount=$3 WHERE id=$1', [
        line.id,
        line.returnedQuantityBase,
        line.returnedAmount,
      ]);
    }
    lines.push({
      ...preparedLine,
      batchId: item.batchId.toLowerCase(),
      ...(item.purchaseLineId ? { purchaseLineId: item.purchaseLineId.toLowerCase() } : {}),
      costAmount: '0.00',
      difference: '0.00',
    });
  }
  const id = randomUUID();
  const allocations = await issueInventory(ctx, {
    sourceId: id,
    sourceKind: 'purchase_return',
    lines: lines.map((l) => ({
      lineId: l.id,
      productId: l.productId,
      warehouseId: l.warehouseId,
      quantityBase: l.quantityBase,
      allocationMode: 'manual',
      batchSelections: [{ batchId: l.batchId, quantityBase: l.quantityBase }],
    })),
  });
  for (const [i, a] of allocations.entries()) {
    const line = lines[i]!;
    line.id = a.id;
    line.costAmount = a.costAmount;
    line.difference = formatMoney(parseMoney(a.costAmount) - parseMoney(line.amount));
  }
  const amount = sum(lines.map((l) => parseMoney(l.amount))),
    cost = sum(lines.map((l) => parseMoney(l.costAmount)));
  const doc: ReturnDoc = {
    id,
    returnNo: 'CT-' + id,
    ...(original ? { purchaseId: original.id } : {}),
    supplier,
    supplierId: supplier.id,
    reason: input.reason,
    returnedAt: input.returnedAt,
    lines,
    amount: formatMoney(amount),
    costAmount: formatMoney(cost),
    difference: formatMoney(cost - amount),
  };
  await client.query(
    `INSERT INTO purchase_returns(id,return_no,purchase_id,supplier_id,returned_at,amount,cost_amount,snapshot,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, doc.returnNo, original?.id ?? null, supplier.id, input.returnedAt, doc.amount, doc.costAmount, doc, ctx.operationId]
  );
  for (const l of lines)
    await client.query(
      `INSERT INTO purchase_return_lines(id,return_id,purchase_line_id,batch_id,quantity_base,amount,cost_amount)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [l.id, id, l.purchaseLineId ?? null, l.batchId, l.quantityBase, l.amount, l.costAmount]
    );
  await postReturn(ctx, doc);
  if (original) {
    original.version++;
    await persist(ctx, original);
  }
  return doc;
}
