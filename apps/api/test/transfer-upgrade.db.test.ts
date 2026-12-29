import assert from 'node:assert/strict';
import {copyFile,mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {migrate} from '@huoyoupu/database';
import {createTestDatabase} from '@huoyoupu/database/testing';

test('012 库升级至表格模块，保留 009 至 012 校验和与 XC 编号序列', async t=>{
  const dir = await mkdtemp(join(tmpdir(),'transfer-upgrade-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source = fileURLToPath(new URL('../../../packages/database/migrations/',import.meta.url));
  for (const name of await readdir(source)) {
    if (name.endsWith('.sql') && Number(name.split('_')[0])<=12) await copyFile(join(source,name),join(dir,name));
  }
  const {pool,cleanup} = await createTestDatabase({migrationsDirectory:dir});
  t.after(cleanup);
  const originals = async ()=>(await pool.query("SELECT name,checksum FROM schema_migrations WHERE name>='009_' AND name<'013_' ORDER BY name")).rows;
  const before = await originals();
  assert.equal(before.length,4);
  await pool.query("SELECT setval('sales_order_number_seq',189)");
  assert.ok((await migrate(pool)).includes('018_spreadsheet_transfer.sql'));
  assert.deepEqual(await originals(),before);
  assert.equal((await pool.query("SELECT nextval('sales_order_number_seq') AS n")).rows[0].n,'190');
  assert.deepEqual(await migrate(pool),[]);
});
