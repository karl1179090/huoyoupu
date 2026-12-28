import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, ConfigProvider, Input, Select, Space } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import type { Address, AddressSnapshot, Customer, CustomerBalance, OrderDraftInput, OrderQuote, Warehouse } from '../../api/types.js';
import * as api from '../../api/client.js';
import { CustomerPickerModal } from './components/CustomerPickerModal.js';
import { BatchProductPicker } from './components/BatchProductPicker.js';
import { EntryLines } from './components/EntryLines.js';
import { QuickProduct } from './components/QuickProduct.js';
import { getAddressPayload, hasLineErrors, switchAllocationMode, type PickerLineItem as Line } from './components/batchPickerLogic.js';
import { calculatePayment, emptyPayment, priceFor, type Settlement } from './components/entryLogic.js';
import { normalizeMoneyInput } from './components/moneyInput.js';
import './entry.css';

type Selection = { customer: Customer; address?: Address; deliverySnapshot?: AddressSnapshot };
const message = (error: unknown) => error instanceof Error ? error.message : '请求失败，请重试';

function useQuote(payload?: OrderDraftInput) {
  const [result, setResult] = useState<{ input: OrderDraftInput; quote?: OrderQuote; error?: string }>();
  useEffect(() => {
    if (!payload) { setResult(undefined); return; }
    let stale = false;
    const timer = setTimeout(() => {
      api.quoteOrder(payload).then(quote => {
        if (!stale) setResult({ input: payload, quote });
      }).catch(error => { if (!stale) setResult({ input: payload, error: message(error) }); });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [payload]);
  // Never render a previous total, even during the debounce window.
  return result && result.input === payload ? result : undefined;
}

function useIntent() {
  const last = useRef<{ body: string; key: string } | null>(null);
  return (payload: object) => {
    const body = JSON.stringify(payload);
    if (last.current?.body !== body) last.current = { body, key: api.generateIdempotencyKey() };
    return last.current.key;
  };
}

export function OrderCreatePage({ onOrderCreated }: { onOrderCreated: (orderId: string) => void }) {
  const [selection, setSelection] = useState<Selection>();
  const { customer, address, deliverySnapshot } = selection ?? {};
  const [customerOpen, setCustomerOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('');
  const [roundOff, setRoundOff] = useState('');
  const [remark, setRemark] = useState('');
  const [payment, setPayment] = useState(emptyPayment);
  const [balance, setBalance] = useState<CustomerBalance>();
  const [refresh, setRefresh] = useState(0);
  const [balanceError, setBalanceError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const draftKey = useIntent();
  const confirmKey = useIntent();

  useEffect(() => {
    api.listAllWarehouses().then(all => {
      const active = all.filter(w => w.active).sort((a,b) => a.code.localeCompare(b.code));
      setWarehouses(active);
      setWarehouseId(active[0]?.id ?? '');
      if (!active.length) setError('暂无启用仓库，请先维护仓库资料');
    }).catch(e => setError(message(e)));
  }, []);
  useEffect(() => {
    let stale = false;
    setCustomers([]);
    const timer = setTimeout(() => {
      api.listCustomers({ q: search.trim(), activeOnly: true }).then(res => {
        if (!stale) setCustomers(res.items);
      }).catch(e => { if (!stale) setError(message(e)); });
    }, 180);
    return () => { stale = true; clearTimeout(timer); };
  }, [search]);
  useEffect(() => {
    setBalance(undefined);
    setBalanceError('');
    if (!customer) return;
    let stale = false;
    api.getCustomerBalance(customer.id).then(b => { if (!stale) setBalance(b); })
      .catch(e => { if (!stale) setBalanceError(message(e)); });
    return () => { stale = true; };
  }, [customer?.id, refresh]);

  const pricing = lines.some(l => l.pricing);
  const customerLocked = busy || pricing || submitting;
  const validAddress = !!(address || deliverySnapshot);
  const amounts = useMemo(() => ({
    discount: normalizeMoneyInput(discount), roundOff: normalizeMoneyInput(roundOff),
  }), [discount, roundOff]);
  const invalid = amounts.discount.error || amounts.roundOff.error ||
    (hasLineErrors(lines) ? '请检查数量与手动批次分配' : '') ||
    (!pricing && lines.some(l => !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(l.unitPrice)) ? '单价须为非负数，最多六位小数' : '');
  const payload = useMemo<OrderDraftInput | undefined>(() => {
    if (!customer || !validAddress || !lines.length || invalid || pricing) return;
    return {
      customerId: customer.id, ...getAddressPayload(address, deliverySnapshot),
      discountAmount: amounts.discount.value, roundOffAmount: amounts.roundOff.value, remark: remark || undefined,
      lines: lines.map(({ clientLineId, productId, warehouseId, unitId, quantity, unitPrice, allocationMode, batchSelections, remark }) => ({
        clientLineId, productId, warehouseId, unitId, quantity, unitPrice, allocationMode,
        batchSelections: allocationMode === 'manual' ? batchSelections : undefined, remark,
      })),
    };
  }, [selection, lines, amounts, remark, invalid, pricing]);
  const result = useQuote(payload);
  const calc = result?.quote?.calculation;
  const profitRate = calc && Number(calc.totalAmount) > 0
    ? (100 * Number(calc.grossProfit) / Number(calc.totalAmount)).toFixed(1) + '%' : '—';
  const pay = calculatePayment(calc?.totalAmount, balance, payment);
  const warehouseOptions = warehouses.map(w => ({ value: w.id, label: w.name }));
  const pickerWarehouses = warehouses.slice().sort((a, b) => Number(b.id === warehouseId) - Number(a.id === warehouseId));
  const enabled = !busy && !submitting && !!payload;

  const requests = useRef(new Map<string, number>());
  function patch(id: string, data: Partial<Line>) {
    setLines(prev => prev.map(line => line.clientLineId === id ? { ...line, ...data } : line));
  }
  function reprice(line: Line, customerId: string) {
    const id = line.clientLineId;
    const seq = (requests.current.get(id) ?? 0) + 1;
    requests.current.set(id, seq);
    patch(id, { pricing: true, unitPrice: '', priceSource: '询价中', priceEdited: false });
    priceFor(customerId, line.productId, line.unitId).then(price => {
      if (requests.current.get(id) === seq) patch(id, { ...price, pricing: false });
    }).catch(e => {
      if (requests.current.get(id) !== seq) return;
      patch(id, { pricing: false, priceSource: '请手填单价' });
      setError(message(e));
    });
  }
  function choose(next: Selection) {
    if (customer?.id !== next.customer.id) {
      setPayment(emptyPayment);
      setBalance(undefined);
      lines.forEach(line => reprice(line, next.customer.id));
    }
    setError('');
    setSelection(next);
    setSearch('');
  }
  function update(next: Line) {
    const old = lines.find(l => l.clientLineId === next.clientLineId)!;
    const id = next.clientLineId;
    if (old.warehouseId !== next.warehouseId) {
      next = { ...switchAllocationMode(next, 'auto'), stockQuantityBase: undefined };
      const { productId, warehouseId } = next;
      api.getStockBalances({ productId, warehouseId }).then(res => {
        setLines(prev => prev.map(l => l.clientLineId === id && l.warehouseId === warehouseId
          ? { ...l, stockQuantityBase: res.items[0]?.quantityBase ?? 0 } : l));
      }).catch(e => setError(message(e)));
    }
    patch(id, next);
    if (old.unitId !== next.unitId && customer) reprice(next, customer.id);
  }
  async function submit(confirm: boolean) {
    if (!enabled || !payload || (confirm && (!calc || pay.error))) return;
    setSubmitting(true);
    setError('');
    try {
      const draft = await api.createOrderDraft(payload, draftKey(payload));
      if (confirm) {
        const body = { expectedVersion: draft.version, settlement: pay.settlement };
        await api.confirmOrder(draft.id, body, confirmKey({ id: draft.id, ...body }));
      }
      onOrderCreated(draft.id);
    } catch (e) {
      setError(message(e));
      setSubmitting(false);
    }
  }

  return <ConfigProvider button={{ autoInsertSpace: false }} locale={zhCN} theme={{ token: { borderRadius: 5, fontSize: 14 } }}>
    <div className="sales-entry" inert={submitting}>
      <h1>销售开单工作台</h1>
      <Card size="small">
        <div className="entry-fields">
          <div><label>客户</label>
            <Select aria-label="客户" placeholder="名称、拼音码、编号或电话" disabled={customerLocked}
                showSearch={{ filterOption: false, onSearch: setSearch }} labelInValue
                value={customer ? { value: customer.id, label: customer.name } : undefined}
                options={customers.map(c => ({ value: c.id, label: c.name, customer: c }))}
                optionRender={({ data }) => <div className="entry-option"><span>{data.label}</span><span>{data.customer.phone || data.customer.code}</span></div>}
                onSelect={({value}) => {
                  const c = customers.find(c => c.id === value);
                  if (!c) return;
                  const active = c.addresses.filter(a => a.active);
                  choose({ customer: c, address: active.find(a => a.isDefault) ?? active[0] });
                }} />
          </div>
          <div><label>默认仓库</label>
            <Select aria-label="默认仓库" placeholder="选择仓库" disabled={busy} value={warehouseId || undefined}
              options={warehouseOptions} onChange={setWarehouseId} />
          </div>
          <div><label>配送地址</label>
            <Space.Compact block>
              <Select aria-label="配送地址" placeholder="选择或填写地址" disabled={!customer} value={address?.id ?? (deliverySnapshot &&
                  [deliverySnapshot.contactName, deliverySnapshot.phone, deliverySnapshot.address].join(' · '))}
                options={customer?.addresses.filter(a => a.active).map(a => ({ value: a.id, label: [a.contactName, a.phone, a.address].filter(Boolean).join(' · ') }))}
                onChange={id => setSelection({ customer: customer!, address: customer?.addresses.find(a => a.id === id) })} />
              <Button disabled={customerLocked} onClick={() => setCustomerOpen(true)}>{customer ? '更换客户/地址' : '选择客户与地址'}</Button>
            </Space.Compact>
          </div>
          <div className="entry-remark"><label htmlFor="entry-note">整单备注</label>
            <Input id="entry-note" value={remark} placeholder="填写整单运输、发票或交接特别要求（选填）" onChange={e => setRemark(e.target.value)} />
          </div>
        </div>
        {customer && !validAddress && <Alert showIcon type="warning" title="请通过更换客户/地址填写配送信息" />}
      </Card>
      <Card className="entry-goods" size="small" title={'订单商品明细 (' + lines.length + ' 行)'}
        extra={<Button type="primary" ghost icon={<PlusOutlined />} disabled={!customer || !warehouseId || busy}
          onClick={() => setPickerOpen(true)}>批量添加商品</Button>}>
        <EntryLines lines={lines} warehouses={warehouses} quote={result?.quote} update={update}
          remove={l => setLines(prev => prev.filter(x => x.clientLineId !== l.clientLineId))}
          duplicate={l => {
            if (l.pricing) return;
            const copy = { ...switchAllocationMode(l, 'auto'), clientLineId: api.generateIdempotencyKey() };
            setLines(prev => [...prev, copy]);
          }} />
        <QuickProduct customerId={customer?.id ?? ''} warehouseId={warehouseId} onBusy={setBusy}
          onAdd={line => setLines(prev => [...prev, line])} />
        {result?.quote?.warnings.map(w => <Alert key={w.code + w.message} title={w.message} type="warning" />)}
      </Card>

      <div className="entry-checkout">
        {balanceError && <Alert type="warning" title={balanceError} />}
        <div className="entry-funds">
          <span>客户欠款 <b>¥{balance?.receivableBalance ?? '—'}</b></span>
          <span>可抵扣 <b>¥{balance ? pay.available : '—'}</b>
            <Button type="text" size="small" title="刷新余额" icon={<ReloadOutlined />} disabled={!customer}
              onClick={() => setRefresh(n => n + 1)} /></span>
          {calc && <span>预估成本 ¥{calc.costAmount}　毛利 ¥{calc.grossProfit}（{profitRate}）</span>}
        </div>
        <div className="entry-money">
          <div><div>整单优惠 (元)</div><Input aria-label="整单优惠" inputMode="decimal" placeholder="0.00" value={discount} onChange={e => setDiscount(e.target.value)} /></div>
          <div><label>抹零 (元)</label><Input aria-label="抹零" inputMode="decimal" placeholder="0.00" value={roundOff} onChange={e => setRoundOff(e.target.value)} /></div>
          <div><label>抵扣余额 (元)</label><Space.Compact block>
            <Input aria-label="抵扣余额" inputMode="decimal" placeholder="0.00" value={payment.credit}
              onChange={e => setPayment({ ...payment, credit: e.target.value })} />
            <Button disabled={!balance || !pay.fullCredit} onClick={() => setPayment({ ...payment, credit: pay.fullCredit! })}>全抵</Button>
          </Space.Compact></div>
          <div><label>本次收款 (元)</label><Space.Compact block>
            <Input aria-label="本次收款" inputMode="decimal" placeholder="0.00" value={payment.receipt}
              onChange={e => setPayment({ ...payment, receipt: e.target.value })} />
            <Button disabled={!pay.fullReceipt} onClick={() => setPayment({ ...payment, receipt: pay.fullReceipt! })}>设为全收</Button>
          </Space.Compact></div>
          <div><label>收款方式</label><Select aria-label="收款方式" value={payment.method}
            onChange={(method: Settlement['method']) => setPayment({ ...payment, method })}
            options={[{ value: 'cash', label: '现金' }, { value: 'wechat', label: '微信' }, { value: 'alipay', label: '支付宝' },
              { value: 'bank_transfer', label: '银行转账' }, { value: 'other', label: '其他' }]} /></div>
        </div>
        {(payment.credit || payment.receipt) && <small>仅确认销售时登记收款和抵扣，草稿不保存这两项。</small>}
      </div>

      <div className="order-bottom-actions-bar">
        {(invalid || result?.error) && <div className="entry-error">报价提示　{invalid || result?.error}</div>}
        {(pay.error || error) && <Alert type="error" showIcon title={pay.error || error} closable={!pay.error} onClose={() => setError('')} />}
        <div className="order-bottom-actions-inner">
          <div className="order-bottom-summary-text">
            <span>{lines.length} 行 · 小计 {calc ? '¥' + calc.subtotalAmount : '—'}</span>
            <span>应收 <strong>{calc ? '¥' + calc.totalAmount : payload && !result ? '核算中' : '—'}</strong></span>
            <span>本次欠款 <b>{pay.remaining ? '¥' + pay.remaining : '—'}</b></span>
          </div>
          <Space>
            <Button onClick={() => submit(false)} disabled={!enabled}>保存为草稿</Button>
            <Button type="primary" loading={submitting} onClick={() => submit(true)}
              disabled={!enabled || !calc || !!pay.error}>确认销售订单</Button>
          </Space>
        </div>
      </div>
      <CustomerPickerModal isOpen={customerOpen} onClose={() => setCustomerOpen(false)} selectedCustomerId={customer?.id}
        selectedAddressId={address?.id} onConfirm={choose} />
      <BatchProductPicker isOpen={pickerOpen} onClose={() => setPickerOpen(false)} customerId={customer?.id ?? ''}
        warehouses={pickerWarehouses} onConfirm={added => setLines(prev => [...prev, ...added])} />
    </div>
  </ConfigProvider>;
}
