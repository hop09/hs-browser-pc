/**
 * Component: TitleBar
 * Reusable window controls for frameless Electron window.
 *
 * Usage from ui/js/splash.js:
 *   import { initTitleBar } from './components/titlebar.js';
 *   initTitleBar();
 */

export function initTitleBar() {
  const btnMin = document.getElementById('titlebar-minimize');
  const btnMax = document.getElementById('titlebar-maximize');
  const btnClose = document.getElementById('titlebar-close');

  if (btnMin) btnMin.addEventListener('click', () => window.electronAPI.window.minimize());
  if (btnMax) btnMax.addEventListener('click', () => window.electronAPI.window.maximize());
  if (btnClose) btnClose.addEventListener('click', () => window.electronAPI.window.close());
}
