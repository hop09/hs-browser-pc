<!--
  CreatePanel — slide-in panel with tabs for creating a new profile.
  Manages all form state, tab switching, fingerprint generation, and submission.
-->
<script>
  import { onMount } from 'svelte';
  import { createPanelOpen } from '$lib/stores/ui.js';
  import { allProfiles, serverTotal, setProfileStatus, clearProfileStatus } from '$lib/stores/profiles.js';
  import { getDefaults, loadDefaults } from '$lib/stores/defaults.js';
  import AccountTab from './AccountTab.svelte';
  import ProxyTab from './ProxyTab.svelte';
  import FingerprintTab from './FingerprintTab.svelte';
  import PreferencesTab from './PreferencesTab.svelte';
  import ExtensionTab from '../edit-panel/ExtensionTab.svelte';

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
    { id: 'account', label: 'Account Config' },
    { id: 'proxy', label: 'Proxy Config' },
    { id: 'fingerprint', label: 'Fingerprint Config' },
    { id: 'preferences', label: 'Preferences' },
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
  let uaText = 'Loading...';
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

  // Locale data (cached)
  let localeTimezones = null;
  let localeLanguages = null;

  // Extensions state
  let cpExtensions = [];
  let cpDefaultExtensions = { 'fingerprint-spoofer': false };

  // Engine state (local only)
  let cpEngine = 'ix';
  let engineDropdownOpen = false;

  const ENGINE_OPTIONS = [
    { value: 'ix', label: '142-0502', icon: 'IX' }
  ];
  $: selectedEngine = ENGINE_OPTIONS.find(e => e.value === cpEngine) || ENGINE_OPTIONS[0];

  // Bulk create state
  let bulkMode = false;
  let bulkCount = 5;
  let bulkCreating = false;
  let bulkCreated = 0;
  let createError = '';

  let creating = false;

  function platformForOs(os) {
    if (os === 'macos') return 'MacIntel';
    if (os === 'linux') return 'Linux x86_64';
    return 'Win32';
  }

  function fingerprintRequestOptions() {
    return {
      proxyConfig: getProxyConfig(),
      platform: platformForOs(fpOs),
      browser: 'chrome'
    };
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

  function resetForm() {
    const d = getDefaults();
    const fp = d.fingerprint || {};
    const st = d.storage || {};

    activeTab = 'account';
    cpName = '';
    cpGroup = d.group || '';
    cpCookies = '';
    cpNotes = '';
    cpNoteColor = d.noteColor || 'gold';

    // Proxy — from defaults
    proxyEnabled = d.proxy?.enabled || false;
    proxyType = d.proxy?.type || 'http';
    proxyHost = d.proxy?.host || '';
    proxyPort = d.proxy?.port || '';
    proxyUser = d.proxy?.username || '';
    proxyPass = d.proxy?.password || '';

    // Fingerprint modes — from defaults
    languagesMode = fp.languagesMode || 'auto';
    timezoneMode = fp.timezoneMode || 'auto';
    geolocationMode = fp.geolocationMode || 'auto';
    webrtcMode = fp.webrtcMode || 'based_on_ip';
    canvasMode = fp.canvasMode || 'noise';
    webglImageMode = fp.webglImageMode || 'noise';
    webglMetaMode = fp.webglMetaMode || 'noise';
    audioMode = fp.audioMode || 'noise';
    mediaDeviceMode = fp.mediaDeviceMode || 'masked';
    clientRectsMode = fp.clientRectsMode || 'noise';
    fontsMode = fp.fontsMode || 'masked';
    doNotTrack = fp.doNotTrack || 'default';
    fpLanguage = fp.language || 'en-US';
    fpTimezone = fp.timezone || '';
    fpGeoLat = fp.geoLat || '';
    fpGeoLng = fp.geoLng || '';
    fpCpuCores = fp.fpCpuCores || '4';
    fpMemory = fp.fpMemory || '8';
    fpScreenRes = fp.fpScreenRes || 'auto';
    lockScreenSize = d.launchFlags?.lockScreenSize === true;
    fpOs = fp.fpOs || 'windows';
    uaText = 'Loading...';
    cpFingerprint = null;

    // Preferences — from defaults
    startUrl = d.startUrl || 'https://www.google.com';
    bookmarksEnabled = d.bookmarksEnabled !== false;
    bookmarks = Array.isArray(d.bookmarks) ? [...d.bookmarks] : [...DEFAULT_BOOKMARKS];
    saveTabs = st.saveTabs !== false;
    saveHistory = st.saveHistory !== false;
    saveBookmarks = st.saveBookmarks !== false;
    savePasswords = st.savePasswords !== false;
    googleServices = st.enableGoogleServices ?? st.googleServices ?? false;
    allowExtensions = st.allowExtensions !== false;
    browserPlugins = st.browserPlugins !== false;

    // Launch flags — from defaults
    const lf = d.launchFlags || {};
    appMode = !!lf.appMode;
    disableNotifications = lf.disableNotifications !== false;
    disableInfobars = lf.disableInfobars !== false;
    disablePopupBlocking = lf.disablePopupBlocking !== false;
    disablePasswordBubble = lf.disablePasswordBubble !== false;
    muteAudio = !!lf.muteAudio;
    hideCrashRestore = lf.hideCrashRestore !== false;
    allowDevTools = lf.allowDevTools === true;

    // Extensions — from defaults
    cpExtensions = Array.isArray(d.extensions) ? [...d.extensions] : [];
    cpDefaultExtensions = { ...(d.defaultExtensions || {}), 'fingerprint-spoofer': false };

    // Engine — from defaults
    cpEngine = 'ix';

    bulkMode = false;
    bulkCount = 5;
    bulkCreating = false;
    bulkCreated = 0;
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

  async function generateFingerprint() {
    try {
      const result = await window.electronAPI.fingerprint.generateFromIP(fingerprintRequestOptions());
      if (result && result.success && result.fingerprint) {
        cpFingerprint = result.fingerprint;
        uaText = result.fingerprint.userAgent || 'N/A';
      } else {
        uaText = 'Unable to generate fingerprint';
      }
    } catch (err) {
      console.error('Generate fingerprint error:', err);
      uaText = 'Error generating fingerprint';
    }
  }

  // Open panel: load defaults, reset form, generate fingerprint
  $: if ($createPanelOpen) {
    loadDefaults().then(() => {
      resetForm();
      loadLocaleData().then(() => generateFingerprint());
    });
    // Focus name field after animation
    setTimeout(() => {
      document.getElementById('cp-name')?.focus();
    }, 350);
  }

  function closePanel() {
    $createPanelOpen = false;
    cpFingerprint = null;
  }

  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) closePanel();
  }

  function handleKeydown(e) {
    if (e.key === 'Escape' && $createPanelOpen) closePanel();
  }

  function collectProfileData() {
    const name = cpName.trim() || undefined;
    const notes = cpNotes.trim();
    const noteColor = cpNoteColor || 'gold';
    const tags = cpGroup.trim() ? [cpGroup.trim()] : [];

    // Cookies
    let cookies = [];
    const cookieStr = cpCookies.trim();
    if (cookieStr) {
      try {
        cookies = JSON.parse(cookieStr);
        if (!Array.isArray(cookies)) cookies = [];
      } catch { cookies = []; }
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
      extensions: cpExtensions.filter(e => e.path),
      defaultExtensions: { ...cpDefaultExtensions, 'fingerprint-spoofer': false },
      engine: 'ix'
    };
  }

  async function handleCreate() {
    if (bulkMode) {
      await handleBulkCreate();
      return;
    }
    creating = true;
    createError = '';
    try {
      const profileData = collectProfileData();
      const result = await window.electronAPI.profiles.create(profileData);

      if (result && result.success !== false) {
        allProfiles.update(profiles => {
          return [result, ...profiles];
        });
        serverTotal.update(n => n + 1);
        if (result.syncState === 'sync_failed') {
          setProfileStatus(result.id, 'error', result.syncError || 'Saved locally, cloud sync failed');
          setTimeout(() => clearProfileStatus(result.id), 5000);
        }
        closePanel();
      } else {
        createError = result?.error || 'Create profile failed.';
        console.error('Create profile failed:', result?.error);
      }
    } catch (err) {
      createError = err?.message || 'Create profile failed.';
      console.error('Create profile error:', err);
    } finally {
      creating = false;
    }
  }

  async function handleBulkCreate() {
    const count = Math.max(1, Math.min(100, parseInt(bulkCount) || 5));
    bulkCreating = true;
    bulkCreated = 0;
    createError = '';
    const newProfiles = [];
    let failedCreates = 0;
    let syncFailures = 0;

    try {
      for (let i = 0; i < count; i++) {
        const baseData = collectProfileData();
        // Give each profile a unique name
        const baseName = baseData.name || 'Profile';
        baseData.name = `${baseName} ${i + 1}`;

        // Generate a fresh fingerprint for each profile
        try {
          const preserved = {
            hardware: baseData.fingerprint.hardware,
            screen: baseData.fingerprint.screen,
            canvas: baseData.fingerprint.canvas,
            audio: baseData.fingerprint.audio,
            webgl: baseData.fingerprint.webgl,
            mediaDevices: baseData.fingerprint.mediaDevices,
            clientRects: baseData.fingerprint.clientRects,
            language: baseData.fingerprint.language,
            languages: baseData.fingerprint.languages,
            timezone: baseData.fingerprint.timezone,
            geolocation: baseData.fingerprint.geolocation,
            doNotTrack: baseData.fingerprint.doNotTrack
          };
          const fpResult = await window.electronAPI.fingerprint.generateFromIP(fingerprintRequestOptions());
          if (fpResult?.success && fpResult.fingerprint) {
            // Merge the fresh fingerprint into the profile data while preserving mode settings
            const modes = {
              languagesMode: baseData.fingerprint.languagesMode,
              timezoneMode: baseData.fingerprint.timezoneMode,
              geolocationMode: baseData.fingerprint.geolocationMode,
              webrtcMode: baseData.fingerprint.webrtcMode,
              fontsMode: baseData.fingerprint.fontsMode,
              audioMode: baseData.fingerprint.audioMode,
            };
            Object.assign(baseData.fingerprint, fpResult.fingerprint, modes);
            baseData.fingerprint.platform = platformForOs(fpOs);
            baseData.fingerprint.hardware = preserved.hardware;
            baseData.fingerprint.canvas = preserved.canvas;
            baseData.fingerprint.audio = preserved.audio;
            baseData.fingerprint.webgl = {
              ...(baseData.fingerprint.webgl || {}),
              imageMode: preserved.webgl?.imageMode,
              metaMode: preserved.webgl?.metaMode
            };
            baseData.fingerprint.mediaDevices = preserved.mediaDevices;
            baseData.fingerprint.clientRects = preserved.clientRects;
            baseData.fingerprint.doNotTrack = preserved.doNotTrack;
            if (fpScreenRes !== 'auto' && preserved.screen) baseData.fingerprint.screen = preserved.screen;
            if (languagesMode === 'manual') {
              baseData.fingerprint.language = preserved.language;
              baseData.fingerprint.languages = preserved.languages;
            }
            if (timezoneMode === 'manual') baseData.fingerprint.timezone = preserved.timezone;
            if (geolocationMode !== 'auto') baseData.fingerprint.geolocation = preserved.geolocation;
          }
        } catch (fpErr) {
          console.warn('Fingerprint refresh failed; using existing fingerprint:', fpErr);
        }

        const result = await window.electronAPI.profiles.create(baseData);
        if (result && result.success !== false) {
          newProfiles.push(result);
          if (result.syncState === 'sync_failed') syncFailures++;
        } else {
          failedCreates++;
          console.error('Bulk create profile failed:', result?.error);
        }
        bulkCreated = i + 1;
      }

      if (newProfiles.length > 0) {
        allProfiles.update(profiles => [...newProfiles, ...profiles]);
        serverTotal.update(n => n + newProfiles.length);
        for (const profile of newProfiles) {
          if (profile.syncState === 'sync_failed') {
            setProfileStatus(profile.id, 'error', profile.syncError || 'Saved locally, cloud sync failed');
            setTimeout(() => clearProfileStatus(profile.id), 5000);
          }
        }
      }

      if (failedCreates > 0) {
        createError = `${failedCreates} profile(s) could not be created.`;
      } else if (syncFailures > 0) {
        createError = `${syncFailures} profile(s) saved locally, but cloud sync failed.`;
      }

      if (newProfiles.length > 0 && failedCreates === 0) {
        closePanel();
      }
    } catch (err) {
      createError = err?.message || 'Bulk create failed.';
      console.error('Bulk create error:', err);
    } finally {
      bulkCreating = false;
      bulkCreated = 0;
    }
  }
</script>

<svelte:window on:keydown={handleKeydown} />

{#if $createPanelOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="cp-overlay open" on:click={handleOverlayClick}>
    <div class="cp-panel">

      <!-- Header -->
      <div class="cp-header">
        <span class="cp-header__title">New Profile</span>
        <button class="cp-header__close" aria-label="Close panel" on:click={closePanel}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <!-- Tabs -->
      <div class="cp-tabs">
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
        <div class:hidden={activeTab !== 'extensions'}>
          <ExtensionTab bind:extensions={cpExtensions} bind:defaultExtensions={cpDefaultExtensions} />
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

        <!-- Bulk toggle -->
        <label class="cp-bulk-toggle" title="Create multiple profiles at once">
          <input type="checkbox" bind:checked={bulkMode} />
          <span class="cp-bulk-toggle__label">Bulk</span>
        </label>
        {#if bulkMode}
          <div class="cp-bulk-count">
            <input
              type="number"
              class="cp-bulk-count__input"
              bind:value={bulkCount}
              min="1"
              max="100"
              title="Number of profiles to create"
            />
          </div>
        {/if}

        <div class="cp-footer__spacer"></div>

        {#if createError}
          <span class="cp-create-error" role="alert">{createError}</span>
        {/if}

        <button class="btn btn--outline btn--sm" on:click={closePanel}>Cancel</button>
        <button class="btn btn--outline btn--sm" on:click={resetForm}>Reset</button>
        <button
          class="btn btn--accent btn--sm"
          class:cp-creating={creating || bulkCreating}
          disabled={creating || bulkCreating}
          on:click={handleCreate}
        >
          {#if bulkCreating}
            <span class="btn__spinner"></span>
            <span class="btn__text">Creating {bulkCreated}/{Math.max(1, Math.min(100, parseInt(bulkCount) || 5))}...</span>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            <span class="btn__text">{bulkMode ? `Create ${Math.max(1, Math.min(100, parseInt(bulkCount) || 5))} Profiles` : 'Create Profile'}</span>
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}
