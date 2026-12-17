<!--
  DashboardHeader — top bar with sidebar toggle, page title, and user menu.
  Layout: fixed-height topbar with a folder-tabs row below (profiles view only).
-->
<script>
  import FolderTabs from '../profiles/FolderTabs.svelte';
  import UserMenu from './UserMenu.svelte';
  import { currentView, theme, toggleTheme } from '$lib/stores/ui.js';

  export let user = null;
  export let versionInfo = null;
  export let updateAvailable = false;
  export let onToggleSidebar = () => {};

  let updateOpen = false;

  const PAGE_TITLES = {
    proxy:    'Proxy Manager',
    cache:    'Cache & Storage',
    settings: 'Settings',
    extensions: 'Extensions',
  };
</script>

<div class="dashboard-header">
  <!-- Always-visible top bar: hamburger (mobile) + page title + user icon -->
  <div class="dashboard-header__topbar">
    <button class="dashboard-header__toggle" on:click={onToggleSidebar} aria-label="Toggle sidebar">
      <svg viewBox="0 0 24 24">
        <line x1="3" y1="6"  x2="21" y2="6"/>
        <line x1="3" y1="12" x2="21" y2="12"/>
        <line x1="3" y1="18" x2="21" y2="18"/>
      </svg>
    </button>

    {#if $currentView !== 'profiles' && PAGE_TITLES[$currentView]}
      <span class="dashboard-header__page-title">{PAGE_TITLES[$currentView]}</span>
    {:else}
      <span class="dashboard-header__page-title-spacer"></span>
    {/if}

    <div class="dashboard-header__actions">
      <button
        class="dashboard-theme-btn"
        type="button"
        title={$theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-label={$theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        on:click={toggleTheme}
      >
        {#if $theme === 'dark'}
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
        {:else}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3a6 6 0 0 0 9 7.4A9 9 0 1 1 12 3Z"/>
          </svg>
        {/if}
      </button>

      {#if updateAvailable}
        <div class="dashboard-update">
          <button
            class="dashboard-update__btn"
            type="button"
            title="Update available"
            aria-label="Update available"
            on:click={() => updateOpen = !updateOpen}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
              <path d="M21 3v6h-6"/>
              <path d="M12 7v6l4 2"/>
            </svg>
          </button>
          {#if updateOpen}
            <div class="dashboard-update__popover">
              <strong>Update available</strong>
              <span>Current: v{versionInfo?.currentVersion || 'Unknown'}</span>
              <span>Latest: v{versionInfo?.latestVersion || 'Unknown'}</span>
              {#if versionInfo?.updateRequired}
                <em>Required before use</em>
              {:else}
                <em>Optional update</em>
              {/if}
            </div>
          {/if}
        </div>
      {/if}

      <UserMenu {user} />
    </div>
  </div>

  <!-- Folder tabs row — only on profiles view -->
  {#if $currentView === 'profiles'}
    <div class="dashboard-header__tabs-row">
      <FolderTabs />
    </div>
  {/if}
</div>
