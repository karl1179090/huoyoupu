import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('本单收款面板：冲突刷新、仅抵扣、断网后原键重放、差额全收、员工隔离', async t => {
  const fixture = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  t.after(fixture.close);
  const order = fixture.orders.find(item => item.customerId === fixture.customers.new.id)!;
  const path = '/orders/' + order.orderId + '/settlement';
  const api = fixture.apiOrigin + '/api/v1';
  let cookie = '', csrf = '';
  async function call(endpoint: string, body?: object) {
    const response = await fetch(api + endpoint, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { origin: frontendOrigin, cookie, 'x-csrf-token': csrf,
        ...(body && { 'content-type': 'application/json', 'idempotency-key': randomUUID() }) },
    });
    assert.ok(response.ok, endpoint + ' ' + response.status);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response.json();
  }
  csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
  const session = parseSchema('Session', await call('/auth/login', fixture.admin));
  csrf = session.csrfToken;
  await call('/customers/' + order.customerId + '/opening-balance',
    { amount: '-6.00', effectiveAt: '2025-01-01T00:00:00Z', reason: '虚构余额' });
  const before = parseSchema('OrderSettlementDetail', await call(path));
  assert.equal(before.summary.outstandingAmount, '4.00');
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({ executablePath: edge, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  async function capture(name: string) {
    if (process.env.HYP_UI_EVIDENCE) {
      await page.screenshot({ path: process.env.HYP_UI_EVIDENCE + '/settlement-' + name + '.png', animations: 'disabled', fullPage: true });
    }
  }
  await page.addInitScript(detail => Object.assign(window, { initialDetail: detail }), before);
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'text/javascript', body: "import '/test/order-settlement-harness.tsx'",
  }));
  const writes: { key?: string; body: string | null; status: number; replayed?: string }[] = [];
  let employee = false, employeeRequests = 0;
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/session')) {
      const user = employee ? { ...session.user, role: 'employee' } : session.user;
      return route.fulfill({ json: { ...session, user } });
    }
    if (employee) { employeeRequests++; return route.abort(); }
    const response = await route.fetch({ url: fixture.apiOrigin + url.pathname, headers: { ...req.headers(), cookie } });
    if (req.method() === 'POST') {
      writes.push({ key: req.headers()['idempotency-key'], body: req.postData(),
        status: response.status(), replayed: response.headers()['idempotency-replayed'] });
      if (writes.length === 3) return route.abort(); // committed, response lost
    }
    await route.fulfill({ response });
  });
  await page.goto(frontendOrigin);
  const receipt = page.getByLabel('本次实收');
  const credit = page.getByLabel('余额抵扣');
  const confirm = page.getByRole('button', { name: '确认收款' });
  const reopen = page.getByRole('button', { name: 'admin' });
  assert.equal(await receipt.inputValue(), '4.00');
  await call(path + 's', { expectedVersion: before.orderVersion, expectedAccountVersion: before.accountVersion,
    customerId: order.customerId, method: 'cash', receiptAmount: '0.10', balanceAmount: '0.00' });
  await confirm.click();
  await page.getByText(/正在刷新，请重新核对/).waitFor();
  await page.getByText(/部分结清 · 未收 ¥3.90/).waitFor();
  assert.equal(writes[0]?.status, 409);
  await reopen.click();
  await credit.fill('0.20');
  assert.ok(await confirm.isDisabled());
  await page.getByRole('button', { name: '仅抵扣' }).click();
  await page.getByRole('button', { name: '确认抵扣' }).click();
  await page.getByText(/部分结清 · 未收 ¥3.70/).waitFor();
  await reopen.click();
  await receipt.fill('0.3');
  await page.getByLabel('收款备注').fill('断网恢复');
  await confirm.click();
  await page.getByText(/入账结果尚未确认/).waitFor();
  await capture('retry');
  assert.ok(await receipt.isDisabled());
  assert.equal(await receipt.inputValue(), '0.3');
  const retry = page.getByRole('button', { name: '重试原请求' });
  await page.route('**/settlements', async route => {
    assert.equal(route.request().headers()['idempotency-key'], writes[2]?.key);
    await route.fulfill({ status: 409, json: { code: 'OPERATION_IN_PROGRESS', message: '仍在处理中' } });
  }, { times: 1 });
  await retry.click();
  await page.getByText(/入账结果尚未确认/).waitFor();
  await retry.click();
  await page.getByText(/部分结清 · 未收 ¥3.40/).waitFor();
  assert.equal(writes[2]?.status, 201);
  assert.ok(writes[2]?.key);
  assert.equal(writes[2].key, writes[3]?.key);
  assert.equal(writes[2].body, writes[3]?.body);
  assert.equal(writes[3]?.replayed, 'true');
  await capture('desktop');
  await page.setViewportSize({ width: 375, height: 750 });
  await reopen.click();
  await credit.fill('0.10');
  await page.getByRole('button', { name: /全\s*收/ }).click();
  assert.equal(await receipt.inputValue(), '3.30');
  await capture('mobile-form');
  await confirm.click();
  await page.getByText(/已结清 · 未收 ¥0.00/).waitFor();
  const after = parseSchema('OrderSettlementDetail', await call(path));
  assert.equal(after.summary.receiptAmount, '3.70');
  assert.equal(after.summary.balanceAmount, '0.30');
  assert.equal(after.records.filter(record => record.note === '断网恢复').length, 1);
  assert.equal(writes.length, 5);
  assert.equal(new Set(writes.map(w => w.key)).size, 4);
  assert.ok(await page.locator('.order-settlement').evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.ok(await page.locator('.order-settlement tr[data-row-key]').first().evaluate(el =>
    el.clientWidth > 300 && el.clientHeight < 220), '窄屏单条记录应利用整行宽度，不能逐字换行');
  await capture('mobile-records');
  const receiptId = after.records.find(record => record.note === '断网恢复')!.receiptId;
  const event = parseSchema('CashEvent', await call('/cash-events/' + receiptId));
  await call('/cash-events/' + receiptId + '/reverse', { expectedVersion: event.version, reason: '测试冲正' });
  const refresh = page.getByRole('button', { name: '刷新' });
  await refresh.click();
  await page.getByText(/部分结清 · 未收 ¥0.30/).waitFor();
  const released = page.locator('tr').filter({ hasText: '释放实收' });
  await released.getByText('已冲正').waitFor();
  await released.getByText('−¥0.30').waitFor();
  await released.getByText('原收款 ¥0.30').waitFor();
  await reopen.click();
  const current = parseSchema('OrderSettlementDetail', await call(path));
  await call(path + 's', { expectedVersion: current.orderVersion, expectedAccountVersion: current.accountVersion,
    customerId: order.customerId, method: 'cash', receiptAmount: '0.10', balanceAmount: '0.00' });
  await refresh.evaluate(el => (el as HTMLButtonElement).click());
  await page.getByText(/订单或账户已变更/).waitFor();
  assert.ok(await confirm.isDisabled());
  employee = true;
  await page.reload();
  await page.getByText('employee').waitFor();
  assert.equal(await page.locator('.order-settlement, .ant-modal').count(), 0);
  assert.equal(employeeRequests, 0);
});
