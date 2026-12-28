import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseSchema} from '../../../packages/contracts/src/index.js';
import {apiFixture,password,writeHeaders} from '../../../apps/api/test/helpers.js';

const config={paper:{size:'A4',orientation:'portrait',marginMm:10},headerFields:['companyName','customerName','deliveryAddress','orderNo'],columns:[{field:'productName',label:'商品',widthMm:100,align:'left'},{field:'quantity',label:'数量',widthMm:20,align:'right'},{field:'netAmount',label:'金额',widthMm:70,align:'right'}],minRowHeightMm:6,showRemark:true};
function absentCosts(value:unknown):void{if(Array.isArray(value))value.forEach(absentCosts);else if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){assert.ok(!/cost|profit/i.test(key),key);absentCosts(child);}}

test('independent printing: template history, role projection, current-revision status and repeated print jobs have no commercial effects',async()=>{
 const f=await apiFixture();try{
  const admin=await f.login();const write=async(url:string,payload:unknown,status=201,who=admin,key=randomUUID())=>{const r=await f.app.inject({method:/^\/api\/v1\/print-jobs\/[^/]+\/status$/.test(url)?'PATCH':'POST',url,headers:writeHeaders(who,key),payload});assert.equal(r.statusCode,status,r.body);return r;};
  const get=async(url:string,who=admin)=>{const r=await f.app.inject({url,headers:{cookie:who.cookie}});assert.equal(r.statusCode,200,r.body);return r.json();};
  const template=parseSchema('PrintTemplate',(await write('/api/v1/print-templates',{name:'独立长单模板',config})).json());
  const tooWide=await write('/api/v1/print-templates',{name:'超宽',config:{...config,columns:[{...config.columns[0],widthMm:191}]}},422);assert.equal(tooWide.json().code,'PRINT_LAYOUT_INVALID');
  const beforeCount=(await f.pool.query('SELECT count(*) FROM print_template_versions')).rows[0].count;
  const forbidden=await f.app.inject({method:'POST',url:'/api/v1/print-templates',headers:writeHeaders(admin),payload:{name:'禁止成本',config:{...config,columns:[{...config.columns[0],field:'costAmount'}]}}});assert.ok([400,422].includes(forbidden.statusCode),forbidden.body);assert.equal((await f.pool.query('SELECT count(*) FROM print_template_versions')).rows[0].count,beforeCount);
  const second=parseSchema('PrintTemplate',(await write(`/api/v1/print-templates/${template.id}/versions`,{expectedVersion:template.version,config:{...config,minRowHeightMm:8}})).json());assert.notEqual(second.currentTemplateVersionId,template.currentTemplateVersionId);assert.equal(second.currentTemplateVersionNo,2);
  const old=parseSchema('PrintTemplateVersion',await get(`/api/v1/print-templates/${template.id}/versions/${template.currentTemplateVersionId}`));assert.equal(old.config.minRowHeightMm,6);await assert.rejects(f.pool.query('UPDATE print_template_versions SET config_json=$1 WHERE id=$2',[JSON.stringify(config),old.id]));
  for(const name of ['print-worker','other-worker'])await write('/api/v1/users',{loginName:name,password,role:'employee'});const worker=await f.login('print-worker');const other=await f.login('other-worker');
  const c=(await write('/api/v1/customers',{code:'PRINT',name:'独立打印客户'})).json();await write(`/api/v1/customers/${c.id}/addresses`,{contactName:'虚构联系',address:'打印测试地址',isDefault:true});
  const p=(await write('/api/v1/products',{code:'PRINT',name:'长商品名称'.repeat(18),baseUnit:{name:'瓶',defaultSalePrice:'1'}})).json();const a=(await write('/api/v1/warehouses',{code:'PR-A',name:'主仓'})).json();const b=(await write('/api/v1/warehouses',{code:'PR-B',name:'副仓'})).json();
  for(const w of [a,b])await write('/api/v1/receipts',{kind:'opening',warehouseId:w.id,receivedAt:new Date().toISOString(),lines:[{productId:p.id,unitId:p.baseUnitId,quantity:100,unitCost:'0.5'}]});
  const lines=Array.from({length:32},(_,i)=>({clientLineId:`row${i}`,productId:p.id,warehouseId:i%2?a.id:b.id,unitId:p.baseUnitId,quantity:1,unitPrice:'1',allocationMode:'auto'}));
  const d=(await write('/api/v1/orders',{customerId:c.id,lines,discountAmount:'0.00',roundOffAmount:'0.00'})).json();const order=parseSchema('OrderAdmin',(await write(`/api/v1/orders/${d.id}/confirm`,{expectedVersion:d.version},200)).json());
  const dataUrl=`/api/v1/orders/${order.id}/print-data?revisionId=${order.revisionId}&templateVersionId=${old.id}`;
  for(const who of [admin,worker]){const data=parseSchema('PrintData',await get(dataUrl,who));absentCosts(data);assert.equal(data.order.lines.length,32);assert.equal(data.order.totalAmount,'32.00');assert.equal(data.order.lines.filter(l=>l.warehouseId===a.id).length,16);assert.equal(data.order.lines[0]!.productName,p.name);assert.equal(data.config.minRowHeightMm,6);assert.equal(data.isCurrentOrderRevision,true);}
  const inventory=(await f.pool.query('SELECT product_id,warehouse_id,quantity_base,cost_amount,version FROM stock_balances ORDER BY warehouse_id')).rows;
  const ledger=(await f.pool.query('SELECT * FROM customer_ledger_entries ORDER BY id')).rows;
  const jobs=[];
  for(let i=0;i<3;i++){const key=randomUUID();const input={orderRevisionId:order.revisionId,templateVersionId:old.id,clientPlatform:i===1?'mobile_web':'desktop_web'};const response=await write(`/api/v1/orders/${order.id}/print-jobs`,input,201,worker,key);const job=parseSchema('PrintJob',response.json());assert.equal(job.status,'requested');jobs.push(job);const replay=await write(`/api/v1/orders/${order.id}/print-jobs`,input,201,worker,key);assert.equal(replay.headers['idempotency-replayed'],'true');assert.deepEqual(replay.json(),job);}
  assert.equal((await f.pool.query('SELECT count(*) FROM print_jobs')).rows[0].count,'3');assert.equal((await get(`/api/v1/orders/${order.id}`,worker)).currentRevisionPrintStatus,'requested');
  const forbiddenStatus=await f.app.inject({method:'PATCH',url:`/api/v1/print-jobs/${jobs[2]!.id}/status`,headers:writeHeaders(other),payload:{status:'user_confirmed',note:'不能填写他人'}});assert.equal(forbiddenStatus.statusCode,403,forbiddenStatus.body);
  await write('/api/v1/users',{loginName:'print-manager',password,role:'admin'});const manager=await f.login('print-manager');const statusKey=randomUUID();const statusPayload={status:'client_error',note:'管理员填写他人打印状态'};await write(`/api/v1/print-jobs/${jobs[2]!.id}/status`,statusPayload,200,manager,statusKey);
  const downgrade=await f.app.inject({method:'PATCH',url:`/api/v1/users/${manager.user.id}`,headers:writeHeaders(admin),payload:{expectedVersion:manager.user.version,role:'employee'}});assert.equal(downgrade.statusCode,200,downgrade.body);
  const prohibitedReplay=await f.app.inject({method:'PATCH',url:`/api/v1/print-jobs/${jobs[2]!.id}/status`,headers:writeHeaders(manager,statusKey),payload:statusPayload});assert.equal(prohibitedReplay.statusCode,403,prohibitedReplay.body);assert.equal(prohibitedReplay.headers['idempotency-replayed'],undefined);
  await write(`/api/v1/print-jobs/${jobs[2]!.id}/status`,{status:'user_confirmed',note:'人工确认'},200,worker);assert.equal((await get(`/api/v1/orders/${order.id}`,worker)).currentRevisionPrintStatus,'user_confirmed');
  const after=parseSchema('OrderAdmin',await get(`/api/v1/orders/${order.id}`));
  const lastConfirmation = await f.pool.query<{at: Date}>(`
    SELECT max(e.recorded_at) AS at
    FROM print_job_status_events e JOIN print_jobs j ON j.id=e.job_id
    WHERE j.order_id=$1 AND e.new_status='user_confirmed'`, [order.id]);
  assert.equal(order.printSummary?.status, 'unprinted');
  assert.deepEqual(after.printSummary, {
    status: 'printed', confirmedCount: 1, lastAttemptStatus: 'user_confirmed',
    lastConfirmedAt: lastConfirmation.rows[0]!.at.toISOString()
  });
  assert.deepEqual({...after, printSummary: order.printSummary, currentRevisionPrintStatus: order.currentRevisionPrintStatus},{...order,accountChanges:[]});assert.deepEqual((await f.pool.query('SELECT product_id,warehouse_id,quantity_base,cost_amount,version FROM stock_balances ORDER BY warehouse_id')).rows,inventory);assert.deepEqual((await f.pool.query('SELECT * FROM customer_ledger_entries ORDER BY id')).rows,ledger);
  const revised=parseSchema('OrderAdmin',(await write(`/api/v1/orders/${order.id}/revisions`,{expectedVersion:order.version,reason:'打印后改价',lineChanges:[{op:'set',lineId:order.lines[0]!.id,unitPrice:'2'}]})).json());assert.equal(revised.currentRevisionPrintStatus,'not_requested');assert.equal(revised.totalAmount,'33.00');
  const history=parseSchema('PrintData',await get(dataUrl,worker));assert.equal(history.isCurrentOrderRevision,false);assert.equal(history.order.totalAmount,'32.00');assert.equal(history.templateVersionId,old.id);absentCosts(history);
  const oldJob=parseSchema('PrintJob',(await write(`/api/v1/orders/${order.id}/print-jobs`,{orderRevisionId:order.revisionId,templateVersionId:old.id,clientPlatform:'desktop_web'},201,worker)).json());await write(`/api/v1/print-jobs/${oldJob.id}/status`,{status:'user_confirmed',note:'重打旧版'},200,admin);assert.equal((await get(`/api/v1/orders/${order.id}`,worker)).currentRevisionPrintStatus,'not_requested');
  const newJob=parseSchema('PrintJob',(await write(`/api/v1/orders/${order.id}/print-jobs`,{orderRevisionId:revised.revisionId,templateVersionId:second.currentTemplateVersionId,clientPlatform:'mobile_web'},201,worker)).json());await write(`/api/v1/print-jobs/${newJob.id}/status`,{status:'client_error',note:'虚构客户端失败'},200,worker);assert.equal((await get(`/api/v1/orders/${order.id}`,worker)).currentRevisionPrintStatus,'client_error');await write(`/api/v1/print-jobs/${newJob.id}/status`,{status:'user_cancelled',note:'人工取消'},200,worker);assert.equal((await get(`/api/v1/orders/${order.id}`,worker)).currentRevisionPrintStatus,'not_requested');
  const deniedTemplate=await f.app.inject({method:'POST',url:'/api/v1/print-templates',headers:writeHeaders(worker),payload:{name:'员工不可写',config}});assert.equal(deniedTemplate.statusCode,403,deniedTemplate.body);
  assert.deepEqual((await f.pool.query('SELECT product_id,warehouse_id,quantity_base,cost_amount,version FROM stock_balances ORDER BY warehouse_id')).rows,inventory);assert.equal((await f.pool.query('SELECT count(*) FROM cash_events')).rows[0].count,'0');const final=parseSchema('OrderAdmin',await get(`/api/v1/orders/${order.id}`));assert.equal(final.version,revised.version);assert.equal(final.revisionId,revised.revisionId);assert.equal(final.grossProfit,revised.grossProfit);
 }finally{await f.cleanup();}
});
