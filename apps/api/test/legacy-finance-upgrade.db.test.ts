import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile,mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrate} from '@huoyoupu/database';
import {createTestDatabase} from '@huoyoupu/database/testing';
import {getStatement} from '../src/modules/finance/statements.js';
import {readBalance} from '../src/modules/finance/core.js';

test('017 升级保留旧核销与账户，原正期初可核销，原预存不重复',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'huoyoupu-finance-upgrade-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const source=new URL('../../../packages/database/migrations/',import.meta.url);
  const change='017_legacy_finance.sql';
  for (const file of await readdir(source)) {
    if (file.endsWith('.sql') && file<change) await copyFile(new URL(file,source),join(directory,file));
  }
  const {pool,cleanup}=await createTestDatabase({migrationsDirectory:directory});
  t.after(cleanup);
  const actor=randomUUID(),operation=randomUUID(),customer=randomUUID(),credit=randomUUID(),debit=randomUUID();
  const refund=randomUUID(),cash=randomUUID(),entry=randomUUID();
  await pool.query("INSERT INTO users(id,login_name,normalized_login_name,password_hash,role) VALUES($1,'test','test','fixture','admin')",[actor]);
  await pool.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'demo',$2)",[operation,actor]);
  await pool.query("INSERT INTO customers(id,code,name) VALUES ($1,'LC','测试客户')",[customer]);
  await pool.query('INSERT INTO customer_accounts(customer_id,net_balance) VALUES ($1,-25)',[customer]);
  await pool.query(`INSERT INTO customer_ledger_entries(id,customer_id,operation_id,kind,category,source_type,source_id,amount_signed,effective_at,effect_slot)
    VALUES ($1,$2,$3,'opening','opening','opening_balance',$4,-50,'2025-01-01',0),
      (gen_random_uuid(),$2,$3,'opening','opening','opening_balance',$5,15,'2025-01-02',1),
      ($6,$2,$3,'refund','refund','cash_event',$7,10,'2025-01-03',2)`,[entry,customer,operation,credit,debit,refund,cash]);
  await pool.query(`INSERT INTO opening_balances(id,customer_id,amount,effective_at,reason,ledger_entry_id,operation_id)
    SELECT source_id,customer_id,amount_signed,effective_at,'旧期初',id,operation_id FROM customer_ledger_entries WHERE category='opening'`);
  await pool.query(`INSERT INTO cash_events(id,customer_id,kind,amount,occurred_at,method,operation_id,ledger_entry_id)
    VALUES ($1,$2,'refund',10,'2025-01-03','cash',$3,$4)`,[cash,customer,operation,refund]);
  await pool.query(`INSERT INTO settlement_allocations(id,customer_id,source_ledger_entry_id,target_refund_id,kind,amount,operation_id)
    VALUES (gen_random_uuid(),$1,$2,$3,'allocate',10,$4)`,[customer,entry,cash,operation]);
  const original=(await pool.query('SELECT * FROM settlement_allocations')).rows[0];
  await copyFile(new URL(change,source),join(directory,change));
  assert.deepEqual(await migrate(pool,directory),[change]);
  assert.deepEqual(await migrate(pool,directory),[]);
  assert.deepEqual((await pool.query('SELECT * FROM settlement_allocations')).rows,[{
    ...original,target_opening_item_id:null,source_opening_item_id:null
  }]);
  const balance=await readBalance(pool,customer);
  assert.equal(balance.netBalance,'-25.00');
  assert.equal(balance.unallocatedAmount,'40.00');
  assert.deepEqual((await pool.query('SELECT opening_id,outstanding FROM customer_opening_state')).rows,[{opening_id:debit,outstanding:'15.00'}]);
});

test('021 保留旧快照含义，只有新历史快照能单列期间差额',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'huoyoupu-statement-upgrade-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const source=new URL('../../../packages/database/migrations/',import.meta.url);
  const change='021_statement_reconciliation.sql';
  for (const file of await readdir(source)) {
    if (file.endsWith('.sql') && file<change) await copyFile(new URL(file,source),join(directory,file));
  }
  const {pool,cleanup}=await createTestDatabase({migrationsDirectory:directory});
  t.after(cleanup);
  const actor=randomUUID(),customer=randomUUID();
  await pool.query("INSERT INTO users(id,login_name,normalized_login_name,password_hash,role) VALUES($1,'test','test','fixture','admin')",[actor]);
  await pool.query("INSERT INTO customers(id,code,name) VALUES ($1,'ST','对账升级')",[customer]);
  const old={effectiveAt:'2025-01-01T00:00:00.000Z',carryAmount:'160.00',coverageStart:null,
    legacySales:'80.00',legacyReturns:'0.00',legacyReceipts:'50.00',legacyRefunds:'0.00',
    historicalAllocationGap:true,reconciliationDifference:'30.00'};
  async function insert(opening:string,query:object) {
    const op=randomUUID(),id=randomUUID();
    await pool.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'demo',$2)",[op,actor]);
    await pool.query(`INSERT INTO statement_snapshots(id,customer_id,period_start,period_end,source_watermark,
      opening_balance,sales_amount,return_amount,receipt_amount,refund_amount,closing_balance,query_snapshot,rows_snapshot,operation_id)
      VALUES ($1,$2,'2024-01-01','2025-01-01','old',$3,80,0,50,0,160,$4,'[]',$5)`,[id,customer,opening,query,op]);
    return id;
  }
  const id=await insert('130.00',{cutover:old});
  const read=()=>pool.query('SELECT * FROM statement_snapshots WHERE id=$1',[id]);
  const before=(await read()).rows;
  await copyFile(new URL(change,source),join(directory,change));
  assert.deepEqual(await migrate(pool,directory),[change]);
  assert.deepEqual((await read()).rows,before);
  const statement=await getStatement(pool,id);
  assert.equal(statement.openingBalance,'130.00');
  assert.equal(statement.closingBalance,'160.00');
  assert.deepEqual(statement.cutover,old);
  const current={cutover:{...old,historyGaps:false}};
  await insert('100.00',current);
  await assert.rejects(insert('130.00',current),{code:'23514',constraint:'statement_balance_check'});
  await assert.rejects(insert('100.00',{}),{code:'23514',constraint:'statement_balance_check'});
});
