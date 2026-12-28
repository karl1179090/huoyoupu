import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';
import { printConfig } from '../../api/test/printing-fixtures.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('打印历史恢复、三单缺纸、部分回执丢失、原键重试、取消补打与改单统计', async t => {
  const fixture = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  t.after(fixture.close);
  let cookie = '', csrf = '';
  async function call(path: string, body?: object) {
    const response = await fetch(fixture.apiOrigin + '/api/v1' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { origin: frontendOrigin, cookie, 'x-csrf-token': csrf,
        ...(body && { 'content-type': 'application/json', 'idempotency-key': randomUUID() }) },
    });
    assert.ok(response.ok, path + ' ' + response.status);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response.json();
  }
  csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
  const session = parseSchema('Session', await call('/auth/login', fixture.admin));
  csrf = session.csrfToken;
  const template = parseSchema('PrintTemplate', await call('/print-templates', { name: '测试出货单', config: printConfig }));
  const templateVersionId = template.currentTemplateVersionId;
  const orderIds = fixture.orders.slice(0, 3).map(item => item.orderId);
  const read = async (id: string) => parseSchema('OrderAdmin', await call('/orders/' + id));
  const orders = await Promise.all(orderIds.map(read));
  const first = orders[0]!;
  const batch = parseSchema('PrintBatch', await call('/print-batches', {
    templateVersionId, clientPlatform: 'desktop_web',
    items: orders.map(o => ({ orderId: o.id, orderRevisionId: o.revisionId, reprintConfirmed: false })),
  }));
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({ executablePath: edge, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const capture = async (name: string) => {
    if (process.env.HYP_UI_EVIDENCE) await page.screenshot({
      path: process.env.HYP_UI_EVIDENCE + '/ui_results_' + name + '.png', animations: 'disabled', fullPage: true,
    });
  };
  let prints = 0, created = 0, employee = false, batchReads = 0;
  const writes: { id: string; key?: string; body: string | null; replayed?: string }[] = [];
  await page.exposeFunction('recordPrint', () => { prints++; });
  await page.addInitScript('window.print = window.recordPrint;');
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'text/javascript', body: "import '/test/print-results-harness.tsx'",
  }));
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/session')) {
      const user = employee ? { ...session.user, role: 'employee', id: randomUUID() } : session.user;
      return route.fulfill({ json: { ...session, user } });
    }
    if (url.pathname.endsWith('/print-batches/' + batch.id)) batchReads++;
    if (req.method() === 'POST' && !url.pathname.endsWith('/preview')) { created++; return route.abort(); }
    const response = await route.fetch({ url: fixture.apiOrigin + url.pathname + url.search, headers: { ...req.headers(), cookie } });
    if (req.method() === 'PATCH') {
      const id = url.pathname.split('/').at(-2)!;
      writes.push({ id, key: req.headers()['idempotency-key'], body: req.postData(),
        replayed: response.headers()['idempotency-replayed'] });
      // 第二单已入库，故意丢弃首次回执。
      if (id === batch.jobs[1]!.id && !response.headers()['idempotency-replayed']) return route.abort();
    }
    await route.fulfill({ response });
  });
  await page.goto(frontendOrigin + '/#' + first.id);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  const dialog = page.getByRole('dialog');
  await button('预览此版本').click();
  assert.equal(await page.locator('output').innerText(), first.revisionId + '/' + templateVersionId);
  await button('恢复批次').click();
  await dialog.getByText('3. ' + orders[2]!.orderNo).waitFor();
  await button('暂不确认').last().click();
  assert.equal(writes.length, 0);
  await button('恢复批次').click();
  await button('全部确认出纸').click();
  await dialog.locator('.ant-select').nth(2).click();
  await page.locator('.ant-select-item-option').getByText('暂不确认').click();
  await button(/保存登记.*2/).waitFor();
  await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' });
  await capture('partial');
  await button(/保存登记.*2/).click();
  await dialog.getByText(/登记结果未知/).waitFor();
  await dialog.getByText('已保存').waitFor();
  assert.equal(writes.length, 2);
  assert.notEqual(writes[0]!.key, writes[1]!.key);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("累计确认 1 次").waitFor();
  await capture('retry');
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await button(/重试未完成项.*1/).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 3);
  const retried = writes.filter(w => w.id === batch.jobs[1]!.id);
  assert.equal(retried.length, 2);
  assert.ok(retried[0]!.key);
  assert.equal(retried[0]!.key, retried[1]!.key);
  assert.equal(retried[0]!.body, retried[1]!.body);
  assert.equal(retried[1]!.replayed, 'true');
  const after = await Promise.all(orderIds.map(read));
  assert.deepEqual(after.map(o => o.printSummary?.confirmedCount), [1, 1, 0]);
  assert.deepEqual(after.map(o => !!o.printSummary?.lastConfirmedAt), [true, true, false]);
  assert.deepEqual(after.map(o => o.version), orders.map(o => o.version));
  await button('恢复批次').click();
  await button('全部客户端错误').click();
  await button(/保存登记.*1/).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 4);
  assert.equal(writes[3]?.id, batch.jobs[2]!.id);
  const recovered = parseSchema('PrintBatch', await call('/print-batches/' + batch.id));
  assert.deepEqual(recovered.jobs.map(job => job.status), ['user_confirmed', 'user_confirmed', 'client_error']);
  const single = () => call('/orders/' + first.id + '/print-jobs', {
    templateVersionId, orderRevisionId: first.revisionId, clientPlatform: 'mobile_web',
    expectedVersion: first.version, reprintConfirmed: true,
  });
  await single();
  await button('刷新记录').click();
  await button('登记结果').click();
  // 这次请求未抵达服务端。关闭弹窗并刷新浏览器后仍应复用原键，不能自动写入。
  let interruptedKey = '';
  await page.route('**/print-jobs/*/status', async route => {
    interruptedKey = route.request().headers()['idempotency-key']!;
    await route.abort();
  }, { times: 1 });
  await button('取消出纸').click();
  await dialog.getByText(/登记结果未知/).waitFor();
  await button('稍后核对').click();
  await page.reload();
  await button('登记结果').click();
  await dialog.getByText(/上次登记未收到回执/).waitFor();
  assert.equal(writes.length, 4);
  await button(/重试未完成项.*1/).click();
  await page.getByText('最近一次 · 已取消').waitFor();
  assert.ok(interruptedKey);
  assert.equal(writes[4]?.key, interruptedKey);
  const cancelled = await read(first.id);
  assert.deepEqual(cancelled.printSummary, { ...after[0]!.printSummary, lastAttemptStatus: 'user_cancelled' });
  await capture('cancelled');
  for (let n = 0; n < 9; n++) await single();
  await call('/orders/' + first.id + '/revisions', { expectedVersion: first.version, reason: '测试修改', remark: '新版', lineChanges: [] });
  await button('刷新记录').click();
  await page.getByText('修改后待重打').waitFor();
  await page.getByText('累计确认 1 次').waitFor();
  await button('下一页').click();
  await button('恢复批次').waitFor();
  await capture('reprint');
  employee = true;
  await page.reload();
  await page.getByText('修改后待重打').waitFor();
  assert.equal(await button('登记结果').count(), 0);
  await button('下一页').click();
  await page.getByText(/批次 .*第 1 单/).waitFor();
  assert.equal(await button('恢复批次').count(), 0);
  assert.equal(batchReads, 3);
  assert.equal(created, 0);
  assert.equal(prints, 0);
});
