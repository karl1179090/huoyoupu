import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { parseSchema, parseOperationResponse } from '@huoyoupu/contracts';
import { apiFixture, password, writeHeaders } from './helpers.js';

const jan = '2025-01-20T00:00:00+08:00',
  feb = '2025-02-01T00:00:00+08:00',
  mar = '2025-03-10T00:00:00+08:00';
async function setup() {
  const f = await apiFixture(),
    admin = await f.login();
  async function write(url: string, payload: object, status = 201, key = randomUUID(), method: 'POST' | 'PATCH' = 'POST') {
    const r = await f.app.inject({ method, url: '/api/v1' + url, headers: writeHeaders(admin, key), payload });
    assert.equal(r.statusCode, status, url + ' ' + r.body);
    return r.json();
  }
  async function read(url: string) {
    const r = await f.app.inject({ url: '/api/v1' + url, headers: { cookie: admin.cookie } });
    assert.equal(r.statusCode, 200, url + ' ' + r.body);
    return r.json();
  }
  async function fixtures() {
    const w = async (code: string) => parseSchema('Warehouse', await write('/warehouses', { code, name: code }));
    const a = await w('A'),
      b = await w('B');
    const p = parseSchema(
      'Product',
      await write('/products', {
        code: 'DRINK',
        name: '饮料',
        baseUnit: { name: '瓶', defaultSalePrice: '25', defaultReceiptCost: '7' },
        units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '300', defaultReceiptCost: '50' }],
      })
    );
    const s = parseSchema('Supplier', await write('/suppliers', { code: 'S-01', name: '供应商甲' }));
    const supplierId = s.id,
      warehouseId = a.id,
      item = { productId: p.id, unitId: p.baseUnitId, quantity: 6, unitPrice: '10' };
    const base = { supplierId, warehouseId, receivedAt: feb },
      path = '/suppliers/' + supplierId;
    return { a, b, p, s, item, base, path };
  }
  return { ...f, admin, write, read, fixtures };
}

test('预付、分仓采购、按批退货、部分退款、冲正和月结可逐项复算', async () => {
  const { read, write, fixtures, pool, cleanup } = await setup();
  try {
    const { a, b, p, s, item, base, path } = await fixtures();
    const price = path + '/purchase-quote?productId=' + p.id + '&unitId=' + p.baseUnitId;
    assert.equal((await read(price)).unitPrice, '7.000000');
    await write(path + '/payments', { expectedVersion: 1, amount: '80.00', effectiveAt: jan, prepayment: true });
    const draft = parseSchema(
      'Purchase',
      await write('/purchases', {
        ...base,
        lines: [item, { ...item, warehouseId: b.id, quantity: 4 }, { ...item, unitPrice: '0', gift: true }],
        fees: [{ name: '运费', amount: '10.00', payee: 'external', capitalize: true }],
      })
    );
    assert.deepEqual(
      draft.lines.map((l) => l.costAmount),
      ['66.00', '44.00', '0.00']
    );
    assert.equal(draft.payable, '100.00');
    assert.equal((await read(path + '/balance')).net, '-80.00');
    assert.equal((await pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count, '0');
    const url = '/purchases/' + draft.id,
      key = randomUUID(),
      payload = { expectedVersion: 1, accountVersion: 2, payment: '20.00', credit: '80.00' };
    await write(url + '/confirm', { ...payload, accountVersion: 1 }, 409);
    const doc = parseSchema('Purchase', await write(url + '/confirm', payload, 201, key));
    assert.deepEqual(await write(url + '/confirm', payload, 201, key), doc);
    await write(url + '/confirm', payload, 409);
    assert.equal((await pool.query('SELECT count(*) FROM receipts')).rows[0].count, '2');
    assert.equal((await read('/receipts/' + doc.lines[1]!.receiptId)).lines[0].costAmount, '44.00');
    assert.equal((await read('/purchases?productId=' + p.id + '&warehouseId=' + b.id)).items[0].id, doc.id);
    assert.equal((await read(price)).unitPrice, '10.000000');
    assert.equal((await read(path + '/balance')).net, '0.00');
    const copy = parseSchema('Purchase', await write(url + '/copy', { expectedVersion: 2 }));
    assert.equal(copy.status, 'draft');
    assert.equal(copy.payment, '0.00');
    assert.equal(copy.credit, '0.00');
    assert.equal(copy.lines[0]!.batchId, undefined);
    const line = {
      ...item,
      quantity: 3,
      purchaseLineId: doc.lines[0]!.id,
      batchId: doc.lines[0]!.batchId,
      warehouseId: a.id,
    };
    const returned = { supplierId: s.id, returnedAt: mar, reason: '质量', lines: [line], accountVersion: 3 };
    await write(url + '/returns', { ...returned, lines: [{ ...line, unitPrice: '21' }] }, 409);
    const ret = parseSchema('PurchaseReturn', await write(url + '/returns', returned));
    assert.equal(ret.amount, '30.00');
    assert.equal(ret.costAmount, '33.00');
    assert.equal(ret.difference, '3.00');
    assert.equal((await read('/purchase-returns/' + ret.id)).lines[0].batchId, line.batchId);
    const balance = await read(path + '/balance');
    assert.equal(balance.refundable, '30.00');
    await write(path + '/refunds', { expectedVersion: 4, amount: '31.00', effectiveAt: mar }, 409);
    assert.equal((await write(path + '/refunds', { expectedVersion: 4, amount: '20.00', effectiveAt: mar })).net, '-10.00');
    const ledger = parseSchema('SupplierLedger', await read(path + '/ledger'));
    assert.equal(ledger.allocations.filter((a) => a.releasesId).length, 2);
    const stmt = async (month: string, expectedVersion: number) =>
      parseSchema('SupplierStatement', await write(path + '/statements', { month, expectedVersion }));
    const second = await stmt('2025-02', 5);
    assert.deepEqual(
      [second.opening, second.purchases, second.payments, second.closing],
      ['-80.00', '100.00', '20.00', '0.00']
    );
    const third = await stmt('2025-03', 6);
    assert.deepEqual([third.returns, third.refunds, third.closing], ['30.00', '20.00', '-10.00']);
    const old = ledger.entries.find((e) => e.kind === 'payment' && e.amount === '-80.00')!,
      refund = ledger.entries.find((e) => e.kind === 'refund')!;
    const reverse = (id: string, version: number, status = 201) =>
      write(path + '/entries/' + id + '/reverse', { reason: '核对', expectedVersion: version }, status);
    await reverse(old.id, 7, 409);
    await reverse(refund.id, 7);
    const result = await reverse(old.id, 8);
    assert.equal(result.net, '50.00');
    assert.deepEqual((await read(path + '/statements?month=2025-03')).items, [third]);
    const period = { mode: 'custom', start: jan, end: '2025-04-01T00:00:00+08:00' },
      filters = { supplierIds: [s.id] };
    const summary = parseSchema(
      'Report_purchase_summary',
      await write('/reports/query', { kind: 'purchase_summary', period, filters, groupBy: ['supplier'] }, 200)
    ).rows;
    assert.deepEqual(summary, [
      {
        supplierId: s.id,
        supplierName: s.name,
        purchaseAmount: '100.00',
        returnAmount: '30.00',
        netPurchaseAmount: '70.00',
        purchaseCount: 1,
      },
    ]);
    const cash = parseSchema(
      'Report_supplier_cash_flow',
      await write('/reports/query', { kind: 'supplier_cash_flow', period, filters }, 200)
    );
    assert.deepEqual(
      cash.rows.map((r) => [r.kind, r.amount]),
      [
        ['payment', '80.00'],
        ['payment', '20.00'],
        ['refund', '20.00'],
      ]
    );
    const later = parseSchema(
      'Report_supplier_cash_flow',
      await write(
        '/reports/query',
        {
          kind: 'supplier_cash_flow',
          period: {
            mode: 'custom',
            start: new Date(Date.now() - 86400000).toISOString(),
            end: new Date(Date.now() + 1000).toISOString(),
          },
          filters,
        },
        200
      )
    );
    assert.deepEqual(later.rows.map((r) => [r.kind, r.amount]).sort(), [
      ['payment_reversal', '80.00'],
      ['refund_reversal', '20.00'],
    ]);
    assert.equal((await pool.query('SELECT sum(remaining_cost_amount) FROM inventory_batches')).rows[0].sum, '77.00');
  } finally {
    await cleanup();
  }
});

test('供应商编码并发唯一、期初只计一次、定向分配及预付并发校验', async () => {
  const { admin, app, write, read, login, fixtures, cleanup } = await setup();
  try {
    const { s, path, base, item } = await fixtures();
    const races = await Promise.all(
      ['B', ' b '].map((code) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/suppliers',
          headers: writeHeaders(admin),
          payload: { code, name: '同名' },
        })
      )
    );
    assert.deepEqual(races.map((r) => r.statusCode).sort(), [201, 409]);
    const other = races.find((r) => r.statusCode === 201)!.json();
    const opening = {
      expectedVersion: 1,
      effectiveAt: feb,
      amount: '140.00',
      reason: '核准',
      items: [
        { amount: '80.00', businessDate: '2024-12-01', reason: '未结单二' },
        { amount: '60.00', businessDate: '2024-11-30', reason: '未结单一' },
      ],
    };
    assert.equal((await write(path + '/opening', opening)).net, '140.00');
    await write(path + '/opening', { ...opening, expectedVersion: 2 }, 409);
    await write(path + '/payments', { expectedVersion: 2, amount: '100.00', effectiveAt: feb });
    const ledger = parseSchema('SupplierLedger', await read(path + '/unpaid'));
    assert.equal(ledger.entries.length, 1);
    assert.equal(ledger.entries[0]!.remaining, '40.00');
    const targets = [{ targetId: ledger.entries[0]!.id, amount: '30.00' }];
    await write(
      '/suppliers/' + other.id + '/payments',
      { expectedVersion: 1, amount: '30.00', effectiveAt: mar, targets },
      409
    );
    await write(path + '/payments', { expectedVersion: 3, amount: '50.00', effectiveAt: mar, prepayment: true });
    const allocations = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: '/api/v1' + path + '/allocations',
          headers: writeHeaders(admin),
          payload: { expectedVersion: 4, targets },
        })
      )
    );
    assert.deepEqual(allocations.map((r) => r.statusCode).sort(), [201, 409]);
    await write(path, { name: '停用后', expectedVersion: 1, active: false }, 200, randomUUID(), 'PATCH');
    await write('/purchases', { ...base, lines: [item] }, 409);
    assert.equal(
      (await write(path + '/payments', { expectedVersion: 5, amount: '10.00', effectiveAt: mar })).unpaid,
      '0.00'
    );
    await write('/users', { loginName: 'purchasing-employee', password, role: 'employee' });
    const employee = await login('purchasing-employee');
    const suppliers = parseSchema('SupplierPage', await read('/suppliers'));
    assert.throws(() => parseOperationResponse('listSuppliers', 200, 'employee', suppliers));
    assert.equal(suppliers.items.find((v) => v.id === s.id)?.active, false);
    for (const url of [path, path + '/balance', path + '/ledger', '/purchases', '/purchase-returns']) {
      const denied = await app.inject({ url: '/api/v1' + url, headers: { cookie: employee.cookie } });
      assert.equal(denied.statusCode, 403);
      assert.ok(!/供应商甲|amount|payable|unitPrice|costAmount/.test(denied.body));
    }
    assert.equal(
      (await app.inject({ method: 'POST', url: '/api/v1/purchases', headers: writeHeaders(employee), payload: {} }))
        .statusCode,
      403
    );
  } finally {
    await cleanup();
  }
});

test('逐行分摊、全零指定分配、尾差、分仓失败回滚及小数包装', async () => {
  const { write, read, fixtures, pool, cleanup } = await setup();
  try {
    const { b, p, s, base, item, path } = await fixtures();
    const unit = p.units.find((u) => u.multiplierBase === 12)!;
    const gift = { ...item, quantity: '0.5', unitId: unit.id, unitPrice: '0', gift: true };
    const fee = { amount: '0.01', name: '配送', capitalize: true, payee: 'supplier' };
    await write('/purchases', { ...base, lines: [gift], fees: [fee] }, 422);
    await write('/purchases', { ...base, lines: [gift], fees: [{ ...fee, allocations: ['0.00'] }] }, 422);
    await write('/purchases', { ...base, lines: [{ ...gift, quantity: '0.01' }] }, 422);
    const zero = parseSchema(
      'Purchase',
      await write('/purchases', { ...base, lines: [gift], fees: [{ ...fee, allocations: ['0.01'] }] })
    );
    assert.deepEqual(
      [zero.amount, zero.payable, zero.lines[0]!.costAmount, zero.lines[0]!.quantityBase],
      ['0.00', '0.01', '0.01', 6]
    );
    const doc = await write('/purchases/' + zero.id + '/confirm', { expectedVersion: 1, accountVersion: 1 });
    assert.equal((await read('/receipts/' + doc.lines[0].receiptId)).lines[0].quantity, '0.5');
    const input = { ...base, lines: [item, { ...item, warehouseId: b.id }], fees: [fee] };
    const draft = parseSchema('Purchase', await write('/purchases', input));
    assert.deepEqual(
      draft.lines.map((l) => l.costAmount),
      ['60.01', '60.00']
    );
    const url = '/purchases/' + draft.id;
    await write(url, { ...input, expectedVersion: 1, note: '复核' }, 200, randomUUID(), 'PATCH');
    await write(url, { ...input, expectedVersion: 1 }, 409, randomUUID(), 'PATCH');
    const confirmation = { expectedVersion: 2, accountVersion: 2, payment: '10.00' };
    await pool.query('UPDATE warehouses SET active=false WHERE id=$1', [b.id]);
    await write(url + '/confirm', confirmation, 409);
    await pool.query('UPDATE warehouses SET active=true WHERE id=$1', [b.id]);
    // A real second-receipt constraint failure exercises rollback after the first batch has been inserted.
    await pool.query(`ALTER TABLE receipts ADD CONSTRAINT test_last_warehouse CHECK(warehouse_id<> '${b.id}'::uuid)`);
    await write(url + '/confirm', confirmation, 422);
    await pool.query('ALTER TABLE receipts DROP CONSTRAINT test_last_warehouse');
    await write(url + '/confirm', { ...confirmation, payment: '120.02' }, 422);
    assert.equal((await read(url)).status, 'draft');
    assert.equal((await read(path + '/balance')).version, 2);
    assert.equal((await pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count, '1');
    assert.equal((await pool.query('SELECT count(*) FROM stock_movements')).rows[0].count, '1');
    const result = parseSchema('Purchase', await write(url + '/confirm', confirmation));
    assert.equal(result.payable, '120.01');
    await write(path, { name: '新名称', active: false, expectedVersion: 1 }, 200, randomUUID(), 'PATCH');
    assert.equal((await read(url)).supplier.name, s.name);
    const inputReturn = {
      supplierId: s.id,
      accountVersion: 3,
      reason: '散货退回',
      returnedAt: mar,
      lines: [{ ...item, quantity: 7, batchId: result.lines[1]!.batchId, warehouseId: b.id }],
    };
    await write('/purchase-returns', inputReturn, 409);
    const returned = await write('/purchase-returns', { ...inputReturn, lines: [{ ...inputReturn.lines[0], quantity: 2 }] });
    assert.equal(returned.amount, '20.00');
    assert.equal(returned.costAmount, '20.00');
    assert.equal((await read(path + '/balance')).net, '90.02');
  } finally {
    await cleanup();
  }
});

test('有效旧采购报价、同日多价、当前优先及全退回退；拒绝绕过供应商入账', async () => {
  const { write, read, fixtures, pool, cleanup } = await setup();
  try {
    const { s, p, a, item, path, base } = await fixtures();
    const price = path + '/purchase-quote?productId=' + p.id + '&unitId=' + p.baseUnitId;
    const historical = async (no: string, value: string, status = '', multiplier = 1) => {
      const id = randomUUID();
      await pool.query(
        `INSERT INTO legacy_documents(id,source,kind,original_no,business_date,supplier_id,amount,original_status) VALUES($1,'历史','purchase',$2,'2024-12-15',$3,$4,$5)`,
        [id, no, s.id, value, status]
      );
      await pool.query(
        `INSERT INTO legacy_lines(id,document_id,position,product_id,unit_id,quantity_base,multiplier_base,unit_price,amount,verified)
        VALUES($1,$2,1,$3,$4,1,$6,$5,$5,true)`,
        [randomUUID(), id, p.id, p.baseUnitId, value, multiplier]
      );
    };
    await historical('voided', '5.50', '已作废');
    await historical('other-pack', '7.70', '', 12);
    assert.equal((await read(price)).source, 'default');
    await pool.query('UPDATE product_units SET default_receipt_cost=0,version=version+1 WHERE id=$1', [item.unitId]);
    const empty = parseSchema('PurchaseQuote', await read(price));
    assert.equal(empty.source, 'manual');
    assert.equal(empty.unitPrice, null);
    await write('/purchases', { ...base, lines: [{ ...item, unitPrice: '0', priceVersion: empty.priceVersion }] }, 409);
    await historical('A', '9.80');
    const single = parseSchema('PurchaseQuote', await read(price));
    assert.equal(single.unitPrice, '9.800000');
    const lineFromQuote = { ...item, unitPrice: '9.80', priceVersion: single.priceVersion };
    const fromHistory = await write('/purchases', { ...base, lines: [lineFromQuote] });
    assert.equal(fromHistory.lines[0].priceOrigin, 'auto');
    await historical('B', '9.70');
    const ambiguous = parseSchema('PurchaseQuote', await read(price));
    assert.equal(ambiguous.source, 'ambiguous');
    await write('/purchases/' + fromHistory.id + '/confirm', { accountVersion: 1, expectedVersion: 1 }, 409);
    await write('/purchases', { ...base, lines: [{ ...lineFromQuote, priceVersion: ambiguous.priceVersion }] }, 409);
    await write('/purchases', { ...base, lines: [{ ...item, unitPrice: '9.80', priceOrigin: 'manual' }] });
    const receipt = {
      warehouseId: a.id,
      receivedAt: jan,
      lines: [{ quantity: 1, unitCost: '3', productId: p.id, unitId: p.baseUnitId }],
    };
    await write('/receipts', { ...receipt, kind: 'purchase', supplierReference: s.code }, 409);
    assert.equal((await write('/receipts', { ...receipt, kind: 'opening' })).kind, 'opening');
    const draft = await write('/purchases', { ...base, lines: [item] });
    const url = '/purchases/' + draft.id;
    const purchase = await write(url + '/confirm', { accountVersion: 1, expectedVersion: 1 });
    assert.equal((await read(price)).source, 'purchase');
    const line = { ...item, batchId: purchase.lines[0].batchId, warehouseId: a.id, purchaseLineId: purchase.lines[0].id };
    await write(url + '/returns', {
      supplierId: s.id,
      accountVersion: 2,
      reason: '全部退货',
      returnedAt: mar,
      lines: [line],
    });
    assert.equal((await read(price)).source, 'ambiguous');
    assert.equal((await read(path + '/balance')).net, '0.00');
    assert.equal((await read('/purchase-returns?productId=' + item.productId)).items.length, 1);
  } finally {
    await cleanup();
  }
});

test('拆行同价退回保留分尾差，退款不得早于资金生效', async () => {
  const { write, read, fixtures, cleanup } = await setup();
  try {
    const { a, s, base, item, path } = await fixtures();
    const draft = await write('/purchases', { ...base, lines: [{ ...item, quantity: 3, unitPrice: '0.005' }] });
    const url = '/purchases/' + draft.id;
    const purchase = parseSchema(
      'Purchase',
      await write(url + '/confirm', { expectedVersion: 1, accountVersion: 1, payment: '0.02' })
    );
    const line = {
      ...item,
      quantity: 1,
      unitPrice: '0.005',
      warehouseId: a.id,
      batchId: purchase.lines[0]!.batchId,
      purchaseLineId: purchase.lines[0]!.id,
    };
    const returned = await write(url + '/returns', {
      supplierId: s.id,
      accountVersion: 2,
      returnedAt: mar,
      reason: '退回',
      lines: [line, line, line],
    });
    assert.equal(returned.amount, '0.02');
    assert.equal(returned.costAmount, '0.02');
    const refund = { amount: '0.02', expectedVersion: 3 };
    await write(path + '/refunds', { ...refund, effectiveAt: jan }, 409);
    await write(path + '/refunds', { ...refund, effectiveAt: mar });
    assert.equal((await read(path + '/balance')).net, '0.00');
  } finally {
    await cleanup();
  }
});

test('补录的采购只能在此前核销释放后再用同一笔预付，旧月仍可复算', async () => {
  const { write, fixtures, cleanup } = await setup();
  try {
    const { s, path, a, base, item } = await fixtures();
    await write(path + '/payments', { expectedVersion: 1, prepayment: true, amount: '60.00', effectiveAt: jan });
    const first = await write('/purchases', { ...base, lines: [item] });
    const url = '/purchases/' + first.id;
    const purchase = parseSchema(
      'Purchase',
      await write(url + '/confirm', { expectedVersion: 1, accountVersion: 2, credit: '60.00' })
    );
    const line = {
      ...item,
      quantity: 2,
      warehouseId: a.id,
      batchId: purchase.lines[0]!.batchId,
      purchaseLineId: purchase.lines[0]!.id,
    };
    await write(url + '/returns', { supplierId: s.id, accountVersion: 3, returnedAt: mar, reason: '退回', lines: [line] });
    const late = await write('/purchases', {
      ...base,
      receivedAt: '2025-02-10T15:00:00+08:00',
      lines: [{ ...item, quantity: 2 }],
    });
    await write('/purchases/' + late.id + '/confirm', { expectedVersion: 1, accountVersion: 4, credit: '20.00' });
    const before = parseSchema(
      'SupplierStatement',
      await write(path + '/statements', { expectedVersion: 5, month: '2025-02' })
    );
    const after = parseSchema(
      'SupplierStatement',
      await write(path + '/statements', { expectedVersion: 6, month: '2025-03' })
    );
    assert.deepEqual([before.opening, before.purchases, before.closing], ['-60.00', '80.00', '20.00']);
    assert.deepEqual(
      before.allocations.map((a) => a.amount),
      ['60.00']
    );
    assert.deepEqual([after.opening, after.returns, after.closing], ['20.00', '20.00', '0.00']);
    assert.deepEqual(after.allocations.map((a) => a.amount).sort(), ['-20.00', '20.00', '20.00']);
  } finally {
    await cleanup();
  }
});

test('期初按原单可付净额登记，按原时间核销，禁止重复接管切换前交易', async () => {
  const { write, read, fixtures, pool, cleanup } = await setup();
  try {
    const { s, p, path, base, item } = await fixtures();
    const day = '2025-01-12',
      reason = '切换核准';
    async function history(hour: string) {
      const id = randomUUID();
      await pool.query(
        `INSERT INTO legacy_documents(id,source,kind,original_no,business_date,occurred_at,supplier_id,amount)
        VALUES($1,'核准明细','purchase',$2,$3,$4,$5,100)`,
        [id, hour, day, day + 'T' + hour + ':00:00+08:00', s.id]
      );
      return { legacyDocumentId: id, businessDate: day, reason, amount: '100.00' };
    }
    const early = await history('08'),
      late = await history('13');
    await pool.query(
      `INSERT INTO legacy_lines(id,document_id,position,product_id,unit_id,quantity_base,multiplier_base,
        unit_price,amount,verified,returned_amount,returned_quantity_base)
      VALUES($1,$2,1,$3,$4,10,1,10,100,true,40,4)`,
      [randomUUID(), early.legacyDocumentId, p.id, p.baseUnitId]
    );
    const start = { effectiveAt: feb, expectedVersion: 1, reason };
    await write(path + '/opening', { ...start, amount: '100.00', items: [early] }, 422);
    await write(
      path + '/opening',
      { ...start, amount: '100.00', items: [{ businessDate: '2025-04-01', reason, amount: '100.00' }] },
      422
    );
    await write(path + '/opening', { ...start, amount: '160.00', items: [late, { ...early, amount: '60.00' }] });
    await write(path + '/payments', { effectiveAt: jan, expectedVersion: 2, amount: '80.00' }, 409);
    const old = await write('/purchases', { ...base, receivedAt: jan, lines: [item] });
    await write('/purchases/' + old.id + '/confirm', { accountVersion: 2, expectedVersion: 1 }, 409);
    assert.equal((await pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count, '0');
    await write(path + '/payments', { effectiveAt: feb, expectedVersion: 2, amount: '80.00' });
    const unpaid = parseSchema('SupplierLedger', await read(path + '/unpaid'));
    assert.deepEqual(
      unpaid.entries.map((e) => [e.legacyDocumentId, e.remaining]),
      [[late.legacyDocumentId, '80.00']]
    );
    const other = await write('/suppliers', { code: 'S2', name: '已有往来' });
    const prefix = '/suppliers/' + other.id;
    await write(prefix + '/payments', { effectiveAt: jan, expectedVersion: 1, amount: '1.00', prepayment: true });
    await write(
      prefix + '/opening',
      { ...start, expectedVersion: 2, amount: '2.00', items: [{ businessDate: day, reason, amount: '2.00' }] },
      409
    );
  } finally {
    await cleanup();
  }
});

test('采购自动价按供应商、包装、成交来源和版本复核，复制保护手填及赠品', async () => {
  const { write, read, fixtures, pool, cleanup } = await setup();
  try {
    const { item, base, p, path } = await fixtures();
    const getQuote = async () =>
      parseSchema('PurchaseQuote', await read(path + '/purchase-quote?productId=' + p.id + '&unitId=' + item.unitId));
    const first = await getQuote();
    assert.match(first.priceVersion, /^[0-9a-f]{64}$/);
    const manual = { ...item, unitPrice: '8.123456', priceOrigin: 'manual' };
    const gift = { ...item, unitPrice: '0', priceOrigin: 'gift' };
    const auto = { ...item, unitPrice: '7', priceOrigin: 'auto', priceVersion: first.priceVersion };
    const request = { ...base, lines: [manual, auto, gift] };
    const draft = parseSchema('Purchase', await write('/purchases', request));
    const url = '/purchases/' + draft.id;
    assert.deepEqual(
      draft.lines.map((l) => l.priceOrigin),
      ['manual', 'auto', 'gift']
    );
    assert.equal((await read(url)).lines[1].priceVersion, first.priceVersion);
    const other = await write('/suppliers', { code: 'OTHER', name: '另一家' });
    await write('/purchases', { ...request, supplierId: other.id }, 409);
    await write(
      '/purchases',
      { ...base, lines: [{ ...auto, unitId: p.units.find((u) => u.multiplierBase === 12)!.id }] },
      409
    );
    await write('/purchases', { ...base, lines: [{ ...auto, unitPrice: '7.000001' }] }, 409);
    await write('/purchases', { ...base, lines: [{ ...auto, priceVersion: undefined }] }, 409);
    await write('/purchases', { ...base, lines: [{ ...gift, unitPrice: '1' }] }, 422);
    // A new confirmed source invalidates the default, even for an identical unit price.
    const newDraft = await write('/purchases', { ...base, receivedAt: jan, lines: [{ ...item, unitPrice: '7' }] });
    await write('/purchases/' + newDraft.id + '/confirm', { expectedVersion: 1, accountVersion: 1 });
    const newer = await getQuote();
    assert.notEqual(newer.priceVersion, first.priceVersion);
    assert.equal(newer.source, 'purchase');
    await write(url, { ...request, expectedVersion: 1 }, 409, randomUUID(), 'PATCH');
    const stale = await write(url + '/confirm', { expectedVersion: 1, accountVersion: 2 }, 409);
    assert.equal(stale.code, 'VERSION_CONFLICT');
    assert.equal(stale.details.fieldErrors[0].field, 'lines.1.unitPrice');
    assert.equal(stale.details.fieldErrors[0].code, 'PRICE_CHANGED');
    assert.equal((await read(path + '/balance')).version, 2);
    assert.equal((await pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count, '1');
    const copy = parseSchema('Purchase', await write(url + '/copy', { expectedVersion: 1 }));
    assert.equal(copy.lines[0]!.unitPrice, manual.unitPrice);
    assert.equal(copy.lines[1]!.priceVersion, newer.priceVersion);
    assert.equal(copy.lines[2]!.gift, true);
    await write(
      url,
      { ...request, lines: [manual, { ...auto, priceVersion: newer.priceVersion }, gift], expectedVersion: 1 },
      200,
      randomUUID(),
      'PATCH'
    );
    const body = { expectedVersion: 2, accountVersion: 2 },
      key = randomUUID();
    const confirmed = parseSchema('Purchase', await write(url + '/confirm', body, 201, key));
    assert.deepEqual(await write(url + '/confirm', body, 201, key), confirmed);
    assert.equal(confirmed.lines[1]!.priceVersion, newer.priceVersion);
    const manualOnly = await write('/purchases', { ...base, lines: [manual, gift] });
    await pool.query('UPDATE product_units SET default_receipt_cost=22,version=version+1 WHERE id=$1', [item.unitId]);
    const result = await write('/purchases/' + manualOnly.id + '/confirm', { expectedVersion: 1, accountVersion: 3 });
    assert.equal(result.lines[0].unitPrice, manual.unitPrice);
    assert.equal(result.lines[1].unitPrice, '0');
  } finally {
    await cleanup();
  }
});

test('零余额供应商受全局切换时间保护，不能补登历史采购、退供、付款或退款', async () => {
  const { write, read, fixtures, pool, cleanup } = await setup();
  try {
    const { base, item, path, a, s } = await fixtures();
    await pool.query(
      `INSERT INTO legacy_coverage(source,batch_id,covered_from,covered_until,cutover_at)
      VALUES ('年末切换',$1,$2,$3,$3)`,
      [randomUUID(), jan, feb]
    );
    await write(path + '/payments', { amount: '50.00', prepayment: true, effectiveAt: jan, expectedVersion: 1 }, 409);
    const early = await write('/purchases', { ...base, receivedAt: jan, lines: [item] });
    await write('/purchases/' + early.id + '/confirm', { expectedVersion: 1, accountVersion: 1 }, 409);
    assert.equal((await read(path + '/ledger')).entries.length, 0);
    assert.equal((await pool.query('SELECT count(*) FROM inventory_batches')).rows[0].count, '0');
    await write(path + '/payments', { amount: '80.00', prepayment: true, effectiveAt: feb, expectedVersion: 1 });
    const current = await write('/purchases', { ...base, lines: [item] });
    const doc = await write('/purchases/' + current.id + '/confirm', {
      expectedVersion: 1,
      accountVersion: 2,
      credit: '60.00',
    });
    await write(
      '/purchase-returns',
      {
        supplierId: s.id,
        returnedAt: jan,
        reason: '切换前',
        accountVersion: 3,
        lines: [{ ...item, warehouseId: a.id, batchId: doc.lines[0].batchId }],
      },
      409
    );
    await write(path + '/refunds', { amount: '10.00', effectiveAt: jan, expectedVersion: 3 }, 409);
    assert.equal((await read(path + '/balance')).net, '-20.00');
    assert.equal(
      (await pool.query('SELECT remaining_quantity_base FROM inventory_batches')).rows[0].remaining_quantity_base,
      '6'
    );
    assert.equal((await pool.query('SELECT count(*) FROM supplier_openings')).rows[0].count, '0');
  } finally {
    await cleanup();
  }
});
