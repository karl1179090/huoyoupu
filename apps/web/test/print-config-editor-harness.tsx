import { createRoot } from 'react-dom/client';
import { AuthProvider } from '../src/context/AuthContext.js';
import { PrintTemplateManager } from '../src/pages/printing/PrintTemplateManager.js';
import '../src/styles/index.css';

createRoot(document.getElementById('root')!).render(
  <AuthProvider><div style={{padding: 12}}><PrintTemplateManager /></div></AuthProvider>
);
