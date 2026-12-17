<!--
  LoadMore — reveals background-loaded profiles on scroll.

  Loading model:
  - First page (10) is shown immediately.
  - Remaining pages load in the background into allProfiles.
  - This sentinel reveals the next 10 filtered profiles when scrolled into view.
  - Search uses the same background-loaded list, so matches appear as pages arrive
    and are revealed in chunks like normal browsing.
-->
<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import {
    serverHasMore,
    filteredProfiles,
    visibleProfiles,
    visibleProfileCount,
    serverTotal,
    allProfiles,
    isLoading,
    isLoadingAllProfiles,
    PAGE_SIZE
  } from '$lib/stores/profiles.js';
  import { ensureAllProfilesLoaded } from '$lib/services/profile-service.js';

  let sentinel;
  let observer = null;
  let revealing = false;

  $: hasHiddenLoaded = $filteredProfiles.length > $visibleProfiles.length;
  $: canShow = hasHiddenLoaded || $serverHasMore || $isLoadingAllProfiles;
  $: loadedTotal = $serverTotal || $allProfiles.length;
  $: statusText = $isLoadingAllProfiles
    ? `Loaded ${$allProfiles.length}/${loadedTotal} • Showing ${$visibleProfiles.length} of ${$filteredProfiles.length}`
    : `Showing ${$visibleProfiles.length} of ${$filteredProfiles.length}`;

  /** Walk up the DOM to find the nearest scrollable ancestor. */
  function getScrollParent(el) {
    while (el && el !== document.documentElement) {
      const style = window.getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflow + style.overflowY)) return el;
      el = el.parentElement;
    }
    return null;
  }

  function sentinelNearBottom() {
    if (!sentinel) return false;
    const scrollParent = getScrollParent(sentinel);
    const sentinelRect = sentinel.getBoundingClientRect();
    const containerBottom = scrollParent
      ? scrollParent.getBoundingClientRect().bottom
      : window.innerHeight;
    return sentinelRect.top < containerBottom + 200;
  }

  async function revealMore() {
    if (revealing) return;
    if (!$serverHasMore && !hasHiddenLoaded) return;

    revealing = true;
    try {
      if ($serverHasMore) {
        void ensureAllProfilesLoaded();
      }

      if (hasHiddenLoaded) {
        visibleProfileCount.update((count) => count + PAGE_SIZE);
        await tick();
      }

      // If the sentinel is still visible (short list / tall screen), reveal
      // another chunk so the user is not stuck waiting for a scroll event.
      if (sentinelNearBottom() && $filteredProfiles.length > $visibleProfiles.length) {
        revealing = false;
        await revealMore();
      }
    } finally {
      revealing = false;
    }
  }

  function setupObserver() {
    if (observer) { observer.disconnect(); observer = null; }
    if (!sentinel) return;

    const scrollParent = getScrollParent(sentinel);
    observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void revealMore();
      },
      {
        root: scrollParent ?? null,
        rootMargin: '200px',
      }
    );
    observer.observe(sentinel);
  }

  $: if (sentinel && hasHiddenLoaded && sentinelNearBottom()) {
    void revealMore();
  }

  onMount(() => {
    setupObserver();
    if ($serverHasMore) void ensureAllProfilesLoaded();
  });

  onDestroy(() => {
    if (observer) observer.disconnect();
  });
</script>

<div class="load-more-sentinel" bind:this={sentinel}>
  {#if canShow}
    <div class="load-more">
      {#if $isLoading || $isLoadingAllProfiles}
        <span class="load-more__spinner" aria-label="Loading..."></span>
      {/if}
      <span class="load-more__count">{statusText}</span>
      {#if hasHiddenLoaded}
        <button class="btn btn--ghost btn--sm load-more__all" on:click={revealMore}>
          <span class="btn__text">Show More</span>
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .load-more-sentinel {
    min-height: 1px;
  }

  .load-more {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 16px 0 8px;
  }

  .load-more__spinner {
    display: inline-block;
    width: 20px;
    height: 20px;
    border: 2.5px solid var(--border-color, #e2e8f0);
    border-top-color: var(--accent, #f59e0b);
    border-radius: 50%;
    animation: lm-spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes lm-spin {
    to { transform: rotate(360deg); }
  }
</style>
