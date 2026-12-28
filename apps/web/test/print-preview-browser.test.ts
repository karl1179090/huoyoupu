import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import test from 'node:test';
import {chromium, type Browser} from 'playwright';
import {parseSchema} from '@huoyoupu/contracts';
import {createComparisonReportFixture} from '../../api/test/support/comparison-report-fixture.js';
import {getDispatchConfig} from '../src/pages/printing/printConfigLogic.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('单张及批量预览、三单四页、取消、版本冲突、重打和创建回执重放', async t => {
  const f = await createComparisonReportFixture({frontendOrigin, timers: t.mock.timers});
  let edgeBrowser: Browser | undefined;
  t.after(async () => {
    try { await edgeBrowser?.close(); } finally { await f.close(); }
  });
  let cookie = '', csrf = '';
  async function call(path: string, body?: object, method = body ? 'POST' : 'GET') {
    const response = await fetch(f.apiOrigin + '/api/v1' + path, {
      method, body: body && JSON.stringify(body),
      headers: {origin: frontendOrigin, cookie, 'x-csrf-token': csrf,
        ...(body && {'content-type': 'application/json', 'idempotency-key': randomUUID()})},
    });
    assert.ok(response.ok, path + ' ' + response.status);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response.json();
  }
  csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
  let session = parseSchema('Session', await call('/auth/login', f.admin));
  csrf = session.csrfToken;
  async function createOrder(lineCount: number) {
    const draft = parseSchema('OrderAdmin', await call('/orders', {
      customerId: f.customers.new.id, discountAmount: '0.00', roundOffAmount: '0.00',
      lines: Array.from({length: lineCount}, () => ({
        clientLineId: randomUUID(), productId: f.product.id, unitId: f.product.baseUnitId,
        warehouseId: f.warehouse.id, quantity: 1, unitPrice: '2', allocationMode: 'auto',
      })),
    }));
    return parseSchema('OrderAdmin', await call('/orders/' + draft.id + '/confirm', {expectedVersion: draft.version}));
  }
  const middle = await createOrder(8);
  const read = async (id: string) => parseSchema('OrderAdmin', await call('/orders/' + id));
  const first = await read(f.orders[0]!.orderId), last = await read(f.orders[1]!.orderId);
  const ids = [first.id, middle.id, last.id];
  const jobs = async (id: string) => parseSchema('PrintJobPage', await call('/orders/' + id + '/print-jobs')).items;
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({executablePath: edge, headless: true});
  edgeBrowser = browser;
  t.diagnostic('Edge ' + browser.version());
  const page = await browser.newPage({viewport: {width: 1300, height: 840}});
  page.setDefaultTimeout(8000);
  let employee = false, management = 0, loseResponse = false, prints = 0;
  const writes: {key?: string; body: string; replayed?: string}[] = [];
  await page.exposeFunction('recordPrint', () => { prints++; });
  await page.addInitScript('window.print = window.recordPrint');
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'text/javascript', body: "import '/test/print-preview-harness.tsx'",
  }));
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/session')) {
      return route.fulfill({json: session});
    }
    if (employee && url.pathname.includes('/print-templates')) management++;
    const response = await route.fetch({url: f.apiOrigin + url.pathname + url.search, headers: {...req.headers(), cookie, connection: 'close'}});
    if (req.method() === 'POST' && /\/(?:print-jobs|print-batches)$/.test(url.pathname)) {
      writes.push({key: req.headers()['idempotency-key'], body: req.postData()!, replayed: response.headers()['idempotency-replayed']});
      if (loseResponse) {
        loseResponse = false;
        return route.abort();
      }
    }
    await route.fulfill({response});
  });
  const button = (name: string | RegExp) => page.getByRole('button', {name});
  const print = button('调起打印机');
  const sheets = page.locator('.printable-sheet');
  const dialog = page.getByRole('dialog');
  const capture = async (name: string) => {
    if (process.env.HYP_UI_EVIDENCE) await page.screenshot({
      path: process.env.HYP_UI_EVIDENCE + '/ui_preview_' + name + '.png', animations: 'disabled', fullPage: true,
    });
  };
  const open = async (orderIds = ids) => {
    await page.goto(frontendOrigin + '/?preview=' + randomUUID() + '#' + orderIds.join(','));
    await sheets.first().waitFor();
  };
  await page.goto(frontendOrigin + '/#' + first.id);
  await page.getByText(/请先选择默认打印模板/).waitFor();
  await button('模板配置').click();
  await page.locator('.ptm').waitFor();
  await button(/关\s*闭/).click();
  const tpl = parseSchema('PrintTemplate', await call('/print-templates', {name: '短幅出货单', config: getDispatchConfig()}));
  await call('/print-templates/' + tpl.id, {isDefault: true, expectedVersion: tpl.version}, 'PATCH');

  await open();
  assert.deepEqual(await sheets.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-order-no'))),
    [first.orderNo, middle.orderNo, middle.orderNo, last.orderNo]);
  assert.equal(await sheets.last().locator('tbody tr:first-child td:first-child').textContent(), '1');
  assert.equal(await sheets.locator('tfoot').count(), 3);
  const pdf = await page.pdf({preferCSSPageSize: true});
  const info = execFileSync('pdfinfo', ['-'], {input: pdf, encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}});
  assert.equal(Number(info.match(/Pages:\s+(\d+)/)?.[1]), 4);
  const text = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'});
  assert.doesNotMatch(text, /打印历史|调起打印机|打印预览|默认打印模板/);
  await capture('batch');
  await button('返回单据').click();
  await page.getByText('已返回').waitFor();
  assert.equal(writes.length, 0);

  await open();
  await call('/orders/' + last.id + '/revisions', {
    expectedVersion: last.version, reason: '预览后改单', remark: '修改后', lineChanges: [],
  });
  await print.click();
  await page.getByText(new RegExp(last.orderNo + '.*版本已变化')).waitFor();
  assert.ok(await print.isDisabled());
  assert.equal(prints, 0);
  assert.deepEqual((await Promise.all(ids.map(jobs))).map(list => list.length), [0, 0, 0]);
  await button('刷新预览').click();
  await sheets.last().getByText(/修改后/).waitFor();
  await print.evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await dialog.waitFor();
  assert.equal(prints, 1);
  assert.equal(writes.length, 2);
  const input = parseSchema('PrintBatchInput', JSON.parse(writes[1]!.body));
  assert.deepEqual(input.items.map(item => item.orderId), ids);
  assert.deepEqual(input.items.map(item => item.reprintConfirmed), [false, false, false]);
  await button('全部确认出纸').click();
  await button(/保存登记.*3/).click();
  await dialog.waitFor({state: 'hidden'});
  const confirm = page.getByRole('checkbox', {name: /确认重打以上 3 单/});
  await confirm.waitFor();
  for (const order of [first, middle, last]) await page.locator('.print-risks').getByText(new RegExp(order.orderNo)).waitFor();
  assert.ok(await print.isDisabled());
  await confirm.check();
  loseResponse = true;
  await print.click();
  await button('重试原请求').click();
  await dialog.waitFor();
  assert.equal(prints, 1);
  assert.ok(writes[2]!.key);
  assert.equal(writes[2]!.key, writes[3]!.key);
  assert.equal(writes[2]!.body, writes[3]!.body);
  assert.equal(writes[3]!.replayed, 'true');
  assert.deepEqual(parseSchema('PrintBatchInput', JSON.parse(writes[3]!.body)).items.map(item => item.reprintConfirmed), [true, true, true]);
  assert.deepEqual((await Promise.all(ids.map(jobs))).map(list => list.length), [2, 2, 2]);
  await button('暂不确认').last().click();
  await dialog.waitFor({state: 'hidden'});

  await open([last.id]);
  await page.getByLabel('订单版本').selectOption(last.revisionId);
  await page.getByText(/历史订单版本/).waitFor();
  await page.getByRole('checkbox').check();
  await print.click();
  await dialog.waitFor();
  const single = parseSchema('PrintJobInput', JSON.parse(writes[4]!.body));
  assert.equal(single.expectedVersion, (await read(last.id)).version);
  assert.equal(single.orderRevisionId, last.revisionId);
  assert.equal(single.reprintConfirmed, true);
  assert.equal(prints, 2);
  await button('取消出纸').click();
  await dialog.waitFor({state: 'hidden'});
  await page.getByText('最近一次 · 已取消').waitFor();
  await button('预览此版本').first().click();
  await page.getByText(/历史订单版本/).waitFor();
  assert.equal(prints, 2);

  const worker = {loginName: 'preview-worker', password: randomUUID()};
  await call('/users', {...worker, role: 'employee'});
  cookie = '';
  csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
  session = parseSchema('Session', await call('/auth/login', worker));
  csrf = session.csrfToken;
  assert.equal(session.user!.role, 'employee');
  employee = true;
  await page.setViewportSize({width: 390, height: 840});
  await open();
  await confirm.waitFor();
  assert.equal(await button('模板配置').count(), 0);
  assert.equal(management, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.ok(await sheets.first().evaluate(el => el.getBoundingClientRect().right <= window.innerWidth));
  const mobilePdf = await page.pdf({preferCSSPageSize: true});
  const mobileInfo = execFileSync('pdfinfo', ['-'], {input: mobilePdf, encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}});
  assert.equal(Number(mobileInfo.match(/Pages:\s+(\d+)/)?.[1]), 4);
  assert.equal(mobileInfo.match(/Page size:.+/)?.[0], info.match(/Page size:.+/)?.[0]);
  await capture('mobile');
  await button('原始大小').click();
  assert.ok(await sheets.first().evaluate(el => el.getBoundingClientRect().right > window.innerWidth));
  await button('适应宽度').click();
  assert.equal(writes.length, 5);
  await confirm.check();
  await print.click();
  await dialog.waitFor();
  assert.equal(prints, 3);
  assert.equal(writes.length, 6);
  assert.equal(management, 0);
  await button('暂不确认').last().click();
  await dialog.waitFor({state: 'hidden'});
  await open([first.id]);
  await page.getByRole('checkbox').check();
  loseResponse = true;
  await print.click();
  await button('重试原请求').click();
  await dialog.waitFor();
  assert.equal(prints, 3);
  assert.equal(writes[6]!.key, writes[7]!.key);
  assert.equal(writes[6]!.body, writes[7]!.body);
  assert.equal(writes[7]!.replayed, 'true');
  assert.equal(management, 0);

  await t.test('20 单中仅两单已出纸，返回不建任务，确认后一次调起并绑定全部版本', async () => {
    await page.goto('about:blank');
    employee = false;
    cookie = '';
    csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
    session = parseSchema('Session', await call('/auth/login', f.admin));
    csrf = session.csrfToken;
    await page.setViewportSize({width: 1300, height: 840});
    const orders = [];
    for (let i = 0; i < 18; i++) orders.push(await createOrder(1));
    // 首单与末单已在三单批次确认，末单使用改后的版本。
    orders.splice(3, 0, await read(first.id));
    orders.splice(16, 0, await read(last.id));
    const orderIds = orders.map(order => order.id);
    const history = () => Promise.all(orderIds.map(jobs));
    const before = await history(), previousWrites = writes.length, previousPrints = prints;
    const reprints = before.map(list => list.some(job => job.status === 'user_confirmed'));
    assert.deepEqual(orderIds.filter((_, i) => reprints[i]), [first.id, last.id]);

    const consent = page.getByRole('checkbox', {name: '确认重打以上 2 单'});
    await open(orderIds);
    await consent.waitFor();
    assert.deepEqual(await page.locator('.print-risks > div').allTextContents(),
      [first, last].map(order => order.orderNo + ' · 累计 1 次'));
    assert.ok(await print.isDisabled());
    await button('返回单据').click();
    await page.getByText('已返回').waitFor();
    assert.equal(writes.length, previousWrites);
    assert.equal(prints, previousPrints);
    assert.deepEqual(await history(), before);

    await open(orderIds);
    await consent.check();
    await print.click();
    await dialog.waitFor();
    assert.equal(prints, previousPrints + 1);
    assert.equal(writes.length, previousWrites + 1);
    const input = parseSchema('PrintBatchInput', JSON.parse(writes.at(-1)!.body));
    assert.equal(input.templateVersionId, tpl.currentTemplateVersionId);
    assert.deepEqual(input.items, orders.map((order, i) => ({
      orderId: order.id, orderRevisionId: order.revisionId, reprintConfirmed: reprints[i],
    })));
    const created = (await history()).flatMap((list, i) => list.filter(job =>
      !before[i]!.some(previous => previous.id === job.id)));
    assert.equal(created.length, 20);
    assert.ok(created[0]!.batchId);
    for (const [i, job] of created.entries()) {
      assert.equal(job.batchId, created[0]!.batchId);
      assert.equal(job.batchPosition, i + 1);
      assert.equal(job.orderId, orders[i]!.id);
      assert.equal(job.orderRevisionId, orders[i]!.revisionId);
      assert.equal(job.templateVersionId, tpl.currentTemplateVersionId);
      assert.equal(job.status, 'requested');
    }
  });
});
