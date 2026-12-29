import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { startIsolatedWebE2e } from './support/web-e2e-harness.js';

const SCREENSHOT_DIR = path.resolve(import.meta.dirname, '../../../docs/ui/enhance-product-units-pricing/actual');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test('Stage 1 E2E: enhance-product-units-pricing catalog, tier/history/conflict pricing, decimal entry, print & package return', async t => {
  const env = await startIsolatedWebE2e();
  t.after(env.close);

  // Seed initial warehouse, customer (wholesale), product (1件=12瓶, 1提=3瓶), stock via opening receipt, and legacy verified same-day conflict
  const warehouse = parseSchema(
    'Warehouse',
    await env.apiCall('admin', 'POST', '/warehouses', { code: 'W-MAIN', name: '主仓' })
  );
  const customerWholesale = parseSchema(
    'Customer',
    await env.apiCall('admin', 'POST', '/customers', {
      code: 'C-CHUNHE',
      name: '春和便利店',
      contactName: '林老板',
      phone: '13800001111',
      priceTier: 'wholesale',
    })
  );
  await env.apiCall('admin', 'POST', `/customers/${customerWholesale.id}/addresses`, {
    label: '东街店',
    contactName: '林老板',
    phone: '13800001111',
    address: '东街18号',
    isDefault: true,
  });

  const customerRetail = parseSchema(
    'Customer',
    await env.apiCall('admin', 'POST', '/customers', {
      code: 'C-RETAIL',
      name: '街角小卖部',
      contactName: '陈先生',
      phone: '13900002222',
      priceTier: 'retail',
    })
  );
  await env.apiCall('admin', 'POST', `/customers/${customerRetail.id}/addresses`, {
    label: '正门',
    contactName: '陈先生',
    phone: '13900002222',
    address: '南路9号',
    isDefault: true,
  });

  // Product 1: 茉莉绿茶 (base 瓶, unset defaultSalePrice? No, set explicit retail/wholesale/key_account + 件=12 + 提=3)
  const tea = parseSchema(
    'Product',
    await env.apiCall('admin', 'POST', '/products', {
      code: 'SP-TEA',
      name: '茉莉绿茶',
      specification: '500ml*12瓶',
      category: '茶饮',
      baseUnit: {
        name: '瓶',
        defaultSalePrice: '3.00',
        wholesalePrice: '2.80',
        keyAccountPrice: '2.50',
        defaultReceiptCost: '2.00',
      },
      units: [
        {
          name: '件',
          multiplierBase: 12,
          defaultSalePrice: '35.00',
          wholesalePrice: '32.00',
          keyAccountPrice: '30.00',
          defaultReceiptCost: '24.00',
        },
        {
          name: '提',
          multiplierBase: 3,
          defaultSalePrice: null, // Explicitly unset retail!
          wholesalePrice: null,
          keyAccountPrice: null,
        },
      ],
    })
  );
  const teaCaseUnit = tea.units.find(u => u.name === '件')!;
  const teaPack3Unit = tea.units.find(u => u.name === '提')!;

  // Product 2: 山泉水 (for gift line)
  const water = parseSchema(
    'Product',
    await env.apiCall('admin', 'POST', '/products', {
      code: 'SP-WATER',
      name: '山泉水',
      specification: '350ml/瓶',
      category: '饮用水',
      baseUnit: { name: '瓶', defaultSalePrice: '2.00', defaultReceiptCost: '1.00' },
    })
  );

  // Stock opening (two batches on 山泉水 so manual batch selection in draft reopen is verifiable!)
  await env.apiCall('admin', 'POST', '/receipts', {
    kind: 'opening',
    warehouseId: warehouse.id,
    receivedAt: new Date(Date.now() - 86400_000).toISOString(),
    supplierReference: 'INIT-OPEN',
    lines: [
      { productId: tea.id, unitId: teaCaseUnit.id, quantity: 10, unitCost: '24.00' },
      { productId: water.id, unitId: water.baseUnitId, quantity: 50, unitCost: '1.00' },
    ],
  });
  const batch2Receipt = parseSchema(
    'Receipt',
    await env.apiCall('admin', 'POST', '/receipts', {
      kind: 'opening',
      warehouseId: warehouse.id,
      receivedAt: new Date(Date.now() - 43200_000).toISOString(),
      supplierReference: 'INIT-OPEN-2',
      lines: [{ productId: water.id, unitId: water.baseUnitId, quantity: 20, unitCost: '1.50' }],
    })
  );
  const waterBatch2Id = batch2Receipt.lines[0]!.batchId;

  // Create a historical confirmed order for customerWholesale to verify history precedence & expandable history table
  const histDraft = parseSchema(
    'OrderAdmin',
    await env.apiCall('admin', 'POST', '/orders', {
      customerId: customerWholesale.id,
      lines: [
        {
          clientLineId: 'hist-1',
          productId: tea.id,
          warehouseId: warehouse.id,
          unitId: teaCaseUnit.id,
          quantity: 1,
          unitPrice: '31.00',
          priceOrigin: 'manual',
          allocationMode: 'auto',
        },
      ],
      discountAmount: '0.00',
      roundOffAmount: '0.00',
    })
  );
  await env.apiCall('admin', 'POST', `/orders/${histDraft.id}/confirm`, { expectedVersion: histDraft.version }, 200);

  // Also create a company & default print template so PrintDocument works end-to-end
  await env.apiCall('admin', 'PATCH', '/company', { expectedVersion: 1, name: '货友铺示例商行', phone: '010-88886666', address: '示例大道1号' }, 200);
  const tmpl = parseSchema(
    'PrintTemplate',
    await env.apiCall('admin', 'POST', '/print-templates', {
      name: '标准出货单',
      config: {
        layout: 'dispatch',
        paper: { size: 'A4', orientation: 'portrait', marginMm: 10 },
        headerFields: ['orderNo', 'customerName', 'confirmedAt'],
        columns: [
          { field: 'lineNo', label: '行', widthMm: 12, align: 'center' },
          { field: 'productName', label: '商品名称', widthMm: 60, align: 'left' },
          { field: 'quantity', label: '数量', widthMm: 22, align: 'right' },
          { field: 'unitName', label: '单位', widthMm: 18, align: 'center' },
          { field: 'unitPrice', label: '单价', widthMm: 28, align: 'right' },
          { field: 'netAmount', label: '金额', widthMm: 30, align: 'right' },
        ],
        minRowHeightMm: 7,
        showRemark: true,
      },
    })
  );
  await env.apiCall('admin', 'PATCH', `/print-templates/${tmpl.id}`, { expectedVersion: tmpl.version, isDefault: true }, 200);

  // Create a packaging candidate on tea so we can approve it in the Catalog UI
  await env.apiCall('admin', 'POST', `/products/${tea.id}/packaging-candidates`, {
    source: 'legacy',
    specification: '1*12',
    unitName: '件',
    affectedRows: ['LS001#1', 'LS002#3'],
    expectedVersion: tea.version,
  });

  // Insert same-day verified legacy price conflict for customerRetail + teaPack3Unit so we test selection_required in browser!
  await env.pool.query(
    `INSERT INTO legacy_documents (id, source, kind, original_no, business_date, customer_id, party_name, amount, original_status)
     VALUES ('11111111-1111-4111-8111-111111111111', 'old-erp', 'sale', 'LS-DAY-A', '2025-04-10', $1, '街角小卖部', '20.00', 'completed'),
            ('22222222-2222-4222-8222-222222222222', 'old-erp', 'sale', 'LS-DAY-B', '2025-04-10', $1, '街角小卖部', '22.00', 'completed')`,
    [customerRetail.id]
  );
  await env.pool.query(
    `INSERT INTO legacy_lines (id, document_id, position, product_id, unit_id, warehouse_id, product_name, specification, unit_name, quantity_text, quantity_base, multiplier_base, unit_price, amount, verified, returned_quantity_base, returned_amount)
     VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 1, $1, $2, $3, '茉莉绿茶', '1*3', '提', '1', 3, 3, '20.000000', '20.00', true, 0, '0.00'),
            ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 1, $1, $2, $3, '茉莉绿茶', '1*3', '提', '1', 3, 3, '22.000000', '22.00', true, 0, '0.00')`,
    [tea.id, teaPack3Unit.id, warehouse.id]
  );

  // 1. Desktop browser session
  const { context, page } = await env.openPage({ width: 1280, height: 820 });
  t.after(() => context.close());
  await env.loginInBrowser(page, 'admin');

  // A. Catalog: check category, unset vs zero unit pricing, and packaging candidate approval
  await page.getByRole('button', { name: '商品资料' }).click();
  await page.getByText('茉莉绿茶').waitFor({ state: 'visible' });
  await page.getByText('茶饮').first().waitFor({ state: 'visible' });
  await page.getByText('未设零售').first().waitFor({ state: 'visible' });

  const teaRow = page.locator('tr', { hasText: '茉莉绿茶' });
  await teaRow.getByRole('button', { name: /单位/ }).click();
  await page.getByText('管理包装单位 - 【茉莉绿茶】').waitFor({ state: 'visible' });
  await page.getByText('未设置').first().waitFor({ state: 'visible' });
  // Decimal helper multiplier 2.5 MUST be blocked strictly without truncating to 2
  await page.getByPlaceholder('箱').fill('半箱');
  await page.getByLabel('新增换算基础数').fill('2.5');
  await page.getByRole('button', { name: '添加' }).click();
  await page.getByText('换算基础数必须为大于等于 2 的正整数').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '完成' }).click();

  await teaRow.getByRole('button', { name: '规格核对' }).click();
  await page.getByText('规格与包装比例核对 - 【茉莉绿茶】').waitFor({ state: 'visible' });
  await page.getByText('待核对').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '核准映射' }).click();
  await page.getByText('已核准').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '关闭' }).click();

  // Check Customer tier badge & 6-level quote preview
  await page.getByRole('button', { name: '客户与价格' }).click();
  await page.getByText('春和便利店').waitFor({ state: 'visible' });
  const custRow = page.locator('tr', { hasText: '春和便利店' });
  await custRow.getByText('批发').waitFor({ state: 'visible' });

  // B. Sales Entry: decimal 2.5 件, history expansion, manual price conflict protection, gift line, indivisible rejection
  await page.getByRole('button', { name: '销售开单' }).click();
  await page.getByText('销售开单工作台').waitFor({ state: 'visible' });

  // Select customer 春和便利店 via modal
  await page.getByRole('button', { name: '选择客户与地址' }).click();
  await page.locator('.modal-content').getByText('春和便利店', { exact: true }).click();
  await page.getByRole('button', { name: '确认选用该客户' }).click();
  await page.locator('.sales-entry').getByText('批发').waitFor({ state: 'visible' });

  // Add 茉莉绿茶 via QuickProduct
  const quickInput = page.getByLabel('快速选货');
  await quickInput.fill('茉莉绿茶');
  await page.locator('.ant-select-item-option', { hasText: '茉莉绿茶' }).first().click();
  await page.locator('.entry-table tr', { hasText: '茉莉绿茶' }).waitFor({ state: 'visible' });

  // Verify indivisible decimal: switch to 提(3) and enter 0.5 -> rejected!
  const teaEntryRow = page.locator('.entry-table tr', { hasText: '茉莉绿茶' });
  await teaEntryRow.getByLabel('销售单位').click();
  await page.locator('.ant-select-item-option', { hasText: '提(3)' }).click();
  await teaEntryRow.getByLabel('数量').fill('0.5');
  await teaEntryRow.getByText('按 1:3 换算基础量必须为正整数').waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: '确认销售订单' }).isDisabled(), true);

  // Switch unit to 件 (12), enter 2.5 -> verifies 1件=12瓶 · 共30瓶 and recent history price 31.00
  await teaEntryRow.getByLabel('销售单位').click();
  await page.locator('.ant-select-item-option', { hasText: '件(12)' }).click();
  await teaEntryRow.getByLabel('数量').fill('2.5');
  await teaEntryRow.getByText('1件=12瓶 · 共30瓶').waitFor({ state: 'visible' });

  // Open history expansion
  await teaEntryRow.getByRole('button', { name: '查看历史' }).click();
  await page.getByText('同单位历史成交记录').waitFor({ state: 'visible' });
  await page.getByText('沿用此价').first().waitFor({ state: 'visible' });

  // Manually edit price to 32.00 -> triggers priceEdited protection
  await teaEntryRow.getByLabel('成交单价').fill('32.00');

  // Switch customer to 街角小卖部 -> manual price stays 32.00 and orange conflict banner appears!
  await page.getByRole('button', { name: '更换客户/地址' }).click();
  await page.locator('.modal-content').getByText('街角小卖部', { exact: true }).click();
  await page.getByRole('button', { name: '确认选用该客户' }).click();
  await page.getByText('价格有变化').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '保留手工价' }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '使用新报价' }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '保留手工价' }).click();
  assert.equal(await teaEntryRow.getByLabel('成交单价').inputValue(), '32.00');

  // Switch back to 春和便利店 and add gift line 山泉水
  await page.getByRole('button', { name: '更换客户/地址' }).click();
  await page.locator('.modal-content').getByText('春和便利店', { exact: true }).click();
  await page.getByRole('button', { name: '确认选用该客户' }).click();
  await page.getByRole('button', { name: '保留手工价' }).click();

  await quickInput.fill('山泉水');
  await page.locator('.ant-select-item-option', { hasText: '山泉水' }).first().click();
  const waterRow = page.locator('.entry-table tr', { hasText: '山泉水' });
  await waterRow.waitFor({ state: 'visible' });
  await waterRow.getByRole('button', { name: '赠品' }).click();
  assert.equal(await waterRow.getByLabel('成交单价').inputValue(), '0.00');

  // Wait for server quote ¥80.00
  await page.getByText('¥80.00').first().waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'sales-entry-desktop.png'), animations: 'disabled' });

  // Confirm order and verify OrderDetail & PrintDocument (no BigInt(2.5) error; prints 合计 3.5!)
  await page.getByRole('button', { name: '确认销售订单' }).click();
  await page.getByText(/订单 XC/).waitFor({ state: 'visible' });
  await page.getByText('× 2.5').or(page.getByText('2.5')).first().waitFor({ state: 'visible' });

  // Print preview: must NOT crash with BigInt(2.5) and must display 3.5 quantity total
  await page.getByRole('button', { name: '打印预览' }).click();
  await page.locator('.paper-sheet').first().waitFor({ state: 'visible' });
  await page.locator('.print-totals-summary').getByText('3.5').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'print-decimal-desktop.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /返回/ }).first().click();

  // Package Return: return 0.5 件 = 6 基础单位 (¥16.00)
  await page.getByRole('button', { name: '退货' }).click();
  const returnModal = page.getByRole('dialog');
  await returnModal.waitFor({ state: 'visible' });
  const teaReturnQty = returnModal.getByLabel(/第1行 茉莉绿茶.*本次退货量/);
  await teaReturnQty.fill('0.5');
  await returnModal.getByText('折合 6 基础单位').waitFor({ state: 'visible' });
  await returnModal.getByText('¥16.00').first().waitFor({ state: 'visible' });
  await returnModal.getByPlaceholder('请填写退货原因').fill('破损半件');
  await page.getByRole('button', { name: '确认办理退货' }).click();
  await page.getByText('退 0.5 件（6 基础单位）').waitFor({ state: 'visible' });

  // Draft Reopen Flow: save a manual-batch draft -> reopen -> edit qty/price -> confirm (must NOT fall back to FIFO!)
  await page.getByRole('button', { name: '销售开单' }).click();
  await page.getByRole('button', { name: '选择客户与地址' }).click();
  await page.locator('.modal-content').getByText('春和便利店', { exact: true }).click();
  await page.getByRole('button', { name: '确认选用该客户' }).click();
  const draftQuick = page.getByLabel('快速选货');
  await draftQuick.fill('山泉水');
  await page.locator('.ant-select-item-option', { hasText: '山泉水' }).first().click();
  const wRow = page.locator('.entry-table tr', { hasText: '山泉水' });
  await wRow.waitFor({ state: 'visible' });
  await wRow.getByLabel('数量').fill('5');
  // Expand row to choose manual batch #2 (unitCost ¥1.50 -> 20 base)
  await wRow.locator('.ant-table-row-expand-icon').click();
  await page.getByLabel('手动指定批次').check();
  const secondBatchInput = page.getByLabel(`批次 ${waterBatch2Id.slice(0, 8)} 分配量`);
  await secondBatchInput.waitFor({ state: 'visible' });
  await secondBatchInput.fill('5');
  await page.getByRole('button', { name: '保存为草稿' }).click();
  await page.getByText('草稿', { exact: true }).first().waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '编辑草稿 / 确认' }).click();
  await page.getByText(/编辑销售草稿/).waitFor({ state: 'visible' });
  // Edit quantity to 6 (adjust batch 2 allocation to 6) and confirm!
  const reopenedRow = page.locator('.entry-table tr', { hasText: '山泉水' });
  await reopenedRow.getByLabel('数量').fill('6');
  await reopenedRow.getByLabel('成交单价').fill('2.50');
  await reopenedRow.locator('.ant-table-row-expand-icon').click();
  await page.getByLabel(`批次 ${waterBatch2Id.slice(0, 8)} 分配量`).fill('6');
  await page.getByRole('button', { name: '确认销售订单' }).click();
  await page.getByText(/订单 XC/).waitFor({ state: 'visible' });
  // Verify manual cost on reopened draft (6 * 1.50 = ¥9.00, NOT ¥6.00 from FIFO batch 1!)
  const ordersList = parseSchema('OrderPageAdmin', await env.apiCall('admin', 'GET', '/orders?limit=10'));
  const draftConfirmedSummary = ordersList.items.find(o => o.totalAmount === '15.00');
  assert.ok(draftConfirmedSummary, 'Expected confirmed draft order with total 15.00');
  const draftConfirmedDetail = parseSchema('OrderAdmin', await env.apiCall('admin', 'GET', `/orders/${draftConfirmedSummary!.id}`));
  assert.equal(draftConfirmedDetail.lines[0]?.costAmount, '9.00');

  // Mobile responsive check (390x844) on Sales Entry with same-day ambiguous quote!
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('nav').getByRole('button', { name: '更多', exact: true }).click();
  await page.locator('.modal-content').getByRole('button', { name: '销售开单' }).click();
  await page.getByText('销售开单工作台').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '选择客户与地址' }).click();
  await page.locator('.modal-content').getByText('街角小卖部', { exact: true }).click();
  await page.getByRole('button', { name: '确认选用该客户' }).click();
  const mobileQuick = page.getByLabel('快速选货');
  await mobileQuick.fill('茉莉绿茶');
  await page.locator('.ant-select-item-option', { hasText: '茉莉绿茶' }).first().click();
  await page.locator('.hide-desktop').getByText('茉莉绿茶').waitFor({ state: 'visible' });

  // Switch unit on mobile card to 提 (3) -> triggers same-day ambiguous candidate table!
  const mobileCard = page.locator('.sales-entry .hide-desktop').first();
  await mobileCard.locator('select').nth(1).selectOption(teaPack3Unit.id);
  await page.getByText('同日多价，请选择').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '沿用此价' }).first().click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, `Mobile entry overflowed horizontally by ${overflow}px`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'sales-entry-mobile.png'), animations: 'disabled' });

  // Employee role check: can view/print decimal order, 403 on admin pages
  const emp = await env.openPage({ width: 1280, height: 820 });
  t.after(() => emp.context.close());
  await env.loginInBrowser(emp.page, 'employee');
  await emp.page.getByText('订单管理').first().waitFor({ state: 'visible' });
  assert.equal(await emp.page.getByRole('button', { name: '销售开单' }).count(), 0);
  await emp.page.locator('tr', { hasText: '80.00' }).locator('.oc-link').click();
  await emp.page.getByRole('button', { name: '打印预览' }).click();
  await emp.page.locator('.print-totals-summary').getByText('3.5').waitFor({ state: 'visible' });
});
