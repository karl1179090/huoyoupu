import { useEffect, useState } from 'react';
import { ConfigProvider, Tabs } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import type { LegacyCopy, Purchase } from '../../api/types.js';
import { PurchaseCreateTab } from './PurchaseCreateTab.js';
import { PurchaseListTab } from './PurchaseListTab.js';
import { SupplierListTab } from './SupplierListTab.js';
import { SupplierFinanceTab } from './SupplierFinanceTab.js';
import './purchase.css';

export interface PurchasePageProps {
  initialTab?: 'create' | 'list' | 'suppliers' | 'finance';
  initialPurchaseId?: string;
  initialSupplierId?: string;
  initialLegacyCopy?: LegacyCopy | null;
  onClearLegacyCopy?: () => void;
}

export function PurchasePage({
  initialTab,
  initialPurchaseId,
  initialSupplierId,
  initialLegacyCopy,
  onClearLegacyCopy,
}: PurchasePageProps) {
  const [activeTab, setActiveTab] = useState<'create' | 'list' | 'suppliers' | 'finance'>(
    initialTab ?? (initialLegacyCopy ? 'create' : initialPurchaseId ? 'list' : initialSupplierId ? 'finance' : 'create')
  );
  const [draftToEdit, setDraftToEdit] = useState<Purchase | null>(null);
  const [financeSupplierId, setFinanceSupplierId] = useState<string | undefined>(initialSupplierId);
  const [listRefresh, setListRefresh] = useState(0);

  useEffect(() => {
    if (initialLegacyCopy) setActiveTab('create');
    else if (initialPurchaseId) setActiveTab('list');
    else if (initialSupplierId) {
      setFinanceSupplierId(initialSupplierId);
      setActiveTab('finance');
    } else if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialPurchaseId, initialSupplierId, initialLegacyCopy]);

  return (
    <ConfigProvider button={{ autoInsertSpace: false }} locale={zhCN} theme={{ token: { borderRadius: 5, fontSize: 14 } }}>
      <div className="purchase-page">
        <div className="purchase-header">
          <div>
            <h1>采购入库与供应商往来</h1>
            <p>到货直接开单确认、费用按分分摊、多仓入库、采购退货及供应商往来月结</p>
          </div>
        </div>

        <Tabs
          activeKey={activeTab}
          onChange={k => setActiveTab(k as typeof activeTab)}
          items={[
            {
              key: 'create',
              label: '采购开单',
              children: (
                <PurchaseCreateTab
                  initialDraft={draftToEdit}
                  initialLegacyCopy={initialLegacyCopy}
                  refreshToken={listRefresh}
                  onClearInitialDraft={() => setDraftToEdit(null)}
                  onClearLegacyCopy={onClearLegacyCopy}
                  onDraftSavedOrConfirmed={() => setListRefresh(n => n + 1)}
                />
              ),
            },
            {
              key: 'list',
              label: '采购查询',
              children: (
                <PurchaseListTab
                  initialPurchaseId={initialPurchaseId}
                  refreshToken={listRefresh}
                  onPurchaseChanged={() => setListRefresh(n => n + 1)}
                  onEditDraft={draft => {
                    setDraftToEdit(draft);
                    setActiveTab('create');
                  }}
                />
              ),
            },
            {
              key: 'suppliers',
              label: '供应商档案',
              children: (
                <SupplierListTab
                  onSuppliersChanged={() => setListRefresh(n => n + 1)}
                  onSelectForFinance={supId => {
                    setFinanceSupplierId(supId);
                    setActiveTab('finance');
                  }}
                />
              ),
            },
            {
              key: 'finance',
              label: '供应商对账',
              children: (
                <SupplierFinanceTab
                  initialSupplierId={financeSupplierId}
                  refreshToken={listRefresh}
                  onFinanceChanged={() => setListRefresh(n => n + 1)}
                />
              ),
            },
          ]}
        />
      </div>
    </ConfigProvider>
  );
}
