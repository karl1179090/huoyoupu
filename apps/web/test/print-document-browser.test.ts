import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { build } from 'vite';
import type { OrderLinePublic, PrintConfig, PrintData } from '../src/api/types.js';

const dispatch: PrintConfig = {
  layout: 'dispatch', fontSizePt: 10, minRowHeightMm: 6, showRemark: true,
  paper: {
    size: 'custom', orientation: 'landscape', widthMm: 240, heightMm: 93,
    marginMm: 0, marginsMm: {top: 0, right: 0, bottom: 2, left: 0},
  },
  headerFields: ['customerName', 'customerPhone', 'confirmedAt', 'orderNo'],
  footerFields: ['customerSignature', 'deliverySignature', 'issuerName', 'companyPhone'],
  columns: [
    {field: 'lineNo', label: '序号', widthMm: 10, align: 'center'},
    {field: 'productCode', label: '商品编码', widthMm: 26, align: 'left'},
    {field: 'productName', label: '商品名称', widthMm: 60, align: 'left'},
    {field: 'quantity', label: '数量', widthMm: 10, align: 'right'},
    {field: 'unitName', label: '单位', widthMm: 12, align: 'center'},
    {field: 'specification', label: '规格', widthMm: 13, align: 'center'},
    {field: 'unitPrice', label: '单价', widthMm: 18, align: 'right'},
    {field: 'netAmount', label: '总价', widthMm: 22, align: 'right'},
    {field: 'remark', label: '备注', widthMm: 40, align: 'left'},
  ],
};

function line(productName: string, overrides: Partial<OrderLinePublic> = {}): OrderLinePublic {
  const extra = { grossProfit: '588.88', costAmount: '777.77' };
  return {
    id: 'line', productId: 'product', productCode: '0012', productName, specification: '500ml',
    warehouseName: '东仓', warehouseId: 'east', unitName: '瓶', unitId: 'bottle',
    kind: 'normal', readOnly: false, quantity: 1, quantityBase: 1, multiplierBase: 1,
    unitPrice: '10.00', netAmount: '10.00', subtotalAmount: '10.00', discountAllocatedAmount: '0.00',
    returnedQuantityBase: 0, remark: '', ...extra, ...overrides,
  };
}

function sample(no: number, lines: OrderLinePublic[], total: string): PrintData {
  const time = '2026-12-26T23:35:00Z';
  const extra = { paidAmount: '666.66', creditAmount: '999.99', balance: '888.88' };
  return {
    config: dispatch, templateVersionId: 'example', templateVersionNo: 1, isCurrentOrderRevision: true,
    company: {name: '东街商行', version: 1, phone: '020-00000000', address: '样例路八号'},
    order: {
      id: String(no), orderNo: 'XS122800' + no, status: 'confirmed', version: 1,
      revisionId: String(no), revisionNo: 1, customerId: String(no), customerPhone: '138****0000',
      deliverySnapshot: {customerName: ['春和便利店', '湖畔超市', '西街小铺'][no - 1]!,
        phone: '137****1234', address: '示例街三号', contactName: '小方'},
      confirmedAt: time, createdAt: time, updatedAt: time, deliveryStatus: 'not_delivered',
      deliveredAt: null, issuerName: '小周', isCurrentRevision: true, currentRevisionPrintStatus: 'not_requested',
      lines, subtotalAmount: total, totalAmount: total, discountAmount: '0.00', roundOffAmount: '0.00',
      returnAmount: '0.00', remark: '下午送达', ...extra,
    },
  };
}

function batch() {
  const first = sample(1, [
    line('茉莉绿茶', {quantity: 2, quantityBase: 24, multiplierBase: 12, unitName: '件', unitPrice: '35.00',
      subtotalAmount: '70.00', netAmount: '66.50', discountAllocatedAmount: '3.50', remark: '轻放'}),
    line('山泉水', {productCode: '0025', quantity: 3, quantityBase: 3, subtotalAmount: '30.00',
      netAmount: '28.50', discountAllocatedAmount: '1.50'}),
  ], '95.00');
  Object.assign(first.order, {subtotalAmount: '100.00', discountAmount: '4.99', roundOffAmount: '0.01'});
  const drinks = ['原味乌龙茶', '桂花乌龙茶', '青柠苏打水', '鲜榨橙汁', '蜂蜜柚子茶', '低糖椰汁'];
  const second = sample(2, drinks.flatMap((name, i) => {
    const productName = i === 0 ? '高山原叶冷萃无糖原味乌龙茶（家庭分享装）' : name;
    const productCode = '003' + i;
    return [line(productName, {productCode, remark: '东仓装车'}),
      line(productName, {productCode, warehouseName: '西仓', warehouseId: 'west', remark: '西仓装车'})];
  }), '120.00');
  second.order.remark = '分两仓装车，核对后一起送达';
  // The locked historical quantity uses its base unit. A one-cent discount on two
  // equally priced editable lines has already been allocated to the first one.
  const third = sample(3, [
    line('白桃气泡水', {productCode: '0042', quantity: null, quantityBase: 7,
      kind: 'derived', readOnly: true, netAmount: '70.00', subtotalAmount: '70.00'}),
    line('柠檬红茶', {productCode: '0043', discountAllocatedAmount: '0.01', netAmount: '9.99'}),
    line('青梅绿茶', {productCode: '0044'}),
  ], '89.99');
  third.order.subtotalAmount = '90.00';
  third.order.roundOffAmount = '0.01';
  third.order.remark = '送至一楼收货处';
  return [first, second, third];
}

// Compile only the real component, using no app login, API server, or database.
async function mount(page: Page) {
  const entry = fileURLToPath(new URL('print-document-entry.tsx', import.meta.url));
  const built = await build({
    configFile: false, logLevel: 'error', esbuild: {jsx: 'automatic'},
    build: {write: false, lib: {entry, name: 'PaperTest', formats: ['iife']}},
    define: {'process.env.NODE_ENV': JSON.stringify('production')},
    plugins: [{
      name: 'paper-test',
      resolveId: id => id === entry ? entry : null,
      load: id => id !== entry ? null : `
        import { createRoot } from 'react-dom/client';
        import '../src/styles/index.css';
        import '../src/pages/printing/printing.css';
        import { PrintDocument } from '../src/pages/printing/PrintDocument';
        const root = createRoot(document.getElementById('root'));
        window.renderDocument = (items, previewOnly) => new Promise(resolve => {
          root.render(<main style={{height: 100, overflow: 'hidden'}}>
            <aside>管理面板</aside>
            <PrintDocument items={items} previewOnly={previewOnly} onReady={resolve} />
          </main>);
        });
      `,
    }],
  });
  await page.setContent('<!DOCTYPE html><html lang="zh-CN"><title>货友铺 · 短幅出货单样张</title><body><div id="root"></div><div>无关弹窗</div></body></html>');
  for (const bundle of Array.isArray(built) ? built : [built]) {
    assert.ok('output' in bundle);
    const {output} = bundle;
    for (const file of output) {
      if (file.type === 'chunk') await page.addScriptTag({content: file.code});
      else if (file.fileName.endsWith('.css')) await page.addStyleTag({content: String(file.source)});
    }
  }
  return (items: PrintData[], previewOnly = false) => page.evaluate(({items, previewOnly}) => {
    const driver = window as Window & {renderDocument?: (items: PrintData[], preview: boolean) => Promise<number>};
    return driver.renderDocument!(items, previewOnly);
  }, {items, previewOnly});
}

async function verifyPdf(page: Page, count: number, path?: string, expectedMm = [240, 93]) {
  const pdf = await page.pdf({path, preferCSSPageSize: true, displayHeaderFooter: false});
  const info = execFileSync('pdfinfo', ['-'], {input: pdf, encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}});
  assert.equal(Number(info.match(/Pages:\s+(\d+)/)?.[1]), count);
  const dimensions = info.match(/Page size:\s+([\d.]+) x ([\d.]+)/);
  assert.ok(dimensions);
  expectedMm.forEach((value, i) => assert.ok(Math.abs(Number(dimensions[i+1]) * 25.4 / 72 - value) < .5));
  const text = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'});
  assert.doesNotMatch(text, /管理面板|无关弹窗|收款|抵扣|余额|欠款|毛利|成本|588\.88|777\.77|666\.66|999\.99|888\.88/);
  return text.split('\f').map(s => s.replace(/\s/g, '')).filter(Boolean);
}

test('real paper pagination, PDF and preview', async t => {
  const edge = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'].find(existsSync);
  const browser = await chromium.launch({executablePath: edge});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const render = await mount(page);
  const sheets = page.locator('.printable-sheet');
  await t.test('three orders, four sheets, all nine columns and one total per order', async () => {
    const items = batch();
    assert.equal(await render(items), 4);
    assert.deepEqual(await sheets.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-order-no'))),
      ['XS1228001', 'XS1228002', 'XS1228002', 'XS1228003']);
    assert.deepEqual(await sheets.first().locator('th').allTextContents(), dispatch.columns.map(c => c.label));
    assert.deepEqual(await sheets.first().locator('tfoot tr:first-child td').allTextContents(),
      ['合计', '5', '', '', '', '95.00', '']);
    assert.deepEqual(await page.locator('article[data-order-no="XS1228002"] tbody tr td:first-child').allTextContents(),
      Array.from({length: 12}, (_, i) => String(i+1)));
    assert.equal(await sheets.last().locator('tbody tr:first-child td:first-child').textContent(), '1');
    assert.ok(await sheets.evaluateAll(nodes => nodes.every(el => {
      const area = el.querySelector('.paper-area')!.getBoundingClientRect();
      const content = el.querySelector('.paper-content')!.getBoundingClientRect();
      return content.bottom <= area.bottom && content.left >= area.left && content.right <= area.right;
    })));
    const pdf = await verifyPdf(page, 4, process.env.HYP_PAPER_SAMPLE);
    assert.equal(pdf.length, 4);
    for (const sheet of pdf) {
      assert.match(sheet, /客户电话138\*\*\*\*0000/);
      assert.match(sheet, /出库日期2026-12-27/);
      assert.match(sheet, /序号商品编码商品名称数量单位规格单价总价备注/);
    }
    assert.match(pdf[0]!, /0012茉莉绿茶2件.*66.50.*0025山泉水3瓶.*28.50合计595.00/);
    assert.doesNotMatch(pdf[1]!, /合计|客户签名|分两仓装车/);
    assert.match(pdf[2]!, /合计12120.00备注分两仓装车.*客户签名配送开单人小周联系电话/);
    assert.match(pdf[3]!, /0042白桃气泡水7瓶.*柠檬红茶.*9\.99.*青梅绿茶.*10\.00合计989\.99/);
  });

  await t.test('a single oversized row and an oversized note continue without truncation', async () => {
    const name = '山茶'.repeat(250) + '商品末尾';
    const item = sample(1, [line(name)], '10.00');
    item.order.remark = '核对包装'.repeat(250) + '整单末尾';
    const count = await render([item]);
    assert.ok(count > 2);
    assert.equal((await sheets.locator('tbody tr:not(.paper-note) td:nth-child(3)').allTextContents()).join(''), name);
    assert.equal((await sheets.locator('.paper-note span').allTextContents()).join(''), item.order.remark);
    const pdf = await verifyPdf(page, count);
    assert.equal(pdf.length, count);
    for (const char of ['山', '茶', '核', '对', '包', '装']) {
      assert.equal(pdf.join('').split(char).length - 1, 250);
    }
    assert.ok(pdf.join('').includes('商品末尾'));
    assert.match(pdf.at(-1)!, /整单末尾.*客户签名/);
    assert.equal(pdf.join('').match(/合计/g)?.length, 1);
  });

  await t.test('legacy sizes, warehouse, original timestamp, remarks and common margin', async () => {
    const papers: PrintConfig['paper'][] = [
      {size: 'A4', orientation: 'portrait', marginMm: 10},
      {size: 'A5', orientation: 'portrait', marginMm: 8},
      {size: 'custom', orientation: 'landscape', widthMm: 241, heightMm: 93, marginMm: 5},
    ];
    for (const paper of papers) {
      const item = batch()[0]!;
      item.config = {
        paper, headerFields: ['orderNo', 'confirmedAt', 'phone'], minRowHeightMm: 6, showRemark: false,
        columns: [{field: 'warehouseName', label: '发货仓', widthMm: 25, align: 'left'}, dispatch.columns[2]!,
          dispatch.columns[3]!, dispatch.columns[7]!],
      };
      assert.equal(await render([item]), 1);
      const dimensions = paper.size === 'A4' ? [210, 297] : paper.size === 'A5' ? [148, 210] : [241, 93];
      const pdf = await verifyPdf(page, 1, undefined, dimensions);
      assert.match(pdf[0]!, /销售商品配送单.*2026-12-2707:35:00.*东仓.*应收合计/);
      assert.match(pdf[0]!, /收货电话137\*\*\*\*1234/);
      assert.doesNotMatch(pdf[0]!, /客户电话|下午送达|出货单|序号/);
    }
  });

  await t.test('configurable columns and footer, two distinct phones, missing historical snapshots', async () => {
    const item = batch()[0]!;
    item.config = {
      ...dispatch, headerFields: ['phone', 'customerPhone'], footerFields: ['companyPhone'],
      columns: [dispatch.columns[7]!, dispatch.columns[2]!, dispatch.columns[3]!, dispatch.columns[1]!],
    };
    item.order.lines[0]!.productCode = null;
    assert.equal(await render([item]), 1);
    assert.deepEqual(await sheets.locator('tbody tr:first-child td').allTextContents(), ['66.50', '茉莉绿茶', '2', '']);
    const pdf = await verifyPdf(page, 1);
    assert.match(pdf[0]!, /配送电话137\*\*\*\*1234客户电话138\*\*\*\*0000.*总价商品名称数量商品编码.*合计数量5金额95.00/);
    assert.doesNotMatch(pdf[0]!, /客户签名|开单人|出库日期|XS1228001/);
  });

  await t.test('mobile settings preview isolates @page and refuses impossible layouts', async () => {
    await page.setViewportSize({width: 375, height: 760});
    assert.equal(await render(batch(), true), 4);
    assert.equal(await page.locator('#dynamic-order-print-page-style').count(), 0);
    assert.equal(await sheets.count(), 4);
    const item = batch()[0]!;
    item.config = {...dispatch, fontSizePt: 36};
    assert.equal(await render([item], true), 0);
    assert.match(await page.getByRole('alert').innerText(), /纸型/);
  });

  await t.test('missing company info is a screen warning only', async () => {
    const item = batch()[0]!;
    item.company.phone = '';
    item.config = {...dispatch, columns: [dispatch.columns[2]!], showRemark: false};
    assert.equal(await render([item]), 1);
    assert.match(await page.getByRole('status').innerText(), /管理员/);
    const pdf = await verifyPdf(page, 1);
    assert.doesNotMatch(pdf[0]!, /管理员|下午送达/);
  });
});
