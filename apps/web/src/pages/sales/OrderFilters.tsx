import { useState, type ComponentProps } from 'react';
import { Button, DatePicker, Drawer, Form, Input, Select } from 'antd';
import { FilterOutlined } from '@ant-design/icons';
import type { OrderLineQuery } from '../../api/types.js';
import { toShanghaiStartOfDay } from '../reports/reportHelpers.js';

type Range = ComponentProps<typeof DatePicker.RangePicker>['value'];
type Fields = Pick<OrderLineQuery, 'orderNo' | 'product' | 'customerName' | 'warehouseName' | 'status' | 'printStatus' | 'paymentStatus'> & { dates?: Range };

export function OrderFilters({ lines, admin, mobile, onQuery }: {
  lines: boolean;
  admin: boolean;
  mobile: boolean;
  onQuery: (query: OrderLineQuery) => void;
}) {
  const [fields, setFields] = useState<Fields>({});
  const [beforeOpen, setBeforeOpen] = useState<Fields>();
  const update = (changes: Partial<Fields>) => setFields(current => ({ ...current, ...changes }));
  function submit(value: Fields) {
    const [start, end] = value.dates ?? [];
    onQuery({
      orderNo: value.orderNo?.trim() || undefined,
      customerName: value.customerName?.trim() || undefined,
      warehouseName: value.warehouseName?.trim() || undefined,
      status: value.status,
      printStatus: value.printStatus,
      paymentStatus: admin ? value.paymentStatus : undefined,
      product: value.product?.trim() || undefined,
      from: start ? toShanghaiStartOfDay(start.format('YYYY-MM-DD')) : undefined,
      to: end ? toShanghaiStartOfDay(end.add(1, 'day').format('YYYY-MM-DD')) : undefined,
    });
    setBeforeOpen(undefined);
  }

  const orderNo = <Input allowClear maxLength={64} placeholder="搜索单号" value={fields.orderNo ?? ''}
    onChange={e => update({ orderNo: e.target.value })} />;
  const product = <Input allowClear maxLength={200} placeholder="商品名称或编码" value={fields.product ?? ''}
    onChange={e => update({ product: e.target.value })} />;
  const form = <Form layout="inline" className="oc-filters" onFinish={() => submit(fields)}>
    {mobile ? <>
      <Form.Item label="开始日期">
        <DatePicker placeholder="开始日期" inputReadOnly value={fields.dates?.[0] ?? null} maxDate={fields.dates?.[1] ?? undefined}
          onChange={date => update({ dates: [date, fields.dates?.[1] ?? null] })} />
      </Form.Item>
      <Form.Item label="结束日期">
        <DatePicker placeholder="结束日期" inputReadOnly value={fields.dates?.[1] ?? null} minDate={fields.dates?.[0] ?? undefined}
          onChange={date => update({ dates: [fields.dates?.[0] ?? null, date] })} />
      </Form.Item>
    </> : <Form.Item label="日期">
      <DatePicker.RangePicker value={fields.dates ?? null} onChange={dates => update({ dates })}
        allowEmpty={[true, true]} placeholder={['开始日期', '结束日期']} />
    </Form.Item>}
    <Form.Item label="客户"><Input allowClear maxLength={200} placeholder="客户名称"
      value={fields.customerName ?? ''} onChange={e => update({ customerName: e.target.value })} /></Form.Item>
    <Form.Item label="仓库"><Input allowClear maxLength={100} placeholder="仓库名称"
      value={fields.warehouseName ?? ''} onChange={e => update({ warehouseName: e.target.value })} /></Form.Item>
    {(!mobile || lines) && <Form.Item label="单号">{orderNo}</Form.Item>}
    <Form.Item label="订单状态">
      <Select allowClear placeholder="订单状态" value={fields.status} onChange={status => update({ status })} options={[
        { value: 'draft', label: '草稿' }, { value: 'confirmed', label: '已确认' }, { value: 'voided', label: '已作废' },
      ]} />
    </Form.Item>
    {admin && <Form.Item label="收款状态">
      <Select allowClear placeholder="收款状态" value={fields.paymentStatus} onChange={paymentStatus => update({ paymentStatus })}
        options={[{ value: 'unpaid', label: '未收款' }, { value: 'partial', label: '部分结清' }, { value: 'settled', label: '已结清' }]} />
    </Form.Item>}
    <Form.Item label="打印情况">
      <Select allowClear placeholder="打印情况" value={fields.printStatus} onChange={printStatus => update({ printStatus })}
        options={[{ value: 'printed', label: '已打印' }, { value: 'unprinted', label: '未打印（含待重打）' },
          { value: 'reprint_required', label: '待重打' }]} />
    </Form.Item>
    {!mobile && lines && <Form.Item label="商品">{product}</Form.Item>}
    <div className="oc-actions">
      <Button type="primary" htmlType="submit">查询</Button>
      <Button onClick={() => { setFields({}); submit({}); }}>重置</Button>
    </div>
  </Form>;

  if (!mobile) return form;
  return <>
    <Form className="oc-search" onFinish={() => submit(fields)}>
      {lines ? product : orderNo}
      <Button type="primary" htmlType="submit">查询</Button>
      <Button icon={<FilterOutlined />} onClick={() => setBeforeOpen(fields)}>筛选</Button>
    </Form>
    <Drawer title="筛选条件" open={!!beforeOpen} destroyOnHidden placement="bottom" size="min(560px, 90dvh)"
      onClose={() => { if (beforeOpen) setFields(beforeOpen); setBeforeOpen(undefined); }}>
      {form}
    </Drawer>
  </>;
}
