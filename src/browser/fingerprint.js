const path = require("path");
const fs = require("fs");

// Default user agents (fallback)
const DEFAULT_USER_AGENTS = [
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    platform: "Win32",
    vendor: "Google Inc.",
  },
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
    platform: "Win32",
    vendor: "Google Inc.",
  },
  {
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    platform: "MacIntel",
    vendor: "Google Inc.",
  },
];

// Load data files
let userAgents = DEFAULT_USER_AGENTS;
let localeData = null;

function getBundledDataFile(filename) {
  const candidates = [];

  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, "data", filename));
  }

  candidates.push(path.join(__dirname, "..", "..", "data", filename));

  return candidates.find((candidate) => fs.existsSync(candidate));
}

try {
  const userAgentsPath = getBundledDataFile("user-agents.json");
  if (userAgentsPath) {
    userAgents = JSON.parse(fs.readFileSync(userAgentsPath, "utf8"));
  }
} catch (e) {}

try {
  const localeDataPath = getBundledDataFile("locale-data.json");
  if (localeDataPath) {
    localeData = JSON.parse(fs.readFileSync(localeDataPath, "utf8"));
  }
} catch (e) {}

class FingerprintManager {
  constructor() {
    this.userAgents = userAgents;
    this.localeData = localeData;
  }

  // NOTE: generateInjectionScript (singular) is deprecated.
  // Use generateInjectionScripts (plural) instead — see below.

  /**
   * Get all available timezones
   */
  getTimezones() {
    return (
      this.localeData?.timezones || [
        {
          name: "America/New_York",
          offset: -5,
          label: "(UTC-05:00) Eastern Time",
        },
        {
          name: "America/Los_Angeles",
          offset: -8,
          label: "(UTC-08:00) Pacific Time",
        },
        { name: "Europe/London", offset: 0, label: "(UTC+00:00) London" },
      ]
    );
  }

  /**
   * Get all available languages
   */
  getLanguages() {
    return (
      this.localeData?.languages || [
        { code: "en-US", name: "English (United States)", locale: "en_US" },
        { code: "en-GB", name: "English (United Kingdom)", locale: "en_GB" },
      ]
    );
  }

  /**
   * Get all available locations for geolocation spoofing
   */
  getLocations() {
    return (
      this.localeData?.locations || [
        {
          city: "New York",
          country: "US",
          lat: 40.7128,
          lng: -74.006,
          timezone: "America/New_York",
        },
      ]
    );
  }

  /**
   * Get all WebGL configurations
   */
  getWebGLConfigs() {
    return this.localeData?.webglVendors || [];
  }

  /**
   * Get all screen resolutions
   */
  getScreenResolutions() {
    return this.localeData?.screens || [];
  }

  /**
   * Generate random fingerprint
   */
  generateRandomFingerprint(options = {}) {
    const userAgent =
      options.platform || options.browser
        ? this.getRandomUserAgentForPlatformAndBrowser(
            options.platform,
            options.browser,
          )
        : this.getRandomUserAgent();
    const screen = this.getRandomScreen();
    const webgl = this.getRandomWebGL();
    const location = this.getRandomLocation();
    const language = this.getRandomLanguage();

    return {
      seed: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
      userAgent: userAgent.ua,
      platform: userAgent.platform,
      vendor: userAgent.vendor || "Google Inc.",
      screen: screen,
      language: language.code,
      languages: [language.code, language.code.split("-")[0]],
      locale: language.locale,
      timezone:
        location?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      webgl: webgl,
      canvas: {
        enabled: true,
        noise: Math.random() * 0.1,
        mode: "noise", // 'noise', 'block', 'off'
      },
      audio: {
        enabled: true,
        noise: Math.random() * 0.0001,
        mode: "noise", // 'noise', 'block', 'off'
      },
      fonts: this.getFontsForPlatform(userAgent.platform),
      hardware: {
        cpuCores: this.getRandomCpuCores(),
        memory: this.getRandomMemory(),
        deviceMemory: this.getRandomDeviceMemory(),
      },
      webrtc: {
        mode: "disable", // 'disable', 'fake', 'real'
        publicIp: null,
        localIp: null,
      },
      geolocation: {
        enabled: true,
        mode: "custom", // 'custom', 'block', 'real'
        latitude: location?.lat || 40.7128,
        longitude: location?.lng || -74.006,
        accuracy: Math.floor(Math.random() * 50) + 10,
      },
      mediaDevices: {
        enabled: true,
        mode: "masked", // 'masked', 'real', 'block'
        videoinput: 0, // Number of cameras
        audioinput: 0, // Number of microphones
        audiooutput: 0, // Number of speakers
      },
      doNotTrack: undefined,
      plugins: this.getRandomPlugins(),
      clientRects: {
        noise: Math.random() * 0.1,
      },
    };
  }

  /**
   * Get random user agent
   */
  getRandomUserAgent() {
    if (!this.userAgents || this.userAgents.length === 0) {
      return DEFAULT_USER_AGENTS[0];
    }
    return this.userAgents[Math.floor(Math.random() * this.userAgents.length)];
  }

  /**
   * Get a random user agent that respects both the selected OS platform
   * and browser family. The current UI only exposes Chrome, so callers
   * should pass browser='chrome' until multi-browser profiles are supported.
   * @param {string=} platform - 'Win32', 'MacIntel', or 'Linux x86_64'
   * @param {string=} browser - 'chrome', 'edge', 'firefox', or 'safari'
   */
  getRandomUserAgentForPlatformAndBrowser(platform, browser = "chrome") {
    let candidates =
      this.userAgents && this.userAgents.length > 0
        ? [...this.userAgents]
        : [...DEFAULT_USER_AGENTS];

    if (platform) {
      candidates = candidates.filter((u) => u.platform === platform);
      if (candidates.length === 0) {
        const keywordMap = {
          Win32: /windows/i,
          MacIntel: /macintosh|mac os/i,
          "Linux x86_64": /linux/i,
        };
        const regex = keywordMap[platform];
        if (regex) {
          candidates = (this.userAgents || DEFAULT_USER_AGENTS).filter((u) =>
            regex.test(u.ua),
          );
        }
      }
    }

    const browserFiltered = candidates.filter((u) =>
      this.matchesBrowserFamily(u.ua, browser),
    );
    if (browserFiltered.length > 0) {
      return browserFiltered[
        Math.floor(Math.random() * browserFiltered.length)
      ];
    }

    if (candidates.length > 0) {
      return candidates[Math.floor(Math.random() * candidates.length)];
    }

    return this.getRandomUserAgent();
  }

  matchesBrowserFamily(ua = "", browser = "chrome") {
    const family = String(browser || "chrome").toLowerCase();
    if (family === "edge") return /Edg\//i.test(ua);
    if (family === "firefox") return /Firefox\//i.test(ua);
    if (family === "safari")
      return (
        /Safari\//i.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\//i.test(ua)
      );
    // Chrome/Chromium only: exclude Chromium-based branded browsers.
    return (
      /Chrome\/|Chromium\//i.test(ua) && !/Edg\/|OPR\/|Firefox\//i.test(ua)
    );
  }

  /**
   * Get random user agent filtered by platform
   * @param {string} platform - 'Win32', 'MacIntel', or 'Linux x86_64'
   */
  getRandomUserAgentForPlatform(platform) {
    const filtered = (this.userAgents || []).filter(
      (u) => u.platform === platform,
    );
    if (filtered.length === 0) {
      // Fallback: try matching by UA string keywords
      const keywordMap = {
        Win32: /windows/i,
        MacIntel: /macintosh|mac os/i,
        "Linux x86_64": /linux/i,
      };
      const regex = keywordMap[platform];
      if (regex) {
        const byUA = (this.userAgents || []).filter((u) => regex.test(u.ua));
        if (byUA.length > 0)
          return byUA[Math.floor(Math.random() * byUA.length)];
      }
      // Final fallback: any UA
      return this.getRandomUserAgent();
    }
    return filtered[Math.floor(Math.random() * filtered.length)];
  }

  /**
   * Get random screen resolution
   */
  getRandomScreen() {
    const screens = this.localeData?.screens || [
      { width: 1920, height: 1080, colorDepth: 24, pixelRatio: 1 },
      { width: 1366, height: 768, colorDepth: 24, pixelRatio: 1 },
      { width: 1536, height: 864, colorDepth: 24, pixelRatio: 1.25 },
    ];
    const screen = screens[Math.floor(Math.random() * screens.length)];
    return {
      width: screen.width,
      height: screen.height,
      colorDepth: screen.colorDepth || 24,
      pixelRatio: screen.pixelRatio || 1,
      availWidth: screen.width,
      availHeight: screen.height - 40,
    };
  }

  /**
   * Get random WebGL configuration
   */
  getRandomWebGL() {
    const vendors = this.localeData?.webglVendors || [
      {
        vendor: "Google Inc. (NVIDIA)",
        renderers: ["ANGLE (NVIDIA GeForce GTX 1060)"],
      },
    ];
    const vendorConfig = vendors[Math.floor(Math.random() * vendors.length)];
    const renderer =
      vendorConfig.renderers[
        Math.floor(Math.random() * vendorConfig.renderers.length)
      ];

    return {
      vendor: vendorConfig.vendor,
      renderer: renderer,
      mode: "noise", // 'noise', 'off', 'block'
      imageNoise: 0.02, // Noise level for WebGL readPixels
      // Additional WebGL parameters
      maxTextureSize: [8192, 16384, 32768][Math.floor(Math.random() * 3)],
      maxViewportDims: [16384, 32768][Math.floor(Math.random() * 2)],
      aliasedLineWidthRange: [1, 1],
      aliasedPointSizeRange: [1, 1024],
      maxVertexAttribs: 16,
      maxVertexUniformVectors: [1024, 4096][Math.floor(Math.random() * 2)],
      maxFragmentUniformVectors: [1024, 4096][Math.floor(Math.random() * 2)],
    };
  }

  /**
   * Get random language
   */
  getRandomLanguage() {
    const languages = this.localeData?.languages || [
      { code: "en-US", name: "English (US)", locale: "en_US" },
    ];
    return languages[Math.floor(Math.random() * languages.length)];
  }

  /**
   * Get random location
   */
  getRandomLocation() {
    const locations = this.localeData?.locations || [];
    if (locations.length === 0) return null;
    return locations[Math.floor(Math.random() * locations.length)];
  }

  /**
   * Get fonts for platform
   */
  getFontsForPlatform(platform) {
    const fonts = this.localeData?.fonts || {};
    if (platform === "MacIntel") {
      return fonts.mac || ["Arial", "Helvetica", "Times New Roman"];
    } else if (platform === "Linux x86_64") {
      return fonts.linux || ["Arial", "DejaVu Sans", "Liberation Sans"];
    }
    return fonts.windows || ["Arial", "Calibri", "Times New Roman", "Segoe UI"];
  }

  /**
   * Get random CPU cores
   */
  getRandomCpuCores() {
    const cores = [2, 4, 6, 8, 12, 16];
    return cores[Math.floor(Math.random() * cores.length)];
  }

  /**
   * Get random memory (GB)
   */
  getRandomMemory() {
    const memory = [4, 8, 16, 32];
    return memory[Math.floor(Math.random() * memory.length)];
  }

  /**
   * Get random device memory (GB)
   */
  getRandomDeviceMemory() {
    const memory = [2, 4, 8];
    return memory[Math.floor(Math.random() * memory.length)];
  }

  /**
   * Get random plugins
   */
  getRandomPlugins() {
    return [
      {
        name: "PDF Viewer",
        filename: "internal-pdf-viewer",
        description: "Portable Document Format",
      },
      {
        name: "Chrome PDF Viewer",
        filename: "internal-pdf-viewer",
        description: "Portable Document Format",
      },
      {
        name: "Chromium PDF Viewer",
        filename: "internal-pdf-viewer",
        description: "Portable Document Format",
      },
    ];
  }

  getChromeVersion(userAgent = "") {
    const match = String(userAgent).match(
      /(?:Chrome|Chromium|Edg)\/([0-9]+(?:\.[0-9]+){0,3})/i,
    );
    const fullVersion = match ? match[1] : "120.0.0.0";
    const major = fullVersion.split(".")[0] || "120";
    return { major, fullVersion };
  }

  getUserAgentPlatformName(fingerprint = {}) {
    const platform = fingerprint.platform || "";
    const ua = fingerprint.userAgent || "";
    if (platform === "MacIntel" || /Macintosh|Mac OS/i.test(ua)) return "macOS";
    if (platform === "Linux x86_64" || /Linux/i.test(ua)) return "Linux";
    return "Windows";
  }

  getUserAgentPlatformVersion(fingerprint = {}) {
    const ua = String(fingerprint.userAgent || "");
    if (this.getUserAgentPlatformName(fingerprint) === "macOS") {
      const match = ua.match(/Mac OS X ([0-9_]+)/i);
      return match ? match[1].replace(/_/g, ".") : "10.15.7";
    }
    if (this.getUserAgentPlatformName(fingerprint) === "Windows") {
      const match = ua.match(/Windows NT ([0-9.]+)/i);
      return match ? match[1] + ".0" : "10.0.0";
    }
    return "";
  }

  buildUserAgentMetadata(fingerprint = {}) {
    const { major, fullVersion } = this.getChromeVersion(fingerprint.userAgent);
    const platform = this.getUserAgentPlatformName(fingerprint);
    const mobile = /Mobile|Android|iPhone|iPad/i.test(
      String(fingerprint.userAgent || ""),
    );
    const brands = [
      { brand: "Not A;Brand", version: "99" },
      { brand: "Chromium", version: major },
      { brand: "Google Chrome", version: major },
    ];

    return {
      brands,
      fullVersionList: brands.map((brand) => ({
        brand: brand.brand,
        version: brand.brand === "Not A;Brand" ? "99.0.0.0" : fullVersion,
      })),
      platform,
      platformVersion: this.getUserAgentPlatformVersion(fingerprint),
      architecture: "x86",
      model: "",
      mobile,
      bitness: "64",
      wow64: false,
    };
  }

  /**
   * Generate JavaScript injection scripts for fingerprint
   */
  generateInjectionScripts(fingerprint) {
    return `
(function() {
    'use strict';

    const fp = ${JSON.stringify(fingerprint)};

    // =========================================================
    // STEALTH CORE — must run before all other overrides.
    // Patches the primary signals used by Cloudflare Bot Management,
    // Google reCAPTCHA, and Gmail's automation detection.
    // =========================================================

    // ── 0. Function.prototype.toString stealth ─────────────────
    // All subsequent overrides register here so that
    //   someOverriddenFn.toString() → "function name() { [native code] }"
    // instead of leaking the patched source. This MUST come first.
    const _nativeToStr = Function.prototype.toString;
    const _nativeMap   = new WeakMap();
    (function() {
        const _pTS = function toString() {
            if (_nativeMap.has(this)) return _nativeMap.get(this);
            return _nativeToStr.call(this);
        };
        _nativeMap.set(_pTS, 'function toString() { [native code] }');
        try {
            Object.defineProperty(Function.prototype, 'toString', { value: _pTS, writable: true, configurable: true });
        } catch(e) {}
    })();
    // Helper: mark fn as native-looking. Returns fn for inline use.
    const _native = (fn, name) => {
        _nativeMap.set(fn, 'function ' + (name !== undefined ? name : (fn.name || '')) + '() { [native code] }');
        return fn;
    };

    // ── 1. navigator.webdriver → undefined ─────────────────────
    // Real Chrome: property is absent (undefined).
    // Automated Chrome: property is true.
    // The later navigator loop skips undefined values — must patch here.
    try {
        Object.defineProperty(Navigator.prototype, 'webdriver', {
            get: _native(() => undefined, 'get webdriver'),
            configurable: true,
            enumerable: false
        });
    } catch(e) {}

    // ── 2. Remove window.cdc_* / __puppeteer* CDP artifacts ────
    // These are Puppeteer's internal IPC channels and are the simplest
    // automation check every major detector runs.
    // NOTE: We do NOT override Object.defineProperty globally — that
    // override is itself a tell (its .toString() stops being [native code]).
    try {
        const _cdcBad = (k) => k.startsWith('cdc_') || k.startsWith('__puppeteer') || k.includes('__webdriver') || k.includes('__fxdriver');
        for (const key of Object.getOwnPropertyNames(window)) {
            if (_cdcBad(key)) {
                try {
                    Object.defineProperty(window, key, {
                        get: _native(() => undefined, key),
                        set: _native(function() {}, key),
                        configurable: true
                    });
                } catch(e) {}
            }
        }
    } catch(e) {}

    // ── 3. window.chrome — critical for Google & Cloudflare ────
    // Every real Chrome session exposes window.chrome.{runtime,loadTimes,csi,app}.
    // Without it automated Chrome is trivially detected.
    (function() {
        try {
            const _csi       = _native(function csi()       { return { onloadT: Date.now(), pageT: Date.now(), startE: Date.now() - 400, tran: 15 }; }, 'csi');
            const _loadTimes = _native(function loadTimes() {
                const t = Date.now() / 1000;
                return { requestTime: t-0.8, startLoadTime: t-0.8, commitLoadTime: t-0.4, finishDocumentLoadTime: t-0.1, finishLoadTime: t-0.05, firstPaintTime: t-0.5, firstPaintAfterLoadTime: 0, navigationType: 'Other', connectionInfo: 'h2', npnNegotiatedProtocol: 'h2', wasNpnNegotiated: true, wasAlternateProtocolAvailable: false, wasFetchedViaSpdy: true };
            }, 'loadTimes');
            const _noop = _native(function() {}, '');
            const _cr = {
                app: {
                    isInstalled: false,
                    InstallState:  { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
                    RunningState:  { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
                    getDetails:    _native(function getDetails()    { return null;  }, 'getDetails'),
                    getIsInstalled:_native(function getIsInstalled(){ return false; }, 'getIsInstalled'),
                    installState:  _native(function installState(cb){ if(cb) setTimeout(() => cb('not_installed'), 0); }, 'installState'),
                    runningState:  _native(function runningState()  { return 'cannot_run'; }, 'runningState')
                },
                runtime: {
                    id: undefined, lastError: undefined,
                    getManifest: _native(function getManifest() { return undefined; }, 'getManifest'),
                    connect:     _native(function connect()     { return { onMessage: { addListener: _noop, removeListener: _noop }, disconnect: _noop, postMessage: _noop }; }, 'connect'),
                    sendMessage: _native(function sendMessage() {}, 'sendMessage'),
                    onMessage:   { addListener: _noop, removeListener: _noop, hasListeners: _native(function() { return false; }, 'hasListeners') },
                    onConnect:   { addListener: _noop, removeListener: _noop, hasListeners: _native(function() { return false; }, 'hasListeners') },
                    onInstalled: { addListener: _noop, removeListener: _noop }
                },
                csi: _csi,
                loadTimes: _loadTimes
            };
            if (!window.chrome) {
                try { window.chrome = _cr; } catch(e) {
                    Object.defineProperty(window, 'chrome', { get: _native(() => _cr, 'get chrome'), configurable: true, enumerable: false });
                }
            } else {
                if (!window.chrome.runtime)    window.chrome.runtime    = _cr.runtime;
                if (!window.chrome.loadTimes)  window.chrome.loadTimes  = _cr.loadTimes;
                if (!window.chrome.csi)        window.chrome.csi        = _cr.csi;
                if (!window.chrome.app)        window.chrome.app        = _cr.app;
            }
        } catch(e) {}
    })();

    // ── 4. Permissions API — Cloudflare & Google cross-check this ─
    try {
        if (navigator.permissions && navigator.permissions.query) {
            const _oq = navigator.permissions.query.bind(navigator.permissions);
            const _pd = { notifications:'default', push:'default', midi:'prompt', 'persistent-storage':'prompt', 'background-sync':'granted', geolocation:'prompt', camera:'prompt', microphone:'prompt', 'clipboard-read':'prompt', 'clipboard-write':'granted' };
            const _pr = (state) => Promise.resolve({ state, status: state, onchange: null, addEventListener: _native(function(){}, 'addEventListener'), removeEventListener: _native(function(){}, 'removeEventListener'), dispatchEvent: _native(function(){ return false; }, 'dispatchEvent') });
            navigator.permissions.query = _native(function query(params) {
                const n = params && params.name;
                if (n && n in _pd) return _pr(_pd[n]);
                return _oq(params).catch(() => _pr('prompt'));
            }, 'query');
        }
    } catch(e) {}

    // ── 5. Navigator.connection (Network Information API) ──────
    // Absent in automated Chrome; real desktop Chrome exposes it.
    try {
        if (!navigator.connection) {
            const _s = String(fp.seed || fp.userAgent || 'hbr');
            const _hh = (k) => { let h=2166136261, str=_s+k; for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);} return (h>>>0)/4294967295; };
            const _c  = { downlink: Math.round((8+_hh('dl')*4)*10)/10, effectiveType:'4g', rtt: Math.round(30+_hh('rtt')*50), saveData:false, type:'wifi', onchange:null, addEventListener:_native(function(){}, 'addEventListener'), removeEventListener:_native(function(){}, 'removeEventListener'), dispatchEvent:_native(function(){ return false; }, 'dispatchEvent') };
            Object.defineProperty(Navigator.prototype, 'connection', { get: _native(() => _c, 'get connection'), configurable: true });
        }
    } catch(e) {}

    // ── 6. document.hasFocus() — Cloudflare, PerimeterX, DataDome ─
    try { Document.prototype.hasFocus = _native(function hasFocus() { return true; }, 'hasFocus'); } catch(e) {}

    // ── 7. navigator.getGamepads — should return empty list ────
    try { if (!navigator.getGamepads) Navigator.prototype.getGamepads = _native(function getGamepads() { return []; }, 'getGamepads'); } catch(e) {}
    const fpSeed = String(fp.seed || fp.userAgent || fp.platform || 'hbrowser');
    const stableNoiseUnit = (key) => {
        let hash = 2166136261;
        const input = fpSeed + ':' + key;
        for (let i = 0; i < input.length; i++) {
            hash ^= input.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0) / 4294967295;
    };
    const chromeVersion = (() => {
        const match = String(fp.userAgent || '').match(/(?:Chrome|Chromium|Edg)\\/([0-9]+(?:\\.[0-9]+){0,3})/i);
        const fullVersion = match ? match[1] : '120.0.0.0';
        return { major: fullVersion.split('.')[0] || '120', fullVersion };
    })();
    const uaPlatformName = (() => {
        const ua = String(fp.userAgent || '');
        if (fp.platform === 'MacIntel' || /Macintosh|Mac OS/i.test(ua)) return 'macOS';
        if (fp.platform === 'Linux x86_64' || /Linux/i.test(ua)) return 'Linux';
        return 'Windows';
    })();
    const uaPlatformVersion = (() => {
        const ua = String(fp.userAgent || '');
        if (uaPlatformName === 'macOS') {
            const match = ua.match(/Mac OS X ([0-9_]+)/i);
            return match ? match[1].replace(/_/g, '.') : '10.15.7';
        }
        if (uaPlatformName === 'Windows') {
            const match = ua.match(/Windows NT ([0-9.]+)/i);
            return match ? match[1] + '.0' : '10.0.0';
        }
        return '';
    })();

    // ========================================
    // Navigator Spoofing
    // ========================================
    const navigatorOverrides = {
        userAgent: fp.userAgent || navigator.userAgent,
        appVersion: fp.userAgent ? fp.userAgent.replace(/^Mozilla\\//, '') : navigator.appVersion,
        platform: fp.platform || navigator.platform,
        vendor: fp.vendor || navigator.vendor,
        language: fp.language || navigator.language,
        languages: fp.languages || [fp.language],
        hardwareConcurrency: fp.hardware?.cpuCores || navigator.hardwareConcurrency,
        deviceMemory: fp.hardware?.deviceMemory || navigator.deviceMemory,
        maxTouchPoints: 0,
        doNotTrack: fp.doNotTrack
    };

    for (const [key, value] of Object.entries(navigatorOverrides)) {
        if (value !== undefined) {
            try {
                Object.defineProperty(Navigator.prototype, key, {
                    get: () => value,
                    configurable: true
                });
            } catch (e) {}
        }
    }

    // Align Chromium Client Hints with the selected UA/OS. Without this,
    // anti-fingerprint pages can catch mismatches between userAgent and userAgentData.
    try {
        const mobile = /Mobile|Android|iPhone|iPad/i.test(String(fp.userAgent || ''));
        const brands = [
            { brand: 'Not A;Brand', version: '99' },
            { brand: 'Chromium', version: chromeVersion.major },
            { brand: 'Google Chrome', version: chromeVersion.major }
        ];
        const fullVersionList = brands.map(brand => ({
            brand: brand.brand,
            version: brand.brand === 'Not A;Brand' ? '99.0.0.0' : chromeVersion.fullVersion
        }));
        const uaData = {
            brands,
            mobile,
            platform: uaPlatformName,
            getHighEntropyValues: async (hints = []) => {
                const values = {
                    architecture: 'x86',
                    bitness: '64',
                    brands,
                    fullVersionList,
                    mobile,
                    model: '',
                    platform: uaPlatformName,
                    platformVersion: uaPlatformVersion,
                    uaFullVersion: chromeVersion.fullVersion,
                    wow64: false
                };
                return hints.reduce((acc, hint) => {
                    if (Object.prototype.hasOwnProperty.call(values, hint)) acc[hint] = values[hint];
                    return acc;
                }, { brands, mobile, platform: uaPlatformName });
            },
            toJSON: () => ({ brands, mobile, platform: uaPlatformName })
        };
        Object.defineProperty(Navigator.prototype, 'userAgentData', {
            get: () => uaData,
            configurable: true
        });
    } catch (e) {}

    // ========================================
    // Screen Spoofing
    // ========================================
    if (fp.screen) {
        const screenOverrides = {
            width: fp.screen.width,
            height: fp.screen.height,
            availWidth: fp.screen.availWidth || fp.screen.width,
            availHeight: fp.screen.availHeight || (fp.screen.height - 40),
            colorDepth: fp.screen.colorDepth || 24,
            pixelDepth: fp.screen.colorDepth || 24
        };

        for (const [key, value] of Object.entries(screenOverrides)) {
            try {
                Object.defineProperty(Screen.prototype, key, {
                    get: () => value,
                    configurable: true
                });
            } catch (e) {}
        }

        // Window dimensions
        const windowProps = {
            innerWidth: fp.screen.width,
            innerHeight: fp.screen.height - 100,
            outerWidth: fp.screen.width,
            outerHeight: fp.screen.height,
            devicePixelRatio: fp.screen.pixelRatio || 1
        };

        for (const [key, value] of Object.entries(windowProps)) {
            try {
                Object.defineProperty(window, key, { get: () => value, configurable: true });
            } catch (e) {}
        }
    }

    // ========================================
    // Timezone Spoofing
    // ========================================
    /*
    // DISABLED: We now use CDP Emulation.setTimezoneOverride for native-level spoofing.
    // Manual JS patching creates discrepancies and is easily detected.
    if (fp.timezone) {
        try {
            const targetTimezone = fp.timezone;

            // Reusable function to spoof a specific window instance
            const spoofTimezone = (win) => {
                // ... (logic omitted)
            };

            // Apply to Main Window
            spoofTimezone(window);

            // Apply to IFrames via Prototype Override
            try {
                 const iframeProto = window.HTMLIFrameElement.prototype;
                 const originalGet = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow').get;

                 Object.defineProperty(iframeProto, 'contentWindow', {
                     get: function() {
                         try {
                             const win = originalGet.call(this);
                             try {
                                 if (win && !win.__timezoneSpoofed) {
                                     spoofTimezone(win);
                                 }
                             } catch (e) {}
                             return win;
                         } catch (e) {
                             return null;
                         }
                     }
                 });
            } catch (e) { }

        } catch (e) {
            console.error('Timezone spoofing failed', e);
        }
    }
    */

    // ========================================
    // WebGL Spoofing (Enhanced)
    // ========================================
    if (fp.webgl) {
        const UNMASKED_VENDOR = 37445;
        const UNMASKED_RENDERER = 37446;
        const shouldSpoofWebGLMeta = fp.webgl.metaMode !== 'off';

        const spoofWebGL = (ctx) => {
            if (!ctx) return;
            if (ctx.__hbrowserWebGLMetaSpoofed) return;
            try {
                Object.defineProperty(ctx, '__hbrowserWebGLMetaSpoofed', { value: true });
                const originalGetParameter = ctx.getParameter.bind(ctx);
                ctx.getParameter = function(param) {
                    // Safety check for undefined param (prevents INVALID_ENUM)
                    if (param === undefined) return null;

                    switch(param) {
                        case UNMASKED_VENDOR:
                            return shouldSpoofWebGLMeta ? (fp.webgl.vendor || 'Google Inc. (Intel)') : originalGetParameter(param);
                        case UNMASKED_RENDERER:
                            return shouldSpoofWebGLMeta ? (fp.webgl.renderer || 'ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11 vs_5_0 ps_5_0, or similar)') : originalGetParameter(param);
                        case 3386: return fp.webgl.maxTextureSize || 16384;
                        case 3379: return fp.webgl.maxTextureSize || 16384;
                        case 34076: return fp.webgl.maxTextureSize || 16384;
                        case 34024:
                            return new Int32Array([fp.webgl.maxViewportDims || 32768, fp.webgl.maxViewportDims || 32768]);
                        case 34921: return fp.webgl.maxVertexAttribs || 16;
                        case 36347: return fp.webgl.maxVertexUniformVectors || 4096;
                        case 36348: return fp.webgl.maxFragmentUniformVectors || 4096;
                        default: return originalGetParameter(param);
                    }
                };
            } catch (e) {}

            // Override getExtension to control available extensions
            const originalGetExtension = ctx.getExtension.bind(ctx);
            ctx.getExtension = function(name) {
                const ext = originalGetExtension(name);
                if (name === 'WEBGL_debug_renderer_info') {
                    return ext; // Return extension but our getParameter overrides will handle it
                }
                return ext;
            };
        };

        // Override getContext to intercept WebGL contexts
        const originalGetContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            const ctx = originalGetContext.call(this, type, ...args);
            if (ctx && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
                spoofWebGL(ctx);
            }
            return ctx;
        };
    }

    // ========================================
    // Canvas Fingerprint Spoofing (Enhanced)
    // ========================================
    if (fp.canvas && fp.canvas.enabled && fp.canvas.mode === 'noise') {
        const noise = fp.canvas.noise || 0.05;
        const seed = stableNoiseUnit('canvas-seed') * 1000;

        // Seeded random for consistent noise
        const seededRandom = (x, y) => {
            const n = Math.sin(x * 12.9898 + y * 78.233 + seed) * 43758.5453;
            return n - Math.floor(n);
        };

        const addNoise = (imageData) => {
            const data = imageData.data;
            const w = imageData.width;
            for (let i = 0; i < data.length; i += 4) {
                const x = (i / 4) % w;
                const y = Math.floor((i / 4) / w);
                const rand = seededRandom(x, y);

                // Increase probability to 50% but keep noise subtle
                if (rand < 0.5) {
                    // Generate a small delta: -2, -1, 0, 1, 2
                    // Use a slightly different calculation to ensure we get non-zero values
                    const noiseVal = ((rand * 10) % 5) - 2;
                    const delta = Math.floor(noiseVal * (noise * 10));

                    if (delta !== 0) {
                        data[i] = Math.max(0, Math.min(255, data[i] + delta));     // R
                        data[i+1] = Math.max(0, Math.min(255, data[i+1] + delta)); // G
                        data[i+2] = Math.max(0, Math.min(255, data[i+2] + delta)); // B
                    }
                }
            }
            return imageData;
        };

        // Capture originals before any overrides
        const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
        const originalToBlob = HTMLCanvasElement.prototype.toBlob;
        const originalGetImageData = CanvasRenderingContext2D.prototype.getImageData;

        // Override getImageData to add noise on read
        CanvasRenderingContext2D.prototype.getImageData = function(sx, sy, sw, sh) {
            try {
                const imageData = originalGetImageData.call(this, sx, sy, sw, sh);
                return addNoise(imageData);
            } catch(e) {
                throw e; // Re-throw if original failed
            }
        };

        // Override toDataURL
        HTMLCanvasElement.prototype.toDataURL = function(type, ...args) {
            let context = null;
            let originalData = null;
            const w = this.width;
            const h = this.height;

            try {
                // Only attempt if dimensions are valid
                if (w > 0 && h > 0) {
                    context = this.getContext('2d');
                    if (context) {
                        // Get clean data using original function
                        originalData = originalGetImageData.call(context, 0, 0, w, h);

                        // Create a copy for noise to avoid modifying strict originalData if dependent
                        const copy = new ImageData(new Uint8ClampedArray(originalData.data), w, h);
                        const noisyData = addNoise(copy);

                        // Put noisy data
                        context.putImageData(noisyData, 0, 0);
                    }
                }
            } catch (e) {
                // Ignore errors (e.g. WebGL context or tainted canvas)
            }

            // Call original toDataURL (which reads the current noisy canvas)
            const result = originalToDataURL.call(this, type, ...args);

            // Restore original data to maintain consistency for other readers and visual state
            if (context && originalData) {
                try {
                    context.putImageData(originalData, 0, 0);
                } catch(e) {}
            }

            return result;
        };

        // Override toBlob
        HTMLCanvasElement.prototype.toBlob = function(callback, type, ...args) {
            let context = null;
            let originalData = null;
            const w = this.width;
            const h = this.height;

            try {
                if (w > 0 && h > 0) {
                    context = this.getContext('2d');
                    if (context) {
                        originalData = originalGetImageData.call(context, 0, 0, w, h);
                        const copy = new ImageData(new Uint8ClampedArray(originalData.data), w, h);
                        const noisyData = addNoise(copy);
                        context.putImageData(noisyData, 0, 0);
                    }
                }
            } catch (e) {}

            // We need to intercept the callback to restore data?
            // Actually, toBlob is async. We should probably wait?
            // But standard toBlob implementation might read immediately or scheduled.
            // Safe bet used by other spoofers: relying on synchronous read before callback.
            // If strictly async read, we might fail to restore in time or restore too early.
            // However, most implementations read synchronously for the blob generation task.

            // Let's call original, then restore immediately.
            // If the buffer is read later, this might be an issue.
            // But blocking is bad.

            const result = originalToBlob.call(this, (blob) => {
                // Restore logic here? No, restore immediately after call if possible.
                if (callback) callback(blob);
            }, type, ...args);

            // Restore immediately
            if (context && originalData) {
                try {
                    context.putImageData(originalData, 0, 0);
                } catch(e) {}
            }

            return result;
        };
    }

    // ========================================
    // Audio Fingerprint Spoofing
    // ========================================
    if (fp.audio && fp.audio.enabled && fp.audio.mode === 'noise') {
        const audioNoise = fp.audio.noise || 0.0001;

        if (typeof AudioContext !== 'undefined') {
            const OriginalAudioContext = AudioContext;

            window.AudioContext = function(...args) {
                const context = new OriginalAudioContext(...args);

                // Override createAnalyser
                const originalCreateAnalyser = context.createAnalyser.bind(context);
                context.createAnalyser = function() {
                    const analyser = originalCreateAnalyser();

                    const originalGetFloatFrequencyData = analyser.getFloatFrequencyData.bind(analyser);
                    analyser.getFloatFrequencyData = function(array) {
                        originalGetFloatFrequencyData(array);
                        for (let i = 0; i < array.length; i++) {
                            array[i] += (stableNoiseUnit('audio-float:' + i) - 0.5) * audioNoise;
                        }
                    };

                    const originalGetByteFrequencyData = analyser.getByteFrequencyData.bind(analyser);
                    analyser.getByteFrequencyData = function(array) {
                        originalGetByteFrequencyData(array);
                        for (let i = 0; i < array.length; i++) {
                            array[i] = Math.max(0, Math.min(255, array[i] + Math.floor((stableNoiseUnit('audio-byte:' + i) - 0.5) * 2)));
                        }
                    };

                    return analyser;
                };

                // Override createOscillator for consistent output
                const originalCreateOscillator = context.createOscillator.bind(context);
                context.createOscillator = function() {
                    const oscillator = originalCreateOscillator();
                    oscillator.frequency.value += (stableNoiseUnit('audio-oscillator') - 0.5) * 0.01;
                    return oscillator;
                };

                return context;
            };
            window.AudioContext.prototype = OriginalAudioContext.prototype;
        }
    }

    // ========================================
    // WebRTC Protection
    // ========================================
    if (fp.webrtc) {
        if (fp.webrtc.mode === 'disable') {
            // Disable WebRTC peer connections (but keep navigator.mediaDevices
            // intact — video players depend on it for capability checks)
            const rtcProps = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection'];
            rtcProps.forEach(prop => {
                try {
                    Object.defineProperty(window, prop, { value: undefined, writable: false, configurable: false });
                } catch (e) {}
            });

            // Only strip getUserMedia so pages can't access camera/mic,
            // but leave enumerateDevices / getDisplayMedia / other helpers alive.
            try {
                if (navigator.mediaDevices) {
                    navigator.mediaDevices.getUserMedia = async function() {
                        throw new DOMException('Requested device not found', 'NotFoundError');
                    };
                }
            } catch (e) {}
        } else if (fp.webrtc.mode === 'fake' && window.RTCPeerConnection) {
            // Spoof IP addresses
            const OriginalRTCPeerConnection = window.RTCPeerConnection;
            window.RTCPeerConnection = function(config, ...args) {
                const pc = new OriginalRTCPeerConnection(config, ...args);

                const originalAddIceCandidate = pc.addIceCandidate.bind(pc);
                pc.addIceCandidate = function(candidate) {
                    if (candidate && candidate.candidate) {
                        // Replace IP addresses in candidate
                        arguments[0] = new RTCIceCandidate({
                            ...candidate,
                            candidate: candidate.candidate.replace(
                                /([0-9]{1,3}(\\.[0-9]{1,3}){3})/g,
                                fp.webrtc.publicIp || '0.0.0.0'
                            )
                        });
                    }
                    return originalAddIceCandidate.apply(this, arguments);
                };

                return pc;
            };
            window.RTCPeerConnection.prototype = OriginalRTCPeerConnection.prototype;
        }
    }

    // ========================================
    // Geolocation Spoofing
    // ========================================
    if (fp.geolocation && fp.geolocation.enabled) {
        if (fp.geolocation.mode === 'custom') {
            const spoofedPosition = {
                coords: {
                    latitude: fp.geolocation.latitude,
                    longitude: fp.geolocation.longitude,
                    accuracy: fp.geolocation.accuracy || 20,
                    altitude: null,
                    altitudeAccuracy: null,
                    heading: null,
                    speed: null
                },
                timestamp: Date.now()
            };

            try {
                navigator.geolocation.getCurrentPosition = function(success, error, options) {
                    setTimeout(() => success(spoofedPosition), 100);
                };

                navigator.geolocation.watchPosition = function(success, error, options) {
                    const id = Math.floor(stableNoiseUnit('geo-watch') * 10000);
                    setTimeout(() => success(spoofedPosition), 100);
                    return id;
                };
            } catch (e) {}
        } else if (fp.geolocation.mode === 'block') {
            try {
                navigator.geolocation.getCurrentPosition = function(success, error) {
                    if (error) error({ code: 1, message: 'User denied Geolocation' });
                };
                navigator.geolocation.watchPosition = function(success, error) {
                    if (error) error({ code: 1, message: 'User denied Geolocation' });
                    return 0;
                };
            } catch (e) {}
        }
    }

    // ========================================
    // ClientRects Noise (Prevents fingerprinting via element sizing)
    // ========================================
    if (fp.clientRects && fp.clientRects.noise) {
        const noise = fp.clientRects.noise;

        const addRectNoise = (rect) => {
            const key = [
                Math.round(rect.x * 100),
                Math.round(rect.y * 100),
                Math.round(rect.width * 100),
                Math.round(rect.height * 100)
            ].join(':');
            const n = noise * (stableNoiseUnit('rect:' + key) - 0.5);
            return {
                x: rect.x + n,
                y: rect.y + n,
                width: rect.width + n,
                height: rect.height + n,
                top: rect.top + n,
                right: rect.right + n,
                bottom: rect.bottom + n,
                left: rect.left + n
            };
        };

        const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
        Element.prototype.getBoundingClientRect = function() {
            const rect = originalGetBoundingClientRect.call(this);
            return addRectNoise(rect);
        };
    }

    // ========================================
    // Plugin Spoofing
    // ========================================
    // IMPORTANT: navigator.plugins must return the same object reference
    // on every access (real Chrome behaviour). Returning a new array each
    // time is a well-known detection vector:
    //   navigator.plugins === navigator.plugins  // must be true
    // We also inherit PluginArray.prototype so instanceof checks pass.
    if (fp.plugins) {
        const _mockPluginData = fp.plugins;

        const _buildPluginsObject = () => {
            try {
                // Grab the real PluginArray prototype before we shadow anything
                const _realProto = Object.getPrototypeOf(navigator.plugins);
                const _container = Object.create(_realProto);

                _mockPluginData.forEach((p, i) => {
                    // Build a minimal Plugin-like object
                    const _plug = Object.create(
                        navigator.plugins.length > 0
                            ? Object.getPrototypeOf(navigator.plugins[0])
                            : Object.prototype
                    );
                    Object.defineProperties(_plug, {
                        name:        { get: () => p.name,        configurable: true, enumerable: true },
                        description: { get: () => p.description, configurable: true, enumerable: true },
                        filename:    { get: () => p.filename,    configurable: true, enumerable: true },
                        length:      { get: () => 0,             configurable: true, enumerable: true }
                    });
                    _plug.item = () => null;
                    _plug.namedItem = () => null;
                    Object.defineProperty(_container, i, { get: () => _plug, configurable: true, enumerable: true });
                });

                Object.defineProperty(_container, 'length', { get: () => _mockPluginData.length, configurable: true });
                _container.item      = (i) => _container[i] || null;
                _container.namedItem = (name) => { for(let i=0;i<_mockPluginData.length;i++){ if(_container[i].name===name) return _container[i]; } return null; };
                _container.refresh   = () => {};
                _container[Symbol.iterator] = function*() { for(let i=0;i<this.length;i++) yield this[i]; };
                return _container;
            } catch(e) {
                // Fallback: plain array with consistent reference
                const arr = _mockPluginData.map(p => ({
                    name: p.name, filename: p.filename, description: p.description,
                    length: 0, item: () => null, namedItem: () => null
                }));
                arr.item      = (i) => arr[i];
                arr.namedItem = (name) => arr.find(p => p.name === name) || null;
                arr.refresh   = () => {};
                return arr;
            }
        };

        // Build ONCE and cache — same reference on every read
        const _stablePlugins = _buildPluginsObject();

        try {
            Object.defineProperty(Navigator.prototype, 'plugins', {
                get: () => _stablePlugins,
                configurable: true,
                enumerable: true
            });
        } catch(e) {}

        // MimeTypes: return an empty MimeTypeArray-like object consistent with plugins
        try {
            const _realMimeProto = Object.getPrototypeOf(navigator.mimeTypes);
            const _fakeMimes = Object.create(_realMimeProto);
            Object.defineProperty(_fakeMimes, 'length', { get: () => 0, configurable: true });
            _fakeMimes.item = () => null;
            _fakeMimes.namedItem = () => null;
            _fakeMimes[Symbol.iterator] = function*() {};
            Object.defineProperty(Navigator.prototype, 'mimeTypes', {
                get: () => _fakeMimes,
                configurable: true,
                enumerable: true
            });
        } catch(e) {}
    }

    // ========================================
    // Media Devices Masking
    // ========================================
    if (fp.mediaDevices && fp.mediaDevices.enabled) {
        if (fp.mediaDevices.mode === 'masked' || fp.mediaDevices.mode === 'block') {
            const videoCount = fp.mediaDevices.videoinput || 0;
            const audioInputCount = fp.mediaDevices.audioinput || 0;
            const audioOutputCount = fp.mediaDevices.audiooutput || 0;

            // Generate fake device list based on counts
            const generateDevices = () => {
                const devices = [];

                for (let i = 0; i < videoCount; i++) {
                    devices.push({
                        deviceId: 'videoinput-' + i,
                        kind: 'videoinput',
                        label: videoCount > 0 ? 'Camera ' + (i + 1) : '',
                        groupId: 'group-video-' + i
                    });
                }

                for (let i = 0; i < audioInputCount; i++) {
                    devices.push({
                        deviceId: 'audioinput-' + i,
                        kind: 'audioinput',
                        label: audioInputCount > 0 ? 'Microphone ' + (i + 1) : '',
                        groupId: 'group-audio-' + i
                    });
                }

                for (let i = 0; i < audioOutputCount; i++) {
                    devices.push({
                        deviceId: 'audiooutput-' + i,
                        kind: 'audiooutput',
                        label: audioOutputCount > 0 ? 'Speaker ' + (i + 1) : '',
                        groupId: 'group-speaker-' + i
                    });
                }

                return devices;
            };

            if (navigator.mediaDevices) {
                // Override enumerateDevices
                try {
                    navigator.mediaDevices.enumerateDevices = async function() {
                        return generateDevices();
                    };
                } catch (e) {}

                // Override getUserMedia if blocking
                if (fp.mediaDevices.mode === 'block' || (videoCount === 0 && audioInputCount === 0)) {
                    try {
                        navigator.mediaDevices.getUserMedia = async function(constraints) {
                            throw new DOMException('Requested device not found', 'NotFoundError');
                        };
                    } catch (e) {}
                }

                // Override getDisplayMedia if needed
                if (fp.mediaDevices.mode === 'block') {
                    try {
                        navigator.mediaDevices.getDisplayMedia = async function(constraints) {
                            throw new DOMException('Permission denied', 'NotAllowedError');
                        };
                    } catch (e) {}
                }
            }
        }
    }

    // ========================================
    // WebGL Image Spoofing (readPixels noise)
    // ========================================
    if (fp.webgl && fp.webgl.imageNoise !== false) {
        const webglImageNoise = fp.webgl.imageNoise || 0.02;
        const webglSeed = stableNoiseUnit('webgl-seed') * 10000;

        const addWebGLNoise = (ctx) => {
            if (ctx.__hbrowserWebGLImageSpoofed) return;
            const originalReadPixels = ctx.readPixels.bind(ctx);
            try {
                Object.defineProperty(ctx, '__hbrowserWebGLImageSpoofed', { value: true });
            } catch (e) {}
            ctx.readPixels = function(x, y, width, height, format, type, pixels) {
                originalReadPixels(x, y, width, height, format, type, pixels);

                // Add subtle noise to pixel data
                if (pixels && pixels.length) {
                    for (let i = 0; i < pixels.length; i += 4) {
                        const noise = (Math.sin(i + webglSeed) * 0.5 + 0.5) * webglImageNoise;
                        if (stableNoiseUnit('webgl-pixel:' + i) < 0.1) { // Only modify 10% of pixels
                            pixels[i] = Math.max(0, Math.min(255, pixels[i] + Math.floor(noise * 2 - 1)));
                            pixels[i+1] = Math.max(0, Math.min(255, pixels[i+1] + Math.floor(noise * 2 - 1)));
                            pixels[i+2] = Math.max(0, Math.min(255, pixels[i+2] + Math.floor(noise * 2 - 1)));
                        }
                    }
                }
            };
        };

        // Hook into existing WebGL context creation
        const originalGetContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            const ctx = originalGetContext.call(this, type, ...args);
            if (ctx && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
                addWebGLNoise(ctx);
            }
            return ctx;
        };
    }

    // ========================================
    // Fonts Enumeration Spoofing
    // ========================================
    if (fp.fonts && Array.isArray(fp.fonts)) {
        // Block font enumeration via document.fonts
        if (document.fonts && document.fonts.check) {
            const allowedFonts = new Set(fp.fonts.map(f => f.toLowerCase()));

            const originalCheck = document.fonts.check.bind(document.fonts);
            document.fonts.check = function(font, text) {
                // Extract font family from font string (e.g., "12px Arial" -> "arial")
                const fontMatch = font.match(/['"]*([^'"]+)['"]*$/i);
                if (fontMatch) {
                    const fontFamily = fontMatch[1].toLowerCase().trim();
                    if (!allowedFonts.has(fontFamily)) {
                        return false; // Report font as not available
                    }
                }
                return originalCheck(font, text);
            };
        }
    }

})();
        `;
  }
}

module.exports = FingerprintManager;
