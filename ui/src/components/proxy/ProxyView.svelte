<!--
  ProxyView — Proxy Manager: import, test, assign, and monitor proxies.
-->
<script>
  import { onMount, onDestroy } from 'svelte';
  import { allProfiles } from '$lib/stores/profiles.js';
  import CustomSelect from '../shared/CustomSelect.svelte';

  // ─── Proxy Pool State ───
  let proxyList = [];       // Array of saved proxy objects plus check metadata.
  let selectedProxies = new Set();
  let checkingAll = false;
  let checkProgress = { done: 0, total: 0 };

  // ─── Import State ───
  let showImport = false;
  let importText = '';
  let importType = 'http';

  // ─── Add Single Proxy State ───
  let showAddForm = false;
  let addForm = { type: 'http', host: '', port: '', username: '', password: '' };

  // ─── Assign State ───
  let assignBusy = false;
  let assigningProxyId = null;   // proxyList id whose row shows the inline assign dropdown
  let assignDropdownValue = '';  // selected profileId in the pool-tab assign dropdown

  // ─── Profile Tab Assign State ───
  let profileAssignValue = {};   // { [profileId]: poolProxyId (number) }

  // ─── View Tab ───
  let activeTab = 'pool';  // 'pool' | 'profiles'

  // ─── Search / Filter ───
  let searchQuery = '';
  let filterStatus = 'all'; // 'all' | 'live' | 'dead' | 'unchecked'

  $: filteredProxies = proxyList.filter(p => {
    if (filterStatus === 'live' && p.status !== 'live') return false;
    if (filterStatus === 'dead' && p.status !== 'dead') return false;
    if (filterStatus === 'unchecked' && p.status !== 'unchecked') return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return p.host.toLowerCase().includes(q)
        || p.country?.toLowerCase().includes(q)
        || p.countryName?.toLowerCase().includes(q)
        || p.city?.toLowerCase().includes(q)
        || p.region?.toLowerCase().includes(q)
        || p.timezone?.toLowerCase().includes(q)
        || p.isp?.toLowerCase().includes(q)
        || p.ip?.includes(q);
    }
    return true;
  });

  // ─── Profile Proxy Overview ───
  $: profileProxies = ($allProfiles || []).map(p => ({
    id: p.id,
    name: p.name,
    proxy: p.proxy || { enabled: false },
    hasProxy: p.proxy?.enabled && p.proxy?.host
  }));

  $: liveCount = proxyList.filter(p => p.status === 'live').length;
  $: deadCount = proxyList.filter(p => p.status === 'dead').length;
  $: uncheckedCount = proxyList.filter(p => p.status === 'unchecked').length;
  $: profilesWithProxy = profileProxies.filter(p => p.hasProxy).length;

  let nextId = 1;
  let unlistenProgress = null;
  let poolLoaded = false;
  let persistTimer = null;
  let lastPersistKey = '';

  // ─── Helpers ───
  function getProfileName(profileId) {
    const profile = ($allProfiles || []).find(p => p.id === profileId);
    return profile ? profile.name : String(profileId);
  }

  /** Returns true if the profile's current proxy host:port isn't in the pool. */
  function isManualProxy(pp) {
    if (!pp.hasProxy) return false;
    return !proxyList.some(
      p => p.host === pp.proxy.host && String(p.port) === String(pp.proxy.port)
    );
  }

  function getProxyKey(proxy) {
    return [
      proxy.type || 'http',
      (proxy.host || '').toLowerCase(),
      proxy.port,
      proxy.username || '',
      proxy.password || ''
    ].join('|');
  }

  function geoFields(proxy = {}) {
    const locationDisplay = proxy.locationDisplay || [proxy.city, proxy.region, proxy.countryName || proxy.country]
      .filter(Boolean)
      .join(', ');

    return {
      ip: proxy.ip || null,
      country: proxy.country || null,
      countryName: proxy.countryName || null,
      region: proxy.region || null,
      city: proxy.city || null,
      lat: proxy.lat ?? null,
      lng: proxy.lng ?? null,
      timezone: proxy.timezone || null,
      timezoneSource: proxy.timezoneSource || null,
      isp: proxy.isp || null,
      org: proxy.org || null,
      locationDisplay: locationDisplay || null,
      geoError: proxy.geoError || null
    };
  }

  function displayCountry(proxy = {}) {
    if (proxy.countryName && proxy.country && proxy.countryName !== proxy.country) {
      return `${proxy.countryName} (${proxy.country})`;
    }
    return proxy.countryName || proxy.country || '—';
  }

  function displayLocation(proxy = {}) {
    return proxy.locationDisplay || [proxy.city, proxy.region, proxy.countryName || proxy.country]
      .filter(Boolean)
      .join(', ') || '—';
  }

  async function persistPoolNow(list = proxyList) {
    if (!poolLoaded || !window.electronAPI?.proxy?.savePool) return;
    try {
      await window.electronAPI.proxy.savePool(list);
    } catch (err) {
      console.error('Failed to persist proxy pool:', err);
    }
  }

  function schedulePersist() {
    if (!poolLoaded || !window.electronAPI?.proxy?.savePool) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistPoolNow();
    }, 150);
  }

  $: if (poolLoaded) {
    const persistKey = JSON.stringify(proxyList);
    if (persistKey !== lastPersistKey) {
      lastPersistKey = persistKey;
      schedulePersist();
    }
  }

  onMount(() => {
    // Listen for batch check progress
    if (window.electronAPI?.proxy?.onCheckProgress) {
      unlistenProgress = window.electronAPI.proxy.onCheckProgress((progress) => {
        checkProgress = progress;
      });
    }

    (async () => {
      try {
        const result = await window.electronAPI?.proxy?.loadPool?.();
        const stored = result?.success === false ? [] : (result?.proxies || []);
        if (Array.isArray(stored)) {
          proxyList = stored.map((proxy, index) => ({
            id: Number.isInteger(proxy.id) ? proxy.id : index + 1,
            type: proxy.type || 'http',
            host: proxy.host,
            port: proxy.port,
            username: proxy.username || '',
            password: proxy.password || '',
            status: proxy.status === 'checking' ? 'unchecked' : (proxy.status || 'unchecked'),
            ...geoFields(proxy),
            latency: proxy.latency ?? null,
            assignedTo: Array.isArray(proxy.assignedTo) ? proxy.assignedTo : []
          }));
          nextId = Math.max(0, ...proxyList.map(proxy => proxy.id || 0)) + 1;
          lastPersistKey = JSON.stringify(proxyList);
        }
      } catch (err) {
        console.error('Failed to load proxy pool:', err);
      } finally {
        poolLoaded = true;
      }
    })();
  });

  onDestroy(() => {
    if (typeof unlistenProgress === 'function') unlistenProgress();
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      persistPoolNow();
    }
  });

  // ─── Import Proxies ───
  async function handleImport() {
    if (!importText.trim()) return;

    try {
      const importResult = await window.electronAPI.proxy.parseList(importText.trim());
      if (importResult?.success === false) {
        throw new Error(importResult.error || 'Unable to parse proxies');
      }
      const parsed = Array.isArray(importResult) ? importResult : (importResult?.proxies || []);
      if (!parsed || parsed.length === 0) {
        alert('No valid proxies found. Supported formats:\nhost:port\nhost:port:user:pass\ntype://host:port\ntype://user:pass@host:port');
        return;
      }

      const newProxies = parsed.map(p => ({
        id: nextId++,
        type: p.typeExplicit ? p.type : importType,
        host: p.host,
        port: p.port,
        username: p.username || '',
        password: p.password || '',
        status: 'unchecked',
        ...geoFields({}),
        latency: null,
        assignedTo: []
      }));

      // Deduplicate against existing
      const existingKeys = new Set(proxyList.map(getProxyKey));
      const unique = newProxies.filter(p => !existingKeys.has(getProxyKey(p)));

      proxyList = [...proxyList, ...unique];
      importText = '';
      showImport = false;
    } catch (err) {
      alert(`Import error: ${err.message}`);
    }
  }

  // ─── Add Single Proxy ───
  function handleAddProxy() {
    const host = (addForm.host || '').trim();
    const port = parseInt(addForm.port, 10);
    if (!host) { alert('Host is required.'); return; }
    if (!port || port < 1 || port > 65535) { alert('Valid port (1–65535) is required.'); return; }

    const newProxy = {
      id: nextId++,
      type: addForm.type || 'http',
      host,
      port,
      username: (addForm.username || '').trim(),
      password: (addForm.password || '').trim(),
      status: 'unchecked',
      ...geoFields({}),
      latency: null,
      assignedTo: []
    };

    const existingKeys = new Set(proxyList.map(getProxyKey));
    if (existingKeys.has(getProxyKey(newProxy))) {
      alert('This proxy already exists in the pool.');
      return;
    }

    proxyList = [...proxyList, newProxy];
    addForm = { type: 'http', host: '', port: '', username: '', password: '' };
    showAddForm = false;
  }

  // ─── Assign Profile → Proxy (shared by pool tab and profiles tab) ───
  async function assignProfileToProxy(proxy, profileId) {
    if (assignBusy || !profileId) return;
    assignBusy = true;
    try {
      await window.electronAPI.profiles.update(profileId, {
        proxy: {
          enabled: true,
          type: proxy.type,
          host: proxy.host,
          port: proxy.port,
          username: proxy.username || '',
          password: proxy.password || ''
        }
      });

      // Update allProfiles store locally
      allProfiles.update(profiles => profiles.map(p =>
        p.id === profileId
          ? { ...p, proxy: { enabled: true, type: proxy.type, host: proxy.host, port: proxy.port, username: proxy.username || '', password: proxy.password || '' } }
          : p
      ));

      // Move profileId: remove from all proxies, add only to this one
      proxyList = proxyList.map(p => {
        const cleaned = (p.assignedTo || []).filter(id => id !== profileId);
        return p.id === proxy.id
          ? { ...p, assignedTo: [...cleaned, profileId] }
          : { ...p, assignedTo: cleaned };
      });

      assigningProxyId = null;
      assignDropdownValue = '';
    } catch (err) {
      console.error('Failed to assign profile:', err);
      alert('Failed to assign: ' + err.message);
    } finally {
      assignBusy = false;
    }
  }

  // ─── Unassign Profile from its proxy ───
  async function unassignProfile(profileId) {
    if (assignBusy) return;
    assignBusy = true;
    try {
      await window.electronAPI.profiles.update(profileId, {
        proxy: { enabled: false, host: '', port: '', type: 'http', username: '', password: '' }
      });

      allProfiles.update(profiles => profiles.map(p =>
        p.id === profileId
          ? { ...p, proxy: { enabled: false, host: '', port: '', type: 'http', username: '', password: '' } }
          : p
      ));

      proxyList = proxyList.map(p => ({
        ...p,
        assignedTo: (p.assignedTo || []).filter(id => id !== profileId)
      }));
    } catch (err) {
      console.error('Failed to unassign profile:', err);
      alert('Failed to unassign: ' + err.message);
    } finally {
      assignBusy = false;
    }
  }

  // ─── Check Single Proxy ───
  async function checkSingleProxy(proxy) {
    const idx = proxyList.findIndex(p => p.id === proxy.id);
    if (idx === -1) return;

    proxyList[idx] = { ...proxyList[idx], status: 'checking' };
    proxyList = proxyList;

    try {
      const result = await window.electronAPI.proxy.check({
        enabled: true,
        type: proxy.type,
        host: proxy.host,
        port: proxy.port,
        username: proxy.username,
        password: proxy.password
      });

      proxyList[idx] = {
        ...proxyList[idx],
        status: result?.alive === true ? 'live' : 'dead',
        ...geoFields(result || {}),
        latency: result?.latency ?? result?.responseTime ?? null
      };
    } catch {
      proxyList[idx] = { ...proxyList[idx], status: 'dead' };
    }

    proxyList = proxyList;
  }

  // ─── Check All Proxies ───
  async function checkAllProxies() {
    if (checkingAll) return;
    checkingAll = true;

    const toCheck = proxyList.filter(p => p.status !== 'checking');
    checkProgress = { done: 0, total: toCheck.length };

    // Mark all as checking
    proxyList = proxyList.map(p => ({ ...p, status: 'checking' }));

    try {
      const configs = toCheck.map(p => ({
        enabled: true,
        type: p.type,
        host: p.host,
        port: p.port,
        username: p.username,
        password: p.password
      }));

      const checkResult = await window.electronAPI.proxy.checkMany(configs);
      if (checkResult?.success === false) {
        throw new Error(checkResult.error || 'Unable to check proxies');
      }
      const results = Array.isArray(checkResult) ? checkResult : (checkResult?.results || []);

      if (results && Array.isArray(results)) {
        results.forEach((result, i) => {
          const proxyIdx = proxyList.findIndex(p => p.id === toCheck[i].id);
          if (proxyIdx !== -1) {
            proxyList[proxyIdx] = {
              ...proxyList[proxyIdx],
              status: result?.alive === true ? 'live' : 'dead',
              ...geoFields(result || {}),
              latency: result?.latency ?? result?.responseTime ?? null
            };
          }
        });
        proxyList = proxyList;
      }
    } catch (err) {
      console.error('Batch check error:', err);
      proxyList = proxyList.map(p => p.status === 'checking' ? { ...p, status: 'dead' } : p);
    } finally {
      checkingAll = false;
      checkProgress = { done: 0, total: 0 };
    }
  }

  // ─── Remove Proxies ───
  function removeSelected() {
    proxyList = proxyList.filter(p => !selectedProxies.has(p.id));
    selectedProxies = new Set();
  }

  function removeProxy(id) {
    proxyList = proxyList.filter(p => p.id !== id);
    const next = new Set(selectedProxies);
    next.delete(id);
    selectedProxies = next;
  }

  function removeDead() {
    proxyList = proxyList.filter(p => p.status !== 'dead');
  }

  function clearAll() {
    proxyList = [];
    selectedProxies = new Set();
  }

  // ─── Selection ───
  function toggleSelect(id) {
    const next = new Set(selectedProxies);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedProxies = next;
  }

  function toggleSelectAll() {
    if (selectedProxies.size === filteredProxies.length) {
      selectedProxies = new Set();
    } else {
      selectedProxies = new Set(filteredProxies.map(p => p.id));
    }
  }

  $: allSelected = filteredProxies.length > 0 && selectedProxies.size === filteredProxies.length;

  // ─── Copy proxy string ───
  function copyProxy(proxy) {
    const str = proxy.username
      ? `${proxy.type}://${proxy.username}:${proxy.password}@${proxy.host}:${proxy.port}`
      : `${proxy.type}://${proxy.host}:${proxy.port}`;
    navigator.clipboard.writeText(str);
  }

  function getStatusIcon(status) {
    if (status === 'live') return '●';
    if (status === 'dead') return '●';
    if (status === 'checking') return '◌';
    return '○';
  }
</script>

<div class="proxy-view view-enter">
  <!-- Header -->
  <div class="proxy-view__header">
    <div class="proxy-view__title-row">
      <div class="proxy-view__icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
        </svg>
      </div>
      <div>
        <h2 class="proxy-view__title">Proxy Manager</h2>
        <p class="proxy-view__subtitle">Import, test, and manage your proxy pool</p>
      </div>
    </div>

    <!-- Stats Row -->
    <div class="proxy-view__stats">
      <div class="proxy-stat">
        <span class="proxy-stat__num">{proxyList.length}</span>
        <span class="proxy-stat__label">Total</span>
      </div>
      <div class="proxy-stat proxy-stat--live">
        <span class="proxy-stat__num">{liveCount}</span>
        <span class="proxy-stat__label">Live</span>
      </div>
      <div class="proxy-stat proxy-stat--dead">
        <span class="proxy-stat__num">{deadCount}</span>
        <span class="proxy-stat__label">Dead</span>
      </div>
      <div class="proxy-stat proxy-stat--unchecked">
        <span class="proxy-stat__num">{uncheckedCount}</span>
        <span class="proxy-stat__label">Unchecked</span>
      </div>
      <div class="proxy-stat proxy-stat--profiles">
        <span class="proxy-stat__num">{profilesWithProxy}</span>
        <span class="proxy-stat__label">Profiles</span>
      </div>
    </div>
  </div>

  <!-- Tab Switcher -->
  <div class="proxy-view__tabs">
    <button class="proxy-tab-btn" class:proxy-tab-btn--active={activeTab === 'pool'} on:click={() => activeTab = 'pool'}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
      Proxy Pool
    </button>
    <button class="proxy-tab-btn" class:proxy-tab-btn--active={activeTab === 'profiles'} on:click={() => activeTab = 'profiles'}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
      Profile Proxies
    </button>
  </div>

  <!-- Pool Tab -->
  {#if activeTab === 'pool'}
    <div class="proxy-view__toolbar">
      <div class="proxy-view__toolbar-left">
        <button class="proxy-btn proxy-btn--primary" on:click={() => { showImport = !showImport; if (showImport) showAddForm = false; }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Import
        </button>
        <button class="proxy-btn" on:click={() => { showAddForm = !showAddForm; if (showAddForm) showImport = false; }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
          Add
        </button>
        <button class="proxy-btn" on:click={checkAllProxies} disabled={checkingAll || proxyList.length === 0}>
          {#if checkingAll}
            <span class="proxy-btn__spinner"></span>
            Checking {checkProgress.done}/{checkProgress.total}
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            Check All
          {/if}
        </button>
        {#if selectedProxies.size > 0}
          <button class="proxy-btn proxy-btn--danger" on:click={removeSelected}>
            Remove {selectedProxies.size}
          </button>
        {/if}
      </div>
      <div class="proxy-view__toolbar-right">
        <input class="proxy-search" type="text" placeholder="Search host, IP, country..." bind:value={searchQuery} />
        <CustomSelect
          bind:value={filterStatus}
          options={[
            {value: 'all', label: 'All'},
            {value: 'live', label: 'Live'},
            {value: 'dead', label: 'Dead'},
            {value: 'unchecked', label: 'Unchecked'}
          ]}
          size="sm"
        />
        {#if deadCount > 0}
          <button class="proxy-btn proxy-btn--sm proxy-btn--ghost" on:click={removeDead} title="Remove dead proxies">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        {/if}
        {#if proxyList.length > 0}
          <button class="proxy-btn proxy-btn--sm proxy-btn--ghost" on:click={clearAll} title="Clear all">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          </button>
        {/if}
      </div>
    </div>

    <!-- Import Panel -->
    {#if showImport}
      <div class="proxy-import">
        <div class="proxy-import__head">
          <span class="proxy-import__title">Import Proxies</span>
          <CustomSelect
            bind:value={importType}
            options={[
              {value: 'http', label: 'HTTP'},
              {value: 'https', label: 'HTTPS'},
              {value: 'socks4', label: 'SOCKS4'},
              {value: 'socks5', label: 'SOCKS5'}
            ]}
            size="xs"
          />
        </div>
        <textarea
          class="proxy-import__textarea"
          placeholder="Paste proxies, one per line:&#10;host:port&#10;host:port:user:pass&#10;type://user:pass@host:port"
          bind:value={importText}
          rows="6"
        ></textarea>
        <div class="proxy-import__actions">
          <button class="proxy-btn proxy-btn--primary proxy-btn--sm" on:click={handleImport}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
            Import
          </button>
          <button class="proxy-btn proxy-btn--sm proxy-btn--ghost" on:click={() => { showImport = false; importText = ''; }}>Cancel</button>
        </div>
      </div>
    {/if}

    <!-- Add Single Proxy Panel -->
    {#if showAddForm}
      <div class="proxy-import">
        <div class="proxy-import__head">
          <span class="proxy-import__title">Add Proxy</span>
        </div>
        <div class="add-form-row">
          <div class="add-form-field add-form-field--type">
            <label class="add-form-label">Type</label>
            <select class="add-form-select" bind:value={addForm.type}>
              <option value="http">HTTP</option>
              <option value="https">HTTPS</option>
              <option value="socks4">SOCKS4</option>
              <option value="socks5">SOCKS5</option>
            </select>
          </div>
          <div class="add-form-field add-form-field--host">
            <label class="add-form-label">Host</label>
            <input class="add-form-input" type="text" placeholder="host or IP" bind:value={addForm.host} />
          </div>
          <div class="add-form-field add-form-field--port">
            <label class="add-form-label">Port</label>
            <input class="add-form-input" type="number" placeholder="8080" min="1" max="65535" bind:value={addForm.port} />
          </div>
          <div class="add-form-field add-form-field--auth">
            <label class="add-form-label">Username</label>
            <input class="add-form-input" type="text" placeholder="optional" bind:value={addForm.username} />
          </div>
          <div class="add-form-field add-form-field--auth">
            <label class="add-form-label">Password</label>
            <input class="add-form-input" type="password" placeholder="optional" bind:value={addForm.password} />
          </div>
        </div>
        <div class="proxy-import__actions">
          <button class="proxy-btn proxy-btn--primary proxy-btn--sm" on:click={handleAddProxy}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Proxy
          </button>
          <button class="proxy-btn proxy-btn--sm proxy-btn--ghost" on:click={() => { showAddForm = false; addForm = { type: 'http', host: '', port: '', username: '', password: '' }; }}>Cancel</button>
        </div>
      </div>
    {/if}

    <!-- Checking Progress -->
    {#if checkingAll}
      <div class="proxy-progress">
        <div class="proxy-progress__bar" style="width: {checkProgress.total ? (checkProgress.done / checkProgress.total * 100) : 0}%"></div>
      </div>
    {/if}

    <!-- Proxy Table -->
    {#if proxyList.length > 0}
      <div class="proxy-table-wrap">
        <table class="proxy-table">
          <thead>
            <tr>
              <th class="proxy-table__th proxy-table__th--check">
                <label class="check-wrap">
                  <input type="checkbox" checked={allSelected} on:change={toggleSelectAll} />
                  <span class="check-box"></span>
                </label>
              </th>
              <th class="proxy-table__th">Status</th>
              <th class="proxy-table__th">Type</th>
              <th class="proxy-table__th">Host:Port</th>
              <th class="proxy-table__th">Auth</th>
              <th class="proxy-table__th">IP</th>
              <th class="proxy-table__th">Country</th>
              <th class="proxy-table__th">Location</th>
              <th class="proxy-table__th">Timezone</th>
              <th class="proxy-table__th">Latency</th>
              <th class="proxy-table__th">Assigned To</th>
              <th class="proxy-table__th">Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each filteredProxies as proxy (proxy.id)}
              <tr class="proxy-row" class:proxy-row--selected={selectedProxies.has(proxy.id)}>
                <td class="proxy-row__check">
                  <label class="check-wrap">
                    <input type="checkbox" checked={selectedProxies.has(proxy.id)} on:change={() => toggleSelect(proxy.id)} />
                    <span class="check-box"></span>
                  </label>
                </td>
                <td>
                  <span class="proxy-status proxy-status--{proxy.status}">
                    {#if proxy.status === 'checking'}
                      <span class="proxy-status__spinner"></span>
                    {:else}
                      <span class="proxy-status__dot">{getStatusIcon(proxy.status)}</span>
                    {/if}
                    <span class="proxy-status__text">{proxy.status === 'unchecked' ? 'Unchecked' : proxy.status === 'live' ? 'Live' : proxy.status === 'dead' ? 'Dead' : 'Checking'}</span>
                  </span>
                </td>
                <td><span class="proxy-type-tag proxy-type-tag--{proxy.type}">{proxy.type.toUpperCase()}</span></td>
                <td class="proxy-row__host">{proxy.host}:{proxy.port}</td>
                <td>{proxy.username ? '●●●' : '—'}</td>
                <td class="proxy-row__ip">{proxy.ip || '—'}</td>
                <td>{displayCountry(proxy)}</td>
                <td class="proxy-row__location" title={proxy.geoError || displayLocation(proxy)}>{displayLocation(proxy)}</td>
                <td class="proxy-row__timezone">{proxy.timezone || '—'}</td>
                <td>{proxy.latency ? `${proxy.latency}ms` : '—'}</td>

                <!-- Assigned To column -->
                <td class="assigned-td">
                  <div class="assigned-cell">
                    {#each (proxy.assignedTo || []) as profileId (profileId)}
                      <span class="assigned-chip">
                        {getProfileName(profileId)}
                        <button
                          class="assigned-chip-remove"
                          title="Remove assignment"
                          disabled={assignBusy}
                          on:click={() => unassignProfile(profileId)}
                        >×</button>
                      </span>
                    {/each}

                    {#if assigningProxyId === proxy.id}
                      <div class="assign-inline">
                        <select
                          class="assign-select"
                          bind:value={assignDropdownValue}
                        >
                          <option value="">Select profile…</option>
                          {#each ($allProfiles || []) as profile (profile.id)}
                            <option value={profile.id}>{profile.name}</option>
                          {/each}
                        </select>
                        <button
                          class="proxy-action-btn assign-ok-btn"
                          title="Confirm"
                          disabled={assignBusy || !assignDropdownValue}
                          on:click={() => assignProfileToProxy(proxy, assignDropdownValue)}
                        >✓</button>
                        <button
                          class="proxy-action-btn"
                          title="Cancel"
                          on:click={() => { assigningProxyId = null; assignDropdownValue = ''; }}
                        >✕</button>
                      </div>
                    {:else}
                      <button
                        class="proxy-action-btn assign-trigger-btn"
                        title="Assign to profile"
                        disabled={assignBusy}
                        on:click={() => { assigningProxyId = proxy.id; assignDropdownValue = ''; }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
                          <circle cx="9" cy="7" r="4"/>
                          <line x1="19" y1="8" x2="19" y2="14"/>
                          <line x1="22" y1="11" x2="16" y2="11"/>
                        </svg>
                      </button>
                    {/if}
                  </div>
                </td>

                <td class="proxy-row__actions">
                  <button class="proxy-action-btn" title="Check" on:click={() => checkSingleProxy(proxy)} disabled={proxy.status === 'checking'}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  </button>
                  <button class="proxy-action-btn" title="Copy" on:click={() => copyProxy(proxy)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                  </button>
                  <button class="proxy-action-btn proxy-action-btn--danger" title="Delete" on:click={() => removeProxy(proxy.id)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <div class="proxy-empty">
        <div class="proxy-empty__icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
        </div>
        <span class="proxy-empty__title">No proxies in pool</span>
        <span class="proxy-empty__text">Import proxies to test and manage them in bulk.</span>
        <button class="proxy-btn proxy-btn--primary" on:click={() => showImport = true}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Import Proxies
        </button>
      </div>
    {/if}

  <!-- Profiles Tab -->
  {:else if activeTab === 'profiles'}
    <div class="proxy-profiles">
      {#if profileProxies.length === 0}
        <div class="proxy-empty">
          <span class="proxy-empty__title">No profiles</span>
          <span class="proxy-empty__text">Create browser profiles to assign proxies to them.</span>
        </div>
      {:else}
        <div class="proxy-table-wrap">
          <table class="proxy-table">
            <thead>
              <tr>
                <th class="proxy-table__th">Profile</th>
                <th class="proxy-table__th">Status</th>
                <th class="proxy-table__th">Type</th>
                <th class="proxy-table__th">Host:Port</th>
                <th class="proxy-table__th">Assign from Pool</th>
                <th class="proxy-table__th">Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each profileProxies as pp (pp.id)}
                <tr class="proxy-row">
                  <td class="proxy-row__profile-name">{pp.name}</td>
                  <td>
                    {#if pp.hasProxy}
                      <span class="proxy-status proxy-status--live">
                        <span class="proxy-status__dot">●</span>
                        <span class="proxy-status__text">Enabled</span>
                      </span>
                      {#if isManualProxy(pp)}
                        <span class="manual-badge">Manual</span>
                      {/if}
                    {:else}
                      <span class="proxy-status proxy-status--unchecked">
                        <span class="proxy-status__dot">○</span>
                        <span class="proxy-status__text">Direct</span>
                      </span>
                    {/if}
                  </td>
                  <td>
                    {#if pp.hasProxy}
                      <span class="proxy-type-tag proxy-type-tag--{pp.proxy.type}">{(pp.proxy.type || 'http').toUpperCase()}</span>
                    {:else}
                      <span style="color:var(--text-tertiary)">—</span>
                    {/if}
                  </td>
                  <td>
                    {#if pp.hasProxy}
                      <span class="proxy-row__host">{pp.proxy.host}:{pp.proxy.port}</span>
                    {:else}
                      <span style="color:var(--text-tertiary)">—</span>
                    {/if}
                  </td>
                  <td>
                    {#if proxyList.length > 0}
                      <select
                        class="assign-select"
                        value={profileAssignValue[pp.id] || ''}
                        disabled={assignBusy}
                        on:change={(e) => {
                          const proxyId = Number(e.currentTarget.value);
                          if (proxyId) {
                            const selectedProxy = proxyList.find(p => p.id === proxyId);
                            if (selectedProxy) {
                              profileAssignValue = { ...profileAssignValue, [pp.id]: '' };
                              assignProfileToProxy(selectedProxy, pp.id);
                            }
                          }
                        }}
                      >
                        <option value="">Assign from pool…</option>
                        {#each proxyList as poolProxy (poolProxy.id)}
                          <option value={poolProxy.id}>{poolProxy.host}:{poolProxy.port} ({poolProxy.type.toUpperCase()})</option>
                        {/each}
                      </select>
                    {:else}
                      <span class="no-pool-note">No proxies in pool</span>
                    {/if}
                  </td>
                  <td class="proxy-row__actions">
                    {#if pp.hasProxy}
                      <button
                        class="proxy-btn proxy-btn--sm proxy-btn--danger"
                        disabled={assignBusy}
                        on:click={() => unassignProfile(pp.id)}
                      >Unassign</button>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* ─── Add Proxy Inline Form ─── */
  .add-form-row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: flex-end;
  }

  .add-form-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .add-form-field--type { flex: 0 0 90px; }
  .add-form-field--host { flex: 1 1 160px; }
  .add-form-field--port { flex: 0 0 80px; }
  .add-form-field--auth { flex: 1 1 110px; }

  .add-form-label {
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-tertiary);
  }

  .add-form-input,
  .add-form-select {
    padding: 6px 10px;
    font-size: 12px;
    border: 1px solid var(--border-light);
    border-radius: 8px;
    background: #fff;
    color: var(--text-primary);
    outline: none;
    width: 100%;
    box-sizing: border-box;
    transition: border-color 0.15s ease;
  }

  .add-form-input:focus,
  .add-form-select:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(17, 148, 107, 0.12);
  }

  /* ─── Assigned To Cell ─── */
  .assigned-td {
    white-space: normal;
    min-width: 110px;
    max-width: 240px;
  }

  .assigned-cell {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }

  .assigned-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 5px 2px 7px;
    font-size: 11px;
    font-weight: 500;
    color: var(--accent-dark, #b37400);
    background: rgba(17, 148, 107, 0.12);
    border: 1px solid rgba(17, 148, 107, 0.3);
    border-radius: 10px;
    white-space: nowrap;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .assigned-chip-remove {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    padding: 0;
    font-size: 13px;
    line-height: 1;
    color: inherit;
    background: transparent;
    border: none;
    cursor: pointer;
    opacity: 0.55;
    border-radius: 50%;
    transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
  }

  .assigned-chip-remove:hover:not(:disabled) {
    opacity: 1;
    background: rgba(224, 49, 49, 0.12);
    color: #e03131;
  }

  .assigned-chip-remove:disabled {
    cursor: not-allowed;
    opacity: 0.25;
  }

  /* ─── Inline Assign Dropdown (pool tab) ─── */
  .assign-inline {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-wrap: nowrap;
  }

  .assign-select {
    padding: 4px 8px;
    font-size: 11px;
    border: 1px solid var(--border-light);
    border-radius: 6px;
    background: #fff;
    color: var(--text-primary);
    outline: none;
    cursor: pointer;
    max-width: 150px;
    transition: border-color 0.15s ease;
  }

  .assign-select:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(17, 148, 107, 0.12);
  }

  .assign-select:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .assign-ok-btn {
    color: #2f9e44;
    font-size: 13px;
    font-weight: 600;
  }

  .assign-ok-btn:hover:not(:disabled) {
    background: rgba(47, 158, 68, 0.1) !important;
    color: #2f9e44 !important;
  }

  .assign-trigger-btn {
    opacity: 0.45;
  }

  .assign-trigger-btn:hover:not(:disabled) {
    opacity: 1;
  }

  /* ─── Manual Badge (profiles tab) ─── */
  .manual-badge {
    display: inline-block;
    margin-left: 5px;
    padding: 1px 5px;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #5f3dc4;
    background: #f3f0ff;
    border-radius: 4px;
    vertical-align: middle;
  }

  /* ─── "No proxies" note in profiles table ─── */
  .no-pool-note {
    font-size: 11px;
    color: var(--text-tertiary);
    font-style: italic;
  }
</style>
