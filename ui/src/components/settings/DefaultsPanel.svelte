<!--
  DefaultsPanel — slide-in panel to configure default profile settings.
  Reuses the same tab components as CreatePanel (ProxyTab, FingerprintTab,
  PreferencesTab, ExtensionTab) so all controls are fully interactive.
-->
<script>
  import { defaultsPanelOpen } from '$lib/stores/ui.js';
  import { loadDefaults, saveDefaults, getDefaults, getEmptyDefaults } from '$lib/stores/defaults.js';
  import ProxyTab from '../create-panel/ProxyTab.svelte';
  import FingerprintTab from '../create-panel/FingerprintTab.svelte';
  import PreferencesTab from '../create-panel/PreferencesTab.svelte';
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

  // Tabs (no Account tab – defaults don't need name/group)
  let activeTab = 'general';
  const tabs = [
    { id: 'general', label: 'General' },
    { id: 'proxy', label: 'Proxy Config' },
    { id: 'fingerprint', label: 'Fingerprint Config' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'extensions', label: 'Extensions' }
  ];

  const NOTE_COLORS = [
    { value: 'gold', label: 'Gold', bg: '#fff6d8', accent: '#f4a51c' },
    { value: 'mint', label: 'Mint', bg: '#dcfce7', accent: '#22c55e' },
    { value: 'sky', label: 'Sky', bg: '#e0f2fe', accent: '#0284c7' },
    { value: 'violet', label: 'Violet', bg: '#ede9fe', accent: '#7c3aed' },
    { value: 'rose', label: 'Rose', bg: '#ffe4e6', accent: '#e11d48' },
    { value: 'slate', label: 'Slate', bg: '#f1f5f9', accent: '#64748b' }
  ];

  // General defaults
  let dpGroup = '';
  let dpNoteColor = 'gold';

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
  let dpFingerprint = null;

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

  // Extensions state
  let dpExtensions = [];
  let dpDefaultExtensions = { 'fingerprint-spoofer': false };

  // Engine default
  let dpEngine = 'ix';
  let engineDropdownOpen = false;

  const ENGINE_OPTIONS = [
    { value: 'ix', label: '142-0502', icon: 'IX' }
  ];
  $: selectedEngine = ENGINE_OPTIONS.find(e => e.value === dpEngine) || ENGINE_OPTIONS[0];

  // Locale data (cached)
  let localeTimezones = null;
  let localeLanguages = null;

  let saving = false;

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

  function populateFromDefaults() {
    const d = getDefaults();
    const fp = d.fingerprint || {};
    const st = d.storage || {};

    activeTab = 'general';

    // General
    dpGroup = d.group || '';
    dpNoteColor = d.noteColor || 'gold';

    // Proxy
    proxyEnabled = d.proxy?.enabled || false;
    proxyType = d.proxy?.type || 'http';
    proxyHost = d.proxy?.host || '';
    proxyPort = d.proxy?.port || '';
    proxyUser = d.proxy?.username || '';
    proxyPass = d.proxy?.password || '';

    // Fingerprint modes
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
    fpOs = fp.fpOs || 'windows';
    uaText = 'Loading...';
    dpFingerprint = null;

    // Preferences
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

    // Launch flags
    const lf = d.launchFlags || {};
    appMode = !!lf.appMode;
    disableNotifications = lf.disableNotifications !== false;
    disableInfobars = lf.disableInfobars !== false;
    disablePopupBlocking = lf.disablePopupBlocking !== false;
    disablePasswordBubble = lf.disablePasswordBubble !== false;
    muteAudio = !!lf.muteAudio;
    hideCrashRestore = lf.hideCrashRestore !== false;
    allowDevTools = lf.allowDevTools === true;
    lockScreenSize = lf.lockScreenSize === true;

    // Extensions
    dpExtensions = Array.isArray(d.extensions) ? [...d.extensions] : [];
    dpDefaultExtensions = { ...(d.defaultExtensions || {}), 'fingerprint-spoofer': false };

    // Engine
    dpEngine = 'ix';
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
        dpFingerprint = result.fingerprint;
        uaText = result.fingerprint.userAgent || 'N/A';
      } else {
        uaText = 'Unable to generate fingerprint';
      }
    } catch (err) {
      console.error('Generate fingerprint error:', err);
      uaText = 'Error generating fingerprint';
    }
  }

  // Open panel — load saved defaults and populate
  $: if ($defaultsPanelOpen) {
    loadDefaults().then(() => {
      populateFromDefaults();
      loadLocaleData().then(() => generateFingerprint());
    });
  }

  function closePanel() {
    $defaultsPanelOpen = false;
    dpFingerprint = null;
  }

  function handleOverlayClick(e) {
    if (e.target === e.currentTarget) closePanel();
  }

  function handleKeydown(e) {
    if (e.key === 'Escape' && $defaultsPanelOpen) closePanel();
  }

  function collectDefaults() {
    const fingerprintDefaults = {
      languagesMode,
      timezoneMode,
      geolocationMode,
      webrtcMode,
      canvasMode,
      webglImageMode,
      webglMetaMode,
      audioMode,
      mediaDeviceMode,
      clientRectsMode,
      fontsMode,
      doNotTrack,
      fpOs,
      fpBrowser: 'chrome',
      language: languagesMode === 'manual' ? fpLanguage : '',
      timezone: timezoneMode === 'manual' ? fpTimezone : '',
      geoLat: geolocationMode === 'manual' ? fpGeoLat : '',
      geoLng: geolocationMode === 'manual' ? fpGeoLng : '',
      fpCpuCores,
      fpMemory,
      fpScreenRes
    };

    return {
      engine: 'ix',
      proxy: {
        enabled: proxyEnabled,
        type: proxyType,
        host: proxyHost,
        port: proxyPort,
        username: proxyUser,
        password: proxyPass
      },
      bookmarks: bookmarksEnabled ? [...bookmarks] : [],
      bookmarksEnabled,
      group: dpGroup.trim(),
      noteColor: dpNoteColor || 'gold',
      extensions: dpExtensions.filter(e => e.path),
      defaultExtensions: { ...dpDefaultExtensions, 'fingerprint-spoofer': false },
      startUrl: startUrl.trim() || 'https://www.google.com',
      storage: {
        saveTabs,
        saveHistory,
        saveBookmarks,
        savePasswords,
        enableGoogleServices: googleServices,
        allowExtensions,
        browserPlugins
      },
      launchFlags: {
        appMode,
        disableNotifications,
        disableInfobars,
        disablePopupBlocking,
        disablePasswordBubble,
        muteAudio,
        hideCrashRestore,
        allowDevTools,
        lockScreenSize
      },
      fingerprint: fingerprintDefaults
    };
  }

  async function handleSave() {
    saving = true;
    try {
      const data = collectDefaults();
      const ok = await saveDefaults(data);
      if (ok) {
        closePanel();
      }
    } catch (err) {
      console.error('Save defaults error:', err);
    } finally {
      saving = false;
    }
  }

  async function handleReset() {
    const empty = getEmptyDefaults();
    await saveDefaults(empty);
    populateFromDefaults();
  }
</script>

<svelte:window on:keydown={handleKeydown} />

{#if $defaultsPanelOpen}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="cp-overlay open" on:click={handleOverlayClick}>
    <div class="cp-panel">

      <!-- Header -->
      <div class="cp-header">
        <span class="cp-header__title">Default Profile Settings</span>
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
        <div class:hidden={activeTab !== 'general'}>
          <div class="cp-tab-content active" data-cp-content="general">
            <div class="cp-section">
              <div class="cp-section__title">Profile Defaults</div>
              <p class="cp-section__hint">These values pre-fill every new profile created from the main Create flow.</p>
              <div class="cp-field">
                <label class="cp-label" for="dp-group">Default Group / Tag</label>
                <input
                  class="cp-input"
                  type="text"
                  id="dp-group"
                  placeholder="Example: ads, client-a, warmed"
                  autocomplete="off"
                  bind:value={dpGroup}
                />
              </div>
              <div class="cp-field">
                <div class="cp-note-head">
                  <label class="cp-label">Default Note Color</label>
                  <div class="cp-note-colors" aria-label="Default note color">
                    {#each NOTE_COLORS as color}
                      <button
                        type="button"
                        class="cp-note-color"
                        class:cp-note-color--active={dpNoteColor === color.value}
                        style="--note-bg:{color.bg};--note-accent:{color.accent}"
                        title={color.label}
                        aria-label={`Use ${color.label} note color by default`}
                        aria-pressed={dpNoteColor === color.value}
                        on:click={() => dpNoteColor = color.value}
                      ></button>
                    {/each}
                  </div>
                </div>
              </div>
            </div>
          </div>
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
            bind:fingerprint={dpFingerprint}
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
          <ExtensionTab bind:extensions={dpExtensions} bind:defaultExtensions={dpDefaultExtensions} />
        </div>
      </div>

      <!-- Footer -->
      <div class="cp-footer">
        <!-- Default engine selector -->
        <div class="cp-engine-picker" title="Default browser engine for new profiles">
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
                <button class="cp-engine-picker__option" class:active={dpEngine === opt.value}
                  on:click={() => { dpEngine = opt.value; engineDropdownOpen = false; }}>
                  <span class="cp-engine-picker__opt-icon">{opt.icon}</span>
                  <span class="cp-engine-picker__opt-label">{opt.label}</span>
                  {#if dpEngine === opt.value}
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
        <button class="btn btn--outline btn--sm" on:click={handleReset}>Reset</button>
        <button
          class="btn btn--accent btn--sm"
          class:cp-creating={saving}
          disabled={saving}
          on:click={handleSave}
        >
          {#if saving}
            <span class="btn__spinner"></span>
            <span class="btn__text">Saving...</span>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
              <polyline points="17 21 17 13 7 13 7 21"/>
              <polyline points="7 3 7 8 15 8"/>
            </svg>
            <span class="btn__text">Save Defaults</span>
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}
