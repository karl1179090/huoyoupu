import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { parseSchema } from '@huoyoupu/contracts';
import { createComparisonReportFixture } from '../../api/test/support/comparison-report-fixture.js';
import { getDefaultPrintConfig, getDispatchConfig, NEEDLE_PRINTER_PAPER_PRESET } from '../src/pages/printing/printConfigLogic.js';

const frontendOrigin = process.env.HYP_BASE_URL ?? 'http://localhost:5173';

test('打印设置在隔离库中创建、编辑、取消、保存、回看历史和切换三个旧纸型', async t => {
  const fixture = await createComparisonReportFixture({frontendOrigin, timers: t.mock.timers});
  t.after(fixture.close);
  let cookie = '', csrf = '';
  async function call(path: string, body?: object) {
    const response = await fetch(fixture.apiOrigin + '/api/v1' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: {origin: frontendOrigin, cookie, 'x-csrf-token': csrf,
        ...(body && {'content-type': 'application/json', 'idempotency-key': randomUUID()})},
    });
    assert.ok(response.ok, path + ' ' + response.status);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response.json();
  }
  csrf = parseSchema('Session', await call('/auth/session')).csrfToken;
  const session = parseSchema('Session', await call('/auth/login', fixture.admin));
  csrf = session.csrfToken;
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({executablePath: edge, headless: true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 1260, height: 940}});
  page.setDefaultTimeout(6000);
  let employee = false, employeeRequests = 0;
  const writes: string[] = [];
  const keys: string[] = [];
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'text/javascript', body: "import '/test/print-config-editor-harness.tsx'",
  }));
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/session')) {
      return route.fulfill({json: employee ? {...session, user: {...session.user, role: 'employee'}} : session});
    }
    if (employee) {employeeRequests++; return route.abort();}
    const response = await route.fetch({url: fixture.apiOrigin + url.pathname + url.search, headers: {...req.headers(), cookie}});
    if (req.method() !== 'GET') {
      writes.push(url.pathname);
      keys.push(req.headers()['idempotency-key']!);
      if (writes.length === 2) return route.abort(); // committed, response lost
    }
    await route.fulfill({response});
  });
  const shot = async (name: string) => {
    if (process.env.HYP_UI_EVIDENCE) await page.screenshot({
      path: process.env.HYP_UI_EVIDENCE + '/config-' + name + '.png', animations: 'disabled',
    });
  };
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const input = (name: string) => page.getByLabel(name, {exact: true});
  const choose = async (name: string, text: string) => {
    await input(name).click();
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').filter({hasText: text}).first().click();
  };
  const button = (name: string) => page.getByRole('button', {name, exact: true});
  const paper = page.locator('.printable-sheet').first();
  const title = paper.locator('.paper-title');
  const headers = paper.locator('th');
  await page.goto(frontendOrigin);
  await input('新模板名称').fill('短幅出货单');
  await paper.waitFor();
  assert.equal(await headers.count(), 9);
  assert.match(await title.innerText(), /东街商行 出货单/);
  assert.equal(await page.locator('#dynamic-order-print-page-style').count(), 0);
  await button('创建模板').click();
  await page.getByText(/已创建模板/).waitFor();
  const templateList = async () => parseSchema('TemplatePage', await call('/print-templates')).items;
  const initial = (await templateList())[0]!;
  assert.equal(initial.isDefault, false);
  assert.deepEqual(initial.config, getDispatchConfig());
  await shot('desktop');
  await input('商品名称列宽').fill('98');
  await page.getByText(/超出可打印宽度/).waitFor();
  assert.equal(await paper.locator('col').nth(2).evaluate(el => el.style.width), '98mm');
  assert.ok(await button('保存为新版本').isDisabled());
  await input('字号').fill('38');
  await page.getByText(/字号必须/).waitFor();
  await button('取消').click();
  assert.equal(await input('字号').inputValue(), '10');
  assert.equal(await input('商品名称列宽').inputValue(), '60');
  assert.equal(writes.length, 1);
  await input('商品名称列宽').fill('56');
  await input('最小行高').fill('7');
  await input('下边距').fill('3');
  await input('字号').fill('9');
  await button('上移商品名称').click();
  assert.equal((await headers.allTextContents())[1], '商品名称');
  assert.equal(await paper.evaluate(el => el.style.paddingBottom), '3mm');
  assert.equal(await paper.evaluate(el => el.style.fontSize), '9pt');
  assert.equal(await paper.locator('.print-cell-long-text').first().evaluate(el => el.style.minHeight), '7mm');
  await page.getByRole('checkbox', {name: '客户电话'}).uncheck();
  assert.doesNotMatch(await paper.innerText(), /138\*+/);
  await page.getByRole('checkbox', {name: '配送电话'}).check();
  assert.match(await paper.innerText(), /137\*+/);
  await page.setViewportSize({width: 375, height: 800});
  await shot('mobile');
  await page.getByRole('tab', {name: '实时预览'}).click();
  await paper.waitFor();
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 375);
  await shot('mobile-preview');
  await page.getByRole('tab', {name: '参数设置'}).click();
  assert.equal(await input('商品名称列宽').inputValue(), '56');

  await button('保存为新版本').click();
  await page.getByText(/保存结果尚未确认/).waitFor();
  await button('保存为新版本').click();
  await page.getByText(/新版本已成功/).waitFor();
  assert.ok(keys[1] && keys[1] === keys[2]);
  const saved = (await templateList())[0]!;
  assert.equal(saved.currentTemplateVersionNo, 2);
  assert.equal(saved.isDefault, false);
  assert.equal(saved.config.columns[1]?.widthMm, 56);
  assert.equal(saved.config.minRowHeightMm, 7);
  assert.equal(saved.config.fontSizePt, 9);
  assert.equal(saved.config.paper.marginsMm?.bottom, 3);
  assert.ok(saved.config.headerFields.includes('phone'));
  await page.setViewportSize({width: 1180, height: 800});
  await choose('模板版本', '历史 v1');
  assert.equal(await input('商品名称列宽').inputValue(), '60');
  await button('取消').click();
  assert.equal(await input('商品名称列宽').inputValue(), '56');
  await page.getByText('模板名称、启用与默认设置').click();
  await page.getByRole('checkbox', {name: '默认模板'}).check();
  await button('保存属性').click();
  await page.getByText('模板基本信息已更新').waitFor();
  const base = getDefaultPrintConfig();
  for (const [name, size, width] of [
    ['原 A4', base.paper, '210mm'],
    ['原 A5', {...base.paper, size: 'A5', orientation: 'landscape'}, '210mm'],
    ['原针式纸', NEEDLE_PRINTER_PAPER_PRESET.paper, '241mm'],
  ] as const) {
    await call('/print-templates', {name, config: {...base, paper: size}});
    await button('重新加载模板').click();
    await choose('打印模板', name);
    await title.filter({hasText: '销售商品配送单'}).waitFor();
    assert.equal(await paper.evaluate(el => el.style.width), width);
    assert.equal(await input('统一边距').inputValue(), String(size.marginMm));
  }
  await choose('纸型或预设', '出货单预设');
  await title.filter({hasText: '出货单'}).waitFor();
  assert.equal(await paper.evaluate(el => el.style.width), '240mm');
  await button('保存为新版本').click();
  await page.getByText(/新版本已成功/).waitFor();
  const all = await templateList();
  assert.deepEqual(all.filter(item => item.isDefault).map(item => item.id), [initial.id]);
  assert.equal(all.find(item => item.id === initial.id)?.currentTemplateVersionNo, 2);
  assert.deepEqual(all.find(item => item.name === '原针式纸')?.config, getDispatchConfig());
  await page.getByText('模板名称、启用与默认设置').click();
  await page.getByRole('checkbox', {name: '启用'}).uncheck();
  await input('模板名称').fill('停用的出货单');
  await button('保存属性').click();
  await page.getByText('模板基本信息已更新').waitFor();
  assert.equal((await templateList()).find(item => item.name === '停用的出货单')?.active, false);
  assert.equal((await templateList()).find(item => item.id === initial.id)?.isDefault, true);
  assert.deepEqual(pageErrors, []);
  employee = true;
  await page.reload();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('.ptm').count(), 0);
  assert.equal(employeeRequests, 0);
});
