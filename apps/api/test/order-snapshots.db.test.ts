import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {migrate, withTransaction} from '@huoyoupu/database';
import {createTestDatabase} from '@huoyoupu/database/testing';
import {initializeAdministrator} from '../src/modules/auth/service.js';
import {getCatalog} from '../src/modules/catalog/service.js';
import {printData} from '../src/modules/printing/jobs.js';
import {printConfig} from './printing-fixtures.js';
import {getOrder} from '../src/modules/sales/model.js';
import {apiFixture, password, writeHeaders, type Credentials} from './helpers.js';

test('确认冻结客户电话、编码和首次确认人，改客户及后续退货按版本隔离', async t => {
  const {app, pool, login, cleanup} = await apiFixture();
  t.after(cleanup);
  const admin = await login();
  async function post(path: string, payload: object, status = 201, actor: Credentials = admin) {
    const res = await app.inject({method: 'POST', url: '/api/v1' + path, headers: writeHeaders(actor), payload});
    assert.equal(res.statusCode, status, res.body);
    return res.json<unknown>();
  }
  async function customer(code: string, phone: string, deliveryPhone: string) {
    const {id} = parseSchema('Customer', await post('/customers', {code, name: '客户' + code, phone}));
    await post('/customers/' + id + '/addresses', {contactName: '收货人', address: '地址' + code, phone: deliveryPhone, isDefault: true});
    return id;
  }
  const first = await customer('A', '1100', '1101');
  const second = await customer('B', '2200', '2201');
  await post('/users', {loginName: 'issuer', password, role: 'admin'});
  const issuer = await login('issuer');
  const product = parseSchema('Product', await post('/products', {
    code: '0010', name: '测试商品', baseUnit: {name: '瓶', defaultSalePrice: '10'}
  }));
  const {id: warehouseId} = parseSchema('Warehouse', await post('/warehouses', {code: 'W', name: '仓库'}));
  const item = {productId: product.id, unitId: product.baseUnitId};
  await post('/receipts', {kind: 'opening', warehouseId, receivedAt: new Date().toISOString(),
    lines: [{...item, quantity: 10, unitCost: '3'}]});
  const payload = {
    customerId: first, discountAmount: '0.00', roundOffAmount: '0.00',
    lines: [{...item, clientLineId: 'item', warehouseId, quantity: 5, unitPrice: '10', allocationMode: 'auto'}]
  };
  async function create(headers = writeHeaders(admin)) {
    const res = await app.inject({method: 'POST', url: '/api/v1/orders', headers, payload});
    assert.equal(res.statusCode, 201, res.body);
    return parseSchema('OrderAdmin', res.json());
  }
  const headers = writeHeaders(admin);
  const draft = await create(headers);
  assert.equal(draft.orderNo, 'XC000001');
  assert.equal(draft.isDraftRevision, true);
  assert.equal((await create(headers)).id, draft.id);
  const others = await Promise.all([create(), create(), create()]);
  assert.deepEqual(others.map(o => o.orderNo).sort(), ['XC000002', 'XC000003', 'XC000004']);
  const path = '/orders/' + draft.id;
  async function read(revisionId?: string) {
    const url = '/api/v1' + path + (revisionId ? '/revisions/' + revisionId : '');
    const res = await app.inject({url, headers: {cookie: admin.cookie}});
    assert.equal(res.statusCode, 200, res.body);
    return parseSchema('OrderAdmin', res.json());
  }
  function snapshot(order: SchemaValue<'OrderAdmin'>) {
    return [order.customerId, order.customerPhone, order.deliverySnapshot.phone, order.issuerName, order.lines[0]!.productCode];
  }
  assert.deepEqual(snapshot(draft), [first, '1100', '1101', null, '0010']);
  await pool.query("UPDATE products SET code='00023' WHERE id=$1", [product.id]);
  await pool.query("UPDATE customers SET phone='1102' WHERE id=$1", [first]);
  const confirmed = parseSchema('OrderAdmin', await post(path + '/confirm', {expectedVersion: draft.version}, 200, issuer));
  assert.equal(confirmed.orderNo, draft.orderNo);
  assert.equal(confirmed.isDraftRevision, false);
  const draftPreview = await app.inject({url: '/api/v1' + path + '/print-data?revisionId=' + draft.revisionId,
    headers: {cookie: admin.cookie}});
  assert.equal(draftPreview.statusCode, 409);
  assert.deepEqual(snapshot(confirmed), [first, '1102', '1101', 'issuer', '00023']);
  await pool.query("UPDATE products SET code='993' WHERE id=$1", [product.id]);
  await pool.query("UPDATE customers SET phone='1103' WHERE id=$1", [first]);
  await pool.query("UPDATE users SET login_name='renamed', normalized_login_name='renamed' WHERE id=$1", [issuer.user.id]);
  assert.deepEqual(snapshot(await read()), snapshot(confirmed));
  const changed = parseSchema('OrderAdmin', await post(path + '/revisions', {
    expectedVersion: confirmed.version, customerId: second, reason: '客户更正',
    lineChanges: [{op: 'set', lineId: confirmed.lines[0]!.id, remark: '保留原行编码'}]
  }));
  assert.deepEqual(snapshot(changed), [second, '2200', '2201', 'issuer', '00023']);
  const actors = await pool.query('SELECT created_by FROM order_revisions WHERE order_id=$1 ORDER BY revision_no', [draft.id]);
  assert.deepEqual(actors.rows.map(row => row.created_by), [admin.user.id, issuer.user.id, admin.user.id]);
  await post(path + '/returns', {expectedVersion: changed.version, reason: '退一瓶',
    lines: [{lineId: changed.lines[0]!.id, quantityBase: 1}]});
  const afterReturn = await read();
  assert.equal(afterReturn.returnAmount, '10.00');
  const split = parseSchema('OrderAdmin', await post(path + '/revisions', {
    expectedVersion: afterReturn.version, reason: '保留已退部分', lineChanges: [], remark: '拆分'
  }));
  assert.deepEqual(split.lines.map(line => line.productCode), ['00023', '00023']);
  assert.equal(split.returnAmount, '10.00');
  await post(path + '/returns', {expectedVersion: split.version, reason: '又退一瓶',
    lines: [{lineId: split.lines.find(line => !line.readOnly)!.id, quantityBase: 1}]});
  assert.equal((await read()).returnAmount, '20.00');
  for (const [version, amount] of [[draft, '0.00'], [confirmed, '0.00'], [changed, '10.00']] as const) {
    const history = await read(version.revisionId);
    assert.deepEqual(snapshot(history), snapshot(version));
    assert.equal(history.returnAmount, amount);
    assert.equal(history.isCurrentRevision, false);
    assert.equal(history.isDraftRevision, version === draft);
    assert.equal(history.orderNo, draft.orderNo);
  }
});

test('008 存量订单升级后，缺失快照保持 null，不借用档案、配送电话或操作人', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'huoyoupu-order-migrations-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const source = new URL('../../../packages/database/migrations/', import.meta.url);
  for (const file of await readdir(source)) {
    if (file.endsWith('.sql') && file < '009_') await copyFile(new URL(file, source), join(directory, file));
  }
  const {pool, cleanup} = await createTestDatabase({migrationsDirectory: directory});
  t.after(cleanup);
  const actor = await initializeAdministrator(pool, {loginName: 'admin', password});
  const order = randomUUID(), revision = randomUUID(), operation = randomUUID(), line = randomUUID();
  // Seed the 008 schema directly so this upgrade does not require future catalog columns.
  const customer = {id: randomUUID(), name: '客户'};
  const product = {id: randomUUID(), name: '旧商品', baseUnitId: randomUUID()};
  const warehouse = {id: randomUUID(), name: '仓库'};
  await withTransaction(pool, async client => {
    await client.query("INSERT INTO customers(id,code,name,phone) VALUES($1,'C',$2,'1100')", [customer.id, customer.name]);
    await client.query(`INSERT INTO products(id,code,name,generated_mnemonic,effective_mnemonic,base_unit_id)
      VALUES($1,'0001',$2,'jsp','jsp',$3)`, [product.id, product.name, product.baseUnitId]);
    await client.query(`INSERT INTO product_units(id,product_id,name,multiplier_base,default_sale_price)
      VALUES($1,$2,'瓶',1,10)`, [product.baseUnitId, product.id]);
    await client.query("INSERT INTO warehouses(id,code,name) VALUES($1,'W',$2)", [warehouse.id, warehouse.name]);
    const address = {customerName: customer.name, contactName: '联系人', phone: '2200', address: '旧地址'};
    const snapshot: SchemaValue<'OrderLineAdmin'> = {
      id: line, kind: 'normal', readOnly: false, productId: product.id, productName: product.name,
      specification: '', warehouseId: warehouse.id, warehouseName: warehouse.name, unitId: product.baseUnitId,
      unitName: '瓶', quantity: 1, quantityBase: 1, multiplierBase: 1, unitPrice: '10', subtotalAmount: '10.00',
      discountAllocatedAmount: '0.00', netAmount: '10.00', returnedQuantityBase: 0, remark: '',
      costAmount: '0.00', grossProfit: '10.00', allocations: []
    };
    await client.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'confirmOrder',$2)", [operation, actor.id]);
    await client.query(`INSERT INTO sales_orders(id,order_no,status,customer_id,current_revision_id,confirmed_at,created_by)
      VALUES ($1,'XC999999','confirmed',$2,$3,now(),$4)`, [order, customer.id, revision, actor.id]);
    await client.query(`INSERT INTO order_revisions(id,order_id,revision_no,customer_id,customer_snapshot,address_snapshot,
      subtotal_amount,discount_amount,round_off_amount,total_amount,cost_amount,gross_profit,change_reason,created_by,operation_id)
      VALUES ($1,$2,1,$3,$4,$4,10,0,0,10,0,10,'确认销售',$5,$6)`, [revision, order, customer.id, address, actor.id, operation]);
    await client.query('INSERT INTO order_lines(id,order_id) VALUES ($1,$2)', [line, order]);
    await client.query(`INSERT INTO revision_lines(id,revision_id,line_id,position,kind,product_id,warehouse_id,unit_id,
      input_quantity,quantity_base,multiplier_snapshot,unit_price,subtotal_amount,discount_allocated,net_amount,
      cost_amount,gross_profit,snapshot,allocation_input) VALUES (gen_random_uuid(),$1,$2,0,'normal',$3,$4,$5,
      1,1,1,10,10,0,10,0,10,$6,'{}')`, [revision, line, product.id, warehouse.id, product.baseUnitId, snapshot]);
    // A zero-price line split after a partial return has no original input quantity.
    for (const [position, kind] of [[1,'return_history'],[2,'derived']] as const) {
      const id = randomUUID(), returned = kind === 'return_history' ? 1 : 0;
      await client.query('INSERT INTO order_lines(id,order_id) VALUES ($1,$2)', [id,order]);
      const dto = {...snapshot,id,kind,quantity:null,readOnly:!!returned,returnedQuantityBase:returned,
        unitPrice:'0',subtotalAmount:'0.00',grossProfit:'0.00',netAmount:'0.00'};
      await client.query(`INSERT INTO revision_lines(id,revision_id,line_id,position,kind,product_id,warehouse_id,unit_id,
        input_quantity,quantity_base,multiplier_snapshot,unit_price,subtotal_amount,discount_allocated,net_amount,
        cost_amount,gross_profit,snapshot,allocation_input,returned_quantity_base) VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,
        null,1,1,0,0,0,0,0,0,$8,'{}',$9)`, [revision,id,position,kind,product.id,warehouse.id,product.baseUnitId,dto,returned]);
    }
    const receipt = randomUUID(), receiptLine = randomUUID(), receiptOp = randomUUID();
    await client.query("INSERT INTO business_operations(id,kind,actor_id) VALUES ($1,'confirmReceipt',$2)", [receiptOp,actor.id]);
    await client.query(`INSERT INTO receipts(id,receipt_no,kind,warehouse_id,received_at,operator_id,operation_id)
      VALUES ($1,'RK-001','opening',$2,now(),$3,$4)`, [receipt,warehouse.id,actor.id,receiptOp]);
    await client.query(`INSERT INTO receipt_lines(id,receipt_id,product_id,unit_id,quantity,multiplier_snapshot,quantity_base,input_unit_cost,cost_amount)
      VALUES ($1,$2,$3,$4,8,1,8,0.125,1)`, [receiptLine,receipt,product.id,product.baseUnitId]);
    await client.query(`INSERT INTO inventory_batches(id,product_id,warehouse_id,source_kind,receipt_line_id,received_at,cost_unit_id,
      multiplier_snapshot,input_unit_cost,initial_quantity_base,remaining_quantity_base,initial_cost_amount,remaining_cost_amount)
      VALUES (gen_random_uuid(),$1,$2,'receipt',$3,now(),$4,1,0.125,8,5,1,0.62)`, [product.id,warehouse.id,receiptLine,product.baseUnitId]);
  });
  async function amounts() {
    return (await pool.query(`SELECT v.snapshot,v.input_quantity::text,v.quantity_base,v.net_amount,
      r.data,b.initial_cost_amount,b.remaining_cost_amount,b.remaining_quantity_base
      FROM revision_lines v CROSS JOIN inventory_receipt_data r CROSS JOIN inventory_batches b ORDER BY v.position`)).rows;
  }
  const template = randomUUID(), templateVersionId = randomUUID();
  await withTransaction(pool, async client => {
    await client.query("INSERT INTO print_templates(id,name,default_version_id) VALUES ($1,'旧模板',$2)", [template,templateVersionId]);
    await client.query(`INSERT INTO print_template_versions(id,template_id,version_no,config_json,created_by)
      VALUES ($1,$2,1,$3,$4)`, [templateVersionId,template,printConfig,actor.id]);
  });
  const before = await amounts();
  assert.equal(before.length, 3);
  assert.equal((await migrate(pool))[0], '009_order_snapshots.sql');
  assert.deepEqual(await migrate(pool), []);
  const migrated = await getCatalog(pool, 'Unit', product.baseUnitId);
  assert.equal(migrated.defaultSalePrice, '10.000000');
  assert.equal(migrated.defaultSalePriceSet, true);
  assert.equal(migrated.wholesalePrice, null);
  assert.equal((await getCatalog(pool, 'Customer', customer.id)).priceTier, 'retail');
  assert.deepEqual(await amounts(), before);
  const legacy = await getOrder(pool, order);
  assert.deepEqual(legacy.lines.map(l => l.quantity), [1,null,null]);
  const printed = await printData(pool, order, {templateVersionId});
  assert.equal(printed.quantityTotal, '3');
  assert.deepEqual(printed.order.lines.map(l => [l.quantity,l.quantityBase,l.netAmount]),
    before.map(r => [r.snapshot.quantity,r.snapshot.quantityBase,r.snapshot.netAmount]));
  assert.equal(legacy.orderNo, 'XC999999');
  assert.equal((await pool.query("SELECT nextval('sales_order_number_seq') AS serial")).rows[0].serial, '1000000');
  assert.equal(legacy.customerPhone, null);
  assert.equal(legacy.issuerName, null);
  assert.equal(legacy.lines[0]!.productCode, null);
  assert.equal(legacy.deliverySnapshot.phone, '2200');
});
