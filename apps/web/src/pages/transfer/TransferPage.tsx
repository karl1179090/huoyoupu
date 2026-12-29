import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfigProvider,
  Dropdown,
  Input,
  Select,
  Space,
  Steps,
  Tabs,
  Tag,
} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  EditOutlined,
  LinkOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import type {
  ArchivedBillImportData,
  Customer,
  Product,
  ProductImportData,
  SalesImportData,
  SpreadsheetFormat,
  SpreadsheetKind,
  TransferBatchSummary,
  TransferImportBatch,
  TransferImportItem,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { ArchivedBillsTab } from './ArchivedBillsTab.js';
import { SalesOrderImportEditor } from './SalesOrderImportEditor.js';
import {
  ADDRESS_SOURCE_LABELS,
  arrayBufferToStandardBase64,
  buildPreviewPayload,
  detectFileFormat,
  extractLastErrorIssues,
  formatBatchOptionLabel,
  formatIssueLocation,
  hasBlockingIssues,
  inferBatchStep,
  isConfirmSuccess,
  isItemEditable,
  isSalesItemSelectable,
  partitionIssues,
  PRICE_SOURCE_LABELS,
  TRANSFER_KIND_LABELS,
  TRANSFER_KIND_SHORT,
  TRANSFER_STATUS_LABELS,
  UNIT_SOURCE_LABELS,
  WAREHOUSE_SOURCE_LABELS,
} from './transferLogic.js';
import './transfer.css';

export interface TransferPageProps {
  initialBatchId?: string;
  initialArchivedBillId?: string;
  initialTab?: 'import' | 'archived' | 'export';
  onOpenOrder?: (orderId: string) => void;
}

interface QueuedFile {
  localId: string;
  file: File;
  fileName: string;
  kind: SpreadsheetKind;
  format: SpreadsheetFormat;
  source: string;
  defaultWarehouseId: string;
  previewKey: string;
  submitting: boolean;
  batchId?: string;
  batchStatus?: TransferImportBatch['status'];
  blockedCount?: number;
  error?: string;
}

export function TransferPage({ initialBatchId, initialArchivedBillId, initialTab, onOpenOrder }: TransferPageProps) {
  const [activeTab, setActiveTab] = useState<'import' | 'archived' | 'export'>(
    initialTab || (initialArchivedBillId ? 'archived' : 'import')
  );
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [previewingQueue, setPreviewingQueue] = useState(false);
  const [recentBatches, setRecentBatches] = useState<TransferBatchSummary[]>([]);
  const [batchCursor, setBatchCursor] = useState<string | null>(null);
  const [activeBatch, setActiveBatch] = useState<TransferImportBatch | null>(null);
  const [itemCursor, setItemCursor] = useState<string | null>(null);

  // Selected order item IDs for checkbox-driven partial confirmation
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [confirmingBatchSelection, setConfirmingBatchSelection] = useState(false);
  const [selectionSummary, setSelectionSummary] = useState<{
    succeeded: number;
    failed: number;
    unselected: number;
    failureMessages: string[];
  } | null>(null);

  const [editingItem, setEditingItem] = useState<TransferImportItem | null>(null);
  const [committingBatch, setCommittingBatch] = useState(false);
  const [confirmingItemId, setConfirmingItemId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const commitKeyRef = useRef<{ sig: string; key: string }>({ sig: '', key: api.generateIdempotencyKey() });
  const itemConfirmKeyRef = useRef<Record<string, { version: number; key: string }>>({});

  // Export center quick filters
  const [expProdQuery, setExpProdQuery] = useState('');
  const [expOrderStatus, setExpOrderStatus] = useState<'' | 'draft' | 'confirmed' | 'voided'>('');
  const [expOrderCustomer, setExpOrderCustomer] = useState('');

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
    else if (initialArchivedBillId) setActiveTab('archived');
  }, [initialTab, initialArchivedBillId]);

  useEffect(() => {
    void loadCatalogAndBatches();
  }, []);

  useEffect(() => {
    if (initialBatchId) {
      setActiveTab('import');
      void openBatch(initialBatchId);
    }
  }, [initialBatchId]);

  const loadCatalogAndBatches = async () => {
    try {
      const [whs, allCusts, allProds, batchRes] = await Promise.all([
        api.listAllWarehouses(),
        api.listAllCustomers({ limit: 100 }),
        api.listAllProducts({ limit: 100 }),
        api.listTransferImports({ limit: 20 }),
      ]);
      setWarehouses(whs);
      setCustomers(allCusts);
      setProducts(allProds);
      setRecentBatches(batchRes.items);
      setBatchCursor(batchRes.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载导入基础资料失败');
    }
  };

  const refreshBatches = async (cursor?: string) => {
    try {
      const res = await api.listTransferImports({ limit: 20, cursor });
      setRecentBatches(prev => (cursor ? [...prev, ...res.items] : res.items));
      setBatchCursor(res.nextCursor);
    } catch {
      // keep existing
    }
  };

  const syncBatchIntoState = (batch: TransferImportBatch, opts?: { append?: boolean; preserveSelection?: boolean }) => {
    setActiveBatch(prev => {
      if (opts?.append && prev && prev.id === batch.id) {
        return { ...batch, items: [...prev.items, ...batch.items] };
      }
      return batch;
    });
    setItemCursor(batch.nextCursor);
    if (!opts?.preserveSelection) {
      setSelectedOrderIds(
        new Set(batch.items.filter(isSalesItemSelectable).map(i => i.id))
      );
      setSelectionSummary(null);
    }
  };

  const openBatch = async (
    batchId: string,
    cursor?: string,
    opts?: { preserveError?: boolean; preserveSelection?: boolean }
  ) => {
    if (!opts?.preserveError) setError('');
    try {
      const batch = await api.getTransferImport(batchId, { limit: 100, cursor });
      syncBatchIntoState(batch, { append: Boolean(cursor), preserveSelection: opts?.preserveSelection });
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载导入批次失败');
    }
  };

  const handleDownloadTemplate = async (kind: SpreadsheetKind, format: SpreadsheetFormat) => {
    setError('');
    try {
      const file = await api.downloadTransferTemplate(kind, format);
      api.triggerBrowserDownload(file.blob, file.filename);
    } catch (e) {
      setError(e instanceof Error ? e.message : '下载模板失败');
    }
  };

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selected.length === 0) return;

    const activeWhId = warehouses.filter(w => w.active).length === 1
      ? warehouses.find(w => w.active)!.id
      : '';

    const appended: QueuedFile[] = selected.map((file, idx) => {
      const fmt = detectFileFormat(file.name) ?? 'xlsx';
      const defaultKind: SpreadsheetKind = file.name.includes('留档')
        ? 'archivedBills'
        : file.name.includes('销售') || file.name.includes('订单')
          ? 'salesOrders'
          : 'products';
      return {
        localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        fileName: file.name,
        kind: defaultKind,
        format: fmt,
        source: 'daily',
        defaultWarehouseId: activeWhId,
        previewKey: api.generateIdempotencyKey(),
        submitting: false,
      };
    });
    setQueue(prev => [...prev, ...appended]);
  };

  const updateQueueItem = (localId: string, patch: Partial<QueuedFile>) => {
    setQueue(prev =>
      prev.map(x =>
        x.localId === localId
          ? { ...x, ...patch, previewKey: api.generateIdempotencyKey(), error: undefined }
          : x
      )
    );
  };

  const runPreviewItem = async (qItem: QueuedFile) => {
    setError('');
    setSuccessMsg('');
    setQueue(prev => prev.map(x => (x.localId === qItem.localId ? { ...x, submitting: true, error: undefined } : x)));
    try {
      const buf = await qItem.file.arrayBuffer();
      const contentBase64 = arrayBufferToStandardBase64(buf);
      const payload = buildPreviewPayload({
        kind: qItem.kind,
        format: qItem.format,
        fileName: qItem.fileName,
        contentBase64,
        source: qItem.source,
        defaultWarehouseId: qItem.kind === 'salesOrders' ? qItem.defaultWarehouseId : undefined,
      });
      // Reuse qItem.previewKey on uncertain retries until file/parameters change
      const batch = await api.previewTransferImport(payload, qItem.previewKey);
      const blocked = batch.summary.blocked + batch.issues.filter(i => i.severity === 'error').length;
      setQueue(prev =>
        prev.map(x =>
          x.localId === qItem.localId
            ? {
                ...x,
                submitting: false,
                batchId: batch.id,
                batchStatus: batch.status,
                blockedCount: blocked,
              }
            : x
        )
      );
      syncBatchIntoState(batch);
      if (blocked > 0) {
        setError(`文件「${qItem.fileName}」预检存在 ${blocked} 个阻塞问题，请检查标注行列`);
      } else {
        setSuccessMsg(`文件「${qItem.fileName}」预检通过（${TRANSFER_KIND_SHORT[batch.kind]}）`);
      }
      await refreshBatches();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '文件预检失败';
      setQueue(prev => prev.map(x => (x.localId === qItem.localId ? { ...x, submitting: false, error: msg } : x)));
      setError(msg);
    }
  };

  const runAllQueued = async () => {
    setPreviewingQueue(true);
    try {
      for (const qItem of queue) {
        if (!qItem.batchId) {
          await runPreviewItem(qItem);
        }
      }
    } finally {
      setPreviewingQueue(false);
    }
  };

  const handleCommitBatch = async () => {
    if (!activeBatch) return;
    setError('');
    setSuccessMsg('');
    const sig = `${activeBatch.id}:${activeBatch.version}`;
    if (commitKeyRef.current.sig !== sig) {
      commitKeyRef.current = { sig, key: api.generateIdempotencyKey() };
    }
    setCommittingBatch(true);
    try {
      const committed = await api.commitTransferImport(
        activeBatch.id,
        { version: activeBatch.version },
        commitKeyRef.current.key
      );
      syncBatchIntoState(committed);
      if (committed.status === 'committed') {
        setSuccessMsg(`${TRANSFER_KIND_LABELS[committed.kind]}批次已整批提交成功（共 ${committed.summary.committed} 项）`);
        if (committed.kind === 'products') {
          const allProds = await api.listAllProducts({ limit: 100 });
          setProducts(allProds);
        }
      } else {
        setError('批次提交未能全部生效，请检查具体失败条目');
      }
      await refreshBatches();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '整批提交失败';
      setError(msg);
      await openBatch(activeBatch.id, undefined, { preserveError: true });
      await refreshBatches();
    } finally {
      setCommittingBatch(false);
    }
  };

  const keyForSalesItem = (item: TransferImportItem) => {
    const cur = itemConfirmKeyRef.current[item.id];
    if (cur && cur.version === item.version) return cur.key;
    const key = api.generateIdempotencyKey();
    itemConfirmKeyRef.current[item.id] = { version: item.version, key };
    return key;
  };

  const syncBatchMetaFromServer = async (batchId: string) => {
    try {
      const serverMeta = await api.getTransferImport(batchId, { limit: 1 });
      setActiveBatch(prev =>
        prev && prev.id === batchId
          ? {
              ...prev,
              status: serverMeta.status,
              version: serverMeta.version,
              committedAt: serverMeta.committedAt,
              issues: serverMeta.issues,
              summary: serverMeta.summary,
            }
          : prev
      );
    } catch {
      // ignore metadata sync error; item state remains intact
    }
  };

  const applySingleItemUpdate = (updated: TransferImportItem) => {
    setActiveBatch(prev => {
      if (!prev) return prev;
      const items = prev.items.map(it => (it.id === updated.id ? updated : it));
      return { ...prev, items };
    });
    if (isConfirmSuccess(updated)) {
      setSelectedOrderIds(prev => {
        const next = new Set(prev);
        next.delete(updated.id);
        return next;
      });
    }
  };

  const handleConfirmSalesItem = async (item: TransferImportItem) => {
    if (!activeBatch) return;
    setError('');
    setSuccessMsg('');
    setSelectionSummary(null);
    setConfirmingItemId(item.id);
    try {
      const updated = await api.confirmTransferOrder(
        activeBatch.id,
        item.id,
        { version: item.version },
        keyForSalesItem(item)
      );
      applySingleItemUpdate(updated);
      if (isConfirmSuccess(updated)) {
        setSuccessMsg(`第 #${updated.ordinal} 笔销售订单已确认生成正式订单 ${updated.result?.number || ''}`);
      } else {
        const errMsg = updated.lastError?.message || `第 #${updated.ordinal} 笔订单提交失败`;
        setError(errMsg);
      }
      await Promise.all([syncBatchMetaFromServer(activeBatch.id), refreshBatches()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '确认导入订单失败';
      setError(msg);
      await openBatch(activeBatch.id, undefined, { preserveError: true, preserveSelection: true });
      await refreshBatches();
    } finally {
      setConfirmingItemId(null);
    }
  };

  const runSelectedSalesConfirm = async (targetIds: string[]) => {
    if (!activeBatch || targetIds.length === 0) return;
    setError('');
    setSuccessMsg('');
    setConfirmingBatchSelection(true);

    let succeeded = 0;
    let failed = 0;
    const failureMessages: string[] = [];
    const targetSet = new Set(targetIds);
    const preUnfinishedCount = activeBatch.summary.pending + activeBatch.summary.failed;

    try {
      for (const item of activeBatch.items) {
        if (!targetSet.has(item.id)) continue;
        if (!isSalesItemSelectable(item)) continue;
        setConfirmingItemId(item.id);
        try {
          const updated = await api.confirmTransferOrder(
            activeBatch.id,
            item.id,
            { version: item.version },
            keyForSalesItem(item)
          );
          applySingleItemUpdate(updated);
          if (isConfirmSuccess(updated)) {
            succeeded++;
          } else {
            failed++;
            failureMessages.push(`#${updated.ordinal}: ${updated.lastError?.message || '提交失败'}`);
          }
        } catch (err) {
          failed++;
          failureMessages.push(`#${item.ordinal}: ${err instanceof Error ? err.message : '提交异常'}`);
        }
      }

      const remainingUnselected = Math.max(0, preUnfinishedCount - targetIds.length);

      setSelectionSummary({
        succeeded,
        failed,
        unselected: remainingUnselected,
        failureMessages,
      });

      if (failed > 0) {
        setError(failureMessages.join('；'));
      }
      if (succeeded > 0 && failed === 0) {
        setSuccessMsg(`所选 ${succeeded} 笔销售订单已全部确认成功`);
      }

      await Promise.all([syncBatchMetaFromServer(activeBatch.id), refreshBatches()]);
    } finally {
      setConfirmingItemId(null);
      setConfirmingBatchSelection(false);
    }
  };

  const templateMenuItems = [
    { key: 'products-xlsx', label: '商品导入模板 (XLSX)', onClick: () => void handleDownloadTemplate('products', 'xlsx') },
    { key: 'products-csv', label: '商品导入模板 (CSV)', onClick: () => void handleDownloadTemplate('products', 'csv') },
    { key: 'salesOrders-xlsx', label: '正式销售订单模板 (XLSX)', onClick: () => void handleDownloadTemplate('salesOrders', 'xlsx') },
    { key: 'salesOrders-csv', label: '正式销售订单模板 (CSV)', onClick: () => void handleDownloadTemplate('salesOrders', 'csv') },
    { key: 'archivedBills-xlsx', label: '留档账单模板 (XLSX)', onClick: () => void handleDownloadTemplate('archivedBills', 'xlsx') },
    { key: 'archivedBills-csv', label: '留档账单模板 (CSV)', onClick: () => void handleDownloadTemplate('archivedBills', 'csv') },
  ];

  const batchIssueSplit = partitionIssues(activeBatch?.issues ?? []);
  const batchBlocked = activeBatch ? hasBlockingIssues(activeBatch) : false;

  const selectableSalesItems = activeBatch?.kind === 'salesOrders'
    ? activeBatch.items.filter(isSalesItemSelectable)
    : [];
  const selectedEligibleIds = selectableSalesItems
    .filter(i => selectedOrderIds.has(i.id))
    .map(i => i.id);
  const failedRetryableIds = activeBatch?.kind === 'salesOrders'
    ? activeBatch.items.filter(i => i.status === 'failed' && isSalesItemSelectable(i)).map(i => i.id)
    : [];

  return (
    <ConfigProvider button={{ autoInsertSpace: false }} locale={zhCN} theme={{ token: { borderRadius: 5, fontSize: 14 } }}>
      <div className="transfer-page">
        <div className="transfer-header">
          <div>
            <h1>表格导入与导出</h1>
            <p>支持商品资料、正式销售订单及普通留档账单三类模板，文件互不混用，预检可恢复并定位行列问题</p>
          </div>
          <Space wrap>
            <Dropdown menu={{ items: templateMenuItems }}>
              <Button icon={<DownloadOutlined />}>下载模板</Button>
            </Dropdown>
            <Button onClick={() => setActiveTab('archived')}>查看留档</Button>
            <Button type="primary" icon={<UploadOutlined />} disabled={previewingQueue} onClick={() => fileInputRef.current?.click()}>
              上传文件
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="选择导入表格文件"
              multiple
              accept=".csv,.xlsx"
              style={{ display: 'none' }}
              onChange={handleSelectFiles}
            />
          </Space>
        </div>

        {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}
        {successMsg && <Alert type="success" showIcon title={successMsg} closable onClose={() => setSuccessMsg('')} />}

        <Tabs
          activeKey={activeTab}
          onChange={k => setActiveTab(k as typeof activeTab)}
          items={[
            {
              key: 'import',
              label: '数据导入与预检',
              children: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <Card size="small">
                    <Steps
                      size="small"
                      current={inferBatchStep(activeBatch)}
                      items={[
                        { title: '选择文件与模式', description: '逐文件指定类型' },
                        { title: '预检核对与修正', description: '定位行列问题' },
                        { title: '提交结果', description: '整批/勾选确认' },
                      ]}
                    />
                  </Card>

                  {/* Upload Queue */}
                  {queue.length > 0 && (
                    <Card
                      size="small"
                      title={`待预检文件队列 (${queue.length} 个)`}
                      extra={
                        <Space>
                          <Button size="small" disabled={previewingQueue} onClick={() => setQueue([])}>清空队列</Button>
                          <Button
                            size="small"
                            type="primary"
                            loading={previewingQueue}
                            disabled={queue.every(q => Boolean(q.batchId))}
                            onClick={() => void runAllQueued()}
                          >
                            全部预检
                          </Button>
                        </Space>
                      }
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {queue.map((qItem, idx) => {
                          const rowLocked = previewingQueue || qItem.submitting || Boolean(qItem.batchId);
                          return (
                            <div key={qItem.localId} className="transfer-queue-row">
                              <div>
                                <strong style={{ fontSize: '13px' }}>{qItem.fileName}</strong>
                                {qItem.batchId && (
                                  <div style={{ marginTop: '2px' }}>
                                    <Tag color={(qItem.blockedCount ?? 0) > 0 ? 'red' : 'green'}>
                                      {(qItem.blockedCount ?? 0) > 0 ? `待修正 ${qItem.blockedCount} 项` : '预检通过'}
                                    </Tag>
                                  </div>
                                )}
                                {qItem.error && <div style={{ color: 'var(--danger)', fontSize: '12px' }}>{qItem.error}</div>}
                              </div>
                              <Select
                                aria-label={`文件${idx + 1}导入类型`}
                                disabled={rowLocked}
                                value={qItem.kind}
                                onChange={kind => updateQueueItem(qItem.localId, { kind })}
                                options={[
                                  { value: 'products', label: '商品资料导入' },
                                  { value: 'salesOrders', label: '正式销售订单导入' },
                                  { value: 'archivedBills', label: '普通留档账单导入' },
                                ]}
                              />
                              <Select
                                aria-label={`文件${idx + 1}格式`}
                                disabled={rowLocked}
                                value={qItem.format}
                                onChange={format => updateQueueItem(qItem.localId, { format })}
                                options={[
                                  { value: 'xlsx', label: 'XLSX' },
                                  { value: 'csv', label: 'CSV' },
                                ]}
                              />
                              <Input
                                aria-label={`文件${idx + 1}来源命名空间`}
                                disabled={rowLocked}
                                placeholder="来源（默认 daily）"
                                value={qItem.source}
                                onChange={e => updateQueueItem(qItem.localId, { source: e.target.value })}
                              />
                              {qItem.kind === 'salesOrders' ? (
                                <Select
                                  allowClear
                                  aria-label={`文件${idx + 1}默认仓库`}
                                  disabled={rowLocked}
                                  placeholder="默认仓库(可选)"
                                  value={qItem.defaultWarehouseId || undefined}
                                  onChange={v => updateQueueItem(qItem.localId, { defaultWarehouseId: v || '' })}
                                  options={warehouses.filter(w => w.active).map(w => ({ value: w.id, label: w.name }))}
                                />
                              ) : (
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>不涉及仓库分仓</span>
                              )}
                              <Space>
                                {qItem.batchId ? (
                                  <Button size="small" onClick={() => void openBatch(qItem.batchId!)}>
                                    打开批次
                                  </Button>
                                ) : (
                                  <Button
                                    size="small"
                                    type="primary"
                                    loading={qItem.submitting}
                                    disabled={previewingQueue}
                                    onClick={() => void runPreviewItem(qItem)}
                                  >
                                    开始预检
                                  </Button>
                                )}
                              </Space>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  )}

                  {/* Recoverable Batches Bar */}
                  <Card size="small">
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>历史批次恢复：</span>
                      <Select
                        aria-label="选择历史导入批次"
                        style={{ minWidth: '300px', flex: 1, maxWidth: '520px' }}
                        placeholder="选择近期导入批次继续核对或查看结果"
                        value={activeBatch?.id}
                        onChange={id => void openBatch(id)}
                        options={recentBatches.map(b => ({
                          value: b.id,
                          label: formatBatchOptionLabel(b),
                        }))}
                      />
                      <Button icon={<ReloadOutlined />} onClick={() => void refreshBatches()}>刷新批次列表</Button>
                      {batchCursor && (
                        <Button size="small" onClick={() => void refreshBatches(batchCursor)}>加载更多批次</Button>
                      )}
                    </div>
                  </Card>

                  {/* Active Batch Review & Commit Workspace */}
                  {activeBatch && (
                    <Card
                      size="small"
                      title={
                        <Space wrap>
                          <Tag color="blue">{TRANSFER_KIND_SHORT[activeBatch.kind]}</Tag>
                          <span>{activeBatch.fileName}</span>
                          {activeBatch.sheetName && <Tag>工作表: {activeBatch.sheetName}</Tag>}
                          <Tag color={activeBatch.status === 'committed' ? 'green' : activeBatch.status === 'failed' ? 'red' : 'gold'}>
                            {TRANSFER_STATUS_LABELS[activeBatch.status]}
                          </Tag>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            来源: {activeBatch.source || 'daily'} · 共 {activeBatch.summary.total} 项 · 已提交 {activeBatch.summary.committed} · 待处理 {activeBatch.summary.pending} · 失败 {activeBatch.summary.failed} · 待修正 {activeBatch.summary.blocked}
                          </span>
                        </Space>
                      }
                      extra={
                        activeBatch.kind !== 'salesOrders' ? (
                          activeBatch.status !== 'committed' && (
                            <Button
                              type="primary"
                              icon={<CheckCircleOutlined />}
                              loading={committingBatch}
                              disabled={batchBlocked}
                              onClick={() => void handleCommitBatch()}
                            >
                              整批提交确认
                            </Button>
                          )
                        ) : (
                          <Space wrap>
                            <Button
                              type="primary"
                              loading={confirmingBatchSelection}
                              disabled={selectedEligibleIds.length === 0}
                              onClick={() => void runSelectedSalesConfirm(selectedEligibleIds)}
                            >
                              确认所选 ({selectedEligibleIds.length})
                            </Button>
                            {failedRetryableIds.length > 0 && (
                              <Button
                                danger
                                loading={confirmingBatchSelection}
                                onClick={() => void runSelectedSalesConfirm(failedRetryableIds)}
                              >
                                仅重试失败 ({failedRetryableIds.length})
                              </Button>
                            )}
                          </Space>
                        )
                      }
                    >
                      {selectionSummary && (
                        <Alert
                          type={selectionSummary.failed > 0 ? 'warning' : 'success'}
                          showIcon
                          style={{ marginBottom: '10px' }}
                          title={`本次逐单确认结果：成功 ${selectionSummary.succeeded} 单 · 失败 ${selectionSummary.failed} 单 · 保留未选 ${selectionSummary.unselected} 单`}
                          description={
                            selectionSummary.failureMessages.length > 0
                              ? selectionSummary.failureMessages.join('；')
                              : undefined
                          }
                        />
                      )}

                      {/* File-level issues */}
                      {batchIssueSplit.errors.length > 0 && (
                        <Alert
                          type="error"
                          showIcon
                          style={{ marginBottom: '10px' }}
                          title={`文件级阻塞错误 (${batchIssueSplit.errors.length})`}
                          description={
                            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px' }}>
                              {batchIssueSplit.errors.map((iss, idx) => (
                                <li key={idx}><strong>{formatIssueLocation(iss)}</strong>：{iss.message}</li>
                              ))}
                            </ul>
                          }
                        />
                      )}
                      {batchIssueSplit.warnings.length > 0 && (
                        <Alert
                          type="warning"
                          showIcon
                          style={{ marginBottom: '10px' }}
                          title={`提示 (${batchIssueSplit.warnings.length})`}
                          description={
                            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px' }}>
                              {batchIssueSplit.warnings.map((iss, idx) => (
                                <li key={idx}><strong>{formatIssueLocation(iss)}</strong>：{iss.message}</li>
                              ))}
                            </ul>
                          }
                        />
                      )}

                      {/* Batch items table */}
                      {activeBatch.kind === 'salesOrders' ? (
                        <div className="table-container" style={{ overflowX: 'auto' }}>
                          <table className="table" style={{ width: '100%', minWidth: '940px' }}>
                            <thead>
                              <tr>
                                <th style={{ width: '40px' }}>
                                  <Checkbox
                                    aria-label="全选可确认销售订单"
                                    disabled={selectableSalesItems.length === 0 || confirmingBatchSelection}
                                    checked={selectableSalesItems.length > 0 && selectedEligibleIds.length === selectableSalesItems.length}
                                    indeterminate={selectedEligibleIds.length > 0 && selectedEligibleIds.length < selectableSalesItems.length}
                                    onChange={e => {
                                      if (e.target.checked) {
                                        setSelectedOrderIds(new Set(selectableSalesItems.map(i => i.id)));
                                      } else {
                                        setSelectedOrderIds(new Set());
                                      }
                                    }}
                                  />
                                </th>
                                <th>序号 / 原表行</th>
                                <th>原单号 / 表内单号</th>
                                <th>客户与配送来源</th>
                                <th>商品 / 明细与报价来源</th>
                                <th className="text-right">合计金额</th>
                                <th>状态与问题定位</th>
                                <th className="text-right">操作</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeBatch.items.map(item => {
                                const sd = item.data as SalesImportData;
                                const blocking = item.issues.some(i => i.severity === 'error');
                                const selectable = isSalesItemSelectable(item);
                                const detailIssues = extractLastErrorIssues(item);
                                return (
                                  <tr
                                    key={item.id}
                                    className={
                                      item.status === 'committed'
                                        ? 'transfer-row-committed'
                                        : blocking || item.status === 'failed'
                                          ? 'transfer-row-blocked'
                                          : ''
                                    }
                                  >
                                    <td>
                                      <Checkbox
                                        aria-label={`选择第${item.ordinal}单`}
                                        disabled={!selectable || confirmingBatchSelection}
                                        checked={selectedOrderIds.has(item.id)}
                                        onChange={e => {
                                          setSelectedOrderIds(prev => {
                                            const next = new Set(prev);
                                            if (e.target.checked) next.add(item.id);
                                            else next.delete(item.id);
                                            return next;
                                          });
                                        }}
                                      />
                                    </td>
                                    <td>
                                      <strong>#{item.ordinal}</strong>
                                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                        第 {item.sourceRows.join(', ')} 行
                                      </div>
                                    </td>
                                    <td className="font-mono">{sd.originalNumber || item.groupKey || '—'}</td>
                                    <td>
                                      <div>{sd.customerName || sd.customerCode || '待匹配客户'}</div>
                                      {sd.deliverySnapshot && (
                                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                          {sd.deliverySnapshot.contactName}
                                        </div>
                                      )}
                                      {sd.addressSource && (
                                        <Tag style={{ fontSize: '10px', marginTop: '2px' }}>
                                          {ADDRESS_SOURCE_LABELS[sd.addressSource]}
                                        </Tag>
                                      )}
                                    </td>
                                    <td>
                                      {sd.lines.slice(0, 3).map(l => (
                                        <div key={l.sourceRow} style={{ fontSize: '12px', marginBottom: '2px' }}>
                                          <span>
                                            {l.productName || l.productCode || '未知商品'} · {l.quantity ?? '?'}{l.unitName || l.unit || ''} · ¥{l.unitPrice ?? '待报价'}
                                          </span>
                                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                                            {[
                                              l.warehouseSource && WAREHOUSE_SOURCE_LABELS[l.warehouseSource],
                                              l.unitSource && UNIT_SOURCE_LABELS[l.unitSource],
                                              l.priceSource && PRICE_SOURCE_LABELS[l.priceSource],
                                            ].filter(Boolean).join(' · ')}
                                          </div>
                                        </div>
                                      ))}
                                      {sd.lines.length > 3 && (
                                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>等 {sd.lines.length} 行</div>
                                      )}
                                    </td>
                                    <td className="text-right tabular-nums">
                                      {sd.totalAmount ? <strong>¥{sd.totalAmount}</strong> : '—'}
                                    </td>
                                    <td>
                                      <Space direction="vertical" size={2}>
                                        <Tag color={isConfirmSuccess(item) ? 'green' : item.status === 'failed' || blocking ? 'red' : 'blue'}>
                                          {isConfirmSuccess(item)
                                            ? `已提交 ${item.result?.number || ''}`
                                            : blocking
                                              ? '待修正错误'
                                              : item.status === 'failed'
                                                ? '提交失败'
                                                : '待确认提交'}
                                        </Tag>
                                        {item.lastError && (
                                          <div style={{ fontSize: '11px', color: 'var(--danger)' }}>
                                            {item.lastError.message}
                                            {detailIssues.map((di, k) => (
                                              <div key={k}>• {formatIssueLocation(di)}: {di.message}</div>
                                            ))}
                                          </div>
                                        )}
                                        {item.issues.map((iss, j) => (
                                          <div key={j} style={{ fontSize: '11px', color: iss.severity === 'error' ? 'var(--danger)' : 'var(--warning)' }}>
                                            {formatIssueLocation(iss)}: {iss.message}
                                          </div>
                                        ))}
                                      </Space>
                                    </td>
                                    <td className="text-right">
                                      {isItemEditable(item) ? (
                                        <Space size={4}>
                                          <Button size="small" disabled={confirmingBatchSelection} icon={<EditOutlined />} onClick={() => setEditingItem(item)}>
                                            修正
                                          </Button>
                                          <Button
                                            size="small"
                                            type="primary"
                                            disabled={blocking || confirmingBatchSelection}
                                            loading={confirmingItemId === item.id}
                                            onClick={() => void handleConfirmSalesItem(item)}
                                          >
                                            {item.status === 'failed' ? '重试提交' : '确认提交'}
                                          </Button>
                                        </Space>
                                      ) : (
                                        item.result?.id && onOpenOrder && (
                                          <Button size="small" icon={<LinkOutlined />} onClick={() => onOpenOrder(item.result!.id)}>
                                            查看订单
                                          </Button>
                                        )
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : activeBatch.kind === 'products' ? (
                        <div className="table-container" style={{ overflowX: 'auto' }}>
                          <table className="table" style={{ width: '100%', minWidth: '820px' }}>
                            <thead>
                              <tr>
                                <th>原表行</th>
                                <th>编码</th>
                                <th>商品名称</th>
                                <th>分类 / 规格</th>
                                <th>基础单位</th>
                                <th className="text-right">零售 / 批发 / 大客户 / 进价</th>
                                <th>状态与问题</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeBatch.items.map(item => {
                                const pd = item.data as ProductImportData;
                                const blocking = item.issues.some(i => i.severity === 'error');
                                const detailIssues = extractLastErrorIssues(item);
                                return (
                                  <tr key={item.id} className={item.status === 'committed' ? 'transfer-row-committed' : blocking || item.status === 'failed' ? 'transfer-row-blocked' : ''}>
                                    <td>第 {item.sourceRows.join(', ')} 行</td>
                                    <td className="font-mono">
                                      {pd.productCode || item.result?.number || '自动分配'}
                                      {pd.generatedProductCode && <Tag style={{ marginLeft: '4px' }}>自动编码</Tag>}
                                    </td>
                                    <td style={{ fontWeight: 600 }}>{pd.productName || '—'}</td>
                                    <td>{[pd.category, pd.specification, pd.brand].filter(Boolean).join(' / ') || '—'}</td>
                                    <td>{pd.baseUnit || '—'}</td>
                                    <td className="text-right tabular-nums">
                                      {[pd.defaultSalePrice, pd.wholesalePrice, pd.keyAccountPrice, pd.defaultPurchasePrice]
                                        .map(v => (v ? `¥${v}` : '—'))
                                        .join(' / ')}
                                    </td>
                                    <td>
                                      <Tag color={item.status === 'committed' ? 'green' : blocking || item.status === 'failed' ? 'red' : 'blue'}>
                                        {item.status === 'committed' ? '已建档' : item.status === 'failed' ? '提交失败' : blocking ? '阻塞错误' : '通过预检'}
                                      </Tag>
                                      {item.lastError && (
                                        <div style={{ fontSize: '11px', color: 'var(--danger)' }}>
                                          {item.lastError.message}
                                          {detailIssues.map((di, k) => (
                                            <div key={k}>• {formatIssueLocation(di)}: {di.message}</div>
                                          ))}
                                        </div>
                                      )}
                                      {item.issues.map((iss, j) => (
                                        <div key={j} style={{ fontSize: '11px', color: iss.severity === 'error' ? 'var(--danger)' : 'var(--warning)' }}>
                                          {formatIssueLocation(iss)}: {iss.message}
                                        </div>
                                      ))}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="table-container" style={{ overflowX: 'auto' }}>
                          <table className="table" style={{ width: '100%', minWidth: '780px' }}>
                            <thead>
                              <tr>
                                <th>原表行</th>
                                <th>原单号</th>
                                <th>客户名称</th>
                                <th>日期</th>
                                <th className="text-right">总金额</th>
                                <th>明细行</th>
                                <th>状态与问题</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeBatch.items.map(item => {
                                const ab = item.data as ArchivedBillImportData;
                                const blocking = item.issues.some(i => i.severity === 'error');
                                const detailIssues = extractLastErrorIssues(item);
                                return (
                                  <tr key={item.id} className={item.status === 'committed' ? 'transfer-row-committed' : blocking || item.status === 'failed' ? 'transfer-row-blocked' : ''}>
                                    <td>第 {item.sourceRows.join(', ')} 行</td>
                                    <td className="font-mono">{ab.originalNumber || '—'}</td>
                                    <td style={{ fontWeight: 600 }}>{ab.customerName || '—'}</td>
                                    <td>{ab.billDate || '—'}</td>
                                    <td className="text-right tabular-nums">{ab.totalAmount ? `¥${ab.totalAmount}` : '—'}</td>
                                    <td>{ab.lines.length} 行</td>
                                    <td>
                                      <Tag color={item.status === 'committed' ? 'green' : blocking || item.status === 'failed' ? 'red' : 'blue'}>
                                        {item.status === 'committed' ? '已留档' : item.status === 'failed' ? '提交失败' : blocking ? '阻塞错误' : '通过预检'}
                                      </Tag>
                                      {item.lastError && (
                                        <div style={{ fontSize: '11px', color: 'var(--danger)' }}>
                                          {item.lastError.message}
                                          {detailIssues.map((di, k) => (
                                            <div key={k}>• {formatIssueLocation(di)}: {di.message}</div>
                                          ))}
                                        </div>
                                      )}
                                      {item.issues.map((iss, j) => (
                                        <div key={j} style={{ fontSize: '11px', color: iss.severity === 'error' ? 'var(--danger)' : 'var(--warning)' }}>
                                          {formatIssueLocation(iss)}: {iss.message}
                                        </div>
                                      ))}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {itemCursor && (
                        <div style={{ textAlign: 'center', marginTop: '10px' }}>
                          <Button onClick={() => void openBatch(activeBatch.id, itemCursor, { preserveSelection: true })}>加载更多条目</Button>
                        </div>
                      )}
                    </Card>
                  )}
                </div>
              ),
            },
            {
              key: 'archived',
              label: '留档账单查询',
              children: <ArchivedBillsTab initialArchivedBillId={initialArchivedBillId} />,
            },
            {
              key: 'export',
              label: '数据导出',
              children: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <Card size="small" title="商品目录导出">
                    <Space wrap>
                      <Input
                        placeholder="关键词筛选（编码/名称）"
                        value={expProdQuery}
                        onChange={e => setExpProdQuery(e.target.value)}
                        style={{ width: '220px' }}
                      />
                      <Button
                        icon={<DownloadOutlined />}
                        loading={exportingKey === 'prod-xlsx'}
                        onClick={async () => {
                          setError('');
                          setExportingKey('prod-xlsx');
                          try {
                            const f = await api.exportProductsFile({ format: 'xlsx', q: expProdQuery.trim() || undefined });
                            api.triggerBrowserDownload(f.blob, f.filename);
                          } catch (e) {
                            setError(e instanceof Error ? e.message : '导出商品失败');
                          } finally {
                            setExportingKey(null);
                          }
                        }}
                      >
                        导出商品 (XLSX)
                      </Button>
                      <Button
                        icon={<DownloadOutlined />}
                        loading={exportingKey === 'prod-csv'}
                        onClick={async () => {
                          setError('');
                          setExportingKey('prod-csv');
                          try {
                            const f = await api.exportProductsFile({ format: 'csv', q: expProdQuery.trim() || undefined });
                            api.triggerBrowserDownload(f.blob, f.filename);
                          } catch (e) {
                            setError(e instanceof Error ? e.message : '导出商品失败');
                          } finally {
                            setExportingKey(null);
                          }
                        }}
                      >
                        导出商品 (CSV)
                      </Button>
                    </Space>
                  </Card>

                  <Card size="small" title="正式销售订单导出">
                    <Space wrap>
                      <Input
                        placeholder="客户名称筛选"
                        value={expOrderCustomer}
                        onChange={e => setExpOrderCustomer(e.target.value)}
                        style={{ width: '180px' }}
                      />
                      <Select
                        allowClear
                        placeholder="全部状态"
                        value={expOrderStatus || undefined}
                        onChange={v => setExpOrderStatus((v as typeof expOrderStatus) || '')}
                        style={{ width: '130px' }}
                        options={[
                          { value: 'draft', label: '草稿' },
                          { value: 'confirmed', label: '已确认' },
                          { value: 'voided', label: '已作废' },
                        ]}
                      />
                      <Button
                        icon={<DownloadOutlined />}
                        loading={exportingKey === 'ord-sum-xlsx'}
                        onClick={async () => {
                          setError('');
                          setExportingKey('ord-sum-xlsx');
                          try {
                            const f = await api.exportOrdersFile({
                              format: 'xlsx',
                              view: 'summary',
                              status: expOrderStatus || undefined,
                              customerName: expOrderCustomer.trim() || undefined,
                            });
                            api.triggerBrowserDownload(f.blob, f.filename);
                          } catch (e) {
                            setError(e instanceof Error ? e.message : '导出销售订单失败');
                          } finally {
                            setExportingKey(null);
                          }
                        }}
                      >
                        订单汇总 (XLSX)
                      </Button>
                      <Button
                        icon={<DownloadOutlined />}
                        loading={exportingKey === 'ord-line-xlsx'}
                        onClick={async () => {
                          setError('');
                          setExportingKey('ord-line-xlsx');
                          try {
                            const f = await api.exportOrdersFile({
                              format: 'xlsx',
                              view: 'lines',
                              status: expOrderStatus || undefined,
                              customerName: expOrderCustomer.trim() || undefined,
                            });
                            api.triggerBrowserDownload(f.blob, f.filename);
                          } catch (e) {
                            setError(e instanceof Error ? e.message : '导出销售订单失败');
                          } finally {
                            setExportingKey(null);
                          }
                        }}
                      >
                        订单明细 (XLSX)
                      </Button>
                    </Space>
                  </Card>
                </div>
              ),
            },
          ]}
        />

        <SalesOrderImportEditor
          batchId={activeBatch?.id || ''}
          item={editingItem}
          customers={customers}
          products={products}
          warehouses={warehouses}
          onClose={() => setEditingItem(null)}
          onSaved={updated => {
            setEditingItem(null);
            applySingleItemUpdate(updated);
            if (activeBatch) {
              void syncBatchMetaFromServer(activeBatch.id);
            }
            void refreshBatches();
          }}
        />
      </div>
    </ConfigProvider>
  );
}
