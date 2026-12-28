import { useEffect, useRef, useState } from 'react';
import { Alert, AutoComplete, Checkbox, Input, Spin } from 'antd';
import { BarcodeOutlined, SearchOutlined } from '@ant-design/icons';
import * as api from '../../../api/client.js';
import type { Product } from '../../../api/types.js';
import type { PickerLineItem } from './batchPickerLogic.js';
import { quickLine, stockText } from './entryLogic.js';

interface Props {
  customerId: string;
  warehouseId: string;
  onAdd: (line: PickerLineItem) => void;
  onBusy: (busy: boolean) => void;
}

export function QuickProduct({ customerId, warehouseId, onAdd, onBusy }: Props) {
  const [scan, setScan] = useState(false);
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const enabled = !!customerId && !!warehouseId;
  const container = useRef<HTMLDivElement>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const input = useRef<React.ComponentRef<typeof AutoComplete>>(null);

  useEffect(() => {
    setProducts([]);
    setLoading(false);
    if (!enabled || scan || !query.trim()) return;
    let stale = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api.listProducts({ q: query.trim(), warehouseId }).then(page => {
        if (!stale) setProducts(page.items);
      }).catch(() => { if (!stale) setError('商品检索失败，请重试'); })
        .finally(() => { if (!stale) setLoading(false); });
    }, 160);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, enabled, warehouseId, scan]);

  function add(selected?: Product) {
    const barcode = scan ? query.trim() : undefined;
    if (!enabled || (!selected && !barcode)) return;
    setQuery('');
    setProducts([]);
    onBusy(true);
    pending.current++;
    input.current?.focus();
    // A scanner can deliver the next code before the previous price has arrived.
    queue.current = queue.current.then(async () => {
      const product = selected ?? (await api.listProducts({ barcode, warehouseId })).items[0];
      if (!product) throw new Error('未找到对应的启用商品');
      onAdd(await quickLine(product, warehouseId, customerId, barcode));
      requestAnimationFrame(() => {
        const row = container.current;
        if (row?.contains(document.activeElement)) row.scrollIntoView({ block: 'nearest' });
      });
    }).catch((e: unknown) => {
      setError(prev => [prev, (barcode || selected?.name) + ' · ' + (e instanceof Error ? e.message : '添加失败')].filter(Boolean).join('，'));
    }).finally(() => { if (--pending.current === 0) onBusy(false); });
  }

  return <>
    <div className="entry-quick" ref={container}>
      <AutoComplete ref={input} defaultActiveFirstOption disabled={!enabled} value={query} allowClear
        onChange={value => setQuery(value)} onSelect={id => add(products.find(p => p.id === id))}
        onInputKeyDown={e => {
          if (scan && e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); }
        }}
        options={products.map(p => ({ value: p.id, label: <div className="entry-option">
          <span>{p.code}　{p.name} {p.specification}</span><span>库存 {stockText(p)}</span>
        </div> }))}
        notFoundContent={!scan && query.trim() ? loading ? <Spin size="small" /> : '未找到商品' : null}>
        <Input aria-label="快速选货" prefix={scan ? <BarcodeOutlined /> : <SearchOutlined />}
          placeholder={!enabled ? '请先选择客户和仓库' : scan ? '扫描完整条码后回车' : '搜索商品名称、拼音码、编号、规格或条码'} />
      </AutoComplete>
      <Checkbox checked={scan} disabled={!enabled} onChange={e => {
        setScan(e.target.checked); setQuery(''); input.current?.focus();
      }}>扫码</Checkbox>
    </div>
    {error && <Alert type="error" title={error} closable onClose={() => setError('')} />}
  </>;
}
