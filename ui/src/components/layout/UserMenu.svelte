<!--
  UserMenu — dropdown with user info and logout.
-->
<script>
  import { escapeHTML } from '$lib/utils/helpers.js';

  export let user = null;

  let open = false;

  $: userName = user?.username || 'User';
  $: userEmail = user?.email || '';
  $: initials = (userName || 'U').slice(0, 2).toUpperCase();

  function toggle(e) {
    e.stopPropagation();
    open = !open;
  }

  function close() {
    open = false;
  }

  async function handleLogout() {
    try {
      await window.electronAPI.auth.logout();
    } catch (err) {
      console.error('Logout failed:', err);
    }
  }

  // Close on outside click
  function handleWindowClick() {
    if (open) open = false;
  }
</script>

<svelte:window on:click={handleWindowClick} />

<div class="user-menu" id="user-menu">
  <button class="user-menu__trigger" on:click={toggle} aria-label="User menu">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  </button>
  <div class="user-menu__dropdown" class:open>
    <div class="user-menu__info">
      <div class="user-menu__avatar">{initials}</div>
      <div class="user-menu__details">
        <span class="user-menu__name">{userName}</span>
        <span class="user-menu__email">{userEmail}</span>
      </div>
    </div>
    <div class="user-menu__divider"></div>
    <button class="user-menu__item user-menu__item--danger" on:click={handleLogout}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
      </svg>
      <span>Log out</span>
    </button>
  </div>
</div>
