import { Button, Checkbox, Empty, Table, Tag, type TableColumnsType } from 'antd';
import type { OrderLineRowPublic, OrderSummaryAny, OrderPageAdmin, OrderPagePublic, OrderLinePagePublic } from '../../api/types.js';
import { formatShanghaiDate, formatShanghaiInstant } from '../reports/reportHelpers.js';
import { resultLabels } from '../printing/printResultLogic.js';

export type Result = { view: 'orders'; data: OrderPageAdmin | OrderPagePublic } | { view: 'lines'; data: OrderLinePagePublic };
type Row = OrderSummaryAny | OrderLineRowPublic;
const statusText = { draft: '草稿', confirmed: '已确认', voided: '已作废' };
const paymentText = { unpaid: '未收款', partial: '部分结清', settled: '已结清' };
const printText = { printed: '已打印', unprinted: '未打印', reprint_required: '待重打' };

function printState(row: Row) {
  const s = row.printSummary;
  if (!s) return 'currentRevisionPrintStatus' in row && row.currentRevisionPrintStatus === 'user_confirmed' ? '已打印' : '—';
  return <span className={s.status === 'reprint_required' ? 'oc-warn' : undefined}>
    <span>{printText[s.status]}{s.confirmedCount > 0 && ' ' + s.confirmedCount + ' 次'}</span>
    {s.lastConfirmedAt && <small>{formatShanghaiInstant(s.lastConfirmedAt).slice(0, 16)}</small>}
    {s.lastAttemptStatus && s.lastAttemptStatus !== 'user_confirmed' && <small>最近{resultLabels[s.lastAttemptStatus]}</small>}
  </span>;
}

function warehouse(row: Row) {
  if ('line' in row) return row.line.warehouseName;
  const list = row.warehouses ?? [];
  return list.length > 1 ? <span title={list.map(w => w.name).join('、')}>多仓</span> : list[0]?.name || '—';
}

function date(row: Row) {
  return <>{formatShanghaiDate(row.businessAt ?? ('confirmedAt' in row ? row.confirmedAt : undefined))}
    {row.dateSource === 'created' && <small>创建日期</small>}</>;
}

function product(row: OrderLineRowPublic) {
  return <span>{row.line.productName}
    {row.line.kind === 'return_history' && <small>已退货历史段（只读）</small>}
  </span>;
}

function status(row: Row) {
  return <Tag color={row.status === 'confirmed' ? 'green' : row.status === 'draft' ? 'gold' : 'default'}>{statusText[row.status]}</Tag>;
}

function delivery(row: Row) {
  return row.deliveryStatus === 'delivered' ? '已配送' : row.status === 'confirmed' ? '待配送' : '—';
}

export function OrderResults({ result, admin, mobile, selected, onSelect, onDetail, onPrint }: {
  result: Result;
  admin: boolean;
  mobile: boolean;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onDetail: (id: string, trigger: HTMLButtonElement) => void;
  onPrint: (id: string) => void;
}) {
  function link(row: Row) {
    return <button type="button" className="oc-link" onClick={e => onDetail('line' in row ? row.orderId : row.id, e.currentTarget)}>
      {row.orderNo}
    </button>;
  }
  function print(row: OrderSummaryAny) {
    return <Button type="link" size="small" title="打印单据" disabled={row.status !== 'confirmed'} onClick={() => onPrint(row.id)}>打印</Button>;
  }
  function check(row: OrderSummaryAny) {
    return <Checkbox aria-label={'选择 ' + row.orderNo} checked={selected.includes(row.id)} disabled={row.status !== 'confirmed'}
      onChange={e => onSelect(e.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))} />;
  }
  const totals = result.data.totals;
  const lines = result.view === 'lines';
  const summary = <div className="oc-totals">
    <b>筛选合计 {result.data.total ?? result.data.items.length} {lines ? '行' : '单'}</b>
    {totals && <>
      <strong>{lines ? '成交净额' : '成交金额'} ¥{totals.totalAmount}</strong>
      <span>退货冲减 ¥{totals.returnAmount}</span>
      {admin && 'receiptAmount' in totals && <>
        <span>应收 ¥{totals.receivableAmount}</span><span>已收 ¥{totals.receiptAmount}</span>
        <span>抵扣 ¥{totals.balanceAmount}</span><span>未收 ¥{totals.outstandingAmount}</span>
      </>}
    </>}
  </div>;

  if (mobile) return <>
    {result.data.items.length === 0 && <Empty description="暂无匹配记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
    {result.data.items.map(row => {
      const settlement = admin && 'settlement' in row ? row.settlement : null;
      return <article className="oc-card" key={'line' in row ? row.line.id : row.id}>
        <div>{!('line' in row) && check(row)}{link(row)}<time>{date(row)}</time></div>
        <div><b>{row.customerName}</b><span>{warehouse(row)}</span>{status(row)}</div>
        {'line' in row ? <>
          <div>{row.line.productCode || '—'} · {product(row)} {row.line.specification}</div>
          <div>{row.line.quantity ?? row.line.quantityBase} {row.line.unitName} · 单价 ¥{row.line.unitPrice}<strong>净额 ¥{row.line.netAmount}</strong></div>
          {row.line.remark && <small>{row.line.remark}</small>}
        </> : <>
          <div><strong>成交 ¥{row.totalAmount}</strong>{settlement && <span>{paymentText[settlement.paymentStatus]} · 未收 ¥{settlement.outstandingAmount}</span>}</div>
          {settlement && <small>已收 ¥{settlement.receiptAmount} · 抵扣 ¥{settlement.balanceAmount}</small>}
          {row.remark && <small>{row.remark}</small>}
          <div>{delivery(row)}{printState(row)}{print(row)}</div>
        </>}
      </article>;
    })}
    {summary}
  </>;

  const common = <T extends Row,>(): TableColumnsType<T> => [
    { title: '单号', width: 155, fixed: 'start', render: (_, row) => link(row) },
    { title: '日期', width: 99, render: (_, row) => date(row) },
    { title: '客户', dataIndex: 'customerName', width: 118 },
    { title: '仓库', width: 84, render: (_, row) => warehouse(row) },
  ];
  if (result.view === 'lines') return <>
    <Table<OrderLineRowPublic> rowKey={r => r.line.id} dataSource={result.data.items} size="small"
      scroll={{ x: 1250 }} pagination={false} tableLayout="fixed" columns={[
        ...common<OrderLineRowPublic>(),
        { title: '商品编码', width: 95, render: (_, r) => r.line.productCode || '—' },
        { title: '商品名称', width: 134, render: (_, r) => product(r) },
        { title: '规格', width: 85, render: (_, r) => r.line.specification || '—' },
        { title: '数量', width: 68, align: 'right', render: (_, r) => r.line.quantity ?? r.line.quantityBase },
        { title: '单位', width: 66, render: (_, r) => r.line.unitName },
        { title: '单价', width: 85, align: 'right', dataIndex: ['line', 'unitPrice'] },
        { title: '成交净额', width: 92, align: 'right', dataIndex: ['line', 'netAmount'] },
        { title: '状态', width: 78, render: (_, r) => status(r) },
        { title: '备注', render: (_, r) => r.line.remark || '—' },
      ]} />
    {summary}
  </>;
  const funds: TableColumnsType<OrderSummaryAny> = admin ? [
    { title: '已收', width: 80, align: 'right', render: (_, r) => 'settlement' in r && r.settlement?.receiptAmount || '—' },
    { title: '抵扣', width: 74, align: 'right', render: (_, r) => 'settlement' in r && r.settlement?.balanceAmount || '—' },
    { title: '未收', width: 82, align: 'right', render: (_, r) => 'settlement' in r && r.settlement ?
      <span className={r.settlement.paymentStatus !== 'settled' ? 'oc-warn' : undefined}>{r.settlement.outstandingAmount}
        <small>{paymentText[r.settlement.paymentStatus]}</small></span> : '—' },
  ] : [];
  return <>
    <Table<OrderSummaryAny> rowKey="id" dataSource={result.data.items} size="small" pagination={false} tableLayout="fixed"
      scroll={{ x: admin ? 1370 : 1130 }}
      rowSelection={{
        fixed: true, preserveSelectedRowKeys: true, selectedRowKeys: selected,
        onChange: keys => onSelect(keys.map(String)),
        getCheckboxProps: r => ({ disabled: r.status !== 'confirmed', 'aria-label': '选择 ' + r.orderNo }),
      }}
      columns={[
        ...common<OrderSummaryAny>(),
        { title: '成交金额', width: 93, align: 'right', dataIndex: 'totalAmount' },
        ...funds,
        { title: '状态', width: 78, render: (_, r) => status(r) },
        { title: '配送', width: 74, render: (_, r) => delivery(r) },
        { title: '打印情况', width: 137, render: (_, r) => printState(r) },
        { title: '备注', render: (_, r) => r.remark || '—' },
        { title: '操作', width: 65, fixed: 'end', render: (_, row) => print(row) },
      ]} />
    {summary}
  </>;
}
