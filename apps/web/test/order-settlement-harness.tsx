import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, useAuth } from '../src/context/AuthContext.js';
import { getOrderSettlement } from '../src/api/client.js';
import type { OrderSettlementDetail } from '../src/api/types.js';
import { OrderSettlementPanel } from '../src/pages/sales/components/OrderSettlementPanel.js';
import '../src/styles/index.css';

function Harness() {
  const { role } = useAuth();
  // 模拟误传管理员快照，验证员工仍看不到任何结算数据。
  const [detail, setDetail] = useState((window as Window & { initialDetail?: OrderSettlementDetail }).initialDetail!);
  const [open, setOpen] = useState(true);
  const refresh = () => void getOrderSettlement(detail.orderId).then(setDetail);
  return <>
    <button onClick={() => setOpen(true)}>{role}</button>
    <button onClick={refresh}>刷新</button>
    <OrderSettlementPanel detail={detail} open={open} onClose={() => setOpen(false)}
      onChanged={refresh} />
  </>;
}

createRoot(document.getElementById('root')!).render(<AuthProvider><Harness /></AuthProvider>);
