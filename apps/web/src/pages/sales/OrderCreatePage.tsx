import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, ConfigProvider, Input, Select, Space, Tag } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import type { Address, AddressSnapshot, Customer, CustomerBalance, LegacyCopy, OrderAdmin, OrderDraftInput, OrderQuote, Product, Warehouse } from '../../api/types.js';
import * as api from '../../api/client.js';
import { CustomerPickerModal } from './components/CustomerPickerModal.js';
import { BatchProductPicker } from './components/BatchProductPicker.js';
import { EntryLines } from './components/EntryLines.js';
import { QuickProduct } from './components/QuickProduct.js';
import { applyPriceQuoteToLine, getAddressPayload, hasLineErrors, switchAllocationMode, validateQuantityInput, type PickerLineItem as Line } from './components/batchPickerLogic.js';
import { calculatePayment, emptyPayment, PRICE_TIER_LABELS, quoteToLineFields, type Settlement } from './components/entryLogic.js';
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

export function OrderCreatePage({
  onOrderCreated,
  onBack,
  initialLegacyCopy,
  onClearLegacyCopy,
  initialDraftOrder,
  onClearDraftOrder,
}: {
  onOrderCreated: (orderId: string) => void;
  onBack?: () => void;
  initialLegacyCopy?: LegacyCopy | null;
  onClearLegacyCopy?: () => void;
  initialDraftOrder?: OrderAdmin | null;
  onClearDraftOrder?: () => void;
}) {
  const [selection, setSelection] = useState<Selection>();
  const { customer, address, deliverySnapshot } = selection ?? {};
  const [customerOpen, setCustomerOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [copyIssuesBanner, setCopyIssuesBanner] = useState<string[]>([]);
  const [editingDraft, setEditingDraft] = useState<{ id: string; version: number; orderNo: string } | null>(null);
  const persistedConfirmTargetRef = useRef<{
    draftId: string;
    draftVersion: number;
    confirmSig: string;
    confirmKey: string;
  } | null>(null);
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

  useEffect(() => {
    if (!initialLegacyCopy || initialLegacyCopy.kind !== 'sale' || warehouses.length === 0) return;
    let cancelled = false;
    async function hydrateCopy() {
      const issues: string[] = [...initialLegacyCopy!.issues];
      let resolvedCust: Customer | undefined;
      if (initialLegacyCopy!.customerId) {
        try {
          resolvedCust = await api.getCustomer(initialLegacyCopy!.customerId);
        } catch {
          issues.push('原单客户资料未能自动读取，请手动选择');
        }
      }
      const allProds = await api.listAllProducts();
      const prodMap = new Map(allProds.map(p => [p.id, p]));
      if (cancelled) return;
      setCatalogProducts(allProds);
      if (resolvedCust) {
        const activeAddrs = resolvedCust.addresses.filter(a => a.active);
        setSelection({ customer: resolvedCust, address: activeAddrs.find(a => a.isDefault) ?? activeAddrs[0] });
      }
      const defaultWhId = initialLegacyCopy!.warehouseId || warehouses[0]?.id || '';
      if (defaultWhId) setWarehouseId(defaultWhId);

      const loadedLines: Line[] = [];
      for (const l of initialLegacyCopy!.lines) {
        issues.push(...l.issues);
        const prod = l.productId ? prodMap.get(l.productId) : undefined;
        const activeUnits = prod ? prod.units.filter(u => u.active) : [];
        // Never substitute baseUnitId when legacy line has unverified/null unitId!
        const unit = prod && l.unitId ? activeUnits.find(u => u.id === l.unitId) : undefined;
        const whId = l.warehouseId || defaultWhId;

        if (!prod || !unit) {
          const lineIssueList = l.issues.length
            ? l.issues
            : [!prod ? '该历史商品未映射到在售目录，请重选或删除' : !l.unitId ? '原单位未映射核实，请手动选定启用单位' : '原单位已停用，请选定其他启用单位或删除'];
          loadedLines.push({
            clientLineId: api.generateIdempotencyKey(),
            productId: prod?.id || '',
            productName: prod ? prod.name : `待匹配旧单行 (#${l.sourceLineId.slice(0, 6)})`,
            specification: prod?.specification || '',
            baseUnitId: prod?.baseUnitId,
            warehouseId: whId,
            unitId: '',
            quantity: 0,
            quantityRaw: l.quantity || '1',
            quantityBase: 0,
            quantityError: lineIssueList[0],
            unitPrice: l.unitPrice ?? '',
            priceOrigin: 'manual',
            priceEdited: Boolean(l.unitPrice),
            priceSource: '待匹配旧单行',
            copyIssues: lineIssueList,
            allocationMode: 'auto',
            batchSelections: [],
            units: activeUnits,
          });
          continue;
        }

        const qCheck = validateQuantityInput(l.quantity, unit.multiplierBase);
        loadedLines.push({
          clientLineId: api.generateIdempotencyKey(),
          productId: prod.id,
          productName: prod.name,
          specification: prod.specification,
          baseUnitId: prod.baseUnitId,
          warehouseId: whId,
          unitId: unit.id,
          quantity: qCheck.quantity,
          quantityRaw: l.quantity,
          quantityBase: qCheck.quantityBase,
          quantityError: qCheck.quantityError,
          unitPrice: l.unitPrice ?? (unit.defaultSalePriceSet ? unit.defaultSalePrice : ''),
          priceOrigin: 'manual',
          priceEdited: true,
          priceSource: '复制旧单',
          copyIssues: l.issues.length ? l.issues : undefined,
          allocationMode: 'auto',
          batchSelections: [],
          units: activeUnits,
        });
      }
      setEditingDraft(null);
      persistedConfirmTargetRef.current = null;
      setLines(loadedLines);
      setCopyIssuesBanner(Array.from(new Set(issues)));
      onClearLegacyCopy?.();
    }
    void hydrateCopy();
    return () => { cancelled = true; };
  }, [initialLegacyCopy, warehouses.length]);

  useEffect(() => {
    if (!initialDraftOrder || warehouses.length === 0) return;
    let cancelled = false;
    async function hydrateDraft() {
      const draft = initialDraftOrder!;
      setError('');
      setCopyIssuesBanner([]);
      try {
        const [cust, allProds] = await Promise.all([
          api.getCustomer(draft.customerId),
          api.listAllProducts(),
        ]);
        if (cancelled) return;
        setCatalogProducts(allProds);
        const prodMap = new Map(allProds.map(p => [p.id, p]));
        const matchedAddr = cust.addresses.find(
          a =>
            a.contactName === draft.deliverySnapshot.contactName &&
            a.phone === draft.deliverySnapshot.phone &&
            a.address === draft.deliverySnapshot.address
        );
        setSelection({
          customer: cust,
          address: matchedAddr,
          deliverySnapshot: matchedAddr ? undefined : draft.deliverySnapshot,
        });
        if (draft.lines[0]?.warehouseId) setWarehouseId(draft.lines[0].warehouseId);
        setDiscount(draft.discountAmount || '');
        setRoundOff(draft.roundOffAmount || '');
        setRemark(draft.remark || '');
        persistedConfirmTargetRef.current = null;
        setEditingDraft({ id: draft.id, version: draft.version, orderNo: draft.orderNo });

        const mappedLines: Line[] = [];
        for (const l of draft.lines) {
          const prod = prodMap.get(l.productId);
          const units = prod ? prod.units.filter(u => u.active || u.id === l.unitId) : [{
            id: l.unitId,
            productId: l.productId,
            name: l.unitName,
            multiplierBase: l.multiplierBase,
            defaultSalePrice: l.unitPrice,
            defaultReceiptCost: null,
            active: true,
            version: 1,
          }];
          const rawQty = l.quantity !== null && l.quantity !== undefined ? String(l.quantity) : String(l.quantityBase);
          const qCheck = validateQuantityInput(rawQty, l.multiplierBase || 1);
          const allocMode = l.allocationMode ?? 'auto';
          const selections = allocMode === 'manual' && l.batchSelections?.length
            ? l.batchSelections.map(bs => ({ batchId: bs.batchId, quantityBase: bs.quantityBase }))
            : [];
          mappedLines.push({
            clientLineId: l.clientLineId || api.generateIdempotencyKey(),
            productId: l.productId,
            productName: l.productName,
            specification: l.specification,
            baseUnitId: prod?.baseUnitId,
            warehouseId: l.warehouseId,
            unitId: l.unitId,
            quantity: qCheck.quantity,
            quantityRaw: rawQty,
            quantityBase: qCheck.quantityBase,
            quantityError: qCheck.quantityError,
            unitPrice: l.unitPrice,
            priceOrigin: l.priceOrigin,
            priceVersion: l.priceVersion,
            priceEdited: l.priceOrigin === 'manual' || l.priceOrigin === 'gift',
            priceSource: l.priceOrigin === 'gift' ? '手工赠品' : l.priceOrigin === 'manual' ? '草稿手工价' : '草稿自动报价',
            allocationMode: allocMode,
            batchSelections: selections,
            batchSelectionsRaw: selections.length
              ? Object.fromEntries(selections.map(s => [s.batchId, String(s.quantityBase)]))
              : undefined,
            remark: l.remark,
            units,
          });
        }
        setLines(mappedLines);
        for (const ml of mappedLines) {
          api.getStockBalances({ productId: ml.productId, warehouseId: ml.warehouseId }).then(res => {
            if (cancelled) return;
            setLines(prev => prev.map(cur => cur.clientLineId === ml.clientLineId && cur.warehouseId === ml.warehouseId
              ? { ...cur, stockQuantityBase: res.items[0]?.quantityBase ?? 0 }
              : cur));
          }).catch(() => {});
        }
        onClearDraftOrder?.();
      } catch (e) {
        if (!cancelled) setError(message(e));
      }
    }
    void hydrateDraft();
    return () => { cancelled = true; };
  }, [initialDraftOrder, warehouses.length]);

  const unresolvedLines = lines.some(l => !l.productId || !l.unitId);
  const pricing = lines.some(l => l.pricing);
  const hasPriceConflict = lines.some(l => Boolean(l.priceConflict));
  const customerLocked = busy || pricing || submitting;
  const validAddress = !!(address || deliverySnapshot);
  const amounts = useMemo(() => ({
    discount: normalizeMoneyInput(discount), roundOff: normalizeMoneyInput(roundOff),
  }), [discount, roundOff]);
  const invalid = amounts.discount.error || amounts.roundOff.error ||
    (unresolvedLines ? '存在未映射商品或无可用单位的复制明细，请重选商品或删除后再提交' : '') ||
    (hasLineErrors(lines) ? '请检查数量（可整除包装数）与手动批次分配' : '') ||
    (hasPriceConflict ? '存在待核实的价格变化，请保留手工价或使用新报价' : '') ||
    (!pricing && lines.some(l => !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(l.unitPrice)) ? '存在未填写单价或待选择的同日多价商品' : '');
  const payload = useMemo<OrderDraftInput | undefined>(() => {
    if (!customer || !validAddress || !lines.length || invalid || pricing) return;
    return {
      customerId: customer.id, ...getAddressPayload(address, deliverySnapshot),
      discountAmount: amounts.discount.value, roundOffAmount: amounts.roundOff.value, remark: remark || undefined,
      lines: lines.map(({ clientLineId, productId, warehouseId, unitId, quantity, unitPrice, priceOrigin, priceVersion, allocationMode, batchSelections, remark }) => ({
        clientLineId, productId, warehouseId, unitId, quantity, unitPrice,
        priceOrigin: priceOrigin ?? 'manual',
        priceVersion: priceOrigin === 'auto' ? priceVersion : undefined,
        allocationMode,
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
    if (!line.productId || !line.unitId) return;
    const id = line.clientLineId;
    const unitId = line.unitId;
    const seq = (requests.current.get(id) ?? 0) + 1;
    requests.current.set(id, seq);
    if (line.priceEdited) {
      patch(id, { pricing: true });
    } else {
      patch(id, { pricing: true, unitPrice: '', priceSource: '询价中', priceOrigin: undefined, priceVersion: undefined });
    }
    api.getCustomerPriceQuote(customerId, { productId: line.productId, unitId }).then(quote => {
      if (requests.current.get(id) !== seq) return;
      setLines(prev => prev.map(cur => cur.clientLineId === id
        ? { ...applyPriceQuoteToLine(cur, quote, unitId), pricing: false }
        : cur));
    }).catch(e => {
      if (requests.current.get(id) !== seq) return;
      patch(id, curPatchForError(line));
      setError(message(e));
    });
  }
  function curPatchForError(line: Line): Partial<Line> {
    if (line.priceEdited) return { pricing: false };
    return { pricing: false, priceSource: '请手填单价', priceOrigin: undefined, priceVersion: undefined };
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
  async function refreshConflictedLines(customerId: string, relatedIds?: string[]) {
    const targets = lines.filter(l =>
      l.priceOrigin === 'auto' && (!relatedIds?.length || relatedIds.includes(l.productId) || relatedIds.includes(l.unitId))
    );
    await Promise.all(targets.map(async line => {
      try {
        const quote = await api.getCustomerPriceQuote(customerId, { productId: line.productId, unitId: line.unitId });
        setLines(prev => prev.map(cur => cur.clientLineId !== line.clientLineId ? cur : {
          ...cur,
          ...quoteToLineFields(quote),
          unitPrice: cur.unitPrice,
          priceEdited: cur.priceEdited,
          priceOrigin: cur.priceOrigin,
          priceVersion: cur.priceVersion,
          priceConflict: { message: '自动报价已变化，请核对新旧价格', quote },
        }));
      } catch {
        // Ignore individual quote fetch failure, keep global error visible
      }
    }));
  }
  function replaceUnresolvedLine(line: Line, product: Product) {
    const activeUnits = product.units.filter(u => u.active);
    const unit = activeUnits.find(u => u.id === product.baseUnitId) ?? activeUnits[0];
    if (!unit) return;
    const qCheck = validateQuantityInput(line.quantityRaw || '1', unit.multiplierBase);
    const nextLine: Line = {
      ...line,
      productId: product.id,
      productName: product.name,
      specification: product.specification,
      baseUnitId: product.baseUnitId,
      unitId: unit.id,
      units: activeUnits,
      quantity: qCheck.quantity,
      quantityBase: qCheck.quantityBase,
      quantityError: qCheck.quantityError,
      copyIssues: undefined,
      priceEdited: false,
    };
    patch(line.clientLineId, nextLine);
    if (nextLine.warehouseId) {
      api.getStockBalances({ productId: product.id, warehouseId: nextLine.warehouseId }).then(res => {
        setLines(prev => prev.map(l => l.clientLineId === nextLine.clientLineId ? { ...l, stockQuantityBase: res.items[0]?.quantityBase ?? 0 } : l));
      }).catch(() => {});
    }
    if (customer) reprice(nextLine, customer.id);
  }
  async function submit(confirm: boolean) {
    if (!enabled || !payload || (confirm && (!calc || pay.error))) return;
    setSubmitting(true);
    setError('');
    try {
      const confirmSig = JSON.stringify({ payload, settlement: pay.settlement });
      const canReplayConfirm =
        confirm &&
        persistedConfirmTargetRef.current !== null &&
        persistedConfirmTargetRef.current.confirmSig === confirmSig;

      let targetDraftId = editingDraft?.id || '';
      let targetDraftVersion = editingDraft?.version ?? 0;
      let confirmKeyToUse = persistedConfirmTargetRef.current?.confirmKey || '';

      if (canReplayConfirm && persistedConfirmTargetRef.current) {
        targetDraftId = persistedConfirmTargetRef.current.draftId;
        targetDraftVersion = persistedConfirmTargetRef.current.draftVersion;
        confirmKeyToUse = persistedConfirmTargetRef.current.confirmKey;
      } else {
        persistedConfirmTargetRef.current = null;
        const savedDraft = editingDraft
          ? await api.updateOrderDraft(
              editingDraft.id,
              { expectedVersion: editingDraft.version, ...payload },
              draftKey({ id: editingDraft.id, expectedVersion: editingDraft.version, ...payload })
            )
          : await api.createOrderDraft(payload, draftKey(payload));
        setEditingDraft({ id: savedDraft.id, version: savedDraft.version, orderNo: savedDraft.orderNo });
        targetDraftId = savedDraft.id;
        targetDraftVersion = savedDraft.version;
        const body = { expectedVersion: savedDraft.version, settlement: pay.settlement };
        confirmKeyToUse = confirmKey({ id: savedDraft.id, ...body });
        if (confirm) {
          persistedConfirmTargetRef.current = {
            draftId: savedDraft.id,
            draftVersion: savedDraft.version,
            confirmSig,
            confirmKey: confirmKeyToUse,
          };
        }
      }

      if (confirm) {
        const body = { expectedVersion: targetDraftVersion, settlement: pay.settlement };
        await api.confirmOrder(targetDraftId, body, confirmKeyToUse);
        persistedConfirmTargetRef.current = null;
      }
      onOrderCreated(targetDraftId);
    } catch (e) {
      if (
        e instanceof api.ClientError &&
        e.status === 409 &&
        customer &&
        (e.message.includes('自动报价已变化') ||
          (Array.isArray((e.details as { fieldErrors?: unknown[] } | undefined)?.fieldErrors) &&
            ((e.details as { fieldErrors: { code?: string }[] }).fieldErrors.some(fe => fe.code === 'PRICE_CHANGED'))))
      ) {
        await refreshConflictedLines(customer.id, (e.details as { relatedIds?: string[] } | undefined)?.relatedIds);
      }
      setError(message(e));
      setSubmitting(false);
    }
  }

  return <ConfigProvider button={{ autoInsertSpace: false }} locale={zhCN} theme={{ token: { borderRadius: 5, fontSize: 14 } }}>
    <div className="sales-entry" inert={submitting}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <Space wrap>
          {onBack && <Button onClick={onBack}>返回</Button>}
          <h1 style={{ margin: 0 }}>{editingDraft ? `编辑销售草稿 · ${editingDraft.orderNo}` : '销售开单工作台'}</h1>
          {editingDraft && <Tag color="blue">草稿 v{editingDraft.version}</Tag>}
        </Space>
      </div>
      {copyIssuesBanner.length > 0 && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setCopyIssuesBanner([])}
          title="已从历史销售单复制生成草稿，请注意以下待补齐项"
          description={copyIssuesBanner.join('；')}
        />
      )}
      <Card size="small">
        <div className="entry-fields">
          <div><label>客户</label>
            <Select aria-label="客户" placeholder="名称、拼音码、编号或电话" disabled={customerLocked}
                showSearch={{ filterOption: false, onSearch: setSearch }} labelInValue
                value={customer ? { value: customer.id, label: customer.name } : undefined}
                options={customers.map(c => ({ value: c.id, label: c.name, customer: c }))}
                optionRender={({ data }) => <div className="entry-option"><span>{data.label}</span><span>{PRICE_TIER_LABELS[data.customer.priceTier ?? 'retail']} · {data.customer.phone || data.customer.code}</span></div>}
                onSelect={({value}) => {
                  const c = customers.find(c => c.id === value);
                  if (!c) return;
                  const active = c.addresses.filter(a => a.active);
                  choose({ customer: c, address: active.find(a => a.isDefault) ?? active[0] });
                }} />
            {customer && <Tag color="blue" style={{ marginInlineEnd: 0, flexShrink: 0 }}>{PRICE_TIER_LABELS[customer.priceTier ?? 'retail']}</Tag>}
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
        <EntryLines lines={lines} warehouses={warehouses} products={catalogProducts} quote={result?.quote} update={update}
          replaceProduct={replaceUnresolvedLine}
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
            <Button onClick={() => submit(false)} disabled={!enabled}>
              {editingDraft ? '保存草稿修改' : '保存为草稿'}
            </Button>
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
