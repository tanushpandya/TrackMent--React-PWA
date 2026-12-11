import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import 'katex/dist/katex.min.css';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app/App';
import './styles/tokens.css';
import './styles/global.css';

// Recover automatically from stale chunk hashes after a new Vercel/PWA deployment
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const key = 'trackment_chunk_reload_ts';
  const last = Number(sessionStorage.getItem(key) || '0');
  if (Date.now() - last > 15_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

// Register PWA service worker smoothly without jarring page reloads
registerSW({
  immediate: true,
  onNeedRefresh() {
    console.log('[TrackMent PWA] Service worker update available.');
  },
  onOfflineReady() {
    console.log('[TrackMent PWA] App ready to work offline.');
  },
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Failed to find root element');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
