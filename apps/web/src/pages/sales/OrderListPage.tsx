import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Drawer, Grid, Pagination, Spin, Tabs, message } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import type { OrderLineQuery } from '../../api/types.js';
import * as api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { OrderPrintPreview } from '../printing/OrderPrintPreview.js';
import { OrderDetailPage } from './OrderDetailPage.js';
import { OrderFilters } from './OrderFilters.js';
import { OrderResults, type Result } from './OrderResults.js';
import './order-list.css';

const OrderEditPage = lazy(() => import('./OrderEditPage.js').then(m => ({ default: m.OrderEditPage })));
type View = Result['view'];
type Action = { kind: 'edit'; id: string } | { kind: 'print'; id: string; orderIds?: string[]; revisionId?: string };
const firstPage = { page: 1, limit: 20 };

export function OrderListPage({ onNewOrder, printing }: { onNewOrder: () => void; printing?: boolean }) {
  const { isAdmin } = useAuth();
  const mobile = !Grid.useBreakpoint().md;
  const [view, setView] = useState<View>('orders');
  const [filters, setFilters] = useState<OrderLineQuery>({});
  const [positions, setPositions] = useState({ orders: firstPage, lines: firstPage });
  const [selected, setSelected] = useState<string[]>([]);
  const [result, setResult] = useState<Result>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [detail, setDetail] = useState<{ id: string; revisionId?: string }>();
  const [action, setAction] = useState<Action>();
  const origin = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);
  const scroll = useRef({ orders: { top: 0, left: 0 }, lines: { top: 0, left: 0 } });
  const { page, limit } = positions[view];
  const lines = view === 'lines';

  function rememberScroll() {
    scroll.current[view] = {
      top: root.current?.closest('main')?.parentElement?.scrollTop ?? 0,
      left: root.current?.querySelector('.ant-table-content')?.scrollLeft ?? 0,
    };
  }

  useLayoutEffect(() => {
    const container = root.current?.closest('main')?.parentElement;
    if (action) {
      container?.scrollTo(0, 0);
    } else if (result?.view === view) {
      const { top, left } = scroll.current[view];
      container?.scrollTo(0, top);
      root.current?.querySelector('.ant-table-content')?.scrollTo(left, 0);
    }
  }, [result, action, view]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      const { product, ...common } = filters;
      const query = { ...common, page, limit };
      const next: Result = lines
        ? { view: 'lines', data: await api.listOrderLines({ ...query, product }) }
        : { view: 'orders', data: await api.listOrders(query) };
      if (!active) return;
      const last = Math.max(1, Math.ceil((next.data.total ?? next.data.items.length) / limit));
      if (page > last) {
        scroll.current[view].top = 0;
        setPositions(p => ({ ...p, [view]: { page: last, limit } }));
        return;
      }
      if (next.view === 'orders') {
        const invalid = new Set(next.data.items.filter(row => row.status !== 'confirmed').map(row => row.id));
        setSelected(ids => next.data.total === 0 ? [] : ids.filter(id => !invalid.has(id)));
      }
      setResult(next);
      setLoading(false);
    }
    load().catch(e => {
      if (!active) return;
      setError(e instanceof Error ? e.message : '查询失败');
      setResult(undefined);
      setLoading(false);
    });
    return () => { active = false; };
  }, [filters, view, page, limit, refresh]);

  function query(next: OrderLineQuery) {
    setSelected([]);
    const resetBoth = (Object.keys(next) as (keyof OrderLineQuery)[]).some(key =>
      key !== 'product' && next[key] !== filters[key]);
    for (const key of ['orders', 'lines'] as const) {
      if (resetBoth || key === view) scroll.current[key] = { top: 0, left: 0 };
    }
    setPositions(p => ({
      orders: resetBoth || !lines ? { ...p.orders, page: 1 } : p.orders,
      lines: resetBoth || lines ? { ...p.lines, page: 1 } : p.lines,
    }));
    setResult(undefined);
    setFilters(next);
  }

  function changePage(page: number, count: number) {
    if (page === positions[view].page && count === limit) return;
    scroll.current[view].top = 0;
    setResult(undefined);
    setPositions(p => ({ ...p, [view]: { page: count === limit ? page : 1, limit: count } }));
  }

  function changeView(key: string) {
    rememberScroll();
    setSelected([]);
    setResult(undefined);
    setView(key === 'lines' ? 'lines' : 'orders');
  }

  function changed() {
    // 操作有可能让该单退出原筛选，不能将它留在不可见的批量选择中。
    if (detail && (filters.status || filters.paymentStatus || filters.printStatus || filters.customerName || filters.warehouseName)) {
      setSelected(ids => ids.filter(id => id !== detail.id));
    }
    if (action?.kind === 'print' && filters.printStatus) {
      const printed = new Set(action.orderIds ?? [action.id]);
      setSelected(ids => ids.filter(id => !printed.has(id)));
    }
    setRefresh(n => n + 1);
  }

  function start(next: Action) {
    rememberScroll();
    setAction(next);
  }
  function print(id: string, revisionId?: string) {
    if (detail) setDetail({ id, revisionId });
    start({ kind: 'print', id, revisionId });
  }

  const batch = <Button type={mobile ? 'primary' : 'default'} icon={<PrinterOutlined aria-hidden />}
    disabled={!selected.length || loading || !!error}
    onClick={() => start({ kind: 'print', id: selected[0]!, orderIds: selected })}>批量打印 ({selected.length})</Button>;
  return <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }}>
    <section ref={root} className="order-center tabular-nums" hidden={!!action} tabIndex={-1}>
      <header>
        <h1>销售订单管理</h1>
        <div className="oc-actions">
          {!lines && !mobile && batch}
          {isAdmin && <Button type="primary" icon={<PlusOutlined aria-hidden />} onClick={onNewOrder}>新建订单</Button>}
        </div>
      </header>
      {printing && <p>请选择需要打印的已确认订单，可跨页勾选后批量打印。</p>}
      <div className="oc-panel">
        <Tabs activeKey={view} items={[{ key: 'orders', label: '订单列表' }, { key: 'lines', label: '商品明细' }]} onChange={changeView} />
        <OrderFilters lines={lines} admin={isAdmin} mobile={mobile} onQuery={query} />
        {error && <Alert type="error" title={error} action={<Button onClick={() => setRefresh(n => n + 1)}>重试</Button>} />}
        <Spin spinning={loading}>
          {result?.view === view ? <>
            <OrderResults result={result} admin={isAdmin} mobile={mobile} selected={selected}
              onSelect={ids => {
                if (ids.length > 200) void message.warning('一次最多可打印 200 单');
                else setSelected(ids);
              }}
              onDetail={(id, trigger) => { rememberScroll(); origin.current = trigger; setDetail({ id }); }}
              onPrint={print} />
            <Pagination current={page} total={result.data.total ?? result.data.items.length} pageSize={limit}
              onChange={changePage} size={mobile ? 'small' : 'middle'} simple={mobile}
              showSizeChanger={!mobile} pageSizeOptions={[10, 20, 50, 100]} showTotal={n => '共 ' + n + ' 条'} />
          </> : loading && <div style={{ height: 150 }} />}
        </Spin>
      </div>
      {!lines && selected.length > 0 && <div className="oc-selection">
        <span>已选 {selected.length} 单</span>
        <Button type="link" onClick={() => setSelected([])}>清空</Button>{mobile && batch}
      </div>}
    </section>

    <Drawer title="订单详情" size={mobile ? '100%' : '80%'} open={!!detail && !action} destroyOnHidden
      styles={{ body: { padding: mobile ? 12 : 20 } }} focusable={{ focusTriggerAfterClose: false }}
      onClose={() => setDetail(undefined)}
      afterOpenChange={open => {
        if (!open && !action) {
          const target = origin.current?.isConnected ? origin.current : root.current;
          target?.focus({ preventScroll: true });
        }
      }}>
      {detail && !action && <OrderDetailPage embedded orderId={detail.id} initialRevisionId={detail.revisionId}
        onBack={() => setDetail(undefined)} onChanged={changed} onPrintOrder={print} onEditOrder={id => start({ kind: 'edit', id })} />}
    </Drawer>

    {action?.kind === 'edit' && isAdmin && <Suspense fallback={<Spin />}>
      <OrderEditPage orderId={action.id} onBack={() => setAction(undefined)}
        onRevisionSuccess={id => { setDetail({ id }); setAction(undefined); changed(); }} />
    </Suspense>}
    {action?.kind === 'print' && <OrderPrintPreview orderId={action.id} orderIds={action.orderIds}
      initialRevisionId={action.revisionId} onBack={() => setAction(undefined)} onChanged={changed} />}
  </ConfigProvider>;
}
