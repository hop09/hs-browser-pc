/**
 * FB Group + Page Bulk Deleter - Background Service Worker v3.1
 *
 * Responsibilities:
 *  1. Open side panel when toolbar icon is clicked
 *  2. Persist session state (deleted count, config, autoRestart flag)
 *     across page refreshes via chrome.storage.session
 *  3. Detect when supported FB tabs navigate/refresh and re-inject
 *     content script + send AUTO_START if autoRestart is on
 *  4. Relay messages between content script and side panel
 */

const RESERVED_FACEBOOK_PATHS = new Set([
  'ads', 'bookmarks', 'business', 'business_suite', 'checkpoint', 'events',
  'friends', 'gaming', 'help', 'home', 'login', 'marketplace', 'memories',
  'messages', 'notifications', 'permalink.php', 'photo.php', 'plugins',
  'privacy', 'privacy_center', 'recover', 'reel', 'reels', 'saved',
  'search', 'settings', 'stories', 'watch'
]);

function isSupportedFacebookContentUrl(rawUrl = '') {
  let url;
  try {
    url = new URL(rawUrl);
  } catch (_) {
    return false;
  }

  if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return false;

  const parts = url.pathname.split('/').filter(Boolean);
  if (!parts.length) return false;

  const first = parts[0].toLowerCase();
  if (first === 'groups') return parts.length >= 2;
  if (first === 'pages') return parts.length >= 2;
  if (first === 'profile.php') return url.searchParams.has('id');

  return !RESERVED_FACEBOOK_PATHS.has(first);
}

// ── OPEN SIDE PANEL ON ICON CLICK ───────────────────────────────────
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

// ── SESSION STATE HELPERS ────────────────────────────────────────────
// We store: { running, deleted, config, autoRestart, stuckIds: {} }
// chrome.storage.session survives service-worker restarts but NOT browser restart

async function getState() {
  const result = await chrome.storage.session.get('fbDeleterState');
  return result.fbDeleterState || {
    running    : false,
    deleted    : 0,
    config     : null,
    autoRestart: false,
    stuckIds   : {},
  };
}

async function setState(patch) {
  const current = await getState();
  await chrome.storage.session.set({ fbDeleterState: { ...current, ...patch } });
}

async function clearSession() {
  await chrome.storage.session.set({
    fbDeleterState: {
      running    : false,
      deleted    : 0,
      config     : null,
      autoRestart: false,
      stuckIds   : {},
    }
  });
}

// ── TAB NAVIGATION DETECTION ─────────────────────────────────────────
// When the supported FB page navigates (refresh, URL change), content script
// gets destroyed. We detect this and re-inject, then auto-start if needed.

chrome.webNavigation.onCommitted.addListener(async (details) => {
  // Only top-level frame, only supported FB post surfaces
  if (details.frameId !== 0) return;
  if (!isSupportedFacebookContentUrl(details.url)) return;

  const tabId = details.tabId;
  const state = await getState();

  // If there was a running session, mark it as "not running" (page is gone)
  // but keep deleted count and config so we can resume
  if (state.running) {
    await setState({ running: false });
  }

  // After navigation, wait for page to load then re-inject content script
  // We'll handle the inject in onCompleted below
}, { url: [{ hostContains: 'facebook.com' }] });

chrome.webNavigation.onCompleted.addListener(async (details) => {
  if (details.frameId !== 0) return;
  if (!isSupportedFacebookContentUrl(details.url)) return;

  const tabId = details.tabId;

  // Inject content script (it guards against double-injection itself)
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  } catch (e) {
    console.warn('[BG] Could not inject content script:', e.message);
    return;
  }

  // Brief delay so content script listener is ready
  await new Promise(r => setTimeout(r, 800));

  const state = await getState();

  // Notify side panel that page reloaded
  broadcastToSidePanel({ source: 'FB_DELETER_BG', type: 'PAGE_RELOADED', tabId });

  // Auto-restart if the flag is set and we have a config
  if (state.autoRestart && state.config) {
    console.log('[BG] Auto-restarting after page reload, deleted so far:', state.deleted);

    try {
      await chrome.tabs.sendMessage(tabId, {
        source    : 'FB_DELETER_POPUP',
        type      : 'START',
        config    : state.config,
        resumeFrom: state.deleted,   // content script uses this to continue counter
        stuckIds  : state.stuckIds || {},
      });
    } catch (e) {
      console.warn('[BG] Auto-start message failed:', e.message);
    }
  }
}, { url: [{ hostContains: 'facebook.com' }] });

// ── SIDE PANEL BROADCAST ─────────────────────────────────────────────
// The side panel registers itself; we keep its port to push messages.
let sidePanelPort = null;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'sidepanel') {
    sidePanelPort = port;
    port.onDisconnect.addListener(() => { sidePanelPort = null; });
  }
});

function broadcastToSidePanel(msg) {
  if (sidePanelPort) {
    try { sidePanelPort.postMessage(msg); } catch (e) {}
  }
}

// ── MESSAGE ROUTER ───────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  // ── From side panel / popup: get active tab ─────────────────────
  if (message.type === 'GET_ACTIVE_TAB') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      sendResponse(tabs?.[0]
        ? { tabId: tabs[0].id, url: tabs[0].url }
        : { tabId: null, url: null });
    });
    return true;
  }

  // ── From side panel: save config + autoRestart setting ──────────
  if (message.type === 'SAVE_CONFIG') {
    setState({ config: message.config, autoRestart: message.autoRestart });
    sendResponse({ ok: true });
    return false;
  }

  // ── From side panel: clear all state ───────────────────────────
  if (message.type === 'CLEAR_STATE') {
    clearSession();
    sendResponse({ ok: true });
    return false;
  }

  // ── From side panel: get current state ─────────────────────────
  if (message.type === 'GET_STATE') {
    getState().then(s => sendResponse(s));
    return true;
  }

  // ── From content script: relay to side panel + update state ────
  if (message.source === 'FB_DELETER_CONTENT') {
    // Update persisted state
    if (message.type === 'STARTED') {
      setState({ running: true, stuckIds: message.stuckIds || {} });
    } else if (message.type === 'PROGRESS') {
      setState({ deleted: message.deleted, stuckIds: message.stuckIds || {} });
    } else if (message.type === 'DONE' || message.type === 'STOPPED') {
      setState({ running: false });
    } else if (message.type === 'REFRESHING') {
      // Content script is about to trigger a page refresh
      setState({ running: false, stuckIds: message.stuckIds || {} });
    }

    // Forward to side panel
    broadcastToSidePanel(message);
    return false;
  }

  return false;
});
