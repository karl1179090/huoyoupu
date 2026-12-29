import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withTransaction} from '@huoyoupu/database';
import {parseSchema} from '@huoyoupu/contracts';
import {apiFixture,writeHeaders} from './helpers.js';
import {recordOpeningItems} from '../src/modules/finance/opening-items.js';
import {importLegacyDocument,recordLegacyCoverage} from '../src/modules/legacy/import.js';

const effectiveAt='2026-01-01T00:00:00+08:00', occurredAt='2026-01-15T00:00:00+08:00';
const reason='合成期初对账',businessDate='2025-12-15';
async function setup(t:TestContext) {
  const f=await apiFixture();
  t.after(()=>f.cleanup());
  const auth=await f.login();
  const send=(path:string,payload:object,key=randomUUID())=>f.app.inject({
    method:'POST',url:'/api/v1'+path,payload,headers:writeHeaders(auth,key)
  });
  const post=async(path:string,payload:object,status=201,key=randomUUID())=>{
    const response=await send(path,payload,key);
    assert.equal(response.statusCode,status,path+' '+response.body);
    return response.json();
  };
  const get=async(path:string)=>{
    const response=await f.app.inject({url:'/api/v1'+path,headers:{cookie:auth.cookie}});
    assert.equal(response.statusCode,200,path+' '+response.body);
    return response.json();
  };
  const {id:customerId}=await post('/customers',{name:'合成客户',code:'LS'});
  const base='/customers/'+customerId;
  const {id:productId,baseUnitId:unitId}=await post('/products',{name:'虚构货品',code:'LP',baseUnit:{name:'件',defaultSalePrice:'10'}});
  const {id:warehouseId}=await post('/warehouses',{name:'虚构仓',code:'LW'});
  const sale=async(amount:string,day=businessDate,returned=0,verified=true)=>{
    const lineId=randomUUID();
    const legacyDocumentId=await withTransaction(f.pool,client=>importLegacyDocument(client,{
      source:'演练',kind:'sale',originalNo:randomUUID(),amount,customerId,businessDate:day,originalStatus:'旧标志',
      lines:[{id:lineId,productId,unitId,quantityBase:Number(amount)/10,amount,multiplierBase:1,unitPrice:'10',
        returnedQuantityBase:returned,returnedAmount:(returned*10).toFixed(2),verified}]
    }));
    return {lineId,item:{legacyDocumentId,businessDate:day,amount,reason}};
  };
  const opening=(amount:string,items:object[],status=201)=>post(base+'/opening-balance',{effectiveAt,reason,amount,items},status);
  const list=async()=>parseSchema('CustomerOpeningItemPage',await get(base+'/opening-items')).items;
  const cash={kind:'receipt',customerId,method:'cash',occurredAt,allocationMode:'manual'};
  const refund=(amount:string,status=201)=>post('/cash-events',{kind:'refund',customerId,amount,method:'cash',occurredAt:new Date().toISOString()},status);
  const reverse=(id:string)=>post('/cash-events/'+id+'/reverse',{expectedVersion:1,reason},200);
  const order=async()=>{
    await post(base+'/addresses',{contactName:'收货人',address:'演练地址',isDefault:true});
    await post('/receipts',{kind:'opening',warehouseId,receivedAt:effectiveAt,lines:[{productId,unitId,quantity:20,unitCost:'2'}]});
    const draft=await post('/orders',{customerId,discountAmount:'0.00',roundOffAmount:'0.00',
      lines:[{clientLineId:randomUUID(),warehouseId,productId,unitId,quantity:8,unitPrice:'10',allocationMode:'auto'}]});
    return post('/orders/'+draft.id+'/confirm',{expectedVersion:draft.version},200);
  };
  const returned={kind:'legacy',customerId,reason,verification:'核对收货凭单',expectedVersion:1};
  return {f,customerId,base,sale,opening,list,send,get,post,cash,reverse,refund,order,returned,warehouseId,productId,unitId};
}

test('两年度旧单与正式销售按原时间核销，冲正及并发指定收款',async t=>{
  const {f,customerId,sale,opening,list,send,post,get,cash,reverse,order}=await setup(t);
  const first=await sale('100.00','2024-12-31'),second=await sale('60.00');
  await opening('150.00',[first.item,second.item],422);
  await opening('160.00',[second.item,first.item]);
  const current=await order();
  const key=randomUUID(),payload={...cash,amount:'180.00',allocationMode:'auto'};
  const receipt=await post('/cash-events',payload,201,key);
  assert.deepEqual(receipt,await post('/cash-events',payload,201,key));
  assert.deepEqual(receipt.allocations.map((a:{amount:string})=>a.amount),['100.00','60.00','20.00']);
  assert.deepEqual((await list()).map(row=>[row.originalStatus,row.outstandingAmount]),[['旧标志','0.00'],['旧标志','0.00']]);
  assert.equal((await get('/orders/'+current.id+'/settlement')).summary.outstandingAmount,'60.00');
  await reverse(receipt.id);
  const [a,b]=await list();
  assert.equal(a!.outstandingAmount,'100.00');
  assert.equal(b!.outstandingAmount,'60.00');
  assert.equal(b!.allocations[1]!.reversesAllocationId,b!.allocations[0]!.id);
  const manual={...cash,amount:'60.00',allocations:[{openingItemId:b!.id,amount:'60.00',expectedVersion:b!.version}]};
  const other=await post('/customers',{name:'另一客户',code:'L2'});
  await post('/cash-events',{...manual,customerId:other.id},422);
  const results=await Promise.all([send('/cash-events',manual),send('/cash-events',manual)]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409]);
  assert.deepEqual((await list()).map(i=>i.outstandingAmount),['100.00','0.00']);
  assert.equal((await f.pool.query("SELECT count(*) FROM cash_events WHERE customer_id=$1 AND status='active'",[customerId])).rows[0].count,'1');
});

test('零额双向期初、独立差额及预存来源不会重复使用',async t=>{
  const {opening,list,post,base,cash,refund,reverse}=await setup(t);
  const balance=await opening('0.00',[{businessDate,reason,amount:'10.00'},{businessDate,reason,amount:'-10.00'}]);
  assert.equal(balance.unallocatedAmount,'10.00');
  assert.equal(balance.netBalance,'0.00');
  await refund('1.00',422);
  const [debit]= (await list()).filter(i=>i.amount==='10.00');
  await post(base+'/balance-applications',{expectedVersion:balance.version,allocations:[{openingItemId:debit!.id,expectedVersion:1,amount:'1.00'}]},422);
  await post('/cash-events',{...cash,amount:'10.00',allocationMode:'auto'});
  const event=await refund('10.00');
  assert.equal(event.balance.unallocatedAmount,'0.00');
  assert.ok(event.allocations[0].sourceOpeningItemId);
  await reverse(event.id);
  assert.equal((await list()).find(i=>i.amount==='-10.00')!.availableAmount,'10.00');
});

test('月结连接旧销售、旧收退款、期初及切换后资金，更正仅使旧快照过期',async t=>{
  const {f,customerId,opening,sale,post,get,base,cash,reverse}=await setup(t);
  const {item}=await sale('100.00');
  await withTransaction(f.pool,async client=>{
    await recordLegacyCoverage(client,{source:'演练',batchId:randomUUID(),coveredFrom:'2025-12-01T00:00:00+08:00',coveredUntil:effectiveAt,cutoverAt:effectiveAt});
    for (const amount of ['25.00','-5.00']) await importLegacyDocument(client,{customerId,source:'演练',kind:'receipt',originalNo:randomUUID(),businessDate,amount});
  });
  await opening('80.00',[{...item,amount:'80.00'}]);
  await post('/cash-events',{...cash,amount:'30.00',occurredAt:'2025-12-15T00:00:00Z'},422);
  const receipt=await post('/cash-events',{...cash,amount:'30.00',allocationMode:'auto'});
  const report=(periodStart:string,periodEnd='2026-02-01T00:00:00+08:00')=>post(base+'/statements',{periodStart,periodEnd});
  const start='2025-12-01T00:00:00+08:00';
  const before=await report(start,effectiveAt),cross=await report(start),after=await report(effectiveAt);
  assert.equal(before.closingBalance,'80.00');
  assert.equal(cross.salesAmount,'100.00');
  assert.equal(cross.receiptAmount,'55.00');
  assert.equal(cross.cutover.legacyReceipts,'25.00');
  assert.equal(cross.cutover.legacyRefunds,'5.00');
  assert.equal(cross.cutover.carryAmount,'80.00');
  assert.equal(cross.cutover.reconciliationDifference,'0.00');
  assert.equal(cross.closingBalance,'50.00');
  assert.equal(after.openingBalance,'80.00');
  assert.equal(after.salesAmount,'0.00');
  assert.equal(after.receiptAmount,'30.00');
  assert.equal(after.closingBalance,'50.00');
  assert.equal(after.rows[1].allocations[0].amount,'30.00');
  await reverse(receipt.id);
  assert.equal((await get('/statements/'+cross.id)).stale,true);
  assert.equal((await report(start)).closingBalance,'80.00');
});

test('已付款旧单支持部分返库、分次退款、凭据去重和未核实冻结',async t=>{
  const {f,post,get,sale,returned,warehouseId,refund,customerId,productId,unitId}=await setup(t);
  const {lineId}=await sale('100.00',businessDate,4);
  const input={...returned,legacyLineId:lineId,quantityBase:6,paymentEvidence:'已核对凭单 001',paidAmount:'60.00'};
  const key=randomUUID();
  const result=await post('/independent-returns',input,201,key);
  assert.deepEqual(await post('/independent-returns',input,201,key),result);
  assert.equal(result.amount,'60.00');
  assert.equal(result.availableAmount,'60.00');
  assert.equal(result.originalCost,null);
  assert.equal((await f.pool.query('SELECT count(*) FROM cash_events')).rows[0].count,'0');
  assert.equal((await f.pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count,'0');
  await post('/independent-returns',{...input,expectedVersion:2,quantityBase:1},422);
  const path='/independent-returns/'+result.id;
  const stockKey=randomUUID(); const disposition={expectedVersion:1,quantityBase:3,reason,warehouseId,unitCost:'3.333333'};
  const added=await post(path+'/dispositions',disposition,201,stockKey);
  assert.deepEqual(await post(path+'/dispositions',disposition,201,stockKey),added);
  assert.equal(added.pendingBase,3);
  assert.equal((await f.pool.query('SELECT remaining_cost_amount FROM inventory_batches')).rows[0].remaining_cost_amount,'10.00');
  await post(path+'/dispositions',{...disposition,expectedVersion:2,quantityBase:2});
  await post(path+'/dispositions',{expectedVersion:3,quantityBase:1,reason,skipRestock:true});
  assert.equal((await get(path)).skippedBase,1);
  await post(path+'/dispositions',{...disposition,expectedVersion:4},422);
  await refund('20.00');
  assert.equal((await get(path)).availableAmount,'40.00');
  const unlinked={kind:'unlinked',customerId,productId,unitId,quantityBase:2,unitPrice:'30',verification:'重复风险已核实',reason};
  await post('/independent-returns',{...unlinked,paymentEvidence:input.paymentEvidence,paidAmount:'60.00'},422);
  const held=await post('/independent-returns',unlinked);
  assert.equal(held.amount,'60.00');
  assert.equal(held.availableAmount,'0.00');
  await refund('40.00');
  await refund('0.01',422);
  assert.equal((await f.pool.query('SELECT sum(quantity_delta_base) FROM stock_movements')).rows[0].sum,'5');
});

test('旧单退货只释放原收款，不重复取得现金额度，拒绝未核实和并发超退',async t=>{
  const {sale,opening,cash,send,post,returned,refund,base,get,list}=await setup(t);
  const unverified=await sale('10.00',businessDate,0,false);
  await post('/independent-returns',{...returned,legacyLineId:unverified.lineId,quantityBase:1},422);
  const {lineId,item}=await sale('100.00',businessDate,4);
  await opening('60.00',[{...item,amount:'60.00'}]);
  await post('/cash-events',{...cash,allocationMode:'auto',amount:'60.00'});
  const input={...returned,legacyLineId:lineId,quantityBase:3,paymentEvidence:'有原收款',paidAmount:'30.00'};
  const results=await Promise.all([send('/independent-returns',input),send('/independent-returns',input)]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409]);
  assert.equal((await get(base+'/balance')).unallocatedAmount,'30.00');
  assert.equal((await list())[0]!.outstandingAmount,'0.00');
  await post('/independent-returns',{...input,expectedVersion:2,quantityBase:4},422);
  await refund('30.00');
  await refund('0.01',422);
});

test('分解负期初仅用一次，定向与正式单混合核销后按原来源冲正',async t=>{
  const {sale,opening,order,cash,post,get,base,list,reverse,refund}=await setup(t);
  const {item}=await sale('10.00');
  const before=await opening('-50.00',[item,{amount:'-60.00',reason,businessDate}]);
  assert.equal(before.unallocatedAmount,'60.00');
  assert.equal(before.creditBalance,'50.00');
  await refund('50.01',422);
  const current=await order();
  const debit=(await list()).find(i=>i.amount==='10.00')!;
  const allocations=[{openingItemId:debit.id,amount:'5.00',expectedVersion:debit.version},{orderId:current.id,amount:'20.00'}];
  await post('/cash-events',{...cash,amount:'24.99',allocations},422);
  const event=await post('/cash-events',{...cash,amount:'25.00',allocations});
  assert.equal(event.allocations[0].openingItemId,debit.id);
  assert.equal(event.allocations[1].orderId,current.id);
  assert.equal((await list()).find(i=>i.id===debit.id)!.outstandingAmount,'5.00');
  await reverse(event.id);
  assert.equal((await list()).find(i=>i.id===debit.id)!.outstandingAmount,'10.00');
  assert.equal((await get(base+'/balance')).unallocatedAmount,'60.00');
});

test('全局切换保护没有分项期初的客户，切换瞬间可收款且可冲正', async t => {
  const {f,base,post,get,cash,customerId,reverse}=await setup(t);
  const before='2025-12-31T23:59:59.999+08:00';
  await withTransaction(f.pool, client=>recordLegacyCoverage(client,{
    source:'零余额接管',batchId:randomUUID(),coveredFrom:'2025-01-01T00:00:00+08:00',
    coveredUntil:effectiveAt,cutoverAt:effectiveAt,
  }));
  await post('/cash-events',{...cash,amount:'20.00',occurredAt:before},422);
  const receipt=await post('/cash-events',{...cash,amount:'20.00',occurredAt:effectiveAt});
  await post('/cash-events',{kind:'refund',customerId,method:'cash',amount:'10.00',occurredAt:before},422);
  assert.equal((await get(base+'/balance')).netBalance,'-20.00');
  await reverse(receipt.id);
  assert.equal((await get(base+'/balance')).netBalance,'0.00');
  const counts=(await f.pool.query(`SELECT (SELECT count(*) FROM cash_events) AS cash,
    (SELECT count(*) FROM customer_ledger_entries) AS entries, (SELECT count(*) FROM opening_balances) AS openings`)).rows[0];
  assert.deepEqual(counts,{cash:'1',entries:'2',openings:'0'});
});

test('冲正按原现金日期检查全局封账，拒绝后保留原分配与月结快照',async t=>{
  const {f,base,post,get,cash}=await setup(t);
  await post(base+'/opening-balance',{amount:'30.00',effectiveAt:'2025-12-01T00:00:00+08:00',reason});
  const original=await post('/cash-events',{...cash,allocationMode:'auto',amount:'23.00',occurredAt:'2025-12-15T11:00:00+08:00'});
  assert.equal(original.allocations.length,1);
  const statement=await post(base+'/statements',{periodStart:'2025-12-01T00:00:00+08:00',periodEnd:effectiveAt});
  await withTransaction(f.pool,client=>recordLegacyCoverage(client,{
    source:'已封账',batchId:randomUUID(),coveredFrom:'2025-01-01T00:00:00+08:00',coveredUntil:effectiveAt,cutoverAt:effectiveAt,
  }));
  await post('/cash-events/'+original.id+'/reverse',{expectedVersion:1,reason},422);
  assert.equal((await get('/cash-events/'+original.id)).status,'active');
  assert.equal((await get(base+'/balance')).netBalance,'7.00');
  assert.deepEqual((await get('/cash-events/'+original.id)).allocations,original.allocations);
  assert.equal((await f.pool.query('SELECT count(*) FROM cash_reversals')).rows[0].count,'0');
  assert.deepEqual(await get('/statements/'+statement.id),statement);
});

test('零额空分组仍有切换边界，普通手动期初不自行封账',async t=>{
  const {f,base,customerId,post,cash,reverse}=await setup(t);
  const before='2025-12-12T00:00:00+08:00';
  await withTransaction(f.pool, async client=>{
    const operationId=randomUUID();
    await client.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'migration_demo',$2)",[operationId,f.admin.id]);
    await recordOpeningItems(client,operationId,customerId,{amount:'0.00',effectiveAt,reason,items:[]});
  });
  await post('/cash-events',{...cash,occurredAt:before,amount:'1.00'},422);
  const statement=await post(base+'/statements',{periodStart:before,periodEnd:occurredAt});
  assert.equal(statement.cutover.carryAmount,'0.00');
  assert.equal(statement.closingBalance,'0.00');
  const other=await post('/customers',{name:'手工往来',code:'MANUAL'});
  await post('/customers/'+other.id+'/opening-balance',{amount:'-10.00',effectiveAt,reason});
  const event=await post('/cash-events',{...cash,customerId:other.id,amount:'2.00',occurredAt:before});
  assert.equal((await reverse(event.id)).balance.netBalance,'-10.00');
});

test('跨年月结与余额报表共用快照，次年签认差额不倒灌且不重复结转',async t=>{
  const {f,customerId,base,post,opening,get,cash}=await setup(t);
  const batchId=randomUUID(),source='跨年对账';
  const start='2024-12-01T00:00:00+08:00',year='2025-01-01T00:00:00+08:00';
  const mid='2025-07-01T00:00:00+08:00',next='2026-02-01T00:00:00+08:00';
  const doc=(kind:'customer_balance'|'sale'|'receipt',businessDate:string,amount:string|null)=>
    withTransaction(f.pool,client=>importLegacyDocument(client,{
      source,batchId,customerId,originalNo:randomUUID(),kind,businessDate,amount,
    }));
  await withTransaction(f.pool,client=>recordLegacyCoverage(client,{
    source,batchId,coveredFrom:'2024-01-01T00:00:00+08:00',coveredUntil:effectiveAt,cutoverAt:effectiveAt,
  }));
  await doc('customer_balance','2024-12-31','100.00');
  await doc('sale','2025-02-01','80.00');
  await doc('receipt','2025-03-01','50.00');
  await doc('customer_balance','2025-12-31','160.00');
  await opening('160.00',[{businessDate,amount:'160.00',reason}]);
  const report=async(end:string)=>(await post('/reports/query',{
    kind:'customer_balances',pointAsOf:new Date(Date.parse(end)-1).toISOString(),filters:{customerIds:[customerId]},
  },200)).rows[0]?.netBalance;
  const statement=(periodStart:string,periodEnd:string,status=201)=>post(base+'/statements',{periodStart,periodEnd},status);
  const december=await statement(start,year);
  assert.equal(december.closingBalance,'100.00');
  assert.equal(december.closingBalance,await report(year));
  assert.equal(december.cutover.historyGaps,true);
  await statement('2024-11-01T00:00:00+08:00',start,422);
  const first=await statement(year,mid);
  assert.equal(first.openingBalance,'100.00');
  assert.equal(first.closingBalance,'130.00');
  assert.equal(first.closingBalance,await report(mid));
  assert.equal(first.cutover.reconciliationDifference,'0.00');
  assert.equal(first.cutover.historyGaps,false);
  const full=await statement(year,effectiveAt);
  assert.equal(full.openingBalance,'100.00');
  assert.equal(full.closingBalance,'160.00');
  assert.equal(full.closingBalance,await report(effectiveAt));
  assert.equal(full.cutover.reconciliationDifference,'30.00');
  assert.equal(full.salesAmount,'80.00');
  assert.equal(full.receiptAmount,'50.00');
  await post('/cash-events',{...cash,amount:'20.00'});
  const cross=await statement(year,next),after=await statement(effectiveAt,next);
  assert.equal(cross.cutover.reconciliationDifference,'30.00');
  assert.equal(cross.closingBalance,'140.00');
  assert.equal(after.openingBalance,'160.00');
  assert.equal(after.cutover.reconciliationDifference,'0.00');
  assert.equal(after.closingBalance,cross.closingBalance);
  await doc('sale','2025-05-07',null);
  assert.equal((await get('/statements/'+december.id)).stale,false);
  const stale=await get('/statements/'+first.id);
  assert.equal(stale.stale,true);
  assert.equal(stale.closingBalance,'130.00');
  await statement(year,mid,422);
  assert.equal((await statement(year,effectiveAt)).cutover.historyGaps,true);
});

test('有两端余额仍标记期间断档，不用以后的结转为缺失月生成快照', async t=>{
  const {f,customerId,base,post,opening}=await setup(t);
  const source='断档对账',batchId=randomUUID();
  const year='2025-01-01T00:00:00+08:00',mid='2025-07-01T00:00:00+08:00';
  await withTransaction(f.pool,async client=>{
    for (const [coveredFrom,coveredUntil] of [['2024-01-01T00:00:00+08:00',year],['2025-06-01T00:00:00+08:00',effectiveAt]] as const) {
      await recordLegacyCoverage(client,{source,batchId,coveredFrom,coveredUntil,cutoverAt:effectiveAt});
    }
    for (const [businessDate,amount] of [['2024-12-31','100.00'],['2025-06-30','70.00']] as const) {
      await importLegacyDocument(client,{source,batchId,customerId,kind:'customer_balance',businessDate,amount,originalNo:randomUUID()});
    }
  });
  await opening('70.00',[{businessDate,amount:'70.00',reason}]);
  await post(base+'/statements',{periodStart:year,periodEnd:'2025-05-01T00:00:00+08:00'},422);
  const result=await post(base+'/statements',{periodStart:year,periodEnd:mid});
  assert.equal(result.openingBalance,'100.00');
  assert.equal(result.closingBalance,'70.00');
  assert.equal(result.cutover.reconciliationDifference,'-30.00');
  assert.equal(result.cutover.historyGaps,true);
});
