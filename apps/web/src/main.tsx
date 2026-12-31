import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/lilita-one/400.css';
import '@fontsource/luckiest-guy/400.css';
import '@fontsource-variable/fredoka/index.css';
import './styles/global.css';
import { App } from './App.tsx';

/**
 * After a new release the server no longer has an open page's old chunks, so the next screen it loads
 * on demand would fail. Load the new version instead, once: seeds, coins and stakes are all stored.
 */
window.addEventListener('vite:preloadError', (event) => {
  const KEY = 'beach-bingo:reloaded-at';
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
