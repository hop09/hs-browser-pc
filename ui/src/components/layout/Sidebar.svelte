<!--
  Sidebar — collapsible dark navigation panel.
-->
<script>
  import { createEventDispatcher } from 'svelte';

  export let userName = 'User';
  export let userPlan = '';
  export let activeId = 'profiles';

  const dispatch = createEventDispatcher();

  const ICONS = {
    profiles: '<svg viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    proxy: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    extensions: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    fingerprint: '<svg viewBox="0 0 24 24"><path d="M12 10a2 2 0 0 0-2 2c0 1.02.77 2 2 2"/><path d="M12 6a6 6 0 0 0-6 6c0 1.63.46 3.14 1.26 4.38"/><path d="M12 6a6 6 0 0 1 6 6c0 1.63-.46 3.14-1.26 4.38"/><path d="M12 2C6.48 2 2 6.48 2 12c0 2.81 1.1 5.37 2.88 7.25"/><path d="M12 2c5.52 0 10 4.48 10 10 0 2.81-1.1 5.37-2.88 7.25"/></svg>',
    sync: '<svg viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"/></svg>',
    settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    cache: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.22-8.56"/><path d="M21 3v6h-6"/></svg>',
    logout: '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    chevron: '<svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>',
    collapseArrow: '<svg viewBox="0 0 24 24"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>',
    expandArrow: '<svg viewBox="0 0 24 24"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>',
  };

  const NAV_SECTIONS = [
    {
      section: 'Main Menu',
      items: [
        { id: 'profiles', icon: 'profiles', label: 'Browser Profiles' },
        { id: 'proxy', icon: 'proxy', label: 'Proxy Manager' },
        { id: 'extensions', icon: 'extensions', label: 'Extensions' },
        // { id: 'fingerprint', icon: 'fingerprint', label: 'Fingerprint' },
      ],
    },
    {
      section: 'Management',
      items: [
        // { id: 'sync', icon: 'sync', label: 'Cloud Sync' },
        { id: 'cache', icon: 'cache', label: 'Cache & Storage' },
        { id: 'settings', icon: 'settings', label: 'Settings' },
      ],
    },
  ];

  let collapsed = false;
  let mobileOpen = false;
  let expandedSubmenus = {};

  $: initials = (userName || 'U').slice(0, 2).toUpperCase();

  /** Check if we're in mobile/tablet viewport */
  function isMobileViewport() {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  function toggleCollapse() {
    if (isMobileViewport()) return; // On mobile, sidebar is drawer-based
    collapsed = !collapsed;
    dispatch('collapse', collapsed);
  }

  function handleNavClick(item) {
    if (item.children && item.children.length > 0) {
      expandedSubmenus[item.id] = !expandedSubmenus[item.id];
      return;
    }
    activeId = item.id;
    dispatch('navigate', item.id);
    // Auto-close sidebar on mobile after navigation
    if (isMobileViewport() && mobileOpen) {
      mobileOpen = false;
      dispatch('mobileClose');
    }
  }

  function handleLogout() {
    dispatch('logout');
  }

  /** Close the mobile overlay */
  export function closeMobile() {
    mobileOpen = false;
  }

  /** Reset collapsed state (used when entering mobile viewport) */
  export function resetCollapse() {
    collapsed = false;
  }

  export function toggle() {
    if (isMobileViewport()) {
      mobileOpen = !mobileOpen;
    } else {
      collapsed = !collapsed;
    }
  }
</script>

<aside class="sidebar" class:collapsed={collapsed} class:sidebar--mobile-open={mobileOpen} id="app-sidebar">
  <!-- Brand -->
  <div class="sidebar__brand">
    {#if collapsed}
      <span class="sidebar__app-name sidebar__app-name--compact">HS</span>
    {:else}
      <span class="sidebar__app-name">HS Browser</span>
    {/if}
    <button class="sidebar__collapse-btn" on:click={toggleCollapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
      {@html collapsed ? ICONS.expandArrow : ICONS.collapseArrow}
    </button>
  </div>

  <!-- Navigation -->
  <nav class="sidebar__nav">
    {#each NAV_SECTIONS as section}
      <div class="sidebar__section">{section.section}</div>
      {#each section.items as item}
        <button
          class="sidebar__item"
          class:active={item.id === activeId}
          data-nav={item.id}
          title={collapsed ? item.label : ''}
          on:click={() => handleNavClick(item)}
        >
          <span class="sidebar__item-icon">{@html ICONS[item.icon] || ''}</span>
          <span class="sidebar__item-label">{item.label}</span>
          {#if item.badge}
            <span class="sidebar__item-badge">{item.badge}</span>
          {/if}
          {#if item.children && item.children.length > 0}
            <span class="sidebar__item-chevron">{@html ICONS.chevron}</span>
          {/if}
        </button>
        {#if item.children && expandedSubmenus[item.id]}
          <div class="sidebar__submenu open" data-parent={item.id}>
            {#each item.children as child}
              <button
                class="sidebar__item"
                class:active={child.id === activeId}
                data-nav={child.id}
                on:click={() => handleNavClick(child)}
              >
                <span class="sidebar__item-label">{child.label}</span>
              </button>
            {/each}
          </div>
        {/if}
      {/each}
    {/each}
  </nav>

  <!-- Footer / User -->
  <!-- <div class="sidebar__footer">
    <div class="sidebar__user">
      <div class="sidebar__avatar">{initials}</div>
      <div class="sidebar__user-info">
        <span class="sidebar__user-name">{userName}</span>
        {#if userPlan}
          <span class="sidebar__user-plan">{userPlan}</span>
        {/if}
      </div>
      <button class="sidebar__logout" on:click={handleLogout} aria-label="Logout">
        {@html ICONS.logout}
      </button>
    </div>
  </div> -->
</aside>
