import { ArrowDownOutlined, ArrowUpOutlined, EditOutlined } from '@ant-design/icons';
import { Button, Checkbox, Form, Input, InputNumber, Popover, Select, Space } from 'antd';
import { useRef } from 'react';
import type { PrintConfig } from '../../api/types.js';
import {
  ALLOWED_COLUMN_FIELDS, ALLOWED_FOOTER_FIELDS, ALLOWED_HEADER_FIELDS, getDefaultPrintConfig, getDispatchConfig,
  getPaperDimensions, getPrintableWidthMm, getTotalColumnsWidthMm, makeColumn,
  NEEDLE_PRINTER_PAPER_PRESET, type PrintColumn, type PrintPaper,
} from './printConfigLogic.js';

function move<T>(items: T[], index: number, step: number) {
  const next = [...items];
  next.splice(index + step, 0, ...next.splice(index, 1));
  return next;
}

function SortButtons({ label, index, count, shift }: {
  label: string; index: number; count: number; shift: (step: number) => void;
}) {
  return <Space size={0}>
    <Button type="text" aria-label={'上移' + label} disabled={!index} icon={<ArrowUpOutlined />} onClick={() => shift(-1)} />
    <Button type="text" aria-label={'下移' + label} disabled={index === count - 1} icon={<ArrowDownOutlined />} onClick={() => shift(1)} />
  </Space>;
}

function OrderedFields<K extends string>({ options, values, change }: {
  options: readonly {field: K; label: string}[]; values: K[]; change: (next: K[]) => void;
}) {
  return <>
    {values.map((field, index) => {
      const label = options.find(item => item.field === field)?.label ?? field;
      return <div key={field} className="ptm-row">
        <Checkbox checked onChange={() => change(values.filter(key => key !== field))}>{label}</Checkbox>
        <SortButtons label={label} index={index} count={values.length} shift={step => change(move(values, index, step))} />
      </div>;
    })}
    <Space wrap size={[10, 3]}>
      {options.filter(item => !values.includes(item.field)).map(({field, label}) =>
        <Checkbox key={field} checked={false} onChange={() => change([...values, field])}>{label}</Checkbox>)}
    </Space>
  </>;
}

function Measure({ label, value, change, unit = 'mm' }: {
  label: string; value: number | undefined; change: (value: number) => void; unit?: string;
}) {
  return <label className="ptm-measure">{label}
    <InputNumber aria-label={label} value={Number.isFinite(value) ? value : null} controls={false}
      suffix={unit} onChange={next => change(next ?? NaN)} />
  </label>;
}

const sides = [['top', '上'], ['bottom', '下'], ['left', '左'], ['right', '右']] as const;

export function PrintConfigFields({ config, onChange }: {
  config: PrintConfig; onChange: (next: PrintConfig) => void;
}) {
  const { paper, columns, minRowHeightMm, headerFields } = config;
  const { marginsMm, marginMm } = paper;
  const dims = getPaperDimensions(paper);
  const dispatch = config.layout === 'dispatch';
  const hidden = useRef(new Map<string, PrintColumn>());
  const update = (patch: Partial<PrintConfig>) => onChange({...config, ...patch});
  const setPaper = (patch: Partial<PrintPaper>) => update({paper: {...paper, ...patch}});
  const setColumn = (index: number, patch: Partial<PrintColumn>) =>
    update({columns: columns.map((item, i) => index === i ? {...item, ...patch} : item)});
  const changeSize = (size: PrintPaper['size'] | 'dispatch' | 'standard' | 'needle') => {
    if (size === 'dispatch' || size === 'standard') {
      hidden.current.clear();
      return onChange(size === 'dispatch' ? getDispatchConfig() : getDefaultPrintConfig());
    }
    if (size === 'needle') {
      const {paper, minRowHeightMm} = NEEDLE_PRINTER_PAPER_PRESET;
      return update({paper, minRowHeightMm});
    }
    const {widthMm, heightMm, ...base} = paper;
    update({paper: size === 'custom' ? {...paper, ...dims, size} : {...base, size}});
  };
  const footer: NonNullable<PrintConfig['footerFields']> = config.footerFields ?? (dispatch
    ? ALLOWED_FOOTER_FIELDS.map(f => f.field) : ['issuerName', 'deliverySignature', 'customerSignature']);

  return <Form component="div" size="small" className="ptm-fields">
    <h4>纸张设置</h4>
    <div className="ptm-pair">
      <Select aria-label="纸型或预设" value={paper.size} onChange={changeSize} options={[
        {value: 'dispatch', label: '出货单预设 · 240 × 93 mm'},
        {value: 'standard', label: '配送单预设 · A4'},
        {value: 'needle', label: '针式纸 · 241 × 93 mm'},
        {value: 'A4', label: 'A4'}, {value: 'A5', label: 'A5'},
        {value: 'custom', label: dispatch ? '出货单 · 自定义' : '自定义'},
      ]} popupMatchSelectWidth={210} />
      <Select aria-label="纸张方向" value={paper.orientation}
        onChange={orientation => setPaper(paper.size === 'custom' ? {orientation} : {orientation, widthMm: undefined, heightMm: undefined})}
        options={[{value: 'portrait', label: '纵向'}, {value: 'landscape', label: '横向'}]} />
      {paper.size === 'custom' && <>
        <Measure label="宽度" value={paper.widthMm} change={widthMm => setPaper({widthMm})} />
        <Measure label="高度" value={paper.heightMm} change={heightMm => setPaper({heightMm})} />
      </>}
      <Measure label="字号" value={config.fontSizePt ?? (dims.heightMm <= 130 ? 8 : 9)} unit="pt" change={fontSizePt => update({fontSizePt})} />
      <Measure label="最小行高" value={minRowHeightMm} change={minRowHeightMm => update({minRowHeightMm})} />
      <Checkbox checked={!!marginsMm} onChange={e => {
        const value = Number.isFinite(marginMm) ? marginMm : 0;
        setPaper({marginMm: value, marginsMm: e.target.checked
          ? {top: value, right: value, bottom: value, left: value} : undefined});
      }}>四边独立</Checkbox>
      {!marginsMm && <Measure label="统一边距" value={marginMm} change={marginMm => setPaper({marginMm})} />}
    </div>
    {marginsMm && <div className="ptm-pair">
      {sides.map(([key, name]) => <Measure key={key} label={name + '边距'} value={marginsMm[key]}
        change={value => setPaper({marginsMm: {...marginsMm, [key]: value}})} />)}
    </div>}

    <h4>明细列设置 <small>列宽 {getTotalColumnsWidthMm(columns)} / {getPrintableWidthMm(paper)} mm</small></h4>
    {columns.map((column, index) => {
      const label = ALLOWED_COLUMN_FIELDS.find(f => f.field === column.field)?.label ?? column.field;
      return <div className="ptm-column" key={column.field}>
        <Checkbox checked onChange={() => {
          hidden.current.set(column.field, column);
          update({columns: columns.filter(item => item !== column)});
        }}>{label}</Checkbox>
        <InputNumber aria-label={label + '列宽'} controls={false} value={Number.isFinite(column.widthMm) ? column.widthMm : null}
          onChange={value => setColumn(index, {widthMm: value ?? NaN})} />
        <Popover trigger="click" placement="bottom" content={<Space orientation="vertical">
          <Input aria-label={label + '列标题'} value={column.label} maxLength={80}
            onChange={e => setColumn(index, {label: e.target.value})} />
          <Select aria-label={label + '对齐方式'} value={column.align} onChange={align => setColumn(index, {align})}
            options={[{value: 'left', label: '居左'}, {value: 'center', label: '居中'}, {value: 'right', label: '居右'}]} />
        </Space>}>
          <Button type="text" aria-label={'编辑' + label + '列'} icon={<EditOutlined />} />
        </Popover>
        <SortButtons label={label} index={index} count={columns.length}
          shift={step => update({columns: move(columns, index, step)})} />
      </div>;
    })}
    <Space wrap size={[10, 3]}>
      {ALLOWED_COLUMN_FIELDS.filter(f => !columns.some(c => c.field === f.field)).map(item =>
        <Checkbox key={item.field} checked={false} onChange={() =>
          update({columns: [...columns, hidden.current.get(item.field) ?? makeColumn(item)]})}>{item.label}</Checkbox>)}
    </Space>

    <h4>单头字段</h4>
    <OrderedFields options={ALLOWED_HEADER_FIELDS.map(item => {
      if (dispatch && item.field === 'confirmedAt') return {...item, label: '出库日期'};
      if (dispatch && item.field === 'orderNo') return {...item, label: '出库编号'};
      return item;
    })} values={headerFields} change={headerFields => update({headerFields})} />
    <h4>备注与签收</h4>
    <Checkbox checked={config.showRemark} onChange={e => update({showRemark: e.target.checked})}>整单备注</Checkbox>
    <OrderedFields options={ALLOWED_FOOTER_FIELDS} values={footer} change={footerFields => update({footerFields})} />
  </Form>;
}
