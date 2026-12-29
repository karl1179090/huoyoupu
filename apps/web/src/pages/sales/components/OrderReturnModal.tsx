import { useState } from 'react';
import { Alert, Empty, Input, Modal, Select } from 'antd';
import { formatMoney } from '@huoyoupu/money';
import type { OrderAny, OrderAdmin } from '../../../api/types.js';
import { confirmReturn } from '../../../api/client.js';
import { useAuth } from '../../../context/AuthContext.js';
import { prepareReturn, type ReturnDraft } from './orderReturnLogic.js';
import { useOrderAction } from './useOrderAction.js';
import './order-returns.css';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  order: OrderAny;
  onReturnSuccess: () => void;
  onConflict?: () => void;
}

export function OrderReturnModal(props: Props) {
  const { order } = props;
  const { isAdmin } = useAuth();
  if (!isAdmin || !props.isOpen || !('accountChanges' in order) ||
    !order.isCurrentRevision || order.status !== 'confirmed') return null;
  return <ReturnDialog key={order.id + ':' + order.version} {...props} order={order} />;
}

function ReturnDialog({ order, onClose, onReturnSuccess, onConflict }: Omit<Props, 'order'> & { order: OrderAdmin }) {
  const [reason, setReason] = useState('');
  const [drafts, setDrafts] = useState<Record<string, ReturnDraft>>({});
  const action = useOrderAction(onClose, onReturnSuccess, onConflict);
  const { rows, valid, inputs, total } = prepareReturn(order.lines, drafts);
  const canSubmit = valid && !!reason.trim() && !action.failure?.conflict;
  const conflicts = rows.filter(row => action.failure?.lineIds?.includes(row.line.id));
  function update(id: string, patch: ReturnDraft) {
    action.clearError();
    setDrafts(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }
  return (
    <Modal {...action.modal} centered width={870} title={`办理退货 · ${order.orderNo}`}
      okText={action.failure?.retry ? '重试原请求' : '确认办理退货'}
      okButtonProps={{ disabled: !canSubmit }}
      onOk={() => canSubmit && action.submit(async key => {
        const saved = await confirmReturn(order.id, { expectedVersion: order.version, reason: reason.trim(), lines: inputs }, key);
        return saved?.orderId === order.id && !!saved.id;
      })}>
      <div className="sales-return-form">
        <Alert type="info" showIcon title="退货只冲减应收，返库和退款需另行办理。" />
        <div className="sales-return-lines">
          {!rows.length && <Empty description="暂无商品明细" />}
          {rows.map(({ line, limit, usePackage, quantityBase, error, input, value }, i) => {
            const draft = drafts[line.id];
            const name = `第${i + 1}行 ${line.productName} ${line.warehouseName}`;
            const conflict = action.failure?.lineIds?.includes(line.id);
            return (
              <div className="sales-return-line" key={line.id} data-conflict={conflict}>
                <div>
                  <strong>{i + 1}. {line.productName}</strong>
                  <div>出货仓 · {line.warehouseName}</div>
                  <div className="sales-return-meta">{[line.productCode, line.specification].filter(Boolean).join(' · ')}</div>
                  <div>{line.quantity === null ? '基础量' : `原售 ${line.quantity} ${line.unitName} = `}
                    {line.quantityBase} 基础单位{line.quantity === null && `（${line.unitName}）`}
                    {line.multiplierBase > 1 && `（1${line.unitName}=${line.multiplierBase}基础单位）`}
                  </div>
                  <div>已退 {line.returnedQuantityBase} · <strong>可退 {limit}</strong> · 原行净额 ¥{line.netAmount}</div>
                  {line.allocations.length > 1 && limit > 0 && (
                    <Select aria-label={name + ' 原出库批次'} size="small" style={{ width: '100%' }}
                      value={draft?.allocationId ?? ''} disabled={action.locked}
                      onChange={allocationId => update(line.id, { allocationId })}
                      options={[
                        { value: '', label: '自动分配原批次（后扣先退）' },
                        ...line.allocations.map(a => ({ value: a.id, label: `批次 ${a.batchId} · 原出库 ${a.quantityBase}` })),
                      ]} />
                  )}
                </div>
                {limit ? (
                  <div className="sales-return-entry">
                    {line.multiplierBase > 1 && (
                      <label>退货单位
                        <Select aria-label={name + ' 退货单位'} size="small" style={{ width: '100%' }}
                          disabled={action.locked}
                          value={usePackage ? 'package' : 'base'}
                          onChange={mode => update(line.id, { mode: mode as 'package' | 'base', quantity: '' })}
                          options={[
                            { value: 'package', label: `按原单位 (${line.unitName}, 1=${line.multiplierBase})` },
                            { value: 'base', label: '按基础单位' },
                          ]} />
                      </label>
                    )}
                    <label>{usePackage ? `本次退货量（${line.unitName}）` : '本次退货量（基础单位）'}
                      <Input aria-label={name + ' 本次退货量'} inputMode={usePackage ? 'decimal' : 'numeric'}
                        placeholder={usePackage ? `最多${limit}基础` : `最多${limit}`}
                        value={draft?.quantity ?? ''} status={error || conflict ? 'error' : undefined}
                        disabled={action.locked} onChange={e => update(line.id, { quantity: e.target.value })} />
                      {usePackage && quantityBase !== undefined && !error && (
                        <small className="sales-return-meta">折合 {quantityBase} 基础单位</small>
                      )}
                    </label>
                    <label>返库处置
                      <Select aria-label={name + ' 返库处置'} style={{ width: '100%' }}
                        disabled={action.locked || !input} value={draft?.disposition ?? 'pending'}
                        onChange={disposition => update(line.id, { disposition })}
                        options={[{ value: 'pending', label: '待返库' }, { value: 'not_returning', label: '报损不返库' }]} />
                    </label>
                    <span>本次退货金额<br /><strong>{error ? '—' : '¥' + formatMoney(value)}</strong></span>
                    {(error || conflict) && <div role="alert">{error || '原行已变化，请刷新核对'}</div>}
                  </div>
                ) : <span className="sales-return-meta">{line.readOnly ? '只读历史行' : '无剩余可退量'}</span>}
              </div>
            );
          })}
        </div>
        <label>退货原因
          <Input value={reason} required maxLength={1000} placeholder="请填写退货原因" disabled={action.locked}
            onChange={e => { action.clearError(); setReason(e.target.value); }} />
        </label>
        <strong>已选 {inputs.length} 行 · 本次退货合计 {rows.some(row => row.error) ? '—' : '¥' + total}</strong>
        {action.failure && <Alert type="error" showIcon title={action.failure.message}
          description={conflicts.map(({ line }) => line.productName + '（' + line.warehouseName + '）').join('、')} />}
      </div>
    </Modal>
  );
}
