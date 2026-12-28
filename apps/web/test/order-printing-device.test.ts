import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, request, type APIRequestContext, type Browser, type CDPSession } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';
import { getDispatchConfig } from '../src/pages/printing/printConfigLogic.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';
const evidence = process.env.HYP_UI_EVIDENCE;

// Edge's own preview is a browser target outside context.pages(). Attach only to
// edge://print/ in the fresh test process. The sole native action allowed is Cancel.
async function cancelPreview(cdp: CDPSession, pages: number, name: string) {
  const targets = async () => (await cdp.send('Target.getTargets')).targetInfos.filter(t => t.url === 'edge://print/');
  let previews = await targets();
  for (let i = 0; !previews.length && i < 100; i++) {
    await delay(100);
    previews = await targets();
  }
  assert.equal(previews.length, 1, '应出现一个真实 Edge 打印预览');
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: previews[0]!.targetId });
  let seq = 0;
  function send<T extends Parameters<CDPSession['send']>[0]>(method: T, params?: Parameters<typeof cdp.send<T>>[1]) {
    const id = ++seq;
    return new Promise<Awaited<ReturnType<typeof cdp.send<T>>>>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error(method + ' timed out')), 5000);
      const finish = (error?: unknown) => {
        clearTimeout(timeout);
        cdp.off('Target.receivedMessageFromTarget', onMessage);
        if (error) reject(error);
      };
      function onMessage(event: { sessionId: string; message: string }) {
        if (event.sessionId !== sessionId) return;
        const response = JSON.parse(event.message);
        if (response.id !== id) return;
        finish(response.error);
        resolve(response.result);
      }
      cdp.on('Target.receivedMessageFromTarget', onMessage);
      cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(finish);
    });
  }
  const count = new RegExp('(?:总数|Total)[:：]?\\s*' + pages + '\\s*(?:页面|pages?)', 'i');
  const tree = async () => (await send('Accessibility.getFullAXTree')).nodes;
  let nodes = await tree();
  for (let i = 0; !nodes.some(n => count.test(n.name?.value)) && i < 80; i++) {
    await delay(100);
    nodes = await tree();
  }
  assert.ok(nodes.some(n => count.test(n.name?.value)), 'Edge 原生预览页数应为 ' + pages);
  assert.ok(nodes.some(n => /^(另存为 PDF|Save as PDF)$/i.test(n.name?.value)), '请使用未绑定打印机的新 Edge 上下文');
  const cancel = nodes.find(n => n.role?.value === 'button' && /^(取消|Cancel)$/.test(n.name?.value));
  assert.ok(cancel?.backendDOMNodeId);
  if (evidence) {
    await delay(700); // Allow the embedded PDF viewer to paint after page-count calculation.
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(evidence + '/print-edge-' + name + '.png', Buffer.from(data, 'base64'));
  }
  const { object } = await send('DOM.resolveNode', { backendNodeId: cancel.backendDOMNodeId });
  await send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){this.click()}' });
  for (let i = 0; (await targets()).length && i < 50; i++) await delay(100);
  assert.equal((await targets()).length, 0, '取消后原生预览应关闭');
}

test('本机 Edge 订单批打、真实预览取消、部分登记、改单重打及库存资金隔离', {
  skip: process.env.HYP_EDGE_DEVICE !== '1' && '手动设备测试，设置 HYP_EDGE_DEVICE=1 并启动 Vite',
  timeout: 120000,
}, async t => {
  if (evidence) await mkdir(evidence, { recursive: true });
  const f = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  let edge: Browser | undefined, client: APIRequestContext | undefined;
  t.after(async () => {
    try { await edge?.close(); }
    finally { try { await client?.dispose(); } finally { await f.close(); } }
  });
  const api = await request.newContext({ baseURL: f.apiOrigin + '/api/v1/', extraHTTPHeaders: { origin: frontendOrigin } });
  client = api;
  const challenge = parseSchema('Session', await (await api.get('auth/session')).json());
  const login = await api.post('auth/login', { data: f.admin, headers: { 'x-csrf-token': challenge.csrfToken } });
  const session = parseSchema('Session', await login.json());
  assert.equal(session.user?.role, 'admin');
  let csrf = session.csrfToken;
  async function call(path: string, data?: object, method = data ? 'POST' : 'GET'): Promise<unknown> {
    const response = await api.fetch(path, { method, data,
      headers: { 'x-csrf-token': csrf, 'idempotency-key': randomUUID() } });
    if (!response.ok()) assert.fail(path + ' ' + response.status() + ' ' + await response.text());
    return response.json();
  }
  const company = parseSchema('Company', await call('company'));
  await call('company', { expectedVersion: company.version, name: '春和示例商行', phone: '000-00000000' }, 'PATCH');
  const template = parseSchema('PrintTemplate', await call('print-templates', { name: '短幅出货单', config: getDispatchConfig() }));
  await call('print-templates/' + template.id, { expectedVersion: template.version, isDefault: true }, 'PATCH');
  const customer = parseSchema('Customer', await call('customers', { code: 'C001', name: '示例便利店', phone: '000-00000001' }));
  await call('customers/' + customer.id + '/addresses', { contactName: '示例收货人', address: '示例街 18 号', isDefault: true });
  const product = parseSchema('Product', await call('products', { code: '000031', name: '桂花乌龙茶（无糖）冷泡原叶茶饮料门店专供装',
    specification: '500ml', baseUnit: { name: '瓶', defaultSalePrice: '3' } }));
  const other = parseSchema('Warehouse', await call('warehouses', { code: 'W002', name: '城西仓' }));
  const sku = { productId: product.id, unitId: product.baseUnitId };
  for (const warehouseId of [f.warehouse.id, other.id]) {
    await call('receipts', { kind: 'opening', warehouseId, receivedAt: new Date().toISOString(),
      lines: [{ ...sku, quantity: 100, unitCost: '1' }] });
  }
  async function order(n: number, remark: string) {
    const lines = Array.from({ length: n }, (_, i) => ({
      ...sku, clientLineId: randomUUID(), warehouseId: i % 2 ? other.id : f.warehouse.id,
      quantity: i + 1, unitPrice: '3', allocationMode: 'auto', remark: '货位 ' + (i + 1),
    }));
    const draft = parseSchema('OrderAdmin', await call('orders', { customerId: customer.id,
      lines, discountAmount: '0.00', roundOffAmount: '0.00', remark }));
    return parseSchema('OrderAdmin', await call('orders/' + draft.id + '/confirm', { expectedVersion: draft.version }));
  }
  const first = await order(1, '上午送达'), middle = await order(8, '两仓合送'), last = await order(2, '门店自提');
  const orders = [first, middle, last];
  const read = async (id: string) => parseSchema('OrderAdmin', await call('orders/' + id));
  const jobs = async (id: string) => parseSchema('PrintJobPage', await call('orders/' + id + '/print-jobs')).items;
  const summary = async () => Promise.all(orders.map(async o => (await read(o.id)).printSummary!));
  const settle = async (id: string) => parseSchema('OrderSettlementDetail', await call('orders/' + id + '/settlement'));
  const account = await settle(middle.id);
  await call('orders/' + middle.id + '/settlements', { customerId: customer.id, expectedVersion: account.orderVersion,
    expectedAccountVersion: account.accountVersion, receiptAmount: '12.00', balanceAmount: '0.00', method: 'cash' });

  async function business() {
    // asOf records the read instant only. Keep transaction times and account versions.
    const { asOf, ...balance } = parseSchema('CustomerBalance', await call('customers/' + customer.id + '/balance'));
    return {
      stock: parseSchema('StockBalancePage', await call('inventory/balances')).items,
      batches: parseSchema('BatchPage', await call('inventory/batches')).items,
      movements: parseSchema('StockMovementPage', await call('inventory/movements?limit=100')).items,
      ledger: parseSchema('LedgerPage', await call('customers/' + customer.id + '/ledger')).items,
      balance,
      cash: parseSchema('CashEventPage', await call('cash-events')).items.map(({ balance: { asOf, ...amounts }, ...event }) => ({ ...event, balance: amounts })),
      settlements: await Promise.all(orders.map(o => settle(o.id))),
      sales: await Promise.all(orders.map(async o => {
        const { printSummary, currentRevisionPrintStatus, ...rest } = await read(o.id);
        return rest;
      })),
    };
  }
  const before = await business();
  assert.equal(before.settlements[1]!.summary.receiptAmount, '12.00');
  assert.ok(before.movements.length && before.ledger.length && before.cash.length);
  const browser = await chromium.launch({ channel: 'msedge', headless: false });
  edge = browser;
  const cdp = await browser.newBrowserCDPSession();
  t.diagnostic('Microsoft Edge ' + browser.version() + ' headed · ' + process.platform + ' ' + process.arch);
  const desktop = { width: 1440, height: 960 };
  const page = await browser.newPage({ viewport: desktop });
  page.setDefaultTimeout(12000);
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = { ...req.headers() };
    delete headers.cookie;
    const response = await api.fetch(url.pathname + url.search, {
      method: req.method(), headers, data: req.postDataBuffer() ?? undefined,
    });
    if (url.pathname.endsWith('/auth/session')) csrf = parseSchema('Session', await response.json()).csrfToken;
    await route.fulfill({ response });
  });
  const button = (name: RegExp | string) => page.getByRole('button', { name });
  const capture = async (name: string) => {
    if (evidence) await page.screenshot({ path: evidence + '/print-' + name + '.png', animations: 'disabled' });
  };
  const dialog = page.getByRole('dialog');
  const sheets = page.locator('.printable-sheet');
  const print = button('调起打印机');
  async function preview(pages: number, name: string) {
    await Promise.all([print.click(), cancelPreview(cdp, pages, name)]);
    await dialog.waitFor();
    t.diagnostic('edge://print/ · ' + name + ' · ' + pages + ' 页 · 已取消');
  }
  await page.goto(frontendOrigin);
  await page.getByText('订单管理', { exact: true }).first().click();
  for (const o of orders) await page.getByRole('checkbox', { name: '选择 ' + o.orderNo }).check();
  const batch = button(/批量打印.*3/);
  await batch.click();
  await page.getByText('3 单 · 4 页 · 240 × 93 mm').waitFor();
  async function checkPages() {
    assert.deepEqual(await sheets.evaluateAll(nodes => nodes.map(n => n.getAttribute('data-order-no'))),
      [first.orderNo, middle.orderNo, middle.orderNo, last.orderNo]);
    assert.deepEqual(await sheets.evaluateAll(nodes => nodes.map(n => n.querySelectorAll('tfoot').length)), [1, 0, 1, 1]);
    assert.deepEqual(await sheets.locator('tbody tr td:first-child').allTextContents(), ['1', '1', '2', '3', '4', '5', '6', '7', '8', '1', '2']);
    assert.equal(await sheets.locator('thead th').count(), 36);
    assert.equal(await sheets.getByText(product.name, { exact: true }).count(), 11);
    assert.equal(await sheets.locator('.paper-signatures').count(), 3);
    assert.deepEqual(await sheets.locator('.print-totals-summary td:nth-last-child(2)').allTextContents(), ['3.00', '108.00', '9.00']);
    assert.doesNotMatch((await sheets.allTextContents()).join(''), /收款|已收|未收|抵扣|欠款|余额|毛利|成本/);
    assert.ok(await sheets.evaluateAll(nodes => nodes.every(n => n.getBoundingClientRect().right <= window.innerWidth)));
  }
  await checkPages();
  await capture('desktop');
  if (evidence) await page.pdf({ path: evidence + '/print-batch.pdf', preferCSSPageSize: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await button('原始大小').waitFor();
  await checkPages();
  await capture('mobile');
  await button('返回单据').click();
  assert.deepEqual((await Promise.all(orders.map(o => jobs(o.id)))).map(list => list.length), [0, 0, 0]);
  assert.deepEqual(await business(), before);
  await page.setViewportSize(desktop);
  await batch.click();
  await page.getByText('3 单 · 4 页 · 240 × 93 mm').waitFor();
  await preview(4, 'batch');
  assert.deepEqual((await summary()).map(s => [s.lastAttemptStatus, s.confirmedCount]), Array(3).fill(['requested', 0]));
  assert.deepEqual(await business(), before);
  await button('全部确认出纸').click();
  await dialog.locator('.ant-select').nth(2).click();
  await page.locator('.ant-select-item-option').filter({ hasText: '取消出纸' }).click();
  await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' });
  await capture('partial');
  await button(/保存登记.*3/).click();
  await dialog.waitFor({ state: 'hidden' });
  const results = await summary();
  assert.deepEqual(results.map(s => s.confirmedCount), [1, 1, 0]);
  assert.deepEqual(results.map(s => s.lastAttemptStatus), ['user_confirmed', 'user_confirmed', 'user_cancelled']);
  assert.equal(results[2]!.lastConfirmedAt, null);
  assert.deepEqual(await business(), before);

  await button('返回单据').click();
  await call('orders/' + first.id + '/revisions', { expectedVersion: first.version, reason: '送达时间变更',
    remark: '改为下午送达', lineChanges: [] });
  const afterEdit = await business();
  assert.deepEqual(afterEdit.stock, before.stock);
  assert.deepEqual(afterEdit.batches, before.batches);
  assert.deepEqual(afterEdit.movements, before.movements);
  assert.deepEqual(afterEdit.balance, before.balance);
  assert.deepEqual(afterEdit.cash, before.cash);
  assert.deepEqual(afterEdit.ledger, before.ledger);
  const revised = await read(first.id);
  assert.notEqual(revised.revisionId, first.revisionId);
  assert.equal(revised.printSummary?.status, 'reprint_required');
  assert.equal(revised.printSummary?.lastConfirmedAt, results[0]!.lastConfirmedAt);
  await page.locator('tr.ant-table-row').filter({ hasText: first.orderNo }).getByTitle('打印单据').click();
  await sheets.getByText('改为下午送达').waitFor();
  await page.locator('.print-risks').getByText(/修改后待重打/).waitFor();
  assert.ok(await print.isDisabled());
  await capture('revision');
  await page.getByRole('checkbox', { name: /确认重打以上 1 单/ }).check();
  await preview(1, 'revision');
  assert.equal((await read(first.id)).printSummary?.status, 'reprint_required');
  await button('确认出纸').click();
  await dialog.waitFor({ state: 'hidden' });
  const final = (await read(first.id)).printSummary!;
  assert.equal(final.status, 'printed');
  assert.equal(final.confirmedCount, 2);
  assert.deepEqual((await jobs(first.id)).map(j => j.orderRevisionId), [revised.revisionId, first.revisionId]);
  assert.deepEqual(await business(), afterEdit);

  // Cancelling a same-version retry must preserve both earlier confirmations.
  await page.getByRole('checkbox', { name: /确认重打以上 1 单/ }).check();
  await preview(1, 'cancel');
  await button('取消出纸').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual((await read(first.id)).printSummary, { ...final, lastAttemptStatus: 'user_cancelled' });
  assert.deepEqual(await business(), afterEdit);
  await page.waitForLoadState('networkidle');
});
