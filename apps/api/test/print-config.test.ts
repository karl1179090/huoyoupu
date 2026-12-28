import assert from 'node:assert/strict';
import test from 'node:test';
import {ContractValidationError, type SchemaValue} from '@huoyoupu/contracts';
import {AppError} from '../src/lib/errors.js';
import {validatePrintConfig} from '../src/modules/printing/config.js';
import {printConfig} from './printing-fixtures.js';

const margins = {top: 40.1, right: 9.2, bottom: 46.9, left: 40.8};
const config: SchemaValue<'PrintConfig'> = {
  ...printConfig,
  layout: 'dispatch',
  paper: {size: 'custom', orientation: 'landscape', widthMm: 240, heightMm: 93, marginMm: 0, marginsMm: margins},
  fontSizePt: 10,
};
const withMargins = (changes: Partial<typeof margins>) => ({
  ...config, paper: {...config.paper, marginsMm: {...margins, ...changes}},
});

function invalidLayout(input: unknown, reason: RegExp) {
  assert.throws(() => validatePrintConfig(input), error =>
    error instanceof AppError && error.code === 'PRINT_LAYOUT_INVALID' &&
    error.status === 422 && reason.test(error.message));
}

test('four margins override the legacy margin, with exact decimal fit on both axes', () => {
  // 240 - (40.8 + 9.2) = 190 mm; 93 - (40.1 + 46.9) = 6 mm.
  for (const marginMm of [0, 50]) {
    const exact = {...config, paper: {...config.paper, marginMm}};
    assert.deepEqual(validatePrintConfig(exact), exact);
  }
  for (const side of ['left', 'right'] as const) {
    invalidLayout(withMargins({[side]: margins[side] + 1e-12}), /宽度/);
  }
  for (const side of ['top', 'bottom'] as const) {
    invalidLayout(withMargins({[side]: margins[side] + 1e-12}), /行高/);
  }
  invalidLayout({...config, paper: {...config.paper, orientation: 'portrait'}}, /宽度/);
  invalidLayout({...config, columns: [...config.columns, {field: 'lineNo', label: '序号', widthMm: 1e-16, align: 'center'}]}, /宽度/);
  invalidLayout({...config, minRowHeightMm: 6.000000000000001}, /行高/);
});

test('standard sizes follow orientation, old templates use the uniform margin and do not gain defaults', () => {
  const a5 = {...printConfig, paper: {size: 'A5', orientation: 'landscape', marginMm: 10, widthMm: 210, heightMm: 148}};
  const old = {...printConfig, paper: {size: 'custom', orientation: 'landscape', widthMm: 241, heightMm: 93, marginMm: 5}};
  for (const input of [printConfig, a5, old]) {
    const before = structuredClone(input);
    assert.deepEqual(validatePrintConfig(input), before);
  }
  invalidLayout({...a5, paper: {...a5.paper, heightMm: 210}}, /标准纸型/);
  invalidLayout({...a5, paper: {...a5.paper, marginMm: 10.001}}, /宽度/);
  invalidLayout({...old, paper: {...old.paper, marginMm: 44}}, /行高/);
  invalidLayout({...config, columns: [...config.columns, {...config.columns[0], widthMm: 1}]}, /重复/);
});

test('the contract rejects invalid dimensions, margins, fonts and non-public fields before layout validation', () => {
  for (const fontSizePt of [6, 36]) assert.equal(validatePrintConfig({...config, fontSizePt}).fontSizePt, fontSizePt);
  for (const patch of [
    {widthMm: 49}, {widthMm: 421}, {heightMm: 49}, {heightMm: 601},
    {marginMm: 51}, {marginsMm: {left: 5}}, {marginsMm: {...margins, right: 51}}, {marginsMm: {...margins, top: -1}},
  ]) {
    assert.throws(() => validatePrintConfig({...config, paper: {...config.paper, ...patch}}), ContractValidationError);
  }
  for (const patch of [
    {fontSizePt: 5.99}, {fontSizePt: 36.01}, {fontSizePt: '10'}, {minRowHeightMm: 2}, {minRowHeightMm: 51},
    {columns: [{...config.columns[0], widthMm: 0}]}, {headerFields: ['phone', 'phone']}, {footerFields: ['issuerName', 'issuerName']},
  ]) assert.throws(() => validatePrintConfig({...config, ...patch}), ContractValidationError);
  for (const field of ['receiptAmount', 'balanceAmount', 'outstandingAmount', 'availableBalance', 'costAmount', 'grossProfit']) {
    for (const patch of [{headerFields: [field]}, {footerFields: [field]}, {columns: [{...config.columns[0], field}]}]) {
      assert.throws(() => validatePrintConfig({...config, ...patch}), ContractValidationError);
    }
  }
});
