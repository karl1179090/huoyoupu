import {parseSchema, type SchemaValue} from '@huoyoupu/contracts';
import {AppError} from '../../lib/errors.js';

function invalid(message: string): never {
  throw new AppError('PRINT_LAYOUT_INVALID', 422, message);
}

// Compare dimensions at a common decimal scale, even for exponent-form JSON numbers.
function exceeds(limit: number, parts: number[]): boolean {
  const values = [limit, ...parts].map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [whole, fraction = ''] = mantissa!.split('.');
    return {digits: BigInt(whole! + fraction), places: fraction.length - Number(exponent)};
  });
  const scale = Math.max(...values.map(value => value.places));
  const [available, ...used] = values.map(({digits, places}) => digits * 10n ** BigInt(scale - places));
  return used.reduce((sum, value) => sum + value, 0n) > available!;
}

export function validatePrintConfig(input: unknown): SchemaValue<'PrintConfig'> {
  const config = parseSchema('PrintConfig', input);
  const {paper, columns, minRowHeightMm} = config;
  const dimensions = paper.size === 'A4' ? [210, 297] : paper.size === 'A5' ? [148, 210] : [paper.widthMm!, paper.heightMm!];
  const landscape = paper.orientation === 'landscape';
  const width = landscape ? Math.max(...dimensions) : Math.min(...dimensions);
  const height = landscape ? Math.min(...dimensions) : Math.max(...dimensions);
  if (paper.size !== 'custom' && (
    (paper.widthMm !== undefined && paper.widthMm !== width) ||
    (paper.heightMm !== undefined && paper.heightMm !== height)
  )) invalid('标准纸型不能指定矛盾宽高');

  if (new Set(columns.map(column => column.field)).size !== columns.length) invalid('打印明细字段不能重复');
  const {marginMm, marginsMm} = paper;
  const {top, right, bottom, left} = marginsMm ?? {top: marginMm, right: marginMm, bottom: marginMm, left: marginMm};
  if (exceeds(height, [top, bottom, minRowHeightMm])) invalid('扣除上下边距后的可打印高度不足最小行高');
  if (exceeds(width, [left, right, ...columns.map(column => column.widthMm)])) invalid('列宽总和超出扣除左右边距后的可打印宽度');
  return config;
}
