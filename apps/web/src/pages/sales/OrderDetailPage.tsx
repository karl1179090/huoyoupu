import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Collapse, Descriptions, Dropdown, Grid, Space, Spin, Table, Tabs, Tag, message, type MenuProps, type TabsProps } from 'antd';
import { ArrowLeftOutlined, CreditCardOutlined, DownOutlined, EditOutlined, PrinterOutlined, ReloadOutlined, RollbackOutlined } from '@ant-design/icons';
import type { OrderAdmin, OrderAny, OrderLineAny, OrderSettlementDetail, SalesReturn, PrintJob } from '../../api/types.js';
import * as api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { PrintHistory } from '../printing/PrintResults.js';
import { resultLabels } from '../printing/printResultLogic.js';
import { collectAllPages, listAllOrderRevisions } from '../printing/printingLoaders.js';
import { formatShanghaiInstant, formatShanghaiDate } from '../reports/reportHelpers.js';
import { OrderReturnModal } from './components/OrderReturnModal.js';
import { OrderVoidModal } from './components/OrderVoidModal.js';
import { OrderReturnHistory } from './components/OrderReturnHistory.js';
import { OrderSettlementPanel } from './components/OrderSettlementPanel.js';
import { RestockModal } from './components/RestockModal.js';
import { useOrderAction } from './components/useOrderAction.js';
import './order-detail.css';

interface OrderDetailPageProps {
  orderId: string;
  initialRevisionId?: string;
  embedded?: boolean;
  onChanged?: () => void;
  onBack: () => void;
  onEditOrder: (orderId: string) => void;
  onEditDraftOrder?: (draft: OrderAdmin) => void;
  onPrintOrder: (orderId: string, revisionId?: string) => void;
}

const operationLabels: Record<string, string> = {
  createOrderDraft: '创建草稿', updateOrderDraft: '修改草稿', confirmOrder: '确认订单', reviseOrder: '更正订单',
  voidOrder: '作废订单', setDeliveryStatus: '更新配送状态', confirmReturn: '确认退货', recordRestock: '登记返库',
  settleOrder: '本单收款或抵扣', applyCustomerBalance: '抵扣余额', recordCashEvent: '登记收付款',
  reverseCashEvent: '冲正收付款', createPrintJob: '请求打印', createPrintBatch: '批量打印', setPrintJobStatus: '登记打印结果',
};
const printStatus = { printed: '已打印', unprinted: '未打印', reprint_required: '待重打' };
const pagination = (total: number) => total > 10 ? { pageSize: 10, showSizeChanger: false } : false;
const errorText = (e: unknown) => e instanceof Error ? e.message : '请求失败，请刷新后重试';

// 记录页签按需加载，切换订单、版本或刷新时随父组件重建。
function Records<T>({ load, children }: { load: () => Promise<T[]>; children: (items: T[]) => ReactNode }) {
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    load().then(data => { if (active) setItems(data); }, e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [attempt]);
  if (error) return <Alert type="error" title={error} action={<Button onClick={() => setAttempt(n => n + 1)}>重试</Button>} />;
  return items ? children(items) : <Spin />;
}

function Merchandise({ order, mobile }: { order: OrderAny; mobile: boolean }) {
  const multi = new Set(order.lines.map(l => l.warehouseId)).size > 1;
  const name = (l: OrderLineAny) => <>
    <strong>{l.productName}</strong>
    {l.kind === 'return_history' && <Tag>已退货历史段（只读）</Tag>}
    {multi && <small>{l.warehouseName}</small>}
    {l.multiplierBase !== 1 && <small>基础数量 {l.quantityBase}</small>}
    {l.returnedQuantityBase > 0 && <small>已退 {l.returnedQuantityBase} 基础单位</small>}
  </>;
  const address = order.deliverySnapshot;
  return <>
    <Descriptions className="od-info" size="small" column={mobile ? 1 : 2} colon={false} items={[
      { key: 'customer', label: '客户', children: address.customerName || '—' },
      { key: 'issuer', label: '开单人', children: order.issuerName || '—' },
      { key: 'warehouse', label: '仓库', children: multi ? '多仓' : order.lines[0]?.warehouseName || '—' },
      { key: 'recipient', label: '收货人', children: address.contactName || '—' },
      { key: 'date', label: order.confirmedAt ? '出库日期' : '创建日期', children: formatShanghaiDate(order.confirmedAt ?? order.createdAt) },
      { key: 'mobile', label: '配送电话', children: address.phone || '—' },
      { key: 'phone', label: '客户电话', children: order.customerPhone || '—' },
      { key: 'created', label: '创建时间', children: formatShanghaiInstant(order.createdAt) },
      { key: 'address', label: '地址', span: 'filled', children: address.address || '—' },
      { key: 'note', label: '备注', span: 'filled', children: order.remark || '—' },
    ]} />
    {mobile ? order.lines.map(l => <article key={l.id} className="od-line">
      <div><small>{l.productCode || '—'}</small>{name(l)}<small>{l.specification || '—'} · 单价 ¥{l.unitPrice}</small></div>
      <div>× {l.quantity ?? l.quantityBase} {l.unitName}<strong>¥{l.netAmount}</strong></div>
      {l.remark && <div>{l.remark}</div>}
    </article>) : <Table<OrderLineAny> size="small" rowKey="id" dataSource={order.lines} pagination={false} scroll={{ x: 740 }}
      tableLayout="fixed" columns={[
        { title: '商品编码', width: '12%', render: (_, l) => l.productCode || '—' },
        { title: '商品名称', width: '20%', render: (_, l) => name(l) },
        { title: '规格', width: '12%', render: (_, l) => l.specification || '—' },
        { title: '单位', width: '7%', dataIndex: 'unitName' },
        { title: '数量', width: '9%', align: 'right', render: (_, l) => l.quantity ?? l.quantityBase },
        { title: '单价', width: '12%', align: 'right', dataIndex: 'unitPrice' },
        { title: '金额', width: '13%', align: 'right', render: (_, l) => <strong>{l.netAmount}</strong> },
        { title: '备注', render: (_, l) => l.remark || '—' },
      ]} />}
    <div className="od-totals">
      <span>商品小计 ¥{order.subtotalAmount}</span><span>优惠 ¥{order.discountAmount}</span><span>抹零 ¥{order.roundOffAmount}</span>
      <strong>成交合计 ¥{order.totalAmount}</strong>
    </div>
  </>;
}

function PrintState({ order }: { order: OrderAny }) {
  const summary = order.printSummary;
  if (!summary) return <Tag>{order.currentRevisionPrintStatus === 'user_confirmed' ? '已打印' : '打印统计暂缺'}</Tag>;
  const attempt = summary.lastAttemptStatus;
  return <>
    <Tag color={summary.status === 'printed' ? 'green' : summary.status === 'reprint_required' ? 'orange' : 'default'}>
      {printStatus[summary.status]}
    </Tag>
    <span>累计打印 {summary.confirmedCount} 次{summary.lastConfirmedAt && ' · 最后确认 ' + formatShanghaiInstant(summary.lastConfirmedAt)}</span>
    {attempt && attempt !== 'user_confirmed' && <span>最近一次{resultLabels[attempt]}</span>}
  </>;
}

export function OrderDetailPage(props: OrderDetailPageProps) {
  const { isAdmin, user } = useAuth();
  // 切单或降权立即卸载旧内容，防止旧版本和管理员记录短暂出现在下一单。
  return <Detail key={[props.orderId, props.initialRevisionId, user?.id, isAdmin].join(':')} {...props} isAdmin={isAdmin} />;
}

function Detail({ orderId, initialRevisionId, embedded, onBack, onChanged, onEditOrder, onEditDraftOrder, onPrintOrder, isAdmin }:
  OrderDetailPageProps & { isAdmin: boolean }) {
  const [revision, setRevision] = useState(initialRevisionId);
  const [refresh, setRefresh] = useState(0);
  const [order, setOrder] = useState<OrderAny>();
  const [error, setError] = useState('');
  const [settlement, setSettlement] = useState<OrderSettlementDetail>();
  const [settlementError, setSettlementError] = useState('');
  const [tab, setTab] = useState<string>();
  const [dialog, setDialog] = useState<'pay' | 'return' | 'void'>();
  const [restock, setRestock] = useState<SalesReturn>();
  const mobile = !Grid.useBreakpoint().md;

  function reload() {
    setOrder(undefined);
    setSettlement(undefined);
    setError('');
    setSettlementError('');
    setRefresh(n => n + 1);
    status.clearError();
  }
  // 在批量登记部分成功后保留弹窗，其余记录依然可以重试。
  function printChanged() {
    setRefresh(n => n + 1);
    onChanged?.();
  }
  function changed() {
    reload();
    onChanged?.();
  }
  function view(id?: string) {
    setRevision(id);
    setTab(undefined);
    reload();
  }
  function closeDialog() { setDialog(undefined); }
  const status = useOrderAction(closeDialog, changed);
  useEffect(() => {
    let active = true;
    async function load() {
      const data = revision ? await api.getOrderRevision(orderId, revision) : await api.getOrder(orderId);
      if (!active) return;
      setError('');
      setSettlement(undefined);
      setSettlementError('');
      setOrder(data);
      if (!isAdmin || revision || !data.isCurrentRevision || data.status !== 'confirmed') return;
      try {
        const payment = await api.getOrderSettlement(orderId);
        if (payment.orderVersion !== data.version || payment.customerId !== data.customerId || payment.orderId !== data.id) {
          throw new Error('订单已变更，请刷新后重新核对本单结算。');
        }
        if (active) setSettlement(payment);
      } catch (e) {
        if (active) setSettlementError(errorText(e));
      }
    }
    void load().catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [orderId, isAdmin, revision, refresh]);

  if (!order) return <div className="od-loading">
    {error ? <Alert type="error" title={error} action={<Button onClick={reload}>重试</Button>} /> : <Spin />}
    {revision && <Button onClick={() => view()}>返回当前生效版本</Button>}
    {!embedded && <Button onClick={onBack}>返回列表</Button>}
  </div>;

  const { status: state, deliveryStatus, revisionNo } = order;
  const history = !!revision || !order.isCurrentRevision;
  const manage = isAdmin && !history && 'accountChanges' in order;
  const confirmed = state === 'confirmed';
  const draft = state === 'draft';
  const delivered = deliveryStatus === 'delivered';
  const canChange = manage && confirmed;
  const canPay = canChange && settlement && settlement.summary.paymentStatus !== 'settled';

  const working = status.modal.confirmLoading;
  const changeStatus = () => status.submit(async key => {
    const expectedVersion = order.version;
    if (draft) return (await api.confirmOrder(orderId, { expectedVersion }, key)).status === 'confirmed';
    const deliveryStatus = delivered ? 'not_delivered' : 'delivered';
    return (await api.setDeliveryStatus(orderId, { expectedVersion, deliveryStatus }, key)).deliveryStatus === deliveryStatus;
  });
  const more: MenuProps['items'] = [];
  if (mobile) more.push({ key: 'refresh', label: '刷新', onClick: changed });
  if (canChange) {
    if (mobile) {
      if (embedded) more.push({ key: 'edit', label: '编辑', onClick: () => onEditOrder(orderId) });
      more.push({ key: 'return', label: '退货', onClick: () => setDialog('return') });
    }
    more.push({ key: 'delivery', label: delivered ? '标为未配送' : '确认已配送', onClick: changeStatus });
    if (!delivered) more.push({ key: 'void', label: '作废订单', danger: true, onClick: () => setDialog('void') });
  }
  const toolbar = <div className="od-actions">
    {!mobile && <Button type="text" icon={<ReloadOutlined />} disabled={working} onClick={changed}>刷新</Button>}
    {isAdmin && !history && draft && 'accountChanges' in order && onEditDraftOrder && (
      <Button type="primary" icon={!mobile && <EditOutlined />} onClick={() => onEditDraftOrder(order)}>
        编辑草稿 / 确认
      </Button>
    )}
    {confirmed && !order.isDraftRevision && <Button disabled={working} icon={!mobile && <PrinterOutlined />} onClick={() => onPrintOrder(orderId, revision)}>打印预览</Button>}
    {canChange && (!mobile || !embedded) && <Button type="text" disabled={status.locked} icon={!mobile && <EditOutlined />}
      onClick={() => onEditOrder(orderId)}>{embedded ? '编辑' : '更正改单'}</Button>}
    {canPay && <Button disabled={status.locked} type="primary" autoInsertSpace={false} icon={!mobile && <CreditCardOutlined />}
      onClick={() => { setTab('pay'); setDialog('pay'); }}>收款</Button>}
    {canChange && !mobile && <Button type="text" disabled={status.locked} icon={<RollbackOutlined />} onClick={() => setDialog('return')}>退货</Button>}
    {mobile && more.length === 1 ? <Button icon={<ReloadOutlined />} onClick={changed}>刷新</Button> :
      !!more.length && <Dropdown trigger={['click']} menu={{ items: more }} disabled={status.locked}>
      <Button autoInsertSpace={false} loading={working}>更多{!mobile && <DownOutlined />}</Button>
    </Dropdown>}
  </div>;

  const tabs: NonNullable<TabsProps['items']> = [];
  if (canChange) tabs.push({ key: 'pay', label: '收款记录', children: settlement
    ? <OrderSettlementPanel detail={settlement} open={dialog === 'pay'} onClose={closeDialog} onChanged={changed} />
    : !settlementError && <Spin /> });
  if (manage && !draft) tabs.push({ key: 'returns', label: '退货记录', children:
    <Records load={() => collectAllPages(query => api.listOrderReturns(orderId, query))}>
      {items => <OrderReturnHistory items={items} onRestock={setRestock} />}
    </Records> });
  if (manage) tabs.push({ key: 'operations', label: '操作记录', children:
    <Records load={() => collectAllPages(query => api.listOrderOperations(orderId, query))}>
      {items => <Table size="small" rowKey="id" dataSource={items} pagination={pagination(items.length)} tableLayout="fixed"
        columns={[
          { title: '操作时间', render: (_, op) => formatShanghaiInstant(op.recordedAt) },
          { title: '操作人', render: (_, op) => op.actorName || '—' },
          { title: '操作', render: (_, op) => operationLabels[op.action] ?? op.action },
        ]} />}
    </Records> });
  tabs.push({ key: 'versions', label: '版本记录', children:
    <Records load={async () => (await listAllOrderRevisions(orderId)).sort((a, b) => b.revisionNo - a.revisionNo)}>
      {items => <Table size="small" rowKey="revisionId" dataSource={items} pagination={pagination(items.length)} tableLayout="fixed"
        columns={[
          { title: '版本号', width: mobile ? 64 : '18%', render: (_, r) => <>v{r.revisionNo} {r.isCurrent && <Tag color="green">当前</Tag>}</> },
          { title: '变更原因与时间', render: (_, r) => <>{r.changeReason}<small>{formatShanghaiInstant(r.createdAt)}</small></> },
          { title: '操作', width: mobile ? 82 : 154, render: (_, r) => r.revisionId === order.revisionId ? '正在查看' :
            <Button type="link" size="small" onClick={() => view(r.isCurrent ? undefined : r.revisionId)}>
              {mobile ? '查看' : '查看此版本快照'}
            </Button> },
        ]} />}
    </Records> });
  tabs.push({ key: 'print', label: '打印记录', children:
    !history ? <PrintHistory orderId={orderId} onChanged={printChanged} /> :
    <Records load={async () => (await collectAllPages(query => api.listPrintJobs(orderId, query)))
      .filter(job => job.orderRevisionId === order.revisionId)}>
      {items => <Table<PrintJob> size="small" rowKey="id" dataSource={items} pagination={pagination(items.length)} tableLayout="fixed"
        columns={[
          { title: '请求时间', render: (_, job) => formatShanghaiInstant(job.requestedAt) },
          { title: '模板版本', render: (_, job) => <span title={job.templateVersionId}>{job.templateVersionId.slice(0, 8)}</span> },
          { title: '结果', render: (_, job) => resultLabels[job.status] },
        ]} />}
    </Records> });

  return <section className={'order-detail tabular-nums' + (embedded ? ' od-embedded' : '')}>
    <header>
      {!embedded && <Button icon={<ArrowLeftOutlined />} size="small" onClick={onBack}>返回列表</Button>}
      <h1>订单 {order.orderNo}</h1><span>v{revisionNo}</span>
      {!mobile && toolbar}
    </header>
    {history && <Alert type="info" title={'【历史版本只读快照 · 版本号 #v' + revisionNo + '】'}
      description={order.isDraftRevision ? "这是草稿版本，不能打印。下方状态为订单当前状态。" : "订单、配送及打印状态显示当前情况。"} action={<Button onClick={() => view()}>返回当前生效版本</Button>} />}
    <div className="od-status">
      <Tag color={draft ? 'gold' : confirmed ? 'green' : 'red'}>{draft ? '草稿' : confirmed ? '已确认' : '已作废'}</Tag>
      <Tag color={confirmed ? 'blue' : 'default'}>{delivered ? '已配送 ' + formatShanghaiDate(order.deliveredAt) : confirmed ? '待配送' : '未配送'}</Tag>
      {settlement && <Tag color={canPay ? 'orange' : 'green'}>{canPay ? '未收 ¥' + settlement.summary.outstandingAmount : '已结清'}</Tag>}
      <PrintState order={order} />
    </div>
    {error && <Alert type="warning" title={'更新失败 · ' + error} action={<Button onClick={changed}>刷新</Button>} />}
    {status.failure && <Alert type="warning" title={status.failure.message} action={<>
      {status.failure.retry && <Button loading={working} onClick={changeStatus}>重试原请求</Button>}
      <Button disabled={working} onClick={changed}>刷新</Button>
    </>} />}
    {settlementError && <Alert type="warning" title={'结算信息暂不可用 · ' + settlementError} action={<Button onClick={changed}>刷新</Button>} />}
    <Merchandise order={order} mobile={mobile} />
    {manage && order.returnAmount !== '0.00' && <div className="od-credit">累计退货冲减: -¥{order.returnAmount}</div>}
    <Tabs destroyOnHidden items={tabs} activeKey={tabs.some(t => t.key === tab) ? tab : tabs[0]?.key} onChange={setTab} tabBarGutter={mobile ? 18 : 28} />
    {isAdmin && 'costAmount' in order && <Collapse size="small" items={[{
      key: 'cost', label: '成本与毛利', children: <>
        <p>成本 ¥{order.costAmount} · 毛利 ¥{order.grossProfit}</p>
        <Table size="small" tableLayout="fixed" rowKey="id" dataSource={order.lines} pagination={pagination(order.lines.length)}
          columns={[
            { title: '商品与仓库', render: (_, l) => <>{l.productName}<small>{l.warehouseName}</small></> },
            { title: '批次成本', align: 'right', dataIndex: 'costAmount' },
            { title: '毛利', align: 'right', dataIndex: 'grossProfit' },
          ]} />
      </>,
    }]} />}
    {mobile && !(manage && draft) && toolbar}
    {manage && draft && <footer className="order-bottom-actions-bar">
      <span className="order-bottom-summary-text">草稿状态 · 合计 ¥{order.totalAmount}</span>
      <Space>
        {onEditDraftOrder && (
          <Button disabled={working} icon={<EditOutlined />} onClick={() => onEditDraftOrder(order)}>
            编辑草稿
          </Button>
        )}
        <Button type="primary" loading={working} disabled={status.locked} onClick={changeStatus}>确认开单记账</Button>
      </Space>
    </footer>}
    {canChange && <>
      <OrderReturnModal order={order} isOpen={dialog === 'return'} onClose={closeDialog} onConflict={changed}
        onReturnSuccess={() => { setTab('returns'); changed(); void message.success('退货已确认'); }} />
      <OrderVoidModal order={order} isOpen={dialog === 'void'} onClose={closeDialog} onConflict={changed}
        onSuccess={() => { setTab('operations'); changed(); void message.success('订单已作废'); }} />
      {restock && <RestockModal isOpen salesReturn={restock} onClose={() => setRestock(undefined)} onRestockSuccess={changed} />}
    </>}
  </section>;
}
