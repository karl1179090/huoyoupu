import { useEffect, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Descriptions, Input, Modal, Radio, Select, Space, Tag } from 'antd';
import type {
  Customer,
  IndependentReturn,
  IndependentReturnInput,
  Product,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';
import { normalizeMoneyInput } from '../sales/components/moneyInput.js';

export interface LegacyReturnContext {
  customerId: string;
  legacyDocumentId: string;
  legacyLineId: string;
  productName: string;
  maxBase: number;
  expectedVersion: number;
  unitName: string;
  unitPrice: string | null;
}

interface Props {
  open: boolean;
  customers: Customer[];
  initialCustomerId?: string;
  initialReturnId?: string | null;
  legacyContext?: LegacyReturnContext | null;
  onClose: () => void;
  onChanged?: () => void;
}

export function IndependentReturnModal({
  open,
  customers,
  initialCustomerId,
  initialReturnId,
  legacyContext,
  onClose,
  onChanged,
}: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [activeReturn, setActiveReturn] = useState<IndependentReturn | null>(null);
  const [lookupId, setLookupId] = useState('');

  // Create form
  const [mode, setMode] = useState<'legacy' | 'unlinked'>('unlinked');
  const [customerId, setCustomerId] = useState('');
  const [productId, setProductId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [quantityBaseRaw, setQuantityBaseRaw] = useState('1');
  const [unitPriceRaw, setUnitPriceRaw] = useState('');
  const [reason, setReason] = useState('');
  const [verification, setVerification] = useState('');
  const [paidAmountRaw, setPaidAmountRaw] = useState('');
  const [paymentEvidence, setPaymentEvidence] = useState('');
  const [creating, setCreating] = useState(false);

  // Split disposition form
  const [dispMode, setDispMode] = useState<'restock' | 'skip'>('restock');
  const [dispQtyRaw, setDispQtyRaw] = useState('');
  const [dispWarehouseId, setDispWarehouseId] = useState('');
  const [dispUnitCost, setDispUnitCost] = useState('');
  const [dispReason, setDispReason] = useState('');
  const [disposing, setDisposing] = useState(false);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const createIntentRef = useRef<{ sig: string; key: string }>({ sig: '', key: api.generateIdempotencyKey() });
  const disposeIntentRef = useRef<{ sig: string; key: string }>({ sig: '', key: api.generateIdempotencyKey() });

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccessMsg('');
    Promise.all([
      api.listAllProducts(),
      api.listAllWarehouses(),
    ]).then(([allProds, whs]) => {
      const activeProds = allProds.filter(p => p.active);
      const activeWhs = whs.filter(w => w.active);
      setProducts(activeProds);
      setWarehouses(activeWhs);
      if (activeWhs[0]) setDispWarehouseId(prev => prev || activeWhs[0]!.id);
      if (!legacyContext && activeProds[0]) {
        setProductId(prev => prev || activeProds[0]!.id);
        const u = activeProds[0]!.units.find(x => x.id === activeProds[0]!.baseUnitId) ?? activeProds[0]!.units[0];
        if (u) {
          setUnitId(prev => prev || u.id);
          setUnitPriceRaw(prev => prev || u.defaultSalePrice || '');
        }
      }
      if (!legacyContext && !customerId && (initialCustomerId || customers[0]?.id)) {
        setCustomerId(initialCustomerId || customers[0]!.id);
      }
    }).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (open && !activeReturn && !legacyContext && !customerId && (initialCustomerId || customers[0]?.id)) {
      setCustomerId(initialCustomerId || customers[0]!.id);
    }
  }, [open, activeReturn, legacyContext, customerId, initialCustomerId, customers]);

  useEffect(() => {
    if (!open) return;
    if (initialReturnId) {
      setActiveReturn(null);
      api.getIndependentReturn(initialReturnId)
        .then(ret => {
          setActiveReturn(ret);
          if (ret.customerId) setCustomerId(prev => prev || ret.customerId);
          setDispQtyRaw(ret.pendingBase > 0 ? String(ret.pendingBase) : '');
        })
        .catch(e => setError(e instanceof Error ? e.message : '加载独立退货详情失败'));
      return;
    }
    setActiveReturn(null);
    if (legacyContext) {
      setMode('legacy');
      setCustomerId(legacyContext.customerId);
      setQuantityBaseRaw(String(Math.min(1, legacyContext.maxBase)));
      setReason('历史旧单退货');
      setVerification(`核对旧单明细行 ${legacyContext.legacyLineId.slice(0, 8)}`);
    } else {
      setMode('unlinked');
      setCustomerId(initialCustomerId || customers[0]?.id || '');
      setReason('');
      setVerification('');
    }
  }, [open, initialReturnId, legacyContext, initialCustomerId]);

  const handleLoadById = async () => {
    if (!lookupId.trim()) return;
    setError('');
    try {
      const ret = await api.getIndependentReturn(lookupId.trim());
      setActiveReturn(ret);
      setDispQtyRaw(ret.pendingBase > 0 ? String(ret.pendingBase) : '');
    } catch (e) {
      setError(e instanceof Error ? e.message : '查询独立退货单失败');
    }
  };

  const handleCreate = async () => {
    setError('');
    setSuccessMsg('');
    const qtyBase = Number(quantityBaseRaw.trim());
    if (!Number.isInteger(qtyBase) || qtyBase <= 0) {
      setError('退货基础数量必须为正整数');
      return;
    }
    if (!reason.trim() || !verification.trim()) {
      setError('退货原因与核实依据不能为空');
      return;
    }

    let paidAmountNorm: string | undefined;
    if (paidAmountRaw.trim()) {
      const check = normalizeMoneyInput(paidAmountRaw);
      if (check.error) {
        setError(`已收款佐证金额${check.error}`);
        return;
      }
      paidAmountNorm = check.value;
    }

    let body: IndependentReturnInput;
    if (mode === 'legacy' && legacyContext) {
      if (qtyBase > legacyContext.maxBase) {
        setError(`不能超过该旧单行剩余可退基础数量 (${legacyContext.maxBase})`);
        return;
      }
      body = {
        kind: 'legacy',
        customerId: legacyContext.customerId,
        legacyLineId: legacyContext.legacyLineId,
        expectedVersion: legacyContext.expectedVersion,
        quantityBase: qtyBase,
        reason: reason.trim(),
        verification: verification.trim(),
        ...(paidAmountNorm ? { paidAmount: paidAmountNorm } : {}),
        ...(paymentEvidence.trim() ? { paymentEvidence: paymentEvidence.trim() } : {}),
      };
    } else {
      if (!customerId || !productId || !unitId) {
        setError('请选择客户、商品和计价单位');
        return;
      }
      if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(unitPriceRaw.trim())) {
        setError('请填写合法的协商退货单价');
        return;
      }
      body = {
        kind: 'unlinked',
        customerId,
        productId,
        unitId,
        quantityBase: qtyBase,
        unitPrice: unitPriceRaw.trim(),
        reason: reason.trim(),
        verification: verification.trim(),
        ...(paidAmountNorm ? { paidAmount: paidAmountNorm } : {}),
        ...(paymentEvidence.trim() ? { paymentEvidence: paymentEvidence.trim() } : {}),
      };
    }

    setCreating(true);
    const sig = JSON.stringify(body);
    if (createIntentRef.current.sig !== sig) {
      createIntentRef.current = { sig, key: api.generateIdempotencyKey() };
    }
    try {
      const created = await api.createIndependentReturn(body, createIntentRef.current.key);
      createIntentRef.current = { sig: '', key: api.generateIdempotencyKey() };
      setActiveReturn(created);
      setDispQtyRaw(created.pendingBase > 0 ? String(created.pendingBase) : '');
      setSuccessMsg(`已登记独立退货 ${created.id.slice(0, 8)}（金额 ¥${created.amount} · 可退余额 ¥${created.creditLimit}）`);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '登记独立退货失败');
    } finally {
      setCreating(false);
    }
  };

  const handleDispose = async () => {
    if (!activeReturn) return;
    setError('');
    setSuccessMsg('');
    const qty = Number(dispQtyRaw.trim());
    if (!Number.isInteger(qty) || qty <= 0 || qty > activeReturn.pendingBase) {
      setError(`处置基础数量须在 1 ~ ${activeReturn.pendingBase} 之间`);
      return;
    }
    if (!dispReason.trim()) {
      setError('请填写库存处置原因');
      return;
    }
    if (dispMode === 'restock') {
      if (!dispWarehouseId) {
        setError('重新入库必须选择入库仓库');
        return;
      }
      if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(dispUnitCost.trim())) {
        setError('无原始批次成本，请明确填写返库单位成本');
        return;
      }
    }

    setDisposing(true);
    const payload: Parameters<typeof api.disposeIndependentReturn>[1] =
      dispMode === 'restock'
        ? {
            expectedVersion: activeReturn.version,
            quantityBase: qty,
            reason: dispReason.trim(),
            warehouseId: dispWarehouseId,
            unitCost: dispUnitCost.trim(),
          }
        : {
            expectedVersion: activeReturn.version,
            quantityBase: qty,
            reason: dispReason.trim(),
            skipRestock: true,
          };
    const sig = JSON.stringify({ id: activeReturn.id, ...payload });
    if (disposeIntentRef.current.sig !== sig) {
      disposeIntentRef.current = { sig, key: api.generateIdempotencyKey() };
    }
    try {
      const updated = await api.disposeIndependentReturn(activeReturn.id, payload, disposeIntentRef.current.key);
      disposeIntentRef.current = { sig: '', key: api.generateIdempotencyKey() };
      setActiveReturn(updated);
      setDispQtyRaw(updated.pendingBase > 0 ? String(updated.pendingBase) : '');
      setDispReason('');
      setSuccessMsg(
        dispMode === 'restock'
          ? `已返库 ${qty} 基础单位（待处置剩余 ${updated.pendingBase}）`
          : `已标记不返库 ${qty} 基础单位（待处置剩余 ${updated.pendingBase}）`
      );
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交退货实物处置失败');
    } finally {
      setDisposing(false);
    }
  };

  return (
    <ConfigProvider button={{ autoInsertSpace: false }}>
      <Modal
      open={open}
      width={800}
      title={activeReturn ? `独立/旧单退货详情 · #${activeReturn.id.slice(0, 8)}` : '登记独立 / 旧单销售退货'}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>关闭</Button>,
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}
        {successMsg && <Alert type="success" showIcon title={successMsg} closable onClose={() => setSuccessMsg('')} />}

        {!activeReturn && !legacyContext && (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', padding: '8px 10px', background: 'var(--bg-surface-subtle)', borderRadius: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>已有退货单ID续办返库处置：</span>
            <Input
              size="small"
              style={{ width: '260px' }}
              placeholder="输入 IndependentReturn ID 查询"
              value={lookupId}
              onChange={e => setLookupId(e.target.value)}
            />
            <Button size="small" onClick={() => void handleLoadById()}>加载详情</Button>
          </div>
        )}

        {!activeReturn ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {legacyContext ? (
              <Alert
                type="info"
                showIcon
                title={`关联历史旧单明细：${legacyContext.productName}`}
                description={`原单位 ${legacyContext.unitName || '—'} · 参考原单价 ${legacyContext.unitPrice ? `¥${legacyContext.unitPrice}` : '—'} · 剩余可退 ${legacyContext.maxBase} 基础单位`}
              />
            ) : (
              <Alert
                type="info"
                showIcon
                title="无原单独立退货（与当前系统订单无关联）"
                description="用于历史未归集到具体行或线下核实后补录退货，商业往来冲减与实物是否入库严格分开。"
              />
            )}

            {!legacyContext && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>客户 *</label>
                  <Select
                    style={{ width: '100%' }}
                    showSearch={{ optionFilterProp: 'label' }}
                    value={customerId || undefined}
                    onChange={setCustomerId}
                    options={customers.map(c => ({ value: c.id, label: `${c.name} (${c.code})` }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货商品 *</label>
                  <Select
                    style={{ width: '100%' }}
                    showSearch={{ optionFilterProp: 'label' }}
                    value={productId || undefined}
                    onChange={pid => {
                      setProductId(pid);
                      const prod = products.find(p => p.id === pid);
                      const u = prod?.units.find(x => x.id === prod.baseUnitId) ?? prod?.units[0];
                      setUnitId(u?.id || '');
                      setUnitPriceRaw(u?.defaultSalePrice || '');
                    }}
                    options={products.map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>参考计价单位 *</label>
                  <Select
                    style={{ width: '100%' }}
                    value={unitId || undefined}
                    onChange={uId => {
                      setUnitId(uId);
                      const prod = products.find(p => p.id === productId);
                      const u = prod?.units.find(x => x.id === uId);
                      if (u?.defaultSalePrice) setUnitPriceRaw(u.defaultSalePrice);
                    }}
                    options={(products.find(p => p.id === productId)?.units.filter(u => u.active) ?? []).map(u => ({
                      value: u.id,
                      label: `${u.name} (×${u.multiplierBase})`,
                    }))}
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货基础数量 *</label>
                <Input aria-label="独立退货基础数量" value={quantityBaseRaw} onChange={e => setQuantityBaseRaw(e.target.value)} />
              </div>
              {!legacyContext && (
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货计价单价 (元) *</label>
                  <Input aria-label="独立退货单价" value={unitPriceRaw} onChange={e => setUnitPriceRaw(e.target.value)} placeholder="0.00" />
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货原因 *</label>
                <Input aria-label="独立退货原因" value={reason} onChange={e => setReason(e.target.value)} placeholder="如 历史客户退回滞销品" />
              </div>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>核实证据说明 *</label>
                <Input aria-label="独立退货核实依据" value={verification} onChange={e => setVerification(e.target.value)} placeholder="如 已核对原始送货回单及实物清单" />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>已收款佐证金额（无原单可退上限，选填）</label>
                <Input value={paidAmountRaw} onChange={e => setPaidAmountRaw(e.target.value)} placeholder="如 50.00" />
              </div>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>已收款凭据备注（选填）</label>
                <Input value={paymentEvidence} onChange={e => setPaymentEvidence(e.target.value)} placeholder="如 历史微信转账记录" />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="primary" loading={creating} onClick={() => void handleCreate()}>
                确认登记独立退货
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label="退货ID">{activeReturn.id}</Descriptions.Item>
              <Descriptions.Item label="来源">
                <Tag color={activeReturn.legacyLineId ? 'blue' : 'orange'}>
                  {activeReturn.legacyLineId ? '关联旧单明细' : '无原单独立退货'}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="退货总金额">¥{activeReturn.amount}</Descriptions.Item>
              <Descriptions.Item label="形成可用退款/抵扣上限">
                ¥{activeReturn.creditLimit}（剩余未用 ¥{activeReturn.availableAmount}）
              </Descriptions.Item>
              <Descriptions.Item label="原始销售成本">无原单成本 (null)</Descriptions.Item>
              <Descriptions.Item label="登记时间">{formatShanghaiInstant(activeReturn.recordedAt)}</Descriptions.Item>
              <Descriptions.Item label="实物拆分进度 (基础单位)" span={2}>
                总量 <strong>{activeReturn.quantityBase}</strong> · 已返库 <strong style={{ color: 'var(--success)' }}>{activeReturn.returnedToStockBase}</strong> · 不返库 <strong>{activeReturn.skippedBase}</strong> · 待处置 <strong style={{ color: 'var(--warning)' }}>{activeReturn.pendingBase}</strong>
              </Descriptions.Item>
            </Descriptions>

            {activeReturn.pendingBase > 0 && (
              <div style={{ padding: '12px', border: '1px solid var(--border-default)', borderRadius: '6px', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>实物拆分处置（可多次部分返库或标记不返库）</div>
                <Radio.Group value={dispMode} onChange={e => setDispMode(e.target.value)}>
                  <Radio value="restock">重新入库（指定仓库与单位成本，生成新批次）</Radio>
                  <Radio value="skip">不返库（报损或现场弃置，不再入库）</Radio>
                </Radio.Group>
                <div style={{ display: 'grid', gridTemplateColumns: dispMode === 'restock' ? '1fr 1fr 1fr' : '1fr 2fr', gap: '8px' }}>
                  <div>
                    <label style={{ fontSize: '11px', display: 'block', marginBottom: '2px' }}>本次处置基础数量 *</label>
                    <Input aria-label="本次处置基础数量" value={dispQtyRaw} onChange={e => setDispQtyRaw(e.target.value)} />
                  </div>
                  {dispMode === 'restock' && (
                    <>
                      <div>
                        <label style={{ fontSize: '11px', display: 'block', marginBottom: '2px' }}>返库目标仓库 *</label>
                        <Select
                          aria-label="返库目标仓库"
                          style={{ width: '100%' }}
                          value={dispWarehouseId || undefined}
                          onChange={setDispWarehouseId}
                          options={warehouses.map(w => ({ value: w.id, label: w.name }))}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '11px', display: 'block', marginBottom: '2px' }}>入库单位成本 (元) *</label>
                        <Input aria-label="返库单位成本" value={dispUnitCost} onChange={e => setDispUnitCost(e.target.value)} placeholder="如 18.00" />
                      </div>
                    </>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Input
                    aria-label="处置原因"
                    value={dispReason}
                    onChange={e => setDispReason(e.target.value)}
                    placeholder="填写本次返库或不返库原因 *"
                  />
                  <Button type="primary" loading={disposing} onClick={() => void handleDispose()}>
                    {dispMode === 'restock' ? '确认返库入账' : '确认不返库'}
                  </Button>
                </div>
              </div>
            )}

            {activeReturn.dispositions.length > 0 && (
              <div>
                <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '6px' }}>已执行实物处置明细</div>
                <table className="table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>方式</th>
                      <th className="text-right">基础量</th>
                      <th className="text-right">成本 / 批次</th>
                      <th>原因</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReturn.dispositions.map(d => (
                      <tr key={d.id}>
                        <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(d.recordedAt)}</td>
                        <td><Tag color={d.warehouseId ? 'green' : 'default'}>{d.warehouseId ? '已返库' : '不返库'}</Tag></td>
                        <td className="text-right tabular-nums">{d.quantityBase}</td>
                        <td className="text-right tabular-nums">{d.unitCost ? `¥${d.unitCost}` : '—'}</td>
                        <td>{d.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <Space>
              <Button size="small" onClick={() => setActiveReturn(null)}>继续登记下一笔独立退货</Button>
            </Space>
          </div>
        )}
      </div>
      </Modal>
    </ConfigProvider>
  );
}
