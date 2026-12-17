<!--
  ProfilesView — wraps BulkBar, Toolbar, ProfileTable, and LoadMore.
  This is the main profiles page content.
-->
<script>
  import BulkBar from './BulkBar.svelte';
  import Toolbar from './Toolbar.svelte';
  import ProfileTable from './ProfileTable.svelte';
  import LoadMore from './LoadMore.svelte';
  import { selectedIds } from '$lib/stores/profiles.js';
</script>

<div id="view-profiles">
  <BulkBar />

  {#if $selectedIds.size === 0}
    <Toolbar />
  {/if}

  <ProfileTable />
  <LoadMore />
</div>
