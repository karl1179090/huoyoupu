import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, useAuth } from '../src/context/AuthContext.js';
import { OrderPrintPreview } from '../src/pages/printing/OrderPrintPreview.js';
import '../src/styles/index.css';

function Harness() {
  const {user} = useAuth();
  const [closed, setClosed] = useState(false);
  const [changes, setChanges] = useState(0);
  const ids = location.hash.slice(1).split(',');
  return <main style={{padding: 12}}>
    {closed ? '已返回' : user && <OrderPrintPreview orderId={ids[0]!} orderIds={ids}
      onBack={() => setClosed(true)} onChanged={() => setChanges(n => n + 1)} />}
    <output hidden>{changes}</output>
  </main>;
}

createRoot(document.getElementById('root')!).render(<AuthProvider><Harness /></AuthProvider>);
