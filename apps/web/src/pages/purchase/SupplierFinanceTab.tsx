import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, Descriptions, Input, Modal, Select, Space, Tabs, Tag } from 'antd';
import { PrinterOutlined, ReloadOutlined } from '@ant-design/icons';
import { formatMoney, parseMoney } from '@huoyoupu/money';
import type {
  Supplier,
  SupplierAllocation,
  SupplierEntry,
  SupplierLedger,
  SupplierOpeningItem,
  SupplierStatement,
  SupplierTarget,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { formatShanghaiDateTime, getCurrentShanghaiDateTime } from '../inventory/inventoryLogic.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';
import { normalizeMoneyInput } from '../sales/components/moneyInput.js';

interface Props {
  initialSupplierId?: string;
  refreshToken?: number;
  onFinanceChanged?: () => void;
}

const ENTRY_KIND_LABELS: Record<SupplierEntry['kind'], string> = {
  opening: '期初应付/预付',
  purchase: '采购入库',
  return: '采购退货',
  payment: '付款 / 预付',
  refund: '收到退款',
  reversal: '资金冲正',
};

function formatEntryRef(e: SupplierEntry): string {
  const parts: string[] = [e.businessDate, ENTRY_KIND_LABELS[e.kind] ?? e.kind];
  if (e.documentId) parts.push(`单:${e.documentId.slice(0, 8)}`);
  if (e.legacyDocumentId) parts.push(`旧:${e.legacyDocumentId.slice(0, 8)}`);
  if (e.note) parts.push(e.note);
  return parts.join(' · ');
}

export function SupplierFinanceTab({ initialSupplierId, refreshToken, onFinanceChanged }: Props) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState(initialSupplierId || '');
  const [ledger, setLedger] = useState<SupplierLedger | null>(null);
  const [unpaidLedger, setUnpaidLedger] = useState<SupplierLedger | null>(null);
  const [statements, setStatements] = useState<SupplierStatement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Payment / Prepayment modal
  const [payOpen, setPayOpen] = useState(false);
  const [payMode, setPayMode] = useState<'auto' | 'prepayment' | 'targets'>('auto');
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payTargets, setPayTargets] = useState<Record<string, string>>({});
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');

  // Apply balance (offset) modal
  const [applyOpen, setApplyOpen] = useState(false);
  const [applySourceId, setApplySourceId] = useState('');
  const [applyTargets, setApplyTargets] = useState<Record<string, string>>({});
  const [applySubmitting, setApplySubmitting] = useState(false);
  const [applyError, setApplyError] = useState('');

  // Refund modal
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [refundError, setRefundError] = useState('');

  // Reverse modal
  const [reverseTarget, setReverseTarget] = useState<SupplierEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseSubmitting, setReverseSubmitting] = useState(false);

  // Opening items modal
  const [openingOpen, setOpeningOpen] = useState(false);
  const [openAmount, setOpenAmount] = useState('');
  const [openReason, setOpenReason] = useState('');
  const [openItems, setOpenItems] = useState<SupplierOpeningItem[]>([
    { businessDate: getCurrentShanghaiDateTime().date, amount: '', reason: '' },
  ]);
  const [openSubmitting, setOpenSubmitting] = useState(false);
  const [openError, setOpenError] = useState('');

  // Statement snapshot & race-guard refs
  const [statementMonth, setStatementMonth] = useState(() => getCurrentShanghaiDateTime().date.slice(0, 7));
  const [creatingStmt, setCreatingStmt] = useState(false);
  const [printStmt, setPrintStmt] = useState<SupplierStatement | null>(null);
  const scopeRef = useRef<{ gen: number; supplierId: string }>({ gen: 0, supplierId: '' });

  useEffect(() => {
    api.listAllSuppliers({ limit: 100 }).then(all => {
      setSuppliers(all);
      if (!supplierId && all[0]) setSupplierId(all[0].id);
    }).catch(e => setError(e instanceof Error ? e.message : '加载供应商列表失败'));
    if (supplierId) void refreshAll();
  }, [refreshToken]);

  useEffect(() => {
    if (!initialSupplierId) return;
    setSupplierId(initialSupplierId);
    if (!suppliers.some(s => s.id === initialSupplierId)) {
      api.getSupplier(initialSupplierId)
        .then(s => setSuppliers(prev => (prev.some(x => x.id === s.id) ? prev : [...prev, s])))
        .catch(() => {});
    }
  }, [initialSupplierId]);

  useEffect(() => {
    // Strictly clear previous supplier ledger & modal states on switch to prevent cross-supplier leakage
    setLedger(null);
    setUnpaidLedger(null);
    setStatements([]);
    setPayOpen(false);
    setApplyOpen(false);
    setRefundOpen(false);
    setOpeningOpen(false);
    setReverseTarget(null);
    setPayTargets({});
    setApplyTargets({});
    setApplySourceId('');
    setPayError('');
    setApplyError('');
    setRefundError('');
    setOpenError('');
    setError('');
    setSuccessMsg('');

    if (supplierId) void refreshAll(supplierId);
  }, [supplierId]);

  const refreshAll = async (targetSupId = supplierId) => {
    if (!targetSupId) return;
    const gen = ++scopeRef.current.gen;
    scopeRef.current.supplierId = targetSupId;
    setLoading(true);
    setError('');
    try {
      const [full, unpaid, stmts] = await Promise.all([
        api.getSupplierLedger(targetSupId),
        api.getSupplierUnpaid(targetSupId),
        api.listSupplierStatements(targetSupId),
      ]);
      if (scopeRef.current.gen !== gen || scopeRef.current.supplierId !== targetSupId) return;
      setLedger(full);
      setUnpaidLedger(unpaid);
      setStatements(stmts.items);
    } catch (e) {
      if (scopeRef.current.gen !== gen || scopeRef.current.supplierId !== targetSupId) return;
      setLedger(null);
      setUnpaidLedger(null);
      setStatements([]);
      setError(e instanceof Error ? e.message : '加载供应商账务失败');
    } finally {
      if (scopeRef.current.gen === gen && scopeRef.current.supplierId === targetSupId) {
        setLoading(false);
      }
    }
  };

  const ensureCurrentSupplierLedger = (): boolean => {
    return Boolean(ledger && ledger.balance.supplierId === supplierId);
  };

  const handlePaySubmit = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger) {
      setPayError('供应商账本正在切换或未就绪，请稍候');
      return;
    }
    setPayError('');
    const norm = normalizeMoneyInput(payAmount);
    if (norm.error || parseMoney(norm.value) <= 0n) {
      setPayError('请填写大于 0 的付款金额');
      return;
    }
    const targets: SupplierTarget[] = [];
    if (payMode === 'targets') {
      let sumCents = 0n;
      for (const [targetId, raw] of Object.entries(payTargets)) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const tNorm = normalizeMoneyInput(trimmed);
        if (tNorm.error || parseMoney(tNorm.value) <= 0n) {
          setPayError('指定单据分配金额无效');
          return;
        }
        sumCents += parseMoney(tNorm.value);
        targets.push({ targetId, amount: tNorm.value });
      }
      if (targets.length === 0 || sumCents !== parseMoney(norm.value)) {
        setPayError('定向付款各单分配之和必须等于实付总额');
        return;
      }
    }
    setPaySubmitting(true);
    try {
      const sh = getCurrentShanghaiDateTime();
      await api.recordSupplierPayment(supplierId, {
        expectedVersion: ledger.balance.version,
        amount: norm.value,
        effectiveAt: formatShanghaiDateTime(sh.date, sh.time),
        note: payNote.trim() || undefined,
        ...(payMode === 'prepayment' ? { prepayment: true } : {}),
        ...(payMode === 'targets' ? { targets } : {}),
      });
      setPayOpen(false);
      setPayAmount('');
      setPayNote('');
      setPayTargets({});
      setSuccessMsg(payMode === 'prepayment' ? '已登记供应商预付款' : '已登记供应商付款');
      await refreshAll();
      onFinanceChanged?.();
    } catch (e) {
      setPayError(e instanceof Error ? e.message : '登记付款失败');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleApplySubmit = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger) {
      setApplyError('供应商账本正在切换或未就绪，请稍候');
      return;
    }
    setApplyError('');
    const targets: SupplierTarget[] = [];
    for (const [targetId, raw] of Object.entries(applyTargets)) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const tNorm = normalizeMoneyInput(trimmed);
      if (tNorm.error || parseMoney(tNorm.value) <= 0n) {
        setApplyError('抵扣金额须为大于 0 的合法金额');
        return;
      }
      targets.push({ targetId, amount: tNorm.value });
    }
    if (targets.length === 0) {
      setApplyError('请至少填写一笔待核销应付金额');
      return;
    }
    setApplySubmitting(true);
    try {
      await api.applySupplierBalance(supplierId, {
        expectedVersion: ledger.balance.version,
        targets,
        ...(applySourceId ? { sourceId: applySourceId } : {}),
      });
      setApplyOpen(false);
      setApplyTargets({});
      setApplySourceId('');
      setSuccessMsg('已使用可用余额抵扣应付');
      await refreshAll();
      onFinanceChanged?.();
    } catch (e) {
      setApplyError(e instanceof Error ? e.message : '余额抵扣失败');
    } finally {
      setApplySubmitting(false);
    }
  };

  const handleRefundSubmit = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger) {
      setRefundError('供应商账本正在切换或未就绪，请稍候');
      return;
    }
    setRefundError('');
    const norm = normalizeMoneyInput(refundAmount);
    if (norm.error || parseMoney(norm.value) <= 0n) {
      setRefundError('请填写大于 0 的退款金额');
      return;
    }
    setRefundSubmitting(true);
    try {
      const sh = getCurrentShanghaiDateTime();
      await api.recordSupplierRefund(supplierId, {
        expectedVersion: ledger.balance.version,
        amount: norm.value,
        effectiveAt: formatShanghaiDateTime(sh.date, sh.time),
        note: refundNote.trim() || undefined,
      });
      setRefundOpen(false);
      setRefundAmount('');
      setRefundNote('');
      setSuccessMsg('已登记收到供应商退款');
      await refreshAll();
      onFinanceChanged?.();
    } catch (e) {
      setRefundError(e instanceof Error ? e.message : '登记退款失败');
    } finally {
      setRefundSubmitting(false);
    }
  };

  const handleReverseSubmit = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger || !reverseTarget || !reverseReason.trim()) return;
    setReverseSubmitting(true);
    setError('');
    try {
      await api.reverseSupplierCash(supplierId, reverseTarget.id, {
        expectedVersion: ledger.balance.version,
        reason: reverseReason.trim(),
      });
      setReverseTarget(null);
      setReverseReason('');
      setSuccessMsg('已冲正该笔资金记录');
      await refreshAll();
      onFinanceChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '冲正失败');
    } finally {
      setReverseSubmitting(false);
    }
  };

  const handleOpeningSubmit = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger) {
      setOpenError('供应商账本正在切换或未就绪，请稍候');
      return;
    }
    setOpenError('');
    if (!openReason.trim()) {
      setOpenError('请填写期初核对原因');
      return;
    }
    const items = openItems.map(it => ({
      businessDate: it.businessDate,
      amount: it.amount.trim(),
      reason: it.reason.trim(),
      ...(it.legacyDocumentId?.trim() ? { legacyDocumentId: it.legacyDocumentId.trim() } : {}),
    }));
    const netNum = openAmount.trim();
    if (!/^-?(0|[1-9]\d*)\.\d{2}$/.test(netNum) || items.some(it => !/^-?(0|[1-9]\d*)\.\d{2}$/.test(it.amount) || !it.reason)) {
      setOpenError('净额与分项金额须为两位小数（负数为预付），且分项原因不能为空');
      return;
    }
    setOpenSubmitting(true);
    try {
      const sh = getCurrentShanghaiDateTime();
      await api.recordSupplierOpening(supplierId, {
        expectedVersion: ledger.balance.version,
        amount: netNum,
        effectiveAt: formatShanghaiDateTime(sh.date, sh.time),
        reason: openReason.trim(),
        items,
      });
      setOpeningOpen(false);
      setSuccessMsg('已登记供应商期初分项余额');
      await refreshAll();
      onFinanceChanged?.();
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : '登记期初失败');
    } finally {
      setOpenSubmitting(false);
    }
  };

  const handleCreateStatement = async () => {
    if (!ensureCurrentSupplierLedger() || !ledger || !statementMonth) return;
    setCreatingStmt(true);
    setError('');
    try {
      const created = await api.createSupplierStatement(supplierId, {
        month: statementMonth,
        expectedVersion: ledger.balance.version,
      });
      setSuccessMsg(`已生成 ${created.month} 月结对账单 (v${created.version})`);
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成月结对账单失败');
    } finally {
      setCreatingStmt(false);
    }
  };

  const reversedIds = new Set(ledger?.entries.flatMap(e => (e.reversesId ? [e.reversesId] : [])) ?? []);
  const creditSources = ledger?.entries.filter(e => e.amount.startsWith('-') && parseMoney(e.remaining) > 0n) ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <Card size="small">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600 }}>选择供应商：</span>
            <Select
              aria-label="对账供应商"
              style={{ width: '260px' }}
              showSearch={{ optionFilterProp: 'label' }}
              value={supplierId || undefined}
              onChange={setSupplierId}
              options={suppliers.map(s => ({ value: s.id, label: `${s.name} (${s.code})${s.active ? '' : ' [停用]'}` }))}
            />
            <Button icon={<ReloadOutlined />} onClick={() => void refreshAll()} loading={loading}>刷新</Button>
          </div>
          {ledger && (
            <Space wrap>
              <Button onClick={() => setOpeningOpen(true)}>期初分项</Button>
              <Button type="primary" onClick={() => { setPayMode('auto'); setPayError(''); setPayOpen(true); }}>付款 / 预付</Button>
              <Button disabled={parseMoney(ledger.balance.available) <= 0n || parseMoney(ledger.balance.unpaid) <= 0n} onClick={() => { setApplyError(''); setApplyOpen(true); }}>
                预付抵扣
              </Button>
              <Button disabled={parseMoney(ledger.balance.refundable) <= 0n} onClick={() => { setRefundError(''); setRefundOpen(true); }}>
                收到退款
              </Button>
            </Space>
          )}
        </div>

        {ledger && (
          <div className="purchase-balance-grid">
            <div>
              <span>净往来（正应付 / 负预付）</span>
              <strong className="tabular-nums" style={{ color: ledger.balance.net.startsWith('-') ? 'var(--success)' : 'var(--danger)' }}>
                ¥{ledger.balance.net}
              </strong>
            </div>
            <div>
              <span>未付应付合计</span>
              <strong className="tabular-nums">¥{ledger.balance.unpaid}</strong>
            </div>
            <div>
              <span>可用预付 / 退货余额</span>
              <strong className="tabular-nums" style={{ color: 'var(--accent)' }}>¥{ledger.balance.available}</strong>
            </div>
            <div>
              <span>可退现金上限</span>
              <strong className="tabular-nums">¥{ledger.balance.refundable}</strong>
            </div>
          </div>
        )}
      </Card>

      {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}
      {successMsg && <Alert type="success" showIcon title={successMsg} closable onClose={() => setSuccessMsg('')} />}

      {ledger && (
        <Tabs
          items={[
            {
              key: 'unpaid',
              label: `待付未结项 (${unpaidLedger?.entries.length ?? 0})`,
              children: (
                <div className="table-container" style={{ overflowX: 'auto' }}>
                  <table className="table" style={{ width: '100%' }}>
                    <thead>
                      <tr>
                        <th>业务日期</th>
                        <th>类型</th>
                        <th>备注</th>
                        <th className="text-right">原金额</th>
                        <th className="text-right">当前未付</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!unpaidLedger?.entries.length ? (
                        <tr><td colSpan={5} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-subtle)' }}>暂无未付项</td></tr>
                      ) : (
                        unpaidLedger.entries.map(e => (
                          <tr key={e.id}>
                            <td>{e.businessDate}</td>
                            <td><Tag>{ENTRY_KIND_LABELS[e.kind]}</Tag></td>
                            <td>{e.note || '—'}</td>
                            <td className="text-right tabular-nums">¥{e.amount}</td>
                            <td className="text-right tabular-nums"><strong>¥{e.remaining}</strong></td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ),
            },
            {
              key: 'ledger',
              label: `往来流水与核销轨迹 (${ledger.entries.length})`,
              children: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="table-container" style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ width: '100%' }}>
                      <thead>
                        <tr>
                          <th>业务日期</th>
                          <th>生效时间</th>
                          <th>类型</th>
                          <th>备注</th>
                          <th className="text-right">发生额</th>
                          <th className="text-right">未分配 / 未结</th>
                          <th className="text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ledger.entries.map(e => {
                          const canReverse = ['payment', 'refund'].includes(e.kind) && !reversedIds.has(e.id);
                          return (
                            <tr key={e.id}>
                              <td>{e.businessDate}</td>
                              <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(e.effectiveAt)}</td>
                              <td>
                                <Tag color={e.kind === 'reversal' ? 'red' : e.kind === 'payment' ? 'blue' : 'default'}>
                                  {ENTRY_KIND_LABELS[e.kind]}
                                </Tag>
                                {reversedIds.has(e.id) && <Tag color="default">已冲正</Tag>}
                              </td>
                              <td>
                                <div>{e.note || '—'}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                  {e.documentId && `单据#${e.documentId.slice(0, 8)} `}
                                  {e.legacyDocumentId && `旧单#${e.legacyDocumentId.slice(0, 8)} `}
                                  {e.reversesId && `冲正#${e.reversesId.slice(0, 8)}`}
                                </div>
                              </td>
                              <td className="text-right tabular-nums"><strong>¥{e.amount}</strong></td>
                              <td className="text-right tabular-nums">¥{e.remaining}</td>
                              <td className="text-right">
                                {canReverse && (
                                  <Button size="small" danger onClick={() => { setReverseTarget(e); setReverseReason(''); }}>
                                    冲正
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {ledger.allocations.length > 0 && (
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                        核销与释放分配明细 ({ledger.allocations.length})
                      </div>
                      <div className="table-container" style={{ overflowX: 'auto' }}>
                        <table className="table" style={{ width: '100%' }}>
                          <thead>
                            <tr>
                              <th>生效时间</th>
                              <th>资金来源分录</th>
                              <th>核销目标应付分录</th>
                              <th className="text-right">金额</th>
                              <th>类型 / 释放</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ledger.allocations.map((a: SupplierAllocation) => {
                              const src = ledger.entries.find(x => x.id === a.sourceId);
                              const tgt = ledger.entries.find(x => x.id === a.targetId);
                              const relAlloc = a.releasesId ? ledger.allocations.find(x => x.id === a.releasesId) : undefined;
                              return (
                                <tr key={a.id}>
                                  <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(a.effectiveAt)}</td>
                                  <td style={{ fontSize: '12px' }}>{src ? formatEntryRef(src) : `#${a.sourceId.slice(0, 8)}`}</td>
                                  <td style={{ fontSize: '12px' }}>{tgt ? formatEntryRef(tgt) : `#${a.targetId.slice(0, 8)}`}</td>
                                  <td className="text-right tabular-nums">¥{a.amount}</td>
                                  <td>
                                    {a.releasesId ? (
                                      <Tag color="orange">
                                        释放 #{a.releasesId.slice(0, 8)}
                                        {relAlloc ? ` (原¥${relAlloc.amount})` : ''}
                                      </Tag>
                                    ) : (
                                      <Tag color="green">核销</Tag>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'statements',
              label: `月结对账单 (${statements.length})`,
              children: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <Input
                      type="month"
                      aria-label="对账月份"
                      style={{ width: '180px' }}
                      value={statementMonth}
                      onChange={e => setStatementMonth(e.target.value)}
                    />
                    <Button type="primary" loading={creatingStmt} onClick={() => void handleCreateStatement()}>
                      生成月结快照
                    </Button>
                  </div>
                  <div className="table-container" style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ width: '100%' }}>
                      <thead>
                        <tr>
                          <th>月份</th>
                          <th>版本</th>
                          <th className="text-right">期初</th>
                          <th className="text-right">本期采购</th>
                          <th className="text-right">本期退货</th>
                          <th className="text-right">本期实付</th>
                          <th className="text-right">本期实退</th>
                          <th className="text-right">本期调整</th>
                          <th className="text-right">期末净额</th>
                          <th className="text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statements.length === 0 ? (
                          <tr><td colSpan={10} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-subtle)' }}>暂无月结对账单</td></tr>
                        ) : (
                          statements.map(s => (
                            <tr key={s.id}>
                              <td><strong>{s.month}</strong></td>
                              <td>v{s.version}</td>
                              <td className="text-right tabular-nums">¥{s.opening}</td>
                              <td className="text-right tabular-nums">¥{s.purchases}</td>
                              <td className="text-right tabular-nums">¥{s.returns}</td>
                              <td className="text-right tabular-nums">¥{s.payments}</td>
                              <td className="text-right tabular-nums">¥{s.refunds}</td>
                              <td className="text-right tabular-nums">¥{s.adjustments}</td>
                              <td className="text-right tabular-nums"><strong>¥{s.closing}</strong></td>
                              <td className="text-right">
                                <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintStmt(s)}>
                                  对账打印
                                </Button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ),
            },
          ]}
        />
      )}

      {/* Payment / Prepayment Modal */}
      <Modal
        open={payOpen}
        width={640}
        title="登记供应商付款 / 预付款"
        onCancel={() => setPayOpen(false)}
        okText="确认付款"
        confirmLoading={paySubmitting}
        onOk={() => void handlePaySubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {payError && <Alert type="error" showIcon title={payError} />}
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>付款方式</label>
            <Select
              style={{ width: '100%' }}
              value={payMode}
              onChange={v => setPayMode(v)}
              options={[
                { value: 'auto', label: '普通付款（自动按最早未付单据核销，超额部分转为可用余额）' },
                { value: 'prepayment', label: '独立预付款（暂不核销，留作后续抵扣）' },
                { value: 'targets', label: '定向付款（指定核销下方未付单据）' },
              ]}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>实付金额 (元) *</label>
              <Input inputMode="decimal" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>备注</label>
              <Input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="打款说明（选填）" />
            </div>
          </div>
          {payMode === 'targets' && unpaidLedger && (
            <div style={{ border: '1px solid var(--border-default)', borderRadius: '6px', padding: '8px', maxHeight: '220px', overflowY: 'auto' }}>
              {unpaidLedger.entries.map(e => (
                <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--border-light)', gap: '8px' }}>
                  <span style={{ fontSize: '12px' }}>{formatEntryRef(e)} · 未付 ¥{e.remaining}</span>
                  <Input
                    size="small"
                    style={{ width: '110px', flexShrink: 0 }}
                    placeholder="分配金额"
                    value={payTargets[e.id] ?? ''}
                    onChange={ev => setPayTargets(prev => ({ ...prev, [e.id]: ev.target.value }))}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Apply Balance Modal */}
      <Modal
        open={applyOpen}
        width={640}
        title="使用供应商可用预付/退货余额抵扣应付"
        onCancel={() => setApplyOpen(false)}
        okText="确认抵扣"
        confirmLoading={applySubmitting}
        onOk={() => void handleApplySubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {applyError && <Alert type="error" showIcon title={applyError} />}
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>指定余额来源（可选）</label>
            <Select
              allowClear
              style={{ width: '100%' }}
              placeholder="自动使用可用预付/退货余额"
              value={applySourceId || undefined}
              onChange={v => setApplySourceId(v || '')}
              options={creditSources.map(s => ({ value: s.id, label: `${s.businessDate} ${ENTRY_KIND_LABELS[s.kind]} · 可用 ¥${s.remaining}` }))}
            />
          </div>
          {unpaidLedger?.entries.map(e => (
            <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--border-light)', gap: '8px' }}>
              <span style={{ fontSize: '12px' }}>{formatEntryRef(e)} · 未付 ¥{e.remaining}</span>
              <Input
                size="small"
                style={{ width: '110px', flexShrink: 0 }}
                placeholder="抵扣金额"
                value={applyTargets[e.id] ?? ''}
                onChange={ev => setApplyTargets(prev => ({ ...prev, [e.id]: ev.target.value }))}
              />
            </div>
          ))}
        </div>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={refundOpen}
        title="登记收到供应商退款"
        onCancel={() => setRefundOpen(false)}
        okText="确认收款"
        confirmLoading={refundSubmitting}
        onOk={() => void handleRefundSubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {refundError && <Alert type="error" showIcon title={refundError} />}
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>实际收到退款金额 (元，上限 ¥{ledger?.balance.refundable}) *</label>
            <Input inputMode="decimal" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} placeholder="0.00" />
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>备注</label>
            <Input value={refundNote} onChange={e => setRefundNote(e.target.value)} placeholder="退款方式或说明" />
          </div>
        </div>
      </Modal>

      {/* Reverse Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        title="冲正供应商资金流水"
        onCancel={() => setReverseTarget(null)}
        okText="确认冲正"
        okButtonProps={{ danger: true, disabled: !reverseReason.trim() }}
        confirmLoading={reverseSubmitting}
        onOk={() => void handleReverseSubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <p style={{ fontSize: '13px' }}>
            将冲正 {reverseTarget?.businessDate} {reverseTarget ? ENTRY_KIND_LABELS[reverseTarget.kind] : ''} ¥{reverseTarget?.amount} 并释放相应核销。
          </p>
          <Input value={reverseReason} onChange={e => setReverseReason(e.target.value)} placeholder="请填写冲正原因 *" />
        </div>
      </Modal>

      {/* Opening Items Modal */}
      <Modal
        open={openingOpen}
        width={700}
        title="登记供应商期初应付 / 预付分项"
        onCancel={() => setOpeningOpen(false)}
        okText="确认登记"
        confirmLoading={openSubmitting}
        onOk={() => void handleOpeningSubmit()}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {openError && <Alert type="error" showIcon title={openError} />}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>核准期初净额 (正应付/负预付) *</label>
              <Input value={openAmount} onChange={e => setOpenAmount(e.target.value)} placeholder="如 300.00 或 -100.00" />
            </div>
            <div>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>整体说明 *</label>
              <Input value={openReason} onChange={e => setOpenReason(e.target.value)} placeholder="切换期初对账核定" />
            </div>
          </div>
          {openItems.map((it, idx) => (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '140px 120px 1fr 1fr', gap: '8px' }}>
              <Input type="date" value={it.businessDate} onChange={e => setOpenItems(prev => prev.map((x, i) => (i === idx ? { ...x, businessDate: e.target.value } : x)))} />
              <Input placeholder="金额 100.00" value={it.amount} onChange={e => setOpenItems(prev => prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))} />
              <Input placeholder="核对依据 *" value={it.reason} onChange={e => setOpenItems(prev => prev.map((x, i) => (i === idx ? { ...x, reason: e.target.value } : x)))} />
              <Input placeholder="关联旧采购ID(选填)" value={it.legacyDocumentId ?? ''} onChange={e => setOpenItems(prev => prev.map((x, i) => (i === idx ? { ...x, legacyDocumentId: e.target.value } : x)))} />
            </div>
          ))}
          <Button size="small" onClick={() => setOpenItems(prev => [...prev, { businessDate: getCurrentShanghaiDateTime().date, amount: '', reason: '' }])}>
            + 增加分项
          </Button>
        </div>
      </Modal>

      {/* Printable Monthly Statement Modal */}
      <Modal
        open={Boolean(printStmt)}
        width={820}
        title={printStmt ? `供应商月结对账单 · ${printStmt.supplier.name} (${printStmt.month} v${printStmt.version})` : ''}
        onCancel={() => setPrintStmt(null)}
        footer={[
          <Button key="close" onClick={() => setPrintStmt(null)}>关闭</Button>,
          <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={() => window.print()}>打印对账单</Button>,
        ]}
      >
        {printStmt && (
          <div className="purchase-print-sheet">
            <Descriptions size="small" column={3} bordered>
              <Descriptions.Item label="供应商">{printStmt.supplier.name} ({printStmt.supplier.code})</Descriptions.Item>
              <Descriptions.Item label="月份">{printStmt.month} (v{printStmt.version})</Descriptions.Item>
              <Descriptions.Item label="生成时间">{formatShanghaiInstant(printStmt.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="期初净额">¥{printStmt.opening}</Descriptions.Item>
              <Descriptions.Item label="本期采购">¥{printStmt.purchases}</Descriptions.Item>
              <Descriptions.Item label="本期退货">¥{printStmt.returns}</Descriptions.Item>
              <Descriptions.Item label="本期实付">¥{printStmt.payments}</Descriptions.Item>
              <Descriptions.Item label="本期实退">¥{printStmt.refunds}</Descriptions.Item>
              <Descriptions.Item label="本期调整">¥{printStmt.adjustments}</Descriptions.Item>
              <Descriptions.Item label="期末净额" span={3}><strong>¥{printStmt.closing}</strong></Descriptions.Item>
            </Descriptions>
            <table className="table" style={{ marginTop: '12px', width: '100%' }}>
              <thead>
                <tr>
                  <th>业务日期</th>
                  <th>类型 / 单据参考</th>
                  <th>备注</th>
                  <th className="text-right">发生额</th>
                  <th className="text-right">期末未结</th>
                </tr>
              </thead>
              <tbody>
                {printStmt.entries.map(e => (
                  <tr key={e.id}>
                    <td>{e.businessDate}</td>
                    <td>
                      {ENTRY_KIND_LABELS[e.kind]}
                      {(e.documentId || e.legacyDocumentId || e.reversesId) && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {[e.documentId && `单:${e.documentId.slice(0, 8)}`, e.legacyDocumentId && `旧:${e.legacyDocumentId.slice(0, 8)}`, e.reversesId && `冲正:${e.reversesId.slice(0, 8)}`].filter(Boolean).join(' ')}
                        </div>
                      )}
                    </td>
                    <td>{e.note || '—'}</td>
                    <td className="text-right tabular-nums">¥{e.amount}</td>
                    <td className="text-right tabular-nums">¥{e.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {printStmt.allocations.length > 0 && (
              <>
                <div style={{ fontWeight: 600, fontSize: '12px', marginTop: '12px', marginBottom: '4px' }}>核销与释放轨迹 ({printStmt.allocations.length})</div>
                <table className="table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>生效时间</th>
                      <th>来源分录</th>
                      <th>目标分录</th>
                      <th className="text-right">金额</th>
                      <th>类型</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printStmt.allocations.map((a: SupplierAllocation) => {
                      const src =
                        printStmt.entries.find(x => x.id === a.sourceId) ??
                        ledger?.entries.find(x => x.id === a.sourceId);
                      const tgt =
                        printStmt.entries.find(x => x.id === a.targetId) ??
                        ledger?.entries.find(x => x.id === a.targetId);
                      const relAlloc = a.releasesId
                        ? printStmt.allocations.find(x => x.id === a.releasesId) ??
                          ledger?.allocations.find(x => x.id === a.releasesId)
                        : undefined;
                      const relSrc = relAlloc
                        ? printStmt.entries.find(x => x.id === relAlloc.sourceId) ??
                          ledger?.entries.find(x => x.id === relAlloc.sourceId)
                        : undefined;
                      const relTgt = relAlloc
                        ? printStmt.entries.find(x => x.id === relAlloc.targetId) ??
                          ledger?.entries.find(x => x.id === relAlloc.targetId)
                        : undefined;
                      return (
                        <tr key={a.id}>
                          <td>{formatShanghaiInstant(a.effectiveAt)}</td>
                          <td>{src ? formatEntryRef(src) : `#${a.sourceId.slice(0, 8)}`}</td>
                          <td>{tgt ? formatEntryRef(tgt) : `#${a.targetId.slice(0, 8)}`}</td>
                          <td className="text-right tabular-nums">¥{a.amount}</td>
                          <td>
                            {a.releasesId ? (
                              <span>
                                释放#{a.releasesId.slice(0, 8)}
                                {relAlloc ? ` (${relSrc ? formatEntryRef(relSrc) : '#' + relAlloc.sourceId.slice(0, 6)}→${relTgt ? formatEntryRef(relTgt) : '#' + relAlloc.targetId.slice(0, 6)})` : ''}
                              </span>
                            ) : (
                              '核销'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
