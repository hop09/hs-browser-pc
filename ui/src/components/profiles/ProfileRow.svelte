<!--
  ProfileRow — single table row for a profile.
  Handles open/close, edit, more (context menu), inline editing, checkbox selection.
-->
<script>
  import { runningProfiles, selectedIds, allProfiles, profileStatuses, setProfileStatus, clearProfileStatus } from '$lib/stores/profiles.js';
  import { shareModalOpen, shareTargetIds, editPanelOpen, editProfileId } from '$lib/stores/ui.js';
  import { escapeHTML, formatTime, parseOS, parseBrowser, getOSIcon, getSharedBadge } from '$lib/utils/helpers.js';
  import { saveInlineEdit } from '$lib/services/profile-service.js';
  import ContextMenu from './ContextMenu.svelte';
  import { loadProfiles } from '$lib/services/profile-service.js';

  export let profile;
  export let index;

  let showCtxMenu = false;
  let ctxAnchor = null;
  const NOTE_COLOR_STYLES = {
    gold: { bg: '#fff6d8', text: '#7c4f00', border: '#f4a51c' },
    mint: { bg: '#dcfce7', text: '#14532d', border: '#22c55e' },
    sky: { bg: '#e0f2fe', text: '#075985', border: '#0284c7' },
    violet: { bg: '#ede9fe', text: '#4c1d95', border: '#7c3aed' },
    rose: { bg: '#ffe4e6', text: '#881337', border: '#e11d48' },
    slate: { bg: '#f1f5f9', text: '#334155', border: '#64748b' }
  };

  function getNoteStyle(color) {
    const selected = NOTE_COLOR_STYLES[color] || NOTE_COLOR_STYLES.gold;
    return `--note-bg:${selected.bg};--note-text:${selected.text};--note-border:${selected.border}`;
  }

  $: isRunning = $runningProfiles.has(profile.id);
  $: isSelected = $selectedIds.has(profile.id);
  $: activityStatus = $profileStatuses.get(profile.id) || null;

  $: fp = profile.fingerprint || {};
  $: osName = parseOS(fp.userAgent || fp.platform || '');
  $: browserName = parseBrowser(fp.userAgent || '');
  $: screenRes = fp.screen ? `${fp.screen.width || '?'}×${fp.screen.height || '?'}` : null;

  // Proxy info
  $: proxyInfo = (() => {
    const p = profile.proxy;
    if (!p || !p.enabled) return null;
    return {
      type: (p.type || 'http').toUpperCase(),
      host: p.host || '',
      port: p.port || '',
      hasAuth: !!(p.username && p.password)
    };
  })();
  $: timeStr = profile.lastUsed
    ? formatTime(profile.lastUsed)
    : (profile.updatedAt ? formatTime(profile.updatedAt) : '—');
  $: tagsHTML = (profile.tags || []).slice(0, 3).map(t => `<span class="tag-chip">${escapeHTML(t)}</span>`).join('');
  $: sharedBadge = getSharedBadge(profile);
  $: isReadOnly = !!profile.sharedBy && profile.permission === 'read';

  // Inline edit
  let editOriginal = {};

  function onFocus(e) {
    const field = e.target.dataset.field;
    editOriginal[field] = e.target.textContent;
  }

  async function onBlur(e) {
    const field = e.target.dataset.field;
    const newValue = e.target.textContent.trim();
    const original = (editOriginal[field] || '').trim();
    if (newValue === original) return;
    if (field === 'name' && !newValue) {
      e.target.textContent = original || 'Untitled';
      return;
    }
    e.target.classList.add('inline-edit--saving');
    try {
      await saveInlineEdit(profile.id, field, newValue);
    } catch (err) {
      e.target.textContent = original;
      setProfileStatus(profile.id, 'error', err?.message || 'Save failed');
      setTimeout(() => clearProfileStatus(profile.id), 3000);
    } finally {
      e.target.classList.remove('inline-edit--saving');
    }
  }

  function onKeydown(e) {
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
    else if (e.key === 'Escape') {
      const field = e.target.dataset.field;
      e.target.textContent = editOriginal[field] || '';
      e.target.blur();
    }
  }

  function onPaste(e) {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text.replace(/\n/g, ' '));
  }

  // Checkbox
  function onCheck(e) {
    e.stopPropagation();
    selectedIds.update(set => {
      const next = new Set(set);
      if (e.target.checked) next.add(profile.id);
      else next.delete(profile.id);
      return next;
    });
  }

  // Actions
  let launching = false;
  let closing = false;

  async function handleOpen() {
    launching = true;
    setProfileStatus(profile.id, 'launching', 'Launching...');
    try {
      const result = await window.electronAPI.browser.launch(profile.id);
      if (result.success) {
        runningProfiles.update(s => { const n = new Set(s); n.add(profile.id); return n; });
        clearProfileStatus(profile.id);
      } else {
        console.error('Launch failed:', result.error);
        setProfileStatus(profile.id, 'error', 'Launch failed');
        setTimeout(() => clearProfileStatus(profile.id), 3000);
      }
    } catch (err) {
      console.error('Launch error:', err);
      setProfileStatus(profile.id, 'error', 'Launch error');
      setTimeout(() => clearProfileStatus(profile.id), 3000);
    }
    launching = false;
  }

  async function handleClose() {
    closing = true;
    setProfileStatus(profile.id, 'closing', 'Closing...');
    try {
      await window.electronAPI.browser.close(profile.id);
      runningProfiles.update(s => { const n = new Set(s); n.delete(profile.id); return n; });
      clearProfileStatus(profile.id);
    } catch (err) {
      console.error('Close error:', err);
      setProfileStatus(profile.id, 'error', 'Close error');
      setTimeout(() => clearProfileStatus(profile.id), 3000);
    }
    closing = false;
  }

  function handleEdit(e) {
    e.stopPropagation();
    $editProfileId = profile.id;
    $editPanelOpen = true;
  }

  function handleMore(e) {
    e.stopPropagation();
    ctxAnchor = e.currentTarget;
    showCtxMenu = !showCtxMenu;
  }
</script>

<tr class="profile-row" class:profile-row--selected={isSelected} data-id={profile.id}>
  <td class="profile-row__check">
    <label class="check-wrap">
      <input type="checkbox" class="row-checkbox" checked={isSelected} on:change={onCheck} />
      <span class="check-box"></span>
    </label>
  </td>
  <td class="profile-row__no">{index}</td>
  <td>
    <div class="profile-row__name-wrap">
      <div class="profile-row__name-line">
        <span
          class="profile-row__name inline-edit"
          contenteditable={!isReadOnly}
          spellcheck="false"
          data-field="name"
          data-id={profile.id}
          on:focus={onFocus}
          on:blur={onBlur}
          on:keydown={onKeydown}
          on:paste={onPaste}
          on:click|stopPropagation
        >{escapeHTML(profile.name)}</span>
        {#if sharedBadge}
          {@html sharedBadge}
        {/if}
      </div>
    </div>
  </td>
  <td>
    <div class="profile-row__status">
      <span class="profile-row__os" title="OS">{@html getOSIcon(osName)} {escapeHTML(osName)}</span>
      <span class="profile-row__browser" title="Browser">{escapeHTML(browserName)}</span>
      {#if screenRes}
        <span class="profile-row__screen" title="Screen">{screenRes}</span>
      {/if}
    </div>
  </td>
  <td class="profile-row__proxy-cell">
    {#if proxyInfo}
      <div class="proxy-badge proxy-badge--{proxyInfo.type.toLowerCase()}">
        <span class="proxy-badge__type">{proxyInfo.type}</span>
        <span class="proxy-badge__host" title="{proxyInfo.host}:{proxyInfo.port}">{proxyInfo.host}:{proxyInfo.port}</span>
        {#if proxyInfo.hasAuth}
          <svg class="proxy-badge__lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        {/if}
      </div>
    {:else}
      <span class="proxy-badge proxy-badge--none">Direct</span>
    {/if}
  </td>
  <td class="profile-row__comment-cell">
    <span
      class="profile-row__notes inline-edit"
      class:profile-row__notes--filled={!!profile.notes}
      contenteditable={!isReadOnly}
      spellcheck="false"
      data-field="notes"
      data-id={profile.id}
      data-placeholder="Add comment..."
      title={profile.notes || 'Add comment...'}
      style={getNoteStyle(profile.noteColor)}
      on:focus={onFocus}
      on:blur={onBlur}
      on:keydown={onKeydown}
      on:paste={onPaste}
      on:click|stopPropagation
    >{escapeHTML(profile.notes || '')}</span>
  </td>
  <td>
    <div class="profile-row__tags">
      {#if tagsHTML}
        {@html tagsHTML}
      {:else}
        <span style="color:var(--text-tertiary);font-size:11px">—</span>
      {/if}
    </div>
  </td>
  <td class="profile-row__activity-cell">
    {#if activityStatus}
      <span class="activity-badge activity-badge--{activityStatus.status}">
        {#if activityStatus.status === 'saving' || activityStatus.status === 'syncing' || activityStatus.status === 'updating' || activityStatus.status === 'launching' || activityStatus.status === 'closing' || activityStatus.status === 'downloading'}
          <span class="activity-spinner"></span>
        {/if}
        <span>{activityStatus.label}</span>
      </span>
    {:else if isRunning}
      <span class="activity-badge activity-badge--running">
        <span class="activity-dot activity-dot--running"></span>
        <span>Running</span>
      </span>
    {:else}
      <span class="activity-badge activity-badge--idle">
        <span class="activity-dot activity-dot--idle"></span>
        <span>Ready</span>
      </span>
    {/if}
  </td>
  <td>
    <div class="profile-row__actions">
      {#if launching}
        <button class="btn-open action-btn action-btn--open action-btn--launching" disabled>
          <span class="btn-open__spinner"></span><span>Opening...</span>
        </button>
      {:else if closing}
        <button class="btn-open action-btn action-btn--open action-btn--closing" disabled>
          <span class="btn-open__spinner"></span><span>Closing...</span>
        </button>
      {:else if isRunning}
        <button class="btn-open action-btn action-btn--open action-btn--running" on:click={handleClose}>
          <svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>
          <span>Running</span>
        </button>
      {:else}
        <button class="btn-open action-btn action-btn--open" on:click={handleOpen}>
          <svg viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          <span>Open</span>
        </button>
      {/if}
      <button class="action-btn action-btn--icon" on:click={handleEdit} title="Edit" disabled={isReadOnly}>
        <svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>
      <button class="action-btn action-btn--icon" on:click={handleMore} title="More">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
      </button>
      {#if showCtxMenu}
        <ContextMenu
          profile={profile}
          anchor={ctxAnchor}
          on:close={() => showCtxMenu = false}
        />
      {/if}
    </div>
  </td>
</tr>
