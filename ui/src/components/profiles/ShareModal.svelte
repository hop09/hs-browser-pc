<!--
  ShareModal — modal dialog to share profiles with another user.
-->
<script>
  import { shareModalOpen, shareTargetIds } from '$lib/stores/ui.js';
  import { allProfiles, selectedIds } from '$lib/stores/profiles.js';
  import { escapeHTML } from '$lib/utils/helpers.js';
  import CustomSelect from '../shared/CustomSelect.svelte';

  let username = '';
  let permission = 'read';
  let sharing = false;
  let shareError = '';
  let inputEl;

  $: profileNames = $shareTargetIds.map(id => {
    const p = $allProfiles.find(p => p.id === id);
    return p ? p.name : id;
  });

  function closeModal() {
    $shareModalOpen = false;
    $shareTargetIds = [];
    username = '';
    permission = 'read';
    shareError = '';
  }

  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) closeModal();
  }

  async function handleShare() {
    if (!username.trim()) {
      inputEl?.focus();
      inputEl?.classList.add('modal__input--error');
      setTimeout(() => inputEl?.classList.remove('modal__input--error'), 1500);
      return;
    }

    sharing = true;
    shareError = '';
    const cleanUsername = username.trim();
    let shared = 0;
    const failures = [];
    for (const id of $shareTargetIds) {
      try {
        const result = await window.electronAPI.sync.shareProfile(id, cleanUsername, permission);
        allProfiles.update(profiles => profiles.map(p => {
          if (p.id !== id) return p;
          if (result?.profile?.sharedWith) return { ...p, sharedWith: result.profile.sharedWith };
          const existing = Array.isArray(p.sharedWith) ? p.sharedWith : [];
          const next = existing.filter(entry => String(typeof entry === 'string' ? entry : entry?.username || entry?.email || '').trim().toLowerCase() !== cleanUsername.toLowerCase());
          return { ...p, sharedWith: [...next, { username: cleanUsername, permission }] };
        }));
        shared++;
      } catch (err) {
        failures.push(err?.message || 'Share failed');
        console.error(`Share failed for ${id}:`, err);
      }
    }
    sharing = false;

    if (failures.length > 0) {
      shareError = shared > 0
        ? `Shared ${shared} profile(s), but ${failures.length} failed: ${failures[0]}`
        : failures[0];
      return;
    }

    if (shared > 0) {
      if (shared > 1) {
        $selectedIds = new Set();
      }
      closeModal();
    }
  }
</script>

{#if $shareModalOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="modal-overlay" on:click={handleOverlayClick}>
    <div class="modal">
      <div class="modal__header">
        <h3 class="modal__title">Share Profiles</h3>
        <button class="modal__close" on:click={closeModal} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="modal__body">
        <p class="modal__desc">Share selected profiles with another user.</p>
        <div class="modal__field">
          <label class="modal__label" for="share-username">Username or Email</label>
          <input
            class="modal__input"
            type="text"
            id="share-username"
            placeholder="Enter username or email..."
            autocomplete="off"
            bind:value={username}
            bind:this={inputEl}
          />
        </div>
        <div class="modal__field">
          <label class="modal__label">Permission</label>
          <CustomSelect
            bind:value={permission}
            options={[
              {value: 'read', label: 'Read Only'},
              {value: 'write', label: 'Read & Write'}
            ]}
          />
        </div>
        <div class="modal__profiles">
          {#each profileNames as name}
            <span class="modal__profile-chip">{escapeHTML(name)}</span>
          {/each}
        </div>
        {#if shareError}
          <p class="modal__error" role="alert">{shareError}</p>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--outline btn--sm" on:click={closeModal}>Cancel</button>
        <button class="btn btn--accent btn--sm" disabled={sharing} on:click={handleShare}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px">
            <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
          </svg>
          <span>{sharing ? 'Sharing...' : 'Share'}</span>
        </button>
      </div>
    </div>
  </div>
{/if}
