<!--
  ContextMenu — dropdown with duplicate, export, share, delete.
  Portaled to document.body to escape overflow/z-index issues.
-->
<script>
  import { createEventDispatcher, onMount, onDestroy } from 'svelte';
  import { shareModalOpen, shareTargetIds } from '$lib/stores/ui.js';
  import { runningProfiles } from '$lib/stores/profiles.js';
  import { loadProfiles } from '$lib/services/profile-service.js';
  import { openConfirm } from '$lib/stores/confirm.js';

  export let profile;
  export let anchor = null;
  $: profileId = profile?.id ?? profile;
  $: isRunning = $runningProfiles.has(profileId);
  $: isReadOnly = !!profile?.sharedBy && profile?.permission === 'read';

  const dispatch = createEventDispatcher();

  let menuEl;
  let style = '';

  // Portal action: move to body to escape overflow clipping
  function portal(node) {
    document.body.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    };
  }

  onMount(() => {
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      let top = rect.bottom + 4;
      let left = rect.left - 120;

      // Adjust if off-screen
      requestAnimationFrame(() => {
        if (!menuEl) return;
        const menuRect = menuEl.getBoundingClientRect();
        if (menuRect.right > window.innerWidth) left = window.innerWidth - menuRect.width - 8;
        if (menuRect.bottom > window.innerHeight) top = rect.top - menuRect.height - 4;
        if (left < 4) left = 4;
        style = `position:fixed;top:${top}px;left:${left}px;z-index:9999`;
      });

      style = `position:fixed;top:${top}px;left:${left}px;z-index:9999`;
    }

    // Close on outside click (next tick to skip the opening click)
    setTimeout(() => {
      document.addEventListener('mousedown', handleOutsideClick, true);
    }, 0);
  });

  onDestroy(() => {
    document.removeEventListener('mousedown', handleOutsideClick, true);
  });

  function handleOutsideClick(e) {
    // Only close if click is outside menu AND outside the anchor button
    if (menuEl && !menuEl.contains(e.target) && anchor && !anchor.contains(e.target)) {
      dispatch('close');
    }
  }

  async function handleAction(action) {
    dispatch('close');

    if (action === 'focus') {
      try {
        await window.electronAPI.browser.focus(profileId);
      } catch (err) { console.error('Focus failed:', err); }
    } else if (action === 'duplicate') {
      try {
        await window.electronAPI.profiles.duplicate(profileId);
        await loadProfiles();
      } catch (err) { console.error('Duplicate failed:', err); }
    } else if (action === 'export') {
      try {
        await window.electronAPI.profiles.export(profileId);
      } catch (err) { console.error('Export failed:', err); }
    } else if (action === 'share') {
      $shareTargetIds = [profileId];
      $shareModalOpen = true;
    } else if (action === 'delete') {
      openConfirm({
        title: 'Delete profile?',
        message: 'This action cannot be undone. The profile and its data will be permanently removed.',
        confirmLabel: 'Delete',
        variant: 'danger',
        onConfirm: async () => {
          try {
            await window.electronAPI.profiles.delete(profileId);
            await loadProfiles();
          } catch (err) { console.error('Delete failed:', err); }
        }
      });
    }
  }
</script>

<div class="ctx-menu" bind:this={menuEl} {style} use:portal on:mousedown|stopPropagation on:click|stopPropagation>
  {#if isRunning}
  <button class="ctx-menu__item" on:click={() => handleAction('focus')}>
    <svg viewBox="0 0 24 24"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>
    <span>Switch / Focus Window</span>
  </button>
  {/if}
  <button class="ctx-menu__item" on:click={() => handleAction('duplicate')}>
    <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
    <span>Duplicate</span>
  </button>
  <button class="ctx-menu__item" on:click={() => handleAction('export')}>
    <svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    <span>Export</span>
  </button>
  {#if !isReadOnly}
  <button class="ctx-menu__item" on:click={() => handleAction('share')}>
    <svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
    <span>Share</span>
  </button>
  {/if}
  {#if !isReadOnly}
  <div class="ctx-menu__divider"></div>
  <button class="ctx-menu__item ctx-menu__item--danger" on:click={() => handleAction('delete')}>
    <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
    <span>Delete</span>
  </button>
  {/if}
</div>
