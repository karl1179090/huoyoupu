import * as api from '../../api/client.js';
import type { PrintJob, PrintStatusInput } from '../../api/types.js';

export const resultLabels = {
  requested: '待确认',
  user_confirmed: '已确认出纸',
  user_cancelled: '已取消',
  client_error: '客户端错误',
};

export interface ResultRow {
  job: PrintJob;
  selection: PrintJob['status'];
  retryKey?: string;
  error?: string;
  saved?: boolean;
}

// 只保留用户、任务和本次登记的状态及键，不把订单内容或备注写进浏览器。
function storageKey(actorId: string, job: PrintJob) {
  return 'print-result:' + actorId + ':' + job.id;
}

export function initialRow(actorId: string, job: PrintJob): ResultRow {
  try {
    const stored = sessionStorage.getItem(storageKey(actorId, job));
    if (stored && job.status === 'requested' && !job.note) {
      const [selection, retryKey] = stored.split(':');
      if (retryKey && (selection === 'user_confirmed' || selection === 'user_cancelled' || selection === 'client_error')) {
        return { job, selection, retryKey, error: '上次登记未收到回执，可重试原请求' };
      }
    }
  } catch { /* 禁止本地存储时仍可在当前弹窗中重试。 */ }
  return { job, selection: job.status };
}

export async function saveResult(actorId: string, row: ResultRow): Promise<ResultRow> {
  const { job, selection } = row;
  if (selection === 'requested' || selection === job.status) return row;
  const key = row.retryKey ?? api.generateIdempotencyKey();
  const body: PrintStatusInput = { status: selection, note: job.note };
  const storageId = storageKey(actorId, job);
  try {
    if (job.status === 'requested' && !job.note) sessionStorage.setItem(storageId, selection + ':' + key);
  } catch { /* 同一弹窗内保留原键。 */ }
  try {
    const updated = await api.setPrintJobStatus(job.id, body, key);
    if (updated?.id !== job.id || updated.status !== selection) throw new Error('登记回执不完整');
    try { sessionStorage.removeItem(storageId); } catch { /* 浏览器不支持存储。 */ }
    return { job: updated, selection, saved: true };
  } catch (e) {
    const rejected = e instanceof api.ClientError && e.status < 500 && e.status !== 408 && e.code !== 'OPERATION_IN_PROGRESS';
    if (rejected) {
      try { sessionStorage.removeItem(storageId); } catch { /* 浏览器不支持存储。 */ }
      return { job, selection, error: e.message };
    }
    return { job, selection, retryKey: key, error: '登记结果未知，请重试原请求' };
  }
}

// 避免大批次同时发起 200 次请求，按原有位置保留成功和失败项。
export async function mapLimited<T, U>(items: T[], run: (item: T) => Promise<U>) {
  const results: U[] = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 4) }, worker));
  return results;
}

export async function restoreJobs(job: PrintJob, cursor: string | undefined, limit: number) {
  if (job.batchId) return (await api.getPrintBatch(job.batchId)).jobs;
  const seen = new Set<string>();
  for (;;) {
    if (cursor) {
      if (seen.has(cursor)) throw new Error('打印历史分页游标重复，请刷新后重试');
      seen.add(cursor);
    }
    const page = await api.listPrintJobs(job.orderId, { cursor, limit });
    const latest = page.items.find(item => item.id === job.id);
    if (latest) return [latest];
    if (!page.nextCursor) throw new Error('打印历史已更新，请刷新后重新选择');
    cursor = page.nextCursor;
  }
}

export async function resolveOrderNumbers(jobs: PrintJob[], known: Record<string, string>) {
  const missing = jobs.filter(job => !known[job.orderId]);
  if (!missing.length) return known;
  if (missing.length > 1) {
    try {
      // 批次只带订单 ID，优先通过只读批量接口取回单号。
      const data = await api.previewPrintBatch({
        templateVersionId: missing[0]!.templateVersionId, orderIds: missing.map(job => job.orderId),
      });
      return { ...known, ...Object.fromEntries(data.items.map(({ order }) => [order.id, order.orderNo])) };
    } catch (error) {
      // 已作废的订单、已停用的历史模板不支持预览，仍需允许恢复原任务。
      if (!(error instanceof api.ClientError) || ![404, 409, 422].includes(error.status)) throw error;
    }
  }
  const numbers = await mapLimited(missing, async ({ orderId }) => [orderId, (await api.getOrder(orderId)).orderNo]);
  return { ...known, ...Object.fromEntries(numbers) };
}
