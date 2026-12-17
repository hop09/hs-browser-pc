<!--
  ProfileTable — renders the table header, rows, empty state, and no-results state.
-->
<script>
  import { filteredProfiles, visibleProfiles, allProfiles, selectedIds, isLoading, isLoadingAllProfiles, searchQuery } from '$lib/stores/profiles.js';
  import { createPanelOpen } from '$lib/stores/ui.js';
  import ProfileRow from './ProfileRow.svelte';

  $: hasProfiles = $allProfiles.length > 0;
  $: hasResults = $filteredProfiles.length > 0;
  $: visibleIds = $visibleProfiles.map(p => p.id);
  $: allSelected = visibleIds.length > 0 && visibleIds.every(id => $selectedIds.has(id));
  $: isSearchingAll = !!$searchQuery && $isLoadingAllProfiles;

  function handleSelectAll(e) {
    if (e.target.checked) {
      selectedIds.update(set => {
        const next = new Set(set);
        visibleIds.forEach(id => next.add(id));
        return next;
      });
    } else {
      selectedIds.update(set => {
        const next = new Set(set);
        visibleIds.forEach(id => next.delete(id));
        return next;
      });
    }
  }

  function openCreatePanel() {
    $createPanelOpen = true;
  }
</script>

<div class="profile-table-wrap">
  {#if $isLoading && $allProfiles.length === 0}
    <table class="profile-table">
      <tbody>
        <tr class="profile-row profile-row--loading">
          <td colspan="9" style="text-align:center;padding:48px 16px;color:var(--text-secondary)">
            <div style="display:flex;align-items:center;justify-content:center;gap:10px">
              <span class="btn__spinner" style="display:block;position:static;width:18px;height:18px;border-width:2px"></span>
              <span>Fetching profiles from server...</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  {:else if hasResults}
    <table class="profile-table">
      <thead>
        <tr>
          <th class="profile-table__th profile-table__th--check">
            <label class="check-wrap">
              <input type="checkbox" checked={allSelected} on:change={handleSelectAll} />
              <span class="check-box"></span>
            </label>
          </th>
          <th class="profile-table__th profile-table__th--no">No.</th>
          <th class="profile-table__th profile-table__th--name">Profile Name</th>
          <th class="profile-table__th profile-table__th--status">Info</th>
          <th class="profile-table__th profile-table__th--proxy">Proxy</th>
          <th class="profile-table__th profile-table__th--comment">Comment</th>
          <th class="profile-table__th profile-table__th--tags">Tags</th>
          <th class="profile-table__th profile-table__th--activity">Status</th>
          <th class="profile-table__th profile-table__th--actions">Operation</th>
        </tr>
      </thead>
      <tbody>
        {#each $visibleProfiles as profile, i (profile.id)}
          <ProfileRow {profile} index={i + 1} />
        {/each}
      </tbody>
    </table>
  {:else if !hasProfiles}
    <!-- Empty State -->
    <div class="profile-table__empty">
      <div class="profile-table__empty-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
        </svg>
      </div>
      <span class="profile-table__empty-title">No profiles yet</span>
      <span class="profile-table__empty-text">Create your first browser profile to get started.</span>
      <button class="btn btn--accent btn--sm" on:click={openCreatePanel}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px">
          <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        <span>Create Profile</span>
      </button>
    </div>
  {:else}
    <!-- No Results -->
    <div class="profile-table__empty">
      {#if isSearchingAll}
        <span class="profile-table__empty-title">Searching all profiles…</span>
        <span class="profile-table__empty-text">Loading the remaining profiles before showing final search results.</span>
      {:else}
        <span class="profile-table__empty-title">No profiles found</span>
        <span class="profile-table__empty-text">Try adjusting your search or folder filter.</span>
      {/if}
    </div>
  {/if}
</div>
