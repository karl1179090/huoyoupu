import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AutoComplete,
  Button,
  Card,
  Checkbox,
  Input,
  Modal,
  Select,
  Space,
  Tag,
} from 'antd';
import {
  BarcodeOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { formatMoney } from '@huoyoupu/money';
import type {
  LegacyCopy,
  Product,
  Purchase,
  PurchaseQuote,
  Supplier,
  SupplierBalance,
  Warehouse,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { trimTrailingZerosPrice } from '../sales/components/batchPickerLogic.js';
import { formatShanghaiDateTime, getCurrentShanghaiDateTime } from '../inventory/inventoryLogic.js';
import { isoToShanghaiDateTimeInput } from '../reports/reportHelpers.js';
import {
  applyPurchaseQuoteFields,
  calculatePurchaseConfirmPayment,
  calculatePurchaseSummary,
  computeLineGoodsCents,
  validatePurchaseQuantity,
  type PurchaseFeeDraft,
  type PurchaseLineDraft,
} from './purchaseLogic.js';

interface Props {
  initialDraft?: Purchase | null;
  initialLegacyCopy?: LegacyCopy | null;
  refreshToken?: number;
  onDraftSavedOrConfirmed: (purchase: Purchase) => void;
  onClearInitialDraft: () => void;
  onClearLegacyCopy?: () => void;
}

export function PurchaseCreateTab({
  initialDraft,
  initialLegacyCopy,
  refreshToken,
  onDraftSavedOrConfirmed,
  onClearInitialDraft,
  onClearLegacyCopy,
}: Props) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftVersion, setDraftVersion] = useState<number>(0);

  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const shTime = getCurrentShanghaiDateTime();
  const [receivedDate, setReceivedDate] = useState(shTime.date);
  const [receivedTime, setReceivedTime] = useState(shTime.time);
  const [note, setNote] = useState('');

  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [fees, setFees] = useState<PurchaseFeeDraft[]>([]);
  const [balance, setBalance] = useState<SupplierBalance | null>(null);
  const [balanceRefresh, setBalanceRefresh] = useState(0);

  const [paymentRaw, setPaymentRaw] = useState('');
  const [creditRaw, setCreditRaw] = useState('');

  // Quick product / barcode search & Batch pick modal
  const [searchQuery, setSearchQuery] = useState('');
  const [scanMode, setScanMode] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchFilter, setBatchFilter] = useState('');
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);

  // Quick Supplier modal
  const [quickSuppOpen, setQuickSuppOpen] = useState(false);
  const [qsCode, setQsCode] = useState('');
  const [qsName, setQsName] = useState('');
  const [qsContact, setQsContact] = useState('');
  const [qsPhone, setQsPhone] = useState('');
  const [qsSaving, setQsSaving] = useState(false);
  const [qsError, setQsError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const intentRef = useRef<{ signature: string; draftKey: string; confirmKey: string }>({
    signature: '',
    draftKey: api.generateIdempotencyKey(),
    confirmKey: api.generateIdempotencyKey(),
  });
  const persistedConfirmTargetRef = useRef<{
    draftId: string;
    draftVersion: number;
    payloadSig: string;
    confirmKey: string;
  } | null>(null);
  const quoteSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    void loadCatalog();
  }, [refreshToken]);

  const loadCatalog = async () => {
    try {
      const [allSup, whList, allProd] = await Promise.all([
        api.listAllSuppliers({ active: true, limit: 100 }),
        api.listAllWarehouses(),
        api.listAllProducts({ limit: 100 }),
      ]);
      const activeWhs = whList.filter(w => w.active);
      setSuppliers(allSup);
      setWarehouses(activeWhs);
      setProducts(allProd.filter(p => p.active));
      if (!warehouseId && activeWhs[0]) {
        setWarehouseId(activeWhs[0].id);
      }
      if (!supplierId && allSup[0] && !initialDraft && !initialLegacyCopy) {
        setSupplierId(allSup[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载基础资料失败');
    }
  };

  // Hydrate initialDraft when editing or copying a purchase draft
  useEffect(() => {
    if (!initialDraft) return;
    persistedConfirmTargetRef.current = null;
    setDraftId(initialDraft.id);
    setDraftVersion(initialDraft.version);
    setSupplierId(initialDraft.supplierId);
    setWarehouseId(initialDraft.warehouseId);
    const localDt = isoToShanghaiDateTimeInput(initialDraft.receivedAt);
    if (localDt.includes('T')) {
      const [d, t] = localDt.split('T');
      if (d) setReceivedDate(d);
      if (t) setReceivedTime(t);
    }
    setNote(initialDraft.note || '');
    setLines(
      initialDraft.lines.map(l => {
        const prod = products.find(p => p.id === l.productId);
        const units = prod?.units.filter(u => u.active) || [
          {
            id: l.unitId,
            productId: l.productId,
            name: l.unitName,
            multiplierBase: l.multiplierBase,
            defaultSalePrice: '0',
            defaultReceiptCost: l.unitPrice,
            active: true,
            version: 1,
          },
        ];
        const origOrigin = l.gift || l.priceOrigin === 'gift' ? 'gift' : l.priceOrigin === 'auto' ? 'auto' : 'manual';
        const preservedPrice = origOrigin === 'gift' ? '0.00' : trimTrailingZerosPrice(l.unitPrice);
        return {
          clientId: l.id || api.generateIdempotencyKey(),
          productId: l.productId,
          productName: l.productName,
          specification: l.specification,
          warehouseId: l.warehouseId,
          unitId: l.unitId,
          units,
          baseUnitId: prod?.baseUnitId || l.unitId,
          quantityRaw: String(l.quantity),
          quantity: l.quantity,
          quantityBase: l.quantityBase,
          unitPrice: preservedPrice,
          gift: origOrigin === 'gift',
          priceEdited: origOrigin === 'manual',
          priceOrigin: origOrigin,
          priceVersion: origOrigin === 'auto' ? l.priceVersion : undefined,
          priceSource: origOrigin === 'gift' ? '赠品' : origOrigin === 'auto' ? '草稿自动进价' : '草稿手工进价',
        };
      })
    );
    setFees(
      initialDraft.fees.map(f => ({
        clientId: api.generateIdempotencyKey(),
        name: f.name,
        amountRaw: f.amount,
        payee: f.payee,
        capitalize: f.capitalize,
        manualAllocation: Boolean(f.allocations?.length),
        allocationsRaw: f.allocations ?? [],
      }))
    );
    setPaymentRaw('');
    setCreditRaw('');
    setError('');
    setSuccessMsg(`已载入草稿 ${initialDraft.purchaseNo}`);
  }, [initialDraft, products.length]);

  useEffect(() => {
    if (!initialLegacyCopy || initialLegacyCopy.kind !== 'purchase') return;
    let cancelled = false;
    async function hydrateLegacyCopy() {
      const copyNotes: string[] = [...initialLegacyCopy!.issues];
      const uniqueProdIds = Array.from(new Set(initialLegacyCopy!.lines.map(l => l.productId).filter(Boolean) as string[]));
      const prodMap = new Map(products.map(p => [p.id, p]));
      await Promise.all(
        uniqueProdIds
          .filter(pid => !prodMap.has(pid))
          .map(async pid => {
            try {
              const p = await api.getProduct(pid);
              prodMap.set(pid, p);
            } catch {
              // handled per line
            }
          })
      );
      if (cancelled) return;
      persistedConfirmTargetRef.current = null;
      setDraftId(null);
      setDraftVersion(0);
      if (initialLegacyCopy!.supplierId) setSupplierId(initialLegacyCopy!.supplierId);
      if (initialLegacyCopy!.warehouseId) setWarehouseId(initialLegacyCopy!.warehouseId);
      const defaultWh = initialLegacyCopy!.warehouseId || warehouses[0]?.id || '';
      const loaded: PurchaseLineDraft[] = [];
      for (const l of initialLegacyCopy!.lines) {
        copyNotes.push(...l.issues);
        const prod = l.productId ? prodMap.get(l.productId) : undefined;
        const activeUnits = prod?.units.filter(u => u.active) ?? [];
        const unit = l.unitId ? activeUnits.find(u => u.id === l.unitId) : undefined;
        const mult = unit?.multiplierBase ?? 1;
        const qCheck = unit ? validatePurchaseQuantity(l.quantity, mult) : { quantity: l.quantity, quantityBase: 0, quantityError: undefined };
        loaded.push({
          clientId: api.generateIdempotencyKey(),
          productId: prod?.id || '',
          productName: prod?.name || `未映射商品 (${l.sourceLineId.slice(0, 8)})`,
          specification: prod?.specification || '',
          warehouseId: l.warehouseId || defaultWh,
          unitId: unit?.id || '',
          units: activeUnits,
          baseUnitId: prod?.baseUnitId || '',
          quantityRaw: l.quantity,
          quantity: qCheck.quantity,
          quantityBase: qCheck.quantityBase,
          quantityError: unit ? qCheck.quantityError : '原单位未映射或不可自动换算，请手动选定单位并核实',
          unitPrice: l.unitPrice ?? '',
          gift: false,
          priceEdited: l.unitPrice !== null,
          priceSource: l.unitPrice !== null ? '复制旧单价' : '缺单价',
          copyIssues: l.issues,
        });
      }
      setLines(loaded);
      setFees([]);
      setSuccessMsg(
        copyNotes.length > 0
          ? `已从历史采购单复制生成草稿（待核查: ${Array.from(new Set(copyNotes)).join('；')}）`
          : '已从历史采购单复制生成新草稿'
      );
      onClearLegacyCopy?.();
    }
    void hydrateLegacyCopy();
    return () => { cancelled = true; };
  }, [initialLegacyCopy, warehouses.length]);

  useEffect(() => {
    setBalance(null);
  }, [supplierId]);

  useEffect(() => {
    if (!supplierId) return;
    let cancelled = false;
    api.getSupplierBalance(supplierId)
      .then(b => { if (!cancelled) setBalance(b); })
      .catch(() => { if (!cancelled) setBalance(null); });
    return () => { cancelled = true; };
  }, [supplierId, balanceRefresh, refreshToken]);

  const resetKeysIfChanged = (sig: string) => {
    if (intentRef.current.signature !== sig) {
      intentRef.current = {
        signature: sig,
        draftKey: api.generateIdempotencyKey(),
        confirmKey: api.generateIdempotencyKey(),
      };
    }
  };

  const fetchQuoteForLine = async (clientId: string, supId: string, prodId: string, unitId: string) => {
    if (!supId || !prodId || !unitId) return;
    const seq = (quoteSeqRef.current[clientId] ?? 0) + 1;
    quoteSeqRef.current[clientId] = seq;
    try {
      const q = await api.getPurchaseQuote(supId, { productId: prodId, unitId });
      if (quoteSeqRef.current[clientId] !== seq) return;
      setLines(prev =>
        prev.map(l => {
          if (l.clientId !== clientId || l.priceEdited || l.gift || l.unitId !== unitId) return l;
          return { ...l, ...applyPurchaseQuoteFields(q), pricing: false };
        })
      );
    } catch {
      if (quoteSeqRef.current[clientId] !== seq) return;
      setLines(prev =>
        prev.map(l => {
          if (l.clientId !== clientId || l.priceEdited || l.gift || l.unitId !== unitId) return l;
          return { ...l, pricing: false, unitPrice: '', quote: undefined, priceSource: '询价失败，请手填' };
        })
      );
    }
  };

  const handleSupplierChange = (nextSupId: string) => {
    setSupplierId(nextSupId);
    setCreditRaw('');
    setPaymentRaw('');
    setLines(prev =>
      prev.map(l => {
        if (l.priceEdited || l.gift || !l.productId || !l.unitId) return l;
        return { ...l, unitPrice: '', quote: undefined, pricing: Boolean(nextSupId), priceSource: nextSupId ? '待询价' : '未选供应商' };
      })
    );
    if (nextSupId) {
      for (const l of lines) {
        if (!l.priceEdited && !l.gift && l.productId && l.unitId) {
          void fetchQuoteForLine(l.clientId, nextSupId, l.productId, l.unitId);
        }
      }
    }
  };

  const addProductLine = async (product: Product, barcodeValue?: string) => {
    const activeUnits = product.units.filter(u => u.active);
    const matchedBarcode = barcodeValue
      ? product.barcodes.find(b => b.value === barcodeValue)
      : undefined;
    if (barcodeValue && matchedBarcode && !activeUnits.some(u => u.id === matchedBarcode.unitId)) {
      setError(`条码「${barcodeValue}」绑定的包装单位已停用，请先核对或手工添加商品并选择启用单位`);
      return;
    }
    const unit = activeUnits.find(u => u.id === (matchedBarcode?.unitId || product.baseUnitId)) || activeUnits[0];
    const whId = warehouseId || warehouses[0]?.id || '';
    if (!unit || !whId) {
      setError('商品无可用单位或无启用仓库');
      return;
    }
    const clientId = api.generateIdempotencyKey();
    const newLine: PurchaseLineDraft = {
      clientId,
      productId: product.id,
      productName: product.name,
      specification: product.specification,
      warehouseId: whId,
      unitId: unit.id,
      units: activeUnits,
      baseUnitId: product.baseUnitId,
      quantityRaw: '1',
      quantity: 1,
      quantityBase: unit.multiplierBase,
      unitPrice: supplierId ? '' : (unit.defaultReceiptCost ?? ''),
      pricing: Boolean(supplierId),
      gift: false,
      priceSource: supplierId ? '询价中' : (unit.defaultReceiptCost ? '默认进价' : '待询价'),
    };
    setLines(prev => [...prev, newLine]);
    setFees(prev => prev.map(f => (f.manualAllocation ? { ...f, allocationsRaw: [...f.allocationsRaw, '0.00'] } : f)));
    if (supplierId) {
      await fetchQuoteForLine(clientId, supplierId, product.id, unit.id);
    }
  };

  const handleQuickSearchAdd = async (selectedProduct?: Product) => {
    const q = searchQuery.trim();
    if (!selectedProduct && !q) return;
    setSearchQuery('');
    if (selectedProduct) {
      await addProductLine(selectedProduct);
      return;
    }
    try {
      const res = await api.listProducts({ barcode: scanMode ? q : undefined, q: scanMode ? undefined : q, limit: 10 });
      const found = res.items.find(p => p.active);
      if (!found) {
        setError(`未找到启用商品: ${q}`);
        return;
      }
      await addProductLine(found, scanMode ? q : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : '搜索商品失败');
    }
  };

  const updateLine = (clientId: string, patch: Partial<PurchaseLineDraft>) => {
    setLines(prev =>
      prev.map(l => {
        if (l.clientId !== clientId) return l;
        const next = { ...l, ...patch };
        const manualOrGiftOverride =
          patch.gift !== undefined ||
          patch.priceEdited === true ||
          patch.priceOrigin === 'manual' ||
          patch.priceOrigin === 'gift' ||
          (patch.unitPrice !== undefined && !patch.pricing);
        if (manualOrGiftOverride) {
          quoteSeqRef.current[clientId] = (quoteSeqRef.current[clientId] ?? 0) + 1;
          next.pricing = false;
        }
        if (patch.unitId && patch.unitId !== l.unitId) {
          const unit = l.units.find(u => u.id === patch.unitId);
          const qCheck = validatePurchaseQuantity(next.quantityRaw, unit?.multiplierBase || 1);
          next.quantity = qCheck.quantity;
          next.quantityBase = qCheck.quantityBase;
          next.quantityError = qCheck.quantityError;
          if (next.priceEdited && !next.gift) {
            next.priceSource = '换单位请复核手工进价';
          } else if (!next.gift && supplierId && next.productId) {
            next.unitPrice = '';
            next.quote = undefined;
            next.pricing = true;
            next.priceSource = '询价中';
            void fetchQuoteForLine(clientId, supplierId, next.productId, next.unitId);
          }
        }
        return next;
      })
    );
  };

  const removeLine = (index: number, clientId: string) => {
    setLines(prev => prev.filter(l => l.clientId !== clientId));
    setFees(prev =>
      prev.map(f =>
        f.manualAllocation
          ? { ...f, allocationsRaw: f.allocationsRaw.filter((_, i) => i !== index) }
          : f
      )
    );
  };

  const addFee = () => {
    setFees(prev => [
      ...prev,
      {
        clientId: api.generateIdempotencyKey(),
        name: '外部运费',
        amountRaw: '',
        payee: 'external',
        capitalize: true,
        manualAllocation: false,
        allocationsRaw: lines.map(() => '0.00'),
      },
    ]);
  };

  const summary = useMemo(() => calculatePurchaseSummary(lines, fees), [lines, fees]);
  const paymentCalc = useMemo(
    () => calculatePurchaseConfirmPayment(summary.payableTotal, balance?.available, paymentRaw, creditRaw),
    [summary.payableTotal, balance?.available, paymentRaw, creditRaw]
  );

  const handleQuickCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qsCode.trim() || !qsName.trim()) {
      setQsError('编码和名称必填');
      return;
    }
    setQsSaving(true);
    setQsError('');
    try {
      const created = await api.createSupplier({
        code: qsCode.trim(),
        name: qsName.trim(),
        contact: qsContact.trim() || undefined,
        phone: qsPhone.trim() || undefined,
        active: true,
      });
      setSuppliers(prev => [created, ...prev]);
      handleSupplierChange(created.id);
      setQuickSuppOpen(false);
      setQsCode('');
      setQsName('');
      setQsContact('');
      setQsPhone('');
    } catch (err) {
      setQsError(err instanceof Error ? err.message : '新增供应商失败');
    } finally {
      setQsSaving(false);
    }
  };

  const handleSubmit = async (confirmAfterSave: boolean) => {
    setError('');
    setSuccessMsg('');
    if (!supplierId) {
      setError('请选择供应商');
      return;
    }
    if (!warehouseId) {
      setError('请选择默认仓库');
      return;
    }
    if (!summary.valid) {
      setError(summary.errors[0] || '请检查商品明细与费用分摊');
      return;
    }
    if (confirmAfterSave) {
      if (!balance) {
        setError('正在同步供应商账户版本，请稍后再试');
        return;
      }
      if (paymentCalc.error) {
        setError(paymentCalc.error);
        return;
      }
    }

    const receivedAt = formatShanghaiDateTime(receivedDate, receivedTime);
    const payload = {
      supplierId,
      warehouseId,
      receivedAt,
      note: note.trim() || undefined,
      lines: lines.map(l => {
        const useAuto = !l.gift && !l.priceEdited && l.priceOrigin === 'auto' && Boolean(l.priceVersion);
        const origin: 'auto' | 'manual' | 'gift' = l.gift ? 'gift' : useAuto ? 'auto' : 'manual';
        return {
          productId: l.productId,
          unitId: l.unitId,
          warehouseId: l.warehouseId,
          quantity: l.quantity,
          unitPrice: l.gift ? '0.00' : l.unitPrice.trim(),
          gift: l.gift,
          priceOrigin: origin,
          ...(useAuto && l.priceVersion ? { priceVersion: l.priceVersion } : {}),
        };
      }),
      fees: summary.apiFees,
    };

    const fullSig = JSON.stringify({
      payload,
      payment: paymentCalc.payment,
      credit: paymentCalc.credit,
    });
    const canReplayConfirmOnly =
      confirmAfterSave &&
      persistedConfirmTargetRef.current !== null &&
      persistedConfirmTargetRef.current.payloadSig === fullSig;

    const draftOpSig = JSON.stringify({ draftId, draftVersion, payload });
    if (intentRef.current.signature !== draftOpSig) {
      intentRef.current = {
        signature: draftOpSig,
        draftKey: api.generateIdempotencyKey(),
        confirmKey: api.generateIdempotencyKey(),
      };
    }

    setSubmitting(true);
    try {
      let targetDraftId = draftId || '';
      let targetDraftVersion = draftVersion;
      let confirmKeyToUse = persistedConfirmTargetRef.current?.confirmKey || api.generateIdempotencyKey();

      // ONLY skip PATCH when the exact draft+payload was already proved persisted by server HTTP 200/201!
      if (canReplayConfirmOnly && persistedConfirmTargetRef.current) {
        targetDraftId = persistedConfirmTargetRef.current.draftId;
        targetDraftVersion = persistedConfirmTargetRef.current.draftVersion;
        confirmKeyToUse = persistedConfirmTargetRef.current.confirmKey;
      } else {
        persistedConfirmTargetRef.current = null;
        const saved = draftId
          ? await api.updatePurchase(
              draftId,
              { ...payload, expectedVersion: draftVersion },
              intentRef.current.draftKey
            )
          : await api.createPurchase(payload, intentRef.current.draftKey);
        setDraftId(saved.id);
        setDraftVersion(saved.version);
        targetDraftId = saved.id;
        targetDraftVersion = saved.version;
        confirmKeyToUse = api.generateIdempotencyKey();
        persistedConfirmTargetRef.current = {
          draftId: saved.id,
          draftVersion: saved.version,
          payloadSig: fullSig,
          confirmKey: confirmKeyToUse,
        };
      }

      if (confirmAfterSave) {
        const confirmed = await api.confirmPurchase(
          targetDraftId,
          {
            expectedVersion: targetDraftVersion,
            accountVersion: balance!.version,
            payment: paymentCalc.payment,
            credit: paymentCalc.credit,
          },
          confirmKeyToUse
        );
        setSuccessMsg(`采购单 ${confirmed.purchaseNo} 已确认入库并生成应付`);
        setBalanceRefresh(n => n + 1);
        persistedConfirmTargetRef.current = null;
        setDraftId(null);
        setDraftVersion(0);
        intentRef.current = { signature: '', draftKey: api.generateIdempotencyKey(), confirmKey: api.generateIdempotencyKey() };
        setLines([]);
        setFees([]);
        setPaymentRaw('');
        setCreditRaw('');
        setNote('');
        onClearInitialDraft();
        onDraftSavedOrConfirmed(confirmed);
      } else {
        persistedConfirmTargetRef.current = null;
        setSuccessMsg(`草稿 (v${targetDraftVersion}) 已保存`);
      }
    } catch (err) {
      if (err instanceof api.ClientError && err.status === 409 && supplierId) {
        const fieldErrors = Array.isArray((err.details as { fieldErrors?: unknown[] } | undefined)?.fieldErrors)
          ? ((err.details as { fieldErrors: Array<{ code?: string; field?: string; message?: string }> }).fieldErrors)
          : [];
        const priceErrors = fieldErrors.filter(fe => fe.code === 'PRICE_CHANGED');
        if (priceErrors.length > 0 || err.message.includes('进价') || err.message.includes('PRICE_CHANGED')) {
          const indices = new Set<number>();
          for (const fe of priceErrors) {
            const m = fe.field?.match(/^lines\.(\d+)\.unitPrice$/);
            if (m) indices.add(Number(m[1]));
          }
          const targetLines = lines.filter((l, i) =>
            indices.size > 0 ? indices.has(i) : !l.gift && !l.priceEdited
          );
          await Promise.all(
            targetLines.map(async l => {
              let freshQuote: PurchaseQuote | undefined;
              try {
                freshQuote = await api.getPurchaseQuote(supplierId, { productId: l.productId, unitId: l.unitId });
              } catch {
                freshQuote = undefined;
              }
              setLines(prev =>
                prev.map(cur =>
                  cur.clientId !== l.clientId
                    ? cur
                    : {
                        ...cur,
                        priceConflict: {
                          message:
                            freshQuote && freshQuote.unitPrice !== null
                              ? `自动进价已变更（最新建议 ¥${trimTrailingZerosPrice(freshQuote.unitPrice)}）`
                              : '自动进价已失效或存在多价，请核价或转为手工进价',
                          quote: freshQuote,
                        },
                      }
                )
              );
            })
          );
          setError('存在自动进价发生变化的商品行，请在对应行点击「采用新报价」或「转为手工价」后重试');
          setSubmitting(false);
          return;
        }
      }
      setError(err instanceof Error ? err.message : '采购提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '88px' }}>
      {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}
      {successMsg && <Alert type="success" showIcon title={successMsg} closable onClose={() => setSuccessMsg('')} />}

      <Card size="small">
        <div className="purchase-form-grid">
          <div>
            <label>供应商 *</label>
            <Space.Compact block>
              <Select
                aria-label="供应商"
                showSearch={{ optionFilterProp: 'label' }}
                placeholder="选择供应商"
                value={supplierId || undefined}
                onChange={handleSupplierChange}
                options={suppliers.map(s => ({ value: s.id, label: `${s.name} (${s.code})` }))}
              />
              <Button icon={<PlusOutlined />} onClick={() => setQuickSuppOpen(true)}>快速新增</Button>
            </Space.Compact>
          </div>
          <div>
            <label>到货日期与时间 *</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <Input type="date" aria-label="到货日期" value={receivedDate} onChange={e => setReceivedDate(e.target.value)} />
              <Input type="time" aria-label="到货时间" value={receivedTime} onChange={e => setReceivedTime(e.target.value)} />
            </div>
          </div>
          <div>
            <label>默认仓库 *</label>
            <Select
              aria-label="默认仓库"
              value={warehouseId || undefined}
              onChange={setWarehouseId}
              options={warehouses.map(w => ({ value: w.id, label: w.name }))}
            />
          </div>
          <div>
            <label>整单备注</label>
            <Input value={note} onChange={e => setNote(e.target.value)} placeholder="运输、结算或批号备注（选填）" />
          </div>
        </div>
        {balance && (
          <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--text-muted)', display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span>当前应付：<strong className="tabular-nums">¥{balance.unpaid}</strong></span>
            <span>可用预付/余额：<strong className="tabular-nums" style={{ color: 'var(--accent)' }}>¥{balance.available}</strong></span>
            <Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => setBalanceRefresh(n => n + 1)}>刷新账户</Button>
          </div>
        )}
      </Card>

      <Card
        size="small"
        title={`采购商品明细 (${lines.length} 行)`}
        extra={
          <Space>
            <Button type="primary" ghost icon={<PlusOutlined />} onClick={() => setBatchModalOpen(true)}>
              批量选货
            </Button>
            {draftId && (
              <Button
                size="small"
                onClick={() => {
                  setDraftId(null);
                  setDraftVersion(0);
                  setLines([]);
                  setFees([]);
                  onClearInitialDraft();
                }}
              >
                新建空白单
              </Button>
            )}
          </Space>
        }
      >
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
          <AutoComplete
            style={{ flex: 1, minWidth: '240px' }}
            value={searchQuery}
            onChange={setSearchQuery}
            onSelect={id => {
              const p = products.find(item => item.id === id);
              if (p) void handleQuickSearchAdd(p);
            }}
            options={
              scanMode
                ? []
                : products
                    .filter(p => !searchQuery.trim() || [p.name, p.code, p.mnemonicCode, p.specification].some(v => v?.toLowerCase().includes(searchQuery.trim().toLowerCase())))
                    .slice(0, 20)
                    .map(p => ({ value: p.id, label: `${p.code} · ${p.name} ${p.specification}` }))
            }
          >
            <Input
              aria-label="采购选品搜索"
              prefix={scanMode ? <BarcodeOutlined /> : <SearchOutlined />}
              placeholder={scanMode ? '扫描条码回车添加...' : '搜索商品名称、编码或助记码添加...'}
              onPressEnter={e => {
                if (scanMode) {
                  e.preventDefault();
                  void handleQuickSearchAdd();
                }
              }}
            />
          </AutoComplete>
          <Checkbox checked={scanMode} onChange={e => setScanMode(e.target.checked)}>扫码</Checkbox>
        </div>

        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table className="table" style={{ width: '100%', minWidth: '860px' }}>
            <thead>
              <tr>
                <th>商品</th>
                <th>入库仓库</th>
                <th>单位</th>
                <th className="text-right">数量</th>
                <th className="text-right">进价 (元)</th>
                <th className="text-right">货款</th>
                <th className="text-right">分摊费用</th>
                <th className="text-right">入库成本</th>
                <th className="text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-subtle)' }}>请搜索、扫码或点击“批量选货”添加采购商品</td></tr>
              ) : (
                lines.map((l, idx) => {
                  const unit = l.units.find(u => u.id === l.unitId) || l.units[0];
                  const baseUnitName = l.units.find(u => u.id === l.baseUnitId)?.name ?? '';
                  const mult = unit?.multiplierBase || 1;
                  const goodsCents = computeLineGoodsCents(l);
                  return (
                    <tr key={l.clientId}>
                      <td>
                        {!l.productId ? (
                          <Select
                            size="small"
                            style={{ width: '160px' }}
                            showSearch={{ optionFilterProp: 'label' }}
                            placeholder="请选择替代商品 *"
                            onChange={pid => {
                              const p = products.find(x => x.id === pid);
                              if (!p) return;
                              const activeU = p.units.filter(u => u.active);
                              const u = activeU.find(x => x.id === p.baseUnitId) ?? activeU[0];
                              updateLine(l.clientId, {
                                productId: p.id,
                                productName: p.name,
                                specification: p.specification,
                                units: activeU,
                                baseUnitId: p.baseUnitId,
                                unitId: u?.id || '',
                                quantityError: undefined,
                                copyIssues: undefined,
                              });
                            }}
                            options={products.map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))}
                          />
                        ) : (
                          <>
                            <div style={{ fontWeight: 600 }}>{l.productName}</div>
                            <small style={{ color: 'var(--text-muted)' }}>{l.specification || '标准'}</small>
                          </>
                        )}
                      </td>
                      <td>
                        <Select
                          size="small"
                          style={{ width: '120px' }}
                          aria-label={`第${idx + 1}行仓库`}
                          value={l.warehouseId}
                          onChange={whId => updateLine(l.clientId, { warehouseId: whId })}
                          options={warehouses.map(w => ({ value: w.id, label: w.name }))}
                        />
                      </td>
                      <td>
                        <Select
                          size="small"
                          style={{ width: '105px' }}
                          aria-label={`第${idx + 1}行单位`}
                          value={l.unitId}
                          onChange={uId => updateLine(l.clientId, { unitId: uId })}
                          options={l.units.map(u => ({ value: u.id, label: u.multiplierBase > 1 ? `${u.name}(${u.multiplierBase})` : u.name }))}
                        />
                      </td>
                      <td className="text-right" style={{ width: '130px' }}>
                        <Input
                          size="small"
                          inputMode="decimal"
                          className="tabular-nums text-right"
                          aria-label={`第${idx + 1}行数量`}
                          status={l.quantityError ? 'error' : undefined}
                          value={l.quantityRaw}
                          onChange={e => {
                            const qCheck = validatePurchaseQuantity(e.target.value, mult);
                            updateLine(l.clientId, {
                              quantityRaw: e.target.value,
                              quantity: qCheck.quantity,
                              quantityBase: qCheck.quantityBase,
                              quantityError: qCheck.quantityError,
                            });
                          }}
                        />
                        {l.quantityError ? (
                          <small style={{ color: 'var(--danger)', display: 'block' }}>{l.quantityError}</small>
                        ) : (
                          mult > 1 && l.quantityBase > 0 && (
                            <small style={{ color: 'var(--text-muted)', display: 'block' }}>
                              1{unit?.name}={mult}{baseUnitName} · {l.quantityBase}{baseUnitName}
                            </small>
                          )
                        )}
                      </td>
                      <td className="text-right" style={{ width: '175px', minWidth: '175px' }}>
                        <Input
                          size="small"
                          inputMode="decimal"
                          className="tabular-nums text-right"
                          aria-label={`第${idx + 1}行进价`}
                          disabled={l.gift}
                          value={l.gift ? '0.00' : l.unitPrice}
                          placeholder={l.quote?.source === 'ambiguous' ? '请选择/填写' : '0.00'}
                          onChange={e =>
                            updateLine(l.clientId, {
                              unitPrice: e.target.value,
                              priceEdited: true,
                              priceOrigin: 'manual',
                              priceVersion: undefined,
                              priceSource: '手工进价',
                              priceConflict: undefined,
                            })
                          }
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '3px', fontSize: '11px', alignItems: 'center', whiteSpace: 'nowrap' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{l.gift ? '赠品(零成本)' : l.priceSource}</span>
                          <Checkbox
                            style={{ whiteSpace: 'nowrap' }}
                            checked={l.gift}
                            onChange={e =>
                              updateLine(l.clientId, {
                                gift: e.target.checked,
                                unitPrice: e.target.checked ? '0.00' : '',
                                priceEdited: false,
                                priceOrigin: e.target.checked ? 'gift' : 'manual',
                                priceVersion: undefined,
                                priceSource: e.target.checked ? '赠品' : '手填进价',
                                priceConflict: undefined,
                              })
                            }
                          >
                            赠品
                          </Checkbox>
                        </div>
                        {l.priceConflict && (
                          <div style={{ marginTop: '4px', textAlign: 'right', fontSize: '11px' }}>
                            <div style={{ color: '#d97706' }}>{l.priceConflict.message}</div>
                            <Space size={4}>
                              {l.priceConflict.quote && l.priceConflict.quote.unitPrice !== null && (
                                <Button
                                  size="small"
                                  type="link"
                                  style={{ paddingInline: 2 }}
                                  onClick={() => {
                                    const fq = l.priceConflict?.quote;
                                    if (!fq) return;
                                    updateLine(l.clientId, {
                                      ...applyPurchaseQuoteFields(fq),
                                      priceEdited: false,
                                      priceConflict: undefined,
                                    });
                                  }}
                                >
                                  采用新报价
                                </Button>
                              )}
                              <Button
                                size="small"
                                type="link"
                                style={{ paddingInline: 2 }}
                                onClick={() =>
                                  updateLine(l.clientId, {
                                    priceEdited: true,
                                    priceOrigin: 'manual',
                                    priceVersion: undefined,
                                    priceSource: '转为手工进价',
                                    priceConflict: undefined,
                                  })
                                }
                              >
                                转为手工价
                              </Button>
                            </Space>
                          </div>
                        )}
                        {l.quote?.source === 'ambiguous' && l.quote.candidates.length > 0 && !l.gift && (
                          <Select
                            size="small"
                            style={{ width: '100%', marginTop: '4px' }}
                            placeholder="选历史候选价"
                            onChange={val =>
                              updateLine(l.clientId, {
                                unitPrice: val,
                                priceEdited: true,
                                priceOrigin: 'manual',
                                priceVersion: undefined,
                                priceSource: '候选进价(手选)',
                                priceConflict: undefined,
                              })
                            }
                            options={l.quote.candidates.map(c => ({ value: c, label: `¥${c}` }))}
                          />
                        )}
                      </td>
                      <td className="text-right tabular-nums">
                        {goodsCents !== null ? `¥${formatMoney(goodsCents)}` : '—'}
                      </td>
                      <td className="text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        ¥{formatMoney(summary.lineFeeCents[idx] ?? 0n)}
                      </td>
                      <td className="text-right tabular-nums">
                        <strong>¥{formatMoney(summary.lineCostCents[idx] ?? 0n)}</strong>
                      </td>
                      <td className="text-right">
                        <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => removeLine(idx, l.clientId)} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Fees card */}
      <Card
        size="small"
        title={`采购费用分摊 (${fees.length} 项)`}
        extra={<Button size="small" icon={<PlusOutlined />} onClick={addFee}>增加费用</Button>}
      >
        {fees.length === 0 ? (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>暂无附加费用；如有运费/装卸费请点击“增加费用”。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {fees.map((f, fIdx) => (
              <div key={f.clientId} className="purchase-fee-row">
                <div className="purchase-fee-controls">
                  <Input
                    aria-label={`费用${fIdx + 1}名称`}
                    placeholder="费用名称（如 外部运费）"
                    value={f.name}
                    onChange={e => setFees(prev => prev.map(x => (x.clientId === f.clientId ? { ...x, name: e.target.value } : x)))}
                  />
                  <Input
                    aria-label={`费用${fIdx + 1}金额`}
                    inputMode="decimal"
                    className="tabular-nums"
                    placeholder="金额 (元)"
                    value={f.amountRaw}
                    onChange={e => setFees(prev => prev.map(x => (x.clientId === f.clientId ? { ...x, amountRaw: e.target.value } : x)))}
                  />
                  <Select
                    aria-label={`费用${fIdx + 1}收款方`}
                    value={f.payee}
                    onChange={payee => setFees(prev => prev.map(x => (x.clientId === f.clientId ? { ...x, payee } : x)))}
                    options={[
                      { value: 'external', label: '外部支出（仅计成本，不计应付）' },
                      { value: 'supplier', label: '应付给该供应商（计入应付）' },
                    ]}
                  />
                  <Checkbox
                    checked={f.capitalize}
                    onChange={e => setFees(prev => prev.map(x => (x.clientId === f.clientId ? { ...x, capitalize: e.target.checked } : x)))}
                  >
                    计入库存成本
                  </Checkbox>
                  {f.capitalize && (
                    <Select
                      aria-label={`费用${fIdx + 1}分摊方式`}
                      value={f.manualAllocation ? 'manual' : 'auto'}
                      onChange={mode =>
                        setFees(prev =>
                          prev.map(x =>
                            x.clientId === f.clientId
                              ? {
                                  ...x,
                                  manualAllocation: mode === 'manual',
                                  allocationsRaw:
                                    mode === 'manual' && x.allocationsRaw.length !== lines.length
                                      ? lines.map(() => '0.00')
                                      : x.allocationsRaw,
                                }
                              : x
                          )
                        )
                      }
                      options={[
                        { value: 'auto', label: '按货款比例分摊' },
                        { value: 'manual', label: '手动指定每行金额' },
                      ]}
                    />
                  )}
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => setFees(prev => prev.filter(x => x.clientId !== f.clientId))}
                  />
                </div>
                {f.capitalize && f.manualAllocation && lines.length > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '6px' }}>
                    {lines.map((l, lIdx) => (
                      <div key={l.clientId} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                        <span>#{lIdx + 1} {l.productName}:</span>
                        <Input
                          size="small"
                          style={{ width: '90px' }}
                          className="tabular-nums"
                          value={f.allocationsRaw[lIdx] ?? '0.00'}
                          onChange={e =>
                            setFees(prev =>
                              prev.map(x =>
                                x.clientId === f.clientId
                                  ? {
                                      ...x,
                                      allocationsRaw: lines.map((_, idx2) =>
                                        idx2 === lIdx ? e.target.value : x.allocationsRaw[idx2] ?? '0.00'
                                      ),
                                    }
                                  : x
                              )
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Settlement & Bottom Bar */}
      <Card size="small" className="purchase-settlement-box">
        <div className="purchase-summary-grid">
          <div>
            <span>货款小计</span>
            <strong className="tabular-nums">¥{summary.goodsTotal}</strong>
          </div>
          <div>
            <span>计入成本费用</span>
            <strong className="tabular-nums">¥{summary.capitalizedFeesTotal}</strong>
          </div>
          <div>
            <span>入库总成本</span>
            <strong className="tabular-nums" style={{ color: 'var(--accent)' }}>¥{summary.costTotal}</strong>
          </div>
          <div>
            <span>供应商应付</span>
            <strong className="tabular-nums">¥{summary.payableTotal}</strong>
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>预付抵扣 (元)</label>
            <Space.Compact block>
              <Input
                aria-label="预付抵扣"
                inputMode="decimal"
                placeholder="0.00"
                value={creditRaw}
                onChange={e => setCreditRaw(e.target.value)}
              />
              <Button disabled={!paymentCalc.fullCredit} onClick={() => setCreditRaw(paymentCalc.fullCredit!)}>全抵</Button>
            </Space.Compact>
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>本次实付 (元)</label>
            <Space.Compact block>
              <Input
                aria-label="本次实付"
                inputMode="decimal"
                placeholder="0.00"
                value={paymentRaw}
                onChange={e => setPaymentRaw(e.target.value)}
              />
              <Button disabled={!paymentCalc.fullPayment} onClick={() => setPaymentRaw(paymentCalc.fullPayment!)}>全付</Button>
            </Space.Compact>
          </div>
          <div>
            <span>本单剩余未付</span>
            <strong className="tabular-nums" style={{ color: 'var(--warning)' }}>
              {paymentCalc.remaining === '—' ? '—' : `¥${paymentCalc.remaining}`}
            </strong>
          </div>
        </div>
        {paymentCalc.error && <Alert type="error" showIcon title={paymentCalc.error} style={{ marginTop: '10px' }} />}
        {!summary.valid && summary.errors.length > 0 && (
          <Alert type="warning" showIcon title={summary.errors[0]} style={{ marginTop: '10px' }} />
        )}
      </Card>

      <div className="order-bottom-actions-bar">
        <div className="order-bottom-actions-inner">
          <div className="order-bottom-summary-text">
            <span>入库成本 <strong>¥{summary.costTotal}</strong></span>
            <span>应付 <b>¥{summary.payableTotal}</b></span>
            <span>未付 <b>{paymentCalc.remaining === '—' ? '—' : `¥${paymentCalc.remaining}`}</b></span>
          </div>
          <Space>
            <Button disabled={submitting || !summary.valid} onClick={() => void handleSubmit(false)}>
              存草稿
            </Button>
            <Button
              type="primary"
              loading={submitting}
              disabled={submitting || !summary.valid || Boolean(paymentCalc.error)}
              onClick={() => void handleSubmit(true)}
            >
              确认入库
            </Button>
          </Space>
        </div>
      </div>

      {/* Batch Product Picker Modal */}
      <Modal
        open={batchModalOpen}
        title="批量选货加入采购单"
        width={640}
        onCancel={() => setBatchModalOpen(false)}
        okText={`加入所选 (${selectedBatchIds.length})`}
        onOk={async () => {
          const picked = products.filter(p => selectedBatchIds.includes(p.id));
          setBatchModalOpen(false);
          setSelectedBatchIds([]);
          for (const p of picked) {
            await addProductLine(p);
          }
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <Input
            prefix={<SearchOutlined />}
            placeholder="过滤商品名称、编码或助记码..."
            value={batchFilter}
            onChange={e => setBatchFilter(e.target.value)}
          />
          <div style={{ maxHeight: '360px', overflowY: 'auto', border: '1px solid var(--border-default)', borderRadius: '6px' }}>
            {products
              .filter(p => !batchFilter.trim() || [p.name, p.code, p.mnemonicCode].some(v => v?.toLowerCase().includes(batchFilter.trim().toLowerCase())))
              .map(p => (
                <div
                  key={p.id}
                  style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <Checkbox
                    checked={selectedBatchIds.includes(p.id)}
                    onChange={e =>
                      setSelectedBatchIds(prev => (e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id)))
                    }
                  >
                    <strong>{p.name}</strong> <span style={{ color: 'var(--text-muted)' }}>({p.code} · {p.specification || '标准'})</span>
                  </Checkbox>
                  <Tag>{p.units.find(u => u.id === p.baseUnitId)?.name}</Tag>
                </div>
              ))}
          </div>
        </div>
      </Modal>

      {/* Quick Create Supplier Modal */}
      <Modal
        open={quickSuppOpen}
        title="快速新增供应商"
        onCancel={() => setQuickSuppOpen(false)}
        footer={null}
      >
        <form onSubmit={handleQuickCreateSupplier} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
          {qsError && <Alert type="error" showIcon title={qsError} />}
          <div>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>供应商编码 *</label>
            <Input required value={qsCode} onChange={e => setQsCode(e.target.value)} placeholder="如 GYS-002" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>供应商名称 *</label>
            <Input required value={qsName} onChange={e => setQsName(e.target.value)} placeholder="如 云山商贸" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>联系人</label>
              <Input value={qsContact} onChange={e => setQsContact(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', marginBottom: '4px' }}>电话</label>
              <Input value={qsPhone} onChange={e => setQsPhone(e.target.value)} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button onClick={() => setQuickSuppOpen(false)}>取消</Button>
            <Button type="primary" htmlType="submit" loading={qsSaving}>创建并选用</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
