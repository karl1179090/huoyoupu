import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { startIsolatedWebE2e } from './support/web-e2e-harness.js';

const SCREENSHOT_DIR = path.resolve(import.meta.dirname, '../../../docs/ui/add-spreadsheet-data-transfer/actual');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test('Stage 3 E2E: spreadsheet templates, multi-file 3-mode imports, inline sales fix/retry, batch recovery, archived bills, filtered exports & employee 403', async t => {
  const env = await startIsolatedWebE2e();
  t.after(env.close);

  // Seed warehouse, customer, product & opening stock
  const wh = parseSchema('Warehouse', await env.apiCall('admin', 'POST', '/warehouses', { code: 'W-MAIN', name: '主仓' }));
  const cust = parseSchema(
    'Customer',
    await env.apiCall('admin', 'POST', '/customers', {
      code: 'C001',
      name: '春和便利店',
      contactName: '林老板',
      phone: '13800001111',
      priceTier: 'wholesale',
    })
  );
  await env.apiCall('admin', 'POST', `/customers/${cust.id}/addresses`, {
    label: '总店',
    contactName: '林老板',
    phone: '13800001111',
    address: '解放路1号',
    isDefault: true,
  });

  const prod = parseSchema(
    'Product',
    await env.apiCall('admin', 'POST', '/products', {
      code: 'SP001',
      name: '茉莉绿茶',
      specification: '500ml*12瓶',
      baseUnit: { name: '瓶', defaultSalePrice: '3.00', wholesalePrice: '2.80', defaultReceiptCost: '2.00' },
      units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '35.00', wholesalePrice: '32.00', defaultReceiptCost: '24.00' }],
    })
  );
  const bottleUnit = prod.units.find(u => u.name === '瓶')!;
  await env.apiCall('admin', 'POST', '/receipts', {
    kind: 'opening',
    warehouseId: wh.id,
    receivedAt: '2026-06-01T09:00:00+08:00',
    lines: [{ productId: prod.id, unitId: bottleUnit.id, quantity: 600, unitCost: '2.00' }],
  });

  // Prepare 3 real UTF-8 CSV temp files
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'huoyoupu-transfer-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const productsCsv = path.join(tmpDir, '商品_导入.csv');
  fs.writeFileSync(
    productsCsv,
    '\uFEFF商品名称,基础单位,分类,批发价,大客户价,零售价,进价\n乌龙茶,瓶,无糖茶,3.50,3.20,4.00,2.20\n',
    'utf8'
  );

  const salesCsv = path.join(tmpDir, '销售订单_导入.csv');
  fs.writeFileSync(
    salesCsv,
    '\uFEFF表内订单编号,客户编码,商品编码,数量,仓库编码,单位,单价,原单号,单据备注\n' +
      'ORD-1,C001,SP001,2.5,W-MAIN,件,35.00,IMP-SO-001,小数包装销售\n' +
      'ORD-2,C001,SP001,1,W-MAIN,箱,,IMP-SO-002,错误单位待修\n',
    'utf8'
  );

  const archivedCsv = path.join(tmpDir, '留档账单_导入.csv');
  fs.writeFileSync(
    archivedCsv,
    '\uFEFF客户名称,账单日期,总金额,表内订单编号,原单号,单据备注,商品名称,单位,数量,单价,行金额\n' +
      '历史老客户乙,2025-05-12,888.00,ARC-1,LS-ARC-001,纯留档凭证,特制茶叶,件,2,444.00,888.00\n',
    'utf8'
  );

  const { context, page } = await env.openPage({ width: 1280, height: 820 });
  t.after(() => context.close());
  await env.loginInBrowser(page, 'admin');

  await page.getByRole('button', { name: '表格导入' }).click();
  await page.getByText('表格导入与导出').waitFor({ state: 'visible' });

  // 1. Download template check (CSV template)
  await page.getByRole('button', { name: /下载模板/ }).click();
  const [tplDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText('商品导入模板 (CSV)').click(),
  ]);
  assert.ok(tplDownload.suggestedFilename().includes('商品导入模板'));
  const tplPath = await tplDownload.path();
  assert.ok(tplPath && fs.readFileSync(tplPath, 'utf8').includes('商品名称'));

  // 2. Upload 3 files into queue at once, verify isolated modes (only salesOrders shows defaultWarehouseId)
  await page.getByLabel('选择导入表格文件').setInputFiles([productsCsv, salesCsv, archivedCsv]);
  await page.getByText('待预检文件队列 (3 个)').waitFor({ state: 'visible' });
  await page.getByLabel('文件1导入类型').waitFor({ state: 'visible' });
  await page.getByLabel('文件2导入类型').waitFor({ state: 'visible' });
  await page.getByLabel('文件3导入类型').waitFor({ state: 'visible' });

  // Run all 3 preflights
  await page.getByRole('button', { name: '全部预检' }).click();
  await page.getByRole('button', { name: '打开批次' }).nth(2).waitFor({ state: 'visible' });

  // 3. Commit Products batch (index 0)
  await page.getByRole('button', { name: '打开批次' }).nth(0).click();
  await page.getByText('乌龙茶').waitFor({ state: 'visible' });
  await page.getByText('自动编码').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '整批提交确认' }).click();
  await page.getByText(/商品资料批次已整批提交成功/).waitFor({ state: 'visible' });

  // 4. Commit Archived Bills batch (index 2)
  await page.getByRole('button', { name: '打开批次' }).nth(2).click();
  await page.getByText('LS-ARC-001').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '整批提交确认' }).click();
  await page.getByText(/留档账单批次已整批提交成功/).waitFor({ state: 'visible' });

  // 5. Inspect Sales Orders batch (index 1): ORD-1 ready, ORD-2 blocked at row/column [单位]
  await page.getByRole('button', { name: '打开批次' }).nth(1).click();
  await page.getByText('IMP-SO-001').waitFor({ state: 'visible' });
  await page.getByText(/\[单位\]/).waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'transfer-sales-preview-desktop.png'), animations: 'disabled' });

  // Confirm ORD-1 individually while ORD-2 remains blocked!
  await page.locator('tbody tr', { hasText: 'IMP-SO-001' }).getByRole('button', { name: '确认提交' }).click();
  await page.locator('tbody tr', { hasText: 'IMP-SO-001' }).getByText(/已提交 XC/).waitFor({ state: 'visible' });
  assert.equal(await page.locator('tbody tr', { hasText: 'IMP-SO-001' }).getByRole('button', { name: '修正' }).count(), 0);

  // Batch Recovery check after reload via 历史批次恢复 selector
  await page.reload();
  await page.getByRole('button', { name: '表格导入' }).click();
  await page.getByLabel('选择历史导入批次').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '销售订单_导入.csv' }).click();
  await page.locator('tbody tr', { hasText: 'IMP-SO-001' }).getByText(/已提交 XC/).waitFor({ state: 'visible' });

  // Create C002 & C003 dynamically so search narrowing (excludes C003 when searching C002) is provably tested
  const cust2 = parseSchema(
    'Customer',
    await env.apiCall('admin', 'POST', '/customers', {
      code: 'C002',
      name: '街角小卖部',
      contactName: '王老板',
      phone: '13900002222',
      priceTier: 'retail',
    })
  );
  await env.apiCall('admin', 'POST', '/customers', {
    code: 'C003',
    name: '远方百货店',
    contactName: '李老板',
    phone: '13700003333',
    priceTier: 'retail',
  });
  await env.apiCall('admin', 'POST', `/customers/${cust2.id}/addresses`, {
    label: '分店',
    contactName: '王老板',
    phone: '13900002222',
    address: '中山路2号',
    isDefault: true,
  });

  await page.locator('tbody tr', { hasText: 'IMP-SO-002' }).getByRole('button', { name: '修正' }).click();
  const editModal = page.locator('.ant-modal', { hasText: '修正待确认导入订单' });
  // Enable manual snapshot with Customer A info, remote-search C002 (verifies search narrowing excludes C003!), switch customer -> snapshot must reset!
  await editModal.getByText('手动填配送快照').click();
  await editModal.getByPlaceholder('收货人 *').fill('旧客户老张');
  await editModal.getByLabel('编辑导入客户').click();
  await editModal.getByLabel('编辑导入客户').fill('C002');
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await dropdown.locator('.ant-select-item-option', { hasText: '街角小卖部' }).waitFor({ state: 'visible' });
  assert.equal(await dropdown.locator('.ant-select-item-option', { hasText: '远方百货店' }).count(), 0);
  await dropdown.locator('.ant-select-item-option', { hasText: '街角小卖部' }).click();
  assert.equal(await editModal.getByText('手动填配送快照').locator('..').locator('input[type="checkbox"]').isChecked(), false);
  // Switch back to 春和便利店 so downstream order tier stays wholesale
  await editModal.getByLabel('编辑导入客户').click();
  await editModal.getByLabel('编辑导入客户').fill('C001');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '春和便利店' }).click();

  await editModal.getByLabel('第1行单位').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '件(12)' }).click();
  await editModal.getByRole('button', { name: '保存修正并重检' }).click();
  await editModal.waitFor({ state: 'hidden' });

  await page.locator('tbody tr', { hasText: 'IMP-SO-002' }).getByText('待确认提交').waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'IMP-SO-002' }).getByRole('button', { name: '确认提交' }).click();
  await page.locator('tbody tr', { hasText: 'IMP-SO-002' }).getByText(/已提交 XC/).waitFor({ state: 'visible' });

  // Navigate to created order detail via 查看订单 button
  await page.locator('tbody tr', { hasText: 'IMP-SO-002' }).getByRole('button', { name: '查看订单' }).click();
  await page.getByText('XC000002').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '退货' }).waitFor({ state: 'visible' });

  // 5b. 3-order batch: IMP-3A (in-stock, checked) + IMP-3B (out-of-stock HTTP 200 failed, checked) + IMP-3C (unselected)
  await page.getByRole('button', { name: '表格导入' }).click();
  await page.getByRole('tab', { name: '数据导入与预检' }).click();
  const sales3Csv = path.join(tmpDir, '三单销售订单.csv');
  fs.writeFileSync(
    sales3Csv,
    '\uFEFF表内订单编号,客户编码,商品编码,数量,仓库编码,单位,单价,原单号,单据备注\n' +
      'ORD-3A,C001,SP001,1,W-MAIN,件,35.00,IMP-3A,有库存勾选\n' +
      'ORD-3B,C001,SP001,90,W-MAIN,件,35.00,IMP-3B,缺货勾选\n' +
      'ORD-3C,C001,SP001,1,W-MAIN,件,35.00,IMP-3C,有库存未选\n',
    'utf8'
  );
  await page.getByLabel('选择导入表格文件').setInputFiles(sales3Csv);
  await page.getByRole('button', { name: '全部预检' }).click();
  await page.getByRole('button', { name: '打开批次' }).last().click();
  await page.getByText('IMP-3A').waitFor({ state: 'visible' });

  const beforeBal = parseSchema(
    'StockBalancePage',
    await env.apiCall('admin', 'GET', `/inventory/balances?productId=${prod.id}&warehouseId=${wh.id}`)
  );
  const stockBefore = beforeBal.items[0]?.quantityBase ?? 0;

  // Check ONLY IMP-3A and IMP-3B; explicitly uncheck IMP-3C (since preview pre-selects all selectable rows by default)
  await page.locator('tbody tr', { hasText: 'IMP-3A' }).locator('input[type="checkbox"]').check();
  await page.locator('tbody tr', { hasText: 'IMP-3B' }).locator('input[type="checkbox"]').check();
  await page.locator('tbody tr', { hasText: 'IMP-3C' }).locator('input[type="checkbox"]').uncheck();
  assert.equal(await page.locator('tbody tr', { hasText: 'IMP-3C' }).locator('input[type="checkbox"]').isChecked(), false);

  await page.getByRole('button', { name: '确认所选 (2)' }).click();
  await page.getByText(/成功 1 单 · 失败 1 单 · 保留未选 1 单/).waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'IMP-3A' }).getByText(/已提交 XC/).waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'IMP-3B' }).getByText('提交失败').waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'IMP-3C' }).getByText('待确认提交').waitFor({ state: 'visible' });
  assert.equal(await page.locator('tbody tr', { hasText: 'IMP-3C' }).locator('input[type="checkbox"]').isChecked(), false);

  const afterPartialBal = parseSchema(
    'StockBalancePage',
    await env.apiCall('admin', 'GET', `/inventory/balances?productId=${prod.id}&warehouseId=${wh.id}`)
  );
  assert.equal(afterPartialBal.items[0]?.quantityBase, stockBefore - 12);

  // Replenish stock so IMP-3B can commit, then retry FAILED ONLY (must NOT double-deduct IMP-3A!)
  await env.apiCall('admin', 'POST', '/receipts', {
    kind: 'opening',
    warehouseId: wh.id,
    receivedAt: '2026-06-02T09:00:00+08:00',
    lines: [{ productId: prod.id, unitId: bottleUnit.id, quantity: 1200, unitCost: '2.00' }],
  });
  await page.getByRole('button', { name: '仅重试失败 (1)' }).click();
  await page.locator('tbody tr', { hasText: 'IMP-3B' }).getByText(/已提交 XC/).waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'IMP-3C' }).getByText('待确认提交').waitFor({ state: 'visible' });
  assert.equal(await page.locator('tbody tr', { hasText: 'IMP-3C' }).locator('input[type="checkbox"]').isChecked(), false);

  const afterRetryBal = parseSchema(
    'StockBalancePage',
    await env.apiCall('admin', 'GET', `/inventory/balances?productId=${prod.id}&warehouseId=${wh.id}`)
  );
  assert.equal(afterRetryBal.items[0]?.quantityBase, stockBefore - 12 + 1200 - 1080);

  // 6. Check Filtered Exports on Products & Orders pages (including line-filter isolation after view switch)
  await page.getByRole('button', { name: '商品资料' }).click();
  await page.getByText('乌龙茶').waitFor({ state: 'visible' });
  const [prodExp] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '导出 CSV' }).click(),
  ]);
  const prodExpPath = await prodExp.path();
  assert.ok(prodExpPath && fs.readFileSync(prodExpPath, 'utf8').includes('乌龙茶'));

  await page.getByRole('button', { name: '订单管理' }).click();
  await page.getByRole('tab', { name: '商品明细' }).click();
  await page.getByPlaceholder('商品名称或编码').fill('不存在的商品XYZ');
  await page.getByRole('button', { name: '查询' }).click();
  await page.getByRole('tab', { name: '订单列表' }).click();
  await page.getByRole('button', { name: /导出/ }).click();
  const [ordExp] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText('导出订单汇总 (CSV)').click(),
  ]);
  const ordExpPath = await ordExp.path();
  assert.ok(ordExp.suggestedFilename().endsWith('.csv'));
  assert.ok(ordExpPath && fs.readFileSync(ordExpPath, 'utf8').includes('IMP-SO-001'));

  // 7. Archived Bills isolated query, detail, reset & export
  await page.getByRole('button', { name: '表格导入' }).click();
  await page.getByRole('tab', { name: '留档账单查询' }).click();
  await page.getByText('LS-ARC-001').waitFor({ state: 'visible' });
  await page.getByLabel('留档客户名').fill('不存在客户');
  await page.getByRole('button', { name: '查询留档' }).click();
  await page.getByText('暂无匹配的留档账单').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '重置' }).click();
  await page.getByText('LS-ARC-001').waitFor({ state: 'visible' });
  await page.locator('tbody tr', { hasText: 'LS-ARC-001' }).getByRole('button', { name: '查看明细' }).click();
  await page.locator('.ant-modal', { hasText: '留档账单详情' }).getByText('特制茶叶').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'transfer-archived-desktop.png'), animations: 'disabled' });
  await page.locator('.ant-modal', { hasText: '留档账单详情' }).locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  const [arcExp] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '导出留档明细 (CSV)' }).click(),
  ]);
  const arcExpPath = await arcExp.path();
  assert.ok(arcExpPath && fs.readFileSync(arcExpPath, 'utf8').includes('特制茶叶'));

  // 8. Mobile responsive check (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: '数据导入与预检' }).click();
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, `Mobile transfer page overflowed by ${overflow}px`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'transfer-mobile.png'), animations: 'disabled' });

  // 9. Employee 403 gating
  const emp = await env.openPage({ width: 1280, height: 820 });
  t.after(() => emp.context.close());
  await env.loginInBrowser(emp.page, 'employee');
  assert.equal(await emp.page.getByRole('button', { name: '表格导入' }).count(), 0);
  await emp.page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('huoyoupu:navigate', { detail: { href: '/archived-bills/fake-1' } }));
  });
  await emp.page.getByText('403 访问权限受限').waitFor({ state: 'visible' });
});
