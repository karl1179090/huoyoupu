import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';
import { prepareReturn, previewReturn } from '../src/pages/sales/components/orderReturnLogic.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('订单操作：同品分仓、取消、超退、原请求重放、退货记录、编辑和作废', async t => {
  const fixture = await createComparisonReportFixture({ frontendOrigin, timers: t.mock.timers });
  t.after(fixture.close);
  let cookie = '', csrf = '';
  async function call(path: string, body?: object): Promise<unknown> {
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
  const { product, warehouse, customers } = fixture;
  const second = parseSchema('Warehouse', await call('/warehouses', { code: 'W2', name: '乙仓' }));
  const sku = { productId: product.id, unitId: product.baseUnitId };
  await call('/receipts', { kind: 'opening', warehouseId: second.id, receivedAt: new Date().toISOString(),
    lines: [{ ...sku, quantity: 10, unitCost: '1' }] });
  const draft = parseSchema('OrderAdmin', await call('/orders', {
    customerId: customers.new.id, discountAmount: '0.00', roundOffAmount: '0.00',
    lines: [warehouse, second].map((w, i) => ({ clientLineId: randomUUID(), ...sku, warehouseId: w.id,
      quantity: i ? 3 : 5, unitPrice: i ? '3.333333' : '18', allocationMode: 'auto' })),
  }));
  const path = '/orders/' + draft.id;
  const initial = parseSchema('OrderAdmin', await call(path + '/confirm', { expectedVersion: draft.version }));
  const first = initial.lines.find(l => l.warehouseId === warehouse.id)!;
  const other = initial.lines.find(l => l.warehouseId === second.id)!;
  const one = previewReturn({ ...other, returnedQuantityBase: 1, returnedNetAmount: '3.33' }, { quantity: '1' });
  assert.equal(one.value, 334n);
  assert.equal(previewReturn({ ...other, returnableQuantityBase: 0 }, { quantity: '1' }).input, undefined);
  for (const quantity of ['-1', '0', '1.5', '2e1', '9007199254740992', '4']) {
    assert.equal(prepareReturn(initial.lines, { [other.id]: { quantity }, [first.id]: { quantity: '1' } }).valid, false);
  }
  const stock = async () => parseSchema('StockBalancePage', await call('/inventory/balances')).items;
  const baseline = await stock();
  async function verifyTotals(total: string, returned: string, outstanding: string) {
    const query = '?page=1&orderNo=' + draft.orderNo;
    const orders = parseSchema('OrderPageAdmin', await call('/orders' + query));
    const lines = parseSchema('OrderLinePageAdmin', await call('/order-lines' + query));
    assert.equal(orders.total, 1);
    assert.equal(orders.totals?.totalAmount, total);
    assert.equal(orders.totals?.returnAmount, returned);
    assert.equal(orders.totals?.outstandingAmount, outstanding);
    assert.deepEqual(lines.totals, { totalAmount: total, returnAmount: returned });
  }
  await verifyTotals('100.00', '0.00', '100.00');
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({ executablePath: edge, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  const writes: { key: string | undefined; body: string | null; status: number; replayed?: string }[] = [];
  let employee = false, loseResponse = false;
  await page.addInitScript(order => Object.assign(window, { initialOrder: order }), initial);
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'text/javascript', body: "import '/test/order-actions-harness.tsx'",
  }));
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/session')) return route.fulfill({
      json: employee ? { ...session, user: { ...session.user, role: 'employee' } } : session,
    });
    const response = await route.fetch({ url: fixture.apiOrigin + url.pathname + url.search, headers: { ...req.headers(), cookie } });
    if (req.method() !== 'GET' && !url.pathname.endsWith('/quote')) {
      writes.push({ key: req.headers()['idempotency-key'], body: req.postData(),
        status: response.status(), replayed: response.headers()['idempotency-replayed'] });
      if (loseResponse) { loseResponse = false; return route.abort(); }
    }
    return route.fulfill({ response });
  });
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
  const capture = async (name: string) => {
    const modal = page.getByRole('dialog');
    await modal.waitFor({ state: 'visible' });
    await modal.evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => undefined)));
    });
    assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (process.env.HYP_UI_EVIDENCE) await page.screenshot({
      path: process.env.HYP_UI_EVIDENCE + '/order-actions-' + name + '.png', animations: 'disabled',
    });
  };
  await page.goto(frontendOrigin);
  await page.getByText(/admin ·/).waitFor();
  await button('编辑').click();
  await button(/取消并返回/).click();
  await button('退货').click();
  const reason = page.getByPlaceholder('请填写退货原因');
  const confirm = button('确认办理退货');
  await reason.fill('运输破损');
  const qty = page.getByLabel(/隔离仓 本次退货量/);
  await qty.fill('1.5');
  assert.ok(await confirm.isDisabled());
  await qty.fill('5');
  await page.getByLabel(/乙仓 本次退货量/).fill('1');
  await capture('desktop');
  await button(/取\s*消/).click();
  assert.equal(writes.length, 0);
  await button('退货').click();
  assert.equal(await reason.inputValue(), '');
  await reason.fill('运输破损');
  await qty.fill('5');
  await call(path + '/returns', { expectedVersion: initial.version, reason: '先退两瓶',
    lines: [{ lineId: first.id, quantityBase: 2 }] });
  await confirm.click();
  await page.getByText('原行已变化，请刷新核对').waitFor();
  assert.equal(writes[0]?.status, 422);
  await button('关闭并刷新').click();
  await page.getByText('退货原因 · 先退两瓶').waitFor();
  await page.setViewportSize({ width: 375, height: 740 });
  await button('退货').click();
  assert.equal(await page.getByPlaceholder('最多3').count(), 2);
  await qty.fill('1');
  await reason.fill('运输破损');
  await page.getByText(/本次退货合计 ¥18.00/).waitFor();
  await capture('mobile');
  loseResponse = true;
  await confirm.click();
  await button('重试原请求').waitFor();
  assert.ok(await qty.isDisabled());
  await button('重试原请求').click();
  await page.getByText('退货原因 · 运输破损').waitFor();
  assert.ok(writes[1]?.key);
  assert.equal(writes[1].key, writes[2]?.key);
  assert.equal(writes[1].body, writes[2]?.body);
  assert.equal(writes[2]?.replayed, 'true');
  assert.deepEqual(await stock(), baseline);
  const after = parseSchema('OrderAdmin', await call(path));
  assert.equal(after.totalAmount, '100.00');
  assert.equal(after.returnAmount, '54.00');
  assert.equal(after.lines.find(l => l.id === first.id)?.returnableQuantityBase, 2);
  assert.equal(after.lines.find(l => l.id === other.id)?.returnableQuantityBase, 3);
  assert.equal(parseSchema('OrderSettlementDetail', await call(path + '/settlement')).summary.outstandingAmount, '46.00');
  await verifyTotals('100.00', '54.00', '46.00');
  const returns = parseSchema('ReturnPage', await call(path + '/returns')).items;
  assert.equal(returns.length, 2);
  assert.ok(returns.every(item => item.refundedAmount === '0.00' && item.lines.every(l => !l.restockedQuantityBase)));
  await button('办理返库').first().click();
  await page.getByText('已选择返库').waitFor();
  await page.setViewportSize({ width: 1280, height: 820 });
  await button('编辑').click();
  await page.getByPlaceholder(/客户追加订单/).fill('核对版本');
  loseResponse = true;
  await button(/确认更正并重新记账/).click();
  await button('重试原请求').click();
  await page.getByText(new RegExp('· confirmed · v' + (after.version + 1))).waitFor();
  assert.equal(writes[3]?.status, 201);
  assert.equal(writes[3]?.key, writes[4]?.key);
  assert.equal(writes[3]?.body, writes[4]?.body);
  assert.equal(writes[4]?.replayed, 'true');
  assert.equal(parseSchema('OrderAdmin', await call(path)).revisionNo, initial.revisionNo + 1);
  await button('作废').click();
  assert.ok(await button('确认作废').isDisabled());
  await page.getByPlaceholder('请输入作废原因...').fill('取消作废');
  await button(/取\s*消/).click();
  assert.equal(writes.length, 5);
  await button('作废').click();
  await page.getByPlaceholder('请输入作废原因...').fill('虚构订单作废');
  await capture('void');
  loseResponse = true;
  await button('确认作废').click();
  await button('重试原请求').click();
  await page.getByText(/· voided ·/).waitFor();
  assert.equal(await button('办理返库').count(), 0);
  assert.equal(writes[5]?.key, writes[6]?.key);
  assert.equal(writes[5]?.body, writes[6]?.body);
  assert.equal(writes[6]?.replayed, 'true');
  await verifyTotals('0.00', '0.00', '0.00');
  employee = true;
  await page.reload();
  await page.getByText(/employee ·/).waitFor();
  await button('退货').click();
  await button('作废').click();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(writes.length, 7);
});
