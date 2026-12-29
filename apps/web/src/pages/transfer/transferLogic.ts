import type {
  SalesImportData,
  SalesImportLine,
  SpreadsheetFormat,
  SpreadsheetIssue,
  SpreadsheetKind,
  TransferBatchSummary,
  TransferImportBatch,
  TransferImportItem,
  TransferImportStatus,
} from '../../api/types.js';

export const MAX_TRANSFER_FILE_BYTES = 4 * 1024 * 1024;

export const TRANSFER_KIND_LABELS: Record<SpreadsheetKind, string> = {
  products: '商品资料',
  salesOrders: '正式销售订单',
  archivedBills: '留档账单',
};

export const TRANSFER_KIND_SHORT: Record<SpreadsheetKind, string> = {
  products: '商品',
  salesOrders: '正式销售',
  archivedBills: '普通留档',
};

export const TRANSFER_STATUS_LABELS: Record<TransferImportStatus, string> = {
  pending: '待提交核对',
  committed: '已提交',
  failed: '存在失败',
};

export const PRICE_SOURCE_LABELS: Record<NonNullable<SalesImportLine['priceSource']>, string> = {
  file: '文件原价',
  manual: '手工修改价',
  history: '最近历史价',
  customer_rule: '客户协议价',
  tier: '客户等级价',
  default: '默认售价',
  legacy: '已核实旧单价',
};

export const UNIT_SOURCE_LABELS: Record<NonNullable<SalesImportLine['unitSource']>, string> = {
  file: '文件单位',
  only_active: '唯一启用单位',
  manual: '手工选定单位',
};

export const WAREHOUSE_SOURCE_LABELS: Record<NonNullable<SalesImportLine['warehouseSource']>, string> = {
  file: '文件仓库',
  batch_default: '批次默认仓',
  only_active: '唯一启用仓',
  manual: '手工选定仓',
};

export const ADDRESS_SOURCE_LABELS: Record<NonNullable<SalesImportData['addressSource']>, string> = {
  default: '客户默认地址',
  file: '文件地址',
  manual: '手工修改地址',
};

export function detectFileFormat(fileName: string): SpreadsheetFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  return null;
}

export function arrayBufferToStandardBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new Error('上传文件不能为空');
  }
  if (bytes.byteLength > MAX_TRANSFER_FILE_BYTES) {
    throw new Error(`上传文件超过 4 MiB 上限（当前 ${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MiB）`);
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function buildPreviewPayload(input: {
  kind: SpreadsheetKind;
  format: SpreadsheetFormat;
  fileName: string;
  contentBase64: string;
  source?: string;
  defaultWarehouseId?: string;
}) {
  const trimmedSource = input.source?.trim();
  return {
    kind: input.kind,
    format: input.format,
    fileName: input.fileName.trim(),
    contentBase64: input.contentBase64,
    ...(trimmedSource ? { source: trimmedSource } : {}),
    // Backend strictly forbids defaultWarehouseId for non-salesOrders imports
    ...(input.kind === 'salesOrders' && input.defaultWarehouseId
      ? { defaultWarehouseId: input.defaultWarehouseId }
      : {}),
  };
}

export function inferBatchStep(batch: TransferImportBatch | null): 0 | 1 | 2 {
  if (!batch) return 0;
  if (batch.status === 'committed') return 2;
  if (batch.summary.committed > 0 || batch.summary.failed > 0) return 2;
  return 1;
}

export function partitionIssues(issues: readonly SpreadsheetIssue[]) {
  const errors = issues.filter(i => i.severity === 'error');
  const warnings = issues.filter(i => i.severity === 'warning');
  return { errors, warnings };
}

export function formatIssueLocation(issue: SpreadsheetIssue): string {
  const parts: string[] = [];
  if (issue.row !== undefined) parts.push(`第 ${issue.row} 行`);
  if (issue.column) parts.push(`[${issue.column}]`);
  return parts.length > 0 ? parts.join(' ') : '整文件';
}

export function hasBlockingIssues(batch: Pick<TransferImportBatch, 'issues' | 'summary'>): boolean {
  if (batch.summary.blocked > 0) return true;
  return batch.issues.some(i => i.severity === 'error');
}

export function isItemEditable(item: Pick<TransferImportItem, 'status'>): boolean {
  return item.status !== 'committed';
}

export function isSalesItemSelectable(item: Pick<TransferImportItem, 'status' | 'issues'>): boolean {
  return item.status !== 'committed' && !item.issues.some(i => i.severity === 'error');
}

export function extractLastErrorIssues(item: Pick<TransferImportItem, 'lastError'>): SpreadsheetIssue[] {
  const details = item.lastError?.details as { issues?: unknown } | undefined;
  if (!details || !Array.isArray(details.issues)) return [];
  return details.issues.filter(
    (x): x is SpreadsheetIssue =>
      Boolean(x && typeof x === 'object' && 'message' in x && 'severity' in x)
  );
}

export function isConfirmSuccess(item: Pick<TransferImportItem, 'status' | 'result'>): boolean {
  return item.status === 'committed' && Boolean(item.result?.id);
}

export function formatBatchOptionLabel(b: TransferBatchSummary): string {
  return `${TRANSFER_KIND_SHORT[b.kind]} · ${b.fileName} · ${TRANSFER_STATUS_LABELS[b.status]}`;
}
