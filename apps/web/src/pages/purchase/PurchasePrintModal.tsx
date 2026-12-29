import { Button, Modal, Tag } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { sumPackageQuantities } from '@huoyoupu/money';
import type { Purchase } from '../../api/types.js';
import { formatShanghaiInstant } from '../reports/reportHelpers.js';

interface Props {
  purchase: Purchase | null;
  onClose: () => void;
}

export function PurchasePrintModal({ purchase, onClose }: Props) {
  if (!purchase) return null;
  const qtyTotal = sumPackageQuantities(purchase.lines.map(l => l.quantity));
  const unpaid = (Number(purchase.payable) - Number(purchase.payment) - Number(purchase.credit)).toFixed(2);

  return (
    <Modal
      open
      width={860}
      title={`采购单打印预览 · ${purchase.purchaseNo}`}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>关闭</Button>,
        <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={() => window.print()}>
          打印采购单
        </Button>,
      ]}
    >
      <div className="purchase-print-sheet">
        <div className="purchase-print-header">
          <h2>采购入库单（管理员专用）</h2>
          <Tag color={purchase.status === 'confirmed' ? 'green' : 'gold'}>
            {purchase.status === 'confirmed' ? '已确认入库' : '草稿'}
          </Tag>
        </div>

        <div className="purchase-print-meta">
          <div><strong>采购单号：</strong>{purchase.purchaseNo}</div>
          <div><strong>供应商：</strong>{purchase.supplier.name} ({purchase.supplier.code})</div>
          <div><strong>到货时间：</strong>{formatShanghaiInstant(purchase.receivedAt)}</div>
          <div><strong>联系人/电话：</strong>{[purchase.supplier.contact, purchase.supplier.phone].filter(Boolean).join(' · ') || '—'}</div>
          <div><strong>备注：</strong>{purchase.note || '—'}</div>
        </div>

        <table className="table purchase-print-table">
          <thead>
            <tr>
              <th>#</th>
              <th>商品名称</th>
              <th>规格</th>
              <th>仓库</th>
              <th className="text-right">数量</th>
              <th>单位</th>
              <th className="text-right">基础量</th>
              <th className="text-right">进价</th>
              <th className="text-right">货款</th>
              <th className="text-right">分摊费用</th>
              <th className="text-right">入库成本</th>
            </tr>
          </thead>
          <tbody>
            {purchase.lines.map((l, i) => (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td>{l.productName} {l.gift && <Tag color="blue">赠品</Tag>}</td>
                <td>{l.specification || '—'}</td>
                <td>{l.warehouseName}</td>
                <td className="text-right tabular-nums">{String(l.quantity)}</td>
                <td>{l.unitName}</td>
                <td className="text-right tabular-nums">{l.quantityBase}</td>
                <td className="text-right tabular-nums">¥{l.unitPrice}</td>
                <td className="text-right tabular-nums">¥{l.amount}</td>
                <td className="text-right tabular-nums">¥{l.capitalizedFees}</td>
                <td className="text-right tabular-nums"><strong>¥{l.costAmount}</strong></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}><strong>合计</strong></td>
              <td className="text-right tabular-nums"><strong>{qtyTotal}</strong></td>
              <td colSpan={3} />
              <td className="text-right tabular-nums"><strong>¥{purchase.amount}</strong></td>
              <td />
              <td className="text-right tabular-nums">
                <strong>¥{purchase.lines.reduce((acc, l) => acc + Number(l.costAmount), 0).toFixed(2)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>

        {purchase.fees.length > 0 && (
          <div className="purchase-print-fees">
            <strong>采购费用明细：</strong>
            {purchase.fees.map((f, idx) => (
              <span key={idx} style={{ marginRight: '14px' }}>
                {f.name} ¥{f.amount}（{f.payee === 'supplier' ? '计入应付' : '外部支出'} · {f.capitalize ? '计入成本' : '不计成本'}）
              </span>
            ))}
          </div>
        )}

        <div className="purchase-print-summary">
          <span>货款：¥{purchase.amount}</span>
          <span>供应商应付：<strong>¥{purchase.payable}</strong></span>
          <span>预付抵扣：¥{purchase.credit}</span>
          <span>本次实付：¥{purchase.payment}</span>
          <span>剩余未付：<strong>¥{unpaid}</strong></span>
        </div>
      </div>
    </Modal>
  );
}
