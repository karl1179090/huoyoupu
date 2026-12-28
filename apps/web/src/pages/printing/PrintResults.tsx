import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Flex, Modal, Select, Spin, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import * as api from '../../api/client.js';
import type { PrintJob, PrintJobPage, PrintStatusInput, PrintSummary } from '../../api/types.js';
import { useAuth } from '../../context/AuthContext.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';
import {
  initialRow, mapLimited, resolveOrderNumbers, restoreJobs, resultLabels, saveResult, type ResultRow,
} from './printResultLogic.js';
import './print-results.css';

type Result = PrintStatusInput['status'];
const choices: { value: Result; label: string }[] = [
  { value: 'user_confirmed', label: '确认出纸' },
  { value: 'user_cancelled', label: '取消出纸' },
  { value: 'client_error', label: '客户端错误' },
];
const pending = { value: 'requested', label: '暂不确认' } as const;
const resultColors = { requested: 'blue', user_confirmed: 'green', user_cancelled: 'default', client_error: 'red' };
const printLabels = { printed: '已打印', reprint_required: '修改后待重打', unprinted: '未打印' };
const printColors = { printed: 'green', reprint_required: 'orange', unprinted: 'default' };
const messageOf = (error: unknown) => error instanceof api.ClientError ? error.message : '读取打印记录失败，请重试';

interface PrintResultsProps {
  jobs: PrintJob[];
  orderNumbers: Record<string, string>;
  onChanged: () => void;
  onDismiss: () => void;
  clientError?: boolean;
}

export function PrintResults(props: PrintResultsProps) {
  const { user, isAdmin } = useAuth();
  const first = props.jobs[0];
  if (!first || !user) return null;
  if (!isAdmin && props.jobs.some(job => job.operatorId !== user.id)) {
    return <Modal open title="打印结果" onCancel={props.onDismiss} footer={null}>
      仅打印发起人或管理员可以登记结果。
    </Modal>;
  }
  return <ResultsDialog key={[user.id, user.role, first.id].join(':')} {...props} actorId={user.id} />;
}

function ResultsDialog({ jobs, orderNumbers, onChanged, onDismiss, clientError, actorId }: PrintResultsProps & { actorId: string }) {
  const [rows, setRows] = useState(() => jobs.map(job => initialRow(actorId, job)));
  const [saving, setSaving] = useState(false);
  const active = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const failed = rows.filter(row => row.error);
  const selected = failed.length ? failed : rows.filter(row => row.selection !== row.job.status);
  const single = rows.length === 1;
  const bulkAvailable = rows.some(row => row.job.status === 'requested' && !row.retryKey);
  const choose = (selection: PrintJob['status'], target?: ResultRow) => setRows(rows.map(row => {
    if (row.retryKey || row.saved || (target ? row !== target : row.job.status !== 'requested')) return row;
    return { job: row.job, selection };
  }));

  async function submit(status?: Result) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const updated = await mapLimited(rows, async row => {
      if (!active.current || row.saved || (failed.length && !row.error)) return row;
      return saveResult(actorId, status ? { ...row, selection: status } : row);
    });
    if (!active.current) return;
    busy.current = false;
    setSaving(false);
    setRows(updated);
    if (updated.some((row, i) => row.saved && !rows[i]?.saved)) onChanged();
    if (!updated.some(row => row.error)) onDismiss();
  }

  const first = rows[0]!;
  return <Modal open className="print-results no-print" width={single ? 500 : 700}
    title={single ? '登记打印结果' : '登记打印结果 · ' + rows.length + ' 单'}
    closable={!saving} keyboard={!saving} mask={{ closable: false }} onCancel={onDismiss}
    footer={<Flex gap={8} wrap justify="end">
      <Button disabled={saving} onClick={onDismiss}>{failed.length ? '稍后核对' : '暂不确认'}</Button>
      {single && !failed.length ? choices.map(({ value, label }) =>
        <Button key={value} disabled={saving || first.job.status === value} onClick={() => void submit(value)}
          type={value === 'user_confirmed' ? 'primary' : 'default'}>{label}</Button>)
        : <Button type="primary" loading={saving} disabled={!selected.length} onClick={() => void submit()}>
          {failed.length ? '重试未完成项' : '保存登记'}（{selected.length}）
        </Button>}
    </Flex>}>
    {clientError && <Alert type="warning" showIcon title="未能正常调起打印，请核实后登记客户端错误。" />}
    <p>仅确认完整出纸的订单。未确认的订单可从打印历史继续登记。</p>
    {first.job.batchId && <Typography.Text type="secondary" copyable={{ text: first.job.batchId }}>批次 {first.job.batchId.slice(0, 8)}</Typography.Text>}
    {!single && bulkAvailable && !failed.length && <Flex gap={6} wrap align="center" className="pr-bulk">
      <strong>待确认项</strong>
      {[...choices, pending].map(({ value, label }) =>
        <Button size="small" key={value} disabled={saving} onClick={() => choose(value)}>全部{label}</Button>)}
    </Flex>}
    {!!failed.length && <Alert showIcon type="warning" title={failed.length + ' 单登记未完成，重试不会再次打印。'} />}
    <div className="pr-list">
      {rows.map(row => {
        const { job } = row;
        const name = orderNumbers[job.orderId] || job.orderId;
        return <div key={job.id} className="pr-row">
          <div>
            <strong>{job.batchPosition && job.batchPosition + '. '}{name}</strong>
            <Tag color={resultColors[job.status]}>{resultLabels[job.status]}</Tag>
            {row.saved && <span>已保存</span>}
            {job.note && <div>{job.note}</div>}
          </div>
          {!single && !row.saved && <Select aria-label={name + ' 的打印结果'} disabled={saving || !!failed.length}
            value={row.selection} options={job.status === 'requested' ? [pending, ...choices] : choices}
            onChange={status => choose(status, row)} />}
          {row.error && <Typography.Text type="danger">拟登记为「{resultLabels[row.selection]}」 · {row.error}</Typography.Text>}
        </div>;
      })}
    </div>
  </Modal>;
}

interface PrintHistoryProps {
  orderId: string;
  onChanged: () => void;
  refreshKey?: number;
  onPreview?: (job: PrintJob) => void;
}
const pageSize = 10;

export function PrintHistory(props: PrintHistoryProps) {
  const { user } = useAuth();
  if (!user) return null;
  return <History key={[props.orderId, user.id, user.role].join(':')} {...props} actorId={user.id} />;
}

function History({ orderId, onChanged, onPreview, refreshKey, actorId }: PrintHistoryProps & { actorId: string }) {
  const { isAdmin } = useAuth();
  const [cursors, setCursors] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<{ page: PrintJobPage; number: string; summary?: PrintSummary }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState('');
  const [dialog, setDialog] = useState<Pick<PrintResultsProps, 'jobs' | 'orderNumbers'>>();
  const cursor = cursors.at(-1);
  const refresh = () => setReload(value => value + 1);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setHistory(undefined);
    setError('');
    Promise.all([api.listPrintJobs(orderId, { cursor, limit: pageSize }), api.getOrder(orderId)])
      .then(([page, order]) => {
        if (current) setHistory({ page, number: order.orderNo, summary: order.printSummary });
      }).catch(e => { if (current) setError(messageOf(e)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [orderId, cursor, refreshKey, reload]);

  async function recover(job: PrintJob) {
    if (restoring || (!isAdmin && job.operatorId !== actorId)) return;
    setRestoring(job.id);
    setError('');
    try {
      const jobs = await restoreJobs(job, cursor, pageSize);
      const orderNumbers = await resolveOrderNumbers(jobs, { [orderId]: history!.number });
      setDialog({ jobs, orderNumbers });
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法恢复打印任务，请刷新后重试');
    } finally { setRestoring(''); }
  }

  const summary = history?.summary;
  const next = history?.page.nextCursor;
  const disabled = loading || !!restoring;
  return <section className="pr-history no-print">
    <Flex align="center" justify="space-between" gap={8} wrap>
      <strong>打印历史</strong>
      <Button size="small" icon={<ReloadOutlined />} onClick={refresh} disabled={disabled}>刷新记录</Button>
    </Flex>
    {error && <Alert type="error" title={error} />}
    {loading ? <Spin /> : history && <>
      <Flex gap={8} wrap align="center" className="pr-summary">
        <strong className="pr-number">{history.number}</strong>
        {summary ? <>
          <Tag color={printColors[summary.status]}>{printLabels[summary.status]}</Tag>
          <span>累计确认 {summary.confirmedCount} 次</span>
          <span>最后确认 {formatShanghaiInstant(summary.lastConfirmedAt)}</span>
          {summary.lastAttemptStatus && <span>最近一次 · {resultLabels[summary.lastAttemptStatus]}</span>}
        </> : '暂无打印统计'}
      </Flex>
      {!history.page.items.length && <Typography.Text type="secondary">暂无打印记录</Typography.Text>}
      {history.page.items.map(job => <div key={job.id} className="pr-row">
        <div>
          <Flex wrap gap={6} align="center">
            <Tag color={resultColors[job.status]}>{resultLabels[job.status]}</Tag>
            <span>请求于 {formatShanghaiInstant(job.requestedAt)}</span>
            <span title={job.batchId}>{job.batchId ? '批次 ' + job.batchId.slice(0, 8) + ' · 第 ' + job.batchPosition + ' 单' : '单张'}</span>
          </Flex>
          <Typography.Text type="secondary">
            <span title={job.orderRevisionId}>订单版本 {job.orderRevisionId.slice(0, 8)}</span>
            <span title={job.templateVersionId}> · 模板 {job.templateVersionId.slice(0, 8)}</span>
            <span title={job.operatorId}> · {job.operatorId === actorId ? '本人' : '操作员 ' + job.operatorId.slice(0, 8)}</span>
          </Typography.Text>
          {job.note && <div>{job.note}</div>}
        </div>
        <Flex gap={6} wrap>
          {onPreview && <Button size="small" disabled={disabled} onClick={() => onPreview(job)}>预览此版本</Button>}
          {(isAdmin || job.operatorId === actorId) && <Button size="small" disabled={disabled} loading={restoring === job.id}
            onClick={() => void recover(job)}>{job.batchId ? '恢复批次' : '登记结果'}</Button>}
        </Flex>
      </div>)}
      {(next || cursors.length > 0) && <Flex justify="end" align="center" gap={8}>
        <Button disabled={disabled || !cursor} onClick={() => setCursors(cursors.slice(0, -1))}>上一页</Button>
        第 {cursors.length + 1} 页
        <Button disabled={disabled || !next} onClick={() => next && setCursors([...cursors, next])}>下一页</Button>
      </Flex>}
    </>}
    {dialog && <PrintResults {...dialog} onChanged={() => { refresh(); onChanged(); }}
      onDismiss={() => { setDialog(undefined); refresh(); }} />}
  </section>;
}
