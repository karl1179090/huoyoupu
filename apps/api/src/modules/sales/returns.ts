import {randomUUID} from 'node:crypto';
import {validateSchema,type SchemaValue} from '@huoyoupu/contracts';
import {allocateFromSource,normalizePackageQuantity} from '@huoyoupu/money';
import {AppError} from '../../lib/errors.js';
import type {OperationContext} from '../../lib/security.js';
import type {FinancePort} from '../finance/port.js';
import {lockStockBalances,restoreInventory} from '../inventory/stock.js';
import {returnAmounts} from './amounts.js';
import {claimCost,selectForLine,sources} from './allocations.js';
import {baseCount,cents,fail,loadLines,lockOrder,money,orderHeader,requireState,returnableQuantity,sum,timestamp,type PreparedLine,type Sql} from './model.js';

type SalesReturn = SchemaValue<'SalesReturn'>;
type ReturnLine = SchemaValue<'ReturnLineRead'>;
type ReturnHeader = Omit<SalesReturn,'returnAmount'|'costCreditAmount'|'lines'|'confirmedAt'> & {confirmedAt:Date};

// Fetch the page as a set. Names come from the exact source revision, including before a line split.
async function readReturns(sql:Sql,ids:string[]):Promise<SalesReturn[]>{
 if(!ids.length)return [];
 const headers=await sql.query<ReturnHeader>(`
  SELECT r.id,r.return_no AS "returnNo",r.order_id AS "orderId",r.source_revision_id AS "sourceRevisionId",
   o.version::float8 AS "orderVersion",r.version::float8 AS version,r.status,r.confirmed_at AS "confirmedAt",r.reason,
   r.customer_id_at_confirmation AS "customerIdAtConfirmation",r.customer_name_at_confirmation AS "customerNameAtConfirmation",
   COALESCE((SELECT sum(amount) FROM cash_events WHERE related_return_id=r.id AND kind='refund' AND status='active'),0.00) AS "refundedAmount"
  FROM sales_returns r JOIN sales_orders o ON o.id=r.order_id
  WHERE r.id=ANY($1::uuid[]) ORDER BY array_position($1::uuid[],r.id)`,[ids]);
 const rows=await sql.query<ReturnLine & {returnId:string}>(`
  SELECT l.return_id AS "returnId",l.id,l.order_line_id AS "lineId",l.quantity_base::float8 AS "quantityBase",
   package_quantity_json(l.input_quantity) AS quantity,l.input_unit_id AS "unitId",l.multiplier_snapshot::float8 AS "multiplierBase",
   l.return_amount AS "returnAmount",l.cost_credit_amount AS "costCreditAmount",
   l.restock_disposition AS "restockDisposition",l.restocked_quantity_base::float8 AS "restockedQuantityBase",
   v.snapshot->>'productName' AS "productName",v.snapshot->>'unitName' AS "unitName",
   v.snapshot->>'warehouseName' AS "warehouseName",
   jsonb_agg(jsonb_build_object(
    'id',a.id,'saleAllocationId',s.id,'batchId',s.batch_id,'warehouseId',b.warehouse_id,
    'quantityBase',a.quantity_base,'returnAmount',a.return_amount::text,
    'costCreditAmount',a.cost_credit_amount::text,'restockedQuantityBase',a.restocked_quantity_base
   ) ORDER BY a.id) AS allocations
  FROM return_lines l JOIN revision_lines v ON v.id=l.source_revision_line_id
  JOIN return_allocations a ON a.return_line_id=l.id
  JOIN sale_allocations s ON s.id=a.sale_allocation_id JOIN inventory_batches b ON b.id=s.batch_id
  WHERE l.return_id=ANY($1::uuid[]) GROUP BY l.id,v.id ORDER BY v.position`,[ids]);
 const byReturn=new Map<string,ReturnLine[]>();
 for(const {returnId,...line} of rows.rows){
  const lines=byReturn.get(returnId)??[];lines.push(line);byReturn.set(returnId,lines);
 }
 return headers.rows.map(header=>{
  const lines=byReturn.get(header.id)??[];
  return {...header,confirmedAt:timestamp(header.confirmedAt),lines,
   returnAmount:money(sum(lines.map(line=>cents(line.returnAmount)))),
   costCreditAmount:money(sum(lines.map(line=>cents(line.costCreditAmount))))};
 });
}

export async function getReturn(sql:Sql,id:string):Promise<SalesReturn>{
 const [record]=await readReturns(sql,[id]);
 return record??fail('NOT_FOUND','退货不存在',404);
}

function checkReturnLines(lines:PreparedLine[],input:SchemaValue<'ReturnInput'>,actualVersion:number){
 const byId=new Map(lines.map(line=>[line.dto.id,line]));
 const seen=new Set<string>(),invalid:string[]=[],exceeded:string[]=[];
 const checked=[];
 for(const requested of input.lines){
  const {lineId}=requested;
  if(seen.has(lineId))fail('INVALID_REQUEST','退货明细不能重复',400);
  seen.add(lineId);
  const line=byId.get(lineId);
  if(!line||line.dto.readOnly){invalid.push(lineId);continue;}
  if('unitId'in requested&&requested.unitId!==line.dto.unitId)invalid.push(lineId);
  else{
   const quantityBase='quantityBase'in requested?requested.quantityBase:baseCount(requested.quantity,line.dto.multiplierBase);
   if(quantityBase>returnableQuantity(line.dto))exceeded.push(lineId);
   const packageInput='quantity'in requested
    ? [normalizePackageQuantity(requested.quantity),requested.unitId,line.dto.multiplierBase]
    : [null,null,null];
   checked.push({...requested,line,quantityBase,packageInput});
  }
 }
 // Even when a concurrent return advanced the version, identify every exhausted source.
 const relatedIds=[...invalid,...exceeded];
 if(exceeded.length)throw new AppError('RETURN_EXCEEDS_SOURCE',422,'退货数量超过剩余可退数量，请刷新',{relatedIds});
 if(input.expectedVersion!==actualVersion)throw new AppError('VERSION_CONFLICT',409,'订单已变化，请刷新',{
  expectedVersion:input.expectedVersion,actualVersion,...(invalid.length?{relatedIds}:{})
 });
 if(invalid.length)throw new AppError('RELATED_RECORD_CONFLICT',409,'退货必须选择当前可退原行',{relatedIds});
 return checked;
}

export async function confirmReturn(context:OperationContext,orderId:string,input:SchemaValue<'ReturnInput'>,finance:FinancePort):Promise<SchemaValue<'SalesReturn'>>{
 const order=await lockOrder(context.client,orderId);requireState(order,'confirmed');
 const lines=checkReturnLines(await loadLines(context.client,order.current_revision_id),input,Number(order.version));
 const header=await orderHeader(context.client,order.current_revision_id);
 await finance.lockAccounts(context.client,[order.customer_id]);
 const all=await sources(context.client,orderId,true);const id=randomUUID();
 const record=(await context.client.query(`INSERT INTO sales_returns(id,return_no,order_id,source_revision_id,customer_id_at_confirmation,customer_name_at_confirmation,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING confirmed_at`,[id,`R-${id}`,orderId,order.current_revision_id,order.customer_id,header.deliverySnapshot.customerName,context.operationId,input.reason])).rows[0]!;
 let credit=0n;
 for(const requested of lines){
  const {line}=requested;
  const {net,subtotal,discount}=returnAmounts({quantity:BigInt(line.dto.quantityBase),subtotal:cents(line.dto.subtotalAmount),net:cents(line.dto.netAmount),returnedQuantity:BigInt(line.dto.returnedQuantityBase),returnedSubtotal:cents(line.returnedSubtotal),returnedNet:cents(line.returnedNet)},BigInt(requested.quantityBase));
  let chosen;
  try{chosen=selectForLine(line,all,requested.quantityBase,requested.allocationSelections);}
  catch(error){
   if(error instanceof AppError)throw new AppError(error.code,error.status,error.message,{relatedIds:[requested.lineId]});
   throw error;
  }
  let allocatedQuantity=0n;let allocatedAmount=0n;const lineId=randomUUID();let cost=0n;
  const allocationRecords=[];
  for(const choice of chosen){
   const netShare=allocateFromSource({quantity:BigInt(requested.quantityBase),amount:net,allocatedQuantity,allocatedAmount},BigInt(choice.quantityBase));allocatedQuantity=netShare.source.allocatedQuantity;allocatedAmount=netShare.source.allocatedAmount;
   const source=all.find(s=>s.id===choice.allocationId)!;const amount=claimCost(source,BigInt(choice.quantityBase));cost+=amount;const allocationId=randomUUID();
   source.returned_quantity_base=(BigInt(source.returned_quantity_base)+BigInt(choice.quantityBase)).toString();source.return_credit_cost_amount=money(cents(source.return_credit_cost_amount)+amount);
   await context.client.query('UPDATE sale_allocations SET returned_quantity_base=$2,return_credit_cost_amount=$3,version=version+1 WHERE id=$1',[source.id,source.returned_quantity_base,source.return_credit_cost_amount]);
   allocationRecords.push({id:allocationId,source,quantity:choice.quantityBase,cost:money(amount),net:money(netShare.amount)});
  }
  await context.client.query(`INSERT INTO return_lines(id,return_id,order_line_id,source_revision_line_id,quantity_base,return_amount,subtotal_credit_amount,discount_credit_amount,cost_credit_amount,restock_disposition,input_quantity,input_unit_id,multiplier_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[lineId,id,line.dto.id,line.rowId,requested.quantityBase,money(net),money(subtotal),money(discount),money(cost),requested.restockDisposition??'pending',...requested.packageInput]);
  for(const a of allocationRecords){
   await context.client.query(`INSERT INTO return_allocations(id,return_line_id,sale_allocation_id,quantity_base,return_amount,cost_credit_amount) VALUES($1,$2,$3,$4,$5,$6)`,[a.id,lineId,a.source.id,a.quantity,a.net,a.cost]);
   if(requested.restockDisposition==='not_returning')await context.client.query(`INSERT INTO inventory_loss_entries(id,source_kind,source_id,source_line_id,batch_id,amount,effective_at,operation_id) VALUES(gen_random_uuid(),'return_not_returning',$1,$2,$3,$4,$5,$6)`,[id,a.id,a.source.batch_id,a.cost,record.confirmed_at,context.operationId]);
  }
  await context.client.query(`UPDATE revision_lines SET returned_quantity_base=returned_quantity_base+$2,returned_net_amount=returned_net_amount+$3,returned_subtotal_amount=returned_subtotal_amount+$4,returned_discount_amount=returned_discount_amount+$5,returned_cost_amount=returned_cost_amount+$6 WHERE id=$1`,[line.rowId,requested.quantityBase,money(net),money(subtotal),money(discount),money(cost)]);credit+=net;
 }
 await context.client.query('UPDATE sales_orders SET version=version+1,updated_at=clock_timestamp() WHERE id=$1',[orderId]);
 await finance.applyCommercial(context.client,{operationId:context.operationId,actorId:context.actor.id,orderId,changes:[{customerId:order.customer_id,kind:'return',sourceId:id,sourceVersion:1,amountSigned:-credit,effectiveAt:record.confirmed_at}]});
 return getReturn(context.client,id);
}

export async function recordRestock(context:OperationContext,id:string,input:SchemaValue<'RestockInput'>):Promise<SchemaValue<'Restock'>>{
 const initial=(await context.client.query('SELECT order_id FROM sales_returns WHERE id=$1',[id])).rows[0];if(!initial)fail('NOT_FOUND','退货不存在',404);
 await lockOrder(context.client,initial.order_id);
 const r=(await context.client.query('SELECT * FROM sales_returns WHERE id=$1 FOR UPDATE',[id])).rows[0]!;
 if(Number(r.version)!==input.expectedVersion)fail('VERSION_CONFLICT','退货状态已变化');if(r.status!=='confirmed')fail('ORDER_STATE_CONFLICT','已被作废吸收的退货不能继续返库');
 const at=new Date(input.restockedAt);if(at>new Date())fail('INVALID_REQUEST','实际返库时间不能晚于当前时间',422);
 const rows=(await context.client.query(`SELECT a.*,l.return_id,l.restock_disposition,s.batch_id,b.product_id,b.warehouse_id FROM return_allocations a JOIN return_lines l ON l.id=a.return_line_id JOIN sale_allocations s ON s.id=a.sale_allocation_id JOIN inventory_batches b ON b.id=s.batch_id WHERE l.return_id=$1 ORDER BY a.id`,[id])).rows;
 await lockStockBalances(context.client,rows.map(a=>({productId:a.product_id,warehouseId:a.warehouse_id})));
 await sources(context.client,r.order_id,true);
 const eventId=randomUUID();const event=(await context.client.query(`INSERT INTO restock_events(id,return_id,restocked_at,operator_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6) RETURNING recorded_at`,[eventId,id,at,context.actor.id,context.operationId,input.reason??''])).rows[0]!;
 const seen=new Set<string>();const selections=[];const result=[];
 for(const requested of input.lines){
  if(seen.has(requested.returnAllocationId))fail('INVALID_REQUEST','返库来源不能重复',400);seen.add(requested.returnAllocationId);
  const a=rows.find(row=>row.id===requested.returnAllocationId);if(!a||requested.quantityBase>Number(a.quantity_base)-Number(a.restocked_quantity_base))fail('RETURN_EXCEEDS_SOURCE','返库数量超过该退货来源剩余数量',422);
  const cost=allocateFromSource({quantity:BigInt(a.quantity_base),amount:cents(a.cost_credit_amount),allocatedQuantity:BigInt(a.restocked_quantity_base),allocatedAmount:cents(a.restocked_cost_amount)},BigInt(requested.quantityBase)).amount;
  const amount=money(cost);selections.push({allocationId:a.sale_allocation_id,quantityBase:requested.quantityBase,costAmount:amount});result.push({returnAllocationId:a.id,quantityBase:requested.quantityBase,costAmount:amount});
  await context.client.query('INSERT INTO restock_lines(id,restock_event_id,return_allocation_id,quantity_base,cost_amount) VALUES(gen_random_uuid(),$1,$2,$3,$4)',[eventId,a.id,requested.quantityBase,amount]);
  await context.client.query('UPDATE return_allocations SET restocked_quantity_base=restocked_quantity_base+$2,restocked_cost_amount=restocked_cost_amount+$3 WHERE id=$1',[a.id,requested.quantityBase,amount]);
  await context.client.query('UPDATE return_lines SET restocked_quantity_base=restocked_quantity_base+$2,version=version+1 WHERE id=$1',[a.return_line_id,requested.quantityBase]);
  await context.client.query('UPDATE sale_allocations SET restocked_quantity_base=restocked_quantity_base+$2,restocked_cost_amount=restocked_cost_amount+$3,version=version+1 WHERE id=$1',[a.sale_allocation_id,requested.quantityBase,amount]);
  if(a.restock_disposition==='not_returning')await context.client.query(`INSERT INTO inventory_loss_entries(id,source_kind,source_id,source_line_id,batch_id,amount,effective_at,operation_id) VALUES(gen_random_uuid(),'return_loss_restock',$1,$2,$3,$4,$5,$6)`,[eventId,a.id,a.batch_id,money(-cost),at,context.operationId]);
 }
 await restoreInventory(context,{sourceKind:'return_restock',sourceId:eventId,selections});
 await context.client.query('UPDATE sales_returns SET version=version+1 WHERE id=$1',[id]);
 return{id:eventId,returnId:id,returnVersion:Number(r.version)+1,restockedAt:timestamp(at),recordedAt:timestamp(event.recorded_at),lines:result};
}
export async function listOrderReturns(sql:Sql,orderId:string,options:{limit?:number;cursor?:string}={}):Promise<SchemaValue<'ReturnPage'>>{
 const limit=options.limit??50;let after:string|null=null;
 if(options.cursor){
  try{
   const parsed:unknown=JSON.parse(Buffer.from(options.cursor,'base64url').toString());
   if(!Array.isArray(parsed)||parsed.length!==2||parsed[0]!==orderId||!validateSchema('Id',parsed[1]))throw new Error();
   after=parsed[1];
  }catch{fail('INVALID_REQUEST','退货分页游标无效',400);}
 }
 const {rows}=await sql.query<{id:string}>(`
  SELECT id FROM sales_returns WHERE order_id=$1 AND ($2::uuid IS NULL OR
   (confirmed_at,id)<(SELECT confirmed_at,id FROM sales_returns WHERE order_id=$1 AND id=$2))
  ORDER BY confirmed_at DESC,id DESC LIMIT $3`,[orderId,after,limit+1]);
 const items=await readReturns(sql,rows.slice(0,limit).map(row=>row.id));
 return{items,nextCursor:rows.length>limit?Buffer.from(JSON.stringify([orderId,items.at(-1)!.id])).toString('base64url'):null,asOf:new Date().toISOString()};
}
