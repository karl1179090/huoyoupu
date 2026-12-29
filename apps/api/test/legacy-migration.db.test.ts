import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {withTransaction} from '@huoyoupu/database';
import {createDraft} from '../src/modules/sales/drafts.js';
import {confirmOrder} from '../src/modules/sales/confirm.js';
import {financePort} from '../src/modules/finance/core.js';
import {recordCash} from '../src/modules/finance/cash.js';
import {createIndependentReturn} from '../src/modules/finance/independent-returns.js';
import {queryReport} from '../src/modules/reporting/service.js';
import {pay} from '../src/modules/purchase/settlements.js';
import type {OperationContext} from '../src/lib/security.js';
import {createTestDatabase} from '@huoyoupu/database/testing';
import {apply,release,rollback,simulate,verify} from '../../../scripts/legacy-migration/runner.js';
import {digest} from '../../../scripts/legacy-migration/input.js';
import {main,readInput} from '../../../scripts/legacy-migration/cli.js';
import {approved,xlsx} from './legacy-migration-fixture.js';

test('迁移维护窗口：隔离恢复、重复试算、失败回滚、停写、重放、撤销边界',async t=>{
  const live=await createTestDatabase();
  t.after(live.cleanup);
  const sandbox=await createTestDatabase({migrate:false});
  t.after(sandbox.cleanup);
  const actorId=randomUUID(), target=randomUUID(), sandboxId=randomUUID();
  await live.pool.query(`INSERT INTO users(id,login_name,normalized_login_name,password_hash,role)
    VALUES($1,'fixture-admin','fixture-admin','synthetic','admin')`,[actorId]);
  await live.pool.query("INSERT INTO legacy_migration_target(id,purpose) VALUES($1,'live')",[target]);
  const dir=await mkdtemp(join(tmpdir(),'legacy-backup-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const path=join(dir,'baseline.dump');
  const archive=(mode:string,url:string)=>promisify(execFile)(process.execPath,
    ['scripts/database-backup.mjs',mode,path],{env:{...process.env,DATABASE_URL:url}});
  await archive('backup',live.url);
  const start=performance.now();
  await archive('restore',sandbox.url);
  t.diagnostic('隔离恢复耗时 '+Math.round(performance.now()-start)+' ms');
  await sandbox.pool.query("UPDATE legacy_migration_target SET id=$1,purpose='sandbox',database_name=current_database()",[sandboxId]);
  const {input,books}=approved();
  const manifest=join(dir,'manifest.json');
  await writeFile(manifest,JSON.stringify(input));
  for (const [index,book] of books.entries()) await writeFile(join(dir,input.workbooks[index]!.path),await xlsx(book));
  const {plan,fingerprint}=await readInput(manifest);
  const run={target,actorId,plan,fingerprint},trial={...run,target:sandboxId};
  const commands=(stage:string,...args:string[])=>main([stage,'--manifest',manifest,'--out',dir,'--actor',actorId,
    '--target',stage==='simulate'?sandboxId:target,...args]);
  const env={LEGACY_LIVE_URL:live.url,LEGACY_SANDBOX_URL:sandbox.url,LEGACY_AUTHORIZE:'apply:'+target,LEGACY_APPROVAL_SHA256:''};
  const prior=Object.keys(env).map(k=>[k,process.env[k]] as const);
  t.after(()=>{for(const [k,v] of prior) if (v===undefined) delete process.env[k]; else process.env[k]=v;});
  Object.assign(process.env,env);
  await commands('inspect');
  await commands('simulate');
  await assert.rejects(simulate(live.pool,run),/目标用途/);
  const simulation=await simulate(sandbox.pool,trial);
  assert.deepEqual(await simulate(sandbox.pool,trial),simulation);
  assert.equal((await sandbox.pool.query('SELECT * FROM legacy_documents')).rowCount,0);
  const backupDigest=digest(await readFile(path));
  const approval={...simulation,liveId:target,expiresAt:new Date(Date.now()+60000).toISOString(),
    approvedBy:'合成审核',backupDigest,restoreRecord:'隔离恢复成功'};
  const publish=()=>apply(live.pool,sandbox.pool,run,approval,backupDigest);
  await assert.rejects(apply(live.pool,sandbox.pool,run,{...approval,expiresAt:'2024-01-01'},backupDigest),/审批/);
  await assert.rejects(apply(live.pool,sandbox.pool,{...run,fingerprint:'different'},approval,backupDigest),/审批/);
  await assert.rejects(apply(live.pool,sandbox.pool,run,approval,'0'.repeat(64)),/审批/);
  const concurrent=await live.pool.connect();
  try {
    await concurrent.query('BEGIN');
    await concurrent.query('LOCK TABLE sales_orders IN ROW EXCLUSIVE MODE');
    await assert.rejects(publish(),{code:'55P03'});
  } finally {await concurrent.query('ROLLBACK');concurrent.release();}
  await live.pool.query(`CREATE FUNCTION test_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'interrupted'; END $$;
    CREATE TRIGGER interrupt BEFORE INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION test_interrupt()`);
  await assert.rejects(publish(),/interrupted/);
  assert.equal((await live.pool.query('SELECT FROM legacy_documents')).rowCount,0);
  assert.equal((await live.pool.query('SELECT FROM products')).rowCount,0);
  await live.pool.query('DROP TRIGGER interrupt ON stock_movements');
  const approvalFile=join(dir,'approval.json');
  await writeFile(approvalFile,JSON.stringify(approval));
  const cliApply=()=>commands('apply','--approval',approvalFile,'--backup',path);
  await assert.rejects(cliApply(),/审批文件被替换/);
  process.env.LEGACY_APPROVAL_SHA256=digest(JSON.stringify(approval));
  await cliApply();
  const firstRun=(await readdir(dir)).filter(name=>name.startsWith('apply-'));
  const reports=await Promise.all(firstRun.map(async name=>{
    if ((await readdir(join(dir,name))).includes('apply.json'))
      return JSON.parse(await readFile(join(dir,name,'apply.json'),'utf8'));
  }));
  const first=reports.find(r=>r);
  assert.equal(first.replayed,false);
  await commands('verify');
  const second=await publish();
  assert.equal(first.id,second.id);
  assert.deepEqual(first.report,second.report);
  assert.equal(second.replayed,true);
  assert.equal((await live.pool.query('SELECT FROM legacy_lines')).rowCount,5);
  assert.equal((await live.pool.query(`SELECT FROM legacy_documents d LEFT JOIN legacy_lines l ON l.document_id=d.id WHERE
    (kind='stock' AND l.product_id IS NOT NULL AND d.warehouse_id IS NOT NULL) OR
    (kind='customer_balance' AND customer_id IS NOT NULL) OR (kind='supplier_balance' AND supplier_id IS NOT NULL)`)).rowCount,6);
  assert.equal((await live.pool.query('SELECT net_balance FROM customer_accounts')).rows[0].net_balance,'130.00');
  assert.equal((await live.pool.query('SELECT sum(amount) total FROM supplier_entries')).rows[0].total,'40.00');
  assert.equal((await live.pool.query('SELECT quantity_base,cost_amount FROM stock_balances')).rows[0].cost_amount,'10.00');
  await assert.rejects(live.pool.query("UPDATE products SET name='tamper'"),{code:'55000'});
  const check=()=>rollback(live.pool,sandbox.pool,run,first.id,backupDigest);
  assert.ok((await check()).readyForExternalSwitch);
  assert.equal((await verify(live.pool,run)).id,first.id);
  // Fault injection by the temporary database owner: verification must keep all other writes frozen.
  await live.pool.query('ALTER TABLE products DISABLE TRIGGER legacy_cutover_freeze');
  await live.pool.query("UPDATE products SET name='核验差异'");
  await assert.rejects(release(live.pool,run,first.id),/新业务/);
  await assert.rejects(live.pool.query("UPDATE customers SET name='tamper'"),{code:'55000'});
  await live.pool.query("UPDATE products SET name='合成汽水'");
  await live.pool.query('ALTER TABLE products ENABLE TRIGGER legacy_cutover_freeze');
  process.env.LEGACY_AUTHORIZE='rollback:'+target;
  await commands('rollback','--batch',first.id,'--backup',path);
  process.env.LEGACY_AUTHORIZE='release:'+target;
  await commands('release','--batch',first.id);
  const before=(await live.pool.query('SELECT last_value,is_called FROM sales_order_number_seq')).rows[0];
  await live.pool.query("SELECT nextval('sales_order_number_seq')");
  await assert.rejects(check(),/新业务/);
  await live.pool.query("SELECT setval('sales_order_number_seq',$1,$2)",[before.last_value,before.is_called]);
  const actor={id:actorId,loginName:'fixture-admin',role:'admin' as const,active:true,version:1};
  const op=<T>(work:(ctx:OperationContext)=>Promise<T>)=>withTransaction(live.pool,async client=>{
    const operationId=randomUUID();
    await client.query("INSERT INTO business_operations(id,kind,actor_id) VALUES($1,'migration_acceptance',$2)",[operationId,actorId]);
    return work({actor,client,operationId});
  });
  const {customer_id:customerId,id:openingItemId}=(await live.pool.query("SELECT * FROM customer_opening_state WHERE original_no='S1'")).rows[0];
  const {product_id:productId,warehouse_id:warehouseId,cost_unit_id:unitId}=(await live.pool.query('SELECT * FROM inventory_batches')).rows[0];
  const draft=await op(ctx=>createDraft(ctx,{customerId,discountAmount:'0.00',roundOffAmount:'0.00',
    deliverySnapshot:{customerName:'合成客户',contactName:'',phone:'',address:'新单地址'},
    lines:[{productId,warehouseId,unitId,clientLineId:'new',quantity:1,unitPrice:'12.00',allocationMode:'auto'}]}));
  const sale=await op(ctx=>confirmOrder(ctx,draft.id,draft.version,financePort));
  assert.equal(sale.orderNo,'XC000001');
  assert.equal(sale.costAmount,'3.33');
  await assert.rejects(op(ctx=>recordCash(ctx,{kind:'receipt',customerId,amount:'10.00',method:'cash',
    occurredAt:'2024-12-31T15:59:59.000Z',allocationMode:'auto'})),/切换前/);
  await op(ctx=>recordCash(ctx,{kind:'receipt',customerId,amount:'10.00',method:'cash',
    occurredAt:new Date().toISOString(),allocationMode:'manual',allocations:[{openingItemId,expectedVersion:1,amount:'10.00'}]}));
  const legacyLineId=(await live.pool.query("SELECT l.id FROM legacy_lines l JOIN legacy_documents d ON l.document_id=d.id WHERE kind='sale' ORDER BY position")).rows[0].id;
  await op(ctx=>createIndependentReturn(ctx,{kind:'legacy',customerId,quantityBase:1,reason:'试验退货',
    verification:'已核对合成凭据',expectedVersion:1,legacyLineId}));
  assert.equal((await live.pool.query('SELECT outstanding FROM customer_opening_state WHERE id=$1',[openingItemId])).rows[0].outstanding,'0.00');
  const supplier=(await live.pool.query('SELECT * FROM suppliers')).rows[0];
  const payment=await op(ctx=>pay(ctx,supplier.id,{expectedVersion:Number(supplier.account_version),amount:'15.00',effectiveAt:new Date().toISOString()}));
  assert.equal(payment.net,'25.00');
  const summary=async (end:string)=>{
    const report=await queryReport(live.pool,actorId,{kind:'sales_summary',period:{
      mode:'custom',start:'2024-01-01T00:00:00+08:00',end}});
    assert.equal(report.kind,'sales_summary');
    assert.equal(report.coverage?.legacyIntervals.length,2);
    return report.rows[0]!;
  };
  const historical=await summary(input.cutoff);
  assert.equal(historical.netSalesAmount,'80.00');
  assert.equal(historical.grossProfit,null);
  assert.equal(historical.profitCoverage,'unavailable');
  const combined=await summary(new Date(Date.now()+1000).toISOString());
  assert.equal(combined.netSalesAmount,'72.00');
  assert.equal(combined.receiptAmount,'60.00');
  assert.equal(combined.grossProfit,'8.67');
  assert.equal(combined.profitCoverage,'partial');
  await assert.rejects(check(),/新业务/);
  await assert.rejects(verify(live.pool,run),/新业务/);
  assert.equal((await live.pool.query('SELECT order_no FROM sales_orders')).rows[0].order_no,sale.orderNo);
  t.diagnostic('集成测试进程峰值 RSS '+Math.round(process.resourceUsage().maxRSS/1024)+' MiB');
});
