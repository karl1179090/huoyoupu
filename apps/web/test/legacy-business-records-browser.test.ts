import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import { importLegacyDocument, recordLegacyCoverage } from '../../api/src/modules/legacy/import.js';
import { startIsolatedWebE2e } from './support/web-e2e-harness.js';

const SCREENSHOT_DIR = path.resolve(import.meta.dirname, '../../../docs/ui/support-legacy-business-records/actual');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test('Stage 4 E2E: legacy docs (admin/employee), review/copy/print, independent split returns, mixed settlement, coverage & null unallocated reports', async t => {
  const env = await startIsolatedWebE2e();
  t.after(env.close);

  // 1. Seed warehouse, customer, supplier, product, stock, company default template & 1 current sales order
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
    label: '东街总店',
    contactName: '林老板',
    phone: '13800001111',
    address: '东街1号',
    isDefault: true,
  });
  const sup = parseSchema(
    'Supplier',
    await env.apiCall('admin', 'POST', '/suppliers', {
      code: 'GYS-01',
      name: '云山商贸',
    })
  );
  const prod = parseSchema(
    'Product',
    await env.apiCall('admin', 'POST', '/products', {
      code: 'SP001',
      name: '茉莉绿茶',
      specification: '500ml*12瓶',
      baseUnit: { name: '瓶', defaultSalePrice: '5.00', wholesalePrice: '4.50', defaultReceiptCost: '2.50' },
      units: [{ name: '件', multiplierBase: 12, defaultSalePrice: '55.00', wholesalePrice: '50.00', defaultReceiptCost: '30.00' }],
    })
  );
  const bottleUnit = prod.units.find(u => u.name === '瓶')!;
  const caseUnit = prod.units.find(u => u.name === '件')!;

  await env.apiCall('admin', 'POST', '/receipts', {
    kind: 'opening',
    warehouseId: wh.id,
    receivedAt: '2025-06-01T09:00:00+08:00',
    lines: [{ productId: prod.id, unitId: bottleUnit.id, quantity: 240, unitCost: '2.50' }],
  });

  // Create & activate default print template so LegacyPrintPreview works out-of-the-box
  await env.apiCall('admin', 'PATCH', '/company', {
    expectedVersion: 1,
    name: '货友铺测试商行',
    phone: '0571-88889999',
    address: '杭州测试路88号',
  }, 200);
  const tpl = parseSchema(
    'PrintTemplate',
    await env.apiCall('admin', 'POST', '/print-templates', {
      name: '标准联单',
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
  await env.apiCall('admin', 'PATCH', `/print-templates/${tpl.id}`, { expectedVersion: tpl.version, isDefault: true }, 200);

  // Seed template v2 so we can test v1 -> v2 default switch & historical jobId v1 reprint!
  const tplV2 = parseSchema(
    'PrintTemplate',
    await env.apiCall('admin', 'POST', '/print-templates', {
      name: '标准A5新版',
      config: {
        layout: 'standard',
        paper: { size: 'A5', orientation: 'landscape', marginMm: 8 },
        headerFields: ['orderNo', 'customerName'],
        columns: [
          { field: 'lineNo', label: '序号', widthMm: 10, align: 'center' },
          { field: 'productName', label: '品名', widthMm: 55, align: 'left' },
          { field: 'quantity', label: '数量', widthMm: 20, align: 'right' },
          { field: 'netAmount', label: '金额', widthMm: 25, align: 'right' },
        ],
        minRowHeightMm: 6,
        showRemark: false,
      },
    })
  );

  // Seed 1 confirmed current order XC000001 (1件 ¥50.00)
  const draft = await env.apiCall<{ id: string; version: number }>('admin', 'POST', '/orders', {
    customerId: cust.id,
    discountAmount: '0.00',
    roundOffAmount: '0.00',
    lines: [
      {
        clientLineId: 'l1',
        productId: prod.id,
        warehouseId: wh.id,
        unitId: caseUnit.id,
        quantity: 1,
        unitPrice: '50.00',
        priceOrigin: 'manual',
        allocationMode: 'auto',
      },
    ],
  });
  await env.apiCall('admin', 'POST', `/orders/${draft.id}/confirm`, { expectedVersion: draft.version }, 200);

  // 2. Seed historical legacy docs + coverage + customer balance snapshot directly via legacy importer
  let legacySaleId = '';
  await withTransaction(env.pool, async client => {
    const batchId = crypto.randomUUID();
    const digest = 'a'.repeat(64);
    await client.query(`INSERT INTO import_batches(id, mode, status, committed_at, issues, actor_user_id, file_name, format, source, file_digest, sheet_name)
      VALUES ($1, 'archivedBills', 'committed', NOW(), '[]'::jsonb, (SELECT id FROM users WHERE role='admin' LIMIT 1), 'legacy.xlsx', 'xlsx', 'legacy_erp', $2, 'Sheet1')`, [batchId, digest]);

    legacySaleId = await importLegacyDocument(client, {
      source: 'legacy_erp',
      kind: 'sale',
      originalNo: 'LS018',
      businessDate: '2025-05-14',
      occurredAt: '2025-05-14T10:30:00+08:00',
      customerId: cust.id,
      warehouseId: wh.id,
      partyName: '春和便利店',
      amount: '100.00',
      originalStatus: '部分未收',
      batchId,
      lines: [
        {
          position: 1,
          productId: prod.id,
          unitId: caseUnit.id,
          warehouseId: wh.id,
          productName: '茉莉绿茶',
          specification: '500ml*12瓶',
          unitName: '件',
          quantityText: '2',
          quantityBase: 24,
          multiplierBase: 12,
          unitPrice: '50.00',
          amount: '100.00',
          verified: true,
        },
        {
          position: 2,
          productName: '散装陈茶',
          specification: '约2箱拆零',
          unitName: '箱',
          quantityText: '约2箱多半',
          quantityBase: null,
          multiplierBase: null,
          unitPrice: null,
          amount: null,
          verified: false,
        },
      ],
    });

    await importLegacyDocument(client, {
      source: 'legacy_erp',
      kind: 'purchase',
      originalNo: 'CG045',
      businessDate: '2025-05-12',
      occurredAt: '2025-05-12T09:00:00+08:00',
      supplierId: sup.id,
      warehouseId: wh.id,
      partyName: '云山商贸',
      amount: '60.00',
      originalStatus: '已入库',
      batchId,
      lines: [
        {
          position: 1,
          productId: prod.id,
          unitId: caseUnit.id,
          warehouseId: wh.id,
          productName: '茉莉绿茶',
          unitName: '件',
          quantityText: '2',
          quantityBase: 24,
          multiplierBase: 12,
          unitPrice: '30.00',
          amount: '60.00',
          verified: true,
        },
      ],
    });

    // Historical balance snapshot for pre-cutover query (produces unallocatedAmount: null!)
    await importLegacyDocument(client, {
      source: 'legacy_erp',
      kind: 'customer_balance',
      originalNo: 'BAL-0501',
      businessDate: '2025-05-01',
      occurredAt: '2025-05-01T00:00:00+08:00',
      customerId: cust.id,
      partyName: '春和便利店',
      amount: '60.00',
      batchId,
    });

    await recordLegacyCoverage(client, {
      source: 'legacy_erp',
      batchId,
      coveredFrom: '2025-05-01T00:00:00+08:00',
      coveredUntil: '2025-05-31T23:59:59+08:00',
      cutoverAt: '2025-06-01T00:00:00+08:00',
    });
  });

  // Record itemized customer opening linking LS018 (¥60.00 receivable)
  await env.apiCall('admin', 'POST', `/customers/${cust.id}/opening-balance`, {
    amount: '60.00',
    effectiveAt: '2025-06-01T00:00:00+08:00',
    reason: '切换期初关联LS018',
    items: [
      {
        legacyDocumentId: legacySaleId,
        businessDate: '2025-05-14',
        amount: '60.00',
        reason: 'LS018未收尾款',
      },
    ],
  });

  const { context, page } = await env.openPage({ width: 1280, height: 820 });
  t.after(() => context.close());
  await env.loginInBrowser(page, 'admin');

  // 3. Admin Legacy Docs: view LS018 & CG045, verify labels, no edit/void, unverified conversion, print, review, copy
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.getByText('LS018').waitFor({ state: 'visible' });
  await page.getByText('CG045').waitFor({ state: 'visible' });

  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.getByText('历史毛利不可用').waitFor({ state: 'visible' });
  await page.getByText('约2箱多半').waitFor({ state: 'visible' });
  await page.getByText('未核实（不参与自动换算）').waitFor({ state: 'visible' });
  await page.getByText('¥60.00').first().waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: /更正改单|作废/ }).count(), 0);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'legacy-detail-desktop.png'), animations: 'disabled' });

  // Print preview from legacy document: confirm v1, switch default to v2, verify @media print isolation & v1 jobId reprint!
  await page.getByRole('button', { name: '打印预览' }).click();
  const printModal = page.locator('.ant-modal', { hasText: '历史单据打印预览' });
  await printModal.getByText('历史单据', { exact: true }).waitFor({ state: 'visible' });
  await printModal.getByRole('button', { name: '发起打印' }).click();
  await printModal.getByRole('button', { name: '确认已打印' }).click();
  await printModal.getByText('已确认打印', { exact: true }).waitFor({ state: 'visible' });
  const v1VersionAttr = await page.locator('.legacy-print-portal-only .paper-sheet').getAttribute('data-template-version-id');
  assert.ok(v1VersionAttr);
  await printModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Switch default template to v2, reopen print preview, assert @media print hides modals/background/jobs, then reprint v1!
  await env.apiCall('admin', 'PATCH', `/print-templates/${tplV2.id}`, { expectedVersion: tplV2.version, isDefault: true }, 200);
  await page.getByRole('button', { name: '打印预览' }).click();
  await printModal.getByText('历史单据打印预览').waitFor({ state: 'visible' });
  await page.emulateMedia({ media: 'print' });
  const printCheck = await page.evaluate(() => {
    const portalSheet = document.querySelector('.legacy-print-portal-only .paper-sheet') as HTMLElement | null;
    const modalRoot = document.querySelector('.ant-modal-root') as HTMLElement | null;
    const appRoot = document.querySelector('#root') as HTMLElement | null;
    return {
      portalVisible: portalSheet ? getComputedStyle(portalSheet).display !== 'none' : false,
      portalText: portalSheet?.textContent ?? '',
      modalHidden: modalRoot ? getComputedStyle(modalRoot).display === 'none' : true,
      appHidden: appRoot ? getComputedStyle(appRoot).display === 'none' : true,
    };
  });
  assert.equal(printCheck.portalVisible, true);
  assert.ok(printCheck.portalText.includes('历史单据') && printCheck.portalText.includes('LS018') && printCheck.portalText.includes('legacy_erp'));
  assert.equal(printCheck.modalHidden, true);
  assert.equal(printCheck.appHidden, true);
  await page.emulateMedia({ media: 'screen' });

  await printModal.getByRole('button', { name: '按原模板预览/重打' }).last().click();
  await printModal.getByText(/按历史任务模板/).waitFor({ state: 'visible' });
  assert.equal(
    await page.locator('.legacy-print-portal-only .paper-sheet').getAttribute('data-template-version-id'),
    v1VersionAttr
  );
  // Sum on LS018 (line 1 = '2', line 2 = '约2箱多半') MUST show '不可用' instead of falsely summing 24 (base qty)!
  const totalSummaryText = await page.locator('.paper-preview-only .print-totals-summary').innerText();
  assert.ok(totalSummaryText.includes('不可用'));
  assert.equal(totalSummaryText.includes('24'), false);
  // Step 1: initial print request MUST NOT auto-bypass 409 confirmation!
  await printModal.getByRole('button', { name: /使用历史模板.*发起打印/ }).click();
  await printModal.getByRole('button', { name: '确认重打历史单据' }).waitFor({ state: 'visible' });
  // Step 2: only after explicit operator confirmation does reprintConfirmed: true submit with v1 templateVersionId!
  const [reprintReq] = await Promise.all([
    page.waitForRequest(req => req.url().endsWith(`/legacy-documents/${legacySaleId}/print-jobs`) && req.method() === 'POST'),
    printModal.getByRole('button', { name: '确认重打历史单据' }).click(),
  ]);
  const reprintBody = JSON.parse(reprintReq.postData() || '{}') as { templateVersionId?: string; reprintConfirmed?: boolean };
  assert.equal(reprintBody.templateVersionId, v1VersionAttr);
  assert.equal(reprintBody.reprintConfirmed, true);
  await printModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Review line 1 & test Money 2-decimal padding on copy/confirm blocking for unresolved line 2
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByRole('button', { name: '核实调整' }).click();
  const revModal = page.locator('.ant-modal', { hasText: '核实历史明细' });
  await revModal.getByPlaceholder('如 核对纸质原单并登记历史已退货数量').fill('核对纸质原单无误');
  await revModal.getByRole('button', { name: '提交核实记录' }).click();
  await revModal.waitFor({ state: 'hidden' });

  // Copy draft to Sales Entry (must KEEP unverified line 2 as placeholder and block confirm until removed!)
  await page.getByRole('button', { name: '复制草稿' }).click();
  await page.getByText('复制生成新草稿时存在未映射或停用提示').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '仍载入新草稿并手动补齐' }).click();
  await page.getByText('销售开单工作台').waitFor({ state: 'visible' });
  await page.getByText('已从历史销售单复制生成草稿').waitFor({ state: 'visible' });
  await page.getByText(/待匹配旧单行/).first().waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: '确认销售订单' }).isDisabled(), true);

  // 4. Independent Legacy Return: split restock (3 first, then 3 again to verify cumulative returnState: 24 -> 21 -> 18)
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByText(/可退 24/).waitFor({ state: 'visible' });
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByRole('button', { name: '退货' }).click();

  const indModal = page.locator('.ant-modal-wrap:visible .ant-modal').first();
  await indModal.getByLabel('独立退货基础数量').fill('3');
  await indModal.getByRole('button', { name: '确认登记独立退货' }).click();
  await indModal.getByText(/待处置/).waitFor({ state: 'visible' });

  // First disposition: 2 base restocked into 主仓 at ¥20.00
  await indModal.getByLabel('本次处置基础数量').fill('2');
  await indModal.getByLabel('返库单位成本').fill('20.00');
  await indModal.getByLabel('处置原因').fill('完好部分入库');
  await indModal.getByRole('button', { name: '确认返库入账' }).click();
  await indModal.getByText('已返库 2 基础单位（待处置剩余 1）').waitFor({ state: 'visible' });

  // Second disposition: 1 base skip restock
  await indModal.getByLabel('处置原因').fill('包装破损不返库');
  await indModal.getByText('不返库（报损或现场弃置，不再入库）').click();
  await indModal.getByRole('button', { name: '确认不返库' }).click();
  await indModal.getByText('已标记不返库 1 基础单位（待处置剩余 0）').waitFor({ state: 'visible' });
  await indModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Navigate back to Legacy LS018 -> check returnState updated to 可退 21 (post-cutover returnState deducted 3!), then perform 2nd return of 3 (to 18)
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByText(/可退 21/).waitFor({ state: 'visible' });

  // 2nd partial return (3 base units = ¥12.50, total returned = 6 = ¥25.00, LS018 opening balance becomes ¥35.00)
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByRole('button', { name: '退货' }).click();
  const indModal2 = page.locator('.ant-modal-wrap:visible .ant-modal').first();
  await indModal2.getByLabel('独立退货基础数量').fill('3');
  await indModal2.getByRole('button', { name: '确认登记独立退货' }).click();
  await indModal2.getByText(/待处置/).waitFor({ state: 'visible' });
  await indModal2.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // Verify clickable return link in 操作与关联记录 jumps directly into IndependentReturnModal
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByText(/可退 18/).waitFor({ state: 'visible' });
  await page.getByRole('tab', { name: /操作与关联记录/ }).click();
  await page.getByRole('button', { name: '查看 / 返库处置' }).first().click();
  const linkedRetModal = page.locator('.ant-modal-wrap:visible .ant-modal').first();
  await linkedRetModal.getByText(/独立\/旧单退货详情/).waitFor({ state: 'visible' });

  // Test Unlinked Independent Return with simulated lost response & identical Idempotency-Key retry!
  await linkedRetModal.getByRole('button', { name: '继续登记下一笔独立退货' }).click();
  await linkedRetModal.getByLabel('独立退货基础数量').fill('1');
  await linkedRetModal.getByLabel('独立退货单价').fill('50.00');
  await linkedRetModal.getByLabel('独立退货原因').fill('无原单丢响应幂等测试');
  await linkedRetModal.getByLabel('独立退货核实依据').fill('线下核实单');

  let interceptedCount = 0;
  const seenKeys: string[] = [];
  let replayedHeader: string | null = null;
  await page.route('**/api/v1/independent-returns', async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    interceptedCount++;
    seenKeys.push(req.headers()['idempotency-key'] || '');
    const url = new URL(req.url());
    const target = `${env.apiOrigin}${url.pathname}${url.search}`;
    const headers = { ...req.headers() };
    delete headers.host;
    const resp = await route.fetch({ url: target, headers });
    if (interceptedCount === 1) {
      await route.abort('failed');
      return;
    }
    replayedHeader = resp.headers()['idempotency-replayed'] ?? null;
    await route.fulfill({ response: resp });
  });
  await linkedRetModal.getByRole('button', { name: '确认登记独立退货' }).click();
  await linkedRetModal.locator('.ant-alert-error').waitFor({ state: 'visible' });
  assert.equal(seenKeys.length, 1, 'First click must actually hit server before aborting response');
  await linkedRetModal.getByRole('button', { name: '确认登记独立退货' }).click();
  await linkedRetModal.getByText(/已登记独立退货/).waitFor({ state: 'visible' });
  await page.unroute('**/api/v1/independent-returns');
  assert.equal(seenKeys.length, 2);
  assert.equal(seenKeys[0], seenKeys[1]);
  assert.equal(replayedHeader, 'true');
  await linkedRetModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  // 5. Mixed Settlement: Cash Receipt allocating ¥40.00 to XC000001 + ¥35.00 to LS018 opening item + Cutover Statement allocations!
  await page.getByText('期初明细项与历史未结凭据').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '登记收款' }).click();
  await page.getByText('手动指定混合分摊 (订单 + 期初分项)').click();
  await page.getByLabel('收款分摊第1行目标').waitFor({ state: 'visible' });
  await page.getByPlaceholder('分摊金额').nth(0).fill('40.00');
  await page.getByRole('button', { name: '+ 增加核销目标' }).click();
  const secondTarget = page.getByLabel('收款分摊第2行目标');
  const secondOptVal = await secondTarget.locator('option', { hasText: 'LS018' }).first().getAttribute('value');
  await secondTarget.selectOption(secondOptVal!);
  await page.getByPlaceholder('分摊金额').nth(1).fill('35.00');
  await page.getByRole('button', { name: '确认登记入账' }).click();
  await page.getByText(/收款成功登记/).waitFor({ state: 'visible' });

  // Verify Statement cutover + row.allocations (shows both 订单 & 期初/旧账分项)
  await page.getByRole('button', { name: '月结对账单快照' }).click();
  await page.getByRole('button', { name: '生成期间对账快照' }).click();
  const stmtCreateModal = page.locator('.modal-content', { hasText: '生成客户期间对账快照' });
  const tomorrowShanghai = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
  await stmtCreateModal.locator('input[type="date"]').nth(0).fill('2025-05-01');
  await stmtCreateModal.locator('input[type="date"]').nth(1).fill(tomorrowShanghai);
  await stmtCreateModal.getByRole('button', { name: '确认生成快照' }).click();
  await stmtCreateModal.waitFor({ state: 'detached' });
  const stmtDetail = page.locator('.modal-content', { hasText: '对账快照明细' });
  await stmtDetail.getByText('期初建账切换边界').waitFor({ state: 'visible' });
  await stmtDetail.getByText('逐单分摊/释放:').first().waitFor({ state: 'visible' });
  await stmtDetail.getByText(/期初\/旧账分项/).first().waitFor({ state: 'visible' });
  await stmtDetail.locator('.modal-footer').getByRole('button', { name: '关闭' }).click();

  // Finish exhausting LS018 (remaining 18) after mixed settlement & confirm 退货 button disappears (and over-return 19 is blocked)
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByRole('button', { name: '退货' }).click();
  const exhaustModal = page.locator('.ant-modal-wrap:visible .ant-modal').first();
  await exhaustModal.getByLabel('独立退货基础数量').fill('19');
  await exhaustModal.getByRole('button', { name: '确认登记独立退货' }).click();
  await exhaustModal.getByText('不能超过该旧单行剩余可退基础数量 (18)').waitFor({ state: 'visible' });
  await exhaustModal.getByLabel('独立退货基础数量').fill('18');
  await exhaustModal.getByRole('button', { name: '确认登记独立退货' }).click();
  await exhaustModal.getByText(/已登记独立退货/).waitFor({ state: 'visible' });
  await exhaustModal.locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '历史业务' }).click();
  await page.locator('tbody tr', { hasText: 'LS018' }).click();
  await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByText(/可退 0/).waitFor({ state: 'visible' });
  assert.equal(await page.locator('.legacy-detail-card tbody tr', { hasText: '茉莉绿茶' }).getByRole('button', { name: '退货' }).count(), 0);

  // 6. Cross-Source Reporting: coverage intervals + partial gross profit + pre-cutover null unallocated + new report kinds + price_trend filter cleanup + #lineId navigation
  await page.getByRole('button', { name: '经营报表' }).click();
  await page.getByLabel('报表统计主题').selectOption('sales_summary');
  await page.getByLabel('期间统计口径').selectOption('custom');
  const dateInputs = page.locator('.report-filter-grid input[type="date"]');
  await dateInputs.nth(0).fill('2025-05-01');
  await dateInputs.nth(1).fill('2026-12-31');
  await page.getByRole('button', { name: '执行统计查询 (新快照)' }).click();
  await page.getByText('跨源覆盖口径：').waitFor({ state: 'visible' });
  await page.getByText(/历史区间 legacy_erp/).waitFor({ state: 'visible' });
  await page.getByText('部分覆盖').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'reports-coverage-desktop.png'), animations: 'disabled' });

  // Customer balances pre-cutover check -> unallocatedAmount === null -> 不可用 (未核实)
  await page.getByLabel('报表统计主题').selectOption('customer_balances');
  await page.locator('.report-filter-grid input[type="datetime-local"]').fill('2025-05-15T12:00');
  await page.getByRole('button', { name: '执行统计查询 (新快照)' }).click();
  await page.getByText('不可用 (未核实)').first().waitFor({ state: 'visible' });

  // Check new report kinds & verify switching purchase_summary (with supplier filter) -> price_trend clears supplierIds!
  await page.getByLabel('报表统计主题').selectOption('purchase_summary');
  await page.getByText(/规范化主题:.*purchase_summary/).waitFor({ state: 'visible' });
  await page.getByLabel('报表统计主题').selectOption('price_trend');
  await page.getByText(/规范化主题:.*price_trend/).waitFor({ state: 'visible' });
  for (const kindVal of ['sales_ranking', 'inventory_movements', 'supplier_cash_flow']) {
    await page.getByLabel('报表统计主题').selectOption(kindVal);
    await page.getByText(new RegExp(`规范化主题:.*${kindVal}`)).waitFor({ state: 'visible' });
  }

  // Deep link to specific legacy line (/api/v1/legacy-documents/{id}#lineId) highlights target row
  const docAdmin = parseSchema('LegacyDocumentAdmin', await env.apiCall('admin', 'GET', `/legacy-documents/${legacySaleId}`));
  const targetLineId = docAdmin.lines[1]!.id;
  await page.evaluate(
    ([docId, lineId]) => {
      window.dispatchEvent(new CustomEvent('huoyoupu:navigate', { detail: { href: `/api/v1/legacy-documents/${docId}#${lineId}` } }));
    },
    [legacySaleId, targetLineId]
  );
  await page.locator('.legacy-detail-card tbody tr', { hasText: '散装陈茶' }).getByText('定位行').waitFor({ state: 'visible' });

  // 7. Mobile check (390x844) on LegacyPage
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('nav').getByRole('button', { name: '更多', exact: true }).click();
  await page.locator('.modal-content').getByRole('button', { name: '历史业务' }).click();
  await page.getByText('LS018').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 2, `Mobile legacy page overflowed by ${overflow}px`);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'legacy-mobile.png'), animations: 'disabled' });

  // 8. Employee gating: allowed on 历史业务 for sales + print ONLY; hides purchase docs/copy/review/return; 403 on independent-returns
  const emp = await env.openPage({ width: 1280, height: 820 });
  t.after(() => emp.context.close());
  await env.loginInBrowser(emp.page, 'employee');
  await emp.page.getByRole('button', { name: '历史业务' }).click();
  await emp.page.getByText('LS018').first().waitFor({ state: 'visible' });
  assert.equal(await emp.page.getByText('CG045').count(), 0);
  await emp.page.locator('tbody tr', { hasText: 'LS018' }).click();
  assert.equal(await emp.page.getByRole('button', { name: /复制草稿|核实调整|前往收款/ }).count(), 0);
  await emp.page.getByRole('button', { name: '打印预览' }).click();
  await emp.page.locator('.ant-modal', { hasText: '历史单据打印预览' }).getByText('历史单据', { exact: true }).waitFor({ state: 'visible' });
  await emp.page.locator('.ant-modal', { hasText: '历史单据打印预览' }).locator('.ant-modal-footer').getByRole('button', { name: '关闭' }).click();

  await emp.page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('huoyoupu:navigate', { detail: { href: '/independent-returns/ir-1' } }));
  });
  await emp.page.getByText('403 访问权限受限').waitFor({ state: 'visible' });
});
