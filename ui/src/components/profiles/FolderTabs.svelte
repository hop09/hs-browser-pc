<!--
  FolderTabs — tag-based folder filter tabs.
  Tabs wrap to a new line automatically when they overflow.
-->
<script>
  import { activeFolder, allProfiles, allTags, selectedIds, serverHasMore, serverTotal, visibleProfileCount, PAGE_SIZE } from '$lib/stores/profiles.js';
  import { escapeHTML } from '$lib/utils/helpers.js';
  import { ensureAllProfilesLoaded } from '$lib/services/profile-service.js';

  function setFolder(folder) {
    if (folder === $activeFolder) return;
    $activeFolder = folder;
    $selectedIds = new Set();
    $visibleProfileCount = PAGE_SIZE;
    if (folder !== 'all') {
      void ensureAllProfilesLoaded();
    }
  }
</script>

<div class="folder-tabs" id="folder-tabs">
  <button
    class="folder-tab"
    class:folder-tab--active={$activeFolder === 'all'}
    on:click={() => setFolder('all')}
  >
    <svg class="folder-tab__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    </svg>
    <span>All Profiles</span>
    <span class="folder-tab__count">{$serverHasMore ? $serverTotal || $allProfiles.length : $allProfiles.length}{$serverHasMore ? '+' : ''}</span>
  </button>

  {#each $allTags as { tag, count }}
    <button
      class="folder-tab"
      class:folder-tab--active={$activeFolder === tag}
      on:click={() => setFolder(tag)}
    >
      <svg class="folder-tab__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
      </svg>
      <span>{escapeHTML(tag)}</span>
      <span class="folder-tab__count">{count}{$serverHasMore ? '+' : ''}</span>
    </button>
  {/each}
</div>
