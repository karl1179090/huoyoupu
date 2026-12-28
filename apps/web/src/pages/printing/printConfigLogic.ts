import type { PrintConfig } from '../../api/types.js';

export type PrintPaper = PrintConfig['paper'];
export type PrintColumn = PrintConfig['columns'][number];

export const ALLOWED_HEADER_FIELDS = [
  { field: 'companyName', label: '企业名称' },
  { field: 'companyPhone', label: '企业电话' },
  { field: 'companyAddress', label: '企业地址' },
  { field: 'orderNo', label: '订单编号' },
  { field: 'confirmedAt', label: '确认时间' },
  { field: 'customerName', label: '客户名称' },
  { field: 'customerPhone', label: '客户电话' },
  { field: 'contactName', label: '联系人' },
  { field: 'phone', label: '配送电话' },
  { field: 'deliveryAddress', label: '收货地址' },
] as const;

export type HeaderFieldKey = (typeof ALLOWED_HEADER_FIELDS)[number]['field'];

export const ALLOWED_FOOTER_FIELDS = [
  { field: 'customerSignature', label: '客户签名' },
  { field: 'deliverySignature', label: '配送' },
  { field: 'issuerName', label: '开单人' },
  { field: 'companyPhone', label: '联系电话' },
] as const;

export const ALLOWED_COLUMN_FIELDS = [
  { field: 'lineNo', label: '序号', defaultWidth: 10, defaultAlign: 'center' },
  { field: 'productCode', label: '商品编码', defaultWidth: 26, defaultAlign: 'left' },
  { field: 'productName', label: '商品名称', defaultWidth: 60, defaultAlign: 'left' },
  { field: 'quantity', label: '数量', defaultWidth: 10, defaultAlign: 'right' },
  { field: 'unitName', label: '单位', defaultWidth: 12, defaultAlign: 'center' },
  { field: 'specification', label: '规格', defaultWidth: 13, defaultAlign: 'center' },
  { field: 'unitPrice', label: '单价', defaultWidth: 18, defaultAlign: 'right' },
  { field: 'netAmount', label: '总价', defaultWidth: 22, defaultAlign: 'right' },
  { field: 'remark', label: '备注', defaultWidth: 40, defaultAlign: 'left' },
  { field: 'warehouseName', label: '发货仓库', defaultWidth: 24, defaultAlign: 'left' },
] as const;

export function makeColumn({field, label, defaultWidth, defaultAlign}: typeof ALLOWED_COLUMN_FIELDS[number]): PrintColumn {
  return {field, label, widthMm: defaultWidth, align: defaultAlign};
}

export function getDispatchConfig(): PrintConfig {
  return {
    layout: 'dispatch', fontSizePt: 10, minRowHeightMm: 6, showRemark: true,
    paper: {
      size: 'custom', orientation: 'landscape', widthMm: 240, heightMm: 93,
      marginMm: 0, marginsMm: { top: 0, right: 0, bottom: 2, left: 0 },
    },
    headerFields: ['customerName', 'customerPhone', 'confirmedAt', 'orderNo'],
    footerFields: ALLOWED_FOOTER_FIELDS.map(item => item.field),
    columns: ALLOWED_COLUMN_FIELDS.filter(column => column.field !== 'warehouseName').map(makeColumn),
  };
}

export type ColumnFieldKey = (typeof ALLOWED_COLUMN_FIELDS)[number]['field'];

export const FORBIDDEN_COLUMN_FIELDS = ['costAmount', 'salesCostAmount', 'grossProfit', 'profitRate', 'receiptCost'];

export function getPaperDimensions(paper: PrintPaper): { widthMm: number; heightMm: number } {
  let rawW = 210;
  let rawH = 297;
  if (paper.size === 'A4') {
    rawW = 210;
    rawH = 297;
  } else if (paper.size === 'A5') {
    rawW = 148;
    rawH = 210;
  } else if (paper.size === 'custom') {
    rawW = paper.widthMm ?? 210;
    rawH = paper.heightMm ?? 297;
  }

  // Consistent with backend printing geometry:
  // In landscape mode, width is the larger dimension and height is the smaller dimension.
  // Continuous needle paper (241mm x 93mm) is horizontally fed (width 241mm, height 93mm).
  if (paper.orientation === 'landscape') {
    return {
      widthMm: Math.max(rawW, rawH),
      heightMm: Math.min(rawW, rawH),
    };
  }
  return {
    widthMm: Math.min(rawW, rawH),
    heightMm: Math.max(rawW, rawH),
  };
}

/**
 * Continuous tractor-feed needle printer paper preset (241mm x 93mm, two-part continuous slip)
 */
export const NEEDLE_PRINTER_PAPER_PRESET = {
  name: '针式打印二等分单 (241×93mm)',
  paper: {
    size: 'custom' as const,
    orientation: 'landscape' as const,
    widthMm: 241,
    heightMm: 93,
    marginMm: 5,
  },
  minRowHeightMm: 6,
};

/**
 * Dynamic CSS @page size rule based on paper size and orientation
 */
export function getPageSizeRule(paper: PrintPaper): string {
  const orientation = paper.orientation === 'landscape' ? 'landscape' : 'portrait';
  if (paper.size === 'A4') return `A4 ${orientation}`;
  if (paper.size === 'A5') return `A5 ${orientation}`;
  const dims = getPaperDimensions(paper);
  return `${dims.widthMm}mm ${dims.heightMm}mm`;
}

export function getPrintableWidthMm(paper: PrintPaper): number {
  const { widthMm } = getPaperDimensions(paper);
  const {left, right} = paper.marginsMm ?? {left: paper.marginMm, right: paper.marginMm};
  return Math.max(0, Number((widthMm - left - right).toFixed(10)));
}

export function getTotalColumnsWidthMm(columns: PrintColumn[]): number {
  return Number(columns.reduce((acc, col) => acc + (col.widthMm || 0), 0).toFixed(10));
}

// Match the API's decimal comparison, including values entered in scientific notation.
function exceeds(limit: number, parts: number[]): boolean {
  if (![limit, ...parts].every(Number.isFinite)) return false;
  const values = [limit, ...parts].map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [whole, fraction = ''] = mantissa!.split('.');
    return {digits: BigInt(whole! + fraction), places: fraction.length - Number(exponent)};
  });
  const scale = Math.max(...values.map(value => value.places));
  const [available, ...used] = values.map(({digits, places}) => digits * 10n ** BigInt(scale - places));
  return used.reduce((sum, value) => sum + value, 0n) > available!;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  canPreview: boolean;
}

export function validatePrintConfig(config: PrintConfig): ValidationResult {
  const errors: string[] = [];
  const { paper, headerFields, footerFields, columns, minRowHeightMm, fontSizePt } = config;
  if (!paper) return { valid: false, errors: ['缺少纸张配置'], canPreview: false };
  const within = (value: number | undefined, min: number, max: number) =>
    value !== undefined && Number.isFinite(value) && value >= min && value <= max;
  const {widthMm, heightMm} = getPaperDimensions(paper);
  if (!['A4', 'A5', 'custom'].includes(paper.size) || !['portrait', 'landscape'].includes(paper.orientation)) {
    errors.push('不支持的纸型或方向');
  }
  if (paper.size === 'custom') {
    if (!within(paper.widthMm, 50, 420)) errors.push('自定义纸张宽度 (widthMm) 必须在 50 到 420 mm 之间');
    if (!within(paper.heightMm, 50, 600)) errors.push('自定义纸张高度 (heightMm) 必须在 50 到 600 mm 之间');
  } else if ((paper.widthMm !== undefined && paper.widthMm !== widthMm) ||
             (paper.heightMm !== undefined && paper.heightMm !== heightMm)) {
    errors.push('标准纸型的宽高与纸张方向不符');
  }

  if (!within(paper.marginMm, 0, 50)) errors.push('统一边距 (marginMm) 必须在 0 到 50 mm 之间');
  const {marginMm: m} = paper;
  const {left, right, top, bottom} = paper.marginsMm ?? {left: m, right: m, top: m, bottom: m};
  if (paper.marginsMm && ![left, right, top, bottom].every(side => within(side, 0, 50))) {
    errors.push('四边边距均须填写，范围为 0 到 50 mm');
  }
  if (!within(minRowHeightMm, 3, 50)) errors.push('最小行高 (minRowHeightMm) 必须在 3 到 50 mm 之间');
  if (fontSizePt !== undefined && !within(fontSizePt, 6, 36)) errors.push('字号必须在 6 到 36 pt 之间');
  if (exceeds(heightMm, [top, bottom, minRowHeightMm])) errors.push('扣除上下边距后可打印高度不足最小行高');

  if (!Array.isArray(headerFields) || headerFields.some(key => !ALLOWED_HEADER_FIELDS.some(f => f.field === key))) {
    errors.push('含不支持的表头字段');
  } else if (new Set(headerFields).size !== headerFields.length) errors.push('表头字段不能重复');
  if (footerFields !== undefined) {
    if (!Array.isArray(footerFields) || footerFields.some(key => !ALLOWED_FOOTER_FIELDS.some(f => f.field === key))) {
      errors.push('含不支持的页脚字段');
    } else if (new Set(footerFields).size !== footerFields.length) errors.push('页脚字段不能重复');
  }
  if (!Array.isArray(columns) || !columns.length) {
    errors.push('打印表格必须至少配置一列');
    return {valid: false, canPreview: false, errors};
  }
  if (new Set(columns.map(column => column.field)).size !== columns.length) errors.push('明细字段不能重复');
  for (const column of columns) {
    if (FORBIDDEN_COLUMN_FIELDS.includes(column.field)) errors.push('单据打印严禁包含成本与毛利字段');
    else if (!ALLOWED_COLUMN_FIELDS.some(f => f.field === column.field)) errors.push('含不支持的明细字段');
    if (!within(column.widthMm, 0, 400) || column.widthMm === 0) {
      errors.push('列「' + (column.label || column.field) + '」宽度必须大于 0 且不超过 400 mm');
    }
    if (typeof column.label !== 'string' || [...column.label].length > 80) errors.push('列标题最多 80 个字符');
    if (!['left', 'center', 'right'].includes(column.align)) errors.push('请选择有效的对齐方式');
  }

  // Show the actual overhang while still preventing a save.
  const canPreview = errors.length === 0;
  if (exceeds(widthMm, [left, right, ...columns.map(column => column.widthMm)])) {
    errors.push('列宽总和 ' + getTotalColumnsWidthMm(columns) + ' mm 超出可打印宽度 ' + getPrintableWidthMm(paper) + ' mm');
  }
  return { valid: errors.length === 0, errors, canPreview };
}

export function getDefaultPrintConfig(): PrintConfig {
  return {
    paper: {
      size: 'A4',
      orientation: 'portrait',
      marginMm: 10,
    },
    headerFields: [
      'companyName',
      'companyPhone',
      'orderNo',
      'confirmedAt',
      'customerName',
      'contactName',
      'phone',
      'deliveryAddress',
    ],
    columns: [
      { field: 'productName', label: '商品名称', widthMm: 45, align: 'left' },
      { field: 'specification', label: '规格型号', widthMm: 25, align: 'left' },
      { field: 'warehouseName', label: '发货仓库', widthMm: 24, align: 'left' },
      { field: 'unitName', label: '单位', widthMm: 16, align: 'center' },
      { field: 'quantity', label: '数量', widthMm: 20, align: 'right' },
      { field: 'unitPrice', label: '单价', widthMm: 25, align: 'right' },
      { field: 'netAmount', label: '金额', widthMm: 25, align: 'right' },
    ],
    minRowHeightMm: 8,
    showRemark: true,
  };
}

export function detectClientPlatform(): 'desktop_web' | 'mobile_web' {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop_web';
  }
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isSmallScreen = window.innerWidth > 0 && window.innerWidth <= 768;
  return isMobileUA || isSmallScreen ? 'mobile_web' : 'desktop_web';
}
