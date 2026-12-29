import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { withTransaction } from '@huoyoupu/database';
import { validateSchema } from '@huoyoupu/contracts';
import { apiFixture, writeHeaders } from './helpers.js';
import { printConfig } from './printing-fixtures.js';
import { createProduct, createCustomer, createWarehouse } from '../src/modules/catalog/service.js';
import { quoteCustomerPrice } from '../src/modules/catalog/pricing.js';
import { historicalPrice } from '../src/modules/sales/reads.js';
import {
  importLegacyDocument,
  recordLegacyCoverage,
  linkLegacyDocuments,
  type LegacyImport,
} from '../src/modules/legacy/import.js';

test('历史快照保留原行和业务日期，核实、取价、复制和重打均不重放历史', async () => {
  const f = await apiFixture();
  try {
    const admin = await f.login();
    const get = (url: string, user = admin) =>
      f.app.inject({ url: '/api/v1' + url, headers: { cookie: user.cookie } });
    const write = (
      url: string,
      payload: object,
      user = admin,
      headers = writeHeaders(user),
      method: 'POST' | 'PATCH' = 'POST'
    ) => f.app.inject({ method, url: '/api/v1' + url, headers, payload });
    const credentials = { loginName: 'legacy-employee', password: 'fictional-legacy-password', role: 'employee' };
    assert.equal((await write('/users', credentials)).statusCode, 201);
    const employee = await f.login(credentials.loginName, credentials.password);
    const { customer, warehouse, product } = await withTransaction(f.pool, async (client) => ({
      customer: await createCustomer(client, { code: 'LC', name: '新客户名', phone: '000-current' }),
      warehouse: await createWarehouse(client, { code: 'LW', name: '新仓库名' }),
      product: await createProduct(client, {
        code: 'LP',
        name: '新商品名',
        baseUnit: { name: '瓶', defaultSalePrice: '2' },
        units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '24' }],
      }),
    }));
    const unit = product.units.find((u) => u.name === '件')!;
    const line = {
      productId: product.id,
      unitId: unit.id,
      productName: '原商品名',
      unitName: '旧件',
      quantityText: '0.500',
      quantityBase: 6,
      multiplierBase: 12,
      unitPrice: '16',
      amount: '8',
      evidence: { row: 5, cost: 'private' },
    };
    const source = '年度账',
      batchId = randomUUID();
    const input: LegacyImport = {
      source,
      batchId,
      kind: 'sale',
      originalNo: 'XC000001',
      businessDate: '2023-12-31',
      customerId: customer.id,
      partyName: '原客户名',
      warehouseId: warehouse.id,
      amount: '16',
      originalStatus: '未结',
      evidence: { sheet: '销售', cash: 'private' },
      lines: [line, { ...line, evidence: { row: 6 } }],
    };
    const { sale, receipt, purchase, second } = await withTransaction(f.pool, async (client) => {
      await recordLegacyCoverage(client, {
        source,
        batchId,
        coveredFrom: '2023-01-01T00:00:00+08:00',
        coveredUntil: '2025-01-01T00:00:00+08:00',
        cutoverAt: '2025-01-01T00:00:00+08:00',
      });
      const sale = await importLegacyDocument(client, input);
      const receipt = await importLegacyDocument(client, { ...input, kind: 'receipt', amount: '4', lines: [] });
      const purchase = await importLegacyDocument(client, {
        source,
        kind: 'purchase',
        originalNo: 'XC000001',
        businessDate: '2024-01-01',
        occurredAt: '2023-12-31T16:00:00.123456Z',
        amount: '8',
        lines: [line],
      });
      const second = await importLegacyDocument(client, {
        ...input,
        source: '另一个账套',
        amount: '9',
        lines: [{ ...line, amount: '9', unitPrice: '18' }],
      });
      await linkLegacyDocuments(client, {
        documentId: sale,
        relatedId: receipt,
        verified: false,
        reason: '人工待核',
      });
      return { sale, receipt, purchase, second };
    });
    await assert.rejects(
      withTransaction(f.pool, (client) => importLegacyDocument(client, input)),
      { code: '23505' }
    );
    await assert.rejects(f.pool.query('UPDATE legacy_documents SET amount=0 WHERE id=$1', [sale]), {
      code: '23514',
    });
    await assert.rejects(f.pool.query('DELETE FROM legacy_lines WHERE document_id=$1', [sale]), { code: '23514' });
    const path = '/legacy-documents/' + sale;
    const detail = await get(path);
    assert.equal(detail.statusCode, 200, detail.body);
    const data = detail.json();
    assert.equal(data.kind, 'sale');
    assert.equal(data.occurredAt, null);
    assert.equal(data.lines.length, 2);
    assert.equal(data.lines[1].quantityText, '0.500');
    assert.notEqual(data.lines[0].id, data.lines[1].id);
    assert.equal(data.links[0].id, receipt);
    assert.equal(data.links[0].verified, false);
    assert.equal(data.outstanding, null);
    assert.equal((await get('/legacy-documents/' + purchase)).json().occurredAt, '2023-12-31T16:00:00.123456Z');
    assert.equal((await get('/legacy-documents/' + purchase, employee)).statusCode, 404);
    assert.equal((await get('/legacy-documents?kind=receipt', employee)).statusCode, 403);
    assert.equal((await get('/legacy-documents/' + receipt, employee)).statusCode, 404);
    assert.equal((await get(path + '/copy', employee)).statusCode, 403);
    assert.equal((await get(path, employee)).json().partyName, '原客户名');
    assert.equal(validateSchema('LegacyDocumentPublic', data), false);
    const list =
      '/legacy-documents?kind=sale&from=2023-12-31&to=2023-12-31&productId=' +
      product.id +
      '&warehouseId=' +
      warehouse.id +
      '&limit=1';
    const first = (await get(list, employee)).json();
    assert.equal(first.total, 2);
    assert.equal(first.totalAmount, '25.00');
    assert.ok(first.nextCursor);
    const next = (await get(list + '&cursor=' + first.nextCursor, employee)).json();
    assert.notEqual(first.items[0].id, next.items[0].id);
    assert.equal(next.nextCursor, null);
    assert.equal((await get(list + '&source=other&cursor=' + first.nextCursor, employee)).statusCode, 400);

    const price = () => quoteCustomerPrice(f.pool, customer.id, product.id, unit.id, historicalPrice);
    assert.equal((await price()).source, 'default');
    const review = {
      expectedVersion: 0,
      verified: true,
      returnedQuantityBase: 0,
      returnedAmount: '0.00',
      reason: '核对旧包装与退货',
    };
    const target = path + '/lines/' + data.lines[0].id + '/reviews';
    assert.equal((await write(target, review, employee)).statusCode, 403);
    const result = await write(target, review);
    assert.equal(result.statusCode, 201, result.body);
    assert.equal((await write(target, review)).statusCode, 409);
    assert.equal((await price()).unitPrice, '16.000000');
    const copy = (await get(path + '/copy')).json();
    assert.deepEqual(copy.lines[0].issues, []);
    assert.ok(copy.lines[1].issues.length);
    assert.equal(copy.lines[1].unitId, null);
    assert.equal(copy.originalNo, undefined);
    assert.ok((await get('/legacy-documents/' + purchase + '/copy')).json().issues.length);
    const secondPath = '/legacy-documents/' + second;
    const other = (await get(secondPath)).json().lines[0].id;
    assert.equal((await write(secondPath + '/lines/' + other + '/reviews', review)).statusCode, 201);
    assert.equal((await price()).source, 'ambiguous');
    assert.equal(
      (await write(target, { ...review, expectedVersion: 1, returnedQuantityBase: 7 })).statusCode,
      422
    );
    assert.equal(
      (await write(target, { ...review, expectedVersion: 1, returnedQuantityBase: 6, returnedAmount: '8.00' }))
        .statusCode,
      201
    );
    assert.equal((await price()).unitPrice, '18.000000');
    await f.pool.query('UPDATE products SET active=false WHERE id=$1', [product.id]);
    assert.equal((await get(path + '/copy')).json().lines[0].productId, null);

    const template = (await write('/print-templates', { name: '旧模板', config: printConfig })).json();
    const templateVersionId = template.currentTemplateVersionId;
    const printPath = path + '/print-data';
    const preview = await get(printPath + '?templateVersionId=' + templateVersionId, employee);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().label, '历史单据');
    assert.equal(preview.json().document.lines[0].productName, '原商品名');
    assert.doesNotMatch(preview.body, /private|新客户名|未结|000-current|evidence|allocations|returnedAmount/);
    const jobPath = path + '/print-jobs',
      printInput = { templateVersionId, clientPlatform: 'desktop_web' };
    const headers = writeHeaders(employee);
    const job = await write(jobPath, printInput, employee, headers);
    assert.equal(job.statusCode, 201, job.body);
    assert.equal((await write(jobPath, printInput, employee, headers)).json().id, job.json().id);
    const status = { status: 'user_confirmed', note: '检查纸面' };
    assert.equal(
      (await write('/print-jobs/' + job.json().id + '/status', status, employee, writeHeaders(employee), 'PATCH'))
        .statusCode,
      404
    );
    assert.equal(
      (
        await write(
          '/legacy-print-jobs/' + job.json().id + '/status',
          status,
          employee,
          writeHeaders(employee),
          'PATCH'
        )
      ).statusCode,
      200
    );
    assert.equal((await write(jobPath, printInput, employee)).statusCode, 409);
    const version = await write('/print-templates/' + template.id + '/versions', {
      expectedVersion: template.version,
      config: { ...printConfig, minRowHeightMm: 9 },
    });
    assert.equal(version.statusCode, 201, version.body);
    assert.equal(
      (await get(printPath + '?jobId=' + job.json().id, employee)).json().templateVersionId,
      templateVersionId
    );
    assert.equal((await get(jobPath, employee)).json().items.length, 1);
    assert.equal((await write(jobPath, { ...printInput, reprintConfirmed: true }, employee)).statusCode, 201);
    for (const table of [
      'sales_orders',
      'stock_movements',
      'customer_ledger_entries',
      'supplier_entries',
      'cash_events',
    ]) {
      assert.equal((await f.pool.query('SELECT count(*) FROM ' + table)).rows[0].count, '0', table);
    }
  } finally {
    await f.cleanup();
  }
});

test('历史复制经现行销售和采购草稿建单，小数包装打印保留原始单位和精确合计', async () => {
  const f = await apiFixture();
  try {
    const admin = await f.login();
    const get = async (url: string) => {
      const response = await f.app.inject({ url: '/api/v1' + url, headers: { cookie: admin.cookie } });
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const write = async (url: string, payload: object, status = 201) => {
      const response = await f.app.inject({
        method: 'POST',
        url: '/api/v1' + url,
        headers: writeHeaders(admin),
        payload,
      });
      assert.equal(response.statusCode, status, response.body);
      return response.json();
    };
    const supplier = await write('/suppliers', { code: 'LS', name: '供应商' });
    const customer = await write('/customers', { code: 'LC', name: '当前客户' });
    await write('/customers/' + customer.id + '/addresses', {
      isDefault: true,
      contactName: '当前联系人',
      address: '当前客户配送地址',
    });
    const warehouse = await write('/warehouses', { code: 'LW', name: '仓库' });
    const product = await write('/products', {
      code: 'LP',
      name: '商品',
      baseUnit: { name: '瓶', defaultSalePrice: '2' },
      units: [{ name: '件', multiplierBase: 10, defaultSalePrice: '20' }],
    });
    const unit = product.units.find((u: { name: string }) => u.name === '件');
    const base = {
      source: '原账',
      originalNo: 'XC000001',
      businessDate: '2023-12-31',
      warehouseId: warehouse.id,
      amount: '6',
      lines: [1, 2].map((q) => ({
        productId: product.id,
        unitId: unit.id,
        quantityText: '0.' + q,
        quantityBase: q,
        unitName: '件',
        multiplierBase: 10,
        verified: true,
        unitPrice: '20',
        amount: String(2 * q),
      })),
    };
    const [sale, purchase] = await withTransaction(f.pool, async (c) => [
      await importLegacyDocument(c, { ...base, kind: 'sale', customerId: customer.id }),
      await importLegacyDocument(c, { ...base, kind: 'purchase', supplierId: supplier.id }),
    ]);
    const copy = async (id: string) => {
      const seed = await get('/legacy-documents/' + id + '/copy');
      assert.deepEqual(seed.issues, []);
      return {
        ...seed,
        lines: seed.lines.map((line: Record<string, unknown>) => {
          assert.deepEqual(line.issues, []);
          const { productId, warehouseId, unitId, quantity, unitPrice } = line;
          return { productId, warehouseId, unitId, quantity, unitPrice };
        }),
      };
    };
    const buy = await copy(purchase);
    const po = await write('/purchases', {
      supplierId: buy.supplierId,
      warehouseId: buy.warehouseId,
      receivedAt: new Date().toISOString(),
      lines: buy.lines,
    });
    assert.equal(po.status, 'draft');
    assert.equal(po.payable, '6.00');
    const sell = await copy(sale);
    const draft = await write('/orders', {
      customerId: sell.customerId,
      discountAmount: '0.00',
      roundOffAmount: '0.00',
      lines: sell.lines.map((l: object) => ({ ...l, clientLineId: randomUUID(), allocationMode: 'auto' })),
    });
    assert.equal(draft.status, 'draft');
    assert.equal(draft.deliverySnapshot.customerName, '当前客户');
    assert.equal((await f.pool.query('SELECT count(*) FROM stock_movements')).rows[0].count, '0');
    assert.notEqual(draft.id, sale);
    await write('/receipts', {
      kind: 'opening',
      warehouseId: warehouse.id,
      receivedAt: new Date().toISOString(),
      lines: [{ productId: product.id, unitId: product.baseUnitId, quantity: 10, unitCost: '1' }],
    });
    const order = await write('/orders/' + draft.id + '/confirm', { expectedVersion: draft.version }, 200);
    const template = await write('/print-templates', { name: '小数测试', config: printConfig });
    const templateVersionId = template.currentTemplateVersionId;
    const printed = await get('/orders/' + order.id + '/print-data?templateVersionId=' + templateVersionId);
    const batched = await write('/print-batches/preview', { orderIds: [order.id], templateVersionId }, 200);
    for (const result of [printed, batched.items[0]]) {
      assert.equal(result.quantityTotal, '0.3');
      assert.equal(result.order.totalAmount, '6.00');
      assert.equal(result.order.lines[0].quantity, '0.1');
      assert.equal(result.order.lines[1].quantity, '0.2');
      assert.equal(result.order.lines[1].quantityBase, 2);
      assert.equal(result.order.lines[1].multiplierBase, 10);
    }
    await write('/orders/' + order.id + '/revisions', {
      expectedVersion: order.version,
      reason: '补充备注',
      remark: '修改',
      lineChanges: [],
    });
    const saved = await get(
      '/orders/' +
        order.id +
        '/print-data?templateVersionId=' +
        templateVersionId +
        '&revisionId=' +
        order.revisionId
    );
    assert.equal(saved.isCurrentOrderRevision, false);
    assert.equal(saved.quantityTotal, '0.3');
  } finally {
    await f.cleanup();
  }
});

test('历史详情衔接逐单未收、冲正和新退，复核不能覆盖已退额度', async () => {
  const f = await apiFixture();
  try {
    const admin = await f.login();
    const post = async (url: string, payload: object, status = 201) => {
      const res = await f.app.inject({
        method: 'POST',
        url: '/api/v1' + url,
        headers: writeHeaders(admin),
        payload,
      });
      assert.equal(res.statusCode, status, res.body);
      return res.json();
    };
    const { id: customerId } = await post('/customers', { code: 'legacy-cutover', name: '客户' });
    const { id: productId, baseUnitId: unitId } = await post('/products', {
      code: 'legacy-sku',
      name: '商品',
      baseUnit: { name: '瓶', defaultSalePrice: '10' },
    });
    const reason = '合成对账凭证',
      businessDate = '2024-12-31',
      legacyLineId = randomUUID();
    const legacyDocumentId = await withTransaction(f.pool, (client) =>
      importLegacyDocument(client, {
        source: '旧单',
        originalNo: '0001',
        kind: 'sale',
        customerId,
        businessDate,
        originalStatus: '历史未收',
        amount: '100.00',
        lines: [
          {
            id: legacyLineId,
            productId,
            unitId,
            quantityText: '10',
            quantityBase: 10,
            multiplierBase: 1,
            unitPrice: '10',
            amount: '100',
            verified: true,
          },
        ],
      })
    );
    const path = '/legacy-documents/' + legacyDocumentId;
    const detail = async () => {
      const res = await f.app.inject({ url: '/api/v1' + path, headers: { cookie: admin.cookie } });
      assert.equal(res.statusCode, 200, res.body);
      return res.json();
    };
    await post('/customers/' + customerId + '/opening-balance', {
      amount: '80.00',
      reason,
      effectiveAt: '2025-01-01T00:00:00+08:00',
      items: [{ amount: '80.00', legacyDocumentId, businessDate, reason }],
    });
    const receipt = await post('/cash-events', {
      kind: 'receipt',
      method: 'cash',
      customerId,
      occurredAt: '2025-01-02T00:00:00+08:00',
      amount: '30.00',
      allocationMode: 'auto',
    });
    assert.equal((await detail()).outstanding, '50.00');
    await post('/cash-events/' + receipt.id + '/reverse', { expectedVersion: 1, reason }, 200);
    let state = await detail();
    assert.equal(state.outstanding, '80.00');
    assert.deepEqual(state.lines[0].returnState, {expectedVersion: 1, returnableQuantityBase: 10, returnableAmount: '100.00'});
    assert.equal(state.allocations.length, 2);
    assert.deepEqual(state.allocations.map((a: { kind: string }) => a.kind).sort(), ['allocate', 'release']);
    await post('/independent-returns', {
      kind: 'legacy',
      customerId,
      reason,
      verification: reason,
      expectedVersion: 1,
      legacyLineId,
      quantityBase: 3,
    });
    state = await detail();
    assert.equal(state.outstanding, '50.00');
    assert.equal(state.originalStatus, '历史未收');
    assert.deepEqual(state.lines[0].returnState, {expectedVersion: 2, returnableQuantityBase: 7, returnableAmount: '70.00'});
    assert.equal(state.returns[0].quantityBase, 3);
    assert.equal(state.returns[0].amount, '30.00');
    const review = path + '/lines/' + legacyLineId + '/reviews';
    await post(
      review,
      { expectedVersion: 0, verified: true, returnedQuantityBase: 8, returnedAmount: '70.00', reason },
      422
    );
    await post(
      review,
      { expectedVersion: 0, verified: true, returnedQuantityBase: 7, returnedAmount: '80.00', reason },
      422
    );
    await post(review, {
      expectedVersion: 0,
      verified: true,
      returnedQuantityBase: 7,
      returnedAmount: '70.00',
      reason,
    });
    const reviewed = (await detail()).lines[0];
    assert.equal(reviewed.reviewVersion, 1);
    assert.deepEqual(reviewed.returnState, {expectedVersion: 3, returnableQuantityBase: 0, returnableAmount: '0.00'});
  } finally {
    await f.cleanup();
  }
});
