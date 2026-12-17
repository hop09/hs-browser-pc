const puppeteer = require("puppeteer-core");
const fs = require("fs").promises;
const fsSync = require("fs");
const path = require("path");
const crypto = require("crypto");
const EventEmitter = require("events");
const { spawn } = require("child_process");
const {
  getBrowserDataPath,
  getExtensionsPath,
  getIxEnginePath,
} = require("../utils/paths");
const FingerprintManager = require("./fingerprint");
const ProxyForwarder = require("../utils/proxy-forwarder");
const { buildLaunchPlan } = require("./ix-launch-plan");
const { ensureProfileIcon } = require("./profile-icon");
const RuntimePortRegistry = require("./runtime-ports");

class BrowserLauncher extends EventEmitter {
  constructor(chromiumManager, profileManager, syncManager = null, runtimePorts = null) {
    super();
    this.chromiumManager = chromiumManager;
    this.profileManager = profileManager;
    this.syncManager = syncManager;
    this.runtimePorts = runtimePorts || new RuntimePortRegistry();
    this.runningBrowsers = new Map(); // profileId -> browser instance
    this.fingerprintManager = new FingerprintManager();
    this.proxyForwarder = new ProxyForwarder();
    this.cookieSyncIntervals = new Map(); // profileId -> intervalId
    this.closingProfiles = new Set(); // Track profiles being closed programmatically
  }

  /**
   * Launch browser with profile settings
   */
  async launch(profileId) {
    if (this.isRunning(profileId)) {
      throw new Error("Browser is already running for this profile");
    }

    this.emit("status", {
      profileId,
      status: "loading",
      message: "Opening profile...",
      duration: 8000,
    });

    // Get profile data
    const profile = await this.profileManager.getProfile(profileId);
    if (!profile) {
      throw new Error("Profile not found");
    }

    let executablePath = this.getIxExecutablePath();
    if (!executablePath) {
      if (this.chromiumManager?.ensureInstalled) {
        this.emit("status", {
          profileId,
          status: "loading",
          message: "Downloading browser engine...",
          duration: 8000,
        });
        await this.chromiumManager.ensureInstalled();
        executablePath = this.getIxExecutablePath();
      }

      if (!executablePath) {
        throw new Error("ix browser engine not found after automatic setup");
      }
    }

    // Prepare browser data directory
    const userDataDir = getBrowserDataPath(profileId);
    const proxy = profile.proxy || {};
    const usesAuthenticatedSocksProxy =
      proxy.enabled === true &&
      (proxy.type === "socks5" || proxy.type === "socks4") &&
      proxy.username &&
      proxy.password;

    // Cloud Sync: Download latest data before launch
    if (this.syncManager) {
      try {
        this.emit("status", {
          profileId,
          status: "loading",
          message: "Downloading profile data...",
          duration: 8000,
        });
        await this.syncManager.downloadProfile(profileId, userDataDir);
      } catch (e) {
      }
    }

    if (usesAuthenticatedSocksProxy) {
      await this.prepareAuthenticatedSocksProfileState(userDataDir);
    }

    // Apply storage privacy choices before Chromium reads the profile.
    await this.applyStoragePreferences(userDataDir, profile);

    // Setup profile-specific bookmarks
    await this.setupProfileBookmarks(userDataDir, profile);

    // Setup profile preferences (Name, etc.)
    await this.setupProfilePreferences(userDataDir, profile);

    const launchEnv = {
      ...process.env,
      TZ: profile.fingerprint?.timezone || process.env.TZ || "",
    };
    if (!this.isGoogleServicesEnabled(profile)) {
      launchEnv.GOOGLE_API_KEY = "no";
      launchEnv.GOOGLE_DEFAULT_CLIENT_ID = "no";
      launchEnv.GOOGLE_DEFAULT_CLIENT_SECRET = "no";
    }

    const args = this.buildLaunchArgs(profile);

    // Add proxy if configured
    if (
      profile.proxy &&
      profile.proxy.enabled === true &&
      profile.proxy.type &&
      profile.proxy.type !== "none"
    ) {
      const isSocksWithAuth =
        (proxy.type === "socks5" || proxy.type === "socks4") &&
        proxy.username &&
        proxy.password;

      if (isSocksWithAuth) {
        // SOCKS with authentication - use local proxy forwarder
        const localPort = await this.proxyForwarder.startForwarder(
          profileId,
          proxy,
        );
        args.push(`--proxy-server=http://127.0.0.1:${localPort}`);
      } else {
        // Direct proxy (no auth or HTTP with auth)
        args.push(`--proxy-server=${this.buildProxyString(proxy)}`);
      }
    }

    const urls = this.getLaunchUrls(profile);
    const ixFingerprint = await this.buildIxFingerprint(profile);
    if (usesAuthenticatedSocksProxy) {
      ixFingerprint.proxy = {};
    }
    const plan = await buildLaunchPlan({
      chrome: executablePath,
      profileId,
      profileDir: userDataDir,
      fingerprint: ixFingerprint,
      baseArgs: args,
      urls,
      remoteDebuggingPort: "auto",
    });

    const child = spawn(plan.chrome, plan.args, {
      cwd: path.dirname(plan.chrome),
      env: launchEnv,
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: false,
      detached: false,
    });

    const runtime = this.createRuntime(profileId, child, null, plan);
    this.captureBrowserStderr(runtime);
    this.runningBrowsers.set(profileId, runtime);

    child.on("exit", async (code, signal) => {
      await this.handleRuntimeExit(profileId, runtime, code, signal);
    });

    const remoteDebuggingPort = this.getArgValue(plan.args, "remote-debugging-port");
    runtime.port = Number(remoteDebuggingPort) || null;
    runtime.pid = child.pid || null;
    runtime.profileName = profile.name || this.getProfileDisplayLabel(profile);
    runtime.startedAt = new Date().toISOString();

    let page = null;
    try {
      runtime.browser = await this.connectToBrowserOrFailFast(
        runtime,
        remoteDebuggingPort,
      );
      const pages = await runtime.pages();
      page = pages[0] || null;
    } catch (error) {
      if (child.exitCode !== null) {
        this.runningBrowsers.delete(profileId);
        await this.removeRuntimePortSafe(profileId);
        throw error;
      }
      console.warn(
        `[Launcher] DevTools connection unavailable; launch continues without cookie/tab sync: ${error.message}`,
      );
    }

    if (runtime.port && runtime.pid) {
      try {
        await this.runtimePorts.register(profileId, {
          name: runtime.profileName,
          port: runtime.port,
          pid: runtime.pid,
          startedAt: runtime.startedAt,
        });
      } catch (error) {
        console.warn("[Launcher] Failed to register runtime port:", error.message);
      }
    }

    this.emit("status", {
      profileId,
      status: "success",
      message: "Profile opened",
      duration: 2000,
    });
    runtime.startupComplete = true;

    // Stamp lastUsed locally
    try {
      await this.profileManager.updateProfile(profileId, {
        lastUsed: new Date().toISOString(),
      });
    } catch (e) {
      /* non-critical */
    }

    if (runtime.browser && page) {
      const proxy = profile.proxy;
      const isHttpProxyWithAuth =
        proxy &&
        proxy.enabled &&
        proxy.username &&
        (proxy.type === "http" || proxy.type === "https");
      if (isHttpProxyWithAuth) {
        try {
          await page.authenticate({
            username: proxy.username,
            password: proxy.password,
          });
        } catch (error) {
          console.warn("[Launcher] HTTP proxy auth via CDP failed:", error.message);
        }
      }

      this.emit("status", {
        profileId,
        status: "loading",
        message: "Setting cookies...",
        duration: 8000,
      });
      await this.injectCookies(page, profile);

      const syncInterval = setInterval(() => {
        this.syncCookies(profileId, page);
        this.syncSession(profileId, runtime);
      }, 5000);
      this.cookieSyncIntervals.set(profileId, syncInterval);

      runtime.browser.on("targetcreated", () => this.syncSession(profileId, runtime));
      runtime.browser.on("targetdestroyed", () => this.syncSession(profileId, runtime));
      runtime.browser.on("targetchanged", () => this.syncSession(profileId, runtime));
    }

    return runtime;
  }

  getIxExecutablePath() {
    const enginePath = getIxEnginePath("chrome.exe");
    if (fsSync.existsSync(enginePath)) return enginePath;

    if (this.chromiumManager?.getExecutablePathForEngine) {
      const ixPath = this.chromiumManager.getExecutablePathForEngine("ix");
      if (ixPath && fsSync.existsSync(ixPath)) return ixPath;
    }

    const fallback = this.chromiumManager?.getExecutablePath?.();
    return fallback && fsSync.existsSync(fallback) ? fallback : null;
  }

  async buildIxFingerprint(profile) {
    const fp = profile.fingerprint || {};
    const languages =
      Array.isArray(fp.languages) && fp.languages.length > 0
        ? fp.languages
        : fp.language
          ? [fp.language, String(fp.language).split("-")[0]]
          : ["en-US", "en"];
    const language = fp.language || languages[0];
    const acceptLanguage = languages
      .map((lang, index) =>
        index === 0 ? lang : `${lang};q=${Math.max(0.1, 1 - index * 0.1).toFixed(1)}`,
      )
      .join(",");
    const screen = fp.screen || {};
    const hardware = fp.hardware || {};
    const mediaDevices = fp.mediaDevices || {};
    const geolocation = fp.geolocation || {};
    const webrtc = fp.webrtc || {};
    const proxy = profile.proxy || {};
    const cookies = await this.loadCookiesForLaunch(profile);
    const profileLabel = this.getProfileDisplayLabel(profile);
    const customIcon = await this.getProfileIconPath(profile);

    return {
      static: {
        userAgent: fp.userAgent,
        userAgentMetadata: this.fingerprintManager.buildUserAgentMetadata(fp),
        language,
        acceptLanguage,
        languages,
        platform: fp.platform,
        vendor: fp.vendor || "Google Inc.",
        hardwareConcurrency: hardware.cpuCores || hardware.concurrency || 4,
        deviceMemory: hardware.deviceMemory || hardware.memory || 8,
        memory: hardware.memory || hardware.deviceMemory || 8,
        maxTouchPoints: 0,
        screen: {
          width: screen.width || 1366,
          height: screen.height || 768,
          availWidth: screen.availWidth || screen.width || 1366,
          availHeight: screen.availHeight || Math.max(0, (screen.height || 768) - 40),
          colorDepth: screen.colorDepth || 24,
          pixelDepth: screen.pixelDepth || screen.colorDepth || 24,
          deviceScaleFactor: screen.pixelRatio || screen.deviceScaleFactor || 1,
        },
        deviceName: profileLabel,
        productType: "desktop",
        minWindowWidth: 400,
        automationControlled: false,
        persistExtensions: profile.storage?.allowExtensions !== false,
        restoreLastSession: profile.storage?.saveTabs !== false,
        forceSafeBrowsing: false,
        mediaDevices: {
          audioInputs: mediaDevices.audioinput || 0,
          audioOutputs: mediaDevices.audiooutput || 0,
          videoInputs: mediaDevices.videoinput || 0,
          devices: [],
        },
        ttsEngines: [],
      },
      dynamic: {
        timezone: fp.timezone,
        geolocation:
          geolocation.enabled === false
            ? undefined
            : {
                latitude: geolocation.latitude,
                longitude: geolocation.longitude,
                accuracy: geolocation.accuracy || 30,
                permission: geolocation.mode === "block" ? "block" : "allow",
              },
        webrtc: {
          mode: webrtc.mode === "disable" ? "disabled" : webrtc.mode || "proxy",
          publicIp: webrtc.publicIp || proxy.ip || null,
          localIp: webrtc.localIp || webrtc.publicIp || proxy.ip || null,
        },
        blockList: {
          Version: "2",
          Domains: [],
        },
      },
      webgl: {
        vendor: fp.webgl?.vendor,
        renderer: fp.webgl?.renderer,
        supportedExtensions: fp.webgl?.supportedExtensions || [],
        mark: fp.webgl?.metaMode === "off" ? "off" : "default",
        webgpu: fp.webgl?.webgpu,
      },
      noise: {
        canvas: fp.canvas?.enabled === false || fp.canvas?.mode === "off" ? "off" : "noise",
        audio: fp.audio?.enabled === false || fp.audio?.mode === "off" ? "off" : "noise",
        clientRects:
          fp.clientRects?.mode === "off" || fp.clientRects?.noise === 0 ? "off" : "noise",
      },
      privacy: {
        doNotTrack: fp.doNotTrack === "1" || fp.doNotTrack === true,
        cookieNewImpl: true,
        disableSavePassword: profile.storage?.savePasswords === false,
        disablePasswordSavingPrompt: profile.launchFlags?.disablePasswordBubble !== false,
        disableExtensions: profile.storage?.allowExtensions === false,
        disableBackgroundMode: true,
        enableChromeVersion: true,
        hideDebugPanel: profile.launchFlags?.allowDevTools !== true,
        forceProcessExit: false,
        keepBackgroundWindowVisible: false,
        lockExtensionBubble: false,
        enableTranslationAgent: false,
      },
      proxy: {
        user: proxy.enabled ? proxy.username || null : null,
        password: proxy.enabled ? proxy.password || null : null,
      },
      identity: {
        userId: profileLabel,
        mark: profileLabel,
      },
      cookies,
      passwordImport: "",
      passwordExport: "",
      basicConfig: null,
      customIcon,
      window: {
        lockScreenSize: profile.launchFlags?.lockScreenSize === true,
      },
      extended: {
        source: "hbrowser_ix_launcher",
        profileId: profile.id,
        profileName: profileLabel,
      },
      baseArgs: [],
      args: [],
      flags: [],
    };
  }

  getProfileDisplayLabel(profile) {
    const name = String(profile?.name || "").trim();
    if (name) return name;
    return "Profile";
  }

  async getProfileIconPath(profile) {
    if (profile.customIcon) return profile.customIcon;

    try {
      return await ensureProfileIcon(profile);
    } catch (error) {
      console.warn("[Launcher] Failed to generate profile icon:", error.message);
      return null;
    }
  }

  async prepareAuthenticatedSocksProfileState(userDataDir) {
    const defaultDir = path.join(userDataDir, "Default");

    try {
      await fs.access(defaultDir);
    } catch {
      return;
    }

    const backupDir = path.join(
      userDataDir,
      `.proxy-launch-backup-${Date.now()}`,
    );
    const keepFiles = [
      ["Default", "cookies.json"],
      ["Default", "Bookmarks"],
      ["Default", "Bookmarks.bak"],
      ["Default", "Network", "Cookies"],
      ["Default", "Network", "Cookies-journal"],
      ["Default", "Network", "Cookies-wal"],
      ["Default", "Network", "Cookies-shm"],
    ];

    try {
      await fs.mkdir(backupDir, { recursive: true });

      for (const parts of keepFiles) {
        const source = path.join(userDataDir, ...parts);
        const target = path.join(backupDir, parts.join("__"));
        try {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.cp(source, target, { recursive: true });
        } catch {}
      }

      await fs.rm(defaultDir, { recursive: true, force: true });
      await fs.rm(path.join(userDataDir, "Local State"), { force: true });

      await fs.mkdir(defaultDir, { recursive: true });
      for (const parts of keepFiles) {
        const source = path.join(backupDir, parts.join("__"));
        const target = path.join(userDataDir, ...parts);
        try {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.cp(source, target, { recursive: true, force: true });
        } catch {}
      }

    } catch (error) {
      console.warn(
        "[Launcher] Authenticated SOCKS profile repair skipped:",
        error.message,
      );
    } finally {
      await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async loadCookiesForLaunch(profile) {
    const userDataDir = getBrowserDataPath(profile.id);
    const cookiesPath = path.join(userDataDir, "Default", "cookies.json");
    try {
      const data = await fs.readFile(cookiesPath, "utf8");
      const cookies = JSON.parse(data);
      return Array.isArray(cookies) ? cookies : [];
    } catch (error) {
      return Array.isArray(profile.cookies) ? profile.cookies : [];
    }
  }

  getLaunchUrls(profile) {
    const startUrl = this.normalizeStartUrl(profile.startUrl, "https://www.google.com");
    if (profile.launchFlags?.appMode) return [];

    const saveTabs = profile.storage?.saveTabs !== false;
    const tabs =
      saveTabs && Array.isArray(profile.lastSession?.tabs)
        ? profile.lastSession.tabs
            .map((url) => this.normalizeStartUrl(url, null))
            .filter((url) => this.isRestorableUrl(url))
        : [];

    return tabs.length > 0 ? tabs : [startUrl];
  }

  getArgValue(args, name) {
    const prefix = name.startsWith("--") ? name : `--${name}`;
    const arg = args.find((item) => item.startsWith(`${prefix}=`));
    return arg ? arg.slice(prefix.length + 1) : null;
  }

  captureBrowserStderr(runtime) {
    runtime.stderr = "";
    if (!runtime.child.stderr) return;

    runtime.child.stderr.on("data", (chunk) => {
      runtime.stderr += chunk.toString();
      if (runtime.stderr.length > 8000) {
        runtime.stderr = runtime.stderr.slice(-8000);
      }
    });
  }

  async connectToBrowserOrFailFast(runtime, port) {
    if (!port) return null;

    if (runtime.child.exitCode !== null) {
      const stderr = (runtime.stderr || "").trim();
      throw new Error(
        [
          `Browser exited during startup with code=${runtime.child.exitCode}`,
          stderr ? `Chrome stderr:\n${stderr}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }

    const earlyExit = new Promise((resolve) => {
      runtime.child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    const connected = this.connectToBrowser(port).then((browser) => ({ browser }));
    const result = await Promise.race([connected, earlyExit]);

    if (result && Object.prototype.hasOwnProperty.call(result, "browser")) {
      return result.browser;
    }

    const stderr = (runtime.stderr || "").trim();
    const details = [
      `Browser exited during startup with code=${result.code} signal=${result.signal || ""}`,
      stderr ? `Chrome stderr:\n${stderr}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    throw new Error(details);
  }

  async connectToBrowser(port) {
    if (!port) throw new Error("remote debugging port was not assigned");
    const endpoint = `http://127.0.0.1:${port}`;
    const started = Date.now();
    let lastError;

    while (Date.now() - started < 12000) {
      try {
        return await puppeteer.connect({
          browserURL: endpoint,
          defaultViewport: null,
        });
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }

    throw lastError || new Error(`unable to connect to ${endpoint}`);
  }

  createRuntime(profileId, child, browser, plan) {
    return {
      profileId,
      child,
      browser,
      plan,
      stderr: "",
      startupComplete: false,
      isConnected() {
        return child.exitCode === null;
      },
      async pages() {
        if (!this.browser || !this.browser.isConnected()) return [];
        return await this.browser.pages();
      },
      async close() {
        if (this.browser && this.browser.isConnected()) {
          await this.browser.close();
          return;
        }
        if (child.exitCode === null) {
          child.kill();
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 3000);
            child.once("exit", () => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      },
    };
  }

  async removeRuntimePortSafe(profileId) {
    try {
      await this.runtimePorts?.remove(profileId);
    } catch (error) {
      console.warn("[Launcher] Failed to remove runtime port:", error.message);
    }
  }

  async handleRuntimeExit(profileId, runtime, code, signal) {
    if (this.runningBrowsers.get(profileId) !== runtime) return;
    if (this.closingProfiles.has(profileId)) return;

    if (!runtime.startupComplete) {
      if (this.cookieSyncIntervals.has(profileId)) {
        clearInterval(this.cookieSyncIntervals.get(profileId));
        this.cookieSyncIntervals.delete(profileId);
      }

      try {
        await this.proxyForwarder.stopForwarder(profileId);
      } catch (e) {
      }

      this.runningBrowsers.delete(profileId);
      await this.removeRuntimePortSafe(profileId);
      const stderr = (runtime.stderr || "").trim();
      this.emit("status", {
        profileId,
        status: "error",
        message: stderr ? `Browser startup failed: ${stderr.split(/\r?\n/)[0]}` : "Browser startup failed",
        duration: 5000,
      });
      return;
    }

    this.emit("status", {
      profileId,
      status: "loading",
      message: "Syncing data...",
      duration: 8000,
    });

    if (this.cookieSyncIntervals.has(profileId)) {
      clearInterval(this.cookieSyncIntervals.get(profileId));
      this.cookieSyncIntervals.delete(profileId);
    }

    try {
      await this.proxyForwarder.stopForwarder(profileId);
    } catch (e) {
    }

    this.runningBrowsers.delete(profileId);
    await this.removeRuntimePortSafe(profileId);

    await new Promise((resolve) => setTimeout(resolve, 500));

    const userDataDir = getBrowserDataPath(profileId);
    const profile = await this.profileManager.getProfile(profileId);
    if (profile) {
      await this.cleanupDisabledStorage(userDataDir, profile);
    }

    if (this.syncManager && profile) {
      try {
        await this.syncManager.syncProfileMetadata(profile);
        await this.syncManager.uploadProfile(profileId, userDataDir, profile);
        this.emit("status", {
          profileId,
          status: "success",
          message: "Profile synced and closed",
          duration: 3000,
        });
        return;
      } catch (e) {
      }
    }

    this.emit("status", {
      profileId,
      status: "success",
      message: "Profile closed",
      duration: 2000,
    });
  }

  /**
   * Build command line arguments for Chromium
   */
  buildLaunchArgs(profile) {
    const fingerprint = profile.fingerprint || {};
    const flags = profile.launchFlags || {};
    const startUrl = this.normalizeStartUrl(
      profile.startUrl,
      "https://www.google.com",
    );
    const allowExtensions = profile.storage?.allowExtensions !== false;

    const args = [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-automation",
      "--no-pings",
      "--disable-hang-monitor",
      "--bookmark-bar-ntp=1", // Show bookmarks bar

      // ---- Reduce fingerprint / telemetry surface ----
      "--metrics-recording-only",
      "--disable-domain-reliability",
      "--no-service-autorun",
      "--password-store=basic",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-ipc-flooding-protection",
      "--disable-features=TranslateUI,BlinkGenPropertyTrees",

      // ---- Video / Media playback ----
      "--autoplay-policy=no-user-gesture-required",
      "--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies",
      "--enable-accelerated-video-decode",
      "--enable-gpu-rasterization",
    ];

    // ---- User-togglable launch flags ----
    if (flags.appMode && startUrl) {
      args.push(`--app=${startUrl}`);
    }
    if (flags.disableNotifications !== false) {
      args.push("--disable-notifications");
    }
    if (flags.disableInfobars !== false) {
      args.push("--disable-infobars");
    }
    if (flags.disablePopupBlocking !== false) {
      args.push("--disable-popup-blocking");
    }
    if (flags.disablePasswordBubble !== false) {
      args.push("--disable-save-password-bubble");
    }
    if (flags.muteAudio) {
      args.push("--mute-audio");
    }
    if (flags.hideCrashRestore !== false) {
      args.push("--hide-crash-restore-bubble");
    }
    if (profile.storage?.browserPlugins === false) {
      args.push("--disable-plugins");
      args.push("--disable-plugins-discovery");
    }

    // Language
    if (fingerprint.languages && fingerprint.languages.length > 0) {
      args.push(`--lang=${fingerprint.languages[0]}`);
      args.push(`--accept-lang=${fingerprint.languages.join(",")}`);
    } else if (fingerprint.language) {
      args.push(`--lang=${fingerprint.language}`);
      args.push(`--accept-lang=${fingerprint.language}`);
    }

    // Timezone is handled via script injection

    // WebRTC
    if (fingerprint.webrtc && fingerprint.webrtc.mode === "disable") {
      args.push("--disable-webrtc");
      args.push("--force-webrtc-ip-handling-policy=disable_non_proxied_udp");
      args.push("--webrtc-ip-handling-policy=disable_non_proxied_udp");
    }

    // Geolocation
    if (fingerprint.geolocation && fingerprint.geolocation.enabled) {
      args.push("--enable-features=Geolocation");
    } else {
      args.push("--disable-geolocation");
    }

    // Fingerprint spoofing is handled by ix protected launch config.
    // The deprecated built-in extension is not needed for this path.

    const validPaths = this.collectEnabledExtensionPaths(profile);

    if (!allowExtensions) {
      args.push("--disable-extensions");
    }

    if (validPaths.length > 0) {
      const extArg = `--load-extension=${validPaths.join(",")}`;
      args.push(extArg);
      this.addCommaSwitchValue(args, "disable-features", "ExtensionsToolbarMenu");
    }

    return args;
  }

  addCommaSwitchValue(args, name, value) {
    const prefix = `--${name}=`;
    const values = [];
    const kept = [];

    for (const arg of args) {
      if (arg.startsWith(prefix)) {
        values.push(
          ...arg
            .slice(prefix.length)
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        );
      } else {
        kept.push(arg);
      }
    }

    values.push(value);
    args.length = 0;
    args.push(...kept, `${prefix}${Array.from(new Set(values)).join(",")}`);
  }

  collectEnabledExtensionPaths(profile) {
    if (profile.storage?.allowExtensions === false) return [];

    const validPaths = [];
    const seen = new Set();
    const addPath = (extPath) => {
      if (!extPath || typeof extPath !== "string") return;
      const absolutePath = path.resolve(extPath);
      const key = absolutePath.toLowerCase();
      if (seen.has(key)) return;
      const manifestPath = path.join(absolutePath, "manifest.json");
      if (fsSync.existsSync(manifestPath)) {
        seen.add(key);
        validPaths.push(absolutePath);
      }
    };

    const defaultExts = profile.defaultExtensions || {};
    const builtInDir = getExtensionsPath();
    const builtInEntries = fsSync.existsSync(builtInDir)
      ? fsSync.readdirSync(builtInDir, { withFileTypes: true })
      : [];

    for (const entry of builtInEntries) {
      if (!entry.isDirectory()) continue;
      const extId = entry.name;
      if (extId === "fingerprint-spoofer") continue;
      if (defaultExts[extId] === false) continue;
      addPath(path.join(builtInDir, extId));
    }

    for (const ext of profile.extensions || []) {
      if (ext?.enabled !== false) addPath(ext.path);
    }

    return validPaths;
  }

  extensionIdFromPath(extPath) {
    try {
      const manifestPath = path.join(extPath, "manifest.json");
      const manifest = JSON.parse(fsSync.readFileSync(manifestPath, "utf8"));
      const source = manifest.key
        ? Buffer.from(manifest.key, "base64")
        : Buffer.from(path.resolve(extPath), "utf8");
      const hash = crypto.createHash("sha256").update(source).digest();
      return Array.from(hash.subarray(0, 16))
        .map((byte) =>
          byte
            .toString(16)
            .padStart(2, "0")
            .split("")
            .map((hex) => String.fromCharCode("a".charCodeAt(0) + Number.parseInt(hex, 16)))
            .join(""),
        )
        .join("");
    } catch {
      return null;
    }
  }

  normalizeStartUrl(url, fallback = "https://www.google.com") {
    const trimmed = String(url || "").trim();
    if (!trimmed) return fallback;
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  }

  isRestorableUrl(url) {
    const normalized = String(url || "").trim();
    return /^(https?|file):\/\//i.test(normalized);
  }

  isGoogleServicesEnabled(profile) {
    return (
      profile.storage?.enableGoogleServices === true ||
      profile.storage?.googleServices === true
    );
  }

  collectRestorableUrls(pages) {
    return pages
      .map((p) =>
        this.normalizeStartUrl(typeof p.url === "function" ? p.url() : p, null),
      )
      .filter((url) => this.isRestorableUrl(url));
  }

  async saveSessionSnapshot(
    profileId,
    browser,
    { force = false, syncMetadata = false } = {},
  ) {
    const profile = await this.profileManager.getProfile(profileId);
    if (!profile) return null;

    if (profile.storage?.saveTabs === false) {
      if (force || profile.lastSession !== null) {
        const updated = await this.profileManager.updateProfile(profileId, {
          lastSession: null,
        });
        if (syncMetadata && this.syncManager)
          await this.syncManager.syncProfileMetadata(updated);
        return updated;
      }
      return profile;
    }

    const pages = await browser.pages();
    const urls = this.collectRestorableUrls(pages);
    const existingTabs = profile.lastSession?.tabs || [];
    const changed =
      force || JSON.stringify(existingTabs) !== JSON.stringify(urls);
    if (!changed) return profile;

    const updated = await this.profileManager.updateProfile(profileId, {
      lastSession: {
        tabs: urls,
        savedAt: new Date().toISOString(),
      },
    });
    if (syncMetadata && this.syncManager)
      await this.syncManager.syncProfileMetadata(updated);
    return updated;
  }

  async applyStoragePreferences(userDataDir, profile) {
    await this.cleanupDisabledStorage(userDataDir, profile);
  }

  async cleanupDisabledStorage(userDataDir, profile) {
    const defaultDir = path.join(userDataDir, "Default");
    const storage = profile.storage || {};

    const historyFiles = [
      "History",
      "History-journal",
      "History Provider Cache",
      "History Provider Cache-journal",
      "Visited Links",
      "Top Sites",
      "Top Sites-journal",
      "Shortcuts",
      "Shortcuts-journal",
      "Favicons",
      "Favicons-journal",
      "Network Action Predictor",
      "Network Action Predictor-journal",
    ];
    const bookmarkFiles = ["Bookmarks", "Bookmarks.bak"];
    const passwordFiles = [
      "Login Data",
      "Login Data-journal",
      "Login Data For Account",
      "Login Data For Account-journal",
    ];

    if (storage.saveHistory === false)
      await this.removeDefaultProfileItems(defaultDir, historyFiles);
    if (storage.saveBookmarks === false)
      await this.removeDefaultProfileItems(defaultDir, bookmarkFiles);
    if (storage.savePasswords === false)
      await this.removeDefaultProfileItems(defaultDir, passwordFiles);
  }

  async removeDefaultProfileItems(defaultDir, items) {
    await Promise.all(
      items.map((item) =>
        fs
          .rm(path.join(defaultDir, item), { recursive: true, force: true })
          .catch(() => {}),
      ),
    );
  }

  /**
   * Build proxy string from proxy config
   * Note: Chromium's --proxy-server doesn't support embedded auth for SOCKS
   * For SOCKS with auth, a local proxy forwarder would be needed
   */
  buildProxyString(proxy) {
    let protocol = proxy.type || "http";

    // Chromium expects simple proxy format: protocol://host:port
    // Authentication is NOT supported in the URL for --proxy-server
    // For HTTP proxies, auth is handled via page.authenticate()
    // For SOCKS proxies, auth would require a local proxy forwarder

    return `${protocol}://${proxy.host}:${proxy.port}`;
  }

  /**
   * Setup bookmarks for profile (uses profile-specific bookmarks or defaults)
   */
  async setupProfileBookmarks(userDataDir, profile) {
    const fs = require("fs");
    const defaultPath = path.join(userDataDir, "Default");
    const bookmarksPath = path.join(defaultPath, "Bookmarks");
    const prefsPath = path.join(defaultPath, "Preferences");

    // Ensure Default folder exists
    if (!fs.existsSync(defaultPath)) {
      fs.mkdirSync(defaultPath, { recursive: true });
    }

    if (profile.storage?.saveBookmarks === false) {
      try {
        if (fs.existsSync(bookmarksPath))
          fs.rmSync(bookmarksPath, { force: true });
        const backupPath = path.join(defaultPath, "Bookmarks.bak");
        if (fs.existsSync(backupPath)) fs.rmSync(backupPath, { force: true });
        let prefs = {};
        if (fs.existsSync(prefsPath)) {
          prefs = JSON.parse(fs.readFileSync(prefsPath, "utf-8"));
        }
        prefs.bookmark_bar = prefs.bookmark_bar || {};
        prefs.bookmark_bar.show_on_all_tabs = false;
        fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2));
    } catch (e) {
    }
      return;
    }

    // Get bookmarks from profile or use defaults
    const profileBookmarks = Array.isArray(profile.bookmarks)
      ? profile.bookmarks
      : [
          { name: "Google", url: "https://www.google.com/" },
          { name: "YouTube", url: "https://www.youtube.com/" },
          { name: "Gmail", url: "https://mail.google.com/" },
          { name: "Twitter/X", url: "https://x.com/" },
          { name: "Facebook", url: "https://www.facebook.com/" },
          { name: "Instagram", url: "https://www.instagram.com/" },
          { name: "Amazon", url: "https://www.amazon.com/" },
          { name: "Reddit", url: "https://www.reddit.com/" },
        ];

    // Build Chromium bookmarks format
    const chromiumBookmarks = {
      checksum: "",
      roots: {
        bookmark_bar: {
          children: profileBookmarks.map((b) => ({
            name: b.name,
            type: "url",
            url: b.url,
          })),
          name: "Bookmarks bar",
          type: "folder",
        },
        other: { children: [], name: "Other bookmarks", type: "folder" },
        synced: { children: [], name: "Mobile bookmarks", type: "folder" },
      },
      version: 1,
    };

    // Always write bookmarks (to apply profile-specific bookmarks)
    fs.writeFileSync(bookmarksPath, JSON.stringify(chromiumBookmarks, null, 2));

    // Enable bookmarks bar in Preferences
    try {
      let prefs = {};
      if (fs.existsSync(prefsPath)) {
        prefs = JSON.parse(fs.readFileSync(prefsPath, "utf-8"));
      }

      // Set bookmark bar to always show
      prefs.bookmark_bar = prefs.bookmark_bar || {};
      prefs.bookmark_bar.show_on_all_tabs = profileBookmarks.length > 0;

      fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2));
    } catch (e) {
    }
  }

  /**
   * Configure profile preferences (Name, etc.)
   */
  async setupProfilePreferences(userDataDir, profile) {
    try {
      const defaultDir = path.join(userDataDir, "Default");
      await fs.mkdir(defaultDir, { recursive: true });

      const prefsPath = path.join(defaultDir, "Preferences");
      let prefs = {};

      // Read existing preferences
      try {
        const data = await fs.readFile(prefsPath, "utf8");
        prefs = JSON.parse(data);
      } catch (e) {
        // Ignore if file doesn't exist or is invalid
      }

      // Construct Display Name: [Type]|Name
      let proxyType = "Direct";
      if (
        profile.proxy &&
        profile.proxy.enabled &&
        profile.proxy.type &&
        profile.proxy.type !== "none"
      ) {
        // capitalize first letter (e.g. socks5 -> Socks5)
        proxyType =
          profile.proxy.type.charAt(0).toUpperCase() +
          profile.proxy.type.slice(1);

        // Normalize types if needed
        if (proxyType.toLowerCase() === "socks5")
          proxyType = "PSOCK5"; // Commonly known as
        else if (proxyType.toLowerCase() === "http") proxyType = "HTTP";
        else if (proxyType.toLowerCase() === "https") proxyType = "HTTPS";
        else
          proxyType =
            profile.proxy.type.charAt(0).toUpperCase() +
            profile.proxy.type.slice(1);
      }

      // Revert 'PSOCK5' if user just wants 'Socks5'? Screenshot says [Direct].
      // Usually standard types: Direct, HTTP, SOCKS5.
      // Screenshot 2 says "[Direct]|1251".
      // I'll stick to simple capitalization unless it is an acronym.
      if (proxyType.toLowerCase() === "socks5") proxyType = "Socks5";
      else if (proxyType.toLowerCase() === "http") proxyType = "HTTP";
      else if (proxyType.toLowerCase() === "https") proxyType = "HTTPS";

      const displayName = `[${proxyType}]|${profile.name || "Profile"}`;

      if (!prefs.profile) prefs.profile = {};
      prefs.profile.name = displayName;
      prefs.profile.password_manager_enabled =
        profile.storage?.savePasswords !== false;

      // Optional: Disable "Person X" default naming
      prefs.profile.use_gaia_picture = false;
      prefs.credentials_enable_service =
        profile.storage?.savePasswords !== false;

      const googleServicesEnabled = this.isGoogleServicesEnabled(profile);
      prefs.signin = prefs.signin || {};
      prefs.signin.allowed = googleServicesEnabled;
      if (!googleServicesEnabled) {
        prefs.sync = prefs.sync || {};
        prefs.sync.requested = false;
      }

      // FORCE SYSTEM TITLE BAR to show Profile Name
      if (!prefs.browser) prefs.browser = {};
      prefs.browser.custom_chrome_frame = false;

      this.applyPinnedExtensionPreferences(prefs, profile);

      await fs.writeFile(prefsPath, JSON.stringify(prefs, null, 2));

      // -----------------------------------------------------
      // Also update "Local State" (Required for Avatar Button)
      // -----------------------------------------------------
      const localStatePath = path.join(userDataDir, "Local State");
      let localState = {};

      try {
        const lsData = await fs.readFile(localStatePath, "utf8");
        localState = JSON.parse(lsData);
      } catch (e) {
        // Should exist if browser ran once, or we create minimal
      }

      if (!localState.profile) localState.profile = {};
      if (!localState.profile.info_cache) localState.profile.info_cache = {};
      if (!localState.profile.info_cache.Default)
        localState.profile.info_cache.Default = {};

      const cacheEntry = localState.profile.info_cache.Default;
      cacheEntry.name = displayName;
      cacheEntry.is_using_default_name = false;
      // Optionally set avatar index if you want to enforce one
      // cacheEntry.avatar_icon = "chrome://theme/IDR_PROFILE_AVATAR_26";

      await fs.writeFile(localStatePath, JSON.stringify(localState, null, 2));
    } catch (error) {
      console.error("[Launcher] Failed to set profile preferences:", error);
    }
  }

  applyPinnedExtensionPreferences(prefs, profile) {
    const extensionIds = this.collectEnabledExtensionPaths(profile)
      .map((extPath) => this.extensionIdFromPath(extPath))
      .filter(Boolean);

    if (extensionIds.length === 0) return;

    prefs.toolbar = prefs.toolbar || {};
    const existing = Array.isArray(prefs.toolbar.pinned_extension_ids)
      ? prefs.toolbar.pinned_extension_ids
      : [];

    prefs.toolbar.pinned_extension_ids = Array.from(
      new Set([...extensionIds, ...existing]),
    );

    prefs.extensions = prefs.extensions || {};
    const oldPinned = Array.isArray(prefs.extensions.pinned_extensions)
      ? prefs.extensions.pinned_extensions
      : [];
    prefs.extensions.pinned_extensions = Array.from(
      new Set([...extensionIds, ...oldPinned]),
    );
  }

  /**
   * Sync session (open tabs) to profile storage
   */
  async syncSession(profileId, browser) {
    try {
      if (!this.isRunning(profileId)) return;
      await this.saveSessionSnapshot(profileId, browser);
    } catch (error) {
      // Ignore errors
    }
  }

  /**
   * Inject cookies from JSON file (replaces DPAPI encrypted store)
   */
  async injectCookies(page, profile) {
    try {
      const profileId = profile.id;
      const userDataDir = getBrowserDataPath(profileId);
      const cookiesPath = path.join(userDataDir, "Default", "cookies.json");
      let cookies = [];

      try {
        await fs.access(cookiesPath);
        const data = await fs.readFile(cookiesPath, "utf8");
        cookies = JSON.parse(data);
      } catch (e) {
        if (Array.isArray(profile.cookies) && profile.cookies.length > 0) {
          cookies = profile.cookies;
        }
      }

      if (Array.isArray(cookies) && cookies.length > 0) {
        const cdpCookies = cookies
          .map((cookie) => this.normalizeCookieForCdp(cookie, profile))
          .filter(Boolean);
        if (cdpCookies.length === 0) return;

        const client = await page.target().createCDPSession();
        await client.send("Network.setCookies", { cookies: cdpCookies });
        await fs.mkdir(path.dirname(cookiesPath), { recursive: true });
        await fs.writeFile(
          cookiesPath,
          JSON.stringify(cdpCookies, null, 2),
          "utf8",
        );

      }
    } catch (error) {
      console.error("[Launcher] Failed to inject cookies:", error.message);
    }
  }

  normalizeCookieForCdp(cookie, profile) {
    if (!cookie || !cookie.name) return null;

    const normalized = {
      name: String(cookie.name),
      value: cookie.value == null ? "" : String(cookie.value),
      path: cookie.path || "/",
    };

    if (cookie.domain && cookie.domain !== ".")
      normalized.domain = cookie.domain;
    if (cookie.secure !== undefined) normalized.secure = !!cookie.secure;
    if (cookie.httpOnly !== undefined) normalized.httpOnly = !!cookie.httpOnly;
    if (cookie.sameSite && ["Strict", "Lax", "None"].includes(cookie.sameSite))
      normalized.sameSite = cookie.sameSite;
    if (cookie.priority) normalized.priority = cookie.priority;
    if (cookie.sameParty !== undefined)
      normalized.sameParty = !!cookie.sameParty;
    if (cookie.sourceScheme) normalized.sourceScheme = cookie.sourceScheme;
    if (cookie.sourcePort !== undefined)
      normalized.sourcePort = Number(cookie.sourcePort);
    if (cookie.partitionKey) normalized.partitionKey = cookie.partitionKey;

    const expires = cookie.expires ?? cookie.expirationDate;
    if (
      expires !== undefined &&
      Number.isFinite(Number(expires)) &&
      Number(expires) > 0
    ) {
      normalized.expires = Number(expires);
    }

    if (!normalized.domain || normalized.domain === ".") {
      normalized.url = this.normalizeStartUrl(
        profile.startUrl,
        "https://www.google.com",
      );
      delete normalized.domain;
    }

    return normalized;
  }

  /**
   * Sync cookies from browser to profile storage
   */
  async syncCookies(profileId, page) {
    try {
      if (!this.isRunning(profileId)) return;
      // Prevent sync if page is crashed or closed
      if (page.isClosed()) return;

      const client = await page.target().createCDPSession();
      const { cookies } = await client.send("Network.getAllCookies");

      // Only update if we have cookies
      if (cookies) {
        const userDataDir = getBrowserDataPath(profileId);
        const cookiesPath = path.join(userDataDir, "Default", "cookies.json");

        // Ensure Default directory exists
        const defaultDir = path.dirname(cookiesPath);
        try {
          await fs.mkdir(defaultDir, { recursive: true });
        } catch (e) {}

        // Write to file (Atomic write to prevent partial reads during sync)
        const tempPath = cookiesPath + ".tmp";
        await fs.writeFile(tempPath, JSON.stringify(cookies, null, 2));
        await fs.rename(tempPath, cookiesPath);

      }
    } catch (error) {
      // Ignore errors (browser might be closing)
    }
  }

  /**
   * Close browser for a profile
   */
  async close(profileId) {
    // Mark as programmatic close so disconnected handler defers to us
    this.closingProfiles.add(profileId);
    try {
      // Clear sync interval
      if (this.cookieSyncIntervals && this.cookieSyncIntervals.has(profileId)) {
        clearInterval(this.cookieSyncIntervals.get(profileId));
        this.cookieSyncIntervals.delete(profileId);
      }

      const browser = this.runningBrowsers.get(profileId);
      if (browser) {
        this.emit("status", {
          profileId,
          status: "loading",
          message: "Closing browser...",
          duration: 8000,
        });

        // Try to one last sync if connected
        try {
          if (browser.isConnected()) {
            const pages = await browser.pages();
            await this.saveSessionSnapshot(profileId, browser, {
              force: true,
              syncMetadata: true,
            });

            if (pages.length > 0) {
              await this.syncCookies(profileId, pages[0]);
            }
          }
        } catch (e) {
          /* ignore */
        }

        // Close browser first to release file locks
        await browser.close();
        this.runningBrowsers.delete(profileId);
        await this.removeRuntimePortSafe(profileId);

        // Stop proxy forwarder if running
        try {
          await this.proxyForwarder.stopForwarder(profileId);
        } catch (e) {
        }

        // Wait for file locks to fully release
        await new Promise((resolve) => setTimeout(resolve, 500));

        const userDataDir = getBrowserDataPath(profileId);
        const profile = await this.profileManager.getProfile(profileId);
        if (profile) await this.cleanupDisabledStorage(userDataDir, profile);

        // Cloud Sync: Upload data AFTER browser is closed
        if (this.syncManager) {
          try {
            this.emit("status", {
              profileId,
              status: "loading",
              message: "Uploading to server...",
              duration: 8000,
            });
            await this.syncManager.uploadProfile(
              profileId,
              userDataDir,
              profile,
            );
            this.emit("status", {
              profileId,
              status: "success",
              message: "Profile synced and closed",
              duration: 3000,
            });
          } catch (e) {
            this.emit("status", {
              profileId,
              status: "success",
              message: "Profile closed",
              duration: 2000,
            });
          }
        } else {
          this.emit("status", {
            profileId,
            status: "success",
            message: "Profile closed",
            duration: 2000,
          });
        }
      } else {
        this.emit("status", {
          profileId,
          status: "success",
          message: "Profile closed",
          duration: 2000,
        });
      }
    } finally {
      await this.removeRuntimePortSafe(profileId);
      this.closingProfiles.delete(profileId);
    }
  }

  /**
   * Check if browser is running for a profile
   */
  isRunning(profileId) {
    const browser = this.runningBrowsers.get(profileId);
    return Boolean(browser && browser.isConnected());
  }

  /**
   * Get list of running profile IDs
   */
  getRunningProfiles() {
    const running = [];
    for (const [profileId, browser] of this.runningBrowsers) {
      if (browser.isConnected()) {
        running.push(profileId);
      }
    }
    return running;
  }

  /**
   * Get running runtime entry for a profile ID
   */
  getRuntimeEntry(profileId) {
    const runtime = this.runningBrowsers.get(profileId);
    if (!runtime || !runtime.isConnected()) return null;
    return {
      profileId,
      name: runtime.profileName || "Profile",
      port: runtime.port || null,
      pid: runtime.pid || null,
      startedAt: runtime.startedAt || null,
      runtime,
    };
  }

  /**
   * Focus an already-running profile window
   */
  async focusProfile(profileId, urlContains = null) {
    const entry = this.getRuntimeEntry(profileId);
    if (!entry) {
      throw new Error(`Profile ${profileId} is not running`);
    }

    let page = null;
    const pages = await entry.runtime.pages();
    if (urlContains) {
      const needle = String(urlContains).toLowerCase();
      page = pages.find((p) => (p.url() || "").toLowerCase().includes(needle)) || null;
    }
    if (!page) page = pages[0] || null;

    if (page && typeof page.bringToFront === "function") {
      await page.bringToFront();
    }

    return {
      profileId,
      name: entry.name,
      port: entry.port,
      pageUrl: page ? page.url() : null,
    };
  }

  /**
   * Close all browsers
   */
  async closeAll() {
    const promises = [];
    for (const [profileId] of this.runningBrowsers) {
      promises.push(this.close(profileId));
    }
    await Promise.all(promises);
  }
}

module.exports = BrowserLauncher;
