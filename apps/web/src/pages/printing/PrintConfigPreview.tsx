import { MinusOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Space } from 'antd';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PrintData, PrintConfig } from '../../api/types.js';
import { getPaperDimensions } from './printConfigLogic.js';
import { PrintDocument } from './PrintDocument.js';

const date = '2026-12-27T02:10:00Z';
const common = {
  warehouseName: '东仓', warehouseId: 'east', unitName: '箱', unitId: 'box',
  kind: 'normal', readOnly: false, quantity: 2, quantityBase: 24, multiplierBase: 12,
  discountAllocatedAmount: '0.00', returnedQuantityBase: 0,
} as const;

const example: Omit<PrintData, 'config'> = {
  templateVersionId: 'example', templateVersionNo: 1, isCurrentOrderRevision: true,
  company: {name: '东街商行', version: 1, phone: '020-****0000', address: '示例街八号'},
  order: {
    id: 'sample', orderNo: 'XS1228008', status: 'confirmed', version: 1,
    revisionId: 'sample', revisionNo: 1, customerId: 'store', customerPhone: '138****0000',
    deliverySnapshot: {customerName: '春和便利店', phone: '137****1234', address: '示例街三号', contactName: '小方'},
    confirmedAt: date, createdAt: date, updatedAt: date, deliveryStatus: 'not_delivered',
    deliveredAt: null, issuerName: '小周', isCurrentRevision: true, currentRevisionPrintStatus: 'not_requested',
    subtotalAmount: '120.00', totalAmount: '120.00', discountAmount: '0.00', roundOffAmount: '0.00',
    returnAmount: '0.00', remark: '下午送',
    lines: [
      {...common, id: '1', productId: 'tea', productCode: '0012', productName: '茉莉绿茶', specification: '500ml',
        unitPrice: '36.00', netAmount: '72.00', subtotalAmount: '72.00', remark: '轻放'},
      {...common, id: '2', productId: 'water', productCode: '0025', productName: '山泉水', specification: '550ml',
        unitPrice: '24.00', netAmount: '48.00', subtotalAmount: '48.00', remark: ''},
    ],
  },
};

export function PrintConfigPreview({ config, pages, onReady }: {
  config: PrintConfig; pages: number; onReady: (count: number) => void;
}) {
  const items = useMemo(() => [{...example, config}], [config]);
  const {widthMm, heightMm} = getPaperDimensions(config.paper);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState<number>();
  useLayoutEffect(() => {
    const observer = new ResizeObserver(entries => setWidth(entries[0]!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const fit = Math.max(0.1, Math.min(1, Math.floor(width * 25.4 / (96 * widthMm) * 100) / 100));
  const scale = zoom ?? fit;
  return <section className="ptm-preview">
    <div className="ptm-row">
      <h4>实时预览 <small>虚拟样单</small></h4>
      <Space size={2}>
        <Button aria-label="缩小" icon={<MinusOutlined />} disabled={scale <= 0.1} onClick={() => setZoom(Math.max(.1, scale - .1))} />
        <Button type="text" title="适应宽度" onClick={() => setZoom(undefined)}>{Math.round(scale * 100)}%</Button>
        <Button aria-label="放大" icon={<PlusOutlined />} disabled={scale >= 2} onClick={() => setZoom(Math.min(2, scale + .1))} />
      </Space>
    </div>
    <div ref={box} className="ptm-stage">
      <div style={{zoom: pages ? scale : 1}}>
        <PrintDocument items={items} previewOnly onReady={onReady} />
      </div>
    </div>
    <div className="ptm-caption">{widthMm} × {heightMm} mm {pages > 0 && ' · 共 ' + pages + ' 页'}</div>
  </section>;
}
