import {randomUUID} from 'node:crypto';
import type {Pool, PoolClient} from 'pg';
import {canonical,digest} from './input.js';
import type {Plan} from './plan.js';
import {publish} from './publish.js';
import {blank,readback,tables,watermark} from './check.js';

export interface Approval {
  fingerprint:string; baseline:string; sandboxId:string; liveId:string; actorId:string; expiresAt:string;
  approvedBy:string; backupDigest:string; restoreRecord:string;
}
export interface Run {
  plan:Plan; fingerprint:string; actorId:string; target:string;
}
interface Batch {
  id:string; fingerprint:string; baseline:string; watermark:string; report:unknown; approval:Approval;
}
const guard='legacy_cutover_freeze';
async function target(client:PoolClient,id:string,purpose:'live'|'sandbox') {
  const row=await client.query(`SELECT id FROM legacy_migration_target
    WHERE purpose=$1 AND id=$2 AND database_name=current_database()`,[purpose,id]);
  if (row.rowCount!==1) throw Error('目标用途或登记标识不符');
}
function validate(run:Run) {
  if (run.plan.problems.some(p=>p.severity!=='info')) throw Error('存在未解决项');
  if (Date.parse(run.plan.manifest.cutoff)>Date.now()) throw Error('尚未到切换时点');
}
async function lock(client:PoolClient,names:string[]) {
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query(`LOCK TABLE legacy_migration_target,legacy_migration_batches,legacy_migration_mapping,${names.join(',')}
    IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
}
async function freeze(client:PoolClient,names:string[],enabled:boolean) {
  for (const table of names) {
    await client.query(enabled?`CREATE TRIGGER ${guard} BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON ${table}
      FOR EACH STATEMENT EXECUTE FUNCTION legacy_block_business_writes()`:`DROP TRIGGER ${guard} ON ${table}`);
  }
}
async function batch(client:PoolClient,run:Run) {
  const result=(await client.query<Batch>('SELECT * FROM legacy_migration_batches WHERE source=$1',[run.plan.manifest.source])).rows[0];
  if (result && result.fingerprint!==run.fingerprint) throw Error('同来源已有其他生效批次');
  return result;
}
async function transaction<T>(pool:Pool,mode:'read'|'simulate'|'write',work:(client:PoolClient)=>Promise<T>) {
  const client=await pool.connect();
  try {
    await client.query(mode==='read'?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
    const result=await work(client);
    await client.query(mode==='write'?'COMMIT':'ROLLBACK');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {client.release();}
}
async function execute(client:PoolClient,run:Run,baseline:string,names:string[],approval?:Approval) {
  await blank(client);
  const id=randomUUID(), {plan,fingerprint}=run;
  const mappings=await publish(client,plan,id,run.actorId);
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  const report=await readback(client,plan,id);
  if (approval) {
    const after=await watermark(client,names);
    await client.query(`INSERT INTO legacy_migration_batches(id,source,cutoff,fingerprint,baseline,watermark,approval,report)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,plan.manifest.source,plan.manifest.cutoff,fingerprint,baseline,after,approval,
      {...report,adjustments:plan.manifest.adjustments}]);
    await client.query(`INSERT INTO legacy_migration_mapping(batch_id,kind,source_key,target_id,evidence)
      SELECT $1, r.* FROM jsonb_to_recordset($2) r(kind text,source_key text,target_id uuid,evidence jsonb)`,
      [id,JSON.stringify(mappings)]);
    await freeze(client,names,true);
  }
  return {id,report};
}

export async function simulate(pool:Pool,run:Run) {
  validate(run);
  return transaction(pool,'simulate',async client=>{
    await target(client,run.target,'sandbox');
    const names=await tables(client);
    await lock(client,names);
    await target(client,run.target,'sandbox');
    const baseline=await watermark(client,names);
    const {report}=await execute(client,run,baseline,names);
    return {baseline,report,sandboxId:run.target,actorId:run.actorId,fingerprint:run.fingerprint};
  });
}

export async function apply(live:Pool,sandbox:Pool,run:Run,approval:Approval,backupDigest:string) {
  const result=await transaction(live,'write',async client=>{
    await target(client,run.target,'live');
    const names=await tables(client);
    await lock(client,names);
    await target(client,run.target,'live');
    const prior=await batch(client,run);
    if (prior) return {id:prior.id,report:prior.report,replayed:true};
    validate(run);
    if (approval.liveId!==run.target || approval.sandboxId===run.target || approval.actorId!==run.actorId ||
        !approval.approvedBy?.trim() || !approval.restoreRecord?.trim() || approval.fingerprint!==run.fingerprint ||
        !(Date.parse(approval.expiresAt)>Date.now()) || !/^[a-f0-9]{64}$/.test(backupDigest) || approval.backupDigest!==backupDigest)
      throw Error('审批过期或清单、目标、备份不匹配');
    if (await watermark(client,names)!==approval.baseline) throw Error('目标基线已变化');
    const trial=await simulate(sandbox,{...run,target:approval.sandboxId});
    if (trial.baseline!==approval.baseline) throw Error('隔离库与正式基线不同');
    if (Date.parse(approval.expiresAt)<=Date.now()) throw Error('审批已过期');
    const {id,report}=await execute(client,run,approval.baseline,names,approval);
    if (digest(canonical(report))!==digest(canonical(trial.report))) throw Error('试算结果与实际结果不一致');
    return {id,report:{...report,adjustments:run.plan.manifest.adjustments},replayed:false};
  });
  if (!result.replayed) await verify(live,run);
  return result;
}
async function verifyBatch(client:PoolClient,run:Run,names:string[]) {
  await target(client,run.target,'live');
  const prior=await batch(client,run);
  if (!prior) throw Error('未找到生效批次');
  if (await watermark(client,names)!==prior.watermark) throw Error('存在新业务或数据变化，保持停写并转人工核查');
  await readback(client,run.plan,prior.id);
  return prior;
}
export async function verify(live:Pool,run:Run) {
  return transaction(live,'read',async client=>{
    const prior=await verifyBatch(client,run,await tables(client));
    return {id:prior.id,report:prior.report};
  });
}
export async function release(live:Pool,run:Run,batchId:string) {
  return transaction(live,'write',async client=>{
    const names=await tables(client);
    await lock(client,names);
    const prior=await verifyBatch(client,run,names);
    if (batchId!==prior.id) throw Error('批次不匹配');
    await freeze(client,names,false);
    return {id:prior.id,released:true};
  });
}
// Never delete ledger history. Authorize an external switch only after checking an isolated restore.
export async function rollback(live:Pool,restored:Pool,run:Run,batchId:string,backupDigest:string) {
  return transaction(live,'write',async client=>{
    const names=await tables(client);
    await lock(client,names);
    const prior=await verifyBatch(client,run,names);
    if (prior.id!==batchId || prior.approval.backupDigest!==backupDigest) throw Error('批次或备份不匹配');
    await transaction(restored,'read',async copy=>{
      await target(copy,prior.approval.sandboxId,'sandbox');
      if (await watermark(copy,await tables(copy))!==prior.baseline) throw Error('恢复后基线不匹配');
    });
    const locks=await client.query(`SELECT 1 FROM pg_trigger t JOIN pg_class c ON t.tgrelid=c.oid
      WHERE tgname=$1 AND c.relnamespace=current_schema()::regnamespace AND tgenabled='O'`,[guard]);
    if (locks.rowCount===0) await freeze(client,names,true);
    else if (locks.rowCount!==names.length) throw Error('业务停写保护不完整');
    return {id:prior.id,baseline:prior.baseline,backupDigest,readyForExternalSwitch:true};
  });
}
