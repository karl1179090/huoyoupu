import { useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Input, Modal, Select, Space, Tag } from 'antd';
import { CopyOutlined, PrinterOutlined, RollbackOutlined, SearchOutlined } from '@ant-design/icons';
import { formatMoney, normalizePackageQuantity, toBaseQuantity } from '@huoyoupu/money';
import type {
  Batch,
  Product,
  Purchase,
  PurchaseReturn,
  PurchaseReturnLineInput,
  Supplier,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { formatShanghaiDateTime, getCurrentShanghaiDateTime } from '../inventory/inventoryLogic.js';
import { formatShanghaiInstant, toShanghaiStartOfDay } from '../reports/reportHelpers.js';
import { PurchasePrintModal } from './PurchasePrintModal.js';

interface Props {
  initialPurchaseId?: string;
  onEditDraft: (draft: Purchase) => void;
  onPurchaseChanged?: () => void;
  refreshToken: number;
}

function addOneShanghaiDay(dateStr: string): string {
  const start = new Date(toShanghaiStartOfDay(dateStr));
  return new Date(start.getTime() + 86_400_000).toISOString();
}

export function PurchaseListTab({ initialPurchaseId, onEditDraft, onPurchaseChanged, refreshToken }: Props) {
  const [view, setView] = useState<'purchases' | 'returns'>('purchases');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [numberFilter, setNumberFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'draft' | 'confirmed'>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  // Detail, Print & Return modals
  const [detail, setDetail] = useState<Purchase | null>(null);
  const [printTarget, setPrintTarget] = useState<Purchase | null>(null);

  // Associated return modal
  const [assocReturnTarget, setAssocReturnTarget] = useState<Purchase | null>(null);
  const [assocReason, setAssocReason] = useState('');
  const [assocQtyMap, setAssocQtyMap] = useState<Record<string, string>>({});
  const [assocPriceMap, setAssocPriceMap] = useState<Record<string, string>>({});
  const [assocSubmitting, setAssocSubmitting] = useState(false);
  const [assocError, setAssocError] = useState('');

  // Standalone purchase return modal
  const [standaloneOpen, setStandaloneOpen] = useState(false);
  const [stSupplierId, setStSupplierId] = useState('');
  const [stWarehouseId, setStWarehouseId] = useState('');
  const [stProductId, setStProductId] = useState('');
  const [stUnitId, setStUnitId] = useState('');
  const [stQtyRaw, setStQtyRaw] = useState('1');
  const [stPriceRaw, setStPriceRaw] = useState('');
  const [stBatchId, setStBatchId] = useState('');
  const [stBatches, setStBatches] = useState<Batch[]>([]);
  const [stReason, setStReason] = useState('');
  const [stSubmitting, setStSubmitting] = useState(false);
  const [stError, setStError] = useState('');

  useEffect(() => {
    void loadCatalog();
  }, [refreshToken]);

  useEffect(() => {
    void loadList();
  }, [view, refreshToken]);

  useEffect(() => {
    if (!initialPurchaseId) return;
    api.getPurchase(initialPurchaseId).then(setDetail).catch(e => setError(e instanceof Error ? e.message : '加载采购详情失败'));
  }, [initialPurchaseId]);

  const loadCatalog = async () => {
    try {
      const [allSup, whs, allProd] = await Promise.all([
        api.listAllSuppliers({ limit: 100 }),
        api.listAllWarehouses(),
        api.listAllProducts({ limit: 100 }),
      ]);
      setSuppliers(allSup);
      setWarehouses(whs);
      setProducts(allProd);
    } catch {
      // keep existing
    }
  };

  const [listCursor, setListCursor] = useState<string | null>(null);

  const loadList = async (cursor?: string) => {
    setLoading(true);
    setError('');
    try {
      const query = {
        number: numberFilter.trim() || undefined,
        supplierId: supplierFilter || undefined,
        warehouseId: warehouseFilter || undefined,
        productId: productFilter || undefined,
        from: fromDate ? toShanghaiStartOfDay(fromDate) : undefined,
        to: toDate ? addOneShanghaiDay(toDate) : undefined,
        limit: 50,
        cursor,
      };
      if (view === 'purchases') {
        const res = await api.listPurchases({ ...query, status: statusFilter || undefined });
        setPurchases(prev => (cursor ? [...prev, ...res.items] : res.items));
        setListCursor(res.nextCursor);
      } else {
        const res = await api.listPurchaseReturns(query);
        setReturns(prev => (cursor ? [...prev, ...res.items] : res.items));
        setListCursor(res.nextCursor);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '查询采购记录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (p: Purchase) => {
    setError('');
    setActionMsg('');
    try {
      const copied = await api.copyPurchase(p.id, { expectedVersion: p.version });
      setDetail(null);
      onEditDraft(copied);
    } catch (e) {
      setError(e instanceof Error ? e.message : '复制采购单失败');
    }
  };

  const openAssociatedReturn = (p: Purchase) => {
    setAssocReturnTarget(p);
    setAssocReason('');
    setAssocQtyMap({});
    const prices: Record<string, string> = {};
    p.lines.forEach(l => { prices[l.id] = l.unitPrice; });
    setAssocPriceMap(prices);
    setAssocError('');
  };

  const handleAssocReturnSubmit = async () => {
    if (!assocReturnTarget) return;
    setAssocError('');
    const lines: PurchaseReturnLineInput[] = [];
    for (const l of assocReturnTarget.lines) {
      const raw = (assocQtyMap[l.id] ?? '').trim();
      if (!raw) continue;
      if (!l.batchId) {
        setAssocError(`第 ${l.productName} 行缺少入库批次标识`);
        return;
      }
      try {
        const qty = normalizePackageQuantity(raw);
        const base = Number(toBaseQuantity(qty, l.multiplierBase));
        const remaining = l.quantityBase - l.returnedQuantityBase;
        if (base > remaining) {
          setAssocError(`${l.productName} 剩余可退 ${remaining} 基础单位`);
          return;
        }
        const price = (assocPriceMap[l.id] ?? l.unitPrice).trim();
        if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(price)) {
          setAssocError(`${l.productName} 退货单价格式无效`);
          return;
        }
        lines.push({
          productId: l.productId,
          unitId: l.unitId,
          warehouseId: l.warehouseId,
          batchId: l.batchId,
          purchaseLineId: l.id,
          quantity: qty,
          unitPrice: price,
        });
      } catch {
        setAssocError(`${l.productName} 数量按 1:${l.multiplierBase} 无法整除或格式无效`);
        return;
      }
    }
    if (lines.length === 0) {
      setAssocError('请至少填写一行退货数量');
      return;
    }

    setAssocSubmitting(true);
    try {
      const bal = await api.getSupplierBalance(assocReturnTarget.supplierId);
      const sh = getCurrentShanghaiDateTime();
      const created = await api.returnPurchase(assocReturnTarget.id, {
        supplierId: assocReturnTarget.supplierId,
        returnedAt: formatShanghaiDateTime(sh.date, sh.time),
        reason: assocReason.trim() || '采购退货',
        accountVersion: bal.version,
        lines,
      });
      setAssocReturnTarget(null);
      setDetail(null);
      setActionMsg(`已确认采购退货 ${created.returnNo}（冲减应付 ¥${created.amount} · 出库成本 ¥${created.costAmount} · 差异 ¥${created.difference}）`);
      await loadList();
      onPurchaseChanged?.();
    } catch (e) {
      setAssocError(e instanceof Error ? e.message : '采购退货失败');
    } finally {
      setAssocSubmitting(false);
    }
  };

  // Load all batches when standalone return product+warehouse change
  useEffect(() => {
    if (!standaloneOpen || !stProductId || !stWarehouseId) {
      setStBatches([]);
      setStBatchId('');
      return;
    }
    let cancelled = false;
    async function loadAllBatches() {
      const collected: Batch[] = [];
      let cursor: string | undefined;
      do {
        const res = await api.listBatches({
          productId: stProductId,
          warehouseId: stWarehouseId,
          positiveOnly: true,
          limit: 100,
          cursor,
        });
        collected.push(...res.items);
        cursor = res.nextCursor || undefined;
      } while (cursor && !cancelled);
      if (!cancelled) {
        setStBatches(collected);
        setStBatchId(collected[0]?.id ?? '');
      }
    }
    loadAllBatches().catch(() => {
      if (!cancelled) {
        setStBatches([]);
        setStBatchId('');
      }
    });
    return () => { cancelled = true; };
  }, [standaloneOpen, stProductId, stWarehouseId]);

  const openStandaloneReturn = () => {
    const activeSup = suppliers.find(s => s.active) ?? suppliers[0];
    const activeWh = warehouses.find(w => w.active) ?? warehouses[0];
    const activeProd = products.find(p => p.active) ?? products[0];
    setStSupplierId(activeSup?.id ?? '');
    setStWarehouseId(activeWh?.id ?? '');
    setStProductId(activeProd?.id ?? '');
    const u = activeProd?.units.find(x => x.id === activeProd.baseUnitId) ?? activeProd?.units[0];
    setStUnitId(u?.id ?? '');
    setStPriceRaw(u?.defaultReceiptCost ?? '');
    setStQtyRaw('1');
    setStReason('');
    setStError('');
    setStandaloneOpen(true);
  };

  const handleStandaloneSubmit = async () => {
    setStError('');
    if (!stSupplierId || !stWarehouseId || !stProductId || !stUnitId || !stBatchId) {
      setStError('请选择供应商、仓库、商品、单位和出库批次');
      return;
    }
    if (!stReason.trim()) {
      setStError('无原单采购退货必须填写退货原因');
      return;
    }
    const prod = products.find(p => p.id === stProductId);
    const unit = prod?.units.find(u => u.id === stUnitId);
    const batch = stBatches.find(b => b.id === stBatchId);
    if (!unit || !batch) {
      setStError('单位或批次无效');
      return;
    }
    let qty: number | string;
    let baseQty: number;
    try {
      qty = normalizePackageQuantity(stQtyRaw.trim());
      baseQty = Number(toBaseQuantity(qty, unit.multiplierBase));
    } catch {
      setStError(`数量按 1:${unit.multiplierBase} 无法整除或格式无效`);
      return;
    }
    if (baseQty > batch.quantityBase) {
      setStError(`指定批次可用余量为 ${batch.quantityBase}，不足以退货 ${baseQty}`);
      return;
    }
    if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(stPriceRaw.trim())) {
      setStError('请填写合法的退货单价');
      return;
    }
    setStSubmitting(true);
    try {
      const bal = await api.getSupplierBalance(stSupplierId);
      const sh = getCurrentShanghaiDateTime();
      const created = await api.createPurchaseReturn({
        supplierId: stSupplierId,
        returnedAt: formatShanghaiDateTime(sh.date, sh.time),
        reason: stReason.trim(),
        accountVersion: bal.version,
        lines: [
          {
            productId: stProductId,
            unitId: stUnitId,
            warehouseId: stWarehouseId,
            batchId: stBatchId,
            quantity: qty,
            unitPrice: stPriceRaw.trim(),
          },
        ],
      });
      setStandaloneOpen(false);
      setView('returns');
      setActionMsg(`已登记无原单退货 ${created.returnNo}（冲减应付 ¥${created.amount} · 出库成本 ¥${created.costAmount} · 差异 ¥${created.difference}）`);
      await loadList();
      onPurchaseChanged?.();
    } catch (e) {
      setStError(e instanceof Error ? e.message : '无原单退货失败');
    } finally {
      setStSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div className="purchase-toolbar">
        <Space>
          <Button type={view === 'purchases' ? 'primary' : 'default'} onClick={() => setView('purchases')}>
            采购单查询
          </Button>
          <Button type={view === 'returns' ? 'primary' : 'default'} onClick={() => setView('returns')}>
            采购退货记录
          </Button>
        </Space>
        <Button icon={<RollbackOutlined />} onClick={openStandaloneReturn}>
          无原单采购退货
        </Button>
      </div>

      <div className="card">
        <div className="card-body purchase-filter-grid">
          <Input
            prefix={<SearchOutlined />}
            placeholder={view === 'purchases' ? '采购单号 (CG-...)' : '退货单号 (CT-...)'}
            value={numberFilter}
            onChange={e => setNumberFilter(e.target.value)}
          />
          <Select
            allowClear
            placeholder="全部供应商"
            value={supplierFilter || undefined}
            onChange={v => setSupplierFilter(v || '')}
            options={suppliers.map(s => ({ value: s.id, label: `${s.name} (${s.code})` }))}
          />
          <Select
            allowClear
            placeholder="全部仓库"
            value={warehouseFilter || undefined}
            onChange={v => setWarehouseFilter(v || '')}
            options={warehouses.map(w => ({ value: w.id, label: w.name }))}
          />
          <Select
            allowClear
            placeholder="全部商品"
            value={productFilter || undefined}
            onChange={v => setProductFilter(v || '')}
            options={products.map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
          />
          {view === 'purchases' && (
            <Select
              allowClear
              placeholder="全部状态"
              value={statusFilter || undefined}
              onChange={v => setStatusFilter((v as 'draft' | 'confirmed') || '')}
              options={[
                { value: 'draft', label: '草稿' },
                { value: 'confirmed', label: '已确认' },
              ]}
            />
          )}
          <div style={{ display: 'flex', gap: '6px' }}>
            <Input type="date" aria-label="开始日期" value={fromDate} onChange={e => setFromDate(e.target.value)} />
            <Input type="date" aria-label="结束日期" value={toDate} onChange={e => setToDate(e.target.value)} />
          </div>
          <Button type="primary" onClick={() => void loadList()} loading={loading}>查询</Button>
        </div>
      </div>

      {error && <Alert type="error" showIcon title={error} />}
      {actionMsg && <Alert type="success" showIcon title={actionMsg} closable onClose={() => setActionMsg('')} />}

      {view === 'purchases' ? (
        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', minWidth: '820px' }}>
            <thead>
              <tr>
                <th>采购单号</th>
                <th>状态</th>
                <th>供应商</th>
                <th>到货时间</th>
                <th>明细行</th>
                <th className="text-right">货款</th>
                <th className="text-right">供应商应付</th>
                <th className="text-right">已付 / 抵扣</th>
                <th className="text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {purchases.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: '28px', color: 'var(--text-subtle)' }}>{loading ? '加载中...' : '暂无采购单记录'}</td></tr>
              ) : (
                purchases.map(p => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }} className="font-mono">{p.purchaseNo}</td>
                    <td>
                      <Tag color={p.status === 'confirmed' ? 'green' : 'gold'}>
                        {p.status === 'confirmed' ? '已确认' : '草稿'}
                      </Tag>
                    </td>
                    <td>{p.supplier.name}</td>
                    <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(p.receivedAt)}</td>
                    <td>{p.lines.length} 行</td>
                    <td className="text-right tabular-nums">¥{p.amount}</td>
                    <td className="text-right tabular-nums"><strong>¥{p.payable}</strong></td>
                    <td className="text-right tabular-nums">¥{p.payment} / ¥{p.credit}</td>
                    <td className="text-right">
                      <Space size={4}>
                        <Button size="small" onClick={() => setDetail(p)}>详情</Button>
                        <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintTarget(p)}>打印</Button>
                        <Button size="small" icon={<CopyOutlined />} onClick={() => void handleCopy(p)}>复制</Button>
                      </Space>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', minWidth: '780px' }}>
            <thead>
              <tr>
                <th>退货单号</th>
                <th>供应商</th>
                <th>来源</th>
                <th>退货时间</th>
                <th>原因</th>
                <th className="text-right">冲减应付</th>
                <th className="text-right">出库成本</th>
                <th className="text-right">成本差异</th>
              </tr>
            </thead>
            <tbody>
              {returns.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: '28px', color: 'var(--text-subtle)' }}>{loading ? '加载中...' : '暂无采购退货记录'}</td></tr>
              ) : (
                returns.map(r => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }} className="font-mono">{r.returnNo}</td>
                    <td>{r.supplier.name}</td>
                    <td><Tag color={r.purchaseId ? 'blue' : 'orange'}>{r.purchaseId ? '关联原单' : '无原单'}</Tag></td>
                    <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(r.returnedAt)}</td>
                    <td>{r.reason}</td>
                    <td className="text-right tabular-nums"><strong>¥{r.amount}</strong></td>
                    <td className="text-right tabular-nums">¥{r.costAmount}</td>
                    <td className="text-right tabular-nums">¥{r.difference}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {listCursor && (
        <div style={{ textAlign: 'center', marginTop: '8px' }}>
          <Button size="small" loading={loading} onClick={() => void loadList(listCursor)}>
            加载更多记录
          </Button>
        </div>
      )}

      {/* Purchase Detail Modal */}
      <Modal
        open={Boolean(detail)}
        width={880}
        title={detail ? `采购单详情 · ${detail.purchaseNo}` : ''}
        onCancel={() => setDetail(null)}
        footer={detail ? [
          detail.status === 'draft' && (
            <Button key="edit" type="primary" onClick={() => { const d = detail; setDetail(null); onEditDraft(d); }}>
              继续编辑 / 确认入库
            </Button>
          ),
          <Button key="copy" icon={<CopyOutlined />} onClick={() => void handleCopy(detail)}>复制为新草稿</Button>,
          <Button key="print" icon={<PrinterOutlined />} onClick={() => setPrintTarget(detail)}>打印预览</Button>,
          detail.status === 'confirmed' && detail.lines.some(l => l.quantityBase > l.returnedQuantityBase) && (
            <Button key="return" danger icon={<RollbackOutlined />} onClick={() => openAssociatedReturn(detail)}>
              办理采购退货
            </Button>
          ),
          <Button key="close" onClick={() => setDetail(null)}>关闭</Button>,
        ].filter(Boolean) : null}
      >
        {detail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label="供应商">{detail.supplier.name} ({detail.supplier.code})</Descriptions.Item>
              <Descriptions.Item label="状态">
                <Tag color={detail.status === 'confirmed' ? 'green' : 'gold'}>{detail.status === 'confirmed' ? '已确认' : '草稿'}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="到货时间">{formatShanghaiInstant(detail.receivedAt)}</Descriptions.Item>
              <Descriptions.Item label="供应商应付">¥{detail.payable}（已付 ¥{detail.payment} · 抵扣 ¥{detail.credit}）</Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>{detail.note || '—'}</Descriptions.Item>
            </Descriptions>
            <div className="table-container" style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>商品</th>
                    <th>仓库</th>
                    <th className="text-right">数量</th>
                    <th className="text-right">进价</th>
                    <th className="text-right">货款</th>
                    <th className="text-right">分摊费用</th>
                    <th className="text-right">入库成本</th>
                    <th className="text-right">已退基础量</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines.map(l => (
                    <tr key={l.id}>
                      <td>{l.productName} {l.gift && <Tag color="blue">赠品</Tag>}</td>
                      <td>{l.warehouseName}</td>
                      <td className="text-right tabular-nums">{String(l.quantity)} {l.unitName} ({l.quantityBase})</td>
                      <td className="text-right tabular-nums">¥{l.unitPrice}</td>
                      <td className="text-right tabular-nums">¥{l.amount}</td>
                      <td className="text-right tabular-nums">¥{l.capitalizedFees}</td>
                      <td className="text-right tabular-nums"><strong>¥{l.costAmount}</strong></td>
                      <td className="text-right tabular-nums">{l.returnedQuantityBase}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Associated Purchase Return Modal */}
      <Modal
        open={Boolean(assocReturnTarget)}
        width={760}
        title={assocReturnTarget ? `关联原单采购退货 · ${assocReturnTarget.purchaseNo}` : ''}
        onCancel={() => setAssocReturnTarget(null)}
        okText="确认采购退货"
        confirmLoading={assocSubmitting}
        onOk={() => void handleAssocReturnSubmit()}
      >
        {assocReturnTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {assocError && <Alert type="error" showIcon title={assocError} />}
            <Alert type="info" showIcon title="采购退货按原批次实际库存成本出库，商业退回金额冲减应付；实际收到供应商退款请在“供应商往来”中另行登记。" />
            {assocReturnTarget.lines.map(l => {
              const rem = l.quantityBase - l.returnedQuantityBase;
              return (
                <div key={l.id} style={{ padding: '10px', border: '1px solid var(--border-default)', borderRadius: '6px', display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: '10px', alignItems: 'center' }}>
                  <div>
                    <strong>{l.productName}</strong> ({l.warehouseName})
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      原入库 {String(l.quantity)} {l.unitName} ({l.quantityBase} 基础) · 可退 {rem} 基础
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', display: 'block' }}>退货数量 ({l.unitName})</label>
                    <Input
                      disabled={rem <= 0}
                      placeholder={`可退${rem}基础`}
                      value={assocQtyMap[l.id] ?? ''}
                      onChange={e => setAssocQtyMap(prev => ({ ...prev, [l.id]: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', display: 'block' }}>退货单价 (元)</label>
                    <Input
                      disabled={rem <= 0}
                      value={assocPriceMap[l.id] ?? l.unitPrice}
                      onChange={e => setAssocPriceMap(prev => ({ ...prev, [l.id]: e.target.value }))}
                    />
                  </div>
                </div>
              );
            })}
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货原因</label>
              <Input value={assocReason} onChange={e => setAssocReason(e.target.value)} placeholder="如 包装破损 / 质量不符" />
            </div>
          </div>
        )}
      </Modal>

      {/* Standalone Purchase Return Modal */}
      <Modal
        open={standaloneOpen}
        width={640}
        title="无原单采购退货"
        onCancel={() => setStandaloneOpen(false)}
        okText="确认无原单退货"
        confirmLoading={stSubmitting}
        onOk={() => void handleStandaloneSubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {stError && <Alert type="error" showIcon title={stError} />}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>供应商 *</label>
              <Select
                style={{ width: '100%' }}
                value={stSupplierId || undefined}
                onChange={setStSupplierId}
                options={suppliers.map(s => ({ value: s.id, label: `${s.name} (${s.code})${s.active ? '' : ' [停用]'}` }))}
              />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货仓库 *</label>
              <Select
                style={{ width: '100%' }}
                value={stWarehouseId || undefined}
                onChange={setStWarehouseId}
                options={warehouses.filter(w => w.active).map(w => ({ value: w.id, label: w.name }))}
              />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货商品 *</label>
              <Select
                style={{ width: '100%' }}
                showSearch={{ optionFilterProp: 'label' }}
                value={stProductId || undefined}
                onChange={pid => {
                  setStProductId(pid);
                  const prod = products.find(p => p.id === pid);
                  const u = prod?.units.find(x => x.id === prod.baseUnitId) ?? prod?.units[0];
                  setStUnitId(u?.id ?? '');
                  setStPriceRaw(u?.defaultReceiptCost ?? '');
                }}
                options={products.filter(p => p.active).map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
              />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>包装单位 *</label>
              <Select
                style={{ width: '100%' }}
                value={stUnitId || undefined}
                onChange={setStUnitId}
                options={(products.find(p => p.id === stProductId)?.units.filter(u => u.active) ?? []).map(u => ({
                  value: u.id,
                  label: `${u.name} (×${u.multiplierBase})`,
                }))}
              />
            </div>
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>指定实物出库批次 *</label>
            <Select
              style={{ width: '100%' }}
              value={stBatchId || undefined}
              onChange={setStBatchId}
              placeholder="选择有可用余量的批次"
              options={stBatches.map(b => ({
                value: b.id,
                label: `批次 #${b.id.slice(0, 8)} · 余量 ${b.quantityBase} · 单位成本 ¥${b.unitCost}`,
              }))}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货数量 *</label>
              <Input inputMode="decimal" value={stQtyRaw} onChange={e => setStQtyRaw(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货协议单价 (元) *</label>
              <Input inputMode="decimal" value={stPriceRaw} onChange={e => setStPriceRaw(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>退货原因 *</label>
            <Input required value={stReason} onChange={e => setStReason(e.target.value)} placeholder="无原单退货必须说明原因" />
          </div>
        </div>
      </Modal>

      <PurchasePrintModal purchase={printTarget} onClose={() => setPrintTarget(null)} />
    </div>
  );
}
