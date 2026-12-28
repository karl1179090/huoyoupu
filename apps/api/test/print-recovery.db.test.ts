import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test, {type TestContext} from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {apiFixture, password, writeHeaders, type Credentials} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

type Order = SchemaValue<'OrderAdmin'>;
type Status = SchemaValue<'PrintStatusInput'>['status'];

async function fixture(t: TestContext) {
  const {app, login, pool, cleanup} = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function write(path: string, payload: object, status = 201, user: Credentials = admin,
    method: 'POST' | 'PATCH' = 'POST', key = randomUUID()) {
    const res = await app.inject({url: '/api/v1' + path, method, headers: writeHeaders(user, key), payload});
    assert.equal(res.statusCode, status, res.body);
    return res;
  }
  async function read(path: string, user: Credentials = admin, status = 200) {
    const res = await app.inject({url: '/api/v1' + path, headers: {cookie: user.cookie}});
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  const customer = parseSchema('Customer', (await write('/customers', {name: '客户', code: 'C'})).json());
  await write('/customers/' + customer.id + '/addresses', {contactName: '联系人', address: '测试地址', isDefault: true});
  const product = parseSchema('Product', (await write('/products', {
    name: '商品', code: 'P', baseUnit: {name: '件', defaultSalePrice: '10'},
  })).json());
  const {id: warehouseId} = parseSchema('Warehouse', (await write('/warehouses', {name: '仓库', code: 'W'})).json());
  const item = {productId: product.id, unitId: product.baseUnitId};
  await write('/receipts', {kind: 'opening', warehouseId, receivedAt: new Date().toISOString(),
    lines: [{...item, quantity: 100, unitCost: '3'}]});
  const template = parseSchema('PrintTemplate', (await write('/print-templates', {name: '出货单', config: printConfig})).json());
  const templateVersionId = template.currentTemplateVersionId;
  async function createOrder() {
    const draft = parseSchema('OrderAdmin', (await write('/orders', {
      customerId: customer.id, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: [{...item, clientLineId: 'one', warehouseId, quantity: 1, unitPrice: '10', allocationMode: 'auto'}],
    })).json());
    const res = await write('/orders/' + draft.id + '/confirm', {expectedVersion: draft.version}, 200);
    return {draft, order: parseSchema('OrderAdmin', res.json())};
  }
  const status = (id: string, status: Status, user: Credentials = admin, code = 200, key = randomUUID(), note = '') =>
    write('/print-jobs/' + id + '/status', {status, note}, code, user, 'PATCH', key);
  const detail = async (order: Order) => parseSchema('OrderAdmin', await read('/orders/' + order.id));
  const single = (order: Order, reprintConfirmed = false, revisionId = order.revisionId, code = 201) =>
    write('/orders/' + order.id + '/print-jobs', {
      templateVersionId, orderRevisionId: revisionId, clientPlatform: 'desktop_web',
      expectedVersion: order.version, reprintConfirmed,
    }, code);
  return {admin, login, pool, write, read, templateVersionId, createOrder, status, detail, single};
}

test('三单批次按原序恢复，逐单确认和失败重试独立，降级后无法读取或重放他人结果', async t => {
  const f = await fixture(t);
  await f.write('/users', {loginName: 'operator', role: 'employee', password});
  await f.write('/users', {loginName: 'manager', role: 'admin', password});
  const operator = await f.login('operator'), manager = await f.login('manager');
  const {order: a} = await f.createOrder(), {order: b} = await f.createOrder(), {order: c} = await f.createOrder();
  const orders = [c, a, b];
  const batch = parseSchema('PrintBatch', (await f.write('/print-batches', {
    templateVersionId: f.templateVersionId, clientPlatform: 'desktop_web',
    items: orders.map(order => ({orderId: order.id, orderRevisionId: order.revisionId, reprintConfirmed: false})),
  }, 201, operator)).json());
  const path = '/print-batches/' + batch.id;
  assert.deepEqual(await f.read(path, operator), batch);
  assert.deepEqual(await f.read(path, manager), batch);
  await f.read('/print-batches/' + randomUUID(), operator, 404);
  assert.deepEqual(batch.jobs.map(job => [job.orderId, job.batchId, job.batchPosition]),
    orders.map((order, i) => [order.id, batch.id, i + 1]));
  const first = batch.jobs[0]!, second = batch.jobs[1]!, third = batch.jobs[2]!;
  assert.deepEqual((await f.detail(b)).printSummary, {
    status: 'unprinted', confirmedCount: 0, lastConfirmedAt: null, lastAttemptStatus: 'requested',
  });
  const history = parseSchema('PrintJobPage', await f.read('/orders/' + c.id + '/print-jobs', operator));
  assert.deepEqual(history.items[0], first);

  const key = randomUUID();
  const confirmed = await f.status(first.id, 'user_confirmed', manager, 200, key);
  assert.equal(confirmed.json().batchPosition, 1);
  const replay = await f.status(first.id, 'user_confirmed', manager, 200, key);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  await Promise.all([f.status(second.id, 'user_confirmed', operator), f.status(second.id, 'user_confirmed', operator)]);
  const partial = parseSchema('PrintBatch', await f.read(path, operator));
  assert.deepEqual(partial.jobs.map(job => job.status), ['user_confirmed', 'user_confirmed', 'requested']);
  for (const order of orders) {
    const actual = await f.detail(order);
    assert.equal(actual.printSummary?.confirmedCount, order === b ? 0 : 1);
    assert.equal(actual.version, order.version);
  }
  await f.write('/users/' + manager.user.id, {expectedVersion: manager.user.version, role: 'employee'}, 200, f.admin, 'PATCH');
  await f.read(path, manager, 403);
  const forbidden = await f.status(first.id, 'user_confirmed', manager, 403, key);
  assert.equal(forbidden.headers['idempotency-replayed'], undefined);
  await f.status(third.id, 'user_confirmed', manager, 403);
  await f.status(third.id, 'client_error', operator);
  assert.equal((await f.detail(b)).printSummary?.confirmedCount, 0);
  const retry = parseSchema('PrintJob', (await f.single(b)).json());
  assert.equal(retry.batchId, undefined);
  await f.status(retry.id, 'user_confirmed');
  assert.equal((await f.detail(b)).printSummary?.confirmedCount, 1);
  assert.deepEqual(parseSchema('PrintBatch', await f.read(path)).jobs.map(job => job.status),
    ['user_confirmed', 'user_confirmed', 'client_error']);
  const {rows} = await f.pool.query('SELECT job_id, new_status FROM print_job_status_events');
  assert.equal(rows.length, 4);
  assert.equal(rows.filter(row => row.new_status === 'user_confirmed').length, 3);
});

test('单张防过期与草稿串版，补打取消、重复确认和历史打印不覆盖有效确认', async t => {
  const f = await fixture(t);
  const {order, draft} = await f.createOrder();
  const path = '/orders/' + order.id;
  await f.single(order, false, draft.revisionId, 409);
  const first = parseSchema('PrintJob', (await f.single(order)).json());
  await f.status(first.id, 'user_confirmed');
  const confirmed = (await f.detail(order)).printSummary!;
  const {rows} = await f.pool.query('SELECT recorded_at FROM print_job_status_events WHERE job_id=$1', [first.id]);
  assert.deepEqual(confirmed, {
    status: 'printed', confirmedCount: 1, lastConfirmedAt: rows[0].recorded_at.toISOString(), lastAttemptStatus: 'user_confirmed',
  });
  await f.status(first.id, 'user_confirmed', f.admin, 200, randomUUID(), '补充备注');
  assert.deepEqual((await f.detail(order)).printSummary, confirmed);
  const blocked = await f.single(order, false, order.revisionId, 409);
  assert.deepEqual(blocked.json().details.relatedIds, [order.id]);
  assert.ok(blocked.json().message.includes(order.orderNo));
  const second = parseSchema('PrintJob', (await f.single(order, true)).json());
  await f.status(second.id, 'user_cancelled');
  const afterCancel = await f.detail(order);
  assert.deepEqual(afterCancel.printSummary, {...confirmed, lastAttemptStatus: 'user_cancelled'});
  assert.equal(afterCancel.currentRevisionPrintStatus, 'not_requested');

  const changed = parseSchema('OrderAdmin', (await f.write(path + '/revisions', {
    expectedVersion: order.version, reason: '更新单据', remark: '新版', lineChanges: [],
  })).json());
  assert.deepEqual(changed.printSummary, {...afterCancel.printSummary, status: 'reprint_required'});
  const expired = await f.single(order, true, order.revisionId, 409);
  assert.equal(expired.json().code, 'VERSION_CONFLICT');
  await f.single(changed, false, changed.revisionId, 409);
  const oldData = parseSchema('PrintData', await f.read(path + '/print-data?revisionId=' + order.revisionId +
    '&templateVersionId=' + f.templateVersionId));
  assert.deepEqual(oldData.order.printSummary, changed.printSummary);
  assert.equal(oldData.order.version, changed.version);
  const historical = parseSchema('PrintJob', (await f.single(changed, true, order.revisionId)).json());
  await f.status(historical.id, 'user_confirmed');
  const afterHistory = await f.detail(changed);
  assert.equal(afterHistory.printSummary?.confirmedCount, 2);
  assert.equal(afterHistory.printSummary?.status, 'reprint_required');
  assert.equal(afterHistory.currentRevisionPrintStatus, 'not_requested');
  const latest = parseSchema('PrintJob', (await f.single(changed, true)).json());
  await f.status(latest.id, 'user_confirmed');
  const current = await f.detail(changed);
  assert.equal(current.printSummary?.confirmedCount, 3);
  assert.equal(current.printSummary?.status, 'printed');
  await f.status(latest.id, 'client_error');
  assert.deepEqual((await f.detail(changed)).printSummary, {...afterHistory.printSummary, lastAttemptStatus: 'client_error'});
  assert.equal((await f.pool.query('SELECT id FROM print_jobs')).rowCount, 4);
});

test('旧单张接口兼容无预览字段，缺失确认事件时不以请求时间代替，任一新增字段都会启用防重打校验', async t => {
  const f = await fixture(t);
  const {order} = await f.createOrder();
  const path = '/orders/' + order.id + '/print-jobs';
  const input = {orderRevisionId: order.revisionId, templateVersionId: f.templateVersionId, clientPlatform: 'mobile_web'};
  const job = parseSchema('PrintJob', (await f.write(path, input)).json());
  // Simulate a historical import with the effective outcome but no timestamped confirmation.
  await f.pool.query("UPDATE print_jobs SET status='user_confirmed' WHERE id=$1", [job.id]);
  assert.deepEqual((await f.detail(order)).printSummary, {
    status: 'printed', confirmedCount: 1, lastConfirmedAt: null, lastAttemptStatus: 'user_confirmed',
  });
  await f.write(path, {...input, expectedVersion: order.version}, 409);
  await f.write(path, {...input, reprintConfirmed: false}, 409);
  await f.write(path, input);
  assert.equal((await f.detail(order)).printSummary?.lastAttemptStatus, 'requested');
  assert.equal((await f.pool.query('SELECT id FROM print_jobs')).rowCount, 2);
});
