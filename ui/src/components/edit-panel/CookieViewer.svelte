<!--
  CookieViewer — Cookie manager for a browser profile.
  Reads actual cookies from browser-data/<id>/Default/cookies.json via IPC.
  Shows cookies grouped by domain with JSON and string (header) format views.
-->
<script>
  import { onMount } from 'svelte';
  import { escapeHTML } from '$lib/utils/helpers.js';
  import { openConfirm } from '$lib/stores/confirm.js';

  export let profileId = null;
  export let cookies = [];

  let searchQuery = '';
  let viewMode = 'table'; // 'table' | 'json' | 'string'
  let expandedDomains = new Set();
  let loading = false;
  let showImport = false;
  let importText = '';
  let showAddForm = false;
  let newName = '';
  let newValue = '';
  let newDomain = '';
  let newPath = '/';

  // Group cookies by domain
  $: domainGroups = groupByDomain(filteredCookies);
  $: domainList = Object.keys(domainGroups).sort();
  $: totalDomains = Object.keys(groupByDomain(cookies)).length;

  $: filteredCookies = searchQuery.trim()
    ? cookies.filter(c =>
        (c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.domain || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.value || '').toLowerCase().includes(searchQuery.toLowerCase())
      )
    : cookies;

  function groupByDomain(list) {
    const groups = {};
    for (const c of list) {
      const domain = c.domain || 'unknown';
      if (!groups[domain]) groups[domain] = [];
      groups[domain].push(c);
    }
    return groups;
  }

  // Load cookies from disk via IPC
  export async function loadCookies() {
    if (!profileId) return;
    loading = true;
    try {
      const result = await window.electronAPI.cookies.get(profileId);
      if (Array.isArray(result)) {
        cookies = result;
      }
    } catch (e) {
      console.error('Failed to load cookies:', e);
    } finally {
      loading = false;
    }
  }

  // Save cookies back to disk
  async function saveCookies() {
    if (!profileId) return;
    try {
      await window.electronAPI.cookies.save(profileId, cookies);
    } catch (e) {
      console.error('Failed to save cookies:', e);
    }
  }

  function toggleDomain(domain) {
    if (expandedDomains.has(domain)) {
      expandedDomains.delete(domain);
    } else {
      expandedDomains.add(domain);
    }
    expandedDomains = new Set(expandedDomains);
  }

  function expandAll() {
    expandedDomains = new Set(domainList);
  }

  function collapseAll() {
    expandedDomains = new Set();
  }

  // Format cookie as Set-Cookie string
  function cookieToString(c) {
    let parts = [`${c.name}=${c.value}`];
    if (c.domain) parts.push(`Domain=${c.domain}`);
    if (c.path) parts.push(`Path=${c.path}`);
    if (c.secure) parts.push('Secure');
    if (c.httpOnly) parts.push('HttpOnly');
    if (c.sameSite && c.sameSite !== 'None') parts.push(`SameSite=${c.sameSite}`);
    if (c.expires && c.expires > 0) {
      const d = new Date(c.expires * 1000);
      parts.push(`Expires=${d.toUTCString()}`);
    }
    return parts.join('; ');
  }

  // Get header-style string for a domain group
  function domainToHeaderString(domain, domainCookies) {
    return domainCookies.map(c => `${c.name}=${c.value}`).join('; ');
  }

  // Get JSON for a domain group
  function domainToJSON(domainCookies) {
    return JSON.stringify(domainCookies, null, 2);
  }

  // Copy text to clipboard
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch { /* ignore */ }
  }

  // Import cookies from JSON or header string
  function handleImport() {
    const text = importText.trim();
    if (!text) return;

    let imported = [];

    // Try JSON first
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        imported = parsed.filter(c => c.name);
      } else if (parsed.name) {
        imported = [parsed];
      }
    } catch {
      // Try parsing as "name=value; name2=value2" header string
      const pairs = text.split(';').map(s => s.trim()).filter(Boolean);
      for (const pair of pairs) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          imported.push({
            name: pair.substring(0, eqIdx).trim(),
            value: pair.substring(eqIdx + 1).trim(),
            domain: '',
            path: '/',
            secure: false,
            httpOnly: false,
            sameSite: 'Lax'
          });
        }
      }
    }

    if (imported.length > 0) {
      cookies = [...cookies, ...imported];
      saveCookies();
      importText = '';
      showImport = false;
    }
  }

  function addCookie() {
    const name = newName.trim();
    const value = newValue.trim();
    const domain = newDomain.trim();
    if (!name) return;

    cookies = [...cookies, {
      name,
      value,
      domain,
      path: newPath.trim() || '/',
      secure: false,
      httpOnly: false,
      sameSite: 'Lax'
    }];

    saveCookies();
    newName = '';
    newValue = '';
    newDomain = '';
    newPath = '/';
    showAddForm = false;
  }

  function removeCookie(cookie) {
    const idx = cookies.indexOf(cookie);
    if (idx !== -1) {
      cookies = cookies.filter((_, i) => i !== idx);
      saveCookies();
    }
  }

  function removeDomainCookies(domain) {
    const domainCookies = domainGroups[domain] || [];
    openConfirm({
      title: `Delete ${domainCookies.length} cookie${domainCookies.length !== 1 ? 's' : ''}?`,
      message: `Remove all cookies for ${domain}?`,
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: () => {
        cookies = cookies.filter(c => (c.domain || 'unknown') !== domain);
        saveCookies();
      }
    });
  }

  function clearAll() {
    openConfirm({
      title: 'Clear all cookies?',
      message: `Remove all ${cookies.length} cookies from this profile?`,
      confirmLabel: 'Clear All',
      variant: 'danger',
      onConfirm: () => {
        cookies = [];
        saveCookies();
      }
    });
  }

  function handleAddKeydown(e) {
    if (e.key === 'Enter') { e.preventDefault(); addCookie(); }
    else if (e.key === 'Escape') showAddForm = false;
  }

  function handleImportKeydown(e) {
    if (e.key === 'Escape') showImport = false;
  }

  // Auto-load cookies when profileId changes
  $: if (profileId) loadCookies();

  onMount(() => {
    if (profileId) loadCookies();
  });
</script>

<div class="ck-viewer">
  <!-- Toolbar -->
  <div class="ck-toolbar">
    <div class="ck-search-wrap">
      <svg class="ck-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input class="ck-search" type="text" placeholder="Search cookies..." bind:value={searchQuery} />
    </div>
    <div class="ck-toolbar-actions">
      <!-- View mode toggle -->
      <div class="ck-view-toggle">
        <button class="ck-view-btn" class:ck-view-btn--active={viewMode === 'table'} on:click={() => viewMode = 'table'} title="Table view">
          <svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
        </button>
        <button class="ck-view-btn" class:ck-view-btn--active={viewMode === 'json'} on:click={() => viewMode = 'json'} title="JSON view">
          <svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3m0 8v3a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3"/></svg>
        </button>
        <button class="ck-view-btn" class:ck-view-btn--active={viewMode === 'string'} on:click={() => viewMode = 'string'} title="String view">
          <svg viewBox="0 0 24 24"><line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/></svg>
        </button>
      </div>
      <button class="ck-btn ck-btn--import" on:click={() => { showImport = !showImport; showAddForm = false; }} title="Import cookies">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
        </svg>
        <span>Import</span>
      </button>
      <button class="ck-btn ck-btn--add" on:click={() => { showAddForm = !showAddForm; showImport = false; }} title="Add cookie">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        <span>Add</span>
      </button>
      {#if cookies.length > 0}
        <button class="ck-btn ck-btn--clear" on:click={clearAll} title="Clear all cookies">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
          <span>Clear</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- Import form -->
  {#if showImport}
    <div class="ck-import-form">
      <label class="ck-import-label">Paste cookies as JSON array or header string (name=value; name2=value2)</label>
      <textarea
        class="ck-import-textarea"
        placeholder='[{{"name":"session","value":"abc123","domain":".example.com"}}]&#10;or&#10;session=abc123; token=xyz789'
        bind:value={importText}
        on:keydown={handleImportKeydown}
        rows="4"
      ></textarea>
      <div class="ck-import-actions">
        <button class="ck-btn ck-btn--confirm" on:click={handleImport}>Import</button>
        <button class="ck-btn" on:click={() => showImport = false}>Cancel</button>
      </div>
    </div>
  {/if}

  <!-- Add form -->
  {#if showAddForm}
    <div class="ck-add-form">
      <div class="ck-add-row">
        <input class="cp-input" type="text" placeholder="Cookie name" bind:value={newName} on:keydown={handleAddKeydown} />
        <input class="cp-input" type="text" placeholder="Value" bind:value={newValue} on:keydown={handleAddKeydown} />
      </div>
      <div class="ck-add-row">
        <input class="cp-input" type="text" placeholder="Domain (e.g. .example.com)" bind:value={newDomain} on:keydown={handleAddKeydown} />
        <input class="cp-input" type="text" placeholder="Path" bind:value={newPath} on:keydown={handleAddKeydown} style="flex:0 0 80px" />
        <button class="ck-btn ck-btn--confirm" on:click={addCookie}>Add</button>
      </div>
    </div>
  {/if}

  <!-- Summary -->
  <div class="ck-summary">
    <span class="ck-count">
      {cookies.length} cookie{cookies.length !== 1 ? 's' : ''} across {totalDomains} domain{totalDomains !== 1 ? 's' : ''}
      {#if searchQuery.trim() && filteredCookies.length !== cookies.length}
        <span class="ck-count-filtered">({filteredCookies.length} matched)</span>
      {/if}
    </span>
    {#if cookies.length > 0 && viewMode === 'table'}
      <div class="ck-expand-actions">
        <button class="ck-expand-btn" on:click={expandAll}>Expand All</button>
        <button class="ck-expand-btn" on:click={collapseAll}>Collapse All</button>
      </div>
    {/if}
  </div>

  <!-- Loading state -->
  {#if loading}
    <div class="ck-loading">
      <span class="ck-loading-spinner"></span>
      <span>Loading cookies...</span>
    </div>

  <!-- Empty state -->
  {:else if cookies.length === 0}
    <div class="ck-empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/>
        <path d="M8.5 8.5v.01"/><path d="M16 15.5v.01"/><path d="M12 12v.01"/><path d="M11 17v.01"/><path d="M7 14v.01"/>
      </svg>
      <span>No cookies found for this profile.</span>
      <span class="ck-empty-hint">Cookies will appear here after browsing websites or importing them.</span>
    </div>

  <!-- TABLE VIEW -->
  {:else if viewMode === 'table'}
    <div class="ck-domain-list">
      {#each domainList as domain}
        {@const domainCookies = domainGroups[domain]}
        {@const isExpanded = expandedDomains.has(domain)}
        <div class="ck-domain-group" class:ck-domain-group--expanded={isExpanded}>
          <!-- Domain header -->
          <!-- svelte-ignore a11y-click-events-have-key-events -->
          <!-- svelte-ignore a11y-no-static-element-interactions -->
          <div class="ck-domain-header" on:click={() => toggleDomain(domain)}>
            <svg class="ck-domain-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
            <span class="ck-domain-name">{escapeHTML(domain)}</span>
            <span class="ck-domain-badge">{domainCookies.length}</span>
            <div class="ck-domain-actions" on:click|stopPropagation>
              <button class="ck-domain-action" on:click={() => copyText(domainToHeaderString(domain, domainCookies))} title="Copy as string">
                <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
              <button class="ck-domain-action ck-domain-action--delete" on:click={() => removeDomainCookies(domain)} title="Delete domain cookies">
                <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </div>
          </div>

          <!-- Expanded cookie list -->
          {#if isExpanded}
            <div class="ck-domain-body">
              <table class="ck-table">
                <thead>
                  <tr>
                    <th class="ck-th-name">Name</th>
                    <th class="ck-th-value">Value</th>
                    <th class="ck-th-path">Path</th>
                    <th class="ck-th-flags">Flags</th>
                    <th class="ck-th-actions"></th>
                  </tr>
                </thead>
                <tbody>
                  {#each domainCookies as cookie}
                    <tr class="ck-row">
                      <td class="ck-cell-name" title={cookie.name}>{escapeHTML(cookie.name || '')}</td>
                      <td class="ck-cell-value" title={cookie.value}>{escapeHTML(cookie.value || '')}</td>
                      <td class="ck-cell-path">{escapeHTML(cookie.path || '/')}</td>
                      <td class="ck-cell-flags">
                        {#if cookie.secure}<span class="ck-flag ck-flag--secure">S</span>{/if}
                        {#if cookie.httpOnly}<span class="ck-flag ck-flag--http">H</span>{/if}
                        {#if cookie.sameSite && cookie.sameSite !== 'None'}<span class="ck-flag ck-flag--same">{cookie.sameSite[0]}</span>{/if}
                      </td>
                      <td class="ck-row-actions">
                        <button class="ck-row-btn" on:click={() => copyText(cookieToString(cookie))} title="Copy">
                          <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        </button>
                        <button class="ck-row-btn ck-row-btn--delete" on:click={() => removeCookie(cookie)} title="Delete">
                          <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      {/each}
    </div>

  <!-- JSON VIEW -->
  {:else if viewMode === 'json'}
    <div class="ck-format-view">
      {#each domainList as domain}
        {@const domainCookies = domainGroups[domain]}
        <div class="ck-format-block">
          <div class="ck-format-header">
            <span class="ck-format-domain">{escapeHTML(domain)}</span>
            <span class="ck-domain-badge">{domainCookies.length}</span>
            <button class="ck-copy-btn" on:click={() => copyText(domainToJSON(domainCookies))} title="Copy JSON">
              <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>Copy</span>
            </button>
          </div>
          <pre class="ck-code ck-code--json">{domainToJSON(domainCookies)}</pre>
        </div>
      {/each}
      {#if cookies.length > 0}
        <div class="ck-format-block ck-format-block--all">
          <div class="ck-format-header">
            <span class="ck-format-domain">All Cookies</span>
            <span class="ck-domain-badge">{cookies.length}</span>
            <button class="ck-copy-btn" on:click={() => copyText(JSON.stringify(cookies, null, 2))} title="Copy all JSON">
              <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>Copy All</span>
            </button>
          </div>
        </div>
      {/if}
    </div>

  <!-- STRING VIEW -->
  {:else if viewMode === 'string'}
    <div class="ck-format-view">
      {#each domainList as domain}
        {@const domainCookies = domainGroups[domain]}
        <div class="ck-format-block">
          <div class="ck-format-header">
            <span class="ck-format-domain">{escapeHTML(domain)}</span>
            <span class="ck-domain-badge">{domainCookies.length}</span>
            <button class="ck-copy-btn" on:click={() => copyText(domainToHeaderString(domain, domainCookies))} title="Copy header string">
              <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>Copy</span>
            </button>
          </div>
          <div class="ck-string-block">
            <div class="ck-string-label">Cookie Header String:</div>
            <pre class="ck-code ck-code--string">{domainToHeaderString(domain, domainCookies)}</pre>
          </div>
          <div class="ck-string-block">
            <div class="ck-string-label">Set-Cookie Format:</div>
            <pre class="ck-code ck-code--string">{domainCookies.map(c => cookieToString(c)).join('\n')}</pre>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
