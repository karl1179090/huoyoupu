import {randomUUID} from 'node:crypto';
import type {SchemaValue} from '@huoyoupu/contracts';
import {amountForBaseQuantity, formatMoney, parseMoney, parseUnitPrice, roundHalfUp} from '@huoyoupu/money';
import {appendAudit} from '../../lib/audit.js';
import {AppError} from '../../lib/errors.js';
import type {OperationContext} from '../../lib/security.js';
import {lockStockBalances, recordMovement, type BatchRow} from '../inventory/stock.js';
import {activeAllocations, allocationDto, appendLedger, instant, lockAccounts, releaseAllocation, signed, type Sql} from './core.js';

type ReturnInput = SchemaValue<'IndependentReturnInput'>;
type Disposition = SchemaValue<'IndependentDispositionInput'>;

function invalid(message: string): never {throw new AppError('INVALID_REQUEST',422,message);}
function calculateAmount(unitPrice:string, multiplier:bigint, units:number) {
  try {return amountForBaseQuantity(parseUnitPrice(unitPrice),multiplier,BigInt(units));}
  catch (error) {if (error instanceof RangeError) invalid('数量或单价超限'); throw error;}
}

async function resolveSource({client}:OperationContext, input:ReturnInput) {
  if (input.kind==='unlinked') {
    const {rows:[unit]} = await client.query(`SELECT u.multiplier_base FROM product_units u JOIN products p ON p.id=u.product_id
      WHERE u.id=$1 AND u.product_id=$2 AND u.active AND p.active FOR SHARE OF p,u`,[input.unitId,input.productId]);
    if (!unit) invalid('请核实商品与退货单位');
    return {productId:input.productId,unitId:input.unitId,unitPrice:input.unitPrice,openingId:null,
      amount:calculateAmount(input.unitPrice,BigInt(unit.multiplier_base),input.quantityBase)};
  }

  // A review and a new return serialize on the same immutable line, then re-read all accumulated quantities.
  await client.query('SELECT id FROM legacy_lines WHERE id=$1 FOR UPDATE',[input.legacyLineId]);
  const {rows:[line]} = await client.query(`SELECT l.*,1+l.review_version+count(r.id) OVER () AS version,
      COALESCE(sum(r.quantity_base) OVER (),0) AS returned_here,
      COALESCE(sum(r.amount) OVER (),0.00) AS credited_here
    FROM verified_legacy_lines l JOIN legacy_documents d ON d.id=l.document_id
    LEFT JOIN independent_returns r ON r.legacy_line_id=l.id
    WHERE l.id=$1 AND d.customer_id=$2 AND d.kind='sale' LIMIT 1`,[input.legacyLineId,input.customerId]);
  if (!line || !line.verified || !line.product_id || !line.unit_id || !line.quantity_base || !line.amount || !line.unit_price)
    invalid('请先核实历史销售、原成交金额、单位换算和已退记录');
  if (Number(line.version)!==input.expectedVersion) throw new AppError('VERSION_CONFLICT',409,'历史退货依据已变化，请重新核对');
  const remaining = BigInt(line.quantity_base)-BigInt(line.returned_quantity_base)-BigInt(line.returned_here);
  const amount = signed(line.amount)-signed(line.returned_amount)-signed(line.credited_here);
  if (remaining<BigInt(input.quantityBase) || amount<=0n) invalid('超过原销售剩余可退数量或金额');
  const {rows:[opening]} = await client.query('SELECT id FROM customer_opening_items WHERE legacy_document_id=$1 FOR UPDATE',[line.document_id]);
  return {productId:String(line.product_id), unitId:String(line.unit_id), unitPrice:String(line.unit_price),
    openingId:opening ? String(opening.id) : null, amount:roundHalfUp(amount*BigInt(input.quantityBase),remaining)};
}

export async function createIndependentReturn(context:OperationContext,input:ReturnInput) {
  const {client,operationId,actor} = context;
  const {customerId} = input;
  if (!input.reason.trim() || !input.verification.trim()) invalid('退货原因和重复风险核对依据必填');
  const evidence = input.paymentEvidence?.trim();
  if (!!input.paidAmount!==!!evidence) invalid('须同时填写已付金额与唯一付款凭据');
  const source = await resolveSource(context,input);
  if (source.amount<=0n) invalid('本次退货金额须大于零');
  await lockAccounts(client,[customerId]);

  // Only the part exceeding the pre-return receivable can have independent proof of payment.
  // Returning the settled portion of an opening instead releases its original payment.
  let applied = 0n;
  if (source.openingId) {
    const {rows:[item]} = await client.query('SELECT amount,return_amount FROM customer_opening_state WHERE id=$1',[source.openingId]);
    const capacity = signed(item.amount)-signed(item.return_amount);
    applied = capacity<0n ? 0n : capacity<source.amount ? capacity : source.amount;
    const active = (await activeAllocations(client,customerId)).filter(row=>row.target_opening_item_id===source.openingId);
    let release = active.reduce((sum,row)=>sum+signed(row.remaining),0n) - (capacity-applied);
    for (const row of active) {
      if (release<=0n) break;
      const amount = signed(row.remaining)<release ? signed(row.remaining) : release;
      await releaseAllocation(client,customerId,operationId,row,amount);
      release-=amount;
    }
  }
  const paid = input.paidAmount ? parseMoney(input.paidAmount) : 0n;
  if (paid>source.amount) invalid('已付退货金额超过实际退货金额');
  const limit = paid<source.amount-applied ? paid : source.amount-applied;
  const id = randomUUID(), effectiveAt = new Date();
  const ledger = await appendLedger(client,{customerId,operationId,kind:'return',category:'return',sourceType:'independent_return',
    sourceId:id,sourceVersion:1,amountSigned:-source.amount,effectiveAt});
  await client.query(`INSERT INTO independent_returns(id,customer_id,legacy_line_id,opening_item_id,product_id,unit_id,
      quantity_base,unit_price,amount,reason,verification,payment_evidence,credit_limit,ledger_entry_id,operation_id,operator_id,recorded_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [id,customerId,input.kind==='legacy'?input.legacyLineId:null,source.openingId,source.productId,source.unitId,input.quantityBase,
     source.unitPrice,formatMoney(source.amount),input.reason.trim(),input.verification.trim(),evidence||null,formatMoney(limit),ledger,operationId,actor.id,effectiveAt]);
  const result = await getIndependentReturn(client,id);
  await appendAudit(context,{entityType:'independent_return',entityId:id,after:{...result,paidAmount:input.paidAmount,paymentEvidence:evidence}});
  return result;
}

export async function getIndependentReturn(sql:Sql,id:string):Promise<SchemaValue<'IndependentReturn'>> {
  const {rows:[row]} = await sql.query('SELECT * FROM independent_returns WHERE id=$1',[id]);
  if (!row) throw new AppError('NOT_FOUND',404,'独立退货不存在');
  const {rows:dispositions} = await sql.query(`SELECT d.*,b.id AS batch_id FROM independent_return_dispositions d
    LEFT JOIN inventory_batches b ON b.independent_disposition_id=d.id WHERE d.return_id=$1 ORDER BY d.recorded_at,d.id`,[id]);
  const {rows:allocations} = await sql.query(`SELECT * FROM settlement_allocations WHERE source_ledger_entry_id=$1 OR operation_id=$2
    ORDER BY recorded_at,id`,[row.ledger_entry_id,row.operation_id]);
  const available = allocations.filter(a=>a.source_ledger_entry_id===row.ledger_entry_id).reduce((sum,a)=>
    sum+(a.kind==='allocate'?-signed(a.amount):signed(a.amount)),signed(row.credit_limit));
  const count = (restocked:boolean) => dispositions.filter(d=>!!d.batch_id===restocked).reduce((sum,d)=>sum+Number(d.quantity_base),0);
  const returnedToStockBase=count(true), skippedBase=count(false);
  return {id,customerId:row.customer_id,legacyLineId:row.legacy_line_id,productId:row.product_id,unitId:row.unit_id,
    quantityBase:Number(row.quantity_base),unitPrice:row.unit_price,amount:row.amount,creditLimit:row.credit_limit,
    availableAmount:formatMoney(available),reason:row.reason,verification:row.verification,recordedAt:instant(row.recorded_at),
    version:dispositions.length+1,returnedToStockBase,skippedBase,pendingBase:Number(row.quantity_base)-returnedToStockBase-skippedBase,
    originalCost:null,allocations:allocations.map(allocationDto),dispositions:dispositions.map(d=>({
      id:d.id,quantityBase:Number(d.quantity_base),warehouseId:d.warehouse_id,unitCost:d.unit_cost,batchId:d.batch_id,
      reason:d.reason,recordedAt:instant(d.recorded_at)
    }))};
}

export async function disposeIndependentReturn(context:OperationContext,returnId:string,input:Disposition) {
  const {client,operationId,actor} = context;
  await client.query('SELECT id FROM independent_returns WHERE id=$1 FOR UPDATE',[returnId]);
  const before = await getIndependentReturn(client,returnId);
  if (before.version!==input.expectedVersion) throw new AppError('VERSION_CONFLICT',409,'退货返库状态已变化');
  if (!input.reason.trim() || before.pendingBase<input.quantityBase) invalid('请核实处理原因和待返数量');
  const id = randomUUID();
  const target = 'warehouseId' in input ? input : null;
  await client.query(`INSERT INTO independent_return_dispositions(id,return_id,quantity_base,warehouse_id,unit_cost,reason,operation_id,operator_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[id,returnId,input.quantityBase,target?.warehouseId??null,target?.unitCost??null,input.reason.trim(),operationId,actor.id]);
  if (target) {
    const {rows:[product]} = await client.query(`SELECT base_unit_id FROM products, warehouses
      WHERE products.id=$1 AND warehouses.id=$2 AND warehouses.active AND products.active FOR SHARE`,[before.productId,target.warehouseId]);
    if (!product) invalid('返库商品或仓库不可用');
    await lockStockBalances(client,[{productId:before.productId,warehouseId:target.warehouseId}]);
    const cost = calculateAmount(target.unitCost,1n,input.quantityBase);
    const {rows:[batch]} = await client.query<BatchRow>(`INSERT INTO inventory_batches
      (id,product_id,warehouse_id,source_kind,independent_disposition_id,received_at,cost_unit_id,multiplier_snapshot,
       input_unit_cost,initial_quantity_base,remaining_quantity_base,initial_cost_amount,remaining_cost_amount)
      VALUES ($1,$2,$3,'independent_return',$4,clock_timestamp(),$5,1,$6,$7,$7,$8,$8) RETURNING *`,
      [randomUUID(),before.productId,target.warehouseId,id,product.base_unit_id,target.unitCost,input.quantityBase,formatMoney(cost)]);
    await recordMovement(context,{batch:batch!,quantityDelta:BigInt(input.quantityBase),costDelta:cost,
      sourceKind:'independent_return',sourceId:returnId,sourceLineId:id,effectSlot:'restock'});
  }
  const after=await getIndependentReturn(client,returnId);
  await appendAudit(context,{entityType:'independent_return',entityId:returnId,oldVersion:before.version,newVersion:after.version,before,after});
  return after;
}
