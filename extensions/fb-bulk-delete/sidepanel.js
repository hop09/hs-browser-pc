/**
 * FB Group + Page Bulk Deleter - Side Panel Script v3.1
 * Persistent panel: survives page refreshes, tracks session across reloads.
 */
(function () {
  'use strict';

  // ── DOM ──────────────────────────────────────────────────────────────
  const dot           = document.getElementById('dot');
  const statusText    = document.getElementById('status-text');
  const countNum      = document.getElementById('count-num');
  const statSkipped   = document.getElementById('stat-skipped');
  const statStuck     = document.getElementById('stat-stuck');
  const statTime      = document.getElementById('stat-time');
  const btnStart      = document.getElementById('btn-start');
  const btnStop       = document.getElementById('btn-stop');
  const logBox        = document.getElementById('log-box');
  const mainContent   = document.getElementById('main-content');
  const notGroup      = document.getElementById('not-group');
  const btnClear      = document.getElementById('btn-clear');
  const toggleAuto    = document.getElementById('toggle-auto');
  const refreshBanner = document.getElementById('refresh-banner');

  // ── STATE ────────────────────────────────────────────────────────────
  let tabId       = null;
  let isRunning   = false;
  let sessionStart= null;
  let timerHandle = null;
  let skippedCount= 0;
  let stuckCount  = 0;

  const RESERVED_FACEBOOK_PATHS = new Set([
    'ads', 'bookmarks', 'business', 'business_suite', 'checkpoint', 'events',
    'friends', 'gaming', 'help', 'home', 'login', 'marketplace', 'memories',
    'messages', 'notifications', 'permalink.php', 'photo.php', 'plugins',
    'privacy', 'privacy_center', 'recover', 'reel', 'reels', 'saved',
    'search', 'settings', 'stories', 'watch'
  ]);

  function getFacebookSurface(rawUrl = '') {
    let url;
    try {
      url = new URL(rawUrl);
    } catch (_) {
      return 'unsupported';
    }

    if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return 'unsupported';

    const parts = url.pathname.split('/').filter(Boolean);
    if (!parts.length) return 'unsupported';

    const first = parts[0].toLowerCase();
    if (first === 'groups' && parts.length >= 2) return 'group';
    if (first === 'pages' && parts.length >= 2) return 'page';
    if (first === 'profile.php' && url.searchParams.has('id')) return 'page';
    return RESERVED_FACEBOOK_PATHS.has(first) ? 'unsupported' : 'page';
  }

  // ── BACKGROUND PORT ──────────────────────────────────────────────────
  // Persistent connection so background can push messages to us
  const port = chrome.runtime.connect({ name: 'sidepanel' });

  port.onMessage.addListener((msg) => {
    if (!msg) return;

    // Background telling us the FB page reloaded
    if (msg.source === 'FB_DELETER_BG' && msg.type === 'PAGE_RELOADED') {
      if (isRunning) {
        showRefreshBanner();
        addLog('🔄 Page reloaded — auto-resuming…', 'warn');
      }
      return;
    }

    // Messages relayed from content script
    handleContentMsg(msg);
  });

  // ── HELPERS ──────────────────────────────────────────────────────────

  function setStatus(state, text) {
    dot.className = 'dot ' + state;
    statusText.textContent = text;
  }

  function addLog(msg, cls) {
    if (!msg) return;
    const ph = logBox.querySelector('.log-line');
    if (ph && ph.textContent === 'Waiting to connect…') logBox.innerHTML = '';

    if (!cls) {
      if (/✅|removed|done|Done|🏁|Started|▶/.test(msg)) cls = 'ok';
      else if (/⚠️|Error|🛑|⏰/.test(msg))               cls = 'err';
      else if (/🚀|Starting|▶/.test(msg))                cls = 'info';
      else if (/🔄|stuck|Stuck|refresh|ghost/.test(msg)) cls = 'warn';
    }

    const line = document.createElement('span');
    line.className = 'log-line' + (cls ? ' ' + cls : '');
    line.textContent = msg;
    logBox.appendChild(line);
    logBox.scrollTop = logBox.scrollHeight;
    while (logBox.children.length > 200) logBox.removeChild(logBox.firstChild);
  }

  function setCount(n) {
    countNum.textContent = n;
    countNum.classList.toggle('active', n > 0);
  }

  function setRunningUI(running) {
    isRunning = running;
    btnStart.disabled = running;
    btnStop.disabled  = !running;

    // Lock settings while running
    document.querySelectorAll('.settings-grid input').forEach(i => {
      i.disabled = running;
    });

    if (running) {
      if (!sessionStart) sessionStart = Date.now();
      startTimer();
      setStatus('running', 'Deleting posts…');
    } else {
      stopTimer();
      setStatus('ready', 'Ready — click Start');
    }
  }

  function startTimer() {
    if (timerHandle) return;
    timerHandle = setInterval(() => {
      if (!sessionStart) return;
      const s = Math.floor((Date.now() - sessionStart) / 1000);
      const m = Math.floor(s / 60);
      const ss = String(s % 60).padStart(2, '0');
      statTime.textContent = `${m}:${ss}`;
    }, 1000);
  }

  function stopTimer() {
    clearInterval(timerHandle);
    timerHandle = null;
  }

  function showRefreshBanner() {
    refreshBanner.style.display = 'block';
    setTimeout(() => { refreshBanner.style.display = 'none'; }, 5000);
  }

  function readConfig() {
    return {
      maxRunMinutes  : +document.getElementById('cfg-maxRunMinutes').value || 20,
      cycleDelayMs   : +document.getElementById('cfg-cycleDelayMs').value  || 2500,
      jitterMs       : +document.getElementById('cfg-jitterMs').value      || 700,
      menuDelayMs    : +document.getElementById('cfg-menuDelayMs').value   || 1500,
      menuItemDelayMs: 1200,
      confirmDelayMs : 1200,
      scrollPxAfter  : +document.getElementById('cfg-scrollPxAfter').value || 400,
      scrollDelayMs  : 1800,
      noPostRetries  : +document.getElementById('cfg-noPostRetries').value || 8,
      stuckLimit     : +document.getElementById('cfg-stuckLimit').value    || 3,
    };
  }

  // ── SEND TO CONTENT ──────────────────────────────────────────────────
  function sendToContent(msg, callback) {
    if (!tabId) { addLog('⚠️ No tab connected.', 'err'); return; }
    chrome.tabs.sendMessage(tabId, { source: 'FB_DELETER_POPUP', ...msg }, (resp) => {
      if (chrome.runtime.lastError) {
        addLog('⚠️ Page not reachable: ' + chrome.runtime.lastError.message, 'err');
        addLog('Refresh the Facebook page and try again.', 'err');
        setRunningUI(false);
        return;
      }
      if (callback) callback(resp);
    });
  }

  // ── HANDLE CONTENT MESSAGES ──────────────────────────────────────────
  function handleContentMsg(msg) {
    switch (msg.type) {

      case 'STARTED':
        setRunningUI(true);
        addLog(`▶ Started — ${msg.buttons} post(s) visible`, 'ok');
        if (msg.deleted) setCount(msg.deleted); // resumed counter
        break;

      case 'PROGRESS':
        setCount(msg.deleted);
        // Count ghost-skips: if stuckIds has entries, update stuck counter
        if (msg.stuckIds) {
          const stuckPosts = Object.keys(msg.stuckIds).length;
          statStuck.textContent = stuckCount;
        }
        break;

      case 'LOG': {
        const m = msg.message || '';
        addLog(m);
        // Track skipped ghost posts from log
        if (m.includes('already processed')) {
          skippedCount++;
          statSkipped.textContent = skippedCount;
        }
        // Track stuck events
        if (m.includes('stuck')) {
          stuckCount++;
          statStuck.textContent = stuckCount;
        }
        break;
      }

      case 'DONE':
        setRunningUI(false);
        setCount(msg.deleted);
        setStatus('done', `Done — ${msg.deleted} removed`);
        addLog(`🏁 All done! Total: ${msg.deleted}`, 'ok');
        // Clear persisted state
        chrome.runtime.sendMessage({ type: 'CLEAR_STATE' });
        break;

      case 'STOPPED':
        setRunningUI(false);
        setCount(msg.deleted);
        if (msg.reason === 'user') {
          addLog(`🛑 Stopped. Total: ${msg.deleted}`, 'err');
          setStatus('ready', `Stopped — ${msg.deleted} removed`);
        } else if (msg.reason === 'timeout') {
          addLog(`⏰ Time limit hit. Total: ${msg.deleted}`, 'warn');
          setStatus('ready', 'Time limit reached');
        }
        chrome.runtime.sendMessage({ type: 'CLEAR_STATE' });
        break;

      case 'REFRESHING':
        // Content script is about to reload the page
        showRefreshBanner();
        addLog('🔄 Refreshing page to clear stuck post…', 'warn');
        setRunningUI(false); // visually pause; will resume via background auto-start
        break;

      case 'ERROR':
        setStatus('error', 'Error');
        addLog('⚠️ ' + msg.message, 'err');
        btnStart.disabled = false;
        break;
    }
  }

  // Also listen for direct runtime messages (fallback, same-tab)
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.source !== 'FB_DELETER_CONTENT') return;
    handleContentMsg(message);
  });

  // ── INIT ─────────────────────────────────────────────────────────────
  async function init() {
    setStatus('', 'Connecting…');

    const resp = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_TAB' });
    if (!resp?.tabId) {
      setStatus('error', 'No active tab');
      addLog('⚠️ Could not detect active tab.', 'err');
      return;
    }

    tabId = resp.tabId;
    const url = resp.url || '';
    const surface = getFacebookSurface(url);

    if (surface === 'unsupported') {
      mainContent.style.display = 'none';
      notGroup.style.display = 'flex';
      setStatus('error', 'Open a group or page');
      return;
    }

    mainContent.style.display = 'flex';
    notGroup.style.display = 'none';

    // Restore persisted state from background
    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (state?.deleted) setCount(state.deleted);
    if (state?.autoRestart !== undefined) toggleAuto.checked = state.autoRestart;
    if (state?.running) {
      // A session was running (e.g. panel was closed and reopened)
      addLog('ℹ️ Session was active — reconnected.', 'warn');
    }

    // Ping content script
    chrome.tabs.sendMessage(tabId, { source: 'FB_DELETER_POPUP', type: 'PING' }, (resp) => {
      if (chrome.runtime.lastError || !resp) {
        // Inject content script
        chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }, () => {
          if (chrome.runtime.lastError) {
            addLog('⚠️ Could not inject script. Refresh the FB page.', 'err');
            setStatus('error', 'Refresh FB page');
            return;
          }
          setTimeout(pingReady, 500);
        });
        return;
      }
      applyPong(resp);
    });
  }

  function pingReady() {
    chrome.tabs.sendMessage(tabId, { source: 'FB_DELETER_POPUP', type: 'PING' }, (resp) => {
      if (chrome.runtime.lastError || !resp) {
        addLog('⚠️ Still can\'t reach page. Please refresh Facebook.', 'err');
        setStatus('error', 'Refresh FB page');
        return;
      }
      applyPong(resp);
    });
  }

  function applyPong(resp) {
    if (resp.running) {
      setRunningUI(true);
      setCount(resp.deleted || 0);
      addLog('ℹ️ Session already running.', 'warn');
    } else {
      setRunningUI(false);
    }
    const surfaceLabel = resp.surface === 'group' ? 'group' : 'page';
    setStatus('ready', `Ready on ${surfaceLabel}`);
    addLog('✅ Connected.', 'ok');
    btnStart.disabled = false;
  }

  // ── BUTTON HANDLERS ──────────────────────────────────────────────────
  btnStart.addEventListener('click', () => {
    if (isRunning) return;
    skippedCount = 0; stuckCount = 0;
    statSkipped.textContent = '0';
    statStuck.textContent   = '0';
    sessionStart = Date.now();

    const config      = readConfig();
    const autoRestart = toggleAuto.checked;

    // Save to background so auto-restart works after reload
    chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config, autoRestart });

    btnStart.disabled = true;
    sendToContent({ type: 'START', config }, (resp) => {
      if (!resp?.ok) {
        btnStart.disabled = false;
      }
    });
  });

  btnStop.addEventListener('click', () => {
    addLog('🛑 Stop requested…', 'err');
    // Also clear auto-restart so it doesn't resume after stop
    chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config: readConfig(), autoRestart: false });
    sendToContent({ type: 'STOP' });
  });

  btnClear.addEventListener('click', () => { logBox.innerHTML = ''; });

  toggleAuto.addEventListener('change', () => {
    chrome.runtime.sendMessage({
      type: 'SAVE_CONFIG',
      config: readConfig(),
      autoRestart: toggleAuto.checked,
    });
  });

  // ── START ─────────────────────────────────────────────────────────────
  init();
})();
