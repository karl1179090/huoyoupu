import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, useAuth } from '../src/context/AuthContext.js';
import { getOrder, listOrderReturns } from '../src/api/client.js';
import type { OrderAny, SalesReturn } from '../src/api/types.js';
import { OrderEditPage } from '../src/pages/sales/OrderEditPage.js';
import { OrderReturnModal } from '../src/pages/sales/components/OrderReturnModal.js';
import { OrderReturnHistory } from '../src/pages/sales/components/OrderReturnHistory.js';
import { OrderVoidModal } from '../src/pages/sales/components/OrderVoidModal.js';
import '../src/styles/index.css';

function Harness() {
  const { role } = useAuth();
  const [order, setOrder] = useState((window as Window & { initialOrder?: OrderAny }).initialOrder!);
  const [items, setItems] = useState<SalesReturn[]>([]);
  const [action, setAction] = useState('');
  const close = () => setAction('');
  const refresh = async () => {
    const [current, records] = await Promise.all([getOrder(order.id), listOrderReturns(order.id)]);
    setOrder(current);
    setItems(records.items);
  };
  if (action === 'edit') return <OrderEditPage orderId={order.id} onBack={close}
    onRevisionSuccess={() => { close(); void refresh(); }} />;
  return <>
    <p>{role} · {order.orderNo} · {order.status} · v{order.version}</p>
    <button onClick={() => setAction('return')}>退货</button>
    <button onClick={() => setAction('void')}>作废</button>
    <button onClick={() => setAction('edit')}>编辑</button>
    <OrderReturnModal order={order} isOpen={action === 'return'} onClose={close}
      onConflict={refresh} onReturnSuccess={refresh} />
    <OrderVoidModal order={order} isOpen={action === 'void'} onClose={close}
      onConflict={refresh} onSuccess={refresh} />
    <OrderReturnHistory items={items} onRestock={() => setAction('restock')} />
    {action === 'restock' && <p>已选择返库</p>}
  </>;
}

createRoot(document.getElementById('root')!).render(<AuthProvider><Harness /></AuthProvider>);
