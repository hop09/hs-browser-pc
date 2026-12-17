<script>
  import { onMount } from 'svelte';
  import { allProfiles } from '$lib/stores/profiles.js';

  let activeTab = 'builtIn';
  let builtInExtensions = [];
  let userExtensions = [];
  let loading = true;
  let busy = false;
  let searchQuery = '';

  $: filteredBuiltIns = builtInExtensions.filter(matchesSearch);
  $: filteredUsers = userExtensions.filter(matchesSearch);
  $: userAssignedCount = userExtensions.reduce(
    (count, ext) => count + (($allProfiles || []).filter((profile) => !!profileUserExtension(profile, ext)).length),
    0
  );
  $: builtInAssignedCount = builtInExtensions.reduce(
    (count, ext) => count + (($allProfiles || []).filter((profile) => profileBuiltInEnabled(profile, ext)).length),
    0
  );

  onMount(loadInventory);

  function matchesSearch(ext) {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return [ext.name, ext.description, ext.version, ext.path]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(q));
  }

  async function loadInventory() {
    loading = true;
    try {
      const inventory = await window.electronAPI.extensions.loadPool();
      builtInExtensions = inventory?.builtIn || [];
      userExtensions = inventory?.user || [];
    } catch (err) {
      console.error('Failed to load extension inventory:', err);
      builtInExtensions = [];
      userExtensions = [];
    } finally {
      loading = false;
    }
  }

  function profileName(profileId) {
    return ($allProfiles || []).find((profile) => profile.id === profileId)?.name || profileId;
  }

  function profileBuiltInEnabled(profile, ext) {
    if (profile.storage?.allowExtensions === false) return false;
    return profile.defaultExtensions?.[ext.id] !== false;
  }

  function profileUserExtension(profile, ext) {
    return (profile.extensions || []).find((item) => item.id === ext.id || item.path === ext.path);
  }

  function extensionPayload(ext, enabled = true) {
    return {
      id: ext.id,
      path: ext.path,
      name: ext.name,
      version: ext.version || '',
      description: ext.description || '',
      enabled,
      addedAt: ext.addedAt || new Date().toISOString()
    };
  }

  async function updateProfile(profileId, updates) {
    const updated = await window.electronAPI.profiles.update(profileId, updates);
    allProfiles.update((profiles) =>
      profiles.map((profile) => (profile.id === profileId ? { ...profile, ...updated } : profile))
    );
    await loadInventory();
  }

  async function setBuiltInForProfile(profile, ext, enabled) {
    if (busy) return;
    busy = true;
    try {
      await updateProfile(profile.id, {
        defaultExtensions: {
          ...(profile.defaultExtensions || {}),
          [ext.id]: enabled,
          'fingerprint-spoofer': false
        }
      });
    } catch (err) {
      alert(err?.message || 'Failed to update extension assignment.');
    } finally {
      busy = false;
    }
  }

  async function setBuiltInForAll(ext, enabled) {
    if (busy) return;
    busy = true;
    try {
      for (const profile of $allProfiles || []) {
        await window.electronAPI.profiles.update(profile.id, {
          defaultExtensions: {
            ...(profile.defaultExtensions || {}),
            [ext.id]: enabled,
            'fingerprint-spoofer': false
          }
        });
      }
      allProfiles.update((profiles) =>
        profiles.map((profile) => ({
          ...profile,
          defaultExtensions: {
            ...(profile.defaultExtensions || {}),
            [ext.id]: enabled,
            'fingerprint-spoofer': false
          }
        }))
      );
      await loadInventory();
    } catch (err) {
      alert(err?.message || 'Failed to update profiles.');
    } finally {
      busy = false;
    }
  }

  async function setUserForProfile(profile, ext, assigned) {
    if (busy) return;
    busy = true;
    try {
      const current = profile.extensions || [];
      const nextExtensions = assigned
        ? [...current.filter((item) => item.id !== ext.id && item.path !== ext.path), extensionPayload(ext, true)]
        : current.filter((item) => item.id !== ext.id && item.path !== ext.path);
      await updateProfile(profile.id, { extensions: nextExtensions });
    } catch (err) {
      alert(err?.message || 'Failed to update extension assignment.');
    } finally {
      busy = false;
    }
  }

  async function setUserForAll(ext, assigned) {
    if (busy) return;
    busy = true;
    try {
      for (const profile of $allProfiles || []) {
        const current = profile.extensions || [];
        const nextExtensions = assigned
          ? [...current.filter((item) => item.id !== ext.id && item.path !== ext.path), extensionPayload(ext, true)]
          : current.filter((item) => item.id !== ext.id && item.path !== ext.path);
        await window.electronAPI.profiles.update(profile.id, { extensions: nextExtensions });
      }
      allProfiles.update((profiles) =>
        profiles.map((profile) => {
          const current = profile.extensions || [];
          const nextExtensions = assigned
            ? [...current.filter((item) => item.id !== ext.id && item.path !== ext.path), extensionPayload(ext, true)]
            : current.filter((item) => item.id !== ext.id && item.path !== ext.path);
          return { ...profile, extensions: nextExtensions };
        })
      );
      await loadInventory();
    } catch (err) {
      alert(err?.message || 'Failed to update profiles.');
    } finally {
      busy = false;
    }
  }

  async function addUserExtension() {
    if (busy) return;
    busy = true;
    try {
      await window.electronAPI.extensions.selectFolder();
      await loadInventory();
    } catch (err) {
      alert(err?.message || 'Failed to add extension.');
    } finally {
      busy = false;
    }
  }

  async function deleteUserExtension(ext) {
    if (busy) return;
    if (!confirm(`Delete "${ext.name}" from the user extension pool and remove it from assigned profiles?`)) return;
    busy = true;
    try {
      await window.electronAPI.extensions.deleteUserExtension(ext.id);
      allProfiles.update((profiles) =>
        profiles.map((profile) => ({
          ...profile,
          extensions: (profile.extensions || []).filter((item) => item.id !== ext.id && item.path !== ext.path)
        }))
      );
      await loadInventory();
    } catch (err) {
      alert(err?.message || 'Failed to delete extension.');
    } finally {
      busy = false;
    }
  }

  function enabledBuiltInsForProfile(profile) {
    return builtInExtensions.filter((ext) => profileBuiltInEnabled(profile, ext));
  }

  function assignedUsersForProfile(profile) {
    return userExtensions.filter((ext) => profileUserExtension(profile, ext));
  }
</script>

<div class="extensions-view view-enter">
  <div class="extensions-view__header">
    <div class="extensions-view__title-row">
      <div class="extensions-view__icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
        </svg>
      </div>
      <div>
        <h2 class="extensions-view__title">Extensions</h2>
        <p class="extensions-view__subtitle">Manage shipped and user extensions across profiles</p>
      </div>
    </div>

    <div class="extensions-view__stats">
      <div class="extension-stat">
        <span class="extension-stat__num">{builtInExtensions.length}</span>
        <span class="extension-stat__label">Built-in</span>
      </div>
      <div class="extension-stat">
        <span class="extension-stat__num">{userExtensions.length}</span>
        <span class="extension-stat__label">User</span>
      </div>
      <div class="extension-stat extension-stat--accent">
        <span class="extension-stat__num">{builtInAssignedCount + userAssignedCount}</span>
        <span class="extension-stat__label">Assignments</span>
      </div>
      <div class="extension-stat">
        <span class="extension-stat__num">{($allProfiles || []).length}</span>
        <span class="extension-stat__label">Profiles</span>
      </div>
    </div>
  </div>

  <div class="extensions-view__tabs">
    <button class="extension-tab-btn" class:extension-tab-btn--active={activeTab === 'builtIn'} on:click={() => activeTab = 'builtIn'}>Built-in Extensions</button>
    <button class="extension-tab-btn" class:extension-tab-btn--active={activeTab === 'user'} on:click={() => activeTab = 'user'}>User Extensions</button>
    <button class="extension-tab-btn" class:extension-tab-btn--active={activeTab === 'profiles'} on:click={() => activeTab = 'profiles'}>Profile Assignments</button>
  </div>

  <div class="extensions-view__toolbar">
    <div class="extensions-view__toolbar-left">
      {#if activeTab === 'user'}
        <button class="extension-btn extension-btn--primary" on:click={addUserExtension} disabled={busy}>
          <svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
          Add Extension
        </button>
      {/if}
      <button class="extension-btn" on:click={loadInventory} disabled={loading || busy}>
        <svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
        Refresh
      </button>
    </div>
    <input class="extension-search" type="text" placeholder="Search extensions..." bind:value={searchQuery} />
  </div>

  {#if loading}
    <div class="extension-empty">Loading extensions...</div>
  {:else if activeTab === 'builtIn'}
    <div class="extension-grid">
      {#each filteredBuiltIns as ext (ext.id)}
        <div class="extension-card">
          <div class="extension-card__head">
            <div class="extension-card__icon">
              {#if ext.icon}<img src={ext.icon} alt="" />{/if}
            </div>
            <div class="extension-card__title">
              <h3>{ext.name}</h3>
              <span>v{ext.version || 'n/a'}</span>
            </div>
            <span class="extension-badge">Built-in</span>
          </div>
          <p class="extension-card__desc">{ext.description || 'No description available.'}</p>
          <div class="extension-card__actions">
            <button class="extension-btn extension-btn--sm" on:click={() => setBuiltInForAll(ext, true)} disabled={busy}>Assign All</button>
            <button class="extension-btn extension-btn--sm extension-btn--ghost" on:click={() => setBuiltInForAll(ext, false)} disabled={busy}>Disable All</button>
          </div>
          <div class="extension-profile-list">
            {#each ($allProfiles || []) as profile (profile.id)}
              <label class="extension-profile-row">
                <span>{profile.name}</span>
                <input type="checkbox" checked={profileBuiltInEnabled(profile, ext)} disabled={busy} on:change={(e) => setBuiltInForProfile(profile, ext, e.currentTarget.checked)} />
              </label>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  {:else if activeTab === 'user'}
    {#if filteredUsers.length === 0}
      <div class="extension-empty">
        <strong>No user extensions yet</strong>
        <span>Add unpacked extension folders to assign them across profiles.</span>
      </div>
    {:else}
      <div class="extension-grid">
        {#each filteredUsers as ext (ext.id)}
          <div class="extension-card">
            <div class="extension-card__head">
              <div class="extension-card__icon">
                {#if ext.icon}<img src={ext.icon} alt="" />{/if}
              </div>
              <div class="extension-card__title">
                <h3>{ext.name}</h3>
                <span>v{ext.version || 'n/a'}</span>
              </div>
              <span class="extension-badge extension-badge--user">User</span>
            </div>
            <p class="extension-card__desc">{ext.description || ext.path}</p>
            <div class="extension-card__actions">
              <button class="extension-btn extension-btn--sm" on:click={() => setUserForAll(ext, true)} disabled={busy}>Assign All</button>
              <button class="extension-btn extension-btn--sm extension-btn--ghost" on:click={() => setUserForAll(ext, false)} disabled={busy}>Unassign All</button>
              <button class="extension-btn extension-btn--sm extension-btn--danger" on:click={() => deleteUserExtension(ext)} disabled={busy}>Delete</button>
            </div>
            <div class="extension-profile-list">
              {#each ($allProfiles || []) as profile (profile.id)}
                <label class="extension-profile-row">
                  <span>{profile.name}</span>
                  <input type="checkbox" checked={!!profileUserExtension(profile, ext)} disabled={busy} on:change={(e) => setUserForProfile(profile, ext, e.currentTarget.checked)} />
                </label>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="extension-table-wrap">
      <table class="extension-table">
        <thead>
          <tr>
            <th>Profile</th>
            <th>Built-in Enabled</th>
            <th>User Assigned</th>
          </tr>
        </thead>
        <tbody>
          {#each ($allProfiles || []) as profile (profile.id)}
            <tr>
              <td>{profile.name}</td>
              <td>
                <div class="extension-chip-list">
                  {#each enabledBuiltInsForProfile(profile) as ext (ext.id)}
                    <span class="extension-chip">{ext.name}</span>
                  {/each}
                </div>
              </td>
              <td>
                <div class="extension-chip-list">
                  {#each assignedUsersForProfile(profile) as ext (ext.id)}
                    <span class="extension-chip extension-chip--user">{ext.name}</span>
                  {/each}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
