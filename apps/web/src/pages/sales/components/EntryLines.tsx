import { Button, Grid, Input, Select, Table, Tooltip } from 'antd';
import { CopyOutlined, DeleteOutlined } from '@ant-design/icons';
import type { OrderQuote, Warehouse } from '../../../api/types.js';
import { type PickerLineItem as Line, validateQuantityInput } from './batchPickerLogic.js';
import { stockText } from './entryLogic.js';
import { OrderLineEditor } from './OrderLineEditor.js';

interface Props {
  lines: Line[];
  warehouses: Warehouse[];
  quote?: OrderQuote;
  update: (line: Line) => void;
  remove: (line: Line) => void;
  duplicate: (line: Line) => void;
}

export function EntryLines({ lines, warehouses, quote, update, remove, duplicate }: Props) {
  const desktop = Grid.useBreakpoint().md;
  const calculation = new Map(quote?.calculation.lines.map(l => [l.clientLineId, l]));
  const editor = (line: Line, index: number) => (
    <OrderLineEditor key={line.clientLineId + line.warehouseId} line={line} index={index} detailsOnly={desktop}
      calculatedLine={calculation.get(line.clientLineId)} warehouses={warehouses} onChange={update}
      onRemove={() => remove(line)} onDuplicate={() => duplicate(line)} />
  );
  if (!desktop) return <>{lines.map(editor)}</>;
  return <Table<Line> className="entry-table" size="small" rowKey="clientLineId" pagination={false}
    dataSource={lines} scroll={{ x: 900 }} locale={{ emptyText: null }}
    expandable={{ expandedRowRender: editor, columnWidth: 44, columnTitle: <Tooltip title="展开批次配置">批次</Tooltip> }}
    columns={[
      { title: '序号', width: 46, align: 'center', render: (_, line, i) => line.allocationMode === 'manual' ? '手选' : i + 1 },
      { title: '商品名称 / 规格', render: (_, l) => <><b>{l.productName}</b><small>{l.specification}</small></> },
      { title: '仓库', width: '13%', render: (_, l) => <Select aria-label="出货仓库" value={l.warehouseId}
        options={warehouses.map(w => ({ value: w.id, label: w.name }))} onChange={warehouseId => update({ ...l, warehouseId })} /> },
      { title: '库存', width: '8%', align: 'right', render: (_, l) => stockText(l) },
      { title: '单位', width: '9%', render: (_, l) => <Select aria-label="销售单位" value={l.unitId}
        options={l.units.map(u => ({ value: u.id, label: u.name }))} onChange={unitId => update({ ...l, unitId })} /> },
      { title: '数量', align: 'right', width: '8%', render: (_, l) => <>
        <Input aria-label="数量" inputMode="numeric" className="tabular-nums" value={l.quantityRaw}
          status={l.quantityError ? 'error' : undefined}
          onChange={e => update({ ...l, quantityRaw: e.target.value, ...validateQuantityInput(e.target.value) })} />
        {l.quantityError && <small className="entry-error">{l.quantityError}</small>}</> },
      { title: '单价', align: 'right', width: '12%', render: (_, l) => <>
        <Input aria-label="成交单价" inputMode="decimal" className="tabular-nums" value={l.unitPrice}
          disabled={l.pricing} onChange={e => update({ ...l, unitPrice: e.target.value, priceEdited: true, priceSource: '手动改价' })} />
        <small>{l.priceSource}</small></> },
      { title: '净额', width: '10%', align: 'right', render: (_, l) => <Tooltip title={calculation.has(l.clientLineId) ? '毛利 ¥' + calculation.get(l.clientLineId)?.grossProfit : undefined}><b>{calculation.get(l.clientLineId)?.netAmount ?? '—'}</b></Tooltip> },
      { title: '行备注', width: '12%', render: (_, l) => <Input aria-label="行备注" placeholder="选填" value={l.remark ?? ''}
        onChange={e => update({ ...l, remark: e.target.value })} /> },
      { title: '操作', width: 76, align: 'center', render: (_, l) => <>
        <Button size="small" type="text" title="复制明细" icon={<CopyOutlined />} onClick={() => duplicate(l)} />
        <Button size="small" type="text" danger title="删除该行" icon={<DeleteOutlined />} onClick={() => remove(l)} /></> },
    ]} />;
}
