import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { exposeVersionOnWindow } from './config/version';
import { registerAppShellServiceWorker } from './utils/registerSw';
import './styles/index.css';

exposeVersionOnWindow();
registerAppShellServiceWorker();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
