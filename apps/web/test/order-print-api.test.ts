import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  ClientError, createPrintBatch, createPrintJob, deleteCustomerPriceRule, getCsrfToken, getOrderSettlement, getPrintBatch,
  listOrderLines, listOrderOperations, listOrders, previewPrintBatch, requestPrintJob, setCsrfToken, settleOrder,
} from '../src/api/client.js';

const single = { orderRevisionId: 'rev', templateVersionId: 'tpl', clientPlatform: 'desktop_web' } as const;
const guarded = { ...single, expectedVersion: 3, reprintConfirmed: false };
const batch = {
  templateVersionId: 'tpl', clientPlatform: single.clientPlatform,
  items: [{ orderId: 'ord', orderRevisionId: 'rev', reprintConfirmed: true }],
};
const key = 'operation-key-0001';

type Call = {
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  idempotencyKey?: string;
  response: unknown;
  replay?: string;
  status?: number;
};

function expectCalls(t: TestContext, calls: Call[]) {
  const oldToken = getCsrfToken();
  setCsrfToken('test-session');
  t.after(() => {
    setCsrfToken(oldToken);
    assert.equal(calls.length, 0, 'all expected requests sent');
  });
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const expected = calls.shift();
    assert.ok(expected, 'unexpected request');
    const url = new URL(input, 'https://test.invalid');
    assert.equal(url.pathname, '/api/v1' + expected.path);
    assert.deepEqual(Object.fromEntries(url.searchParams), expected.query ?? {});
    assert.equal(init.credentials, 'include');
    assert.equal(init.method, expected.body ? 'POST' : 'GET');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('Idempotency-Key'), expected.idempotencyKey ?? null);
    assert.equal(headers.get('X-CSRF-Token'), expected.body ? 'test-session' : null);
    assert.equal(headers.get('Content-Type'), expected.body ? 'application/json' : null);
    assert.equal(init.body, JSON.stringify(expected.body));
    return Response.json(expected.response, {
      status: expected.status ?? 200,
      headers: expected.replay === undefined ? {} : { 'idempotency-replayed': expected.replay },
    });
  });
}

test('order views encode snapshot filters, date offsets, legacy cursors and operation history', async t => {
  const filters = {
    customerName: '甲 & 乙', warehouseName: '东仓', from: '2026-12-28T00:00:00+08:00',
    printStatus: 'unprinted', paymentStatus: 'partial',
  } as const;
  const response = { items: [], total: 0, totals: { totalAmount: '0.00', returnAmount: '0.00' } };
  expectCalls(t, [
    { path: '/orders', query: { ...filters, page: '2', limit: '20' }, response },
    { path: '/order-lines', query: { ...filters, product: '00102' }, response },
    { path: '/orders', query: { cursor: 'old+1' }, response },
    { path: '/orders/ord/operations', query: { cursor: 'op', limit: '5' }, response },
  ]);
  assert.deepEqual(await listOrders({ ...filters, page: 2, limit: 20, q: '' }), response);
  assert.deepEqual(await listOrderLines({ ...filters, product: '00102' }), response);
  assert.deepEqual(await listOrders({ cursor: 'old+1' }), response);
  assert.deepEqual(await listOrderOperations('ord', { cursor: 'op', limit: 5 }), response);
});

test('targeted settlement preserves version, money strings and caller idempotency key', async t => {
  const body = {
    expectedVersion: 3, expectedAccountVersion: 4, customerId: 'customer',
    receiptAmount: '12.00', balanceAmount: '0.20', method: 'cash',
  } as const;
  const response = { orderId: 'ord', records: [] };
  expectCalls(t, [
    { path: '/orders/ord/settlement', response },
    { path: '/orders/ord/settlements', body, idempotencyKey: key, response, status: 201 },
  ]);
  assert.deepEqual(await getOrderSettlement('ord'), response);
  assert.deepEqual(await settleOrder('ord', body, key), response);
});

test('print preview and recovery need no idempotency key, single and batch replay flags come only from the header', async t => {
  const preview = { orderIds: ['ord'], templateVersionId: 'tpl' };
  const job = { id: 'job' };
  const result = { id: 'batch', jobs: [job] };
  const one = { path: '/orders/ord/print-jobs', body: guarded, idempotencyKey: key, response: job, status: 201 };
  const many = { path: '/print-batches', body: batch, idempotencyKey: 'batch-key-0001', response: result, status: 201 };
  expectCalls(t, [
    { path: '/print-batches/preview', body: preview, response: { items: [] } },
    one, { ...one, replay: 'true' },
    { ...many, replay: 'false' }, { ...many, replay: 'true' },
    { path: '/print-batches/batch', response: result },
    { ...one, body: single, replay: 'true' },
  ]);
  assert.deepEqual(await previewPrintBatch(preview), { items: [] });
  assert.deepEqual(await requestPrintJob('ord', guarded, key), { data: job, replayed: false });
  assert.deepEqual(await requestPrintJob('ord', guarded, key), { data: job, replayed: true });
  assert.deepEqual(await createPrintBatch(batch, many.idempotencyKey), { data: result, replayed: false });
  assert.deepEqual(await createPrintBatch(batch, many.idempotencyKey), { data: result, replayed: true });
  assert.deepEqual(await getPrintBatch('batch'), result);
  assert.deepEqual(await createPrintJob('ord', single, key), job);
});

test('replayed print conflicts remain ClientError with the related order IDs', async t => {
  const details = { relatedIds: ['ord'] };
  expectCalls(t, [{
    path: '/print-batches', body: batch, idempotencyKey: key, status: 409, replay: 'true',
    response: { code: 'VERSION_CONFLICT', message: '请刷新', details },
  }]);
  await assert.rejects(createPrintBatch(batch, key), (error: unknown) => {
    assert.ok(error instanceof ClientError);
    assert.equal(error.status, 409);
    assert.equal(error.code, 'VERSION_CONFLICT');
    assert.deepEqual(error.details, details);
    return true;
  });
});

test('existing no-content methods still resolve to undefined after replay support', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 204, headers: { 'Idempotency-Replayed': 'true' },
  }));
  assert.equal(await deleteCustomerPriceRule('customer', 'product', 'unit', { expectedVersion: 1 }, key), undefined);
});
