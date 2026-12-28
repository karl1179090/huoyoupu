import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '../src/context/AuthContext.js';
import { PrintHistory } from '../src/pages/printing/PrintResults.js';
import '../src/styles/index.css';

function Harness() {
  const [preview, setPreview] = useState('');
  const [changed, setChanged] = useState(0);
  return <div style={{ maxWidth: 920, margin: '18px auto' }}>
    <PrintHistory orderId={location.hash.slice(1)} onChanged={() => setChanged(n => n + 1)}
      onPreview={job => setPreview([job.orderRevisionId, job.templateVersionId].join('/'))} />
    <output hidden data-changes={changed}>{preview}</output>
  </div>;
}

createRoot(document.getElementById('root')!).render(<AuthProvider><Harness /></AuthProvider>);
