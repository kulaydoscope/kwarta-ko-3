import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

declare global {
  interface Window {
    __KWARTAKO_MOUNTED__?: boolean;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  window.__KWARTAKO_MOUNTED__ = true;
  try {
    sessionStorage.removeItem('kwartako_boot_recovered');
  } catch {
    // ignore storage errors
  }
  createRoot(rootEl).render(
    <ErrorBoundary title="KwartaKo encountered an unexpected error" fullScreen>
      <App />
    </ErrorBoundary>
  );
}
