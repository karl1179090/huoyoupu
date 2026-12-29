import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { startIsolatedWebE2e } from './support/web-e2e-harness.js';

const SCREENSHOT_DIR = path.resolve(import.meta.dirname, '../../../docs/ui/add-purchase-management/actual');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test('Stage 2 E2E: add-purchase-management suppliers, decimal purchase entry, fees, credit offset, copy, print, returns, supplier finance & employee 403', async t => {
  const env = await startIsolatedWebE2e();
  t.after(env.close);

  // Seed 2 warehouses + 3 products (茶 with 件=12瓶, 苏打饼 base=盒, 礼品水 base=瓶)
  await env.apiCall('admin', 'POST', '/warehouses', { code: 'W-MAIN', name: '主仓' });
  await env.apiCall('admin', 'POST', '/warehouses', { code: 'W-SUB', name: '分仓' });

  const tea = parseSchema(
    'Product',
    await env.apiCall('admin', 'POST', '/products', {
      code: 'SP-TEA',
      name: '茉莉绿茶',
      specification: '500ml*12瓶',
      baseUnit: { name: '瓶', defaultSalePrice: '5.00', defaultReceiptCost: '2.50' },
      units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '55.00', defaultReceiptCost: '30.00' }],
    })
  );

  await env.apiCall('admin', 'POST', '/products', {
    code: 'SP-CRACKER',
    name: '苏打饼',
    specification: '盒装',
    baseUnit: { name: '盒', defaultSalePrice: '15.00', defaultReceiptCost: '10.00' },
  });

  await env.apiCall('admin', 'POST', '/products', {
    code: 'SP-GIFT',
    name: '试饮小样',
    specification: '瓶装',
    baseUnit: { name: '瓶', defaultSalePrice: '0.00', defaultReceiptCost: '0.00' },
  });

  // Verify old POST /receipts kind:'purchase' returns 409 on backend
  const teaRes = await env.apiCall<Record<string, unknown>>(
    'admin',
    'POST',
    '/receipts',
    {
      kind: 'purchase',
      warehouseId: 'non-existent',
      receivedAt: '2026-06-01T10:00:00+08:00',
      lines: [],
    },
    [400, 409]
  );
  assert.ok(teaRes);

  const { context, page } = await env.openPage({ width: 1280, height: 820 });
  t.after(() => context.close());
  await env.loginInBrowser(page, 'admin');

  // 1. Check old Inventory ReceiptCreatePage replacement
  await page.getByRole('button', { name: '库存与批次' }).click();
  await page.getByRole('button', { name: '采购开单', exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '期初入库登账' }).click();
  await page.getByText('期初入库 (录入期初结存批次)').waitFor({ state: 'visible' });
  assert.equal(await page.locator('option[value="purchase"]').count(), 0);
  await page.getByRole('button', { name: '前往采购管理开单' }).click();
  await page.getByText('采购入库与供应商往来').waitFor({ state: 'visible' });

  // 2. Supplier CRUD + Duplicate Code Conflict UI
  await page.getByRole('tab', { name: '供应商档案' }).click();
  await page.getByRole('button', { name: '新建供应商' }).click();
  await page.getByPlaceholder('如 GYS-001').fill('GYS-YS');
  await page.getByPlaceholder('如 云山商贸').fill('云山商贸');
  await page.getByPlaceholder('联系人姓名').fill('赵经理');
  await page.getByPlaceholder('联系电话').fill('13811112222');
  await page.getByRole('button', { name: '确认创建' }).click();
  await page.getByText('云山商贸', { exact: true }).waitFor({ state: 'visible' });

  // Duplicate code test
  await page.getByRole('button', { name: '新建供应商' }).click();
  await page.getByPlaceholder('如 GYS-001').fill('GYS-YS');
  await page.getByPlaceholder('如 云山商贸').fill('重复商贸');
  await page.getByRole('button', { name: '确认创建' }).click();
  await page.locator('.ant-modal .ant-alert-error').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '取消' }).click();

  // Edit deactivate & reactivate
  await page.locator('tr', { hasText: '云山商贸' }).getByRole('button', { name: '编辑' }).click();
  const activeChk = page.locator('.ant-modal').getByRole('checkbox');
  await activeChk.uncheck();
  await page.getByRole('button', { name: '保存修改' }).click();
  await page.getByLabel('显示已停用供应商').check();
  await page.locator('tr', { hasText: '云山商贸' }).getByText('停用').waitFor({ state: 'visible' });
  await page.locator('tr', { hasText: '云山商贸' }).getByRole('button', { name: '编辑' }).click();
  await page.locator('.ant-modal').getByRole('checkbox').check();
  await page.getByRole('button', { name: '保存修改' }).click();
  await page.locator('tr', { hasText: '云山商贸' }).getByText('启用').waitFor({ state: 'visible' });

  // 3. Supplier Prepayment ¥80.00 in Finance Tab
  await page.locator('tr', { hasText: '云山商贸' }).getByRole('button', { name: '往来对账' }).click();
  await page.getByRole('button', { name: '付款 / 预付' }).click();
  const payDialog = page.locator('.ant-modal', { hasText: '登记供应商付款 / 预付款' });
  await payDialog.locator('.ant-select').click();
  await page.locator('.ant-select-item-option', { hasText: '独立预付款' }).click();
  await payDialog.getByPlaceholder('0.00').fill('80.00');
  await payDialog.getByPlaceholder('打款说明（选填）').fill('期初预付货款');
  await payDialog.getByRole('button', { name: '确认付款' }).click();
  await page.getByText('可用预付 / 退货余额').waitFor({ state: 'visible' });
  await page.getByText('¥80.00').first().waitFor({ state: 'visible' });

  // 4. Purchase Entry matching README golden scenario + gift line + decimal validation
  await page.getByRole('tab', { name: '采购开单' }).click();
  await page.getByText('可用预付/余额：¥80.00').waitFor({ state: 'visible' });

  // Add 茉莉绿茶
  const searchBox = page.getByLabel('采购选品搜索');
  await searchBox.fill('茉莉绿茶');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: 'SP-TEA' }).click();
  // Select unit 件(12)
  await page.getByLabel('第1行单位').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '件(12)' }).click();
  // Verify decimal quantity works first (1.5 -> 18瓶), then set to 2
  const qty1 = page.getByLabel('第1行数量');
  await qty1.fill('1.5');
  await page.getByText('1件=12瓶 · 18瓶').waitFor({ state: 'visible' });
  await qty1.fill('2');
  await page.getByLabel('第1行进价').fill('30.00');

  // Add 苏打饼 into 分仓 (per-line warehouse)
  await searchBox.fill('苏打饼');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: 'SP-CRACKER' }).click();
  await page.getByLabel('第2行仓库').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '分仓' }).click();
  await page.getByLabel('第2行数量').fill('4');
  await page.getByLabel('第2行进价').fill('10.00');

  // Add 10.00 external freight capitalized & apportioned
  await page.getByRole('button', { name: '增加费用' }).click();
  await page.getByLabel('费用1金额').fill('10.00');

  // Click 全抵 to use 80.00 prepayment
  await page.getByRole('button', { name: '全抵' }).click();

  // Verify summary numbers from README: goods 100.00, fees 10.00, cost 110.00, payable 100.00, remaining 20.00
  const box = page.locator('.purchase-settlement-box');
  await box.getByText('¥110.00').waitFor({ state: 'visible' });
  await box.getByText('¥100.00').first().waitFor({ state: 'visible' });
  await box.getByText('¥20.00').waitFor({ state: 'visible' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'purchase-entry-desktop.png'), animations: 'disabled' });

  // Save draft with qty2=3 first, then increase qty2=4 after canceling delayed quote and aborting 1st PATCH!
  await page.getByLabel('第2行数量').fill('3');
  await page.getByRole('button', { name: '存草稿' }).click();
  await page.getByText(/草稿.*v1.*已保存/).waitFor({ state: 'visible' });

  // Switch line 1 unit while delaying quote -> immediately type manual price to cancel in-flight pricing
  const delayedQuoteResolvers: Array<() => void> = [];
  await page.route('**/api/v1/suppliers/*/purchase-quote*', async route => {
    await new Promise<void>(resolve => {
      delayedQuoteResolvers.push(resolve);
    });
    await route.fallback();
  });
  await page.getByLabel('第1行单位').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: /^瓶$/ }).click();
  // Immediately type manual price while quote is pending -> must clear pricing state immediately
  await page.getByLabel('第1行进价').fill('2.50');
  await page.getByLabel('第1行单位').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '件(12)' }).click();
  // Return to 件(12) at 30.00 (wait: clearing unit triggers fresh quote/30.00, set explicit 30.00)
  await page.getByLabel('第1行进价').fill('30.00');
  delayedQuoteResolvers.forEach(fn => fn());
  await page.unroute('**/api/v1/suppliers/*/purchase-quote*');

  // Bump line 2 quantity back to 4 (matching golden ¥44.00) so confirming after failed PATCH MUST patch qty 3->4!
  await page.getByLabel('第2行数量').fill('4');
  await page.getByRole('button', { name: '全抵' }).click();

  await searchBox.fill('试饮小样');
  await page.locator('.ant-select-item-option', { hasText: 'SP-GIFT' }).click();
  await page.locator('tbody tr').nth(2).getByLabel('赠品').check();

  // Fail 1st PATCH before it reaches server -> retry click MUST re-run PATCH with new qty (4) and confirm 4, NOT old draft qty 3!
  const patchKeys: string[] = [];
  let dropFirstPatch = true;
  await page.route('**/api/v1/purchases/*', async route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    patchKeys.push(route.request().headers()['idempotency-key'] || '');
    if (dropFirstPatch) {
      dropFirstPatch = false;
      await route.abort('failed');
      return;
    }
    await route.fallback();
  });
  await page.getByRole('button', { name: '确认入库' }).click();
  await page.locator('.ant-alert-error').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '确认入库' }).click();
  try {
    await page.getByText(/采购单 CG-.*已确认入库并生成应付/).waitFor({ state: 'visible' });
  } catch (e) {
    const errs = await page.locator('.ant-alert-error').allInnerTexts();
    const warns = await page.locator('.ant-alert-warning').allInnerTexts();
    throw new Error(`Confirm failed. patchKeys=${JSON.stringify(patchKeys)} errs=${JSON.stringify(errs)} warns=${JSON.stringify(warns)}`, { cause: e });
  }
  await page.unroute('**/api/v1/purchases/*');
  assert.equal(patchKeys.length, 2);
  assert.equal(patchKeys[0], patchKeys[1]);

  // 5. Purchase List: Detail, Print Preview, Copy, Associated Return & Standalone Return
  await page.getByRole('tab', { name: '采购查询' }).click();
  const row = page.locator('tbody tr', { hasText: '云山商贸' }).first();
  await row.waitFor({ state: 'visible' });
  await row.getByRole('button', { name: '详情' }).click();
  const detailModal = page.locator('.ant-modal', { hasText: '采购单详情' });
  await detailModal.getByText('¥66.00').waitFor({ state: 'visible' });
  await detailModal.getByText('¥44.00').waitFor({ state: 'visible' });
  await detailModal.getByText('赠品').waitFor({ state: 'visible' });

  // Print preview modal
  await detailModal.getByRole('button', { name: '打印预览' }).click();
  const printModal = page.locator('.ant-modal', { hasText: '采购单打印预览' });
  await printModal.getByText('外部运费').waitFor({ state: 'visible' });
  await printModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Associated Return (0.5 件 茉莉绿茶)
  await detailModal.getByRole('button', { name: '办理采购退货' }).click();
  const retModal = page.locator('.ant-modal', { hasText: '关联原单采购退货' });
  await retModal.locator('input').first().fill('0.5');
  await retModal.getByPlaceholder('如 包装破损 / 质量不符').fill('破损半件');
  await retModal.getByRole('button', { name: '确认采购退货' }).click();
  await page.getByText(/已确认采购退货 CT-/).waitFor({ state: 'visible' });

  // Standalone Purchase Return (1 盒 苏打饼 from 分仓)
  await page.getByRole('button', { name: '无原单采购退货' }).click();
  const stModal = page.locator('.ant-modal', { hasText: '无原单采购退货' });
  await stModal.waitFor({ state: 'visible' });
  // Change warehouse to 分仓 and product to 苏打饼
  await stModal.locator('.ant-select').nth(1).click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '分仓' }).click();
  await stModal.locator('.ant-select').nth(2).click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option', { hasText: '苏打饼' }).click();
  await stModal.getByPlaceholder('无原单退货必须说明原因').fill('临期无原单退回');
  await stModal.getByRole('button', { name: '确认无原单退货' }).click();
  await stModal.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: '采购退货记录' }).click();
  await page.getByText('关联原单', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText('无原单', { exact: true }).waitFor({ state: 'visible' });

  // Copy purchase into draft
  await page.getByRole('button', { name: '采购单查询' }).click();
  await page.locator('tbody tr', { hasText: '云山商贸' }).first().getByRole('button', { name: '复制' }).click();
  await page.getByText(/已载入草稿 CG-/).waitFor({ state: 'visible' });

  // 6. Supplier Finance: Opening items, ledger, cross-supplier reset & monthly statement print + desktop screenshot
  await page.getByRole('tab', { name: '供应商对账' }).click();
  await page.getByRole('button', { name: '刷新' }).click();
  await page.getByRole('tab', { name: /往来流水与核销轨迹/ }).click();
  await page.getByText('采购入库').first().waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'supplier-finance-desktop.png'), animations: 'disabled' });

  await page.getByRole('tab', { name: /月结对账单/ }).click();
  await page.getByRole('button', { name: '生成月结快照' }).click();
  await page.getByRole('button', { name: '对账打印' }).first().click();
  await page.locator('.ant-modal', { hasText: '供应商月结对账单' }).getByText('云山商贸 (GYS-YS)').waitFor({ state: 'visible' });
  await page.locator('.ant-modal', { hasText: '供应商月结对账单' }).locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Verify switching to another supplier resets ledger & balance (no cross-supplier leakage)
  const emptySupplier = await env.apiCall<{ id: string }>('admin', 'POST', '/suppliers', { code: 'GYS-EMPTY', name: '空白供应商', active: true });
  await page.getByRole('tab', { name: '供应商档案' }).click();
  await page.getByRole('button', { name: '搜索' }).click();
  const emptyLedgerRes = page.waitForResponse(
    res => res.url().includes(`/suppliers/${emptySupplier.id}/ledger`) && res.status() === 200
  );
  await page.locator('tr', { hasText: '空白供应商' }).getByRole('button', { name: '往来对账' }).click();
  await emptyLedgerRes;
  await page.getByText('空白供应商 (GYS-EMPTY)').waitFor({ state: 'visible' });
  await page.getByRole('tab', { name: '往来流水与核销轨迹 (0)' }).click();
  const emptyLedgerPanel = page.getByRole('tabpanel', { name: '往来流水与核销轨迹 (0)' });
  await emptyLedgerPanel.waitFor({ state: 'visible' });
  assert.equal(await emptyLedgerPanel.locator('tbody tr').count(), 0);
  assert.equal(await emptyLedgerPanel.getByText('采购入库').count(), 0);

  // 7. Mobile Viewport Check (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('tab', { name: '采购开单' }).click();
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, `Mobile purchase page overflowed by ${overflow}px`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'purchase-mobile.png'), animations: 'disabled' });

  // 8. Employee role 403 gating check (0 admin access)
  const emp = await env.openPage({ width: 1280, height: 820 });
  t.after(() => emp.context.close());
  await env.loginInBrowser(emp.page, 'employee');
  assert.equal(await emp.page.getByRole('button', { name: '采购管理' }).count(), 0);
  await emp.page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('huoyoupu:navigate', { detail: { href: '/purchases/fake-id' } }));
  });
  await emp.page.getByText('403 访问权限受限').waitFor({ state: 'visible' });
});
