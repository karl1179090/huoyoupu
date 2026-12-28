import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Flex, Modal, Spin, Tag } from 'antd';
import { ArrowLeftOutlined, PrinterOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import type {
  PrintData, PrintJob, OrderRevisionSummary, PrintTemplate, PrintTemplateVersion,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { detectClientPlatform, getPaperDimensions } from './printConfigLogic.js';
import { PrintTemplateManager } from './PrintTemplateManager.js';
import { PrintDocument } from './PrintDocument.js';
import { PrintHistory, PrintResults } from './PrintResults.js';
import { restoreJobs } from './printResultLogic.js';
import {
  listAllOrderRevisions, listAllPrintTemplates, listAllPrintTemplateVersions, loadPreview,
} from './printingLoaders.js';
import './printing.css';

export interface OrderPrintPreviewProps {
  orderId: string;
  orderIds?: string[];
  initialRevisionId?: string;
  initialTemplateVersionId?: string;
  onBack: () => void;
  onChanged?: () => void;
}

interface Selection {
  ids: string[];
  revisionId?: string;
  templateId?: string;
  templateVersionId?: string;
}

function printed({order}: PrintData) {
  return (order.printSummary?.confirmedCount ?? 0) > 0;
}

// 同一预览的重试保留原请求、平台和幂等键，不从刷新的列表重建写入内容。
function printRequest(items: PrintData[]) {
  const key = api.generateIdempotencyKey();
  const clientPlatform = detectClientPlatform();
  const {templateVersionId, order} = items[0]!;
  if (items.length === 1) {
    const input = {
      orderRevisionId: order.revisionId, expectedVersion: order.version,
      templateVersionId, clientPlatform, reprintConfirmed: printed(items[0]!),
    };
    return async () => {
      const {data, replayed} = await api.requestPrintJob(order.id, input, key);
      return {jobs: [data], replayed};
    };
  }
  const input = {
    templateVersionId, clientPlatform,
    items: items.map(item => ({
      orderId: item.order.id, orderRevisionId: item.order.revisionId, reprintConfirmed: printed(item),
    })),
  };
  return async () => {
    const {data, replayed} = await api.createPrintBatch(input, key);
    return {jobs: data.jobs, replayed};
  };
}

export function OrderPrintPreview(props: OrderPrintPreviewProps) {
  const {user, isAdmin} = useAuth();
  const ids = props.orderIds?.length ? props.orderIds : [props.orderId];
  const key = [user?.id, user?.role, props.initialRevisionId, props.initialTemplateVersionId, ...ids].join(':');
  return <Preview key={key} {...props} orderIds={ids} isAdmin={isAdmin} />;
}

function Preview({orderIds, initialRevisionId, initialTemplateVersionId, onBack, onChanged, isAdmin}:
  OrderPrintPreviewProps & {orderIds: string[]; isAdmin: boolean}) {
  const [selection, setSelection] = useState<Selection>({
    ids: orderIds, revisionId: orderIds.length === 1 ? initialRevisionId : undefined,
    templateVersionId: isAdmin ? initialTemplateVersionId : undefined,
  });
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [fit, setFit] = useState(true);
  const [items, setItems] = useState<PrintData[]>([]);
  const [pages, setPages] = useState(0);
  const [revisions, setRevisions] = useState<OrderRevisionSummary[]>([]);
  const [templates, setTemplates] = useState<PrintTemplate[]>([]);
  const [versions, setVersions] = useState<PrintTemplateVersion[]>([]);
  const [settings, setSettings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [catalogKey, setCatalogKey] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [historyId, setHistoryId] = useState(orderIds[0]!);
  const [historyKey, setHistoryKey] = useState(0);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{jobs: PrintJob[]; clientError?: boolean}>();
  const [blocked, setBlocked] = useState(false);
  const pending = useRef<ReturnType<typeof printRequest> | undefined>(undefined);
  const busy = useRef(false);
  const active = useRef(true);
  const batch = selection.ids.length > 1;
  const singleId = batch ? undefined : selection.ids[0];
  const first = items[0];
  const reprints = items.filter(printed);
  const canPrint = !!pages && !loading && !sending && !blocked && !result && (!reprints.length || confirmed);
  const versionId = selection.templateVersionId ?? first?.templateVersionId;
  const templateId = selection.templateId ?? templates.find(t => t.currentTemplateVersionId === versionId)?.id;

  useLayoutEffect(() => {
    active.current = true;
    const observer = new ResizeObserver(entries => setWidth(entries[0]!.contentRect.width));
    observer.observe(root.current!);
    return () => { active.current = false; observer.disconnect(); };
  }, []);

  function select(next: Selection) {
    if (busy.current) return;
    pending.current = undefined;
    setSelection(next);
    setLoading(true);
    setPages(0);
    setItems([]);
    setConfirmed(false);
    setBlocked(false);
    setError('');
    setWarning('');
  }

  useEffect(() => {
    let current = true;
    setCatalogError('');
    const warn = () => { if (current) setCatalogError('无法加载完整的模板或订单版本，请刷新预览。'); };
    if (isAdmin) listAllPrintTemplates().then(list => { if (current) setTemplates(list); }).catch(warn);
    setRevisions([]);
    if (singleId) listAllOrderRevisions(singleId).then(list => {
      if (current) setRevisions(list.filter(r => !r.isDraftRevision));
    }).catch(warn);
    return () => { current = false; };
  }, [singleId, isAdmin, catalogKey]);

  useEffect(() => {
    let current = true;
    loadPreview(selection.ids, selection.revisionId, selection.templateVersionId)
      .then(data => {
        if (!current) return;
        if (data.some(item => item.order.isDraftRevision || item.order.status !== 'confirmed')) {
          setError('仅可打印已确认订单的非草稿版本');
        } else setItems(data);
      })
      .catch(err => { if (current) setError(err.message || '加载预览失败，请重试'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [selection]);

  useEffect(() => {
    let current = true;
    setVersions([]);
    if (isAdmin && templateId) listAllPrintTemplateVersions(templateId)
      .then(list => { if (current) setVersions(list); })
      .catch(() => { if (current) setWarning('读取模板历史版本失败，请刷新预览。'); });
    return () => { current = false; };
  }, [templateId, isAdmin, catalogKey]);

  function changed() {
    setHistoryKey(n => n + 1);
    onChanged?.();
  }

  async function submit() {
    if (!canPrint || busy.current) return;
    busy.current = true;
    setSending(true);
    setError('');
    pending.current ??= printRequest(items);
    try {
      const {jobs, replayed} = await pending.current();
      if (!active.current) return;
      if (jobs.length !== items.length || items.some((item, i) => {
        const job = jobs[i];
        return job?.orderId !== item.order.id || job.orderRevisionId !== item.order.revisionId ||
          job.templateVersionId !== item.templateVersionId;
      })) throw new Error('打印任务回执与预览不一致');
      pending.current = undefined;
      setBlocked(true);
      if (replayed) {
        setWarning('已找回原打印请求，本次未再次调起打印机。请核对实际出纸结果。');
        const latest = await restoreJobs(jobs[0]!, undefined, 50);
        if (!active.current) return;
        setResult({jobs: latest});
      } else {
        let clientError = false;
        try { window.print(); } catch { clientError = true; }
        setResult({jobs, clientError});
      }
      changed();
    } catch (err) {
      if (!active.current) return;
      if (!pending.current) {
        setError('已创建打印任务，请从打印历史恢复并核对结果。');
        changed();
      } else if (err instanceof api.ClientError && err.status < 500 && err.status !== 408 && err.code !== 'OPERATION_IN_PROGRESS') {
        pending.current = undefined;
        setBlocked(true);
        setError(err.message.includes('刷新预览') ? err.message : err.message + '。请刷新预览后重新核对。');
        changed();
      } else {
        setError('暂未收到打印请求的回执，请重试原请求。已创建的任务不会再次调起打印机。');
      }
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  const dimensions = first && getPaperDimensions(first.config.paper);
  const scale = dimensions && width ? Math.min(1, Math.floor(width * 25.4 / (96 * dimensions.widthMm) * 100) / 100) : 1;
  const useTemplate = (templateId: string, templateVersionId?: string) => {
    if (settings) setCatalogKey(key => key + 1);
    setSettings(false);
    select({...selection, templateId, templateVersionId});
  };

  return <div ref={root} className="print-preview-container">
    <div className="card print-toolbar no-print">
      <Flex gap={10} align="center" wrap>
        <Button icon={<ArrowLeftOutlined />} disabled={sending} onClick={onBack}>返回单据</Button>
        <strong>{batch ? '批量打印预览' : '打印预览'}</strong>
        {first && dimensions && <span>{items.length} 单 · {pages} 页 · {dimensions.widthMm} × {dimensions.heightMm} mm</span>}
        {first && !first.isCurrentOrderRevision && <Tag color="orange">历史订单版本 v{first.order.revisionNo}</Tag>}
        {isAdmin && first && templates.length > 0 && !templates.some(t => t.currentTemplateVersionId === versionId) &&
          <Tag color="orange">历史模板版本</Tag>}
      </Flex>
      <Flex gap={8} wrap>
        {isAdmin && <Button disabled={sending} icon={<SettingOutlined />} onClick={() => setSettings(true)}>模板配置</Button>}
        <Button icon={<ReloadOutlined />} disabled={sending || loading} onClick={() => { setCatalogKey(key => key + 1); select({...selection}); }}>刷新预览</Button>
        <Button icon={<PrinterOutlined />} type="primary" disabled={!canPrint} loading={sending} onClick={submit}>
          {pending.current && !sending ? '重试原请求' : '调起打印机'}
        </Button>
      </Flex>
    </div>
    <div className="print-version-bar no-print">
      {!batch && <div>
        <span>订单版本：</span>
        <select aria-label="订单版本" value={selection.revisionId ?? ''} disabled={sending}
          onChange={e => select({...selection, revisionId: e.target.value || undefined})}>
          <option value="">当前版本</option>
          {revisions.map(r => <option value={r.revisionId} key={r.revisionId}>
            v{r.revisionNo} {r.isCurrent ? '（当前）' : r.changeReason}
          </option>)}
        </select>
      </div>}
      {isAdmin ? <>
        <div>
          <span>出库模板：</span>
          <select aria-label="出库模板" value={templateId ?? ''} disabled={sending} onChange={e => {
            const tpl = templates.find(t => t.id === e.target.value);
            if (tpl) useTemplate(tpl.id, tpl.currentTemplateVersionId);
          }}>
            <option value="" disabled>{selection.templateVersionId ? '历史记录所用模板' : '请选择模板'}</option>
            {templates.filter(t => t.active).map(t => <option value={t.id} key={t.id}>{t.name}{t.isDefault ? '（默认）' : ''}</option>)}
          </select>
        </div>
        <div>
          <span>模板版本：</span>
          <select aria-label="模板版本" value={versionId ?? ''} disabled={sending || !templateId}
            onChange={e => select({...selection, templateId, templateVersionId: e.target.value})}>
            {!versions.some(v => v.id === versionId) && <option value={versionId ?? ''}>{first ? 'v' + first.templateVersionNo : '—'}</option>}
            {versions.filter(v => v.templateId === templateId).map(v => <option key={v.id} value={v.id}>v{v.versionNo}</option>)}
          </select>
        </div>
      </> : <span>{selection.templateVersionId ? '历史记录所用模板' : '默认打印模板'} {first && 'v' + first.templateVersionNo}</span>}
      {scale < 1 && <Button size="small" onClick={() => setFit(!fit)}>{fit ? '原始大小' : '适应宽度'}</Button>}
      {!batch && orderIds.length > 1 && <Button disabled={sending} onClick={() => select({ids: orderIds})}>返回批量预览</Button>}
    </div>
    {error && <Alert showIcon type="error" title={error} />}
    {catalogError && <Alert showIcon type="warning" title={catalogError} />}
    {warning && <Alert showIcon type="warning" title={warning} />}
    {!!reprints.length && <Alert showIcon type="warning" title={'以下 ' + reprints.length + ' 单已确认出纸'}
      description={<>
        <div className="print-risks">{reprints.map(({order}) =>
          <div key={order.id}>{order.orderNo} · 累计 {order.printSummary!.confirmedCount} 次
            {order.printSummary!.status === 'reprint_required' && ' · 修改后待重打'}</div>)}</div>
        <Checkbox checked={confirmed} disabled={!!pending.current || sending || blocked} onChange={e => setConfirmed(e.target.checked)}>
          确认重打以上 {reprints.length} 单
        </Checkbox>
      </>} />}
    {loading && <Spin />}
    {first && <div className="print-stage" style={{'--paper-scale': fit ? scale : 1} as CSSProperties}>
      <PrintDocument items={items} onReady={setPages} />
    </div>}
    {batch && first && <div className="print-version-bar">
      <div><span>查看历史：</span><select aria-label="查看历史" disabled={sending} value={historyId} onChange={e => setHistoryId(e.target.value)}>
        {items.map(({order}) => <option key={order.id} value={order.id}>{order.orderNo}</option>)}
      </select></div>
    </div>}
    <div className="card print-job-history-card" inert={sending}>
      <PrintHistory orderId={historyId} refreshKey={historyKey}
        onChanged={() => { changed(); select({...selection}); }}
        onPreview={job => {
          select({ids: [job.orderId], revisionId: job.orderRevisionId, templateVersionId: job.templateVersionId});
          root.current?.scrollIntoView({block: 'start'});
        }} />
    </div>
    {result && <PrintResults {...result} orderNumbers={Object.fromEntries(items.map(({order}) => [order.id, order.orderNo]))}
      onChanged={changed} onDismiss={() => { setResult(undefined); select({...selection}); }} />}
    {isAdmin && settings && <Modal open width="min(1440px, 98vw)" footer={null} centered closable={false}
      mask={{closable: false}} keyboard={false} styles={{body: {maxHeight: '92dvh', overflow: 'auto'}}}>
      <PrintTemplateManager onSelectTemplate={useTemplate} onClose={() => { setSettings(false); setCatalogKey(key => key + 1); select({...selection}); }} />
    </Modal>}
  </div>;
}
