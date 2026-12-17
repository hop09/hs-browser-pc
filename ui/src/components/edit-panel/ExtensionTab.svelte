<script>
  import { onMount } from 'svelte';

  export let extensions = [];
  export let defaultExtensions = {};

  let loading = false;
  let builtInExtensions = [];
  let userExtensions = [];
  let builtInLoading = true;

  $: assignedUserIds = new Set((extensions || []).map((ext) => ext.id || ext.path));

  onMount(loadExtensions);

  async function loadExtensions() {
    builtInLoading = true;
    try {
      const inventory = await window.electronAPI.extensions.loadPool();
      builtInExtensions = inventory?.builtIn || [];
      userExtensions = inventory?.user || [];
      const builtInDefaults = Object.fromEntries(builtInExtensions.map((ext) => [ext.id, true]));
      defaultExtensions = {
        ...builtInDefaults,
        ...defaultExtensions,
        'fingerprint-spoofer': false
      };
    } catch (e) {
      console.error('Failed to load extensions:', e);
      builtInExtensions = [];
      userExtensions = [];
    } finally {
      builtInLoading = false;
    }
  }

  function toggleDefaultExtension(id) {
    defaultExtensions = {
      ...defaultExtensions,
      [id]: !(defaultExtensions[id] !== false)
    };
  }

  function isDefaultEnabled(id) {
    return defaultExtensions[id] !== false;
  }

  function extensionPayload(ext, enabled = true) {
    return {
      id: ext.id,
      path: ext.path,
      name: ext.name,
      version: ext.version || '',
      description: ext.description || '',
      enabled,
      addedAt: ext.addedAt || new Date().toISOString()
    };
  }

  function isUserAssigned(ext) {
    return assignedUserIds.has(ext.id) || assignedUserIds.has(ext.path);
  }

  function toggleUserExtension(ext) {
    if (isUserAssigned(ext)) {
      extensions = (extensions || []).filter((item) => item.id !== ext.id && item.path !== ext.path);
      return;
    }
    extensions = [...(extensions || []), extensionPayload(ext, true)];
  }

  function toggleUserEnabled(ext) {
    extensions = (extensions || []).map((item) =>
      item.id === ext.id || item.path === ext.path
        ? { ...item, enabled: item.enabled === false }
        : item
    );
  }

  function assignedUserEntry(ext) {
    return (extensions || []).find((item) => item.id === ext.id || item.path === ext.path);
  }

  async function handleAddExtension() {
    loading = true;
    try {
      const result = await window.electronAPI.extensions.selectFolder();
      if (result && result.path) {
        const exists = (extensions || []).some((ext) => ext.id === result.id || ext.path === result.path);
        if (!exists) {
          extensions = [...(extensions || []), extensionPayload(result, true)];
        }
        await loadExtensions();
      }
    } catch (err) {
      console.error('Failed to select extension folder:', err);
      alert(err?.message || 'Unable to add extension folder.');
    } finally {
      loading = false;
    }
  }
</script>

<div class="cp-tab-content active" data-cp-content="extensions">
  <div class="ext-builtin-section">
    <div class="ext-builtin-header">
      <div class="ext-builtin-header__left">
        <svg class="ext-builtin-header__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
        </svg>
        <span class="ext-builtin-header__title">Built-in Extensions</span>
      </div>
      <span class="ext-builtin-header__badge">{builtInExtensions.length} shipped</span>
    </div>

    {#if builtInLoading}
      <div class="ext-builtin-loading">
        <span class="btn__spinner ext-spinner"></span>
        <span>Loading extensions...</span>
      </div>
    {:else if builtInExtensions.length === 0}
      <div class="ext-builtin-empty">No built-in extensions found.</div>
    {:else}
      <div class="ext-builtin-list">
        {#each builtInExtensions as ext}
          <div class="ext-builtin-item" class:ext-builtin-item--disabled={!isDefaultEnabled(ext.id)}>
            <div class="ext-builtin-item__icon">
              {#if ext.icon}
                <img src={ext.icon} alt="" />
              {:else}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
                </svg>
              {/if}
            </div>
            <div class="ext-builtin-item__info">
              <div class="ext-builtin-item__name">{ext.name}</div>
              <div class="ext-builtin-item__meta">
                {#if ext.version}<span class="ext-builtin-item__version">v{ext.version}</span>{/if}
                {#if ext.description}<span class="ext-builtin-item__desc">{ext.description}</span>{/if}
              </div>
            </div>
            <div class="ext-builtin-item__toggle">
              <label class="cp-toggle">
                <input type="checkbox" checked={isDefaultEnabled(ext.id)} on:change={() => toggleDefaultExtension(ext.id)} />
                <span class="cp-toggle__slider"></span>
              </label>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <div class="ext-section-divider">
    <span class="ext-section-divider__label">User Extensions</span>
  </div>

  <div class="ext-info-banner">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
    <span>User extensions are stored locally. Add an unpacked extension folder containing <strong>manifest.json</strong>.</span>
  </div>

  <div class="ext-upload-area">
    <button class="ext-upload-btn" on:click={handleAddExtension} disabled={loading}>
      {#if loading}
        <span class="btn__spinner ext-spinner"></span>
        <span>Selecting...</span>
      {:else}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="17 8 12 3 7 8"/>
          <line x1="12" y1="3" x2="12" y2="15"/>
        </svg>
        <span>Add Extension Folder</span>
      {/if}
    </button>
  </div>

  <div class="ext-list-header">
    <span class="ext-list-count">{extensions.length} assigned user extension{extensions.length !== 1 ? 's' : ''}</span>
  </div>

  {#if userExtensions.length === 0}
    <div class="ext-empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
      </svg>
      <span>No user extensions added yet.</span>
    </div>
  {:else}
    <div class="ext-list">
      {#each userExtensions as ext}
        {@const assigned = isUserAssigned(ext)}
        {@const assignedEntry = assignedUserEntry(ext)}
        <div class="ext-item" class:ext-item--disabled={!assigned || assignedEntry?.enabled === false}>
          <div class="ext-item__icon">
            {#if ext.icon}
              <img src={ext.icon} alt="" />
            {:else}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
              </svg>
            {/if}
          </div>
          <div class="ext-item__info">
            <div class="ext-item__name">{ext.name}</div>
            <div class="ext-item__meta">
              {#if ext.version}<span class="ext-item__version">v{ext.version}</span>{/if}
              <span class="ext-item__path" title={ext.path}>{ext.path}</span>
            </div>
          </div>
          <div class="ext-item__actions">
            {#if assigned}
              <label class="cp-toggle" title="Enable for this profile">
                <input type="checkbox" checked={assignedEntry?.enabled !== false} on:change={() => toggleUserEnabled(ext)} />
                <span class="cp-toggle__slider"></span>
              </label>
            {/if}
            <button class="ext-item__remove" on:click={() => toggleUserExtension(ext)} title={assigned ? 'Unassign from profile' : 'Assign to profile'}>
              {#if assigned}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 12h14"/>
                </svg>
              {:else}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 5v14"/><path d="M5 12h14"/>
                </svg>
              {/if}
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
