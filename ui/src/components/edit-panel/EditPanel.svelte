<!--
  EditPanel — slide-in panel for editing an existing profile.
  Loads profile data on open, pre-populates all form fields, uses profiles.update().
  Includes all CreatePanel tabs plus Cookies viewer and Extensions upload.
-->
<script>
  import { onMount } from 'svelte';
  import { editPanelOpen, editProfileId } from '$lib/stores/ui.js';
  import { allProfiles, setProfileStatus, clearProfileStatus } from '$lib/stores/profiles.js';
  import AccountTab from '../create-panel/AccountTab.svelte';
  import ProxyTab from '../create-panel/ProxyTab.svelte';
  import FingerprintTab from '../create-panel/FingerprintTab.svelte';
  import PreferencesTab from '../create-panel/PreferencesTab.svelte';
  import CookieViewer from './CookieViewer.svelte';
  import ExtensionTab from './ExtensionTab.svelte';

  const DEFAULT_BOOKMARKS = [
    { name: 'Google', url: 'https://www.google.com/' },
    { name: 'YouTube', url: 'https://www.youtube.com/' },
    { name: 'Gmail', url: 'https://mail.google.com/' },
    { name: 'Twitter/X', url: 'https://x.com/' },
    { name: 'Facebook', url: 'https://www.facebook.com/' },
    { name: 'Instagram', url: 'https://www.instagram.com/' },
    { name: 'Amazon', url: 'https://www.amazon.com/' },
    { name: 'Reddit', url: 'https://www.reddit.com/' }
  ];

  // Tab state
  let activeTab = 'account';
  const tabs = [
    { id: 'account', label: 'Account' },
    { id: 'proxy', label: 'Proxy' },
    { id: 'fingerprint', label: 'Fingerprint' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'cookies', label: 'Cookies' },
    { id: 'extensions', label: 'Extensions' }
  ];

  // Account state
  let cpName = '';
  let cpGroup = '';
  let cpCookies = '';
  let cpNotes = '';
  let cpNoteColor = 'gold';

  // Proxy state
  let proxyEnabled = false;
  let proxyType = 'http';
  let proxyHost = '';
  let proxyPort = '';
  let proxyUser = '';
  let proxyPass = '';

  // Fingerprint state
  let languagesMode = 'auto';
  let timezoneMode = 'auto';
  let geolocationMode = 'auto';
  let webrtcMode = 'based_on_ip';
  let canvasMode = 'noise';
  let webglImageMode = 'noise';
  let webglMetaMode = 'noise';
  let audioMode = 'noise';
  let mediaDeviceMode = 'masked';
  let clientRectsMode = 'noise';
  let fontsMode = 'masked';
  let doNotTrack = 'default';
  let fpLanguage = 'en-US';
  let fpTimezone = '';
  let fpGeoLat = '';
  let fpGeoLng = '';
  let fpCpuCores = '4';
  let fpMemory = '8';
  let fpScreenRes = 'auto';
  let lockScreenSize = false;
  let fpOs = 'windows';
  let uaText = '';
  let cpFingerprint = null;

  // Preferences state
  let startUrl = 'https://www.google.com';
  let bookmarksEnabled = true;
  let bookmarks = [...DEFAULT_BOOKMARKS];
  let saveTabs = true;
  let saveHistory = true;
  let saveBookmarks = true;
  let savePasswords = true;
  let googleServices = false;
  let allowExtensions = true;
  let browserPlugins = true;

  // Browser launch flags
  let appMode = false;
  let disableNotifications = true;
  let disableInfobars = true;
  let disablePopupBlocking = true;
  let disablePasswordBubble = true;
  let muteAudio = false;
  let hideCrashRestore = true;
  let allowDevTools = false;

  // Cookie viewer — parsed cookies array
  let cookiesList = [];
  let cookieViewerRef = null;

  // Extensions
  let extensions = [];
  let defaultExtensions = { 'fingerprint-spoofer': false };

  // Engine (local only)
  let cpEngine = 'ix';
  let engineDropdownOpen = false;

  const ENGINE_OPTIONS = [
    { value: 'ix', label: '142-0502', icon: 'IX' }
  ];
  $: selectedEngine = ENGINE_OPTIONS.find(e => e.value === cpEngine) || ENGINE_OPTIONS[0];

  // Locale data (cached)
  let localeTimezones = null;
  let localeLanguages = null;

  let saving = false;
  let isReadOnly = false;
  let profileTitle = 'Edit Profile';

  function platformForOs(os) {
    if (os === 'macos') return 'MacIntel';
    if (os === 'linux') return 'Linux x86_64';
    return 'Win32';
  }

  function getProxyConfig() {
    if (!proxyEnabled) return {};
    return {
      enabled: true,
      type: proxyType,
      host: proxyHost,
      port: proxyPort,
      username: proxyUser,
      password: proxyPass
    };
  }

  function populateFromProfile(profile) {
    if (!profile) return;

    profileTitle = profile.name || 'Edit Profile';
    cpName = profile.name || '';
    cpNotes = profile.notes || '';
    cpNoteColor = profile.noteColor || 'gold';
    cpGroup = (profile.tags && profile.tags[0]) || '';

    // Cookies — only set from metadata as initial fallback;
    // CookieViewer will load actual cookies from disk via IPC
    cpCookies = '';
    if (profile.cookies && Array.isArray(profile.cookies) && profile.cookies.length > 0) {
      cpCookies = JSON.stringify(profile.cookies, null, 2);
    }

    // Proxy
    const proxy = profile.proxy || {};
    proxyEnabled = !!proxy.enabled;
    proxyType = proxy.type || 'http';
    proxyHost = proxy.host || '';
    proxyPort = proxy.port || '';
    proxyUser = proxy.username || '';
    proxyPass = proxy.password || '';

    // Fingerprint
    const fp = profile.fingerprint || {};
    cpFingerprint = { ...fp };
    uaText = fp.userAgent || 'N/A';
    languagesMode = fp.languagesMode || 'auto';
    timezoneMode = fp.timezoneMode || 'auto';
    geolocationMode = fp.geolocationMode || 'auto';
    webrtcMode = fp.webrtcMode || 'based_on_ip';

    // Canvas
    canvasMode = fp.canvas?.mode || 'noise';
    // WebGL
    webglImageMode = fp.webgl?.imageMode || 'noise';
    webglMetaMode = fp.webgl?.metaMode || 'noise';
    // Audio
    audioMode = fp.audio?.mode || 'noise';
    // Media
    mediaDeviceMode = fp.mediaDevices?.mode || 'masked';
    // ClientRects
    clientRectsMode = fp.clientRects?.mode || 'noise';
    // Fonts
    fontsMode = fp.fontsMode || 'masked';
    // DNT
    doNotTrack = fp.doNotTrack === '1' ? '1' : (fp.doNotTrack === null ? 'null' : 'default');

    // Locale overrides
    fpLanguage = fp.language || 'en-US';
    fpTimezone = fp.timezone || '';

    // Geolocation
    if (fp.geolocation) {
      fpGeoLat = fp.geolocation.latitude != null ? String(fp.geolocation.latitude) : '';
      fpGeoLng = fp.geolocation.longitude != null ? String(fp.geolocation.longitude) : '';
    } else {
      fpGeoLat = '';
      fpGeoLng = '';
    }

    // Hardware
    fpCpuCores = String(fp.hardware?.cpuCores || 4);
    fpMemory = String(fp.hardware?.memory || 8);

    // Screen
    if (fp.screen && fp.screen.width && fp.screen.height) {
      fpScreenRes = `${fp.screen.width}x${fp.screen.height}`;
    } else {
      fpScreenRes = 'auto';
    }

    // OS — derive from user agent (same source as table row) for consistency
    const ua = fp.userAgent || '';
    if (/mac os x|macos|macintosh/i.test(ua)) fpOs = 'macos';
    else if (/linux/i.test(ua)) fpOs = 'linux';
    else fpOs = 'windows';

    // Preferences / Storage
    const storage = profile.storage || {};
    saveTabs = storage.saveTabs !== false;
    saveHistory = storage.saveHistory !== false;
    saveBookmarks = storage.saveBookmarks !== false;
    savePasswords = storage.savePasswords !== false;
    googleServices = storage.enableGoogleServices ?? storage.googleServices ?? false;
    allowExtensions = storage.allowExtensions !== false;
    browserPlugins = storage.browserPlugins !== false;

    // Launch flags
    const lf = profile.launchFlags || {};
    appMode = !!lf.appMode;
    disableNotifications = lf.disableNotifications !== false;
    disableInfobars = lf.disableInfobars !== false;
    disablePopupBlocking = lf.disablePopupBlocking !== false;
    disablePasswordBubble = lf.disablePasswordBubble !== false;
    muteAudio = !!lf.muteAudio;
    hideCrashRestore = lf.hideCrashRestore !== false;
    allowDevTools = lf.allowDevTools === true;
    lockScreenSize = lf.lockScreenSize === true;

    startUrl = profile.startUrl || 'https://www.google.com';
    bookmarks = Array.isArray(profile.bookmarks) && profile.bookmarks.length > 0
      ? [...profile.bookmarks]
      : [...DEFAULT_BOOKMARKS];
    bookmarksEnabled = bookmarks.length > 0;

    // Extensions
    extensions = Array.isArray(profile.extensions) ? [...profile.extensions] : [];
    defaultExtensions = { ...(profile.defaultExtensions || {}), 'fingerprint-spoofer': false };

    // Engine (local only, not synced)
    cpEngine = 'ix';

    isReadOnly = !!profile.sharedBy && profile.permission === 'read';
  }

  async function loadLocaleData() {
    if (!localeTimezones) {
      try {
        const result = await window.electronAPI.locale.getData();
        if (result && result.success && result.data) {
          localeTimezones = result.data.timezones;
          localeLanguages = result.data.languages;
        }
      } catch (err) {
        console.error('Failed to load locale data:', err);
      }
    }
  }

  // When the panel opens, populate from profile
  // Use a tracked variable to avoid re-running populateFromProfile on $allProfiles changes
  let lastPopulatedId = null;
  $: if ($editPanelOpen && $editProfileId) {
    if ($editProfileId !== lastPopulatedId) {
      lastPopulatedId = $editProfileId;
      activeTab = 'account';
      cookiesList = [];  // reset before IPC load
      const profile = $allProfiles.find(p => p.id === $editProfileId);
      if (profile) {
        populateFromProfile(profile);
      }
      loadLocaleData();
      // Trigger cookie load from disk after a tick so CookieViewer has the profileId
      setTimeout(() => {
        if (cookieViewerRef) cookieViewerRef.loadCookies();
      }, 0);
    }
  }

  // Reset tracking when panel closes
  $: if (!$editPanelOpen) {
    lastPopulatedId = null;
  }

  function closePanel() {
    $editPanelOpen = false;
    $editProfileId = null;
  }

  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) closePanel();
  }

  function handleKeydown(e) {
    if (e.key === 'Escape' && $editPanelOpen) closePanel();
  }

  function collectProfileData() {
    const name = cpName.trim() || undefined;
    const notes = cpNotes.trim();
    const noteColor = cpNoteColor || 'gold';
    const tags = cpGroup.trim() ? [cpGroup.trim()] : [];

    // Cookies — use cookiesList from cookie viewer
    let cookies = [...cookiesList];

    // Also merge any manual JSON edits from account tab
    const cookieStr = cpCookies.trim();
    if (cookieStr) {
      try {
        const parsed = JSON.parse(cookieStr);
        if (Array.isArray(parsed)) cookies = parsed;
      } catch { /* keep existing cookiesList */ }
    }

    // Proxy
    const proxy = {
      enabled: proxyEnabled,
      type: proxyType,
      host: proxyEnabled ? proxyHost : '',
      port: proxyEnabled ? proxyPort : '',
      username: proxyEnabled ? proxyUser : '',
      password: proxyEnabled ? proxyPass : ''
    };

    // Screen
    let screen = undefined;
    if (fpScreenRes && fpScreenRes !== 'auto') {
      const [w, h] = fpScreenRes.split('x').map(Number);
      if (w && h) screen = { width: w, height: h, colorDepth: 24, pixelRatio: 1 };
    }

    // Manual overrides
    let language, timezone, geolocation;
    if (languagesMode === 'manual') {
      language = fpLanguage || 'en-US';
    }
    if (timezoneMode === 'manual') {
      timezone = fpTimezone || '';
    }
    if (geolocationMode === 'manual') {
      const lat = parseFloat(fpGeoLat);
      const lng = parseFloat(fpGeoLng);
      if (!isNaN(lat) && !isNaN(lng)) {
        geolocation = { enabled: true, mode: 'custom', latitude: lat, longitude: lng, accuracy: 30 };
      }
    } else if (geolocationMode === 'block') {
      geolocation = { enabled: false, mode: 'block', latitude: 0, longitude: 0, accuracy: 0 };
    }

    // Build fingerprint
    const fingerprint = {};
    if (cpFingerprint) Object.assign(fingerprint, cpFingerprint);

    // Always persist UA / OS info from UI state
    if (uaText && uaText !== 'Loading...' && uaText !== 'Generating...' && uaText !== 'N/A') {
      fingerprint.userAgent = uaText;
    }
    // The selected device is the source of truth. UA generation is constrained to match it.
    fingerprint.platform = platformForOs(fpOs);
    if (!fingerprint.vendor) fingerprint.vendor = 'Google Inc.';

    fingerprint.languagesMode = languagesMode;
    fingerprint.timezoneMode = timezoneMode;
    fingerprint.geolocationMode = geolocationMode;
    fingerprint.webrtcMode = webrtcMode;
    fingerprint.fontsMode = fontsMode;
    fingerprint.audioMode = audioMode;

    // Canvas
    fingerprint.canvas = {
      ...(fingerprint.canvas || {}),
      enabled: canvasMode !== 'off',
      mode: canvasMode,
      noise: canvasMode === 'noise' ? (fingerprint.canvas?.noise || 0.05) : 0
    };

    // WebGL
    if (fingerprint.webgl) {
      fingerprint.webgl = { ...fingerprint.webgl, imageMode: webglImageMode, metaMode: webglMetaMode };
      if (webglImageMode === 'off') {
        fingerprint.webgl.imageNoise = false;
      } else {
        fingerprint.webgl.imageNoise = fingerprint.webgl.imageNoise || 0.02;
      }
      if (webglMetaMode === 'off') {
        delete fingerprint.webgl.vendor;
        delete fingerprint.webgl.renderer;
      }
    }

    // Media devices
    fingerprint.mediaDevices = {
      ...(fingerprint.mediaDevices || {}),
      mode: mediaDeviceMode,
      enabled: mediaDeviceMode !== 'real'
    };

    // ClientRects
    if (clientRectsMode === 'noise') {
      fingerprint.clientRects = {
        ...(fingerprint.clientRects || {}),
        mode: 'noise',
        noise: fingerprint.clientRects?.noise || (Math.random() * 0.1)
      };
    } else {
      fingerprint.clientRects = { mode: 'off', noise: 0 };
    }

    // Fonts
    if (fontsMode === 'real') delete fingerprint.fonts;
    fingerprint.fontsMode = fontsMode;

    // Audio
    fingerprint.audio = {
      ...(fingerprint.audio || {}),
      enabled: audioMode !== 'off',
      mode: audioMode
    };

    // WebRTC
    fingerprint.webrtc = {
      ...(fingerprint.webrtc || {}),
      mode: webrtcMode === 'based_on_ip' ? 'disable' : webrtcMode
    };

    // Do Not Track
    if (doNotTrack === '1') fingerprint.doNotTrack = '1';
    else if (doNotTrack === 'null') fingerprint.doNotTrack = null;
    else delete fingerprint.doNotTrack;

    // Hardware
    const cpuCoresNum = parseInt(fpCpuCores) || 4;
    const memoryNum = parseInt(fpMemory) || 8;
    fingerprint.hardware = {
      ...(fingerprint.hardware || {}),
      cpuCores: cpuCoresNum,
      memory: memoryNum,
      deviceMemory: memoryNum,
      concurrency: cpuCoresNum
    };

    if (screen) fingerprint.screen = screen;
    if (language) {
      fingerprint.language = language;
      fingerprint.languages = [language, language.split('-')[0]];
    } else if (languagesMode === 'auto') {
      delete fingerprint.language;
      delete fingerprint.languages;
    }
    if (timezone) {
      fingerprint.timezone = timezone;
    } else if (timezoneMode === 'auto') {
      delete fingerprint.timezone;
    }
    if (geolocation) {
      fingerprint.geolocation = geolocation;
    } else if (geolocationMode === 'auto') {
      delete fingerprint.geolocation;
    }

    // Storage
    const storage = {
      saveTabs,
      saveHistory,
      saveBookmarks,
      savePasswords,
      enableGoogleServices: googleServices,
      allowExtensions,
      browserPlugins
    };

    const launchFlags = {
      appMode,
      disableNotifications,
      disableInfobars,
      disablePopupBlocking,
      disablePasswordBubble,
      muteAudio,
      hideCrashRestore,
      allowDevTools,
      lockScreenSize
    };

    const bk = bookmarksEnabled ? [...bookmarks] : [];

    return {
      name,
      notes,
      noteColor,
      tags,
      cookies,
      proxy,
      fingerprint,
      startUrl: startUrl.trim() || 'https://www.google.com',
      storage,
      launchFlags,
      bookmarks: bk,
      extensions,
      defaultExtensions: { ...defaultExtensions, 'fingerprint-spoofer': false },
      engine: 'ix'
    };
  }

  async function handleSave() {
    const profileId = $editProfileId;
    saving = true;
    setProfileStatus(profileId, 'saving', 'Saving...');
    try {
      const profileData = collectProfileData();
      const result = await window.electronAPI.profiles.update(profileId, profileData);

      if (result && result.success !== false) {
        // Update the local store immediately with the canonical saved profile.
        allProfiles.update(profiles =>
          profiles.map(p => p.id === profileId ? {
            ...p,
            ...result,
            id: p.id
          } : p)
        );

        if (result.syncState === 'sync_failed') {
          setProfileStatus(profileId, 'error', result.syncError || 'Saved locally, cloud sync failed');
          setTimeout(() => clearProfileStatus(profileId), 5000);
        } else {
          setProfileStatus(profileId, 'syncing', 'Syncing...');
          setTimeout(() => clearProfileStatus(profileId), 1500);
        }
        closePanel();
      } else {
        console.error('Update profile failed:', result?.error);
        setProfileStatus(profileId, 'error', result?.error || 'Save failed');
        setTimeout(() => clearProfileStatus(profileId), 3000);
      }
    } catch (err) {
      console.error('Update profile error:', err);
      setProfileStatus(profileId, 'error', err?.message || 'Save failed');
      setTimeout(() => clearProfileStatus(profileId), 3000);
    } finally {
      saving = false;
    }
  }
</script>

<svelte:window on:keydown={handleKeydown} />

{#if $editPanelOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="cp-overlay open" on:click={handleOverlayClick}>
    <div class="cp-panel">

      <!-- Header -->
      <div class="cp-header">
        <span class="cp-header__title">Edit Profile</span>
        <span class="ep-profile-name">{profileTitle}</span>
        <button class="cp-header__close" aria-label="Close panel" on:click={closePanel}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      {#if isReadOnly}
        {@const sharedBy = $allProfiles.find(p => p.id === $editProfileId)?.sharedBy}
        <div class="readonly-banner">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;flex-shrink:0"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>Read-only — shared by {typeof sharedBy === 'string' ? sharedBy : (sharedBy?.username || 'another user')}</span>
        </div>
      {/if}

      <!-- Tabs -->
      <div class="cp-tabs ep-tabs">
        {#each tabs as tab}
          <button
            class="cp-tab"
            class:cp-tab--active={activeTab === tab.id}
            on:click={() => activeTab = tab.id}
          >{tab.label}</button>
        {/each}
      </div>

      <!-- Body -->
      <div class="cp-body">
        <div class:hidden={activeTab !== 'account'}>
          <AccountTab bind:name={cpName} bind:group={cpGroup} bind:cookies={cpCookies} bind:notes={cpNotes} bind:noteColor={cpNoteColor} />
        </div>
        <div class:hidden={activeTab !== 'proxy'}>
          <ProxyTab bind:proxyEnabled bind:proxyType bind:proxyHost bind:proxyPort bind:proxyUser bind:proxyPass />
        </div>
        <div class:hidden={activeTab !== 'fingerprint'}>
          <FingerprintTab
            bind:languagesMode bind:timezoneMode bind:geolocationMode
            bind:webrtcMode bind:canvasMode bind:webglImageMode bind:webglMetaMode
            bind:audioMode bind:mediaDeviceMode bind:clientRectsMode bind:fontsMode bind:doNotTrack
            bind:language={fpLanguage} bind:timezone={fpTimezone}
            bind:geoLat={fpGeoLat} bind:geoLng={fpGeoLng}
            bind:cpuCores={fpCpuCores} bind:memory={fpMemory}
            bind:screenRes={fpScreenRes} bind:lockScreenSize bind:os={fpOs}
            bind:uaText
            bind:fingerprint={cpFingerprint}
            timezones={localeTimezones} languages={localeLanguages}
            {getProxyConfig}
          />
        </div>
        <div class:hidden={activeTab !== 'preferences'}>
          <PreferencesTab
            bind:startUrl bind:bookmarksEnabled bind:bookmarks
            bind:saveTabs bind:saveHistory bind:saveBookmarks bind:savePasswords
            bind:googleServices bind:allowExtensions bind:browserPlugins
            bind:appMode bind:disableNotifications bind:disableInfobars
            bind:disablePopupBlocking bind:disablePasswordBubble bind:muteAudio bind:hideCrashRestore bind:allowDevTools
          />
        </div>
        <div class:hidden={activeTab !== 'cookies'}>
          <CookieViewer bind:this={cookieViewerRef} profileId={$editProfileId} bind:cookies={cookiesList} />
        </div>
        <div class:hidden={activeTab !== 'extensions'}>
          <ExtensionTab bind:extensions bind:defaultExtensions />
        </div>
      </div>

      <!-- Footer -->
      <div class="cp-footer">
        <!-- Engine selector -->
        <div class="cp-engine-picker" title="Browser engine for this profile">
          <button class="cp-engine-picker__trigger" class:open={engineDropdownOpen}
            on:click|stopPropagation={() => engineDropdownOpen = !engineDropdownOpen}>
            <span class="cp-engine-picker__icon">{selectedEngine.icon}</span>
            <span class="cp-engine-picker__label">{selectedEngine.label}</span>
            <svg class="cp-engine-picker__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
          {#if engineDropdownOpen}
            <!-- svelte-ignore a11y-click-events-have-key-events -->
            <div class="cp-engine-picker__backdrop" on:click={() => engineDropdownOpen = false}></div>
            <div class="cp-engine-picker__dropdown">
              {#each ENGINE_OPTIONS as opt}
                <button class="cp-engine-picker__option" class:active={cpEngine === opt.value}
                  on:click={() => { cpEngine = opt.value; engineDropdownOpen = false; }}>
                  <span class="cp-engine-picker__opt-icon">{opt.icon}</span>
                  <span class="cp-engine-picker__opt-label">{opt.label}</span>
                  {#if cpEngine === opt.value}
                    <svg class="cp-engine-picker__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  {/if}
                </button>
              {/each}
            </div>
          {/if}
        </div>
        <div class="cp-footer__spacer"></div>
        <button class="btn btn--outline btn--sm" on:click={closePanel}>Cancel</button>
        <button class="btn btn--accent btn--sm" class:cp-creating={saving} disabled={saving || isReadOnly} on:click={handleSave}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
            <polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>
          </svg>
          <span class="btn__text">{saving ? 'Saving...' : 'Save Changes'}</span>
          <span class="btn__spinner"></span>
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .readonly-banner {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    background: var(--warning-bg, #fef3c7);
    color: var(--warning-text, #92400e);
    border-bottom: 1px solid var(--warning-border, #fcd34d);
    font-size: 12px;
    font-weight: 500;
  }
</style>
