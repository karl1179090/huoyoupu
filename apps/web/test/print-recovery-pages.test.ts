import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { PrintJob, PrintJobPage } from '../src/api/types.js';
import { restoreJobs } from '../src/pages/printing/printResultLogic.js';

const original: PrintJob = {
  id: 'original', orderId: 'order', orderRevisionId: 'revision', templateVersionId: 'template',
  status: 'requested', operatorId: 'operator', requestedAt: '2026-12-28T09:30:00Z', note: '',
};
const other = { ...original, id: 'other' };
const latest: PrintJob = { ...original, status: 'user_confirmed' };

function expectPages(t: TestContext, limit: number, pages: [string | undefined, PrintJobPage][]) {
  t.after(() => assert.equal(pages.length, 0));
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const expected = pages.shift();
    assert.ok(expected, '不应继续请求');
    const [cursor, page] = expected;
    const url = new URL(input, 'https://test.invalid');
    assert.equal(init.method, 'GET');
    assert.equal(url.pathname, '/api/v1/orders/order/print-jobs');
    assert.equal(url.searchParams.get('limit'), String(limit));
    assert.equal(url.searchParams.get('cursor'), cursor ?? null);
    return Response.json(page);
  });
}

const page = (items: PrintJob[], nextCursor: string | null): PrintJobPage =>
  ({ items, nextCursor, asOf: original.requestedAt });

test('单张重放从第 51 条找回原任务最新状态，命中后停止翻页', async t => {
  const newer = Array.from({ length: 50 }, (_, i) => ({ ...other, id: 'new-' + i }));
  expectPages(t, 50, [
    [undefined, page(newer, 'after+50')],
    ['after+50', page([latest], 'unused')],
  ]);
  assert.deepEqual(await restoreJobs(original, undefined, 50), [latest]);
});

test('从历史当前页继续找回因新请求移到后页的原任务', async t => {
  expectPages(t, 1, [['current', page([other], 'older')], ['older', page([latest], null)]]);
  assert.deepEqual(await restoreJobs(original, 'current', 1), [latest]);
});

test('历史游标循环回到起始页时停止请求', async t => {
  expectPages(t, 1, [['current', page([other], 'older')], ['older', page([], 'current')]]);
  await assert.rejects(restoreJobs(original, 'current', 1), /游标重复/);
});

test('查到末页仍缺失原任务时拒绝使用同订单的其他任务', async t => {
  expectPages(t, 1, [[undefined, page([other], null)]]);
  await assert.rejects(restoreJobs(original, undefined, 1), /打印历史已更新/);
});

test('恢复批次只读取一次原批次并保留顺序', async t => {
  const jobs = [{ ...latest, batchId: 'batch' }, { ...other, batchId: 'batch', orderId: 'order2' }];
  const request = t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(init.method, 'GET');
    assert.equal(input, '/api/v1/print-batches/batch');
    return Response.json({ id: 'batch', jobs });
  });
  assert.deepEqual(await restoreJobs({ ...original, batchId: 'batch' }, 'current', 1), jobs);
  assert.equal(request.mock.callCount(), 1);
});
