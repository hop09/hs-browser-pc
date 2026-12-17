<!--
  SettingsView  Browser Engine management, default profile settings button.
-->
<script>
  import { onMount } from 'svelte';
  import { defaultsPanelOpen, setTheme, themePreference } from '$lib/stores/ui.js';

  let engineInstalled = false;
  let enginePath = '';
  let bridgeEnabled = true;
  let bridgeRunning = false;
  let bridgeDir = '';
  let bridgeActiveProfile = '';
  let bridgeToggling = false;

  onMount(async () => {
    await Promise.all([refreshStatus(), refreshBridgeStatus()]);
  });

  async function refreshStatus() {
    try {
      const status = await window.electronAPI.chromium.getEnginesStatus();
      engineInstalled = status.ix?.installed || false;
      enginePath = status.ix?.path || '';
    } catch (e) {
      console.error('Failed to get engine status:', e);
      engineInstalled = false;
      enginePath = '';
    }
  }

  async function refreshBridgeStatus() {
    try {
      const status = await window.electronAPI.fridayBridge.getStatus();
      bridgeEnabled = status?.enabled !== false;
      bridgeRunning = Boolean(status?.running);
      bridgeDir = status?.bridgeDir || '';
      bridgeActiveProfile = status?.activeProfileName || '';
    } catch (e) {
      console.error('Failed to get Friday Bridge status:', e);
    }
  }

  async function toggleFridayBridge(e) {
    const nextEnabled = Boolean(e?.currentTarget?.checked);
    bridgeToggling = true;
    try {
      const status = await window.electronAPI.fridayBridge.setEnabled(nextEnabled);
      bridgeEnabled = status?.enabled !== false;
      bridgeRunning = Boolean(status?.running);
      bridgeDir = status?.bridgeDir || bridgeDir;
      bridgeActiveProfile = status?.activeProfileName || '';
    } catch (err) {
      console.error('Failed to toggle Friday Bridge:', err);
      bridgeEnabled = !nextEnabled;
    } finally {
      bridgeToggling = false;
    }
  }

  function openDefaultsPanel() {
    $defaultsPanelOpen = true;
  }
</script>

<div id="view-settings" class="settings-view">
  <div class="settings-view__header">
    <h2 class="settings-view__title">Settings</h2>
    <p class="settings-view__subtitle">Configure the bundled browser engine and default profile settings.</p>
  </div>

  <div class="settings-card">
    <div class="settings-card__header">
      <div class="settings-card__icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/>
          <line x1="21.17" y1="8" x2="12" y2="8"/>
          <line x1="3.95" y1="6.06" x2="8.54" y2="14"/>
          <line x1="10.88" y1="21.94" x2="15.46" y2="14"/>
        </svg>
      </div>
      <div>
        <h3 class="settings-card__title">Browser Engine</h3>
        <p class="settings-card__desc">Profiles launch with the bundled 142-0502 engine.</p>
      </div>
    </div>
    <div class="engine-cards">
      <div class="engine-card engine-card--fixed">
        <div class="engine-card__content">
          <div class="engine-card__top">
            <div class="engine-card__badge engine-card__badge--full">IX</div>
            <span
              class="engine-card__status"
              class:engine-card__status--installed={engineInstalled}
              class:engine-card__status--missing={!engineInstalled}
            >
              {engineInstalled ? 'Installed' : 'Missing'}
            </span>
          </div>
          <div class="engine-card__name">142-0502</div>
          <p class="engine-card__info">Bundled ix-compatible Chromium engine used for every profile.</p>
          {#if enginePath}
            <p class="engine-card__path">{enginePath}</p>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <div class="settings-card settings-card--appearance">
    <div class="settings-card__header">
      <div class="settings-card__icon settings-card__icon--accent">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2"/>
          <path d="M12 20v2"/>
          <path d="m4.93 4.93 1.41 1.41"/>
          <path d="m17.66 17.66 1.41 1.41"/>
          <path d="M2 12h2"/>
          <path d="M20 12h2"/>
          <path d="m6.34 17.66-1.41 1.41"/>
          <path d="m19.07 4.93-1.41 1.41"/>
        </svg>
      </div>
      <div class="settings-defaults-info">
        <h3 class="settings-card__title">Appearance</h3>
        <p class="settings-card__desc">Choose the dashboard theme used across HS Browser.</p>
      </div>
      <div class="settings-theme-toggle" aria-label="Theme">
        <button
          type="button"
          class:active={$themePreference === 'system'}
          on:click={() => setTheme('system')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="12" rx="2"/>
            <path d="M8 20h8"/>
            <path d="M12 16v4"/>
          </svg>
          <span>System</span>
        </button>
        <button
          type="button"
          class:active={$themePreference === 'light'}
          on:click={() => setTheme('light')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2"/>
            <path d="M12 20v2"/>
            <path d="m4.93 4.93 1.41 1.41"/>
            <path d="m17.66 17.66 1.41 1.41"/>
            <path d="M2 12h2"/>
            <path d="M20 12h2"/>
            <path d="m6.34 17.66-1.41 1.41"/>
            <path d="m19.07 4.93-1.41 1.41"/>
          </svg>
          <span>Light</span>
        </button>
        <button
          type="button"
          class:active={$themePreference === 'dark'}
          on:click={() => setTheme('dark')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3a6 6 0 0 0 9 7.4A9 9 0 1 1 12 3Z"/>
          </svg>
          <span>Dark</span>
        </button>
      </div>
    </div>
  </div>

  <div class="settings-card settings-card--defaults">
    <div class="settings-card__header">
      <div class="settings-card__icon settings-card__icon--accent">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>
        </svg>
      </div>
      <div class="settings-defaults-info">
        <h3 class="settings-card__title">Default Profile Settings</h3>
        <p class="settings-card__desc">Configure proxy, fingerprint, bookmarks, extensions and preferences that are pre-filled when creating new profiles.</p>
      </div>
      <button class="btn btn--accent btn--sm settings-defaults-btn" on:click={openDefaultsPanel}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px">
          <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>
        </svg>
        <span class="btn__text">Set Defaults</span>
      </button>
    </div>
  </div>

  <div class="settings-card settings-card--bridge">
    <div class="settings-card__header">
      <div class="settings-card__icon settings-card__icon--accent">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 16l4-8 4 8 4-8 4 8"/>
          <path d="M2 20h20"/>
        </svg>
      </div>
      <div class="settings-defaults-info">
        <h3 class="settings-card__title">Friday Bridge</h3>
        <p class="settings-card__desc">
          Local file-based automation bridge for external agents (no network ports exposed).
          {#if bridgeDir}
            <span class="engine-card__path" style="display:block;margin-top:4px">{bridgeDir}</span>
          {/if}
        </p>
      </div>
      <div class="settings-bridge-controls">
        <span
          class="engine-card__status"
          class:engine-card__status--installed={bridgeRunning}
          class:engine-card__status--missing={!bridgeRunning}
        >
          {bridgeRunning ? (bridgeActiveProfile ? `Running (${bridgeActiveProfile})` : 'Running') : 'Stopped'}
        </span>
        <label class="cp-toggle" title="Enable Friday Bridge">
          <input
            type="checkbox"
            checked={bridgeEnabled}
            disabled={bridgeToggling}
            on:change={toggleFridayBridge}
          />
          <span class="cp-toggle__slider"></span>
        </label>
      </div>
    </div>
  </div>
</div>

<style>
  .engine-cards {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .engine-card {
    border: 1px solid var(--border, #e2e8f0);
    border-radius: 8px;
    background: var(--surface-2, #f8fafc);
    padding: 16px;
  }

  .engine-card__content {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .engine-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .engine-card__badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    height: 24px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 700;
    color: var(--accent, #2563eb);
    background: rgba(37, 99, 235, 0.12);
  }

  .engine-card__status {
    font-size: 12px;
    font-weight: 600;
  }

  .engine-card__status--installed {
    color: var(--success, #16a34a);
  }

  .engine-card__status--missing {
    color: var(--danger, #dc2626);
  }

  .engine-card__name {
    font-size: 15px;
    font-weight: 700;
    color: var(--text-primary);
  }

  .engine-card__info,
  .engine-card__path {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-secondary);
  }

  .engine-card__path {
    overflow-wrap: anywhere;
    font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  }

  .settings-theme-toggle {
    display: inline-grid;
    grid-template-columns: repeat(3, minmax(74px, 1fr));
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--border-light);
    border-radius: 8px;
    background: var(--bg-muted);
    margin-left: auto;
  }

  .settings-theme-toggle button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 34px;
    padding: 0 11px;
    border: 1px solid transparent;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 650;
    background: transparent;
    transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
  }

  .settings-theme-toggle button:hover {
    color: var(--text-primary);
  }

  .settings-theme-toggle button.active {
    background: var(--bg-surface);
    border-color: var(--border-light);
    color: var(--accent-700);
    box-shadow: var(--shadow-xs);
  }

  .settings-theme-toggle svg {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
  }

  .settings-bridge-controls {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    margin-left: auto;
    flex-shrink: 0;
  }

  @media (max-width: 640px) {
    .settings-card--appearance .settings-card__header {
      align-items: flex-start;
      flex-wrap: wrap;
    }

    .settings-theme-toggle {
      width: 100%;
      margin-left: 0;
    }
  }
</style>
