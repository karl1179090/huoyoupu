import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chromium, request } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { printConfig } from '../../api/test/printing-fixtures.js';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('订单详情独立入口和历史链接，收款、退货、返库、配送及员工隔离', async t => {
  const fixture = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  t.after(fixture.close);
  const order = fixture.orders.find(o => o.customerId === fixture.customers.new.id)!;
  const path = '/orders/' + order.orderId;
  const executablePath = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  let draftId = '';
  const employee = { loginName: 'order-detail-employee', password: randomUUID() };

  async function open(credentials: typeof fixture.admin) {
    const api = await request.newContext({ baseURL: fixture.apiOrigin + '/api/v1/', extraHTTPHeaders: { origin: frontendOrigin } });
    t.after(() => api.dispose());
    const challenge = parseSchema('Session', await (await api.get('auth/session')).json());
    const login = await api.post('auth/login', { data: credentials, headers: { 'x-csrf-token': challenge.csrfToken } });
    const session = parseSchema('Session', await login.json());
    if (session.user?.role === 'admin') {
      const created = await api.post('users', { data: { ...employee, role: 'employee' },
        headers: { 'x-csrf-token': session.csrfToken, 'idempotency-key': randomUUID() } });
      assert.equal(created.status(), 201);
      const draft = await api.post('orders', { data: {
        customerId: fixture.customers.decline.id, lines: [{ clientLineId: randomUUID(), productId: fixture.product.id,
          warehouseId: fixture.warehouse.id, unitId: fixture.product.baseUnitId, quantity: 1, unitPrice: '2', allocationMode: 'auto' }],
        discountAmount: '0.00', roundOffAmount: '0.00',
      }, headers: { 'x-csrf-token': session.csrfToken, 'idempotency-key': randomUUID() } });
      draftId = parseSchema('OrderAdmin', await draft.json()).id;
      const templateRes = await api.post('print-templates', { data: { name: '隔离配送单', config: printConfig },
        headers: { 'x-csrf-token': session.csrfToken, 'idempotency-key': randomUUID() } });
      const template = parseSchema('PrintTemplate', await templateRes.json());
      const job = await api.post('orders/' + order.orderId + '/print-jobs', {
        data: { orderRevisionId: order.revisionId, templateVersionId: template.currentTemplateVersionId, clientPlatform: 'desktop_web' },
        headers: { 'x-csrf-token': session.csrfToken, 'idempotency-key': randomUUID() },
      });
      assert.equal(job.status(), 201);
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8500);
    const requests: string[] = [];
    await page.route('**/api/v1/**', async route => {
      const req = route.request();
      const url = new URL(req.url());
      requests.push(req.method() + ' ' + url.pathname);
      // Route browser traffic to this role's session in the private fixture only.
      const headers = { ...req.headers() };
      delete headers.cookie;
      const response = await api.fetch(url.pathname + url.search, {
        method: req.method(), headers, data: req.postDataBuffer() ?? undefined,
      });
      await route.fulfill({ response });
    });
    const detail = page.locator('.order-detail');
    async function capture(name: string) {
      if (process.env.HYP_UI_EVIDENCE) await page.screenshot({
        path: process.env.HYP_UI_EVIDENCE + '/order-detail-' + name + '.png', animations: 'disabled',
      });
    }
    return { page, requests, detail, capture };
  }

  const { page, requests, detail, capture } = await open(fixture.admin);
  await page.goto(frontendOrigin + path + '/revisions/' + order.revisionId);
  await detail.getByText(/历史版本只读快照/).waitFor();
  assert.doesNotMatch(await detail.innerText(), /未收|退货记录|操作记录|更正改单/);
  assert.ok(requests.every(r => !/\/(operations|returns|settlement)$/.test(r)));
  await detail.getByRole('button', { name: '返回当前生效版本' }).click();
  await detail.getByText('未收 ¥4.00', { exact: true }).waitFor();
  await detail.getByText(fixture.product.code).waitFor();
  await detail.getByText('最近一次待确认').waitFor();
  await detail.getByRole('tab', { name: '打印记录' }).click();
  await detail.getByRole('button', { name: '登记结果' }).click();
  await page.getByRole('button', { name: '确认出纸' }).click();
  await detail.getByText(/累计打印 1 次/).waitFor();
  await detail.getByRole('tab', { name: '收款记录' }).click();
  await detail.getByText('本单结算', { exact: true }).waitFor();
  await capture('admin');
  await detail.getByRole('tab', { name: '操作记录' }).click();
  await detail.getByText('确认订单', { exact: true }).waitFor();
  await detail.getByRole('button', { name: /收款/ }).click();
  await page.getByLabel('本次实收').fill('1');
  await page.getByRole('button', { name: '确认收款' }).click();
  await detail.getByText('未收 ¥3.00', { exact: true }).waitFor();
  await detail.getByRole('button', { name: /退货/ }).click();
  await page.getByPlaceholder('最多2').fill('1');
  await page.getByPlaceholder('请填写退货原因').fill('隔离单退回一瓶');
  await page.getByRole('button', { name: '确认办理退货' }).click();
  await detail.getByText('未收 ¥1.00', { exact: true }).waitFor();
  await detail.getByText(/待返库/).waitFor();
  await detail.getByText('未退款 ¥0.00').waitFor();
  await detail.getByRole('button', { name: '办理返库' }).click();
  await page.getByPlaceholder('最多1').fill('1');
  await page.getByRole('button', { name: '确认返库入库' }).click();
  await detail.getByText(/已返库/).waitFor();
  await detail.getByRole('button', { name: /更多/ }).click();
  await page.getByRole('menuitem', { name: '确认已配送' }).click();
  await detail.getByText(/^已配送/).waitFor();
  await detail.getByRole('button', { name: /更多/ }).click();
  await page.getByRole('menuitem', { name: '标为未配送' }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: '作废订单' }).count(), 0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 780 });
  await detail.locator('.od-line').waitFor();
  await page.locator('.ant-message-notice').first().waitFor({ state: 'hidden' });
  await capture('mobile');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await detail.getByRole('button', { name: /收款/ }).click();
  assert.equal(await page.getByLabel('本次实收').inputValue(), '1.00');
  await page.getByRole('button', { name: '确认收款' }).click();
  await detail.getByText('已结清', { exact: true }).waitFor();
  assert.equal(await detail.getByRole('button', { name: /收款/ }).count(), 0);

  await page.goto(frontendOrigin + '/orders/' + draftId);
  await detail.getByText('草稿', { exact: true }).waitFor();
  assert.equal(await detail.getByRole('button', { name: '打印预览' }).count(), 0);
  assert.ok(!requests.some(r => r.endsWith('/' + draftId + '/settlement')));
  await detail.getByRole('button', { name: '确认开单记账' }).click();
  await detail.getByText('未收 ¥2.00', { exact: true }).waitFor();

  const staff = await open(employee);
  await staff.page.goto(frontendOrigin + path);
  await staff.detail.getByRole('button', { name: '打印预览' }).waitFor();
  await staff.detail.getByText('查看此版本快照').first().waitFor();
  await staff.capture('employee');
  await staff.detail.getByText('查看此版本快照').first().click();
  await staff.detail.getByText(/历史版本只读快照/).waitFor();
  await staff.detail.getByRole('button', { name: '返回当前生效版本' }).click();
  await staff.detail.getByRole('tab', { name: '打印记录' }).click();
  await staff.detail.getByText('已确认出纸', { exact: true }).waitFor();
  assert.equal(await staff.detail.getByRole('button', { name: '登记结果' }).count(), 0);
  assert.doesNotMatch(await staff.detail.innerText(), /收款|抵扣|未收|毛利|成本|退货记录|操作记录|更正改单|作废订单|更多/);
  assert.deepEqual(staff.requests.filter(r => /\/(operations|returns|settlement)$|^POST/.test(r)), []);
  assert.ok(staff.requests.some(r => r.endsWith('/print-jobs')));
});
