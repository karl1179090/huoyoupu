import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sumPackageQuantities } from '@huoyoupu/money';
import type { PrintData, PrintConfig } from '../../api/types.js';
import { formatShanghaiDate, formatShanghaiInstant } from '../reports/reportHelpers.js';
import { getPageSizeRule, getPaperDimensions, getTotalColumnsWidthMm } from './printConfigLogic.js';
import { paginatePaper, type PaperPage, type PaperRow } from './printPagination.js';
import './print-document.css';

export interface PrintDocumentProps {
  items: PrintData[];
  onReady?: (pageCount: number) => void;
  previewOnly?: boolean;
}

function paperRows({ order, config }: PrintData): PaperRow[] {
  const currency = config.layout === 'dispatch' ? '' : '¥';
  return order.lines.map((line, index) => {
    // Explicit projection, even if an administrative order reaches this component.
    const fields = {
      lineNo: String(index + 1),
      productCode: line.productCode ?? '',
      productName: line.productName,
      quantity: String(line.quantity ?? line.quantityBase),
      unitName: line.unitName,
      specification: line.specification,
      unitPrice: currency + line.unitPrice,
      netAmount: currency + line.netAmount,
      remark: line.remark,
      warehouseName: line.warehouseName,
    };
    return { cells: config.columns.map(column => fields[column.field] ?? '') };
  });
}

function paperMargin({ paper }: PrintConfig) {
  const m = paper.marginsMm;
  return m ? `${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm` : `${paper.marginMm}mm`;
}

function PaperHeader({ order, config, company }: PrintData) {
  const dispatch = config.layout === 'dispatch';
  const delivery = order.deliverySnapshot;
  const fields = {
    companyName: ['企业名称', company.name],
    companyAddress: ['企业地址', company.address],
    companyPhone: ['企业电话', company.phone],
    customerName: ['客户名称', delivery.customerName],
    customerPhone: ['客户电话', order.customerPhone],
    confirmedAt: dispatch ? ['出库日期', formatShanghaiDate(order.confirmedAt)]
      : ['确认时间', formatShanghaiInstant(order.confirmedAt)],
    orderNo: [dispatch ? '出库编号' : '订单编号', order.orderNo],
    phone: [dispatch ? '配送电话' : '收货电话', delivery.phone],
    contactName: ['联系人', delivery.contactName],
    deliveryAddress: ['收货地址', delivery.address],
  };
  return <>
    <div className="paper-title">
      {company.name || (dispatch ? '' : '货友铺')} {dispatch ? '出货单' : '销售商品配送单'}
    </div>
    {!dispatch && <div className="paper-address">电话 {company.phone || '—'}　发货地址 {company.address || '—'}</div>}
    {config.headerFields.length > 0 && <div className="paper-header" style={{
      gridTemplateRows: `repeat(${Math.ceil(config.headerFields.length / 2)}, auto)`,
    }}>
      {config.headerFields.map(key => {
        const [label, value] = fields[key] ?? [];
        return <div key={key}><b>{label}</b>　{value ?? ''}</div>;
      })}
    </div>}
  </>;
}

function Totals({ order, config, quantityTotal }: PrintData) {
  const { columns } = config;
  const quantity = quantityTotal ?? sumPackageQuantities(order.lines.map(line => line.quantity ?? line.quantityBase));
  const qty = columns.findIndex(column => column.field === 'quantity');
  const amount = columns.findIndex(column => column.field === 'netAmount');
  const span = Math.min(qty, amount);
  if (config.layout !== 'dispatch') {
    return <tr className="print-totals-summary">
      <td colSpan={columns.length}>
        商品总额 ¥{order.subtotalAmount}　整单折扣优惠 -¥{order.discountAmount}　减免抹零 -¥{order.roundOffAmount}　
        <b>应收合计 ¥{order.totalAmount}</b>
      </td>
    </tr>;
  }
  if (span < 1) return <tr className="print-totals-summary">
    <td colSpan={columns.length}>合计　数量 {quantity}　金额 {order.totalAmount}</td>
  </tr>;
  return <tr className="print-totals-summary">
    <td colSpan={span}>合计</td>
    {columns.slice(span).map(column => <td key={column.field} style={{ textAlign: column.align }}>
      {column.field === 'quantity' ? quantity : column.field === 'netAmount' ? order.totalAmount : ''}
    </td>)}
  </tr>;
}

function Signatures({ order, company, config }: PrintData) {
  const dispatch = config.layout === 'dispatch';
  const labels = {
    customerSignature: <>{dispatch ? '客户签名' : '客户签收'} <i /></>,
    deliverySignature: <>{dispatch ? '配送' : '配送发货'} <i /></>,
    issuerName: dispatch || config.footerFields ? <>开单人　{order.issuerName ?? ''}</> : <>制单经办 <i /></>,
    companyPhone: <>联系电话　{company.phone}</>,
  };
  const fields: NonNullable<PrintConfig['footerFields']> = config.footerFields ?? (dispatch
    ? ['customerSignature', 'deliverySignature', 'issuerName', 'companyPhone']
    : ['issuerName', 'deliverySignature', 'customerSignature']);
  return <div className="paper-signatures">
    {fields.map(field => <span key={field}>{labels[field]}</span>)}
  </div>;
}

function Note({ text, span }: { text?: string; span: number }) {
  return <tr className="paper-note"><td colSpan={span}><b>备注　</b><span>{text}</span></td></tr>;
}

function Sheet({ item, page, measuring }: { item: PrintData; page: PaperPage; measuring?: boolean }) {
  const { config, order } = item;
  const { columns, paper } = config;
  const { widthMm, heightMm } = getPaperDimensions(paper);
  const tableWidth = getTotalColumnsWidthMm(columns);
  const compact = heightMm <= 130;
  return <article className={`paper-sheet${measuring ? '' : ' printable-sheet'}${compact ? ' is-compact-paper' : ''}`}
    data-order-no={order.orderNo} style={{
      width: `${widthMm}mm`, height: `${heightMm}mm`, padding: paperMargin(config),
      fontSize: `${config.fontSizePt ?? (compact ? 8 : 9)}pt`,
    }}>
    <div className="paper-area">
      <div className="paper-content" style={{ width: `max(min(100%, 150mm), ${tableWidth}mm)` }}>
        <PaperHeader {...item} />
        <table style={{ width: `${tableWidth}mm` }}>
          <colgroup>{columns.map(column => <col key={column.field} style={{ width: `${column.widthMm}mm` }} />)}</colgroup>
          <thead><tr>{columns.map(column => <th key={column.field} scope="col">{column.label}</th>)}</tr></thead>
          <tbody>{page.rows.map((row, index) => row.note
            ? <Note key={index} text={row.cells[0]} span={columns.length} />
            : <tr key={index}>{columns.map((column, cell) =>
              <td key={column.field} style={{ textAlign: column.align }}>
                <div className="print-cell-long-text" style={{ minHeight: `${config.minRowHeightMm}mm` }}>{row.cells[cell]}</div>
              </td>)}</tr>)}</tbody>
          {page.final && <tfoot>
            <Totals {...item} />
            {config.showRemark && (config.layout === 'dispatch' || page.remark) &&
              <Note text={page.remark} span={columns.length} />}
          </tfoot>}
        </table>
        {page.final && <Signatures {...item} />}
      </div>
    </div>
  </article>;
}

type Layout = { items: PrintData[]; pages: {item: PrintData; page: PaperPage}[]; error?: string };

export function PrintDocument({ items, onReady, previewOnly = false }: PrintDocumentProps) {
  const probe = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>();
  const rows = useMemo(() => items.map(paperRows), [items]);
  const current = layout?.items === items ? layout : undefined;
  const config = items[0]?.config;

  useLayoutEffect(() => {
    if (!probe.current) return;
    const sheets = probe.current.children;
    try {
      const pages = items.flatMap((item, i) =>
        paginatePaper(sheets[i]!, rows[i]!, item.order.remark).map(page => ({ item, page })));
      setLayout({ items, pages });
    } catch (error) {
      setLayout({ items, pages: [], error: error instanceof Error ? error.message : '无法分页，请调整打印设置。' });
    }
  }, [items, rows]);

  useLayoutEffect(() => {
    if (!config) onReady?.(0);
    else if (current) onReady?.(current.pages.length);
  }, [config, current, onReady]);

  if (!config) return null;
  // Measure at physical size outside any scaled preview, drawer or hidden tab.
  if (!current) return createPortal(<div className="paper-probe" aria-hidden="true" ref={probe}>
    {items.map((item, i) => <Sheet key={i} item={item} measuring
      page={{ rows: rows[i]!, final: true, remark: item.order.remark }} />)}
  </div>, document.body);
  if (current.error) return <div role="alert">{current.error}</div>;
  return <>
    {items.some(item => !item.company.name?.trim() || !item.company.phone?.trim()) &&
      <div role="status">商行名称或联系电话缺失，请联系管理员补齐商行资料。</div>}
    <div className={`print-document ${previewOnly ? 'paper-preview-only' : 'print-document-output'}`}>
      {!previewOnly && <style id="dynamic-order-print-page-style">
        {`@media print { @page { size: ${getPageSizeRule(config.paper)}; margin: ${paperMargin(config)}; } }`}
      </style>}
      {current.pages.map(({ item, page }, index) => <Sheet key={index} item={item} page={page} />)}
    </div>
  </>;
}
