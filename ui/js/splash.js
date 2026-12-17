/**
 * Splash Screen Logic
 * Flow: Network check → Chromium check → Download if needed → Auth check → Navigate
 */

import { initTitleBar } from './components/titlebar.js';

document.addEventListener('DOMContentLoaded', () => {
  initTitleBar();
  startSplashFlow();
});

async function startSplashFlow() {
  const msgEl = document.getElementById('splash-message');
  const loaderEl = document.getElementById('splash-loader');
  const downloadSection = document.getElementById('splash-download');
  const progressBar = document.getElementById('download-progress-bar');
  const progressPercent = document.getElementById('download-percent');
  const progressSize = document.getElementById('download-size');
  const downloadStatus = document.getElementById('download-status');

  try {
    // ── Step 1: Network Check ──
    updateMessage(msgEl, 'Checking your network connection\nand resources');
    await delay(600);

    const online = await checkNetwork();
    if (!online) {
      updateMessage(msgEl, 'No network connection detected.\nRetrying...');
      await delay(2500);
      const retryOnline = await checkNetwork();
      if (!retryOnline) {
        updateMessage(msgEl, 'Unable to connect.\nStarting in offline mode...');
        await delay(1500);
      }
    }

    // ── Step 2: Chromium Check ──
    updateMessage(msgEl, 'Checking browser engine...');
    await delay(400);

    const chromiumStatus = await window.electronAPI.chromium.status();

    if (!chromiumStatus.installed) {
      // Show download UI
      loaderEl.style.display = 'none';
      downloadSection.classList.add('visible');
      updateMessage(msgEl, 'Downloading browser engine');

      // Listen for progress
      window.electronAPI.chromium.onDownloadProgress((progress) => {
        const percent = progress.percent || 0;
        progressBar.style.width = percent + '%';
        progressPercent.textContent = percent + '%';

        if (progress.total) {
          const dlMB = (progress.downloaded / (1024 * 1024)).toFixed(1);
          const totalMB = (progress.total / (1024 * 1024)).toFixed(1);
          progressSize.textContent = `${dlMB} MB / ${totalMB} MB`;
        }

        if (percent >= 100) {
          downloadStatus.textContent = 'Extracting...';
          updateMessage(msgEl, 'Extracting browser engine');
          progressBar.classList.add('extracting');
        }
      });

      try {
        downloadStatus.textContent = 'Downloading...';
        await window.electronAPI.chromium.download();

        downloadStatus.textContent = 'Complete!';
        progressBar.style.width = '100%';
        progressPercent.textContent = '100%';
        progressBar.classList.remove('extracting');
        progressBar.classList.add('complete');
        await delay(800);
      } catch (err) {
        downloadStatus.textContent = 'Download failed';
        downloadSection.classList.add('error');
        updateMessage(msgEl, 'Failed to download browser engine.\nPlease check your connection and restart.');
        return;
      }

      // Hide download, show loader again
      downloadSection.classList.remove('visible');
      loaderEl.style.display = '';
    }

    // ── Step 3: Auth Check ──
    updateMessage(msgEl, 'Loading application...');
    await delay(500);

    const user = await window.electronAPI.auth.getUser();
    if (user) {
      window.location.href = 'dist/index.html';
    } else {
      window.location.href = 'dist/login.html';
    }

  } catch (err) {
    console.error('Splash flow error:', err);
    updateMessage(msgEl, 'Starting application...');
    await delay(800);
    window.location.href = 'dist/login.html';
  }
}

async function checkNetwork() {
  try {
    if (!navigator.onLine) return false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    await fetch('https://www.google.com/generate_204', {
      method: 'HEAD',
      mode: 'no-cors',
      signal: controller.signal
    });
    clearTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

function updateMessage(el, text) {
  if (el) el.textContent = text;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
