import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium, request, type Locator, type Page } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';
import { getDispatchConfig } from '../src/pages/printing/printConfigLogic.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';
const button = (root: Locator | Page, name: string | RegExp) => root.getByRole('button', { name, exact: true });
const tab = (root: Locator | Page, name: string) => root.getByRole('tab', { name, exact: true }).click();
const link = (page: Page, orderNo: string) => page.locator('.oc-link').filter({ hasText: orderNo });

async function capture(page: Page, name: string) {
  if (!process.env.HYP_UI_EVIDENCE) return;
  await page.locator('.ant-message-notice').first().waitFor({ state: 'hidden' });
  await page.screenshot({ path: process.env.HYP_UI_EVIDENCE + '/' + name + '.png', animations: 'disabled' });
}

test('订单中心：两种角色、跨仓查询、收款和抵扣、退货、编辑作废与打印历史', async t => {
  const fixture = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  t.after(fixture.close);
  const executablePath = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  assert.ok(executablePath, '请安装 Microsoft Edge 后运行订单中心联调');
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  t.diagnostic('Microsoft Edge ' + browser.version());

  async function open(credentials: typeof fixture.admin, viewport: { width: number; height: number }) {
    const api = await request.newContext({ baseURL: fixture.apiOrigin + '/api/v1/', extraHTTPHeaders: { origin: frontendOrigin } });
    t.after(() => api.dispose());
    const challenge = parseSchema('Session', await (await api.get('auth/session')).json());
    const login = await api.post('auth/login', { data: credentials, headers: { 'x-csrf-token': challenge.csrfToken } });
    const session = parseSchema('Session', await login.json());
    assert.equal(session.user?.loginName, credentials.loginName);
    async function call(path: string, data?: object, method = data ? 'POST' : 'GET'): Promise<unknown> {
      const response = await api.fetch(path, { method, data,
        headers: { 'x-csrf-token': session.csrfToken, 'idempotency-key': randomUUID() } });
      assert.ok(response.ok(), path + ' ' + response.status());
      return response.json();
    }
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(8500);
    const requests: string[] = [];
    let printCalls = 0;
    await page.exposeFunction('recordPrint', () => { printCalls++; });
    await page.addInitScript(() => { window.print = () => { void Reflect.get(window, 'recordPrint')(); }; });
    await page.route('**/api/v1/**', async route => {
      const req = route.request();
      const url = new URL(req.url());
      requests.push(req.method() + ' ' + url.pathname + url.search);
      const headers = { ...req.headers() };
      delete headers.cookie;
      const response = await api.fetch(url.pathname + url.search, {
        method: req.method(), headers, data: req.postDataBuffer() ?? undefined,
      });
      // 页面初始化会轮换同一会话的 CSRF 令牌，后续测试写入需使用最新值。
      if (url.pathname === '/api/v1/auth/session') {
        session.csrfToken = parseSchema('Session', await response.json()).csrfToken;
      }
      await route.fulfill({ response });
    });
    return { page, requests, call, prints: () => printCalls, detail: page.locator('.order-detail') };
  }

  const admin = await open(fixture.admin, { width: 1680, height: 1000 });
  const { page, call, detail } = admin;
  const employee = { loginName: 'clerk', password: randomUUID() };
  await call('users', { ...employee, role: 'employee' });
  const company = parseSchema('Company', await call('company'));
  await call('company', { expectedVersion: company.version, name: '示例商行', phone: '000-00000000' }, 'PATCH');
  const template = parseSchema('PrintTemplate', await call('print-templates', { name: '短幅出货单', config: getDispatchConfig() }));
  await call('print-templates/' + template.id, { expectedVersion: template.version, isDefault: true }, 'PATCH');
  const customer = parseSchema('Customer', await call('customers', { code: 'C001', name: '春和便利店', phone: '000-00000001' }));
  await call('customers/' + customer.id + '/addresses', { contactName: '示例店长', address: '示例街 18 号', isDefault: true });
  await call('customers/' + customer.id + '/opening-balance',
    { amount: '-1000.00', effectiveAt: '2025-01-01T00:00:00Z', reason: '隔离预存款' });
  async function goods(code: string, name: string, store: string) {
    const product = parseSchema('Product', await call('products', { code, name, specification: '500ml',
      baseUnit: { name: '瓶', defaultSalePrice: '20' } }));
    const warehouse = parseSchema('Warehouse', await call('warehouses', { code, name: store }));
    const sku = { productId: product.id, unitId: product.baseUnitId };
    await call('receipts', { kind: 'opening', warehouseId: warehouse.id, receivedAt: new Date().toISOString(),
      lines: [{ ...sku, quantity: 100, unitCost: '10' }] });
    return { ...sku, warehouseId: warehouse.id, unitPrice: '20', allocationMode: 'auto' };
  }
  const first = await goods('00001', '茉莉绿茶', '城东仓');
  const second = await goods('00002', '桂花乌龙', '城西仓');
  async function confirm(qty: number, mixed = false) {
    const lines = [{ clientLineId: randomUUID(), ...first, quantity: qty }];
    if (mixed) lines.push({ clientLineId: randomUUID(), ...second, quantity: 2 });
    const draft = parseSchema('OrderAdmin', await call('orders', { customerId: customer.id, lines,
      discountAmount: mixed ? '10.00' : '0.00', roundOffAmount: '0.00', remark: mixed ? '两仓合送' : '上午配送' }));
    return parseSchema('OrderAdmin', await call('orders/' + draft.id + '/confirm', { expectedVersion: draft.version }));
  }
  const editable = await confirm(1);
  for (let i = 2; i <= 6; i++) await confirm(i);
  const order = await confirm(3, true);
  const path = 'orders/' + order.id;
  const stock = async () => parseSchema('StockBalancePage', await call('inventory/balances')).items;
  const settlement = async () => parseSchema('OrderSettlementDetail', await call(path + '/settlement'));
  const before = await stock();
  const totals = page.locator('.oc-totals');
  const query = () => button(page, '查询').click();
  const close = async () => {
    await page.locator('.ant-drawer-close').click();
    await detail.waitFor({ state: 'hidden' });
  };
  const selectPayment = async (label: string) => {
    await page.locator('.ant-form-item').filter({ hasText: '收款状态' }).locator('.ant-select').click();
    await page.locator('.ant-select-item-option').filter({ hasText: label }).click();
    await query();
  };
  await page.goto(frontendOrigin);
  await page.getByText('订单管理', { exact: true }).first().click();
  await totals.getByText('筛选合计 12 单').waitFor();
  await page.getByPlaceholder('客户名称').fill(customer.name);
  await query();
  await totals.getByText('筛选合计 7 单').waitFor();
  await totals.getByText('成交金额 ¥510.00').waitFor();
  await totals.getByText('未收 ¥510.00').waitFor();
  await capture(page, 'orders-desktop');
  assert.match(order.orderNo, /^XC[0-9]{6}$/);
  const checked = page.getByRole('checkbox', { name: '选择 ' + order.orderNo });
  await checked.check();
  await link(page, order.orderNo).click();
  const refreshed = page.waitForResponse(r => new URL(r.url()).searchParams.has('selectedIds'));
  await button(detail, /刷新/).click();
  assert.deepEqual((await (await refreshed).json()).matchingSelectedIds, [order.id]);
  await detail.getByText('未收 ¥90.00', { exact: true }).waitFor();
  await tab(detail, '版本记录');
  await button(detail, '查看此版本快照').first().click();
  await detail.getByText(/这是草稿版本/).waitFor();
  assert.equal(await button(detail, /打印预览/).count(), 0);
  await close();
  assert.ok(await checked.isChecked());
  await checked.uncheck();
  await tab(page, '商品明细');
  await totals.getByText('筛选合计 8 行').waitFor();
  await totals.getByText('成交净额 ¥510.00').waitFor();
  await capture(page, 'order-lines-desktop');
  await page.getByPlaceholder('商品名称或编码').fill('00001');
  await page.getByPlaceholder('仓库名称').fill('城东仓');
  await page.getByPlaceholder('搜索单号').fill(order.orderNo);
  await query();
  await totals.getByText('成交净额 ¥54.00').waitFor();
  const trigger = link(page, order.orderNo);
  await trigger.click();
  await detail.getByText('未收 ¥90.00', { exact: true }).waitFor();
  await detail.getByText('桂花乌龙', { exact: true }).waitFor();
  assert.equal(await page.locator('.ant-drawer-content-wrapper:visible').evaluate(el => el.clientWidth), 1344);
  await capture(page, 'order-drawer-desktop');
  await close();
  await page.waitForFunction(() => document.activeElement?.matches('.oc-link'));
  assert.ok(await trigger.evaluate(el => document.activeElement === el));
  assert.equal(await page.getByPlaceholder('商品名称或编码').inputValue(), '00001');
  await tab(page, '订单列表');
  await totals.getByText('成交金额 ¥90.00').waitFor();
  await trigger.click();
  await button(detail, /收款/).click();
  await page.getByLabel('本次实收').fill('20');
  await page.getByLabel('收款备注').fill('首笔货款');
  await button(page, '确认收款').click();
  await detail.getByText('未收 ¥70.00', { exact: true }).waitFor();
  await detail.getByText('首笔货款').first().waitFor();
  await totals.getByText('已收 ¥20.00').waitFor();
  await totals.getByText('未收 ¥70.00').waitFor();
  await close();
  await selectPayment('部分结清');
  await totals.getByText('成交金额 ¥90.00').waitFor();
  await trigger.click();
  await button(detail, /收款/).click();
  await page.getByLabel('余额抵扣').fill('10');
  await button(page, /全\s*收/).click();
  assert.equal(await page.getByLabel('本次实收').inputValue(), '60.00');
  await page.getByLabel('收款备注').fill('结清尾款');
  await capture(page, 'order-payment-desktop');
  await button(page, '确认收款').click();
  await detail.getByText('已结清', { exact: true }).waitFor();
  await totals.getByText('筛选合计 0 单').waitFor();
  await totals.getByText('成交金额 ¥0.00').waitFor();
  assert.equal(await trigger.count(), 0);
  const paid = await settlement();
  assert.equal(paid.summary.balanceAmount, '10.00');
  assert.equal(paid.summary.receiptAmount, '80.00');
  assert.equal(paid.summary.outstandingAmount, '0.00');
  assert.deepEqual(paid.records.map(r => [r.kind, r.fundType, r.amount].join(' ')).sort(),
    ['allocate balance 10.00', 'allocate receipt 20.00', 'allocate receipt 60.00']);
  assert.ok(paid.records.some(record => record.note === '结清尾款'));
  await close();
  await selectPayment('已结清');
  await totals.getByText('抵扣 ¥10.00').waitFor();
  await totals.getByText('已收 ¥80.00').waitFor();
  await trigger.click();
  await button(detail, /退货/).click();
  await page.getByPlaceholder('最多3').fill('1');
  await page.getByPlaceholder('请填写退货原因').fill('退回一瓶绿茶');
  await page.getByText(/本次退货合计 ¥18.00/).waitFor();
  await button(page, '确认办理退货').click();
  await detail.getByText(/待返库/).waitFor();
  await detail.getByText('未退款 ¥0.00').waitFor();
  await totals.getByText('退货冲减 ¥18.00').waitFor();
  await totals.getByText('应收 ¥72.00').waitFor();
  await totals.getByText('成交金额 ¥90.00').waitFor();
  assert.deepEqual(await stock(), before);
  const returned = parseSchema('ReturnPage', await call(path + '/returns')).items;
  assert.equal(returned.length, 1);
  assert.equal(returned[0]?.refundedAmount, '0.00');
  assert.equal(returned[0]?.lines[0]?.restockedQuantityBase, 0);
  const afterReturn = await settlement();
  assert.equal(afterReturn.summary.receivableAmount, '72.00');
  assert.equal(afterReturn.summary.outstandingAmount, '0.00');
  assert.equal(afterReturn.summary.receiptAmount, '62.00');
  assert.equal(afterReturn.summary.balanceAmount, '10.00');
  assert.ok(afterReturn.records.some(record => record.kind === 'release' && record.amount === '18.00'));
  await tab(detail, '收款记录');
  const release = detail.getByText(/释放实收|释放余额抵扣/).first();
  await release.waitFor();
  await release.scrollIntoViewIfNeeded();
  await capture(page, 'order-release-desktop');
  await close();
  await tab(page, '商品明细');
  await totals.getByText('成交净额 ¥54.00').waitFor();
  await totals.getByText('退货冲减 ¥18.00').waitFor();
  await tab(page, '订单列表');
  await button(page, '重置').click();
  await totals.getByText('筛选合计 12 单').waitFor();

  const editTrigger = link(page, editable.orderNo);
  const checkbox = page.getByLabel('选择 ' + editable.orderNo);
  await page.setViewportSize({ width: 1680, height: 680 });
  await checkbox.check();
  const scrollTop = () => page.locator('main').evaluate(el => el.parentElement!.scrollTop);
  await editTrigger.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const top = await scrollTop();
  assert.ok(top > 0);
  await editTrigger.click();
  await detail.getByText('未收 ¥20.00', { exact: true }).waitFor();
  await close();
  await page.waitForFunction(() => document.activeElement?.matches('.oc-link'));
  assert.ok(await editTrigger.evaluate(el => el === document.activeElement));
  assert.equal(await scrollTop(), top);
  assert.ok(await checkbox.isChecked());

  await page.setViewportSize({ width: 1680, height: 1000 });
  await editTrigger.click();
  await button(detail, /编辑/).click();
  await button(page, /取消并返回/).click();
  await detail.getByText('未收 ¥20.00', { exact: true }).waitFor();
  const readEditable = async () => parseSchema('OrderAdmin', await call('orders/' + editable.id));
  assert.equal((await readEditable()).revisionId, editable.revisionId);
  await button(detail, /编辑/).click();
  await page.getByPlaceholder(/客户追加订单/).fill('复核送货安排');
  await button(page, /确认更正并重新记账/).click();
  await detail.locator('header').getByText('v' + (editable.revisionNo + 1), { exact: true }).waitFor();
  await tab(detail, '版本记录');
  await detail.getByText('复核送货安排').waitFor();
  await button(detail, '查看此版本快照').last().click();
  await detail.getByText(/历史版本只读快照/).waitFor();
  assert.equal(await button(detail, /收款|编辑|退货/).count(), 0);
  await button(detail, '返回当前生效版本').click();
  async function voidDialog() {
    await button(detail, /更多/).click();
    await page.getByRole('menuitem', { name: '作废订单' }).click();
    assert.ok(await button(page, '确认作废').isDisabled());
    await page.getByPlaceholder('请输入作废原因...').fill('示例客户取消订货');
  }
  await voidDialog();
  await button(page.locator('.ant-modal-footer'), /取\s*消/).click();
  assert.equal((await readEditable()).status, 'confirmed');
  await voidDialog();
  await button(page, '确认作废').click();
  await detail.locator('.od-status').getByText('已作废').waitFor();
  assert.equal((await readEditable()).status, 'voided');
  await totals.getByText('成交金额 ¥528.00').waitFor();
  await close();
  assert.equal(await checkbox.isChecked(), false);

  const printStock = await stock();
  const printFunds = await settlement();
  async function printFromDrawer(actor: typeof admin, reprint: boolean) {
    const { page, detail } = actor;
    await button(detail, /打印预览/).click();
    const sheet = page.locator('.printable-sheet');
    await sheet.getByText(/示例商行/).waitFor();
    const text = await sheet.innerText();
    assert.ok(text.includes(order.orderNo) && text.includes('00001') && text.includes('90.00'));
    assert.doesNotMatch(text, /收款|未收|抵扣|欠款|余额|毛利|成本/);
    const print = button(page, /调起打印机/);
    if (reprint) {
      await page.getByText('确认重打以上 1 单').waitFor();
      assert.ok(await print.isDisabled());
      await page.getByText('确认重打以上 1 单').click();
    }
    if (reprint) {
      await page.locator('main').evaluate(el => { el.parentElement!.scrollTop = 0; });
      await capture(page, 'order-reprint-employee');
    }
    await print.click();
    await button(page, '确认出纸').click();
    await page.locator('.print-results').waitFor({ state: 'hidden' });
    assert.equal(actor.prints(), 1);
    await button(page, /返回单据/).click();
    await detail.getByText(new RegExp('累计打印 ' + (reprint ? 2 : 1) + ' 次 · 最后确认')).waitFor();
    await tab(detail, '打印记录');
    await detail.getByText('已确认出纸', { exact: true }).first().waitFor();
  }
  await trigger.click();
  await printFromDrawer(admin, false);
  await close();
  await page.locator('tr').filter({ has: trigger }).getByText('已打印 1 次').waitFor();

  const clerk = await open(employee, { width: 390, height: 844 });
  const mobile = clerk.page;
  await mobile.goto(frontendOrigin);
  const list = mobile.locator('.order-center');
  await list.getByText('筛选合计 12 单').waitFor();
  await mobile.getByPlaceholder('搜索单号').fill(order.orderNo);
  await button(list, '查询').click();
  await list.getByText('筛选合计 1 单').waitFor();
  await list.getByText('成交金额 ¥90.00').waitFor();
  await capture(mobile, 'orders-employee');
  assert.doesNotMatch(await list.innerText(), /未收|已收|抵扣|新建订单|成本|毛利/);
  await button(list, /筛选/).click();
  const filter = mobile.locator('.ant-drawer');
  await filter.getByText('筛选条件').waitFor();
  assert.doesNotMatch(await filter.innerText(), /收款状态/);
  await filter.locator('.ant-drawer-close').click();
  await tab(list, '商品明细');
  await list.getByText('筛选合计 2 行').waitFor();
  await list.getByText('成交净额 ¥90.00').waitFor();
  await list.getByText('退货冲减 ¥18.00').waitFor();
  await capture(mobile, 'order-lines-employee');
  await link(mobile, order.orderNo).first().click();
  await clerk.detail.getByText(/累计打印 1 次/).waitFor();
  await clerk.detail.getByText('桂花乌龙', { exact: true }).waitFor();
  await capture(mobile, 'order-drawer-employee');
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await mobile.locator('.ant-drawer-content-wrapper:visible').evaluate(el => el.clientWidth), 390);
  assert.doesNotMatch(await clerk.detail.innerText(), /未收|收款|抵扣|毛利|成本|退货记录|操作记录|编辑|作废订单/);
  await printFromDrawer(clerk, true);

  // 普通预览使用新默认模板，员工从历史补打仍锁定原来的 240mm 模板。
  const config = getDispatchConfig();
  config.paper.widthMm = 260;
  const replacement = parseSchema('PrintTemplate', await call('print-templates', { name: '新默认模板', config }));
  await call('print-templates/' + replacement.id, { expectedVersion: replacement.version, isDefault: true }, 'PATCH');
  await button(clerk.detail, /打印预览/).click();
  await mobile.locator('.printable-sheet[style*="width: 260mm"]').first().waitFor();
  const options = mobile.locator('select[aria-label="订单版本"] option');
  await options.nth(1).waitFor({ state: 'attached' });
  assert.deepEqual(await options.allTextContents(), ['当前版本', 'v2 （当前）']);
  const historical = mobile.waitForResponse(r => r.url().includes('/print-data'));
  await button(mobile, '预览此版本').first().click();
  const data = parseSchema('PrintData', await (await historical).json());
  assert.equal(data.templateVersionId, template.currentTemplateVersionId);
  assert.equal(data.order.revisionId, order.revisionId);
  await mobile.locator('.printable-sheet[style*="width: 240mm"]').first().waitFor();
  await mobile.getByText(/历史记录所用模板/).waitFor();
  assert.equal(clerk.prints(), 1);
  assert.deepEqual(clerk.requests.filter(r => /\/(ledger|balance|receipts|inventory|customers|products|warehouses|reports)(\?|\/|$)/.test(r)), []);
  assert.deepEqual(clerk.requests.filter(r => /\/(operations|returns|settlement|settlements|cash-events|users|company|print-templates)(\?|\/|$)|paymentStatus=/.test(r)), []);
  assert.deepEqual(clerk.requests.filter(r => !r.startsWith('GET ') && !r.includes('/print-jobs')), []);
  const jobs = parseSchema('PrintJobPage', await call(path + '/print-jobs'));
  assert.equal(jobs.items.length, 2);
  assert.ok(jobs.items.every(job => job.status === 'user_confirmed' && job.orderRevisionId === order.revisionId));
  assert.deepEqual(await stock(), printStock);
  assert.deepEqual(await settlement(), printFunds);
});
