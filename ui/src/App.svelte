<!--
  App.svelte — Top-level dashboard application.
  Combines Titlebar, Sidebar, DashboardHeader, views, CreatePanel, ShareModal.
-->
<script>
  import { onMount, onDestroy } from 'svelte';
  import Titlebar from './components/layout/Titlebar.svelte';
  import Sidebar from './components/layout/Sidebar.svelte';
  import DashboardHeader from './components/layout/DashboardHeader.svelte';
  import ProfilesView from './components/profiles/ProfilesView.svelte';
  import SettingsView from './components/settings/SettingsView.svelte';
  import ProxyView from './components/proxy/ProxyView.svelte';
  import ExtensionsView from './components/extensions/ExtensionsView.svelte';
  import CacheView from './components/cache/CacheView.svelte';
  import CreatePanel from './components/create-panel/CreatePanel.svelte';
  import EditPanel from './components/edit-panel/EditPanel.svelte';
  import DefaultsPanel from './components/settings/DefaultsPanel.svelte';
  import ShareModal from './components/profiles/ShareModal.svelte';
  import ConfirmModal from './components/shared/ConfirmModal.svelte';
  import { currentView } from '$lib/stores/ui.js';
  import { loadProfiles, checkRunningBrowsers, listenBrowserStatus } from '$lib/services/profile-service.js';

  let user = null;
  let userName = 'User';
  let sidebarRef;
  let sidebarMobileOpen = false;
  let resizeTimer = null;
  let versionInfo = null;
  let versionCheckDone = false;
  const MOBILE_BP = 900;

  function versionParts(version) {
    return String(version || '')
      .split(/[^\d]+/)
      .filter(Boolean)
      .map((part) => Number.parseInt(part, 10));
  }

  function isNewerVersion(latest, current) {
    const next = versionParts(latest);
    const currentParts = versionParts(current);
    const length = Math.max(next.length, currentParts.length);
    for (let i = 0; i < length; i += 1) {
      const a = next[i] || 0;
      const b = currentParts[i] || 0;
      if (a > b) return true;
      if (a < b) return false;
    }
    return false;
  }

  $: updateAvailable =
    versionInfo?.status === true &&
    versionInfo?.latestVersion &&
    isNewerVersion(versionInfo.latestVersion, versionInfo.currentVersion);

  $: updateRequired = versionInfo?.updateRequired === true;

  onMount(async () => {
    // Fetch current user
    try {
      const u = await window.electronAPI.auth.getUser();
      if (u && u.username) {
        userName = u.username;
        user = u;
      }
    } catch (err) {
      console.warn('Failed to load current user:', err);
    }

    try {
      versionInfo = await window.electronAPI.app.checkVersion();
    } catch (err) {
      versionInfo = {
        success: false,
        status: false,
        currentVersion: '',
        latestVersion: '',
        updateRequired: false,
        error: err?.message || 'Version check failed'
      };
    } finally {
      versionCheckDone = true;
    }

    if (versionInfo?.updateRequired === true) {
      window.addEventListener('resize', handleResize);
      return;
    }

    // Load profiles from server
    await loadProfiles();

    // Check which browsers are currently running
    await checkRunningBrowsers();

    // Listen for browser open/close events
    listenBrowserStatus();

    // Listen for window resize to keep sidebar state in sync
    window.addEventListener('resize', handleResize);
  });

  onDestroy(() => {
    window.removeEventListener('resize', handleResize);
    if (resizeTimer) clearTimeout(resizeTimer);
  });

  /** Debounced resize: suppress transitions during drag, sync sidebar state */
  function handleResize() {
    // Add is-resizing class to suppress transitions (prevents animation jank)
    document.documentElement.classList.add('is-resizing');

    // Clear previous timer
    if (resizeTimer) clearTimeout(resizeTimer);

    resizeTimer = setTimeout(() => {
      document.documentElement.classList.remove('is-resizing');

      // If resized to desktop, close mobile sidebar overlay
      if (window.innerWidth > MOBILE_BP && sidebarMobileOpen) {
        sidebarMobileOpen = false;
        sidebarRef?.closeMobile();
      }

      // If resized to mobile, ensure sidebar uses drawer mode (not collapsed)
      if (window.innerWidth <= MOBILE_BP) {
        sidebarRef?.resetCollapse();
      }
    }, 150);
  }

  function handleNavigate(e) {
    const viewId = e.detail;
    $currentView = viewId;
  }

  async function handleLogout() {
    try {
      await window.electronAPI.auth.logout();
    } catch (err) {
      console.error('Logout error:', err);
    }
  }

  function toggleSidebar() {
    const isMobile = window.innerWidth <= MOBILE_BP;
    if (isMobile) {
      sidebarRef?.toggle();
      sidebarMobileOpen = !sidebarMobileOpen;
    } else {
      // Desktop: toggle the sidebar collapse via the sidebar's own method
      sidebarRef?.toggle();
    }
  }

  function closeMobileSidebar() {
    sidebarRef?.closeMobile();
    sidebarMobileOpen = false;
  }

  function closeApp() {
    window.electronAPI.window.close();
  }
</script>

<div class="dashboard-page">
  <Titlebar />

  <div class="dashboard-layout">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="sidebar-backdrop" class:visible={sidebarMobileOpen} on:click={closeMobileSidebar}></div>
    <Sidebar
      bind:this={sidebarRef}
      {userName}
      userPlan="Free"
      activeId={$currentView}
      on:navigate={handleNavigate}
      on:logout={handleLogout}
      on:mobileClose={() => sidebarMobileOpen = false}
    />

    <div class="dashboard-content">
      <DashboardHeader
        {user}
        {versionInfo}
        {updateAvailable}
        onToggleSidebar={toggleSidebar}
      />

      <div class="dashboard-body">
        {#if $currentView === 'profiles'}
          <ProfilesView />
        {:else if $currentView === 'proxy'}
          <ProxyView />
        {:else if $currentView === 'extensions'}
          <ExtensionsView />
        {:else if $currentView === 'cache'}
          <CacheView />
        {:else if $currentView === 'settings'}
          <SettingsView />
        {:else}
          <div style="padding:32px;color:var(--text-secondary)">
            <h2>{$currentView}</h2>
            <p>This view is not yet implemented.</p>
          </div>
        {/if}
      </div>
    </div>
  </div>

  {#if !versionCheckDone || updateRequired}
    <div class="update-gate" role="dialog" aria-modal="true" aria-labelledby="update-gate-title">
      <div class="update-gate__panel">
        <div class="update-gate__icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
            <path d="M21 3v6h-6"/>
            <path d="M12 7v6l4 2"/>
          </svg>
        </div>
        {#if !versionCheckDone}
          <h2 id="update-gate-title">Checking Version</h2>
          <p>Verifying that this HS Browser build is allowed to run.</p>
        {:else}
          <h2 id="update-gate-title">Update Required</h2>
          <p>
            A newer HS Browser version is required before you continue.
            Current version: {versionInfo?.currentVersion || 'Unknown'}.
            Latest version: {versionInfo?.latestVersion || 'Unknown'}.
          </p>
          <button class="update-gate__btn" type="button" on:click={closeApp}>Close App</button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<ShareModal />
<CreatePanel />
<EditPanel />
<DefaultsPanel />
<ConfirmModal />
