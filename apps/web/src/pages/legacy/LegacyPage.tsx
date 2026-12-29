import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfigProvider,
  Descriptions,
  Input,
  Modal,
  Select,
  Space,
  Tabs,
  Tag,
} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {
  CopyOutlined,
  DollarOutlined,
  PrinterOutlined,
  RollbackOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type {
  Customer,
  LegacyCopy,
  LegacyDocumentAny,
  LegacyKind,
  LegacyLineAdmin,
  LegacyLineAny,
  LegacyPageAny,
  Product,
  Supplier,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';
import { normalizeMoneyInput } from '../sales/components/moneyInput.js';
import { LegacyPrintPreview } from './LegacyPrintPreview.js';
import {
  canStartLegacyIndependentReturn,
  formatLegacyLineConversion,
  getRemainingReturnableBase,
  isLegacyAdminDoc,
  isLegacyAdminLine,
  LEGACY_KIND_LABELS,
} from './legacyLogic.js';
import './legacy.css';

export interface LegacyPageProps {
  initialDocumentId?: string;
  initialLineId?: string;
  onCopyLegacyDraft?: (copy: LegacyCopy) => void;
  onNavigateToCustomerFinance?: (customerId: string) => void;
  onOpenIndependentReturn?: (returnId: string) => void;
  onStartLegacyReturn?: (ctx: {
    customerId: string;
    legacyDocumentId: string;
    legacyLineId: string;
    productName: string;
    maxBase: number;
    expectedVersion: number;
    unitName: string;
    unitPrice: string | null;
  }) => void;
}

export function LegacyPage({
  initialDocumentId,
  initialLineId,
  onCopyLegacyDraft,
  onNavigateToCustomerFinance,
  onOpenIndependentReturn,
  onStartLegacyReturn,
}: LegacyPageProps) {
  const { isAdmin } = useAuth();

  // Filters
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<LegacyKind | ''>(() => (isAdmin ? '' : 'sale'));
  const [originalNo, setOriginalNo] = useState('');
  const [partyName, setPartyName] = useState('');
  const [customerIdFilter, setCustomerIdFilter] = useState('');
  const [supplierIdFilter, setSupplierIdFilter] = useState('');
  const [productIdFilter, setProductIdFilter] = useState('');
  const [warehouseIdFilter, setWarehouseIdFilter] = useState('');

  // Catalog lists (ONLY fetched for admin — 0 admin calls for employee)
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  // List state
  const [pageData, setPageData] = useState<LegacyPageAny | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  // Selected Document
  const [selectedDoc, setSelectedDoc] = useState<LegacyDocumentAny | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [printDocId, setPrintDocId] = useState<string | null>(null);

  // Copy warning banner
  const [copyResult, setCopyResult] = useState<LegacyCopy | null>(null);
  const [copying, setCopying] = useState(false);

  // Line review modal (admin only)
  const [reviewTarget, setReviewTarget] = useState<LegacyLineAdmin | null>(null);
  const [revVerified, setRevVerified] = useState(true);
  const [revRetQty, setRevRetQty] = useState('0');
  const [revRetAmount, setRevRetAmount] = useState('0.00');
  const [revReason, setRevReason] = useState('');
  const [revSaving, setRevSaving] = useState(false);
  const [revError, setRevError] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    Promise.all([
      api.listAllCustomers(),
      api.listAllSuppliers(),
      api.listAllProducts(),
      api.listAllWarehouses(),
    ]).then(([c, s, p, w]) => {
      if (!cancelled) {
        setCustomers(c);
        setSuppliers(s);
        setProducts(p);
        setWarehouses(w);
      }
    }).catch(() => {
      // Optional filters stay empty
    });
    return () => { cancelled = true; };
  }, [isAdmin]);

  const loadList = async (cursor?: string) => {
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const res = await api.listLegacyDocuments({
        from: dateFrom || undefined,
        to: dateTo || undefined,
        source: sourceFilter.trim() || undefined,
        kind: isAdmin ? (kindFilter || undefined) : 'sale',
        originalNo: originalNo.trim() || undefined,
        partyName: partyName.trim() || undefined,
        customerId: isAdmin && customerIdFilter ? customerIdFilter : undefined,
        supplierId: isAdmin && supplierIdFilter ? supplierIdFilter : undefined,
        productId: isAdmin && productIdFilter ? productIdFilter : undefined,
        warehouseId: isAdmin && warehouseIdFilter ? warehouseIdFilter : undefined,
        limit: 50,
        cursor,
      });
      if (cursor && pageData) {
        setPageData({
          ...res,
          items: [...pageData.items, ...res.items] as typeof res.items,
        } as LegacyPageAny);
      } else {
        setPageData(res);
      }
      setNextCursor(res.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载历史业务单据失败');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [isAdmin]);

  const openDocument = async (id: string) => {
    setLoadingDoc(true);
    setError('');
    setCopyResult(null);
    try {
      const doc = await api.getLegacyDocument(id);
      setSelectedDoc(doc);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载历史单据详情失败');
    } finally {
      setLoadingDoc(false);
    }
  };

  useEffect(() => {
    if (initialDocumentId) {
      void openDocument(initialDocumentId);
    }
  }, [initialDocumentId]);

  const handleCopy = async () => {
    if (!selectedDoc || !isAdmin) return;
    setCopying(true);
    setError('');
    try {
      const copy = await api.copyLegacyDocument(selectedDoc.id);
      if (copy.issues.length > 0 || copy.lines.some(l => l.issues.length > 0)) {
        setCopyResult(copy);
      } else {
        onCopyLegacyDraft?.(copy);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '复制历史单据草稿失败');
    } finally {
      setCopying(false);
    }
  };

  const openReviewModal = (line: LegacyLineAdmin) => {
    setReviewTarget(line);
    setRevVerified(line.verified);
    setRevRetQty(String(line.returnedQuantityBase));
    setRevRetAmount(line.returnedAmount);
    setRevReason('');
    setRevError('');
  };

  const handleSubmitReview = async () => {
    if (!selectedDoc || !reviewTarget) return;
    if (!revReason.trim()) {
      setRevError('请填写核实或历史退货调整原因');
      return;
    }
    const qtyNum = Number(revRetQty);
    if (!Number.isInteger(qtyNum) || qtyNum < 0) {
      setRevError('已按实退数量（基础单位）必须为非负整数');
      return;
    }
    const normRetAmt = normalizeMoneyInput(revRetAmount);
    if (normRetAmt.error) {
      setRevError(`已核实退货金额${normRetAmt.error}`);
      return;
    }
    setRevSaving(true);
    setRevError('');
    try {
      await api.reviewLegacyLine(selectedDoc.id, reviewTarget.id, {
        expectedVersion: reviewTarget.reviewVersion,
        verified: revVerified,
        returnedQuantityBase: qtyNum,
        returnedAmount: normRetAmt.value,
        reason: revReason.trim(),
      });
      setReviewTarget(null);
      await openDocument(selectedDoc.id);
    } catch (e) {
      setRevError(e instanceof Error ? e.message : '提交行核实失败');
    } finally {
      setRevSaving(false);
    }
  };

  const whName = (id: string | null) => warehouses.find(w => w.id === id)?.name || (id ? id.slice(0, 8) : '—');

  return (
    <ConfigProvider button={{ autoInsertSpace: false }} locale={zhCN} theme={{ token: { borderRadius: 5, fontSize: 14 } }}>
      <div className="legacy-page">
        <div className="legacy-header">
          <div>
            <h1>历史业务凭据中心</h1>
            <p>
              {isAdmin
                ? '统一查阅历史导入单据：保留原始文本与未核实标识（不自动换算），支持核实、复制草稿、打印、独立退货与跨源结算；历史单据不提供直接修改或作废'
                : '历史销售单查询与打印（仅展示获准查看的历史销售凭据，禁止修改或访问历史毛利/采购单据）'}
            </p>
          </div>
          {pageData && (
            <Space>
              <Tag color="orange">历史单据共 {pageData.total} 笔</Tag>
              {pageData.totalAmount !== null && (
                <Tag color="blue" className="tabular-nums">单据合计 ¥{pageData.totalAmount}</Tag>
              )}
            </Space>
          )}
        </div>

        {/* Filters */}
        <Card size="small">
          <div className="legacy-filter-grid">
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>业务开始日期</label>
              <Input type="date" aria-label="历史开始日期" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>业务结束日期</label>
              <Input type="date" aria-label="历史结束日期" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>来源系统</label>
              <Input
                aria-label="历史来源"
                placeholder="如 legacy_erp"
                value={sourceFilter}
                onChange={e => setSourceFilter(e.target.value)}
                onPressEnter={() => void loadList()}
              />
            </div>
            {isAdmin && (
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>单据类型</label>
                <Select
                  allowClear
                  aria-label="历史单据类型"
                  style={{ width: '100%' }}
                  placeholder="全部单据类型"
                  value={kindFilter || undefined}
                  onChange={v => setKindFilter((v as LegacyKind) || '')}
                  options={Object.entries(LEGACY_KIND_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </div>
            )}
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>原单号</label>
              <Input
                aria-label="历史原单号"
                placeholder="如 LS018"
                value={originalNo}
                onChange={e => setOriginalNo(e.target.value)}
                onPressEnter={() => void loadList()}
              />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>往来方名称</label>
              <Input
                aria-label="往来方名称"
                placeholder="客户/供应商名"
                value={partyName}
                onChange={e => setPartyName(e.target.value)}
                onPressEnter={() => void loadList()}
              />
            </div>
            {isAdmin && (
              <>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>映射客户</label>
                  <Select
                    allowClear
                    aria-label="筛选映射客户"
                    showSearch={{ optionFilterProp: 'label' }}
                    style={{ width: '100%' }}
                    placeholder="全部客户"
                    value={customerIdFilter || undefined}
                    onChange={v => setCustomerIdFilter(v || '')}
                    options={customers.map(c => ({ value: c.id, label: `${c.name} (${c.code})` }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>映射供应商</label>
                  <Select
                    allowClear
                    aria-label="筛选映射供应商"
                    showSearch={{ optionFilterProp: 'label' }}
                    style={{ width: '100%' }}
                    placeholder="全部供应商"
                    value={supplierIdFilter || undefined}
                    onChange={v => setSupplierIdFilter(v || '')}
                    options={suppliers.map(s => ({ value: s.id, label: `${s.name} (${s.code})` }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>映射商品</label>
                  <Select
                    allowClear
                    aria-label="筛选映射商品"
                    showSearch={{ optionFilterProp: 'label' }}
                    style={{ width: '100%' }}
                    placeholder="全部商品"
                    value={productIdFilter || undefined}
                    onChange={v => setProductIdFilter(v || '')}
                    options={products.map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>仓库</label>
                  <Select
                    allowClear
                    aria-label="筛选仓库"
                    showSearch={{ optionFilterProp: 'label' }}
                    style={{ width: '100%' }}
                    placeholder="全部仓库"
                    value={warehouseIdFilter || undefined}
                    onChange={v => setWarehouseIdFilter(v || '')}
                    options={warehouses.map(w => ({ value: w.id, label: `${w.name} (${w.code})` }))}
                  />
                </div>
              </>
            )}
            <Space>
              <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={() => void loadList()}>
                查询
              </Button>
              <Button
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setSourceFilter('');
                  setKindFilter(isAdmin ? '' : 'sale');
                  setOriginalNo('');
                  setPartyName('');
                  setCustomerIdFilter('');
                  setSupplierIdFilter('');
                  setProductIdFilter('');
                  setWarehouseIdFilter('');
                }}
              >
                重置
              </Button>
            </Space>
          </div>
        </Card>

        {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}

        <div className="legacy-split">
          {/* Left: Document List */}
          <Card size="small" title={`历史业务列表 (${pageData?.items.length ?? 0})`}>
            <div className="table-container" style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>类型</th>
                    <th>原单号</th>
                    <th>原日期</th>
                    <th>往来方</th>
                    <th className="text-right">原单额</th>
                    <th className="text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {!pageData?.items.length ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '28px', color: 'var(--text-subtle)' }}>
                        {loading ? '正在查询历史单据...' : '暂无符合条件的历史单据'}
                      </td>
                    </tr>
                  ) : (
                    pageData.items.map(doc => {
                      const active = selectedDoc?.id === doc.id;
                      return (
                        <tr
                          key={doc.id}
                          style={{
                            cursor: 'pointer',
                            background: active ? '#eff6ff' : undefined,
                          }}
                          onClick={() => void openDocument(doc.id)}
                        >
                          <td>
                            <Tag color={doc.kind === 'sale' ? 'blue' : doc.kind === 'purchase' ? 'purple' : 'default'}>
                              {LEGACY_KIND_LABELS[doc.kind] ?? doc.kind}
                            </Tag>
                          </td>
                          <td className="font-mono" style={{ fontWeight: 600 }}>{doc.originalNo}</td>
                          <td>{doc.businessDate}</td>
                          <td>{doc.partyName || '—'}</td>
                          <td className="text-right tabular-nums">{doc.amount !== null ? `¥${doc.amount}` : '—'}</td>
                          <td className="text-right">
                            <Button
                              size="small"
                              type={active ? 'primary' : 'default'}
                              loading={loadingDoc && selectedDoc?.id === doc.id}
                              onClick={ev => {
                                ev.stopPropagation();
                                void openDocument(doc.id);
                              }}
                            >
                              查看
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {nextCursor && (
              <div style={{ textAlign: 'center', marginTop: '10px' }}>
                <Button loading={loadingMore} onClick={() => void loadList(nextCursor)}>
                  加载更多历史单据
                </Button>
              </div>
            )}
          </Card>

          {/* Right: Detail Panel (matching reference.png) */}
          <Card
            size="small"
            className="legacy-detail-card"
            title={
              selectedDoc ? (
                <Space wrap>
                  <Tag color="orange">历史单据</Tag>
                  <span className="font-mono">{selectedDoc.originalNo}</span>
                  <span>· {selectedDoc.businessDate}</span>
                </Space>
              ) : (
                '单据详情预览'
              )
            }
          >
            {!selectedDoc ? (
              <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--text-subtle)' }}>
                请点击左侧任意历史业务单据查看详情（不提供编辑或作废旧单）
              </div>
            ) : (
              <Tabs
                items={[
                  {
                    key: 'detail',
                    label: '历史单据',
                    children: (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <Descriptions size="small" column={2} bordered>
                          <Descriptions.Item label="单据类型">{LEGACY_KIND_LABELS[selectedDoc.kind] ?? selectedDoc.kind}</Descriptions.Item>
                          <Descriptions.Item label="来源批次">{selectedDoc.source}</Descriptions.Item>
                          <Descriptions.Item label="原单号">{selectedDoc.originalNo}</Descriptions.Item>
                          <Descriptions.Item label="原业务日">{selectedDoc.businessDate}</Descriptions.Item>
                          <Descriptions.Item label="往来方">{selectedDoc.partyName || '—'}</Descriptions.Item>
                          <Descriptions.Item label="原单金额">
                            {selectedDoc.amount !== null ? `¥${selectedDoc.amount}` : '—'}
                          </Descriptions.Item>
                          {isLegacyAdminDoc(selectedDoc) && (
                            <>
                              <Descriptions.Item label="当前未结/未收">
                                {selectedDoc.outstanding !== null ? `¥${selectedDoc.outstanding}` : '—'}
                              </Descriptions.Item>
                              <Descriptions.Item label="原单据状态">
                                {selectedDoc.originalStatus || '—'}
                              </Descriptions.Item>
                            </>
                          )}
                        </Descriptions>

                        {selectedDoc.kind === 'sale' && (
                          <Alert
                            type="info"
                            showIcon
                            title="历史毛利不可用"
                            description="系统不为历史旧销售单推定或虚构成本与毛利；未核实单位/数量的行保留原文展示且不参与自动换算。"
                          />
                        )}

                        {copyResult && (
                          <Alert
                            type="warning"
                            showIcon
                            title="复制生成新草稿时存在未映射或停用提示"
                            description={
                              <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                {copyResult.issues.map((m, i) => <div key={i}>• {m}</div>)}
                                {copyResult.lines.flatMap(l => l.issues).map((m, i) => <div key={`l-${i}`}>• 行提示：{m}</div>)}
                                <Space>
                                  <Button size="small" type="primary" onClick={() => onCopyLegacyDraft?.(copyResult)}>
                                    仍载入新草稿并手动补齐
                                  </Button>
                                  <Button size="small" onClick={() => setCopyResult(null)}>暂不复制</Button>
                                </Space>
                              </div>
                            }
                          />
                        )}

                        <div className="table-container" style={{ overflowX: 'auto' }}>
                          <table className="table" style={{ width: '100%' }}>
                            <thead>
                              <tr>
                                <th>商品与原规格</th>
                                <th>数量原文与换算</th>
                                <th className="text-right">单价 / 金额</th>
                                {isAdmin && <th>已退与操作</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {selectedDoc.lines.map((line: LegacyLineAny) => {
                                const adminLine = isLegacyAdminLine(line) ? line : null;
                                const canRet = canStartLegacyIndependentReturn(selectedDoc, line);
                                const isTargetLine = Boolean(initialLineId && line.id === initialLineId);
                                const canReviewLine = selectedDoc.kind === 'sale' || selectedDoc.kind === 'purchase';
                                return (
                                  <tr
                                    key={line.id}
                                    style={isTargetLine ? { background: '#fef9c3', outline: '2px solid #eab308' } : undefined}
                                  >
                                    <td>
                                      <div style={{ fontWeight: 600 }}>
                                        {line.productName}
                                        {isTargetLine && <Tag color="gold" style={{ marginLeft: 6 }}>定位行</Tag>}
                                      </div>
                                      <small style={{ color: 'var(--text-muted)' }}>
                                        {[line.specification || '—', line.unitName || '—', line.warehouseId ? `仓:${whName(line.warehouseId)}` : ''].filter(Boolean).join(' · ')}
                                      </small>
                                    </td>
                                    <td>
                                      <div>
                                        <strong className="tabular-nums">{line.quantityText}</strong>
                                      </div>
                                      <Tag color={line.quantityBase !== null && (!adminLine || adminLine.verified) ? 'green' : 'gold'} style={{ marginTop: '2px' }}>
                                        {formatLegacyLineConversion(line)}
                                      </Tag>
                                    </td>
                                    <td className="text-right tabular-nums">
                                      <div>{line.unitPrice !== null ? `¥${line.unitPrice.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '.00').replace(/\.(\d)$/, '.$10')}` : '—'}</div>
                                      <small>{line.amount !== null ? `¥${line.amount}` : '—'}</small>
                                    </td>
                                    {isAdmin && adminLine && (
                                      <td>
                                        <div style={{ fontSize: '11px' }}>
                                          已退 {adminLine.returnedQuantityBase} (¥{adminLine.returnedAmount})
                                          {adminLine.returnState ? (
                                            <span> · 可退 {adminLine.returnState.returnableQuantityBase} (¥{adminLine.returnState.returnableAmount})</span>
                                          ) : adminLine.verified && selectedDoc.kind === 'sale' ? (
                                            <span style={{ color: 'var(--text-muted)' }}> · 不可发起独立退货</span>
                                          ) : null}
                                        </div>
                                        <Space size={4} style={{ marginTop: '3px' }}>
                                          {canReviewLine && (
                                            <Button size="small" onClick={() => openReviewModal(adminLine)}>核实调整</Button>
                                          )}
                                          {canRet && onStartLegacyReturn && selectedDoc.customerId && adminLine.returnState && (
                                            <Button
                                              size="small"
                                              danger
                                              icon={<RollbackOutlined />}
                                              onClick={() =>
                                                onStartLegacyReturn({
                                                  customerId: selectedDoc.customerId!,
                                                  legacyDocumentId: selectedDoc.id,
                                                  legacyLineId: adminLine.id,
                                                  productName: adminLine.productName,
                                                  maxBase: getRemainingReturnableBase(adminLine),
                                                  expectedVersion: adminLine.returnState!.expectedVersion,
                                                  unitName: adminLine.unitName,
                                                  unitPrice: adminLine.unitPrice,
                                                })
                                              }
                                            >
                                              退货
                                            </Button>
                                          )}
                                        </Space>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Bottom Action Buttons (Strictly no Edit / Void!) */}
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', paddingTop: '6px' }}>
                          {isAdmin && (selectedDoc.kind === 'sale' || selectedDoc.kind === 'purchase') && (
                            <Button icon={<CopyOutlined />} loading={copying} onClick={() => void handleCopy()}>
                              复制草稿
                            </Button>
                          )}
                          {selectedDoc.kind === 'sale' && (
                            <Button icon={<PrinterOutlined />} onClick={() => setPrintDocId(selectedDoc.id)}>
                              打印预览
                            </Button>
                          )}
                          {isAdmin &&
                            isLegacyAdminDoc(selectedDoc) &&
                            selectedDoc.customerId &&
                            selectedDoc.openingItemId &&
                            onNavigateToCustomerFinance && (
                              <Button
                                type="primary"
                                icon={<DollarOutlined />}
                                onClick={() => onNavigateToCustomerFinance(selectedDoc.customerId!)}
                              >
                                前往收款 / 核销
                              </Button>
                            )}
                        </div>
                      </div>
                    ),
                  },
                  ...(isLegacyAdminDoc(selectedDoc)
                    ? [
                        {
                          key: 'history',
                          label: `操作与关联记录 (${selectedDoc.allocations.length + selectedDoc.returns.length + selectedDoc.links.length})`,
                          children: (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}>
                              <div>
                                <strong>核销分配轨迹：</strong>
                                {selectedDoc.allocations.length === 0 ? (
                                  <span style={{ color: 'var(--text-muted)' }}>暂无核销记录</span>
                                ) : (
                                  selectedDoc.allocations.map(a => (
                                    <div key={a.id}>
                                      {formatShanghaiInstant(a.recordedAt)} · {a.kind === 'allocate' ? '核销' : '释放'} ¥{a.amount}
                                    </div>
                                  ))
                                )}
                              </div>
                              <div>
                                <strong>关联退货：</strong>
                                {selectedDoc.returns.length === 0 ? (
                                  <span style={{ color: 'var(--text-muted)' }}>暂无旧单退货</span>
                                ) : (
                                  selectedDoc.returns.map(r => (
                                    <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                      <span>退货 #{r.id.slice(0, 8)} · 基础量 {r.quantityBase} · 退回金额 ¥{r.amount}</span>
                                      {onOpenIndependentReturn && (
                                        <Button size="small" type="link" onClick={() => onOpenIndependentReturn(r.id)}>
                                          查看 / 返库处置
                                        </Button>
                                      )}
                                    </div>
                                  ))
                                )}
                              </div>
                              <div>
                                <strong>互关联单据：</strong>
                                {selectedDoc.links.length === 0 ? (
                                  <span style={{ color: 'var(--text-muted)' }}>暂无</span>
                                ) : (
                                  <Space wrap size={6}>
                                    {selectedDoc.links.map(lk => (
                                      <span key={lk.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                        <Button size="small" type="link" style={{ paddingInline: 2 }} onClick={() => void openDocument(lk.id)}>
                                          {lk.originalNo} ({LEGACY_KIND_LABELS[lk.kind]})
                                        </Button>
                                        <Tag color={lk.verified ? 'green' : 'gold'}>
                                          {lk.verified ? '已核实关联' : '候选关联 (待核实)'}
                                        </Tag>
                                      </span>
                                    ))}
                                  </Space>
                                )}
                              </div>
                              {selectedDoc.evidence && (
                                <div>
                                  <strong>原始导入凭证摘录：</strong>
                                  <pre style={{ background: '#f8fafc', padding: '8px', borderRadius: '4px', overflowX: 'auto' }}>
                                    {selectedDoc.evidence}
                                  </pre>
                                </div>
                              )}
                            </div>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </Card>
        </div>

        {/* Review Line Modal */}
        <Modal
          open={Boolean(reviewTarget)}
          title={reviewTarget ? `核实历史明细 · ${reviewTarget.productName}` : ''}
          onCancel={() => setReviewTarget(null)}
          okText="提交核实记录"
          confirmLoading={revSaving}
          onOk={() => void handleSubmitReview()}
        >
          {reviewTarget && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {revError && <Alert type="error" showIcon title={revError} />}
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                数量原文：<strong>{reviewTarget.quantityText}</strong> · 基础总量：{reviewTarget.quantityBase ?? '未转换'}
              </div>
              <Checkbox checked={revVerified} onChange={e => setRevVerified(e.target.checked)}>
                标记为已核实（允许自动参考报价、复制映射与独立退货）
              </Checkbox>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>历史已退数量 (基础单位)</label>
                  <Input value={revRetQty} onChange={e => setRevRetQty(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>历史已退金额 (元)</label>
                  <Input value={revRetAmount} onChange={e => setRevRetAmount(e.target.value)} />
                </div>
              </div>
              <div>
                <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>核实原因 / 依据 *</label>
                <Input value={revReason} onChange={e => setRevReason(e.target.value)} placeholder="如 核对纸质原单并登记历史已退货数量" />
              </div>
            </div>
          )}
        </Modal>

        <LegacyPrintPreview legacyDocumentId={printDocId} onClose={() => setPrintDocId(null)} />
      </div>
    </ConfigProvider>
  );
}
