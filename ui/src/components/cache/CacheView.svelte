<!--
  CacheView — Standalone view for cache & storage management.
  Shows per-category disk usage with clear buttons.
-->
<script>
  import { onMount } from 'svelte';
  import { openConfirm } from '$lib/stores/confirm.js';

  let cacheDetails = null;
  let cacheLoading = false;
  let cacheError = '';
  let clearingBrowserData = false;
  let clearingAppCache = false;

  onMount(() => {
    loadCacheDetails();
  });

  function formatTotal(details) {
    if (!details) return '0 B';
    const total = details.profileData.size
      + (details.engines.ix?.size || 0)
      + details.appCache.size;
    if (total === 0) return '0 B';
    const k = 1024, sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(total) / Math.log(k));
    return parseFloat((total / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  async function loadCacheDetails() {
    cacheLoading = true;
    try {
      cacheDetails = await window.electronAPI.cache.getDetails();
      cacheError = '';
    } catch (e) {
      console.error('Failed to load cache details:', e);
      cacheError = e?.message || 'Failed to load cache details.';
    } finally {
      cacheLoading = false;
    }
  }

  function clearBrowserData() {
    if (clearingBrowserData) return;
    openConfirm({
      title: 'Clear browser data?',
      message: 'This removes cookies, local storage, and cached files for every profile.',
      confirmLabel: 'Clear Data',
      variant: 'danger',
      onConfirm: async () => {
        clearingBrowserData = true;
        try {
          const result = await window.electronAPI.cache.clearBrowserData();
          await loadCacheDetails();
          if (result?.success === false) {
            cacheError = result.error || 'Some browser data could not be cleared.';
          }
        } catch (e) {
          console.error('Failed to clear browser data:', e);
          cacheError = e?.message || 'Failed to clear browser data.';
        } finally {
          clearingBrowserData = false;
        }
      }
    });
  }

  function clearAppCache() {
    if (clearingAppCache) return;
    openConfirm({
      title: 'Clear app cache?',
      message: 'This removes temporary files used by the app shell.',
      confirmLabel: 'Clear Cache',
      variant: 'danger',
      onConfirm: async () => {
        clearingAppCache = true;
        try {
          const result = await window.electronAPI.cache.clearAppCache();
          await loadCacheDetails();
          if (result?.success === false) {
            cacheError = result.error || 'Some app cache folders could not be cleared.';
          }
        } catch (e) {
          console.error('Failed to clear app cache:', e);
          cacheError = e?.message || 'Failed to clear app cache.';
        } finally {
          clearingAppCache = false;
        }
      }
    });
  }
</script>

<div class="cache-view">
  <div class="cache-view__header">
    <div class="cache-view__title-row">
      <h2 class="cache-view__title">Cache & Storage</h2>
      <button class="btn btn--ghost btn--xs cache-refresh-btn" on:click={loadCacheDetails} disabled={cacheLoading}>
        <svg class="cache-refresh-icon" class:spinning={cacheLoading} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
        </svg>
        <span>Refresh</span>
      </button>
    </div>
    <p class="cache-view__subtitle">View and manage disk usage for browser data, engine installations, and app cache.</p>
    {#if cacheError}
      <p class="cache-view__error" role="alert">{cacheError}</p>
    {/if}
  </div>

  {#if cacheLoading && !cacheDetails}
    <div class="cache-loading-card">
      <div class="cache-loading__spinner"></div>
      <span>Calculating storage usage…</span>
    </div>
  {:else if cacheDetails}
    <!-- Total Summary -->
    <div class="cache-summary">
      <div class="cache-summary__total">
        <span class="cache-summary__total-label">Total Disk Usage</span>
        <span class="cache-summary__total-size">{formatTotal(cacheDetails)}</span>
      </div>
      <div class="cache-summary__bars">
        {#if cacheDetails.profileData.size > 0}
          <div class="cache-bar cache-bar--profiles" style="flex:{cacheDetails.profileData.size}" title="Browser Data: {cacheDetails.profileData.formatted}"></div>
        {/if}
        {#if cacheDetails.engines.ix?.size > 0}
          <div class="cache-bar cache-bar--chrome" style="flex:{cacheDetails.engines.ix.size}" title="142-0502: {cacheDetails.engines.ix.formatted}"></div>
        {/if}
        {#if cacheDetails.appCache.size > 0}
          <div class="cache-bar cache-bar--app" style="flex:{cacheDetails.appCache.size}" title="App Cache: {cacheDetails.appCache.formatted}"></div>
        {/if}
      </div>
      <div class="cache-summary__legend">
        <span class="cache-legend"><span class="cache-legend__dot cache-legend__dot--profiles"></span>Profile Data</span>
        <span class="cache-legend"><span class="cache-legend__dot cache-legend__dot--chrome"></span>142-0502</span>
        <span class="cache-legend"><span class="cache-legend__dot cache-legend__dot--app"></span>App Cache</span>
      </div>
    </div>

    <!-- Cache Rows -->
    <div class="cache-cards">
      <!-- Browser Profile Data -->
      <div class="cache-card">
        <div class="cache-card__icon cache-card__icon--profiles">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <div class="cache-card__body">
          <div class="cache-card__top">
            <span class="cache-card__label">Browser Profile Data</span>
            <span class="cache-card__size" class:cache-card__size--zero={cacheDetails.profileData.size === 0}>{cacheDetails.profileData.formatted}</span>
          </div>
          <span class="cache-card__meta">{cacheDetails.profileData.count} profile{cacheDetails.profileData.count !== 1 ? 's' : ''} · Cookies, local storage, cached pages</span>
        </div>
        <button
          class="btn btn--ghost btn--xs cache-clear-btn"
          on:click={clearBrowserData}
          disabled={clearingBrowserData || cacheDetails.profileData.size === 0}
        >
          {#if clearingBrowserData}
            <div class="cache-btn-spinner"></div>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
            Clear
          {/if}
        </button>
      </div>

      <!-- Browser Engine -->
      {#if cacheDetails.engines.ix?.installed}
        <div class="cache-card">
          <div class="cache-card__icon cache-card__icon--engine">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/>
              <line x1="21.17" y1="8" x2="12" y2="8"/>
            </svg>
          </div>
          <div class="cache-card__body">
            <div class="cache-card__top">
              <span class="cache-card__label">142-0502 Engine</span>
              <span class="cache-card__size">{cacheDetails.engines.ix.formatted}</span>
            </div>
            <span class="cache-card__meta">Bundled browser engine</span>
          </div>
          <span class="cache-card__badge cache-card__badge--installed">Installed</span>
        </div>
      {/if}

      <!-- App Cache -->
      <div class="cache-card">
        <div class="cache-card__icon cache-card__icon--app">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="2" width="20" height="8" rx="2" ry="2"/><rect x="2" y="14" width="20" height="8" rx="2" ry="2"/>
            <line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>
          </svg>
        </div>
        <div class="cache-card__body">
          <div class="cache-card__top">
            <span class="cache-card__label">Application Cache</span>
            <span class="cache-card__size" class:cache-card__size--zero={cacheDetails.appCache.size === 0}>{cacheDetails.appCache.formatted}</span>
          </div>
          <span class="cache-card__meta">GPU cache, network data, session storage, logs</span>
        </div>
        <button
          class="btn btn--ghost btn--xs cache-clear-btn"
          on:click={clearAppCache}
          disabled={clearingAppCache || cacheDetails.appCache.size === 0}
        >
          {#if clearingAppCache}
            <div class="cache-btn-spinner"></div>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
            Clear
          {/if}
        </button>
      </div>
    </div>
  {:else}
    <div class="cache-empty-card">
      <p>Unable to calculate storage usage.</p>
      <button class="btn btn--ghost btn--sm" on:click={loadCacheDetails}>Try Again</button>
    </div>
  {/if}
</div>

