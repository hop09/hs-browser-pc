/**
 * FB Group + Page Bulk Deleter - Content Script v3.1
 *
 * New in v3:
 *  - Post ID tracking: extract a unique fingerprint per post so we
 *    never attempt the same post twice in a session (handles ghost posts
 *    that linger on the page after deletion).
 *  - Stuck post detection: if the same post ID appears cfg.stuckLimit
 *    times in a row, trigger a page reload. Extension auto-restarts.
 *  - resumeFrom: resumes deleted counter after a page reload.
 *  - stuckIds persisted via background so they survive reloads.
 */

(function () {
  'use strict';

  if (window.__fbDeleterLoaded) return;
  window.__fbDeleterLoaded = true;

  // ── STATE ────────────────────────────────────────────────────────────
  let _running     = false;
  let _stop        = false;
  let _startTime   = null;
  let _deleted     = 0;
  let _emptyTries  = 0;

  // Set of post IDs we've already successfully deleted this session
  // (survives page scroll, does NOT survive reload — background handles that)
  const _deletedIds = new Set();

  // Map of postId → consecutive-seen count (to detect stuck posts)
  // Persisted across reloads via background state
  let _stuckIds = {};   // { [postId]: number }

  // ── HELPERS ──────────────────────────────────────────────────────────

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const RESERVED_FACEBOOK_PATHS = new Set([
    'ads', 'bookmarks', 'business', 'business_suite', 'checkpoint', 'events',
    'friends', 'gaming', 'help', 'home', 'login', 'marketplace', 'memories',
    'messages', 'notifications', 'permalink.php', 'photo.php', 'plugins',
    'privacy', 'privacy_center', 'recover', 'reel', 'reels', 'saved',
    'search', 'settings', 'stories', 'watch'
  ]);

  function detectSurface() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (!parts.length) return 'unsupported';

    const first = parts[0].toLowerCase();
    if (first === 'groups' && parts.length >= 2) return 'group';
    if (first === 'pages' && parts.length >= 2) return 'page';
    if (first === 'profile.php' && new URLSearchParams(window.location.search).has('id')) {
      return 'page';
    }

    return RESERVED_FACEBOOK_PATHS.has(first) ? 'unsupported' : 'page';
  }

  function rand(cfg) {
    return cfg.cycleDelayMs + Math.floor(Math.random() * cfg.jitterMs);
  }

  function sendStatus(type, payload = {}) {
    try {
      chrome.runtime.sendMessage({ source: 'FB_DELETER_CONTENT', type, ...payload });
    } catch (_) {}
  }

  function log(msg) {
    const s = _startTime ? Math.round((Date.now() - _startTime) / 1000) : 0;
    const line = `[${s}s | ✓${_deleted}] ${msg}`;
    console.log('[FB-Deleter]', line);
    sendStatus('LOG', { message: line });
  }

  function escapeKey() {
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', keyCode: 27,
      bubbles: true, cancelable: true,
    }));
  }

  function realClick(el) {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup',   { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('click',     { bubbles: true, cancelable: true }));
  }

  // ── POST ID EXTRACTION ───────────────────────────────────────────────
  /**
   * Given a ⋯ button element, walk up the DOM to find the post container
   * and extract a stable unique ID. We try multiple strategies:
   *
   *  1. data-id / data-story-id / data-ft attributes on ancestor divs
   *  2. An <a> href containing /permalink/ or /posts/ with a numeric ID
   *  3. The aria-label of the button itself (author name — less unique but usable)
   *  4. Fallback: position-based key (scrollY + index) — not cross-reload stable
   *     but prevents same-position retry in one session
   */
  function extractPostId(btnEl) {
    // Walk up max 20 levels looking for data attributes
    let el = btnEl;
    for (let i = 0; i < 20; i++) {
      el = el.parentElement;
      if (!el) break;

      // Facebook story/post IDs in data attributes
      const storyId = el.getAttribute('data-story-id')
                   || el.getAttribute('data-id')
                   || el.getAttribute('data-postid');
      if (storyId) return 'data:' + storyId;

      // data-ft JSON sometimes contains mf_story_key or top_level_post_id
      const ft = el.getAttribute('data-ft');
      if (ft) {
        try {
          const parsed = JSON.parse(ft);
          const key = parsed.mf_story_key || parsed.top_level_post_id || parsed.content_owner_id_new;
          if (key) return 'ft:' + key;
        } catch (_) {}
      }

      // aria-label on the post itself
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel && ariaLabel.length > 10 && el !== btnEl) {
        // skip the button's own aria-label
      }

      // Look for permalink/posts href inside this container
      const links = el.querySelectorAll('a[href]');
      for (const a of links) {
        const href = a.getAttribute('href') || '';
        try {
          const linkUrl = new URL(href, window.location.origin);
          const storyId = linkUrl.searchParams.get('story_fbid')
                       || linkUrl.searchParams.get('fbid');
          if (storyId) return 'link:' + storyId;
        } catch (_) {}

        const m = href.match(/\/(?:permalink|posts)\/([^/?#]+)/);
        if (m) return 'link:' + m[1];
        // groups/ID/permalink/NUM
        const m2 = href.match(/permalink\/([^/?#]+)/);
        if (m2) return 'link:' + m2[1];
      }
    }

    // Fallback: use the button's aria-label (contains author name + timestamp via FB)
    const label = btnEl.getAttribute('aria-label') || '';
    if (label.length > 10) return 'label:' + label.trim();

    // Last resort: positional
    return 'pos:' + Math.round(btnEl.getBoundingClientRect().top + window.scrollY);
  }

  // ── FINDERS ──────────────────────────────────────────────────────────

  function findPostMenuButtons() {
    return Array.from(document.querySelectorAll('[aria-label]')).filter(el => {
      if (!el.offsetParent) return false;
      const label = el.getAttribute('aria-label') || '';
      return label.startsWith('Actions for this post');
    });
  }

  /**
   * Find the first button that is NOT in our deleted set.
   * Returns { btn, postId } or null.
   */
  function findNextUndeleted() {
    const buttons = findPostMenuButtons();
    for (const btn of buttons) {
      const postId = extractPostId(btn);
      if (!_deletedIds.has(postId)) {
        return { btn, postId };
      }
    }
    return null;
  }

  function findVisible(keyword) {
    const kw = keyword.trim().toLowerCase();
    const selectors = [
      '[role="menuitem"]',
      '[role="option"]',
      '[role="button"]',
      '[role="dialog"] [role="button"]',
      '[role="dialog"] div[tabindex]',
      'div[tabindex="0"]',
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (!el.offsetParent) continue;
        const text = el.textContent.trim().toLowerCase();
        if (text === kw || text.startsWith(kw)) return el;
      }
    }
    return null;
  }

  function findVisibleRemove() {
    return (
      findVisible('remove post') ||
      findVisible('delete post') ||
      findVisible('move to bin') ||
      findVisible('move to trash') ||
      findVisible('move to your bin') ||
      findVisible('move to your trash')
    );
  }

  function isVisible(el) {
    return !!(el && (el.offsetParent || el.getClientRects().length));
  }

  function findButtonByText(root, labels) {
    const targets = labels.map(label => label.toLowerCase());
    const buttons = Array.from(root.querySelectorAll('[role="button"], button'));

    for (const target of targets) {
      for (const button of buttons) {
        if (!isVisible(button)) continue;
        const text = button.textContent.trim().toLowerCase();
        if (text === target) return button;
      }
    }

    return null;
  }

  function findVisibleConfirm() {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
    const dialog = dialogs[dialogs.length - 1];
    const confirmLabels = ['confirm', 'move', 'delete', 'remove'];

    if (dialog) {
      const labelledButton = findButtonByText(dialog, confirmLabels);
      if (labelledButton) return labelledButton;

      const buttons = Array.from(dialog.querySelectorAll('[role="button"], button'))
        .filter(isVisible)
        .filter(button => !/^cancel$/i.test(button.textContent.trim()));
      return buttons.pop() || null;
    }

    return findVisible('confirm') || findVisible('delete');
  }

  async function waitFor(conditionFn, timeout = 5000, interval = 200) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const result = conditionFn();
      if (result) return result;
      await sleep(interval);
    }
    return null;
  }

  // ── STUCK POST DETECTION ─────────────────────────────────────────────
  /**
   * Track how many consecutive cycles a post ID keeps appearing at the top.
   * If it exceeds cfg.stuckLimit, reload the page.
   */
  function markSeen(postId, cfg) {
    _stuckIds[postId] = (_stuckIds[postId] || 0) + 1;
    const count = _stuckIds[postId];
    if (count >= cfg.stuckLimit) {
      return true; // STUCK
    }
    return false;
  }

  function clearStuck(postId) {
    delete _stuckIds[postId];
  }

  async function triggerRefresh(reason) {
    log(`🔄 ${reason} — refreshing page (will auto-resume)...`);
    sendStatus('REFRESHING', { stuckIds: _stuckIds, deleted: _deleted });
    await sleep(800);
    window.location.reload();
  }

  // ── CORE DELETE FLOW ─────────────────────────────────────────────────

  async function deleteOnePost(cfg) {
    const next = findNextUndeleted();

    if (!next) {
      // All visible buttons are already-deleted ghosts, or no buttons at all
      const totalVisible = findPostMenuButtons().length;
      if (totalVisible > 0) {
        log(`⏭️ All ${totalVisible} visible post(s) already processed — scrolling...`);
        return 'all_deleted';
      }
      log('No posts found.');
      return 'no_buttons';
    }

    const { btn, postId } = next;

    // Check if this post is stuck (seen too many times)
    const isStuck = markSeen(postId, cfg);
    if (isStuck) {
      log(`⚠️ Post stuck ${cfg.stuckLimit}x: ${postId.slice(0, 40)}`);
      return 'stuck';
    }

    log(`🖱️ Clicking post ${postId.slice(0, 30)}… (seen ${_stuckIds[postId]}x)`);

    btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(600);
    realClick(btn);

    log('Waiting for dropdown...');
    const removeItem = await waitFor(() => findVisibleRemove(), cfg.menuDelayMs + 2000);

    if (!removeItem) {
      log('"Remove post" not found. Closing...');
      escapeKey();
      await sleep(600);
      return 'no_menu_item';
    }

    log(`Clicking "${removeItem.textContent.trim()}"...`);
    realClick(removeItem);
    await sleep(cfg.menuItemDelayMs);

    log('Waiting for confirm dialog...');
    const confirmBtn = await waitFor(() => findVisibleConfirm(), cfg.menuItemDelayMs + 3000);

    if (!confirmBtn) {
      log('Confirm not found. Closing...');
      escapeKey();
      await sleep(600);
      return 'no_confirm';
    }

    log(`Clicking "${confirmBtn.textContent.trim()}"...`);
    realClick(confirmBtn);
    await sleep(cfg.confirmDelayMs);

    // Mark as deleted so we never try it again even if it lingers
    _deletedIds.add(postId);
    clearStuck(postId);

    _deleted++;
    log(`✅ Post deleted! Total: ${_deleted}`);
    sendStatus('PROGRESS', { deleted: _deleted, stuckIds: _stuckIds });
    return 'ok';
  }

  async function scrollAndWait(cfg) {
    window.scrollBy({ top: cfg.scrollPxAfter, behavior: 'smooth' });
    await sleep(cfg.scrollDelayMs);
  }

  // ── MAIN LOOP ─────────────────────────────────────────────────────────

  async function _loop(cfg) {
    while (!_stop) {
      const elapsedMin = (Date.now() - _startTime) / 60000;
      if (elapsedMin >= cfg.maxRunMinutes) {
        log(`⏰ ${cfg.maxRunMinutes}-min limit reached.`);
        sendStatus('STOPPED', { reason: 'timeout', deleted: _deleted });
        break;
      }

      const result = await deleteOnePost(cfg);

      if (result === 'ok') {
        _emptyTries = 0;
        await scrollAndWait(cfg);
        await sleep(rand(cfg));

      } else if (result === 'stuck') {
        // Stuck post — trigger page refresh (background will auto-restart)
        await triggerRefresh('Post stuck on page after deletion');
        return; // page will reload, this loop ends

      } else if (result === 'no_buttons' || result === 'all_deleted') {
        _emptyTries++;
        log(`ℹ️ Empty attempt ${_emptyTries}/${cfg.noPostRetries}`);

        if (_emptyTries >= cfg.noPostRetries) {
          log('🏁 No more posts. All done!');
          sendStatus('DONE', { deleted: _deleted });
          break;
        }

        window.scrollBy({ top: 900, behavior: 'smooth' });
        await sleep(cfg.scrollDelayMs * 2);

      } else {
        // no_menu_item / no_confirm — skip
        log('⏭️ Skipping, trying next...');
        await scrollAndWait(cfg);
        await sleep(rand(cfg));
      }
    }

    _running = false;
    if (_stop) {
      log(`🛑 Stopped. Session total: ${_deleted}`);
      sendStatus('STOPPED', { reason: 'user', deleted: _deleted });
    }
  }

  // ── MESSAGE LISTENER ──────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.source !== 'FB_DELETER_POPUP') return false;

    if (msg.type === 'PING') {
      const surface = detectSurface();
      sendResponse({
        running : _running,
        deleted : _deleted,
        onGroup : surface === 'group',
        onPage  : surface === 'page',
        surface,
      });
      return false;
    }

    if (msg.type === 'START') {
      if (_running) {
        sendResponse({ ok: false, reason: 'already_running' });
        return false;
      }

      // Restore stuckIds from background (persisted across reload)
      if (msg.stuckIds) {
        Object.assign(_stuckIds, msg.stuckIds);
      }

      // Resume counter after page reload
      if (msg.resumeFrom) {
        _deleted = msg.resumeFrom;
      }

      const cfg = {
        stuckLimit    : msg.config.stuckLimit    || 3,
        ...msg.config,
        menuItemDelayMs: msg.config.menuItemDelayMs || 1200,
        confirmDelayMs : msg.config.confirmDelayMs  || 1200,
        scrollDelayMs  : msg.config.scrollDelayMs   || 1800,
      };

      const surface = detectSurface();
      if (surface === 'unsupported') {
        sendStatus('ERROR', {
          message: 'Open a Facebook Group or Page posts view first.',
        });
        sendResponse({ ok: false, reason: 'unsupported_surface' });
        return false;
      }

      const buttons = findPostMenuButtons();
      if (!buttons.length) {
        sendStatus('ERROR', {
          message: 'No posts found. Scroll so posts are visible, be an admin, and use Facebook in English.',
        });
        sendResponse({ ok: false, reason: 'no_buttons' });
        return false;
      }

      _running    = true;
      _stop       = false;
      _startTime  = Date.now();
      _emptyTries = 0;

      sendStatus('STARTED', { buttons: buttons.length, deleted: _deleted, stuckIds: _stuckIds });
      log(`▶ Starting — ${buttons.length} post(s) visible, ${_deleted} already removed this session`);

      _loop(cfg);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'STOP') {
      _stop = true;
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  console.log('[FB-Deleter v3] Content script ready on', window.location.pathname);
})();
