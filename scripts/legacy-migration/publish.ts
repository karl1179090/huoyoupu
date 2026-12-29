import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {createCustomer, createProduct, createWarehouse, createUnit} from '../../apps/api/src/modules/catalog/service.js';
import {recordOpeningItems} from '../../apps/api/src/modules/finance/opening-items.js';
import {createReceipt} from '../../apps/api/src/modules/inventory/service.js';
import {saveSupplier} from '../../apps/api/src/modules/purchase/suppliers.js';
import {recordSupplierOpeningItems} from '../../apps/api/src/modules/purchase/settlements.js';
import {importLegacyDocument, recordLegacyCoverage} from '../../apps/api/src/modules/legacy/import.js';
import {appendAudit} from '../../apps/api/src/lib/audit.js';
import type {Actor} from '../../apps/api/src/lib/security.js';
import {canonical, cents, digest, money} from './input.js';
import {validDocuments,type Line,type Plan} from './plan.js';

const key=(...args:(string|number)[])=>canonical(args);
export const lastDay=(plan:Plan)=>plan.manifest.workbooks.map(book=>book.to).sort().at(-1)!;
export const finalAccounts=(plan:Plan)=>plan.accounts.filter(a=>a.end===lastDay(plan));
export type Mapping={kind:string;source_key:string;target_id:string;evidence:object};

export async function publish(client:PoolClient,plan:Plan,batchId:string,actorId:string) {
  const {source,cutoff}=plan.manifest;
  const actor=(await client.query<Actor>(`SELECT id,login_name AS "loginName",role,active,version::int
    FROM users WHERE id=$1 AND active AND role='admin'`,[actorId])).rows[0];
  if (!actor) throw Error('需要有效管理员');
  const mappings:Mapping[]=[];
  const ids=new Map<string,string>();
  function link(kind:string,code:string,id:string,evidence:object) {
    ids.set(key(kind,code),id);
    mappings.push({kind,source_key:code,target_id:id,evidence});
  }
  function id(kind:string,code:string) {
    const value=ids.get(key(kind,code));
    if (!value) throw Error('核准映射不完整');
    return value;
  }
  async function operation() {
    const operationId=randomUUID();
    await client.query(`INSERT INTO business_operations(id,kind,actor_id,entity_id)
      VALUES($1,'legacy_migration',$2,$3)`,[operationId,actorId,batchId]);
    return {client,actor:actor!,operationId};
  }
  const context=await operation();
  const units=new Map<string,string>();
  for (const row of plan.masters) {
    const f=row.fields, code=f.编号!, name=f.名称!, phone=f.电话??'';
    if (row.sheet==='商品') {
      const product=await createProduct(client,{code,name,specification:f.规格??'',brand:f.品牌??'',category:f.分类??'',
        baseUnit:{name:f.单位!,defaultSalePrice:f.零售价||null,wholesalePrice:f.批发价||null,
          keyAccountPrice:f.大客户价||null,defaultReceiptCost:f.采购价||null}});
      link(row.sheet,code,product.id,row);
      units.set(key(code,f.单位!,1),product.baseUnitId);
      units.set(key(code),product.baseUnitId);
    } else if (row.sheet==='客户') {
      const c=await createCustomer(client,{code,name,contactName:f.联系人??'',phone,notes:f.备注??''});
      link(row.sheet,code,c.id,row);
    } else {
      const s=await saveSupplier(client,{code,name,contact:f.联系人??'',phone,address:f.地址??'',note:f.备注??''});
      link(row.sheet,code,s.id,row);
    }
  }
  const active=validDocuments(plan);
  const warehouses=new Set([...plan.snapshots.filter(s=>s.line).map(s=>s.row.fields.仓库),...active.map(d=>d.rows[0]!.fields.仓库)]);
  for (const name of warehouses) if (name) {
    const w=await createWarehouse(client,{code:name,name});
    link('仓库',name,w.id,{name});
  }

  const covered=new Set<string>();
  for (const book of plan.manifest.workbooks) {
    if (covered.has(book.from)) continue;
    covered.add(book.from);
    const end=new Date(Date.parse(book.to+'T00:00:00+08:00')+86400000);
    await recordLegacyCoverage(client,{source,batchId,coveredFrom:book.from+'T00:00:00+08:00',
      coveredUntil:new Date(Math.min(+end,Date.parse(cutoff))).toISOString(),cutoverAt:cutoff});
  }
  async function unitIdFor(line:Line) {
    if (line.multiplier===null) return null;
    const name=line.mappedUnit??line.row.fields.单位!, k=key(line.product,name,line.multiplier);
    if (!units.has(k)) {
      const unit=await createUnit(client,id('商品',line.product),{name,multiplierBase:line.multiplier,defaultSalePrice:null});
      units.set(k,unit.id);
    }
    return units.get(k)!;
  }
  for (const doc of plan.documents) {
    if (doc.cancelled) {
      link('excluded_'+doc.kind,doc.originalNo,batchId,{status:doc.rows[0]!.fields.状态,rows:doc.rows});
      continue;
    }
    const party=id(doc.account,doc.party), head=doc.rows[0]!.fields;
    const warehouseId=head.仓库?id('仓库',head.仓库):null;
    const lines=[];
    for (const line of doc.lines) {
      const f=line.row.fields, productId=id('商品',line.product), unitName=f.单位!;
      const unitId=await unitIdFor(line);
      lines.push({productId,unitId,warehouseId,productName:f.商品名称??'',specification:f.规格??'',unitName,
        quantityText:f.数量!,quantityBase:line.quantityBase,multiplierBase:line.multiplier,
        unitPrice:f.单价||null,amount:money(cents(f.金额!)),verified:unitId!==null && !line.pendingReturn && !line.disputedPrice,evidence:line.row});
    }
    const documentId=await importLegacyDocument(client,{batchId,source,kind:doc.kind,originalNo:doc.originalNo,
      businessDate:doc.date,...(doc.account==='客户'?{customerId:party}:{supplierId:party}),warehouseId,
      partyName:head[doc.account+'名称']??'',originalStatus:head.状态??'',amount:doc.amount,lines,evidence:doc.rows[0]!});
    link(doc.kind,doc.originalNo,documentId,{file:doc.rows[0]!.file,rows:doc.rows.map(r=>r.row)});
  }
  const counts=new Map<string,number>();
  for (const {row,line,party} of plan.snapshots) {
    const kind=row.sheet==='库存'?'stock':row.sheet==='客户欠款'?'customer_balance':'supplier_balance';
    const businessDate=plan.manifest.workbooks[row.file]!.to;
    const hash=digest(canonical([businessDate,row.sheet,row.fields]));
    const occurrence=(counts.get(hash)??0)+1;
    counts.set(hash,occurrence);
    const originalNo=hash+'-'+occurrence;
    const amount=money(cents((kind==='stock'?row.fields.金额:row.fields.余额)!));
    const target=line?{warehouseId:id('仓库',row.fields.仓库!),lines:[{
      productId:id('商品',line.product),unitId:await unitIdFor(line),unitName:row.fields.单位!,
      productName:row.fields.商品名称??'',quantityText:row.fields.数量!,quantityBase:line.quantityBase,
      multiplierBase:line.multiplier,amount,evidence:row,verified:line.quantityBase!==null,
    }]}:kind==='customer_balance'?{customerId:id('客户',party!)}:{supplierId:id('供应商',party!)};
    const documentId=await importLegacyDocument(client,{batchId,source,kind,originalNo,businessDate,amount,evidence:row,...target});
    link(kind,originalNo,documentId,{file:row.file,row:row.row});
  }
  for (const s of plan.stocks) if (s.quantityBase>0) {
    const receipt=await createReceipt(await operation(),{kind:'opening',warehouseId:id('仓库',s.warehouse),
      receivedAt:new Date(cutoff).toISOString(),lines:[{productId:id('商品',s.product),unitId:units.get(key(s.product))!,
        quantity:s.quantityBase,unitCost:s.unitCost!}]});
    link('库存',key(s.warehouse,s.product),receipt.id,s);
  }
  for (const account of finalAccounts(plan)) {
    const customer=account.account==='客户';
    const items=account.items.map(item=>({
      ...(item.originalNo?{legacyDocumentId:id(customer?'sale':'purchase',item.originalNo)}:{}),
      businessDate:item.businessDate,amount:money(cents(item.amount)),reason:item.reason,
    }));
    if (!items.length && !customer) continue;
    const opening=customer?recordOpeningItems:recordSupplierOpeningItems;
    const openingId=await opening(client,(await operation()).operationId,id(account.account,account.party),
      {effectiveAt:cutoff,amount:account.closing,reason:'年度迁移核准期初',items});
    link(account.account+'期初',account.party,openingId,account);
  }
  await appendAudit(context,{entityType:'legacy_migration',entityId:batchId,
    after:{source,cutoff,documents:active.length,stocks:plan.stocks.length,accounts:finalAccounts(plan).length}});
  return mappings;
}
