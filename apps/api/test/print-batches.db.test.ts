import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test, {type TestContext} from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {withTransaction} from '@huoyoupu/database';
import {setPrintJobStatus} from '../src/modules/printing/jobs.js';
import {apiFixture, origin, password, writeHeaders, type Credentials} from './helpers.js';
import {printConfig} from './printing-fixtures.js';

type Order = SchemaValue<'OrderAdmin'>;
const batches = '/print-batches';
const previews = batches + '/preview';

async function fixture(t: TestContext) {
  const {app, pool, login, cleanup} = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function send(path: string, payload: object, status = 201, actor: Credentials = admin,
    method: 'POST' | 'PATCH' = 'POST', key = randomUUID()) {
    const headers = path === previews
      ? {cookie: actor.cookie, origin, 'x-csrf-token': actor.csrf}
      : writeHeaders(actor, key);
    const res = await app.inject({method, url: '/api/v1' + path, headers, payload});
    assert.equal(res.statusCode, status, res.body);
    return res;
  }
  await send('/users', {loginName: 'batch-employee', role: 'employee', password});
  const employee = await login('batch-employee');
  const template = parseSchema('PrintTemplate', (await send('/print-templates', {name: '批打', config: printConfig})).json());
  const templateVersionId = template.currentTemplateVersionId;
  const customer = parseSchema('Customer', (await send('/customers', {code: 'C', name: '测试客户', phone: '0000'})).json());
  await send('/customers/' + customer.id + '/addresses', {contactName: '联系人', address: '收货地址', isDefault: true});
  const product = parseSchema('Product', (await send('/products', {
    code: '0020', name: '出货商品', baseUnit: {name: '瓶', defaultSalePrice: '10'}
  })).json());
  const warehouse = parseSchema('Warehouse', (await send('/warehouses', {code: 'W', name: '测试仓库'})).json());
  const line = {productId: product.id, unitId: product.baseUnitId};
  await send('/receipts', {kind: 'opening', warehouseId: warehouse.id, receivedAt: new Date().toISOString(),
    lines: [{...line, quantity: 100, unitCost: '2'}]});
  async function order(confirm = true) {
    const draft = parseSchema('OrderAdmin', (await send('/orders', {
      customerId: customer.id, discountAmount: '0.10', roundOffAmount: '0.00',
      lines: [{...line, warehouseId: warehouse.id, clientLineId: 'one', quantity: 2, unitPrice: '10', allocationMode: 'auto'}]
    })).json());
    if (!confirm) return draft;
    return parseSchema('OrderAdmin', (await send('/orders/' + draft.id + '/confirm', {expectedVersion: draft.version}, 200)).json());
  }
  async function revise(source: Order) {
    return parseSchema('OrderAdmin', (await send('/orders/' + source.id + '/revisions', {
      expectedVersion: source.version, reason: '修改出货备注', remark: '新版本', lineChanges: []
    })).json());
  }
  function selection(orders: Order[]) {
    return {templateVersionId, orderIds: orders.map(order => order.id)};
  }
  function payload(orders: Order[]): SchemaValue<'PrintBatchInput'> {
    return {templateVersionId, clientPlatform: 'mobile_web', items: orders.map(order =>
      ({orderId: order.id, orderRevisionId: order.revisionId, reprintConfirmed: false}))};
  }
  async function counts() {
    return (await pool.query(`SELECT (SELECT count(*)::int FROM print_batches) AS batches,
      (SELECT count(*)::int FROM print_jobs) AS jobs,
      (SELECT count(*)::int FROM audit_events WHERE entity_type='print_batch') AS audits`)).rows[0];
  }
  return {pool, app, admin, employee, send, order, revise, selection, payload, counts, template, templateVersionId};
}

test('20 单按选择顺序预览与原子创建，当前版及旧版重打须逐单确认，幂等重放不重复创建', async t => {
  const {pool, app, admin, employee, send, order, revise, selection, payload, counts, templateVersionId} = await fixture(t);
  const orders: Order[] = [];
  for (let i = 0; i < 20; i++) orders.unshift(await order());
  const [first, second] = [orders[3]!, orders[16]!];
  for (const target of [first, second]) {
    const job = parseSchema('PrintJob', (await send('/orders/' + target.id + '/print-jobs', {
      orderRevisionId: target.revisionId, templateVersionId, clientPlatform: 'desktop_web'
    })).json());
    await send('/print-jobs/' + job.id + '/status', {status: 'user_confirmed', note: ''}, 200, admin, 'PATCH');
  }
  orders[16] = await revise(second);
  const commercial = async () => (await pool.query(`SELECT
    (SELECT jsonb_agg(o ORDER BY o.id) FROM sales_orders o) AS orders,
    (SELECT count(*) FROM order_revisions) AS revisions,
    (SELECT jsonb_agg(b) FROM stock_balances b) AS stock,
    (SELECT jsonb_agg(l ORDER BY l.id) FROM customer_ledger_entries l) AS ledger`)).rows[0];
  const before = await commercial();
  const selected = selection(orders);
  for (const actor of [admin, employee]) {
    const response = await send(previews, selected, 200, actor);
    assert.doesNotMatch(response.body, /"(costAmount|grossProfit|allocations|accountChanges|settlement|receiptAmount)"/);
    const {items} = parseSchema('PrintBatchPreview', response.json());
    const single = await app.inject({
      url: '/api/v1/orders/' + second.id + '/print-data?templateVersionId=' + templateVersionId,
      headers: {cookie: actor.cookie},
    });
    assert.deepEqual(items[16], single.json());
    assert.deepEqual(items.map(item => item.order.id), selected.orderIds);
    assert.deepEqual(items.map(item => item.order.revisionId), orders.map(order => order.revisionId));
    assert.ok(items.every(item => item.templateVersionId === templateVersionId && item.isCurrentOrderRevision &&
      item.order.lines[0]?.productCode === '0020' && item.order.totalAmount === '19.90' && item.order.customerPhone === '0000'));
    assert.deepEqual(items.filter(item => item.order.printSummary!.confirmedCount).map(item => item.order.printSummary!.status),
      ['printed', 'reprint_required']);
  }
  const input = payload(orders);
  const denied = await send(batches, input, 409, employee);
  assert.deepEqual(denied.json().details.relatedIds, [first.id, second.id]);
  assert.ok(denied.json().message.includes(first.orderNo) && denied.json().message.includes(second.orderNo));
  input.items[3]!.reprintConfirmed = true;
  assert.deepEqual((await send(batches, input, 409, employee)).json().details.relatedIds, [second.id]);
  assert.deepEqual(await counts(), {batches: 0, jobs: 2, audits: 0});
  input.items[16]!.reprintConfirmed = true;
  const key = randomUUID();
  const created = parseSchema('PrintBatch', (await send(batches, input, 201, employee, 'POST', key)).json());
  assert.equal(created.operatorId, employee.user.id);
  assert.deepEqual(created.jobs.map(job => job.orderId), selected.orderIds);
  for (const [index, job] of created.jobs.entries()) {
    assert.equal(job.orderRevisionId, orders[index]!.revisionId);
    assert.equal(job.templateVersionId, templateVersionId);
    assert.equal(job.batchId, created.id);
    assert.equal(job.batchPosition, index + 1);
    assert.equal(job.status, 'requested');
  }
  const replay = await send(batches, input, 201, employee, 'POST', key);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.deepEqual(replay.json(), created);
  const changed = await send(batches, {...input, items: input.items.slice(1)}, 409, employee, 'POST', key);
  assert.equal(changed.json().code, 'IDEMPOTENCY_CONFLICT');
  assert.deepEqual(await counts(), {batches: 1, jobs: 22, audits: 1});
  assert.deepEqual(await commercial(), before);
});

test('预览后改单、跨单版本、作废、重复订单和停用模板均拒绝，插入中途失败整批回滚', async t => {
  const {pool, app, admin, employee, send, order, revise, selection, payload, counts, template} = await fixture(t);
  const one = await order(), two = await order(), draft = await order(false);
  const original = [one, two];
  const selected = selection(original);
  await send(previews, selected, 403, {...employee, csrf: ''});
  const guest = await app.inject({method: 'POST', url: '/api/v1' + previews, payload: selected});
  assert.equal(guest.statusCode, 401);
  await send(previews, selection([one, one]), 400);
  await send(previews, selection([one, draft]), 409);
  await send(batches, payload([one, draft]), 409);
  await send(batches, {...payload(original), templateVersionId: randomUUID()}, 404);
  const duplicate = payload([one, one]);
  duplicate.items[1]!.reprintConfirmed = true;
  await send(batches, duplicate, 400);
  const foreign = payload(original);
  foreign.items[1]!.orderRevisionId = one.revisionId;
  assert.deepEqual((await send(batches, foreign, 409)).json().details.relatedIds, [two.id]);
  await send(previews, selected, 200);
  const revised = await revise(two);
  const stale = (await send(batches, payload(original), 409)).json();
  assert.equal(stale.code, 'VERSION_CONFLICT');
  assert.deepEqual(stale.details.relatedIds, [two.id]);
  assert.ok(stale.message.includes(two.orderNo));

  const current = payload([one, revised]);
  await pool.query('ALTER TABLE print_jobs ADD CONSTRAINT simulate_failure CHECK (batch_position <> 2)');
  await send(batches, current, 422);
  await pool.query('ALTER TABLE print_jobs DROP CONSTRAINT simulate_failure');
  assert.deepEqual(await counts(), {batches: 0, jobs: 0, audits: 0});
  await send(previews, selected, 200);
  await send('/orders/' + one.id + '/void', {expectedVersion: one.version, reason: '客户取消'}, 200);
  const voided = (await send(batches, current, 409)).json();
  assert.deepEqual(voided.details.relatedIds, [one.id]);
  assert.ok(voided.message.includes(one.orderNo));
  await send(previews, selected, 409);
  await send('/print-templates/' + template.id, {expectedVersion: template.version, active: false}, 200, admin, 'PATCH');
  await send(previews, selection([revised]), 422, employee);
  await send(batches, payload([revised]), 422, employee);
  assert.deepEqual(await counts(), {batches: 0, jobs: 0, audits: 0});
});

test('创建批次等待订单锁时，另一事务确认出纸后必须重新提示重打', async t => {
  const {pool, admin, employee, send, order, selection, payload, counts} = await fixture(t);
  const first = await order(), second = await order();
  const existing = parseSchema('PrintBatch', (await send(batches, payload([second]))).json());
  const orders = [first, second];
  const preview = await send(previews, selection(orders), 200, employee);
  assert.equal(preview.json().items[1].order.printSummary.confirmedCount, 0);
  let pending!: ReturnType<typeof send>;
  await withTransaction(pool, async client => {
    const operationId = randomUUID();
    await client.query('INSERT INTO business_operations(id, kind, actor_id) VALUES($1,$2,$3)',
      [operationId, 'setPrintJobStatus', admin.user.id]);
    await setPrintJobStatus({client, operationId, actor: admin.user}, existing.jobs[0]!.id,
      {status: 'user_confirmed', note: '已出纸'});
    pending = send(batches, payload(orders), 409, employee);
    // Wait until the actual create request is blocked by this transaction before committing.
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const waiting = await client.query(`SELECT 1 FROM pg_locks
        WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid)) LIMIT 1`);
      if (waiting.rowCount) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('未观测到批次创建等待出纸确认');
  });
  const failed = await pending;
  assert.deepEqual(failed.json().details.relatedIds, [second.id]);
  assert.match(failed.json().message, /确认重打/);
  assert.deepEqual(await counts(), {batches: 1, jobs: 1, audits: 1});
});
