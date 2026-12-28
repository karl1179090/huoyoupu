import { useState } from 'react';
import { Alert, Input, Modal } from 'antd';
import type { OrderAny } from '../../../api/types.js';
import { voidOrder } from '../../../api/client.js';
import { useAuth } from '../../../context/AuthContext.js';
import { useOrderAction } from './useOrderAction.js';

interface Props {
  order: OrderAny;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onConflict: () => void;
}

export function OrderVoidModal(props: Props) {
  const { order } = props;
  const { isAdmin } = useAuth();
  if (!props.isOpen || !isAdmin || !order.isCurrentRevision || !('accountChanges' in order)
    || order.status !== 'confirmed' || order.deliveryStatus !== 'not_delivered') return null;
  return <VoidDialog key={order.id + ':' + order.version} {...props} />;
}

function VoidDialog({ order, onClose, onSuccess, onConflict }: Props) {
  const [reason, setReason] = useState('');
  const action = useOrderAction(onClose, onSuccess, onConflict);
  const canSubmit = !!reason.trim() && !action.failure?.conflict;
  return (
    <Modal {...action.modal} centered title="作废未配送订单"
      okText={action.failure?.retry ? '重试原请求' : '确认作废'}
      okButtonProps={{ danger: true, disabled: !canSubmit }}
      onOk={() => canSubmit && action.submit(async key => {
        const saved = await voidOrder(order.id, { expectedVersion: order.version, reason: reason.trim() }, key);
        return saved?.id === order.id && saved.status === 'voided';
      })}>
      <p style={{ overflowWrap: 'anywhere', marginBottom: 12 }}><strong>{order.orderNo}</strong> · {order.deliverySnapshot.customerName} · 成交 ¥{order.totalAmount}</p>
      <Alert type="warning" showIcon title="请再次核对单号，作废后无法恢复"
        description="作废将自动回补未配送的库存锁定量，冲销本单应收，关联退货不再单独返库。已收款保留为客户余额，不自动退款。" />
      <label style={{ display: 'block', marginBlock: '12px 4px' }} htmlFor="void-reason">作废原因</label>
      <Input id="void-reason" required placeholder="请输入作废原因..." maxLength={1000} value={reason}
        disabled={action.locked} onChange={event => { action.clearError(); setReason(event.target.value); }} />
      {action.failure && <Alert type="error" showIcon title={action.failure.message} />}
    </Modal>
  );
}
