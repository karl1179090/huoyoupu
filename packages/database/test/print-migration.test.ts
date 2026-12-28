import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import type {Pool} from 'pg';
import {migrate, withTransaction} from '../src/index.js';
import {createTestDatabase} from '../src/testing.js';

async function seedLegacyPrinting(pool: Pool) {
  const operator = randomUUID(), otherOperator = randomUUID(), customer = randomUUID();
  const template = randomUUID(), version = randomUUID(), otherVersion = randomUUID();
  const singleOperation = randomUUID(), statusOperation = randomUUID(), batchOperation = randomUUID();
  const first = {id: randomUUID(), revision: randomUUID()}, second = {id: randomUUID(), revision: randomUUID()};
  const job = randomUUID();
  await withTransaction(pool, async client => {
    await client.query(`INSERT INTO users(id,login_name,normalized_login_name,password_hash,role)
      VALUES ($1,'owner','owner','fixture','employee'),($2,'other','other','fixture','employee')`, [operator, otherOperator]);
    await client.query(`INSERT INTO business_operations(id,kind,actor_id)
      VALUES ($1,'print',$4),($2,'confirm_print',$4),($3,'print_batch',$4)`,
      [singleOperation, statusOperation, batchOperation, operator]);
    await client.query("INSERT INTO customers(id,code,name) VALUES ($1,'C01','测试客户')", [customer]);
    for (const order of [first, second]) {
      const operation = randomUUID();
      await client.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'confirm_order',$2)", [operation, operator]);
      await client.query(`INSERT INTO sales_orders(id,order_no,status,customer_id,current_revision_id,confirmed_at,created_by)
        VALUES ($1,$2,'confirmed',$3,$4,now(),$5)`, [order.id, order.id, customer, order.revision, operator]);
      await client.query(`INSERT INTO order_revisions(id,order_id,revision_no,customer_id,customer_snapshot,address_snapshot,
        subtotal_amount,discount_amount,round_off_amount,total_amount,cost_amount,gross_profit,change_reason,created_by,operation_id)
        VALUES ($1,$2,1,$3,'{}','{}',10,0,0,10,4,6,'确认',$4,$5)`,
        [order.revision, order.id, customer, operator, operation]);
    }
    await client.query("INSERT INTO print_templates(id,name,default_version_id) VALUES ($1,'配送单',$2)", [template, version]);
    await client.query(`INSERT INTO print_template_versions(id,template_id,version_no,config_json,created_by)
      VALUES ($1,$3,1,'{}',$4),($2,$3,2,'{}',$4)`, [version, otherVersion, template, operator]);
    await client.query(`INSERT INTO print_jobs(id,order_id,order_revision_id,template_version_id,status,operator_id,client_platform,operation_id)
      VALUES ($1,$2,$3,$4,'user_confirmed',$5,'desktop_web',$6)`,
      [job, first.id, first.revision, version, operator, singleOperation]);
    await client.query(`INSERT INTO print_job_status_events(id,job_id,old_status,new_status,note,actor_id,operation_id)
      VALUES (gen_random_uuid(),$1,'requested','user_confirmed','已出纸',$2,$3)`, [job, operator, statusOperation]);
  });
  return {operator, otherOperator, version, otherVersion, singleOperation, batchOperation, first, second};
}

test('010 preserves single print history and enforces ownership, order and position per batch', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'huoyoupu-print-migrations-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const source = new URL('../migrations/', import.meta.url);
  const migration = '010_print_batches.sql';
  for (const file of await readdir(source)) {
    if (file.endsWith('.sql') && file < migration) await copyFile(new URL(file, source), join(directory, file));
  }
  const {pool, cleanup} = await createTestDatabase({migrationsDirectory: directory});
  t.after(cleanup);
  const {operator, otherOperator, version, otherVersion, singleOperation, batchOperation, first, second} = await seedLegacyPrinting(pool);
  const jobs = async () => (await pool.query('SELECT * FROM print_jobs')).rows;
  const events = async () => (await pool.query('SELECT * FROM print_job_status_events')).rows;
  const [legacy] = await jobs(), history = await events();
  const repeatSingle = () => pool.query(`INSERT INTO print_jobs(id,order_id,order_revision_id,template_version_id,
    operator_id,client_platform,operation_id) VALUES (gen_random_uuid(),$1,$2,$3,$4,'mobile_web',$5)`,
    [second.id, second.revision, version, operator, singleOperation]);

  // Fail after the new DDL, then retry the same upgrade against the original single-job schema.
  await copyFile(new URL(migration, source), join(directory, migration));
  const broken = join(directory, '011_failure.sql');
  await writeFile(broken, 'SELECT 1/0');
  await assert.rejects(migrate(pool, directory), {code: '22012'});
  assert.equal((await pool.query("SELECT to_regclass('print_batches') AS name")).rows[0].name, null);
  assert.deepEqual(await jobs(), [legacy]);
  await assert.rejects(repeatSingle(), {code: '23505', constraint: 'print_jobs_operation_id_key'});
  await rm(broken);
  assert.deepEqual(await migrate(pool, directory), [migration]);
  assert.deepEqual(await migrate(pool, directory), []);
  assert.deepEqual(await jobs(), [{...legacy, batch_id: null, batch_position: null}]);
  assert.deepEqual(await events(), history);
  await assert.rejects(repeatSingle(), {code: '23505', constraint: 'print_jobs_single_operation'});

  const batch = randomUUID();
  const createBatch = (id: string) => pool.query(`INSERT INTO print_batches(id,operation_id,operator_id,template_version_id)
    VALUES ($1,$2,$3,$4)`, [id, batchOperation, operator, version]);
  await createBatch(batch);
  await assert.rejects(createBatch(randomUUID()), {code: '23505', constraint: 'print_batches_operation_id_key'});
  const add = (order: typeof first, position: number | null, {
    batchId = batch as string | null, operationId = batchOperation, operatorId = operator, versionId = version
  } = {}) => pool.query(`INSERT INTO print_jobs(id,order_id,order_revision_id,template_version_id,
    operator_id,client_platform,operation_id,batch_id,batch_position)
    VALUES (gen_random_uuid(),$1,$2,$3,$4,'desktop_web',$5,$6,$7)`,
    [order.id, order.revision, versionId, operatorId, operationId, batchId, position]);

  const badPosition = {code: '23514', constraint: 'print_jobs_batch_position_check'};
  for (const position of [0, 201, null]) await assert.rejects(add(first, position), badPosition);
  await assert.rejects(add(first, 1, {batchId: null}), badPosition);
  for (const mismatch of [{batchId: randomUUID()}, {operationId: singleOperation}, {operatorId: otherOperator}, {versionId: otherVersion}]) {
    await assert.rejects(add(first, 1, mismatch), {code: '23503', constraint: 'print_jobs_batch_fk'});
  }
  await add(second, 2);
  await assert.rejects(add(second, 1), {code: '23505', constraint: 'print_jobs_batch_order'});
  await assert.rejects(add(first, 2), {code: '23505', constraint: 'print_jobs_batch_position'});
  await add(first, 1);
  const ordered = await pool.query('SELECT order_id FROM print_jobs WHERE batch_id=$1 ORDER BY batch_position', [batch]);
  assert.deepEqual(ordered.rows.map(row => row.order_id), [first.id, second.id]);
});
