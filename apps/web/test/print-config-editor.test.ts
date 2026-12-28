import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import {
  getDispatchConfig, getDefaultPrintConfig, getPrintableWidthMm,
  getTotalColumnsWidthMm, NEEDLE_PRINTER_PAPER_PRESET, validatePrintConfig,
} from '../src/pages/printing/printConfigLogic.js';

test('出货单九列、四边覆盖、几何边界与客户联白名单', () => {
  const config = getDispatchConfig();
  assert.deepEqual(parseSchema('PrintConfig', config), config);
  assert.deepEqual(config.columns.map(c => c.label), ['序号','商品编码','商品名称','数量','单位','规格','单价','总价','备注']);
  assert.deepEqual(config.columns.map(c => c.widthMm), [10,26,60,10,12,13,18,22,40]);
  assert.equal(getTotalColumnsWidthMm(config.columns), 211);
  assert.equal(validatePrintConfig(config).valid, true);
  config.paper.marginMm = 50;
  const margins = config.paper.marginsMm!;
  margins.left = 14.9;
  margins.right = 14.1;
  assert.equal(getPrintableWidthMm(config.paper), 211);
  assert.equal(validatePrintConfig(config).valid, true);
  margins.right = 14.1000000000001;
  assert.equal(validatePrintConfig(config).valid, false);
  assert.equal(validatePrintConfig(config).canPreview, true);
  margins.right = 0;
  margins.bottom = 40;
  margins.top = 48;
  assert.match(validatePrintConfig(config).errors.join(), /高度/);
  margins.top = 47;
  assert.equal(validatePrintConfig(config).valid, true);
  for (const patch of [
    {fontSizePt: 5.9}, {fontSizePt: 36.1}, {minRowHeightMm: 2}, {minRowHeightMm: 51},
    {headerFields: ['customerName', 'customerName']}, {footerFields: ['balance']},
    {headerFields: ['paidAmount']}, {columns: [{...config.columns[0], field: 'grossProfit'}]},
    {columns: [config.columns[0], config.columns[0]]}, {columns: []},
    {paper: {...config.paper, widthMm: 49}}, {paper: {...config.paper, marginsMm: {left: 0}}},
  ]) {
    assert.equal(validatePrintConfig(Object.assign({}, config, patch)).valid, false, JSON.stringify(patch));
  }
});

test('旧版 A4、A5 和 241 × 93 mm 保持原配置', () => {
  const config = getDefaultPrintConfig();
  for (const paper of [config.paper, {...config.paper, size: 'A5' as const, orientation: 'landscape' as const},
    NEEDLE_PRINTER_PAPER_PRESET.paper]) {
    const old = {...config, paper};
    const before = structuredClone(old);
    assert.equal(validatePrintConfig(old).valid, true);
    assert.deepEqual(old, before);
    assert.equal(old.layout, undefined);
    assert.equal(old.fontSizePt, undefined);
  }
});
