<!--
  BulkBar — shown when profiles are selected, with deselect/share/delete actions.
-->
<script>
  import { selectedIds } from '$lib/stores/profiles.js';
  import { shareModalOpen, shareTargetIds } from '$lib/stores/ui.js';
  import { loadProfiles } from '$lib/services/profile-service.js';
  import { openConfirm } from '$lib/stores/confirm.js';

  $: count = $selectedIds.size;
  $: show = count > 0;

  function deselect() {
    $selectedIds = new Set();
  }

  function shareSelected() {
    if ($selectedIds.size === 0) return;
    $shareTargetIds = Array.from($selectedIds);
    $shareModalOpen = true;
  }

  function deleteSelected() {
    const c = $selectedIds.size;
    if (c === 0) return;
    openConfirm({
      title: `Delete ${c} profile${c > 1 ? 's' : ''}?`,
      message: 'This action cannot be undone. All selected profiles will be permanently removed.',
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        const ids = Array.from($selectedIds);
        let deleted = 0;
        for (const id of ids) {
          try {
            await window.electronAPI.profiles.delete(id);
            deleted++;
          } catch (err) {
            console.error(`Delete failed for ${id}:`, err);
          }
        }
        $selectedIds = new Set();
        if (deleted > 0) await loadProfiles();
      }
    });
  }
</script>

{#if show}
  <div class="bulk-bar" id="bulk-bar">
    <div class="bulk-bar__left">
      <span class="bulk-bar__count">{count} selected</span>
      <button class="bulk-bar__btn" on:click={deselect}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
        <span>Deselect</span>
      </button>
    </div>
    <div class="bulk-bar__right">
      <button class="bulk-bar__action" on:click={shareSelected}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
        </svg>
        <span>Share</span>
      </button>
      <button class="bulk-bar__action bulk-bar__action--danger" on:click={deleteSelected}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
        <span>Delete</span>
      </button>
    </div>
  </div>
{/if}
