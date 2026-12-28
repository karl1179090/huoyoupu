import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';
import type { OrderLineRowPublic, OrderSummaryPublic } from '../src/api/types.js';

const origin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';
const at = '2026-12-27T16:20:00Z';

function order(id: number): OrderSummaryPublic {
  return {
    id: 'order-' + id, orderNo: 'XS' + (1228000 + id), status: 'confirmed',
    revisionId: 'revision-' + id, revisionNo: 1, version: 1, customerId: 'c1', customerName: '春和便利店',
    warehouses: [{ id: 'w1', name: '主仓' }], businessAt: at, deliveryStatus: 'not_delivered',
    totalAmount: '54.00', confirmedAt: at, updatedAt: at, currentRevisionPrintStatus: 'not_requested',
    printSummary: { status: 'unprinted', confirmedCount: 0, lastAttemptStatus: null, lastConfirmedAt: null },
  };
}

function line(id: number): OrderLineRowPublic {
  const row = order(id);
  const history = id === 2;
  return {
    ...row, orderId: row.id, position: 1, dateSource: 'confirmed', businessAt: at, returnAmount: '0.00',
    printSummary: row.printSummary!,
    line: {
      id: 'line-' + id, productId: 'p1', productName: '茉莉绿茶', productCode: '0012', specification: '500ml',
      kind: history ? 'return_history' : 'normal', readOnly: history, warehouseId: 'w1', warehouseName: '主仓',
      unitId: history ? 'u2' : 'u1', unitName: history ? '瓶' : '箱',
      quantity: history ? null : 1, quantityBase: 1, multiplierBase: 1, unitPrice: '60.00', subtotalAmount: '60.00', netAmount: '54.00',
      discountAllocatedAmount: '6.00', returnedQuantityBase: history ? 1 : 0, remark: '轻放',
    },
  };
}

test('查单双视图保持各自位置，跨页选单顺序稳定，筛选清空选择并丢弃旧响应，空页回退', async t => {
  const executablePath = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 780 } });
  page.setDefaultTimeout(6500);
  const queries: URL[] = [];
  const unexpected: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  let total = 21;
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1/'.length);
    if (path === 'auth/session') return route.fulfill({ json: { user: { id: 'e1', loginName: '测试员工', role: 'employee' }, csrfToken: 'test' } });
    if (path === 'orders' || path === 'order-lines') {
      queries.push(url);
      const pageNum = Number(url.searchParams.get('page'));
      const filter = url.searchParams.get('customerName');
      if (filter === '延时') await delayed;
      const count = filter === '无结果' ? 0 : total;
      const start = (pageNum - 1) * 20;
      const items = Array.from({ length: Math.min(20, count - start) }, (_, i) => {
        const id = start + i + 1;
        return { ...path === 'orders' ? order(id) : line(id), customerName: filter || '春和便利店' };
      });
      return route.fulfill({ json: { items, total: count, page: pageNum, limit: 20, nextCursor: null, asOf: at,
        totals: { totalAmount: (count * 54).toFixed(2), returnAmount: '0.00' } } });
    }
    if (/^orders\/order-\d+$/.test(path)) {
      const id = Number(path.split('-').at(-1));
      return route.fulfill({ json: { ...order(id), lines: [line(id).line], deliverySnapshot: { customerName: '春和便利店' },
        isCurrentRevision: true, createdAt: at, subtotalAmount: '60.00', discountAmount: '6.00', roundOffAmount: '0.00' } });
    }
    if (path.endsWith('/revisions') || path.endsWith('/print-jobs')) return route.fulfill({ json: { items: [], nextCursor: null } });
    if (path.endsWith('/print-data')) return route.fulfill({ json: { templateVersionId: 'version-1' } });
    if (path === 'print-batches/preview') return route.fulfill({ status: 409, json: { message: '预览已过期' } });
    unexpected.push(path);
    return route.fulfill({ status: 403 });
  });
  const center = page.locator('.order-center');
  const totals = center.locator('.oc-totals');
  const select = (id: number) => center.getByRole('checkbox', { name: '选择 ' + order(id).orderNo });
  const link = (id: number) => center.getByRole('button', { name: order(id).orderNo });
  const button = (name: string) => page.getByRole('button', { name });
  const scrollTop = () => center.evaluate(node => node.closest('main')!.parentElement!.scrollTop);
  const capture = async (name: string) => {
    if (process.env.HYP_UI_EVIDENCE) await page.screenshot({ path: process.env.HYP_UI_EVIDENCE + '/order-list-' + name + '.png', animations: 'disabled' });
  };
  await page.goto(origin);
  await link(1).waitFor();
  assert.match(await totals.innerText(), /1134.00/);
  assert.doesNotMatch(await center.innerText(), /收款|抵扣|未收|新建/);
  await capture('desktop');
  await select(2).check();
  await select(1).check();
  await center.locator('.ant-pagination-item-2').click();
  await select(21).check();
  const batch = page.waitForRequest('**/print-batches/preview');
  await button('批量打印 (3)').click();
  assert.deepEqual((await batch).postDataJSON().orderIds, ['order-2', 'order-1', 'order-21']);
  await button('返回单据').click();
  assert.ok(await select(21).isChecked());
  await page.getByRole('tab', { name: '商品明细' }).click();
  await center.getByPlaceholder('商品名称或编码').fill('0012');
  await button('查询').click();
  await link(1).waitFor();
  assert.equal(queries.at(-1)?.searchParams.get('product'), '0012');
  assert.equal(await center.getByRole('checkbox').count(), 0);
  const readOnly = page.getByText('已退货历史段（只读）');
  await readOnly.waitFor();
  await center.locator('tr').filter({ has: readOnly }).getByText('瓶', { exact: true }).waitFor();
  await capture('lines');
  await link(17).scrollIntoViewIfNeeded();
  const before = await scrollTop();
  assert.ok(before > 0);
  await link(17).click();
  await page.locator('.od-embedded').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.textContent === 'XS1228017');
  assert.equal(await scrollTop(), before);
  await page.getByRole('tab', { name: '订单列表' }).click();
  await link(21).waitFor();
  assert.equal(queries.at(-1)?.searchParams.has('product'), false);
  assert.equal(await select(21).isChecked(), false);
  total = 20;
  await link(21).click();
  await page.locator('.od-embedded').getByRole('button', { name: '刷新' }).click();
  await link(1).waitFor();
  assert.deepEqual(queries.slice(-2).map(url => url.searchParams.get('page')), ['2', '1']);
  await page.keyboard.press('Escape');
  await page.locator('.ant-drawer').waitFor({ state: 'hidden' });
  await select(1).check();
  const customer = center.getByPlaceholder('客户名称');
  const slow = page.waitForRequest(r => new URL(r.url()).searchParams.get('customerName') === '延时');
  await customer.fill('延时');
  await button('查询').click();
  await slow;
  await customer.fill('无结果');
  await button('查询').click();
  await totals.getByText('筛选合计 0 单').waitFor();
  const done = page.waitForResponse(r => new URL(r.url()).searchParams.get('customerName') === '延时');
  release();
  await (await done).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await center.locator('.oc-link').count(), 0);
  assert.match(await totals.innerText(), /成交金额 ¥0.00/);
  assert.ok(await button('批量打印 (0)').isDisabled());
  await button('重置').click();
  await link(1).waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  await center.locator('.oc-card').first().waitFor();
  await capture('mobile');
  await button('筛选').click();
  await capture('filter');
  await page.getByPlaceholder('开始日期').click();
  const first = page.locator('.ant-picker-dropdown:visible .ant-picker-cell-in-view').first();
  const start = await first.getAttribute('title');
  await first.click();
  await page.locator('.ant-picker-dropdown:visible').waitFor({ state: 'hidden' });
  await page.getByPlaceholder('结束日期').click();
  await page.locator('.ant-picker-dropdown:visible .ant-picker-cell-in-view').first().click();
  await page.getByPlaceholder('仓库名称').fill('主仓');
  await page.locator('.ant-drawer').getByRole('button', { name: '查询' }).click();
  await link(1).waitFor();
  assert.equal(queries.at(-1)?.searchParams.get('warehouseName'), '主仓');
  assert.equal(queries.at(-1)?.searchParams.get('from'), start + 'T00:00:00+08:00');
  assert.equal(Date.parse(queries.at(-1)!.searchParams.get('to')!) - Date.parse(queries.at(-1)!.searchParams.get('from')!), 86400000);
  await link(1).click();
  await page.locator('.od-embedded').waitFor();
  await capture('drawer');
  assert.equal(await page.locator('.od-embedded').evaluate(n => n.closest('.ant-drawer-content-wrapper')!.clientWidth), 375);
  await page.keyboard.press('Escape');
  await page.locator('.od-embedded').waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: '商品明细' }).click();
  await center.locator('.oc-card').filter({ has: readOnly }).getByText(/1 瓶/).waitFor();
  await capture('mobile-lines');
  assert.ok(queries.every(url => !url.searchParams.has('paymentStatus')));
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
});
