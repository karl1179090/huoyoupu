import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout} from 'node:timers/promises';
import {parseSchema} from '@huoyoupu/contracts';
import {withTransaction} from '@huoyoupu/database';
import {createProduct, getCatalog, patchProduct, replaceBarcodes} from '../src/modules/catalog/service.js';
import {apiFixture, writeHeaders} from './helpers.js';

async function setup() {
  const fixture = await apiFixture();
  const credentials = await fixture.login();
  const preview = (csv: string) => fixture.app.inject({
    method: 'POST', url: '/api/v1/transfer/imports', headers: writeHeaders(credentials),
    payload: {kind: 'products', format: 'csv', fileName: '商品.csv', contentBase64: Buffer.from(csv).toString('base64')},
  });
  const commit = (id: string, version: number) => fixture.app.inject({
    method: 'POST', url: `/api/v1/transfer/imports/${id}/commit`, headers: writeHeaders(credentials), payload: {version},
  });
  const read = (id: string, query = '') => fixture.app.inject({
    url: `/api/v1/transfer/imports/${id}${query}`, headers: {cookie: credentials.cookie},
  });
  return {...fixture, preview, commit, read};
}

const batchFrom = (response: {statusCode: number; body: string; json(): unknown}, status = 201) => {
  assert.equal(response.statusCode, status, response.body);
  return parseSchema('TransferImportBatch', response.json());
};

test('product preview and concurrent commits create each valid row once and use catalog defaults', async t => {
  const f = await setup();
  t.after(f.cleanup);
  const [first, second] = await Promise.all([
    f.preview('商品名称,基础单位\n500ml酱油,瓶\n\n清水,桶\n').then(response => batchFrom(response)),
    f.preview('商品名称,基础单位\n白醋,瓶\n').then(response => batchFrom(response)),
  ]);
  assert.equal(first.fileName, '商品.csv');
  assert.deepEqual(first.summary, {total: 2, pending: 2, committed: 0, failed: 0, blocked: 0});
  assert.deepEqual(first.items.map(item => item.sourceRows), [[2], [4]]);
  const page = batchFrom(await f.read(first.id, '?limit=1'), 200);
  assert.ok(page.nextCursor);
  const next = batchFrom(await f.read(first.id, `?limit=1&cursor=${page.nextCursor}`), 200);
  assert.deepEqual(next.items.map(item => item.sourceRows), [[4]]);
  assert.equal((await f.read(second.id, `?limit=1&cursor=${page.nextCursor}`)).statusCode, 400);
  assert.equal((await f.pool.query('SELECT id FROM products')).rowCount, 0);
  const previewCodes = [first, second].flatMap(batch => batch.items.map(item => {
    const product = parseSchema('ProductImportData', item.data);
    assert.equal(product.defaultSalePrice, undefined);
    assert.ok(product.generatedProductCode);
    assert.ok(item.issues.some(issue => issue.column === '零售价' && issue.severity === 'warning'));
    assert.ok(product.productCode);
    return product.productCode;
  }));
  assert.equal((await f.commit(first.id, first.version + 1)).statusCode, 409);

  const [committed, replay, another] = await Promise.all([
    f.commit(first.id, first.version).then(response => batchFrom(response, 200)),
    f.commit(first.id, first.version).then(response => batchFrom(response, 200)),
    f.commit(second.id, second.version).then(response => batchFrom(response, 200)),
  ]);
  assert.deepEqual(replay, committed);
  assert.equal(committed.version, first.version + 1);
  assert.equal(committed.status, 'committed');
  assert.equal(committed.summary.committed, 2);
  const results = await Promise.all([committed, another].flatMap(batch => batch.items.map(item => {
    assert.ok(item.result);
    return getCatalog(f.pool, 'Product', item.result.id);
  })));
  assert.deepEqual(results.map(product => product.code), previewCodes);
  assert.equal(new Set(results.map(product => product.code)).size, 3);
  assert.equal(results[0]?.generatedMnemonicCode, '500mljy');
  assert.ok(results.every(product => product.units.length === 1 && product.units[0]?.multiplierBase === 1
    && product.units[0].defaultSalePriceSet === false));
  assert.equal((await f.pool.query('SELECT id FROM products')).rowCount, 3);
  assert.equal((await f.pool.query('SELECT * FROM stock_balances')).rowCount, 0);
});

test('product import permits same-name variants and locates occupied codes, barcodes, and invalid prices', async t => {
  const f = await setup();
  t.after(f.cleanup);
  const original = await withTransaction(f.pool, async client => {
    const product = await createProduct(client, {
      code: 'P001', name: '同名酱油', baseUnit: {name: '瓶', defaultSalePrice: '2'},
      barcodes: [{unitName: '瓶', value: '0001'}],
    });
    return patchProduct(client, product.id, {expectedVersion: product.version, active: false});
  });
  const bad = batchFrom(await f.preview('商品名称,基础单位,商品编码,基础单位条码,默认售价\n同名酱油,瓶,p001,0001,\n另一庄,包,P001,0001,abc\n也有效,包,002,0002,5\n'));
  for (const item of bad.items.slice(0, 2)) {
    assert.ok(item.issues.some(issue => issue.row === item.sourceRows[0] && issue.column === '商品编码' && issue.severity === 'error'));
    assert.ok(item.issues.some(issue => issue.row === item.sourceRows[0] && issue.column === '基础单位条码' && issue.severity === 'error'));
  }
  assert.ok(bad.items[0]?.issues.some(issue => issue.code === 'SAME_PRODUCT_NAME_AND_UNIT'));
  assert.equal(parseSchema('ProductImportData', bad.items[1]?.data).defaultSalePrice, undefined);
  const blocked = await f.commit(bad.id, bad.version);
  assert.equal(blocked.statusCode, 422, blocked.body);
  const failure = parseSchema('ApiError', blocked.json());
  assert.ok(failure.details?.issues?.some(issue => issue.row === 3 && issue.column === '零售价'));
  assert.equal(batchFrom(await f.read(bad.id), 200).summary.failed, 3);
  assert.equal((await f.pool.query('SELECT id FROM products')).rowCount, 1);

  const variants = batchFrom(await f.preview('商品名称,基础单位,商品编码,基础单位条码,规格,默认进价\n同名酱油,瓶,0007,0009,500ml,1.25\n同名酱油,瓶,,,1L,\n'));
  assert.ok(variants.items.every(item => item.issues.some(issue => issue.code === 'SAME_PRODUCT_NAME_AND_UNIT' && issue.severity === 'warning')));
  const successful = batchFrom(await f.commit(variants.id, variants.version), 200);
  assert.equal(successful.summary.committed, 2);
  const imported = await getCatalog(f.pool, 'Product', successful.items[0]!.result!.id);
  assert.equal(imported.code, '0007');
  assert.equal(imported.barcodes[0]?.value, '0009');
  assert.equal(imported.units[0]?.defaultReceiptCost, '1.250000');
  assert.deepEqual(await getCatalog(f.pool, 'Product', original.id), original);
});

test('a barcode claimed after preflight rolls back earlier rows and lets an updated batch retry', async t => {
  const f = await setup();
  t.after(f.cleanup);
  const initial = batchFrom(await f.preview('商品名称,基础单位,商品编码,基础单位条码\n可用商品,盒,ROW1,\n竞争条码商品,箱,ROW2,0005\n'));
  const rival = await f.pool.connect();
  await rival.query('BEGIN');
  let conflictRequest: ReturnType<typeof f.commit> | undefined;
  let competingProduct: Awaited<ReturnType<typeof createProduct>>;
  try {
    competingProduct = await createProduct(rival, {
      code: 'RIVAL', name: '先持有条码的商品', baseUnit: {name: '箱', defaultSalePrice: '2'},
      barcodes: [{unitName: '箱', value: '0005'}],
    });
    conflictRequest = f.commit(initial.id, initial.version);
    // The first row has run and the second is blocked on the rival's uncommitted barcode.
    let blocked = false;
    for (let attempt = 0; attempt < 400 && !blocked; attempt += 1) {
      const waiters = await f.pool.query(`SELECT pid FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event = 'transactionid' AND query LIKE 'INSERT INTO product_barcodes%'`);
      blocked = !!waiters.rowCount;
      if (!blocked) await setTimeout(5);
    }
    assert.ok(blocked, 'second row never reached the barcode constraint');
    await rival.query('COMMIT');
  } finally {
    await rival.query('ROLLBACK');
    rival.release();
    if (conflictRequest) await conflictRequest;
  }
  const response = await conflictRequest!;
  assert.equal(response.statusCode, 409, response.body);
  const error = parseSchema('ApiError', response.json());
  assert.ok(error.details?.issues?.some(issue => issue.row === 3 && issue.column === '基础单位条码'));
  assert.deepEqual((await f.pool.query('SELECT code FROM products')).rows, [{code: 'RIVAL'}]);
  const failed = batchFrom(await f.read(initial.id), 200);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.summary.failed, 2);
  assert.ok(failed.items[1]?.lastError);
  await withTransaction(f.pool, client => replaceBarcodes(client, competingProduct.id, {
    expectedVersion: competingProduct.version, barcodes: [],
  }));
  const retried = batchFrom(await f.commit(initial.id, failed.version), 200);
  assert.equal(retried.summary.committed, 2);
  assert.ok(retried.items.every(item => item.lastError === null));
  assert.deepEqual((await f.pool.query('SELECT code FROM products ORDER BY code')).rows, [{code: 'RIVAL'}, {code: 'ROW1'}, {code: 'ROW2'}]);
});

test('新版商品表可设置分类和独立价格，空白售价与显式零价可区分',async t=>{
  const f = await setup();
  t.after(f.cleanup);
  const batch = batchFrom(await f.preview('商品名称,基础单位,分类,零售价,批发价,大客户价,进价\n茶,杯,饮品,0,9,7.50,5'));
  const result = batchFrom(await f.commit(batch.id,batch.version),200);
  const product = await getCatalog(f.pool,'Product',result.items[0]!.result!.id);
  assert.equal(product.category,'饮品');
  const base = product.units[0]!;
  assert.equal(base.defaultSalePriceSet,true);
  assert.equal(base.wholesalePrice,'9.000000');
  assert.equal(base.keyAccountPrice,'7.500000');
  assert.equal(base.defaultReceiptCost,'5.000000');
});
