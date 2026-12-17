<!--
  ProxyTab: proxy toggle, saved pool picker, live status/details, manual editor.
-->
<script>
  import { onMount } from 'svelte';
  import CustomSelect from '../shared/CustomSelect.svelte';

  export let proxyEnabled = false;
  export let proxyType = 'http';
  export let proxyHost = '';
  export let proxyPort = '';
  export let proxyUser = '';
  export let proxyPass = '';

  let checking = false;
  let loadingPool = false;
  let savedProxies = [];
  let selectedProxyKey = '';
  let resultClass = '';
  let resultText = '';
  let lastCheck = null;

  const typeOptions = [
    { value: 'http', label: 'HTTP' },
    { value: 'https', label: 'HTTPS' },
    { value: 'socks4', label: 'SOCKS4' },
    { value: 'socks5', label: 'SOCKS5' }
  ];

  function proxyKey(proxy) {
    return [
      proxy?.type || 'http',
      String(proxy?.host || '').trim().toLowerCase(),
      String(proxy?.port || '').trim(),
      proxy?.username || '',
      proxy?.password || ''
    ].join('|');
  }

  function currentProxy() {
    return {
      enabled: true,
      type: proxyType || 'http',
      host: String(proxyHost || '').trim(),
      port: Number.parseInt(proxyPort, 10) || String(proxyPort || '').trim(),
      username: proxyUser || '',
      password: proxyPass || ''
    };
  }

  function statusLabel(status) {
    if (status === 'live') return 'Live';
    if (status === 'dead') return 'Dead';
    if (status === 'checking') return 'Checking';
    return 'Unchecked';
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

  function countryLabel(proxy = {}) {
    if (proxy.countryName && proxy.country && proxy.countryName !== proxy.country) {
      return `${proxy.countryName} (${proxy.country})`;
    }
    return proxy.countryName || proxy.country || 'Unknown';
  }

  function formatProxyLabel(proxy) {
    const auth = proxy.username ? 'auth' : 'open';
    const status = statusLabel(proxy.status).toLowerCase();
    const geo = [proxy.locationDisplay || proxy.countryName || proxy.country, proxy.ip].filter(Boolean).join(' / ');
    return `${proxy.type?.toUpperCase() || 'HTTP'} ${proxy.host}:${proxy.port} (${status}, ${auth}${geo ? ', ' + geo : ''})`;
  }

  function normalizeProxy(proxy, index = 0) {
    if (!proxy || !proxy.host || !proxy.port) return null;
    return {
      id: Number.isInteger(proxy.id) ? proxy.id : index + 1,
      type: proxy.type || 'http',
      host: String(proxy.host).trim(),
      port: String(proxy.port).trim(),
      username: proxy.username || '',
      password: proxy.password || '',
      status: proxy.status === 'checking' ? 'unchecked' : (proxy.status || 'unchecked'),
      ...geoFields(proxy),
      latency: proxy.latency ?? proxy.responseTime ?? null,
      assignedTo: Array.isArray(proxy.assignedTo) ? proxy.assignedTo : []
    };
  }

  $: currentProxyKey = proxyKey(currentProxy());

  $: selectedSavedProxy =
    selectedProxyKey
      ? savedProxies.find(proxy => proxyKey(proxy) === selectedProxyKey) || null
      : savedProxies.find(proxy => proxyKey(proxy) === currentProxyKey) || null;

  $: if (!proxyEnabled) {
    selectedProxyKey = '';
  } else if (savedProxies.length > 0) {
    const currentMatch = savedProxies.find(proxy => proxyKey(proxy) === currentProxyKey);
    if (currentMatch) {
      selectedProxyKey = currentProxyKey;
    } else if (selectedProxyKey && selectedProxyKey !== currentProxyKey) {
      selectedProxyKey = '';
    }
  }

  $: proxyOptions = savedProxies.map(proxy => ({
    value: proxyKey(proxy),
    label: formatProxyLabel(proxy)
  }));

  $: detailProxy = selectedSavedProxy || (proxyHost && proxyPort ? {
    ...currentProxy(),
    status: lastCheck?.status || 'manual',
    ...geoFields(lastCheck || {}),
    latency: lastCheck?.latency ?? null
  } : null);

  async function loadProxyPool() {
    if (!window.electronAPI?.proxy?.loadPool) return;
    loadingPool = true;
    try {
      const result = await window.electronAPI.proxy.loadPool();
      const proxies = result?.success === false ? [] : (result?.proxies || []);
      savedProxies = Array.isArray(proxies)
        ? proxies.map(normalizeProxy).filter(Boolean)
        : [];
    } catch (err) {
      console.error('Failed to load proxy pool:', err);
      savedProxies = [];
    } finally {
      loadingPool = false;
    }
  }

  async function saveProxyPool() {
    if (!window.electronAPI?.proxy?.savePool) return;
    try {
      await window.electronAPI.proxy.savePool(savedProxies);
    } catch (err) {
      console.error('Failed to save proxy pool:', err);
    }
  }

  function applySavedProxy(key, autoCheck = true) {
    const proxy = savedProxies.find(item => proxyKey(item) === key);
    if (!proxy) return;
    selectedProxyKey = key;
    proxyType = proxy.type || 'http';
    proxyHost = proxy.host || '';
    proxyPort = proxy.port || '';
    proxyUser = proxy.username || '';
    proxyPass = proxy.password || '';
    lastCheck = {
      status: proxy.status,
      ...geoFields(proxy),
      latency: proxy.latency
    };
    resultClass = proxy.status === 'live'
      ? 'cp-proxy-result--success'
      : proxy.status === 'dead'
        ? 'cp-proxy-result--error'
        : '';
    resultText = proxy.status === 'live'
      ? `Saved proxy is live. IP: ${proxy.ip || 'detected'}, Location: ${proxy.locationDisplay || countryLabel(proxy)}`
      : proxy.status === 'dead'
        ? 'Saved proxy was last checked as dead.'
        : '';
    if (autoCheck && !checking) {
      setTimeout(() => handleProxyCheck(), 0);
    }
  }

  async function upsertCheckedProxy(result) {
    const checked = {
      ...currentProxy(),
      id: selectedSavedProxy?.id || (Math.max(0, ...savedProxies.map(proxy => proxy.id || 0)) + 1),
      status: result?.alive === true ? 'live' : 'dead',
      ...geoFields(result || {}),
      latency: result?.latency ?? result?.responseTime ?? null,
      assignedTo: selectedSavedProxy?.assignedTo || []
    };

    const key = proxyKey(checked);
    const existingIndex = savedProxies.findIndex(proxy => proxyKey(proxy) === key);
    if (existingIndex >= 0) {
      savedProxies = savedProxies.map((proxy, index) => index === existingIndex ? { ...proxy, ...checked, id: proxy.id } : proxy);
    } else {
      savedProxies = [...savedProxies, checked];
    }
    selectedProxyKey = key;
    await saveProxyPool();
  }

  async function handleProxyCheck() {
    if (!proxyHost || !proxyPort) {
      resultClass = 'cp-proxy-result--error';
      resultText = 'Please enter host and port.';
      return;
    }

    checking = true;
    resultClass = 'cp-proxy-result--info';
    resultText = 'Checking proxy liveness...';
    lastCheck = {
      status: 'checking',
      ...geoFields(selectedSavedProxy || {}),
      latency: selectedSavedProxy?.latency ?? null
    };

    try {
      const result = await window.electronAPI.proxy.check({
        enabled: true,
        type: proxyType,
        host: proxyHost,
        port: proxyPort,
        username: proxyUser,
        password: proxyPass
      });

      const isLive = result?.alive === true;
      lastCheck = {
        status: isLive ? 'live' : 'dead',
        ...geoFields(result || {}),
        latency: result?.latency ?? result?.responseTime ?? null
      };

      await upsertCheckedProxy(result);

      if (isLive) {
        resultClass = 'cp-proxy-result--success';
        const location = result.locationDisplay || countryLabel(result);
        const timezone = result.timezone ? `, Timezone: ${result.timezone}` : '';
        resultText = `Proxy OK. IP: ${result.ip || 'detected'}, Location: ${location}${timezone}, Latency: ${result.latency ?? result.responseTime ?? 'N/A'}ms`;
      } else {
        resultClass = 'cp-proxy-result--error';
        resultText = `Proxy check failed: ${result?.error || 'Connection failed'}`;
      }
    } catch (err) {
      lastCheck = { status: 'dead', ...geoFields({}), latency: null };
      await upsertCheckedProxy({ alive: false });
      resultClass = 'cp-proxy-result--error';
      resultText = `Error: ${err.message || 'Connection failed'}`;
    } finally {
      checking = false;
    }
  }

  function clearProxyFields() {
    proxyType = 'http';
    proxyHost = '';
    proxyPort = '';
    proxyUser = '';
    proxyPass = '';
    selectedProxyKey = '';
    lastCheck = null;
    resultClass = '';
    resultText = '';
  }

  onMount(() => {
    loadProxyPool();
  });
</script>

<div class="cp-tab-content active" data-cp-content="proxy">
  <div class="cp-toggle-row">
    <div>
      <div class="cp-toggle-row__label">Enable Proxy</div>
      <div class="cp-toggle-row__sub">Route traffic through a saved or manual proxy server</div>
    </div>
    <label class="cp-toggle">
      <input type="checkbox" bind:checked={proxyEnabled} on:change={() => { if (proxyEnabled) loadProxyPool(); }} />
      <span class="cp-toggle__slider"></span>
    </label>
  </div>

  {#if proxyEnabled}
    <div class="cp-proxy-panel">
      <div class="cp-proxy-picker">
        <div class="cp-field">
          <label class="cp-label">Saved Proxy Pool</label>
          <CustomSelect
            value={selectedProxyKey}
            on:change={(event) => applySavedProxy(event.detail.value)}
            searchable
            disabled={loadingPool || savedProxies.length === 0}
            options={proxyOptions}
            placeholder={loadingPool ? 'Loading saved proxies...' : savedProxies.length > 0 ? 'Select a saved proxy...' : 'No saved proxies yet'}
          />
        </div>
        <button class="cp-proxy-pool-refresh" type="button" on:click={loadProxyPool} title="Refresh saved proxies">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
        </button>
      </div>

      {#if detailProxy}
        <div class="cp-proxy-card cp-proxy-card--{detailProxy.status || 'manual'}">
          <div class="cp-proxy-card__top">
            <div>
              <div class="cp-proxy-card__endpoint">{detailProxy.host}:{detailProxy.port}</div>
              <div class="cp-proxy-card__meta">{(detailProxy.type || 'http').toUpperCase()} proxy</div>
            </div>
            <span class="cp-proxy-status cp-proxy-status--{detailProxy.status || 'manual'}">
              {statusLabel(detailProxy.status || 'manual')}
            </span>
          </div>
          <div class="cp-proxy-card__grid">
            <div><span>IP</span><strong>{detailProxy.ip || 'Not checked'}</strong></div>
            <div><span>Country</span><strong>{countryLabel(detailProxy)}</strong></div>
            <div><span>Location</span><strong>{detailProxy.locationDisplay || 'Unknown'}</strong></div>
            <div><span>Timezone</span><strong>{detailProxy.timezone || 'Unknown'}</strong></div>
            <div><span>Latency</span><strong>{detailProxy.latency != null ? `${detailProxy.latency}ms` : 'N/A'}</strong></div>
            <div><span>ISP</span><strong>{detailProxy.isp || detailProxy.org || 'Unknown'}</strong></div>
            <div><span>Auth</span><strong>{detailProxy.username ? 'Enabled' : 'None'}</strong></div>
            {#if detailProxy.geoError}
              <div><span>Geo Lookup</span><strong>{detailProxy.geoError}</strong></div>
            {/if}
          </div>
        </div>
      {/if}

      <div class="cp-section" style="margin-top:16px">
        <div class="cp-section__title">Proxy Details</div>
        <div class="cp-row">
          <div class="cp-field" style="flex:0 0 130px">
            <label class="cp-label">Type</label>
            <CustomSelect bind:value={proxyType} options={typeOptions} />
          </div>
          <div class="cp-field">
            <label class="cp-label" for="cp-proxy-host">Host</label>
            <input class="cp-input" type="text" id="cp-proxy-host" placeholder="0.0.0.0" bind:value={proxyHost} />
          </div>
          <div class="cp-field" style="flex:0 0 90px">
            <label class="cp-label" for="cp-proxy-port">Port</label>
            <input class="cp-input" type="text" id="cp-proxy-port" placeholder="8080" bind:value={proxyPort} />
          </div>
        </div>
        <div class="cp-row">
          <div class="cp-field">
            <label class="cp-label" for="cp-proxy-user">Username</label>
            <input class="cp-input" type="text" id="cp-proxy-user" placeholder="Optional" autocomplete="off" bind:value={proxyUser} />
          </div>
          <div class="cp-field">
            <label class="cp-label" for="cp-proxy-pass">Password</label>
            <input class="cp-input" type="password" id="cp-proxy-pass" placeholder="Optional" autocomplete="off" bind:value={proxyPass} />
          </div>
        </div>
      </div>

      <div class="cp-proxy-actions">
        <button class="cp-proxy-check" class:cp-proxy-check--loading={checking} on:click={handleProxyCheck} type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          <span>{checking ? 'Checking...' : 'Check & Save'}</span>
        </button>
        <button class="cp-proxy-clear" type="button" on:click={clearProxyFields}>Clear</button>
      </div>
      <div class="cp-proxy-result {resultClass}">{resultText}</div>
    </div>
  {/if}
</div>
