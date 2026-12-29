import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Tag } from 'antd';
import { validateQuantityInput } from '../sales/components/batchPickerLogic.js';
import { normalizeMoneyInput } from '../sales/components/moneyInput.js';
import type {
  Address,
  Customer,
  EditTransferOrderInput,
  EditTransferOrderLineInput,
  Product,
  SalesImportData,
  SpreadsheetIssue,
  TransferImportItem,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import {
  ADDRESS_SOURCE_LABELS,
  formatIssueLocation,
  PRICE_SOURCE_LABELS,
  UNIT_SOURCE_LABELS,
  WAREHOUSE_SOURCE_LABELS,
} from './transferLogic.js';

interface Props {
  batchId: string;
  item: TransferImportItem | null;
  customers: Customer[];
  products: Product[];
  warehouses: Warehouse[];
  onClose: () => void;
  onSaved: (updated: TransferImportItem) => void;
}

interface EditableLineState {
  sourceRow: number;
  productId: string;
  warehouseId: string;
  unitId: string;
  quantityRaw: string;
  unitPriceRaw: string;
  clearPrice: boolean;
  remark: string;
  warehouseSource?: SalesImportData['lines'][number]['warehouseSource'];
  unitSource?: SalesImportData['lines'][number]['unitSource'];
  priceSource?: SalesImportData['lines'][number]['priceSource'];
  origProductId?: string;
  origWarehouseId?: string;
  origUnitId?: string;
  origQuantity?: string;
  origUnitPrice?: string;
  origRemark: string;
}

export function SalesOrderImportEditor({
  batchId,
  item,
  customers,
  products,
  warehouses,
  onClose,
  onSaved,
}: Props) {
  const data = item?.data as SalesImportData | undefined;

  // Merge catalog prop with remote search hits & fetched individual records (> 200 items safe!)
  const [customerOptions, setCustomerOptions] = useState<Customer[]>(customers);
  const [productOptions, setProductOptions] = useState<Product[]>(products);
  const [customerSearch, setCustomerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [customerMatchedIds, setCustomerMatchedIds] = useState<string[] | null>(null);
  const [productMatchedIds, setProductMatchedIds] = useState<string[] | null>(null);

  const [customerId, setCustomerId] = useState('');
  const [addressMode, setAddressMode] = useState<'address' | 'snapshot'>('address');
  const [addressId, setAddressId] = useState('');
  const [clearAddressFallback, setClearAddressFallback] = useState(false);
  const [snapCustomerName, setSnapCustomerName] = useState('');
  const [snapContactName, setSnapContactName] = useState('');
  const [snapPhone, setSnapPhone] = useState('');
  const [snapAddress, setSnapAddress] = useState('');
  const [addresses, setAddresses] = useState<Address[]>([]);

  const [discountRaw, setDiscountRaw] = useState('0.00');
  const [roundOffRaw, setRoundOffRaw] = useState('0.00');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<EditableLineState[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const intentRef = useRef<{ sig: string; key: string }>({ sig: '', key: api.generateIdempotencyKey() });

  useEffect(() => {
    setCustomerOptions(prev => {
      const map = new Map(prev.map(c => [c.id, c]));
      customers.forEach(c => map.set(c.id, c));
      return Array.from(map.values());
    });
  }, [customers]);

  useEffect(() => {
    setProductOptions(prev => {
      const map = new Map(prev.map(p => [p.id, p]));
      products.forEach(p => map.set(p.id, p));
      return Array.from(map.values());
    });
  }, [products]);

  useEffect(() => {
    if (!item || !data) return;
    setCustomerId(data.customerId || '');
    setAddressId(data.addressId || '');
    setClearAddressFallback(false);
    if (!data.addressId && data.deliverySnapshot) {
      setAddressMode('snapshot');
      setSnapCustomerName(data.deliverySnapshot.customerName || '');
      setSnapContactName(data.deliverySnapshot.contactName || '');
      setSnapPhone(data.deliverySnapshot.phone || '');
      setSnapAddress(data.deliverySnapshot.address || '');
    } else {
      setAddressMode('address');
      setSnapCustomerName(data.deliverySnapshot?.customerName || data.customerName || '');
      setSnapContactName(data.deliverySnapshot?.contactName || '');
      setSnapPhone(data.deliverySnapshot?.phone || '');
      setSnapAddress(data.deliverySnapshot?.address || '');
    }
    setDiscountRaw(data.discountAmount || '0.00');
    setRoundOffRaw(data.roundOffAmount || '0.00');
    setRemark(data.remark || '');
    setLines(
      data.lines.map(l => ({
        sourceRow: l.sourceRow,
        productId: l.productId || '',
        warehouseId: l.warehouseId || '',
        unitId: l.unitId || '',
        quantityRaw: l.quantity !== undefined ? String(l.quantity) : '',
        unitPriceRaw: l.unitPrice ?? '',
        clearPrice: false,
        remark: l.remark || '',
        warehouseSource: l.warehouseSource,
        unitSource: l.unitSource,
        priceSource: l.priceSource,
        origProductId: l.productId,
        origWarehouseId: l.warehouseId,
        origUnitId: l.unitId,
        origQuantity: l.quantity !== undefined ? String(l.quantity) : undefined,
        origUnitPrice: l.unitPrice,
        origRemark: l.remark || '',
      }))
    );
    setCustomerSearch('');
    setProductSearch('');
    setCustomerMatchedIds(null);
    setProductMatchedIds(null);
    setError('');
    intentRef.current = { sig: '', key: api.generateIdempotencyKey() };

    // Hydrate exact existing IDs in case they are beyond page 1 (>200)
    if (data.customerId && !customerOptions.some(c => c.id === data.customerId)) {
      api.getCustomer(data.customerId).then(c => {
        setCustomerOptions(prev => (prev.some(x => x.id === c.id) ? prev : [...prev, c]));
      }).catch(() => {});
    }
    const missingProdIds = Array.from(new Set(data.lines.map(l => l.productId).filter(Boolean) as string[]))
      .filter(pid => !productOptions.some(p => p.id === pid));
    missingProdIds.forEach(pid => {
      api.getProduct(pid).then(p => {
        setProductOptions(prev => (prev.some(x => x.id === p.id) ? prev : [...prev, p]));
      }).catch(() => {});
    });
  }, [item?.id, item?.version]);

  useEffect(() => {
    const q = customerSearch.trim();
    if (!q) {
      setCustomerMatchedIds(null);
      return;
    }
    const localHits = customerOptions
      .filter(c => c.active && [c.name, c.code, c.phone].some(v => v?.toLowerCase().includes(q.toLowerCase())))
      .map(c => c.id);
    setCustomerMatchedIds(localHits);
    let cancelled = false;
    const timer = setTimeout(() => {
      api.listCustomers({ q, activeOnly: true, limit: 50 }).then(res => {
        if (cancelled) return;
        setCustomerOptions(prev => {
          const map = new Map(prev.map(c => [c.id, c]));
          res.items.forEach(c => map.set(c.id, c));
          return Array.from(map.values());
        });
        setCustomerMatchedIds(Array.from(new Set([...localHits, ...res.items.map(c => c.id)])));
      }).catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerSearch]);

  useEffect(() => {
    const q = productSearch.trim();
    if (!q) {
      setProductMatchedIds(null);
      return;
    }
    const localHits = productOptions
      .filter(p => p.active && [p.name, p.code, p.mnemonicCode, p.specification].some(v => v?.toLowerCase().includes(q.toLowerCase())))
      .map(p => p.id);
    setProductMatchedIds(localHits);
    let cancelled = false;
    const timer = setTimeout(() => {
      api.listProducts({ q, limit: 50 }).then(res => {
        if (cancelled) return;
        setProductOptions(prev => {
          const map = new Map(prev.map(p => [p.id, p]));
          res.items.forEach(p => map.set(p.id, p));
          return Array.from(map.values());
        });
        setProductMatchedIds(Array.from(new Set([...localHits, ...res.items.map(p => p.id)])));
      }).catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [productSearch]);

  useEffect(() => {
    if (!customerId) {
      setAddresses([]);
      return;
    }
    const cust = customerOptions.find(c => c.id === customerId);
    if (cust) {
      setAddresses(cust.addresses.filter(a => a.active));
    } else {
      api.getCustomer(customerId).then(c => {
        setCustomerOptions(prev => (prev.some(x => x.id === c.id) ? prev : [...prev, c]));
        setAddresses(c.addresses.filter(a => a.active));
      }).catch(() => setAddresses([]));
    }
  }, [customerId, customerOptions]);

  const handleSave = async () => {
    if (!item || !data) return;
    setError('');

    const disc = normalizeMoneyInput(discountRaw);
    const rnd = normalizeMoneyInput(roundOffRaw);
    if (disc.error || rnd.error) {
      setError(disc.error || rnd.error || '整单优惠或抹零金额无效');
      return;
    }

    if (addressMode === 'snapshot') {
      if (!snapContactName.trim() || !snapPhone.trim() || !snapAddress.trim()) {
        setError('手动填写配送快照时，收货人、联系电话和收货地址不能为空');
        return;
      }
    }

    const editLines: EditTransferOrderLineInput[] = [];
    for (const l of lines) {
      const prod = productOptions.find(p => p.id === l.productId);
      const unit = prod?.units.find(u => u.id === l.unitId);
      if (l.quantityRaw.trim()) {
        const qCheck = validateQuantityInput(l.quantityRaw.trim(), unit?.multiplierBase || 1);
        if (qCheck.quantityError || qCheck.quantityBase <= 0) {
          setError(`第 ${l.sourceRow} 行数量有误：${qCheck.quantityError || '数量必须大于 0'}`);
          return;
        }
      }
      if (!l.clearPrice && l.unitPriceRaw.trim() && !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(l.unitPriceRaw.trim())) {
        setError(`第 ${l.sourceRow} 行单价格式无效`);
        return;
      }

      const patch: EditTransferOrderLineInput = { sourceRow: l.sourceRow };
      let dirty = false;
      if (l.productId && l.productId !== l.origProductId) {
        patch.productId = l.productId;
        dirty = true;
      }
      if (l.warehouseId && l.warehouseId !== l.origWarehouseId) {
        patch.warehouseId = l.warehouseId;
        dirty = true;
      }
      if (l.unitId && l.unitId !== l.origUnitId) {
        patch.unitId = l.unitId;
        dirty = true;
      }
      if (l.quantityRaw.trim() && l.quantityRaw.trim() !== l.origQuantity) {
        const qCheck = validateQuantityInput(l.quantityRaw.trim(), unit?.multiplierBase || 1);
        patch.quantity = qCheck.quantity;
        dirty = true;
      }
      if (l.clearPrice) {
        patch.unitPrice = null;
        dirty = true;
      } else if (l.unitPriceRaw.trim() && l.unitPriceRaw.trim() !== l.origUnitPrice) {
        patch.unitPrice = l.unitPriceRaw.trim();
        dirty = true;
      }
      if (l.remark !== l.origRemark) {
        patch.remark = l.remark;
        dirty = true;
      }
      if (dirty) editLines.push(patch);
    }

    const body: EditTransferOrderInput = {
      version: item.version,
      ...(customerId && customerId !== data.customerId ? { customerId } : {}),
      ...(addressMode === 'snapshot'
        ? {
            deliverySnapshot: {
              customerName: snapCustomerName.trim() || customerOptions.find(c => c.id === customerId)?.name || data.customerName || '配送客户',
              contactName: snapContactName.trim(),
              phone: snapPhone.trim(),
              address: snapAddress.trim(),
            },
          }
        : clearAddressFallback
          ? { addressId: null }
          : addressId && addressId !== data.addressId
            ? { addressId }
            : {}),
      ...(disc.value !== data.discountAmount ? { discountAmount: disc.value } : {}),
      ...(rnd.value !== data.roundOffAmount ? { roundOffAmount: rnd.value } : {}),
      ...(remark !== data.remark ? { remark } : {}),
      ...(editLines.length > 0 ? { lines: editLines } : {}),
    };

    const sig = JSON.stringify({ batchId, itemId: item.id, body });
    if (intentRef.current.sig !== sig) {
      intentRef.current = { sig, key: api.generateIdempotencyKey() };
    }

    setSaving(true);
    try {
      const updated = await api.editTransferOrder(batchId, item.id, body, intentRef.current.key);
      intentRef.current = { sig: '', key: api.generateIdempotencyKey() };
      onSaved(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存订单修正失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(item)}
      destroyOnHidden
      width={980}
      title={item ? `修正待确认导入订单 · #${item.ordinal}${data?.originalNumber ? ` (原单号 ${data.originalNumber})` : ''}` : ''}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose}>取消</Button>,
        <Button key="save" type="primary" loading={saving} onClick={() => void handleSave()}>
          保存修正并重检
        </Button>,
      ]}
    >
      {item && data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {error && <Alert type="error" showIcon title={error} />}
          {item.issues.length > 0 && (
            <Alert
              type={item.issues.some(i => i.severity === 'error') ? 'warning' : 'info'}
              showIcon
              title={`待核对问题 (${item.issues.length})`}
              description={
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px' }}>
                  {item.issues.map((iss: SpreadsheetIssue, idx) => (
                    <li key={idx}>
                      <strong>{formatIssueLocation(iss)}</strong>：{iss.message}
                    </li>
                  ))}
                </ul>
              }
            />
          )}

          <div className="transfer-filter-grid">
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>
                匹配客户 * {data.addressSource && <Tag>{ADDRESS_SOURCE_LABELS[data.addressSource]}</Tag>}
              </label>
              <Select
                aria-label="编辑导入客户"
                style={{ width: '100%' }}
                showSearch={{ filterOption: false, onSearch: setCustomerSearch }}
                value={customerId || undefined}
                placeholder="输入客户名称/编码搜索"
                onChange={cid => {
                  setCustomerId(cid);
                  setAddressId('');
                  setClearAddressFallback(Boolean(data.addressId));
                  // Never leak Customer A's manual delivery snapshot when switching to Customer B
                  setAddressMode('address');
                  setSnapCustomerName('');
                  setSnapContactName('');
                  setSnapPhone('');
                  setSnapAddress('');
                  setCustomerSearch('');
                  setCustomerMatchedIds(null);
                  api.getCustomer(cid).then(c => {
                    setCustomerOptions(prev => (prev.some(x => x.id === c.id) ? prev : [...prev, c]));
                  }).catch(() => {});
                }}
                options={customerOptions
                  .filter(c =>
                    c.active &&
                    (customerMatchedIds === null || customerMatchedIds.includes(c.id) || c.id === customerId)
                  )
                  .map(c => ({ value: c.id, label: `${c.name} (${c.code})` }))}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label style={{ fontSize: '12px' }}>配送方式</label>
                <Checkbox
                  checked={addressMode === 'snapshot'}
                  onChange={e => setAddressMode(e.target.checked ? 'snapshot' : 'address')}
                >
                  手动填配送快照
                </Checkbox>
              </div>
              {addressMode === 'address' ? (
                <Select
                  aria-label="编辑导入地址"
                  allowClear
                  style={{ width: '100%' }}
                  placeholder="默认地址或选择"
                  value={addressId || undefined}
                  onChange={v => {
                    if (!v) {
                      setAddressId('');
                      if (data.addressId) setClearAddressFallback(true);
                    } else {
                      setAddressId(v);
                      setClearAddressFallback(false);
                    }
                  }}
                  options={addresses.map(a => ({
                    value: a.id,
                    label: `${a.label} · ${a.contactName} (${a.phone})`,
                  }))}
                />
              ) : (
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>下方直接填写本次配送信息</span>
              )}
            </div>

            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>整单优惠 (元)</label>
              <Input aria-label="编辑整单优惠" value={discountRaw} onChange={e => setDiscountRaw(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>抹零 (元)</label>
              <Input aria-label="编辑抹零" value={roundOffRaw} onChange={e => setRoundOffRaw(e.target.value)} />
            </div>
          </div>

          {addressMode === 'snapshot' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 2fr', gap: '8px', background: '#f8fafc', padding: '10px', borderRadius: '6px' }}>
              <Input placeholder="客户名(选填)" value={snapCustomerName} onChange={e => setSnapCustomerName(e.target.value)} />
              <Input placeholder="收货人 *" value={snapContactName} onChange={e => setSnapContactName(e.target.value)} />
              <Input placeholder="电话 *" value={snapPhone} onChange={e => setSnapPhone(e.target.value)} />
              <Input placeholder="详细收货地址 *" value={snapAddress} onChange={e => setSnapAddress(e.target.value)} />
            </div>
          )}

          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>单据备注</label>
            <Input aria-label="编辑单据备注" value={remark} onChange={e => setRemark(e.target.value)} />
          </div>

          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', minWidth: '860px' }}>
              <thead>
                <tr>
                  <th>行号</th>
                  <th>商品</th>
                  <th>仓库</th>
                  <th>单位</th>
                  <th className="text-right">数量</th>
                  <th className="text-right">单价 (元)</th>
                  <th>行问题与来源备注</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const prod = productOptions.find(p => p.id === l.productId);
                  const activeUnits = prod?.units.filter(u => u.active) ?? [];
                  const rowIssues = item.issues.filter(i => i.row === l.sourceRow);
                  return (
                    <tr key={l.sourceRow} className={rowIssues.some(i => i.severity === 'error') ? 'transfer-row-blocked' : ''}>
                      <td className="tabular-nums">第 {l.sourceRow} 行</td>
                      <td style={{ minWidth: '175px' }}>
                        <Select
                          size="small"
                          style={{ width: '100%' }}
                          showSearch={{ filterOption: false, onSearch: setProductSearch }}
                          aria-label={`第${idx + 1}行商品`}
                          value={l.productId || undefined}
                          placeholder="搜索/选择商品"
                          onChange={pid => {
                            const nextProd = productOptions.find(p => p.id === pid);
                            const nextUnit = nextProd?.units.find(u => u.id === nextProd.baseUnitId) ?? nextProd?.units.find(u => u.active);
                            setProductSearch('');
                            setProductMatchedIds(null);
                            setLines(prev =>
                              prev.map(x =>
                                x.sourceRow === l.sourceRow
                                  ? { ...x, productId: pid, unitId: nextUnit?.id || '' }
                                  : x
                              )
                            );
                          }}
                          options={productOptions
                            .filter(p =>
                              p.active &&
                              (productMatchedIds === null || productMatchedIds.includes(p.id) || p.id === l.productId)
                            )
                            .map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                        />
                      </td>
                      <td style={{ minWidth: '125px' }}>
                        <Select
                          size="small"
                          style={{ width: '100%' }}
                          aria-label={`第${idx + 1}行仓库`}
                          value={l.warehouseId || undefined}
                          placeholder="选仓库"
                          onChange={whId =>
                            setLines(prev => prev.map(x => (x.sourceRow === l.sourceRow ? { ...x, warehouseId: whId } : x)))
                          }
                          options={warehouses.filter(w => w.active).map(w => ({ value: w.id, label: w.name }))}
                        />
                        {l.warehouseSource && (
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            {WAREHOUSE_SOURCE_LABELS[l.warehouseSource]}
                          </div>
                        )}
                      </td>
                      <td style={{ minWidth: '115px' }}>
                        <Select
                          size="small"
                          style={{ width: '100%' }}
                          aria-label={`第${idx + 1}行单位`}
                          value={l.unitId || undefined}
                          placeholder="选单位"
                          onChange={uId =>
                            setLines(prev => prev.map(x => (x.sourceRow === l.sourceRow ? { ...x, unitId: uId } : x)))
                          }
                          options={activeUnits.map(u => ({
                            value: u.id,
                            label: u.multiplierBase > 1 ? `${u.name}(${u.multiplierBase})` : u.name,
                          }))}
                        />
                        {l.unitSource && (
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            {UNIT_SOURCE_LABELS[l.unitSource]}
                          </div>
                        )}
                      </td>
                      <td style={{ width: '100px' }}>
                        <Input
                          size="small"
                          inputMode="decimal"
                          className="tabular-nums text-right"
                          aria-label={`第${idx + 1}行数量`}
                          value={l.quantityRaw}
                          onChange={e =>
                            setLines(prev => prev.map(x => (x.sourceRow === l.sourceRow ? { ...x, quantityRaw: e.target.value } : x)))
                          }
                        />
                      </td>
                      <td style={{ width: '140px' }}>
                        <Space.Compact block size="small">
                          <Input
                            inputMode="decimal"
                            className="tabular-nums text-right"
                            aria-label={`第${idx + 1}行单价`}
                            disabled={l.clearPrice}
                            value={l.clearPrice ? '自动报价' : l.unitPriceRaw}
                            placeholder="自动报价"
                            onChange={e =>
                              setLines(prev =>
                                prev.map(x =>
                                  x.sourceRow === l.sourceRow ? { ...x, unitPriceRaw: e.target.value, clearPrice: false } : x
                                )
                              )
                            }
                          />
                          <Button
                            title="清空手工单价，由系统按客户规则重新报价"
                            onClick={() =>
                              setLines(prev =>
                                prev.map(x =>
                                  x.sourceRow === l.sourceRow ? { ...x, clearPrice: !x.clearPrice, unitPriceRaw: '' } : x
                                )
                              )
                            }
                          >
                            {l.clearPrice ? '撤销' : '重报'}
                          </Button>
                        </Space.Compact>
                        {l.priceSource && !l.clearPrice && (
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textAlign: 'right' }}>
                            {PRICE_SOURCE_LABELS[l.priceSource]}
                          </div>
                        )}
                      </td>
                      <td>
                        {rowIssues.map((iss, j) => (
                          <Tag key={j} color={iss.severity === 'error' ? 'red' : 'gold'} style={{ marginBottom: '2px' }}>
                            {iss.column ? `[${iss.column}] ` : ''}{iss.message}
                          </Tag>
                        ))}
                        <Input
                          size="small"
                          placeholder="行备注"
                          value={l.remark}
                          onChange={e =>
                            setLines(prev => prev.map(x => (x.sourceRow === l.sourceRow ? { ...x, remark: e.target.value } : x)))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
