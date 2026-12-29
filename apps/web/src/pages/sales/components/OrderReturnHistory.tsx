import { Button, Empty, Tag } from 'antd';
import type { SalesReturn } from '../../../api/types.js';
import { useAuth } from '../../../context/AuthContext.js';
import { formatShanghaiDisplay } from '../../finance/financeLogic.js';
import './order-returns.css';

interface Props {
  items: SalesReturn[];
  onRestock: (item: SalesReturn) => void;
}

export function OrderReturnHistory({ items, onRestock }: Props) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  if (!items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无退货记录" />;
  return (
    <div className="sales-return-history">
      {items.map(item => {
        const absorbed = item.status === 'absorbed_by_void';
        const canRestock = !absorbed && item.lines.some(l =>
          l.restockDisposition === 'pending' && l.restockedQuantityBase < l.quantityBase);
        return (
          <article key={item.id}>
            <header>
              <strong>{item.returnNo}</strong>
              <time dateTime={item.confirmedAt}>{formatShanghaiDisplay(item.confirmedAt)}</time>
              <Tag color={absorbed ? 'default' : 'green'}>{absorbed ? '作废吸收' : '已确认退货'}</Tag>
              {canRestock && <Button size="small" onClick={() => onRestock(item)}>办理返库</Button>}
            </header>
            {item.lines.map(line => {
              const complete = line.restockedQuantityBase === line.quantityBase;
              const status = absorbed ? '作废后停止返库' : complete ? '已返库' :
                line.restockDisposition === 'not_returning' ? '报损不返库' :
                  line.restockedQuantityBase ? '部分返库' : '待返库';
              return (
                <div key={line.id} className="sales-return-summary">
                  <span>{line.productName || '商品未留档'} · {line.warehouseName || '仓库未留档'}
                    {line.unitName && ` · 销售单位 ${line.unitName}`}</span>
                  <span>
                    {line.quantity != null
                      ? `退 ${line.quantity} ${line.unitName || ''}（${line.quantityBase} 基础单位）`
                      : `退 ${line.quantityBase} 基础单位`}
                    {' · ¥'}{line.returnAmount}
                  </span>
                  <span>{status}（{line.restockedQuantityBase}/{line.quantityBase}）</span>
                </div>
              );
            })}
            <div>退货原因 · {item.reason || '—'}</div>
            <footer>
              <strong>退货金额 ¥{item.returnAmount}</strong>
              <span>{item.refundedAmount === '0.00' ? '未退款' : '已退款'} ¥{item.refundedAmount}</span>
              <span className="sales-return-meta">成本冲减 ¥{item.costCreditAmount}</span>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
