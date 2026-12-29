import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Button, ConfigProvider, Modal, Space, Tag } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { sumPackageQuantities } from '@huoyoupu/money';
import type { LegacyPrintData, LegacyPrintJob, PrintConfig } from '../../api/types.js';
import * as api from '../../api/client.js';
import { getPageSizeRule, getPaperDimensions, getTotalColumnsWidthMm } from '../printing/printConfigLogic.js';
import { collectAllPages } from '../printing/printingLoaders.js';
import { formatShanghaiDate, formatShanghaiInstant } from '../reports/reportHelpers.js';
import '../printing/print-document.css';

interface Props {
  legacyDocumentId: string | null;
  onClose: () => void;
}

const JOB_STATUS_LABELS: Record<LegacyPrintJob['status'], { label: string; color: string }> = {
  requested: { label: '待确认', color: 'gold' },
  user_confirmed: { label: '已确认打印', color: 'green' },
  user_cancelled: { label: '已取消打印', color: 'default' },
  client_error: { label: '打印失败', color: 'red' },
};

function paperMargin(config: PrintConfig) {
  const m = config.paper.marginsMm;
  return m ? `${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm` : `${config.paper.marginMm}mm`;
}

function LegacyPaperSheet({ data, measuring }: { data: LegacyPrintData; measuring?: boolean }) {
  const { config, document: doc, company, label } = data;
  const { columns, paper } = config;
  const dispatch = config.layout === 'dispatch';
  const currency = dispatch ? '' : '¥';
  const { widthMm, heightMm } = getPaperDimensions(paper);
  const tableWidth = getTotalColumnsWidthMm(columns);
  const compact = heightMm <= 130;

  const headerMap: Record<string, [string, string]> = {
    companyName: ['企业名称', company.name],
    companyAddress: ['企业地址', company.address],
    companyPhone: ['企业电话', company.phone],
    customerName: ['客户名称', doc.partyName || '—'],
    customerPhone: ['客户电话', '—'],
    confirmedAt: ['业务日期', doc.occurredAt ? (dispatch ? formatShanghaiDate(doc.occurredAt) : formatShanghaiInstant(doc.occurredAt)) : doc.businessDate],
    orderNo: ['原单编号', doc.originalNo],
    phone: ['企业电话', company.phone || '—'],
    contactName: ['往来方', doc.partyName || '—'],
    deliveryAddress: ['单据标识', label],
  };

  const footerMap: Record<string, ReactNode> = {
    customerSignature: <>{dispatch ? '客户签名' : '客户签收'} <i /></>,
    deliverySignature: <>{dispatch ? '配送' : '配送发货'} <i /></>,
    issuerName: <>单据属性　{label}</>,
    companyPhone: <>联系电话　{company.phone}</>,
  };
  const footerFields: NonNullable<PrintConfig['footerFields']> = config.footerFields ?? (dispatch
    ? ['customerSignature', 'deliverySignature', 'issuerName', 'companyPhone']
    : ['issuerName', 'deliverySignature', 'customerSignature']);

  // Sum original printed line quantities (NEVER mix in quantityBase across package units)
  const rawQtys = doc.lines.map(l => l.quantityText.trim());
  const allPositiveNumeric = rawQtys.length > 0 && rawQtys.every(v => /^(?!0+(?:\.0+)?$)(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(v));
  let totalQtyText = '不可用';
  if (allPositiveNumeric) {
    try {
      totalQtyText = sumPackageQuantities(rawQtys);
    } catch {
      totalQtyText = '不可用';
    }
  }

  const qtyIdx = columns.findIndex(c => c.field === 'quantity');
  const amtIdx = columns.findIndex(c => c.field === 'netAmount');
  const span = Math.min(qtyIdx, amtIdx);

  return (
    <article
      className={`paper-sheet${measuring ? '' : ' printable-sheet'}${compact ? ' is-compact-paper' : ''}`}
      data-legacy-no={doc.originalNo}
      data-template-version-id={data.templateVersionId}
      style={{
        width: `${widthMm}mm`,
        minHeight: `${heightMm}mm`,
        padding: paperMargin(config),
        fontSize: `${config.fontSizePt ?? (compact ? 8 : 9)}pt`,
      }}
    >
      <div className="paper-area">
        <div className="paper-content" style={{ width: `max(min(100%, 150mm), ${tableWidth}mm)` }}>
          <div className="paper-title">
            {company.name || '货友铺'} {dispatch ? '历史出货单' : '历史销售凭据'}（{label}）
          </div>
          <div className="paper-address">
            来源：{doc.source}　原单号：{doc.originalNo}　原业务日期：{doc.businessDate}
          </div>
          {!dispatch && (
            <div className="paper-address">
              电话 {company.phone || '—'}　地址 {company.address || '—'}
            </div>
          )}
          {config.headerFields.length > 0 && (
            <div
              className="paper-header"
              style={{ gridTemplateRows: `repeat(${Math.ceil(config.headerFields.length / 2)}, auto)` }}
            >
              {config.headerFields.map(key => {
                const [lbl, val] = headerMap[key] ?? [key, ''];
                return <div key={key}><b>{lbl}</b>　{val}</div>;
              })}
            </div>
          )}
          <table style={{ width: `${tableWidth}mm` }}>
            <colgroup>
              {columns.map(col => <col key={col.field} style={{ width: `${col.widthMm}mm` }} />)}
            </colgroup>
            <thead>
              <tr>
                {columns.map(col => <th key={col.field} scope="col">{col.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((line, idx) => {
                const fieldValues: Record<string, string> = {
                  lineNo: String(line.position || idx + 1),
                  productCode: '',
                  productName: line.productName,
                  quantity: line.quantityText,
                  unitName: line.unitName || '',
                  specification: line.specification || '',
                  unitPrice: line.unitPrice !== null ? `${currency}${line.unitPrice}` : '—',
                  netAmount: line.amount !== null ? `${currency}${line.amount}` : '—',
                  remark: '',
                  warehouseName: '',
                };
                return (
                  <tr key={line.id}>
                    {columns.map(col => (
                      <td key={col.field} style={{ textAlign: col.align }}>
                        <div className="print-cell-long-text" style={{ minHeight: `${config.minRowHeightMm}mm` }}>
                          {fieldValues[col.field] ?? ''}
                        </div>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              {config.layout !== 'dispatch' || span < 1 ? (
                <tr className="print-totals-summary">
                  <td colSpan={columns.length}>
                    <b>{label}合计</b>　原单金额 {doc.amount !== null ? `¥${doc.amount}` : '—'}
                  </td>
                </tr>
              ) : (
                <tr className="print-totals-summary">
                  <td colSpan={span}>合计</td>
                  {columns.slice(span).map(col => (
                    <td key={col.field} style={{ textAlign: col.align }}>
                      {col.field === 'quantity' ? totalQtyText : col.field === 'netAmount' ? (doc.amount ?? '—') : ''}
                    </td>
                  ))}
                </tr>
              )}
              {config.showRemark && (
                <tr className="paper-note">
                  <td colSpan={columns.length}>
                    <b>说明　</b>
                    <span>{label} · 来源 {doc.source} · 原单号 {doc.originalNo}</span>
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
          <div className="paper-signatures">
            {footerFields.map(field => <span key={field}>{footerMap[field]}</span>)}
          </div>
        </div>
      </div>
    </article>
  );
}

export function LegacyPrintPreview({ legacyDocumentId, onClose }: Props) {
  const [data, setData] = useState<LegacyPrintData | null>(null);
  const [jobs, setJobs] = useState<LegacyPrintJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsReprintConfirm, setNeedsReprintConfirm] = useState(false);
  const [creatingJob, setCreatingJob] = useState(false);
  const [updatingJobId, setUpdatingJobId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  const load = async (id: string, jobId?: string) => {
    setLoading(true);
    setError('');
    setNeedsReprintConfirm(false);
    try {
      const [printData, allJobs] = await Promise.all([
        api.getLegacyPrintData(id, jobId ? { jobId } : undefined),
        collectAllPages(q => api.listLegacyPrintJobs(id, q)),
      ]);
      setData(printData);
      setJobs(allJobs);
      setSelectedJobId(jobId ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载历史单据打印预览失败');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!legacyDocumentId) {
      setData(null);
      setJobs([]);
      setSelectedJobId(null);
      setStatusMsg('');
      return;
    }
    void load(legacyDocumentId);
  }, [legacyDocumentId]);

  const handlePrint = async (reprintConfirmed = false) => {
    if (!legacyDocumentId || !data) return;
    setError('');
    setStatusMsg('');
    setCreatingJob(true);
    try {
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const job = await api.createLegacyPrintJob(legacyDocumentId, {
        templateVersionId: data.templateVersionId,
        clientPlatform: isMobile ? 'mobile_web' : 'desktop_web',
        ...(reprintConfirmed ? { reprintConfirmed: true } : {}),
      });
      setNeedsReprintConfirm(false);
      setJobs(prev => [job, ...prev]);
      setStatusMsg(`已生成历史打印任务 #${job.id.slice(0, 8)}（使用模板 v${data.templateVersionNo}）`);
      if (typeof window !== 'undefined') {
        window.print();
      }
    } catch (e) {
      if (e instanceof api.ClientError && e.status === 409) {
        setNeedsReprintConfirm(true);
      }
      setError(e instanceof Error ? e.message : '发起历史单据打印失败');
    } finally {
      setCreatingJob(false);
    }
  };

  const handleSetJobStatus = async (jobId: string, status: 'user_confirmed' | 'user_cancelled' | 'client_error') => {
    setUpdatingJobId(jobId);
    setError('');
    try {
      const updated = await api.setLegacyPrintStatus(jobId, { status, note: '' });
      setJobs(prev => prev.map(j => (j.id === updated.id ? updated : j)));
      setStatusMsg(`打印任务已更新为：${JOB_STATUS_LABELS[updated.status].label}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '更新打印状态失败');
    } finally {
      setUpdatingJobId(null);
    }
  };

  const handleSelectJobVersion = async (jobId: string) => {
    if (!legacyDocumentId) return;
    setStatusMsg('');
    await load(legacyDocumentId, jobId);
  };

  return (
    <ConfigProvider button={{ autoInsertSpace: false }}>
      <Modal
        open={Boolean(legacyDocumentId)}
        destroyOnHidden
        width={920}
        title={data ? `${data.label}打印预览 · ${data.document.originalNo}` : '历史单据打印预览'}
        onCancel={onClose}
        footer={[
          <Button key="close" onClick={onClose}>关闭</Button>,
          data && selectedJobId && (
            <Button key="default-tpl" onClick={() => legacyDocumentId && void load(legacyDocumentId)}>
              切回当前默认模板
            </Button>
          ),
          data && !needsReprintConfirm && (
            <Button
              key="print"
              type="primary"
              icon={<PrinterOutlined />}
              loading={creatingJob}
              onClick={() => void handlePrint(false)}
            >
              {selectedJobId ? `使用历史模板 v${data.templateVersionNo} 发起打印` : '发起打印'}
            </Button>
          ),
          data && needsReprintConfirm && (
            <Button key="reprint" type="primary" danger loading={creatingJob} onClick={() => void handlePrint(true)}>
              确认重打历史单据
            </Button>
          ),
        ].filter(Boolean)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {loading && <div style={{ textAlign: 'center', padding: '24px' }}>正在加载打印数据...</div>}
          {error && <Alert type={needsReprintConfirm ? 'warning' : 'error'} showIcon title={error} />}
          {statusMsg && <Alert type="success" showIcon title={statusMsg} />}

          {data && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <Space>
                  <Tag color="orange" style={{ fontWeight: 700 }}>{data.label}</Tag>
                  <Tag color={selectedJobId ? 'purple' : 'blue'}>
                    {selectedJobId ? `按历史任务模板 v${data.templateVersionNo}` : `当前默认模板 v${data.templateVersionNo}`}
                  </Tag>
                  <Tag>{data.config.paper.size} · {data.config.layout === 'dispatch' ? '出货单' : '标准配送单'}</Tag>
                </Space>
              </div>

              <div className="print-document paper-preview-only" style={{ padding: '12px', borderRadius: 6 }}>
                <LegacyPaperSheet data={data} />
              </div>

              {jobs.length > 0 && (
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>历史打印回执与原模板重打</div>
                  <div className="table-container" style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ width: '100%' }}>
                      <thead>
                        <tr>
                          <th>任务ID</th>
                          <th>模板版本ID</th>
                          <th>发起时间</th>
                          <th>状态</th>
                          <th className="text-right">操作与结果登记</th>
                        </tr>
                      </thead>
                      <tbody>
                        {jobs.map(job => {
                          const st = JOB_STATUS_LABELS[job.status];
                          const isSelected = selectedJobId === job.id;
                          return (
                            <tr key={job.id} style={{ background: isSelected ? '#eff6ff' : undefined }}>
                              <td className="font-mono">{job.id.slice(0, 8)}</td>
                              <td className="font-mono">{job.templateVersionId.slice(0, 8)}</td>
                              <td style={{ fontSize: '12px' }}>{formatShanghaiInstant(job.requestedAt)}</td>
                              <td><Tag color={st.color}>{st.label}</Tag></td>
                              <td className="text-right">
                                <Space size={4}>
                                  <Button
                                    size="small"
                                    type={isSelected ? 'primary' : 'default'}
                                    onClick={() => void handleSelectJobVersion(job.id)}
                                  >
                                    {isSelected ? '已载入此模板' : '按原模板预览/重打'}
                                  </Button>
                                  {job.status === 'requested' && (
                                    <>
                                      <Button
                                        size="small"
                                        type="primary"
                                        loading={updatingJobId === job.id}
                                        onClick={() => void handleSetJobStatus(job.id, 'user_confirmed')}
                                      >
                                        确认已打印
                                      </Button>
                                      <Button
                                        size="small"
                                        loading={updatingJobId === job.id}
                                        onClick={() => void handleSetJobStatus(job.id, 'user_cancelled')}
                                      >
                                        取消
                                      </Button>
                                      <Button
                                        size="small"
                                        danger
                                        loading={updatingJobId === job.id}
                                        onClick={() => void handleSetJobStatus(job.id, 'client_error')}
                                      >
                                        失败
                                      </Button>
                                    </>
                                  )}
                                </Space>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      {legacyDocumentId && data && typeof document !== 'undefined' && createPortal(
        <div className="print-document print-document-output legacy-print-portal-only">
          <style id="legacy-print-page-style">
            {`@media screen { .legacy-print-portal-only { display: none; } } @media print { .legacy-print-portal-only { display: block !important; } @page { size: ${getPageSizeRule(data.config.paper)}; margin: ${paperMargin(data.config)}; } }`}
          </style>
          <LegacyPaperSheet data={data} />
        </div>,
        document.body
      )}
    </ConfigProvider>
  );
}
