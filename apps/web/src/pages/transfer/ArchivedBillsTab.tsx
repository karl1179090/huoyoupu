import { useEffect, useState } from 'react';
import { Alert, Button, Card, Descriptions, Input, Modal, Space, Tag } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import type {
  ArchivedBillDetail,
  ArchivedBillSummary,
  SpreadsheetFormat,
  SpreadsheetView,
} from '../../api/types.js';
import * as api from '../../api/client.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';

interface Props {
  initialArchivedBillId?: string;
}

interface FilterState {
  customerName?: string;
  originalNumber?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function ArchivedBillsTab({ initialArchivedBillId }: Props) {
  const [items, setItems] = useState<ArchivedBillSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  // Pending input draft vs applied query used for cursor pagination & exports
  const [customerName, setCustomerName] = useState('');
  const [originalNumber, setOriginalNumber] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<FilterState>({});

  const [detail, setDetail] = useState<ArchivedBillDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const buildDraftFilters = (): FilterState => ({
    customerName: customerName.trim() || undefined,
    originalNumber: originalNumber.trim() || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const loadBills = async (filterOverride?: FilterState, cursor?: string) => {
    const activeFilters = filterOverride ?? appliedFilters;
    if (cursor) {
      setLoadingMore(true);
    } else {
      setAppliedFilters(activeFilters);
      setLoading(true);
    }
    setError('');
    try {
      const res = await api.listArchivedBills({ ...activeFilters, limit: 50, cursor });
      setItems(prev => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : '查询留档账单失败');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadBills({});
  }, []);

  useEffect(() => {
    if (!initialArchivedBillId) return;
    void openDetail(initialArchivedBillId);
  }, [initialArchivedBillId]);

  const openDetail = async (id: string) => {
    setLoadingDetail(true);
    setError('');
    try {
      const res = await api.getArchivedBill(id);
      setDetail(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取留档明细失败');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleExport = async (view: SpreadsheetView, format: SpreadsheetFormat) => {
    setExporting(true);
    setError('');
    try {
      const file = await api.exportArchivedBillsFile({
        ...appliedFilters,
        view,
        format,
      });
      api.triggerBrowserDownload(file.blob, file.filename);
    } catch (e) {
      setError(e instanceof Error ? e.message : '导出留档账单失败');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <Alert
        type="info"
        showIcon
        title="普通留档账单仅作原始账务凭证归档查询与导出，不参与商品目录绑定、不扣减库存、不生成应收，也不计入历史价格记忆与经营报表。"
      />

      <Card size="small">
        <div className="transfer-filter-grid">
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>客户名称</label>
            <Input
              aria-label="留档客户名称"
              placeholder="模糊匹配客户名称"
              value={customerName}
              onChange={e => setCustomerName(e.target.value)}
              onPressEnter={() => void loadBills(buildDraftFilters())}
            />
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>原单号</label>
            <Input
              aria-label="留档原单号"
              placeholder="原单号"
              value={originalNumber}
              onChange={e => setOriginalNumber(e.target.value)}
              onPressEnter={() => void loadBills(buildDraftFilters())}
            />
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>账单开始日期</label>
            <Input type="date" aria-label="留档开始日期" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div>
            <label style={{ fontSize: '12px', display: 'block', marginBottom: '4px' }}>账单结束日期</label>
            <Input type="date" aria-label="留档结束日期" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
          <Space wrap>
            <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={() => void loadBills(buildDraftFilters())}>
              查询留档
            </Button>
            <Button
              onClick={() => {
                setCustomerName('');
                setOriginalNumber('');
                setDateFrom('');
                setDateTo('');
                void loadBills({});
              }}
            >
              重置
            </Button>
          </Space>
        </div>

        <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <Button size="small" icon={<DownloadOutlined />} disabled={exporting} onClick={() => void handleExport('summary', 'xlsx')}>
            导出留档汇总 (XLSX)
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={exporting} onClick={() => void handleExport('summary', 'csv')}>
            导出留档汇总 (CSV)
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={exporting} onClick={() => void handleExport('lines', 'xlsx')}>
            导出留档明细 (XLSX)
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={exporting} onClick={() => void handleExport('lines', 'csv')}>
            导出留档明细 (CSV)
          </Button>
        </div>
      </Card>

      {error && <Alert type="error" showIcon title={error} closable onClose={() => setError('')} />}

      <div className="table-container" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ width: '100%', minWidth: '820px' }}>
          <thead>
            <tr>
              <th>账单业务日</th>
              <th>留档登记时间</th>
              <th>原单号</th>
              <th>客户名称</th>
              <th className="text-right">原单金额</th>
              <th>明细行数</th>
              <th>备注</th>
              <th className="text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '28px', color: 'var(--text-subtle)' }}>
                  {loading ? '正在查询留档账单...' : '暂无匹配的留档账单'}
                </td>
              </tr>
            ) : (
              items.map(bill => (
                <tr key={bill.id}>
                  <td>{bill.billDate}</td>
                  <td style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{formatShanghaiInstant(bill.createdAt)}</td>
                  <td className="font-mono">{bill.originalNumber || '—'}</td>
                  <td style={{ fontWeight: 600 }}>{bill.customerName}</td>
                  <td className="text-right tabular-nums">¥{bill.totalAmount}</td>
                  <td>
                    <Tag color={bill.hasLines ? 'blue' : 'default'}>
                      {bill.hasLines ? '含商品明细' : '仅账单汇总'}
                    </Tag>
                  </td>
                  <td>{bill.remark || '—'}</td>
                  <td className="text-right">
                    <Button size="small" loading={loadingDetail && detail?.id === bill.id} onClick={() => void openDetail(bill.id)}>
                      查看明细
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {nextCursor && (
        <div style={{ textAlign: 'center' }}>
          <Button loading={loadingMore} onClick={() => void loadBills(appliedFilters, nextCursor)}>
            加载更多留档账单
          </Button>
        </div>
      )}

      <Modal
        open={Boolean(detail)}
        destroyOnHidden
        width={760}
        title={detail ? `留档账单详情 · ${detail.originalNumber || detail.billDate}` : ''}
        onCancel={() => setDetail(null)}
        footer={[
          <Button key="close" onClick={() => setDetail(null)}>关闭</Button>,
        ]}
      >
        {detail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label="客户名称">{detail.customerName}</Descriptions.Item>
              <Descriptions.Item label="原单号">{detail.originalNumber || '—'}</Descriptions.Item>
              <Descriptions.Item label="账单业务日">{detail.billDate}</Descriptions.Item>
              <Descriptions.Item label="留档登记时间">{formatShanghaiInstant(detail.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="原单总金额">¥{detail.totalAmount}</Descriptions.Item>
              <Descriptions.Item label="导入批次">{detail.batchId.slice(0, 8)}</Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>{detail.remark || '—'}</Descriptions.Item>
            </Descriptions>

            {detail.lines.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px', textAlign: 'center', padding: '16px' }}>
                该留档账单仅导入整单汇总，未附带逐行商品明细。
              </div>
            ) : (
              <div className="table-container" style={{ overflowX: 'auto' }}>
                <table className="table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>原表行号</th>
                      <th>商品名称</th>
                      <th>单位</th>
                      <th className="text-right">数量</th>
                      <th className="text-right">单价</th>
                      <th className="text-right">行金额</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.lines.map(l => (
                      <tr key={l.id}>
                        <td>第 {l.sourceRow} 行</td>
                        <td>{l.productName || '—'}</td>
                        <td>{l.unit || '—'}</td>
                        <td className="text-right tabular-nums">{l.quantity ?? '—'}</td>
                        <td className="text-right tabular-nums">{l.unitPrice ? `¥${l.unitPrice}` : '—'}</td>
                        <td className="text-right tabular-nums">{l.lineAmount ? `¥${l.lineAmount}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
