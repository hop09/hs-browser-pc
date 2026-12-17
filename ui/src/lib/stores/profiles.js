/**
 * Profile Stores — reactive state for profiles, filtering, and pagination.
 */

import { writable, derived } from 'svelte/store';

export const PAGE_SIZE = 10;

// Core profile data
export const allProfiles = writable([]);
export const runningProfiles = writable(new Set());

// Per-profile activity status: Map<profileId, { status: string, label: string }>
// Possible statuses: 'idle' | 'saving' | 'syncing' | 'updating' | 'downloading' | 'launching' | 'closing'
export const profileStatuses = writable(new Map());

/** Set a profile's activity status */
export function setProfileStatus(id, status, label) {
  profileStatuses.update(map => {
    const next = new Map(map);
    if (!status || status === 'idle') {
      next.delete(id);
    } else {
      next.set(id, { status, label: label || status });
    }
    return next;
  });
}

/** Clear a profile's activity status */
export function clearProfileStatus(id) {
  setProfileStatus(id, null);
}

// Search + Sort
export const searchQuery = writable('');
export const sortKey = writable('updatedAt');
export const sortDir = writable('desc');

// Multi-select
export const selectedIds = writable(new Set());

// Folders (tag-based)
export const activeFolder = writable('all');

// Server pagination
export const serverPage = writable(0);
export const serverHasMore = writable(true);
export const serverTotal = writable(0);
export const isLoading = writable(false);
export const isLoadingAllProfiles = writable(false);
export const visibleProfileCount = writable(PAGE_SIZE);

// Derived: unique tags with counts
export const allTags = derived(allProfiles, ($profiles) => {
  const tagMap = new Map();
  $profiles.forEach(p => {
    (p.tags || []).forEach(tag => {
      tagMap.set(tag, (tagMap.get(tag) || 0) + 1);
    });
  });
  return Array.from(tagMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tag, count]) => ({ tag, count }));
});

// Derived: filtered + sorted profiles
export const filteredProfiles = derived(
  [allProfiles, activeFolder, searchQuery, sortKey, sortDir],
  ([$all, $folder, $search, $sKey, $sDir]) => {
    let result = [...$all];

    // Folder filter
    if ($folder !== 'all') {
      result = result.filter(p => (p.tags || []).includes($folder));
    }

    // Search filter
    if ($search) {
      const q = $search.toLowerCase();
      result = result.filter(p => {
        const name = (p.name || '').toLowerCase();
        const notes = (p.notes || '').toLowerCase();
        const tags = (p.tags || []).join(' ').toLowerCase();
        const proxy = p.proxy?.host ? `${p.proxy.type}://${p.proxy.host}:${p.proxy.port}` : '';
        const ua = (p.fingerprint?.userAgent || '').toLowerCase();
        return name.includes(q) || notes.includes(q) || tags.includes(q) || proxy.includes(q) || ua.includes(q);
      });
    }

    // Sort
    result.sort((a, b) => {
      let valA, valB;
      if ($sKey === 'name') {
        valA = (a.name || '').toLowerCase();
        valB = (b.name || '').toLowerCase();
      } else if ($sKey === 'createdAt') {
        valA = a.createdAt || '';
        valB = b.createdAt || '';
      } else {
        // Last Modified: prefer local lastUsed, fall back to updatedAt, then createdAt
        valA = a.lastUsed || a.updatedAt || a.createdAt || '';
        valB = b.lastUsed || b.updatedAt || b.createdAt || '';
      }
      if (valA < valB) return $sDir === 'asc' ? -1 : 1;
      if (valA > valB) return $sDir === 'asc' ? 1 : -1;
      // Stable tie-breaker: sort by id to prevent random reordering
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

    return result;
  }
);

// Derived: profiles currently revealed in the table. Background loading can
// fill allProfiles/filteredProfiles, but the UI reveals rows in PAGE_SIZE
// chunks as the user scrolls.
export const visibleProfiles = derived(
  [filteredProfiles, visibleProfileCount],
  ([$filtered, $visibleCount]) => $filtered.slice(0, Math.max(PAGE_SIZE, $visibleCount || PAGE_SIZE))
);
