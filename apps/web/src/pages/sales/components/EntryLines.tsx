import { useState } from 'react';
import { Button, Grid, Input, Select, Table, Tag, Tooltip } from 'antd';
import { CopyOutlined, DeleteOutlined, HistoryOutlined } from '@ant-design/icons';
import type { OrderQuote, PriceHistoryRecord, Product, Warehouse } from '../../../api/types.js';
import {
  type PickerLineItem as Line,
  computeTargetBaseQuantity,
  getLineMultiplier,
  trimTrailingZerosPrice,
  validateQuantityInput,
  QUOTE_SOURCE_LABELS,
} from './batchPickerLogic.js';
import { stockText } from './entryLogic.js';
import { OrderLineEditor } from './OrderLineEditor.js';
import { PriceDetailsPanel } from './PriceDetailsPanel.js';

interface Props {
  lines: Line[];
  warehouses: Warehouse[];
  products?: Product[];
  quote?: OrderQuote;
  update: (line: Line) => void;
  replaceProduct?: (line: Line, product: Product) => void;
  remove: (line: Line) => void;
  duplicate: (line: Line) => void;
}

export function EntryLines({ lines, warehouses, products = [], quote, update, replaceProduct, remove, duplicate }: Props) {
  const desktop = Grid.useBreakpoint().md;
  const [manualExpanded, setManualExpanded] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState<Record<string, boolean>>({});
  const calculation = new Map(quote?.calculation.lines.map(l => [l.clientLineId, l]));

  const selectHistoryPrice = (line: Line, record: PriceHistoryRecord) => {
    const price = trimTrailingZerosPrice(record.unitPrice);
    update({
      ...line,
      unitPrice: price,
      priceEdited: true,
      priceOrigin: 'manual',
      priceVersion: undefined,
      priceSource: record.source === 'legacy' ? '沿用旧单价' : '沿用历史价',
      priceConflict: undefined,
    });
  };

  const keepManualPrice = (line: Line) => {
    update({
      ...line,
      priceEdited: true,
      priceOrigin: line.priceOrigin === 'gift' ? 'gift' : 'manual',
      priceVersion: undefined,
      priceSource: line.priceOrigin === 'gift' ? '手工赠品' : '保留手工价',
      priceConflict: undefined,
    });
  };

  const useNewQuote = (line: Line) => {
    const q = line.priceConflict?.quote;
    if (!q || q.status !== 'quoted') return;
    update({
      ...line,
      unitPrice: trimTrailingZerosPrice(q.unitPrice),
      priceEdited: false,
      priceOrigin: 'auto',
      priceVersion: q.priceVersion,
      priceQuote: q,
      priceSource: QUOTE_SOURCE_LABELS[q.source] ?? q.source,
      priceConflict: undefined,
    });
  };

  const setGift = (line: Line) => {
    update({
      ...line,
      unitPrice: '0.00',
      priceEdited: true,
      priceOrigin: 'gift',
      priceVersion: undefined,
      priceSource: '手工赠品',
      priceConflict: undefined,
    });
  };

  const editor = (line: Line, index: number) => (
    <div key={line.clientLineId + line.warehouseId}>
      {(!line.productId || !line.unitId) && products.length > 0 && replaceProduct && (
        <div style={{ marginBottom: 8, padding: 8, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Tag color="orange">历史明细待匹配</Tag>
          <span style={{ fontSize: 12 }}>{line.copyIssues?.join('；') || '请重选系统商品或删除此行'}</span>
          <Select
            aria-label="替换未匹配商品"
            showSearch={{ optionFilterProp: 'label' }}
            placeholder="选择系统商品完成映射"
            style={{ minWidth: 220 }}
            options={products.filter(p => p.active).map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
            onChange={pid => {
              const p = products.find(x => x.id === pid);
              if (p) replaceProduct(line, p);
            }}
          />
        </div>
      )}
      {desktop && (
        <PriceDetailsPanel
          line={line}
          showHistory={Boolean(historyOpen[line.clientLineId])}
          onSelectHistoryPrice={r => selectHistoryPrice(line, r)}
          onKeepManualPrice={() => keepManualPrice(line)}
          onUseNewQuote={() => useNewQuote(line)}
        />
      )}
      <OrderLineEditor
        line={line}
        index={index}
        detailsOnly={desktop}
        calculatedLine={calculation.get(line.clientLineId)}
        warehouses={warehouses}
        onChange={update}
        onRemove={() => remove(line)}
        onDuplicate={() => duplicate(line)}
      />
    </div>
  );

  if (!desktop) return <>{lines.map(editor)}</>;

  const autoExpandedKeys = lines
    .filter(l => l.priceConflict || l.priceQuote?.status === 'selection_required' || historyOpen[l.clientLineId])
    .map(l => l.clientLineId);
  const expandedRowKeys = Array.from(new Set([...manualExpanded, ...autoExpandedKeys]));

  return <Table<Line> className="entry-table" size="small" rowKey="clientLineId" pagination={false}
    dataSource={lines} scroll={{ x: 960 }} locale={{ emptyText: null }}
    expandable={{
      expandedRowRender: editor,
      expandedRowKeys,
      onExpand: (expanded, record) => {
        setManualExpanded(prev => expanded ? [...prev, record.clientLineId] : prev.filter(id => id !== record.clientLineId));
        if (!expanded) setHistoryOpen(prev => ({ ...prev, [record.clientLineId]: false }));
      },
      columnWidth: 44,
      columnTitle: <Tooltip title="展开批次与历史价格">展开</Tooltip>,
    }}
    columns={[
      { title: '序号', width: 46, align: 'center', render: (_, line, i) => line.allocationMode === 'manual' ? '手选' : i + 1 },
      {
        title: '商品名称 / 规格',
        render: (_, l) => (
          <div>
            <div>
              <b style={!l.productId || !l.unitId ? { color: 'var(--danger)' } : undefined}>{l.productName}</b>
              <small>{l.specification}</small>
            </div>
            {(!l.productId || !l.unitId) && (
              <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <small style={{ color: '#d97706' }}>{l.copyIssues?.join('；') || '请重选在售商品或删除该行'}</small>
                {replaceProduct && products.length > 0 && (
                  <Select
                    size="small"
                    aria-label={`选择商品替换 ${l.productName}`}
                    showSearch={{ optionFilterProp: 'label' }}
                    placeholder="选择匹配商品"
                    options={products.filter(p => p.active).map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                    onChange={pid => {
                      const p = products.find(x => x.id === pid);
                      if (p) replaceProduct(l, p);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        ),
      },
      { title: '仓库', width: '12%', render: (_, l) => <Select aria-label="出货仓库" value={l.warehouseId}
        options={warehouses.map(w => ({ value: w.id, label: w.name }))} onChange={warehouseId => update({ ...l, warehouseId })} /> },
      { title: '库存', width: '8%', align: 'right', render: (_, l) => stockText(l) },
      {
        title: '单位',
        width: '10%',
        render: (_, l) => (
          <Select
            aria-label="销售单位"
            value={l.unitId}
            options={l.units.map(u => ({ value: u.id, label: u.multiplierBase > 1 ? `${u.name}(${u.multiplierBase})` : u.name }))}
            onChange={unitId => {
              const nextUnit = l.units.find(u => u.id === unitId);
              const qCheck = validateQuantityInput(l.quantityRaw, nextUnit?.multiplierBase || 1);
              update({ ...l, unitId, ...qCheck });
            }}
          />
        ),
      },
      {
        title: '数量',
        align: 'right',
        width: '13%',
        render: (_, l) => {
          const multiplier = getLineMultiplier(l);
          const unit = l.units.find(u => u.id === l.unitId);
          const baseUnitName = l.units.find(u => u.id === l.baseUnitId)?.name ?? '';
          const baseQty = computeTargetBaseQuantity(l);
          return <>
            <Input
              aria-label="数量"
              inputMode="decimal"
              className="tabular-nums"
              value={l.quantityRaw}
              status={l.quantityError ? 'error' : undefined}
              onChange={e => update({ ...l, quantityRaw: e.target.value, ...validateQuantityInput(e.target.value, multiplier) })}
            />
            {l.quantityError ? (
              <small className="entry-error">{l.quantityError}</small>
            ) : (
              baseQty !== null && multiplier > 1 && (
                <small>1{unit?.name}={multiplier}{baseUnitName} · 共{baseQty}{baseUnitName}</small>
              )
            )}
          </>;
        },
      },
      {
        title: '单价 / 来源',
        align: 'right',
        width: '15%',
        render: (_, l) => {
          const hasHistory = (l.priceQuote?.recent?.length ?? 0) > 0 || (l.priceQuote?.candidates?.length ?? 0) > 0;
          const isAmbiguous = l.priceQuote?.status === 'selection_required';
          return <>
            <Input
              aria-label="成交单价"
              inputMode="decimal"
              className="tabular-nums"
              placeholder={isAmbiguous ? '请选择/手填' : l.priceQuote?.status === 'manual_required' ? '请手填单价' : '0.00'}
              status={!l.pricing && (!l.unitPrice.trim() || l.priceConflict) ? 'warning' : undefined}
              value={l.unitPrice}
              disabled={l.pricing}
              onChange={e => {
                const raw = e.target.value;
                update({
                  ...l,
                  unitPrice: raw,
                  priceEdited: true,
                  priceOrigin: 'manual',
                  priceVersion: undefined,
                  priceSource: '手工改价',
                  priceConflict: undefined,
                });
              }}
            />
            <div className="entry-price-meta">
              {l.priceConflict ? (
                <Tag color="orange">请核价</Tag>
              ) : isAmbiguous ? (
                <Tag color="orange">同日多价</Tag>
              ) : (
                <small>{l.priceSource}</small>
              )}
              <span className="entry-price-mini-actions">
                {l.priceOrigin !== 'gift' && (
                  <Button size="small" type="link" onClick={() => setGift(l)}>赠品</Button>
                )}
                {hasHistory && (
                  <Button
                    size="small"
                    type="link"
                    icon={<HistoryOutlined />}
                    onClick={() => setHistoryOpen(prev => ({ ...prev, [l.clientLineId]: !prev[l.clientLineId] }))}
                  >
                    {historyOpen[l.clientLineId] ? '收起历史' : '查看历史'}
                  </Button>
                )}
              </span>
            </div>
          </>;
        },
      },
      { title: '净额', width: '9%', align: 'right', render: (_, l) => <Tooltip title={calculation.has(l.clientLineId) ? '毛利 ¥' + calculation.get(l.clientLineId)?.grossProfit : undefined}><b>{calculation.get(l.clientLineId)?.netAmount ?? '—'}</b></Tooltip> },
      { title: '行备注', width: '9%', render: (_, l) => <Input aria-label="行备注" placeholder="选填" value={l.remark ?? ''}
        onChange={e => update({ ...l, remark: e.target.value })} /> },
      { title: '操作', width: 72, align: 'center', render: (_, l) => <>
        <Button size="small" type="text" title="复制明细" icon={<CopyOutlined />} onClick={() => duplicate(l)} />
        <Button size="small" type="text" danger title="删除该行" icon={<DeleteOutlined />} onClick={() => remove(l)} /></> },
    ]} />;
}
