<!--
  Toolbar — Create Profile button, Search input, Sort select.
-->
<script>
  import { onMount } from 'svelte';
  import { searchQuery, sortKey, sortDir, runningProfiles, isLoadingAllProfiles, allProfiles, serverTotal, visibleProfileCount, PAGE_SIZE } from '$lib/stores/profiles.js';
  import { createPanelOpen } from '$lib/stores/ui.js';
  import { openConfirm } from '$lib/stores/confirm.js';
  import { closeAllBrowsers, ensureAllProfilesLoaded } from '$lib/services/profile-service.js';
  import CustomSelect from '../shared/CustomSelect.svelte';

  const SORT_STORAGE_KEY = 'hbrowser.profileSort';
  const VALID_SORTS = new Set([
    'updatedAt-desc',
    'name-asc',
    'name-desc',
    'createdAt-desc',
    'createdAt-asc'
  ]);

  let debounceTimer = null;
  let searchValue = '';
  let sortValue = 'updatedAt-desc';
  let sortPreferenceLoaded = false;
  let closingAll = false;

  onMount(() => {
    try {
      const savedSort = window.localStorage?.getItem(SORT_STORAGE_KEY);
      if (savedSort && VALID_SORTS.has(savedSort)) {
        sortValue = savedSort;
      }
    } catch (err) {
      console.warn('Unable to load saved profile sort:', err);
    } finally {
      sortPreferenceLoaded = true;
    }
  });

  function handleSearch() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const query = searchValue.trim().toLowerCase();
      $searchQuery = query;
      $visibleProfileCount = PAGE_SIZE;
      if (query) {
        void ensureAllProfilesLoaded();
      }
    }, 200);
  }

  $: {
    const [key, dir] = sortValue.split('-');
    $sortKey = key;
    $sortDir = dir;
    $visibleProfileCount = PAGE_SIZE;
    if (sortPreferenceLoaded && VALID_SORTS.has(sortValue)) {
      try {
        window.localStorage?.setItem(SORT_STORAGE_KEY, sortValue);
      } catch (err) {
        console.warn('Unable to save profile sort:', err);
      }
    }
  }

  function openCreatePanel() {
    $createPanelOpen = true;
  }
  function closeAllBrowsersConfirm() {
    if (closingAll || $runningProfiles.size === 0) return;
    openConfirm({
      title: 'Close all browsers?',
      message: 'This closes every running profile browser. It does not delete profile data.',
      confirmLabel: 'Close All',
      variant: 'danger',
      onConfirm: async () => {
        closingAll = true;
        try {
          await closeAllBrowsers();
        } catch (err) {
          console.error('Failed to close all browsers:', err);
        } finally {
          closingAll = false;
        }
      }
    });
  }
</script>

<div class="toolbar" id="toolbar">
  <div class="toolbar__left">
    <button class="btn btn--accent btn--sm" on:click={openCreatePanel}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px">
        <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
      </svg>
      <span>Create Profile</span>
    </button>
    <button class="btn btn--ghost btn--sm" on:click={closeAllBrowsersConfirm} disabled={closingAll || $runningProfiles.size === 0}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px">
        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
      <span>Close All</span>
    </button>
  </div>
  <div class="toolbar__right">
    <div class="toolbar__search">
      <svg class="toolbar__search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input
        class="toolbar__search-input"
        type="text"
        placeholder="Search profiles..."
        bind:value={searchValue}
        on:input={handleSearch}
      />
    </div>
    {#if $isLoadingAllProfiles}
      <span class="toolbar__search-status" role="status">Loading profiles in background… {$allProfiles.length}/{$serverTotal || '?'}</span>
    {:else if $searchQuery}
      <span class="toolbar__search-status">Searched all {$allProfiles.length} profiles</span>
    {/if}
    <div class="toolbar__sort">
      <label class="toolbar__sort-label">Sort:</label>
      <CustomSelect
        bind:value={sortValue}
        options={[
          {value: 'updatedAt-desc', label: 'Last Modified'},
          {value: 'name-asc', label: 'Name A-Z'},
          {value: 'name-desc', label: 'Name Z-A'},
          {value: 'createdAt-desc', label: 'Newest First'},
          {value: 'createdAt-asc', label: 'Oldest First'}
        ]}
      />
    </div>
  </div>
</div>
