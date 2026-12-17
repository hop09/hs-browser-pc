<!--
  FingerprintTab — all fingerprint spoofing settings: UA, locale, privacy, hardware.
-->
<script>
  import { onMount } from 'svelte';
  import CustomSelect from '../shared/CustomSelect.svelte';

  // Segmented toggle values
  export let languagesMode = 'auto';
  export let timezoneMode = 'auto';
  export let geolocationMode = 'auto';
  export let webrtcMode = 'based_on_ip';
  export let canvasMode = 'noise';
  export let webglImageMode = 'noise';
  export let webglMetaMode = 'noise';
  export let audioMode = 'noise';
  export let mediaDeviceMode = 'masked';
  export let clientRectsMode = 'noise';
  export let fontsMode = 'masked';
  export let doNotTrack = 'default';

  // Manual inputs
  export let language = 'en-US';
  export let timezone = '';
  export let geoLat = '';
  export let geoLng = '';

  // Hardware
  export let cpuCores = '4';
  export let memory = '8';
  export let screenRes = 'auto';
  export let lockScreenSize = false;
  export let os = 'windows';

  // UA display
  export let uaText = 'Loading...';

  // Locale data (populated from parent)
  export let timezones = null;
  export let languages = null;

  // Proxy config getter (passed from parent for UA regeneration)
  export let getProxyConfig = () => ({});

  // Fingerprint reference (updated by parent)
  export let fingerprint = null;

  // --- Custom screen resolution logic ---
  const PRESET_RESOLUTIONS = [
    '1920x1080', '1536x864', '1440x900', '1366x768',
    '2560x1440', '3840x2160', '1280x720', '1600x900'
  ];

  // Internal dropdown mode
  let screenMode = 'auto';
  let customWidth = '';
  let customHeight = '';

  function platformForOs(value) {
    if (value === 'macos') return 'MacIntel';
    if (value === 'linux') return 'Linux x86_64';
    return 'Win32';
  }

  function fingerprintRequestOptions() {
    return {
      proxyConfig: getProxyConfig(),
      platform: platformForOs(os),
      browser: 'chrome'
    };
  }

  // Sync screenMode from the bound screenRes on init / external change
  // Guard: don't overwrite screenMode when user is actively in 'custom' mode
  $: {
    if (screenRes === 'auto' && screenMode !== 'auto') {
      screenMode = 'auto';
    } else if (PRESET_RESOLUTIONS.includes(screenRes) && screenMode !== 'custom') {
      screenMode = screenRes;
    } else if (screenRes && screenRes.includes('x') && !PRESET_RESOLUTIONS.includes(screenRes) && screenMode !== 'custom') {
      screenMode = 'custom';
      const [w, h] = screenRes.split('x');
      customWidth = w;
      customHeight = h;
    }
  }

  function onScreenModeChange(newMode) {
    screenMode = newMode;
    if (newMode === 'custom') {
      // Keep current custom values or default
      if (!customWidth) customWidth = '1920';
      if (!customHeight) customHeight = '1080';
      screenRes = `${customWidth}x${customHeight}`;
    } else {
      screenRes = newMode;
    }
  }

  function onCustomDimensionChange() {
    const w = parseInt(customWidth, 10);
    const h = parseInt(customHeight, 10);
    if (w > 0 && h > 0) {
      screenRes = `${w}x${h}`;
    }
  }

  async function refreshUserAgent() {
    uaText = 'Generating...';
    try {
      const result = await window.electronAPI.fingerprint.generateFromIP(fingerprintRequestOptions());
      if (result && result.success && result.fingerprint) {
        fingerprint = result.fingerprint;
        uaText = result.fingerprint.userAgent || 'N/A';
      } else {
        uaText = 'Unable to generate';
      }
    } catch (err) {
      console.error('Refresh UA error:', err);
      uaText = 'Error';
    }
  }

  // Auto-regenerate UA when OS dropdown changes
  async function onOsChange(newOs) {
    if (newOs === os) return;
    os = newOs;

    const platformMap = { windows: 'Win32', macos: 'MacIntel', linux: 'Linux x86_64' };
    const platform = platformMap[newOs] || 'Win32';
    uaText = 'Generating...';
    try {
      const result = await window.electronAPI.fingerprint.generateForOS(platform, 'chrome');
      if (result && result.success) {
        uaText = result.userAgent;
        // Update fingerprint object with new UA/platform
        if (fingerprint) {
          fingerprint = { ...fingerprint, userAgent: result.userAgent, platform: result.platform, vendor: result.vendor };
        }
      } else {
        uaText = 'Unable to generate';
      }
    } catch (err) {
      console.error('Generate UA for OS error:', err);
      uaText = 'Error';
    }
  }

  // Build timezone grouped options
  $: tzGroups = timezones ? Object.keys(timezones).sort().map(region => ({
    label: region,
    options: timezones[region].map(tz => {
      const parts = tz.split('/');
      const display = parts.length > 1 ? parts.slice(1).join('/').replace(/_/g, ' ') : tz;
      return { value: tz, label: `${display} (${tz})` };
    })
  })) : [];
</script>

<div class="cp-tab-content active" data-cp-content="fingerprint">

  <div class="cp-detect-banner">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
    <span>Settings marked <strong>Auto</strong> will be auto-detected based on your IP address (or proxy IP) when the profile is launched.</span>
  </div>

  <!-- User Agent -->
  <div class="cp-section">
    <div class="cp-section__title">User Agent</div>
    <div class="cp-ua-display">{uaText}</div>
    <button class="cp-ua-refresh" on:click={refreshUserAgent}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
      </svg>
      <span>Generate New</span>
    </button>
  </div>

  <!-- Device -->
  <div class="cp-section">
    <div class="cp-section__title">Device</div>
    <div class="cp-row">
      <div class="cp-field">
        <label class="cp-label">Operating System</label>
        <CustomSelect
          value={os}
          on:change={(e) => onOsChange(e.detail.value)}
          options={[
            {value: 'windows', label: 'Windows'},
            {value: 'macos', label: 'macOS'},
            {value: 'linux', label: 'Linux'}
          ]}
        />
      </div>
      <div class="cp-field">
        <label class="cp-label">Browser</label>
        <CustomSelect
          value="chrome"
          options={[{value: 'chrome', label: 'Chrome'}]}
          disabled
        />
      </div>
    </div>
  </div>

  <!-- Locale & Location -->
  <div class="cp-section">
    <div class="cp-section__title">Locale & Location</div>

    <!-- Language -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">
        Language
        {#if languagesMode === 'auto'}
          <span class="cp-auto-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
            AUTO
          </span>
        {/if}
      </div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={languagesMode === 'auto'} on:click={() => languagesMode = 'auto'}>Auto</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={languagesMode === 'manual'} on:click={() => languagesMode = 'manual'}>Manual</button>
        </div>
      </div>
    </div>
    {#if languagesMode === 'manual'}
      <div class="cp-custom-input visible">
        <CustomSelect
          bind:value={language}
          searchable
          options={languages
            ? languages.map(l => ({value: l.code, label: `${l.name} (${l.code})`}))
            : [{value: 'en-US', label: 'English (United States)'}]
          }
          placeholder="Select language..."
        />
      </div>
    {/if}

    <!-- Timezone -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">
        Timezone
        {#if timezoneMode === 'auto'}
          <span class="cp-auto-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
            AUTO
          </span>
        {/if}
      </div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={timezoneMode === 'auto'} on:click={() => timezoneMode = 'auto'}>Auto</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={timezoneMode === 'manual'} on:click={() => timezoneMode = 'manual'}>Manual</button>
        </div>
      </div>
    </div>
    {#if timezoneMode === 'manual'}
      <div class="cp-custom-input visible">
        <CustomSelect
          bind:value={timezone}
          searchable
          groups={tzGroups}
          placeholder="Select timezone..."
        />
      </div>
    {/if}

    <!-- Geolocation -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">
        Geolocation
        {#if geolocationMode === 'auto'}
          <span class="cp-auto-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
            AUTO
          </span>
        {/if}
      </div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={geolocationMode === 'auto'} on:click={() => geolocationMode = 'auto'}>Auto</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={geolocationMode === 'manual'} on:click={() => geolocationMode = 'manual'}>Manual</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={geolocationMode === 'block'} on:click={() => geolocationMode = 'block'}>Block</button>
        </div>
      </div>
    </div>
    {#if geolocationMode === 'manual'}
      <div class="cp-custom-input visible">
        <div class="cp-row" style="margin-top:6px">
          <div class="cp-field">
            <input class="cp-input" type="text" placeholder="Latitude" bind:value={geoLat} />
          </div>
          <div class="cp-field">
            <input class="cp-input" type="text" placeholder="Longitude" bind:value={geoLng} />
          </div>
        </div>
      </div>
    {/if}
  </div>

  <!-- Screen Resolution -->
  <div class="cp-section">
    <div class="cp-section__title">Display</div>
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Screen Resolution</div>
      <div class="cp-fp-row__control">
        <CustomSelect
          value={screenMode}
          on:change={(e) => onScreenModeChange(e.detail.value)}
          options={[
            {value: 'auto', label: 'Follow Device'},
            {value: '1920x1080', label: '1920 × 1080'},
            {value: '1536x864', label: '1536 × 864'},
            {value: '1440x900', label: '1440 × 900'},
            {value: '1366x768', label: '1366 × 768'},
            {value: '2560x1440', label: '2560 × 1440'},
            {value: '3840x2160', label: '3840 × 2160'},
            {value: '1280x720', label: '1280 × 720'},
            {value: '1600x900', label: '1600 × 900'},
            {value: 'custom', label: 'Custom'}
          ]}
        />
      </div>
    </div>
    {#if screenMode === 'custom'}
      <div class="cp-custom-input visible">
        <div class="cp-row" style="margin-top:6px">
          <div class="cp-field">
            <label class="cp-label">Width (px)</label>
            <input class="cp-input" type="number" min="320" max="7680" placeholder="1920"
              bind:value={customWidth} on:input={onCustomDimensionChange} />
          </div>
          <div class="cp-field">
            <label class="cp-label">Height (px)</label>
            <input class="cp-input" type="number" min="240" max="4320" placeholder="1080"
              bind:value={customHeight} on:input={onCustomDimensionChange} />
          </div>
        </div>
      </div>
    {/if}
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Protected Screen Size</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={!lockScreenSize} on:click={() => lockScreenSize = false}>Resizable</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={lockScreenSize} on:click={() => lockScreenSize = true}>Locked</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Privacy & Spoofing -->
  <div class="cp-section">
    <div class="cp-section__title">Privacy & Spoofing</div>

    <!-- WebRTC -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">WebRTC</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={webrtcMode === 'based_on_ip'} on:click={() => webrtcMode = 'based_on_ip'}>Replace</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={webrtcMode === 'real'} on:click={() => webrtcMode = 'real'}>Real</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={webrtcMode === 'disable'} on:click={() => webrtcMode = 'disable'}>Block</button>
        </div>
      </div>
    </div>

    <!-- Canvas -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Canvas</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={canvasMode === 'noise'} on:click={() => canvasMode = 'noise'}>Noise</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={canvasMode === 'off'} on:click={() => canvasMode = 'off'}>Off</button>
        </div>
      </div>
    </div>

    <!-- WebGL Image -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">WebGL Image</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={webglImageMode === 'noise'} on:click={() => webglImageMode = 'noise'}>Noise</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={webglImageMode === 'off'} on:click={() => webglImageMode = 'off'}>Off</button>
        </div>
      </div>
    </div>

    <!-- WebGL Metadata -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">WebGL Metadata</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={webglMetaMode === 'noise'} on:click={() => webglMetaMode = 'noise'}>Mask</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={webglMetaMode === 'off'} on:click={() => webglMetaMode = 'off'}>Off</button>
        </div>
      </div>
    </div>

    <!-- AudioContext -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">AudioContext</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={audioMode === 'noise'} on:click={() => audioMode = 'noise'}>Noise</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={audioMode === 'off'} on:click={() => audioMode = 'off'}>Off</button>
        </div>
      </div>
    </div>

    <!-- Media Devices -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Media Devices</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={mediaDeviceMode === 'masked'} on:click={() => mediaDeviceMode = 'masked'}>Mask</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={mediaDeviceMode === 'real'} on:click={() => mediaDeviceMode = 'real'}>Real</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={mediaDeviceMode === 'block'} on:click={() => mediaDeviceMode = 'block'}>Block</button>
        </div>
      </div>
    </div>

    <!-- ClientRects -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">ClientRects</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={clientRectsMode === 'noise'} on:click={() => clientRectsMode = 'noise'}>Noise</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={clientRectsMode === 'off'} on:click={() => clientRectsMode = 'off'}>Off</button>
        </div>
      </div>
    </div>

    <!-- Fonts -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Fonts</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={fontsMode === 'masked'} on:click={() => fontsMode = 'masked'}>Masked</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={fontsMode === 'real'} on:click={() => fontsMode = 'real'}>Real</button>
        </div>
      </div>
    </div>

    <!-- Do Not Track -->
    <div class="cp-fp-row">
      <div class="cp-fp-row__label">Do Not Track</div>
      <div class="cp-fp-row__control">
        <div class="cp-seg-group">
          <button class="cp-seg-btn" class:cp-seg-btn--active={doNotTrack === 'default'} on:click={() => doNotTrack = 'default'}>Default</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={doNotTrack === '1'} on:click={() => doNotTrack = '1'}>Enable</button>
          <button class="cp-seg-btn" class:cp-seg-btn--active={doNotTrack === 'null'} on:click={() => doNotTrack = 'null'}>Off</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Hardware -->
  <div class="cp-section">
    <div class="cp-section__title">Hardware</div>
    <div class="cp-row">
      <div class="cp-field">
        <label class="cp-label">CPU Cores</label>
        <CustomSelect
          bind:value={cpuCores}
          options={[
            {value: '2', label: '2 Cores'},
            {value: '4', label: '4 Cores'},
            {value: '6', label: '6 Cores'},
            {value: '8', label: '8 Cores'},
            {value: '12', label: '12 Cores'},
            {value: '16', label: '16 Cores'}
          ]}
        />
      </div>
      <div class="cp-field">
        <label class="cp-label">Memory (GB)</label>
        <CustomSelect
          bind:value={memory}
          options={[
            {value: '2', label: '2 GB'},
            {value: '4', label: '4 GB'},
            {value: '8', label: '8 GB'},
            {value: '16', label: '16 GB'},
            {value: '32', label: '32 GB'}
          ]}
        />
      </div>
    </div>
  </div>

</div>
