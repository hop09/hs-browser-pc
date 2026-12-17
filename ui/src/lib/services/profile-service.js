/**
 * Profile Service — data fetching, normalization, and server pagination.
 */

import {
  allProfiles,
  runningProfiles,
  serverPage,
  serverHasMore,
  serverTotal,
  isLoading,
  isLoadingAllProfiles,
  visibleProfileCount,
  PAGE_SIZE,
  setProfileStatus,
  clearProfileStatus,
} from "../stores/profiles.js";
import { get } from "svelte/store";

/**
 * Normalize a remote profile: extract data from metadata wrapper.
 * Server returns { id, name, notes, metadata: { ...fullProfile } }
 */
export function normalizeRemoteProfile(remote) {
  let profile;

  if (
    remote.metadata &&
    typeof remote.metadata === "object" &&
    !Array.isArray(remote.metadata)
  ) {
    profile = { ...remote.metadata };
  } else if (remote.metadata && typeof remote.metadata === "string") {
    try {
      profile = JSON.parse(remote.metadata);
    } catch (err) {
      console.warn("Failed to parse remote profile metadata:", err);
      profile = { ...remote };
    }
  } else if (remote.data && typeof remote.data === "object") {
    profile = { ...remote.data };
  } else {
    profile = { ...remote };
  }

  profile.id = remote.id || profile.id;
  if (!profile.name && remote.name) profile.name = remote.name;
  if (!profile.notes && remote.notes) profile.notes = remote.notes;
  if (remote.extensions) profile.extensions = remote.extensions;
  if (remote.defaultExtensions)
    profile.defaultExtensions = remote.defaultExtensions;
  profile.engine = "ix";

  if (
    profile.storage?.googleServices !== undefined &&
    profile.storage.enableGoogleServices === undefined
  ) {
    profile.storage.enableGoogleServices = profile.storage.googleServices;
  }

  const sharedBy = profile.sharedBy ?? profile.shared_by ?? remote.sharedBy ?? remote.shared_by ?? null;
  const sharedWithRaw = profile.sharedWith ?? profile.shared_with ?? remote.sharedWith ?? remote.shared_with ?? [];
  const sharedWithByIdentity = new Map();
  if (Array.isArray(sharedWithRaw)) {
    for (const entry of sharedWithRaw) {
      const username = typeof entry === "string" ? entry : entry?.username || entry?.email || entry?.name;
      if (!username) continue;
      const entryPermission = entry?.permission === "write" ? "write" : "read";
      sharedWithByIdentity.set(String(username).trim().toLowerCase(), {
        ...(typeof entry === "object" ? entry : {}),
        username: String(username).trim(),
        permission: entryPermission,
      });
    }
  }
  profile.sharedBy = sharedBy;
  profile.sharedWith = Array.from(sharedWithByIdentity.values());
  profile.permission = profile.permission === "write" || remote.permission === "write"
    ? "write"
    : profile.permission === "read" || remote.permission === "read" || sharedBy
      ? "read"
      : null;
  delete profile.shared_by;
  delete profile.shared_with;

  return profile;
}

function mergeProfilesById(existing, incoming) {
  const map = new Map();
  existing.forEach((profile) => map.set(profile.id, profile));
  incoming.forEach((profile) => {
    if (!profile?.id) return;
    map.set(profile.id, { ...(map.get(profile.id) || {}), ...profile });
  });
  return Array.from(map.values());
}

async function getLocalProfilesSafe() {
  try {
    return (await window.electronAPI.profiles.getAll()) || [];
  } catch (err) {
    console.warn("Failed to load local profiles:", err);
    return [];
  }
}

/**
 * Load the first page of profiles from the server.
 * Always starts fresh — never serves stale cached data.
 */
export async function loadProfiles() {
  allProfiles.set([]);
  serverPage.set(0);
  serverHasMore.set(true);
  serverTotal.set(0);
  visibleProfileCount.set(PAGE_SIZE);
  await fetchNextPage();
  // Show the first page immediately, then fill the rest in the background.
  // The table reveals background-loaded rows on scroll via visibleProfileCount.
  void ensureAllProfilesLoaded();
}

/**
 * Fetch the next page from the cloud server and append to allProfiles.
 *
 * Remote is the sole source of truth. Local disk profiles (profiles.json)
 * are NEVER merged into the displayed list — they only act as an emergency
 * fallback when the network is completely unreachable.
 */
export async function fetchNextPage() {
  if (get(isLoading) || !get(serverHasMore)) return;
  isLoading.set(true);

  try {
    const nextPage = get(serverPage) + 1;
    const result = await window.electronAPI.sync.getRemoteProfilesPage(
      nextPage,
      PAGE_SIZE,
    );

    if (result && Array.isArray(result.data)) {
      // Normalize and accumulate pages — no local-cache merge
      const normalized = result.data.map(normalizeRemoteProfile);
      allProfiles.update((prev) => mergeProfilesById(prev, normalized));
      serverPage.set(result.current_page || nextPage);
      serverHasMore.set(result.has_more === true);
      serverTotal.set(result.total || get(allProfiles).length);
    } else if (Array.isArray(result)) {
      // Legacy flat-array response shape
      const normalized = result.map(normalizeRemoteProfile);
      allProfiles.set(normalized);
      serverHasMore.set(false);
      serverTotal.set(normalized.length);
    } else {
      serverHasMore.set(false);
    }
  } catch (err) {
    console.error("Failed to fetch profiles from server:", err);
    // Emergency fallback: show local profiles ONLY when nothing has loaded yet
    // and the server is completely unreachable.
    if (get(allProfiles).length === 0) {
      try {
        const local = (await window.electronAPI.profiles.getAll()) || [];
        allProfiles.set(local);
      } catch (localErr) {
        console.warn("Failed to load local profile fallback:", localErr);
      }
    }
    serverHasMore.set(false);
  }

  isLoading.set(false);
}

let loadAllProfilesPromise = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Load every remaining profile page before search/filter actions that need
 * the complete profile list. This keeps already-loaded profiles in place and
 * appends missing pages instead of replacing the list with one bulk response.
 */
export async function ensureAllProfilesLoaded() {
  if (!get(serverHasMore)) return;
  if (loadAllProfilesPromise) return loadAllProfilesPromise;

  loadAllProfilesPromise = (async () => {
    isLoadingAllProfiles.set(true);
    try {
      let guard = 0;
      while (get(serverHasMore) && guard < 1000) {
        guard += 1;
        if (get(isLoading)) {
          await sleep(50);
          continue;
        }

        const beforePage = get(serverPage);
        const beforeCount = get(allProfiles).length;
        await fetchNextPage();

        if (
          get(serverHasMore) &&
          get(serverPage) === beforePage &&
          get(allProfiles).length === beforeCount
        ) {
          break;
        }
      }
    } finally {
      isLoadingAllProfiles.set(false);
    }
  })();

  try {
    await loadAllProfilesPromise;
  } finally {
    loadAllProfilesPromise = null;
  }
}

/**
 * Fetch ALL remaining profiles. Kept for existing callers; now uses the same
 * page-by-page loader as search so partial failures do not wipe loaded rows.
 */
export async function fetchAllProfiles() {
  await ensureAllProfilesLoaded();
}

/**
 * Check which browsers are currently running.
 */
export async function checkRunningBrowsers() {
  try {
    const running = await window.electronAPI.browser.getRunning();
    if (Array.isArray(running)) {
      runningProfiles.set(new Set(running));
    }
  } catch (err) {
    console.warn("Failed to check running browsers:", err);
  }
}

/**
 * Close every running profile browser and refresh the running set.
 */
export async function closeAllBrowsers() {
  const result = await window.electronAPI.browser.cleanup();
  await checkRunningBrowsers();
  return result;
}

/**
 * Start listening for browser status events from main process.
 */
export function listenBrowserStatus() {
  window.electronAPI.browser.onStatus((data) => {
    if (data.profileId) {
      // Update running set
      runningProfiles.update((set) => {
        const next = new Set(set);
        if (data.status === "running") {
          next.add(data.profileId);
        } else if (data.status === "success" || data.status === "error") {
          next.delete(data.profileId);
        }
        return next;
      });

      // Pipe step-by-step status to profileStatuses store
      if (data.status === "loading") {
        setProfileStatus(
          data.profileId,
          "syncing",
          data.message || "Working...",
        );
      } else if (data.status === "success") {
        setProfileStatus(data.profileId, "success", data.message || "Done");
        setTimeout(
          () => clearProfileStatus(data.profileId),
          data.duration || 3000,
        );
      } else if (data.status === "error") {
        setProfileStatus(data.profileId, "error", data.message || "Error");
        setTimeout(
          () => clearProfileStatus(data.profileId),
          data.duration || 4000,
        );
      }
    }
  });
}

/**
 * Save inline edit to server.
 */
export async function saveInlineEdit(id, field, newValue) {
  const originalProfile = get(allProfiles).find((p) => p.id === id);
  const originalValue = originalProfile ? originalProfile[field] : undefined;

  allProfiles.update((profiles) => {
    const p = profiles.find((p) => p.id === id);
    if (p) p[field] = newValue;
    return [...profiles];
  });

  const profile = get(allProfiles).find((p) => p.id === id);
  if (!profile) {
    throw new Error("Profile not found");
  }

  try {
    const updated = await window.electronAPI.profiles.update(id, {
      [field]: newValue,
    });

    if (!updated || updated.success === false) {
      throw new Error(updated?.error || "Inline edit save failed");
    }

    allProfiles.update((profiles) =>
      profiles.map((p) => (p.id === id ? { ...p, ...updated } : p)),
    );

    if (updated.syncState === "sync_failed") {
      setProfileStatus(id, "error", updated.syncError || "Saved locally, cloud sync failed");
      setTimeout(() => clearProfileStatus(id), 5000);
    }
  } catch (err) {
    allProfiles.update((profiles) =>
      profiles.map((p) => (p.id === id ? { ...p, [field]: originalValue } : p)),
    );
    console.error(`Inline edit save failed for ${field}:`, err);
    throw err;
  }
}
