import { useRef, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Select, Space, Table, Tag, message } from 'antd';
import { ClientError, generateIdempotencyKey, settleOrder } from '../../../api/client.js';
import type { OrderSettlementDetail, OrderSettlementInput, OrderSettlementRecord } from '../../../api/types.js';
import { useAuth } from '../../../context/AuthContext.js';
import { formatShanghaiDisplay } from '../../finance/financeLogic.js';
import { calculateOrderSettlement, type SettlementDraft } from './orderSettlementLogic.js';
import './order-settlement.css';

interface Props {
  detail: OrderSettlementDetail;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

function SettlementModal({ detail, onClose, onChanged }: Omit<Props, 'open'>) {
  // 编辑期间固定打开时的版本，避免后台刷新后将旧金额提交给新客户。
  const [initial] = useState(detail);
  const stale = initial.customerId !== detail.customerId || initial.orderVersion !== detail.orderVersion ||
    initial.accountVersion !== detail.accountVersion;
  const [draft, setDraft] = useState<SettlementDraft>({
    receiptAmount: detail.summary.outstandingAmount, balanceAmount: '', method: 'cash', note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [pending, setPending] = useState<{ key: string; body: OrderSettlementInput }>();
  const { input, fullReceipt, remaining, hasReceipt, error: invalid } = calculateOrderSettlement(initial, draft);
  const locked = busy || !!pending || stale;
  function update(changes: Partial<SettlementDraft>) {
    setDraft({ ...draft, ...changes });
    setError('');
  }

  async function submit() {
    if (running.current || !input || (stale && !pending)) return;
    running.current = true;
    setBusy(true);
    setError('');
    // 结果未知时只允许原样重试，避免重记同一笔实收。
    const request = pending ?? { key: generateIdempotencyKey(), body: input };
    try {
      const result = await settleOrder(detail.orderId, request.body, request.key);
      if (result?.orderId !== detail.orderId || !result.summary) throw new Error('未收到结算结果');
      void message.success({ key: 'order-settlement', content: request.body.receiptAmount === '0.00' ? '余额已抵扣' : '本单收款成功' });
    } catch (err) {
      if (!(err instanceof ClientError) || err.code === 'OPERATION_IN_PROGRESS' ||
          err.status === 408 || (err.status >= 500 && err.code !== 'RETRYABLE_CONFLICT')) {
        setPending(request);
        setError('入账结果尚未确认，请稍后重试原请求，或关闭后核对收款记录。');
        return;
      }
      if (err.status !== 409 && !['INVALID_CUSTOMER_ALLOCATION', 'INSUFFICIENT_CUSTOMER_CREDIT'].includes(err.code)) {
        setPending(undefined);
        setError(err.message);
        return;
      }
      void message.warning({ key: 'order-settlement', content: err.message + '。正在刷新，请重新核对本单结算。', duration: 6 });
    } finally {
      running.current = false;
      setBusy(false);
    }
    onClose();
    onChanged();
  }

  return (
    <Modal open title="本单收款" width={440} confirmLoading={busy}
      okText={pending ? '重试原请求' : hasReceipt ? '确认收款' : '确认抵扣'}
      okButtonProps={{ disabled: !input || (stale && !pending) }} cancelText={pending ? '关闭并核对' : '取消'}
      cancelButtonProps={{ disabled: busy }} closable={!busy} keyboard={!busy}
      mask={{ closable: false }} onOk={submit}
      onCancel={() => { if (!busy) { onClose(); if (pending) onChanged(); } }}>
      <div className="settlement-strip">
        <strong>本单未收 ¥{initial.summary.outstandingAmount}</strong>
        <span>可抵扣 ¥{initial.availableBalance}</span>
      </div>
      <Form layout="vertical" component="div" disabled={locked} className="settlement-form">
        <Form.Item label="余额抵扣" htmlFor="order-credit">
          <Space.Compact block>
            <Input id="order-credit" prefix="¥" inputMode="decimal" placeholder="0.00" value={draft.balanceAmount}
              onChange={e => update({ balanceAmount: e.target.value })} />
            <Button disabled={locked || detail.availableBalance === '0.00'}
              onClick={() => update({ balanceAmount: detail.availableBalance })}>全部抵扣</Button>
          </Space.Compact>
        </Form.Item>
        <Form.Item label="本次实收" htmlFor="order-receipt">
          <Space.Compact block>
            <Input id="order-receipt" prefix="¥" inputMode="decimal" placeholder="0.00" value={draft.receiptAmount}
              onChange={e => update({ receiptAmount: e.target.value })} />
            <Button autoInsertSpace={false} disabled={locked || !fullReceipt} onClick={() => update({ receiptAmount: fullReceipt })}>全收</Button>
            <Button disabled={locked || detail.availableBalance === '0.00'}
              onClick={() => update({ receiptAmount: '0.00' })}>仅抵扣</Button>
          </Space.Compact>
        </Form.Item>
        <Form.Item label="收款方式" htmlFor="order-method">
          <Select id="order-method" disabled={locked || !hasReceipt}
            value={draft.method} onChange={method => update({ method })} options={[
              { value: 'cash', label: '现金' }, { value: 'wechat', label: '微信' },
              { value: 'alipay', label: '支付宝' }, { value: 'bank_transfer', label: '银行转账' },
              { value: 'other', label: '其他' },
            ]} />
        </Form.Item>
        <Form.Item label="收款备注" htmlFor="order-note">
          <Input.TextArea id="order-note" maxLength={1000} rows={2} value={draft.note}
            onChange={e => update({ note: e.target.value })} />
        </Form.Item>
      </Form>
      {stale && !pending ? <Alert showIcon type="warning" title="订单或账户已变更，请关闭后重新核对本单结算。" />
        : error || invalid ? <Alert showIcon type={pending ? 'warning' : 'error'} title={error || invalid} />
        : <div role="status">本次结算后未收 <strong>¥{remaining}</strong></div>}
    </Modal>
  );
}

function source(record: OrderSettlementRecord) {
  const label = record.fundType === 'receipt' ? '实收' : '余额抵扣';
  return (record.kind === 'release' ? '释放' : record.atConfirmation ? '开单' : '后续') + label;
}

export function OrderSettlementPanel({ detail, open, onClose, onChanged }: Props) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  const { summary, records } = detail;
  const settled = summary.paymentStatus === 'settled';
  const released = new Set(records.map(r => r.reversesAllocationId).filter(Boolean));
  return (
    <section aria-label="本单结算" className="order-settlement tabular-nums">
      <div className="settlement-strip">
        <strong>本单结算</strong>
        <span>成交 ¥{summary.totalAmount}</span>
        <span>退货冲减 ¥{summary.returnAmount}</span>
        <span>应收 ¥{summary.receivableAmount}</span>
        <span>实收 ¥{summary.receiptAmount}</span>
        <span>余额抵扣 ¥{summary.balanceAmount}</span>
        <strong style={{ color: settled ? 'var(--success)' : 'var(--warning)' }}>
          {settled ? '已结清' : summary.paymentStatus === 'partial' ? '部分结清' : '未收款'} · 未收 ¥{summary.outstandingAmount}
        </strong>
      </div>
      <Table<OrderSettlementRecord> size="small" rowKey="id" dataSource={records} tableLayout="fixed"
        pagination={records.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
        locale={{ emptyText: '暂无收款或抵扣记录' }}
        columns={[
          { title: '类型与时间', width: '36%', render: (_, r) => <>
            <strong>{source(r)}</strong> {r.reversed && <Tag color="red">已冲正</Tag>}
            {r.customerId !== detail.customerId && <Tag>原客户</Tag>}
            <small>{formatShanghaiDisplay(r.recordedAt)}</small>
          </> },
          { title: '来源与备注', render: (_, r) => <>
            {r.receiptAmount !== null && <div>原收款 ¥{r.receiptAmount}</div>}
            <small>{r.receiptId ? '收款号' : '分录号'} {r.receiptId ?? r.sourceEntryId}</small>
            {r.occurredAt && <small>收款时间 {formatShanghaiDisplay(r.occurredAt)}</small>}
            {released.has(r.id) && <small>原分配 {r.id}</small>}
            {r.reversesAllocationId && <small>释放原分配 {r.reversesAllocationId}</small>}
            {r.note && <div>{r.note}</div>}
          </> },
          { title: '本单分配', width: '23%', align: 'right',
            render: (_, r) => <strong>{r.kind === 'release' ? '−' : ''}¥{r.amount}</strong> },
        ]} />
      {open && !settled && <SettlementModal key={detail.orderId} detail={detail} onClose={onClose} onChanged={onChanged} />}
    </section>
  );
}
