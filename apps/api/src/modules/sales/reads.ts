import type {SchemaValue} from '@huoyoupu/contracts';
export {listOrders, listOrderLines} from './order-search.js';
import type {HistoricalPriceLookup} from '../catalog/service.js';
import {fail,getOrder,isDraftOperation,timestamp,type Sql} from './model.js';

function cursor(value:string|undefined,scope:string):string|undefined{
 if(!value)return;try{const parsed:unknown=JSON.parse(Buffer.from(value,'base64url').toString());if(!Array.isArray(parsed)||parsed.length!==2||parsed[0]!==scope||typeof parsed[1]!=='string'||!/^[0-9a-f-]{36}$/i.test(parsed[1]))throw new Error();return parsed[1];}catch{return fail('INVALID_REQUEST','分页游标无效或条件已变化',400);}
}
const encode=(scope:string,id:string)=>Buffer.from(JSON.stringify([scope,id])).toString('base64url');
export async function listRevisions(sql:Sql,id:string,options:{cursor?:string;limit?:number}={}):Promise<SchemaValue<'OrderRevisionPage'>>{
 const order=await getOrder(sql,id);const limit=options.limit??50;const scope=`revisions:${id}`;const after=cursor(options.cursor,scope);
 const result=await sql.query('SELECT r.*, op.kind AS operation_kind FROM order_revisions r JOIN business_operations op ON op.id=r.operation_id WHERE r.order_id=$1 AND ($2::uuid IS NULL OR r.id>$2) ORDER BY r.id LIMIT $3',[id,after??null,limit+1]);
 const items=result.rows.slice(0,limit).map(row=>({revisionId:row.id as string,revisionNo:Number(row.revision_no),createdAt:timestamp(row.created_at),changeReason:row.change_reason as string,createdBy:row.created_by as string,isDraftRevision:isDraftOperation(row.operation_kind),isCurrent:row.id===order.revisionId}));
 return{items,nextCursor:result.rows.length>limit?encode(scope,items.at(-1)!.revisionId):null,asOf:new Date().toISOString()};
}
/** Compute rounded micro-yuan with integer division before taking the ten newest usable rows. */
export const historicalPrice: HistoricalPriceLookup = async (sql, customerId, productId, unitId) => {
  const result = await sql.query(`
    WITH eligible AS (
      SELECT o.id AS order_id,o.order_no,o.confirmed_at,o.current_revision_id,l.line_id,l.id,l.position,
        l.net_amount-l.returned_net_amount AS net,l.quantity_base-l.returned_quantity_base AS qty,l.multiplier_snapshot
      FROM sales_orders o JOIN revision_lines l ON l.revision_id=o.current_revision_id
      WHERE o.customer_id=$1 AND o.status='confirmed' AND l.product_id=$2 AND l.unit_id=$3
        AND l.kind<>'return_history' AND l.quantity_base>l.returned_quantity_base
        AND l.unit_price>0 AND l.net_amount>l.returned_net_amount
    ), priced AS (
      SELECT *,div(net*multiplier_snapshot*2000000+qty,2::numeric*qty) AS micros FROM eligible
    )
    SELECT *, (micros*0.000001)::numeric(20,6)::text AS price,
      (confirmed_at AT TIME ZONE 'Asia/Shanghai')::date::text AS business_date
    FROM priced WHERE micros BETWEEN 1 AND 99999999999999999999
    ORDER BY confirmed_at DESC,order_id DESC,position DESC,id DESC LIMIT 10`, [customerId, productId, unitId]);
  return result.rows.map(row => ({
    source: 'history', unitPrice: row.price, sourceOrderId: row.order_id, sourceOrderNo: row.order_no,
    sourceRevisionId: row.current_revision_id, sourceLineId: row.line_id, sourceDate: row.business_date,
    sourcePrecision: 'instant', sourceConfirmedAt: timestamp(row.confirmed_at), sourceNetAmount: row.net,
  }));
};
