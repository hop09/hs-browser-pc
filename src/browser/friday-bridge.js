const fs = require("fs");
const fsP = fs.promises;
const os = require("os");
const path = require("path");
const { assertPathInside } = require("../utils/paths");

const ALLOWED_ACTIONS = new Set([
  "ping",
  "setFileInput",
  "interceptAndClick",
  "evaluate",
  "click",
  "type",
  "navigate",
  "listProfiles",
  "launchProfile",
  "closeProfile",
  "switchProfile",
]);

const DEFAULT_TIMEOUT_MS = 30000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 300000;

function getDefaultBridgeDir() {
  return path.join(os.homedir(), "Documents", "Friday Bridge");
}

function isAbsoluteFilePath(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) return false;
  return path.isAbsolute(filePath) || /^[A-Za-z]:[\\/]/.test(filePath) || /^\\\\[^\\]/.test(filePath);
}

function sanitizeFilenameId(rawId, fallback = "invalid-job") {
  const cleaned = String(rawId || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^\.+/, "");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned.slice(0, 120);
}

function clampTimeout(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(n)));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidNavigationUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return ["http:", "https:", "file:"].includes(parsed.protocol);
  } catch (_) {
    return false;
  }
}

class FridayBridge {
  /**
   * File-based local automation bridge for external agents (Friday).
   * Watches <bridgeDir>/jobs/*.json, runs CDP actions against running HS Browser
   * profiles, writes <bridgeDir>/results/<id>.json, and archives jobs to done/.
   */
  constructor(options = {}) {
    this.bridgeDir = path.resolve(options.bridgeDir || getDefaultBridgeDir());
    this.jobsDir = path.join(this.bridgeDir, "jobs");
    this.resultsDir = path.join(this.bridgeDir, "results");
    this.doneDir = path.join(this.bridgeDir, "done");
    this.logFile = path.join(this.bridgeDir, "bridge.log");

    this.browserLauncher = options.browserLauncher || null;
    this.profileManager = options.profileManager || null;
    this.runtimePorts =
      options.runtimePorts || options.browserLauncher?.runtimePorts || null;
    this._puppeteer = options.puppeteer || null;
    this.logger = options.logger || null;

    this.pollIntervalMs = Math.max(100, Number(options.pollIntervalMs) || 1000);
    this.retryParseDelayMs = Math.max(0, Number(options.retryParseDelayMs) ?? 200);

    this.running = false;
    this.watcher = null;
    this.pollTimer = null;
    this._scanning = false;
    this._scanPending = false;
    this._processingFiles = new Set();
    this._parseFailures = new Map();
    this._retryTimers = new Set();
    this._tmpCounter = 0;

    this.activeProfileId = null;
    this.activeProfileName = null;
    this.lastError = null;
  }

  _getPuppeteer() {
    if (!this._puppeteer) {
      this._puppeteer = require("puppeteer-core");
    }
    return this._puppeteer;
  }

  ensureDirectoriesSync() {
    fs.mkdirSync(this.bridgeDir, { recursive: true });
    fs.mkdirSync(this.jobsDir, { recursive: true });
    fs.mkdirSync(this.resultsDir, { recursive: true });
    fs.mkdirSync(this.doneDir, { recursive: true });
  }

  _log(level, message) {
    const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
    try {
      fs.mkdirSync(this.bridgeDir, { recursive: true });
      fs.appendFileSync(this.logFile, line, "utf8");
    } catch (_) {}

    if (this.logger && typeof this.logger[level.toLowerCase()] === "function") {
      try {
        this.logger[level.toLowerCase()](`[FridayBridge] ${message}`);
      } catch (_) {}
    }
  }

  start() {
    if (this.running) return this.getStatus();

    this.ensureDirectoriesSync();
    this.running = true;
    this.lastError = null;

    try {
      this.watcher = fs.watch(this.jobsDir, { persistent: false }, (eventType, filename) => {
        if (!this.running) return;
        if (!filename || String(filename).toLowerCase().endsWith(".json")) {
          this.scanJobs().catch(() => {});
        }
      });
      this.watcher.on("error", (err) => {
        this._log("WARN", `fs.watch error (polling remains active): ${err.message}`);
      });
    } catch (err) {
      this._log("WARN", `fs.watch unavailable (using polling fallback): ${err.message}`);
    }

    this.pollTimer = setInterval(() => {
      this.scanJobs().catch(() => {});
    }, this.pollIntervalMs);

    this._log("INFO", `Friday Bridge started. Watching ${this.jobsDir}`);
    this.scanJobs().catch(() => {});
    return this.getStatus();
  }

  stop() {
    if (!this.running) return this.getStatus();

    this.running = false;
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch (_) {}
      this.watcher = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const timer of this._retryTimers) {
      clearTimeout(timer);
    }
    this._retryTimers.clear();
    this._parseFailures.clear();

    this._log("INFO", "Friday Bridge stopped.");
    return this.getStatus();
  }

  getStatus() {
    let activePort = null;
    if (this.activeProfileId && this.browserLauncher?.getRuntimeEntry) {
      const entry = this.browserLauncher.getRuntimeEntry(this.activeProfileId);
      if (entry) activePort = entry.port;
    }
    if (!activePort && this.activeProfileId && this.runtimePorts?.readAllSync) {
      const map = this.runtimePorts.readAllSync();
      activePort = map[this.activeProfileId]?.port || null;
    }

    return {
      running: this.running,
      bridgeDir: this.bridgeDir,
      jobsDir: this.jobsDir,
      resultsDir: this.resultsDir,
      doneDir: this.doneDir,
      logFile: this.logFile,
      activeProfileId: this.activeProfileId,
      activeProfileName: this.activeProfileName,
      activePort,
      lastError: this.lastError,
    };
  }

  async scanJobs() {
    if (!this.running) return;
    if (this._scanning) {
      this._scanPending = true;
      return;
    }

    this._scanning = true;
    try {
      this.ensureDirectoriesSync();
      const entries = await fsP.readdir(this.jobsDir, { withFileTypes: true });
      const jsonFiles = entries
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".json"))
        .map((e) => path.join(this.jobsDir, e.name))
        .sort();

      for (const filePath of jsonFiles) {
        if (!this.running) break;
        if (this._processingFiles.has(filePath)) continue;
        await this._processJobFile(filePath);
      }
    } catch (error) {
      this.lastError = error.message;
      this._log("ERROR", `scanJobs failed: ${error.message}`);
    } finally {
      this._scanning = false;
      if (this._scanPending && this.running) {
        this._scanPending = false;
        setImmediate(() => this.scanJobs().catch(() => {}));
      }
    }
  }

  async _processJobFile(filePath) {
    this._processingFiles.add(filePath);
    const baseName = path.basename(filePath, path.extname(filePath));

    try {
      let raw;
      try {
        raw = await fsP.readFile(filePath, "utf8");
      } catch (err) {
        if (err && err.code === "ENOENT") return;
        throw err;
      }

      let job;
      try {
        job = JSON.parse(raw);
        this._parseFailures.delete(filePath);
      } catch (parseErr) {
        const failures = (this._parseFailures.get(filePath) || 0) + 1;
        if (failures === 1 && this.retryParseDelayMs > 0) {
          this._parseFailures.set(filePath, failures);
          const timer = setTimeout(() => {
            this._retryTimers.delete(timer);
            if (this.running) this.scanJobs().catch(() => {});
          }, this.retryParseDelayMs);
          this._retryTimers.add(timer);
          return;
        }

        this._parseFailures.delete(filePath);
        const errorResult = {
          id: baseName,
          ok: false,
          action: null,
          error: `Invalid job JSON: ${parseErr.message}`,
          finishedAt: new Date().toISOString(),
        };
        await this._writeResult(baseName, errorResult);
        await this._moveToDone(filePath);
        this._log("ERROR", `Job ${path.basename(filePath)} failed JSON parse: ${parseErr.message}`);
        return;
      }

      const jobId =
        job && typeof job.id === "string" && job.id.trim()
          ? job.id.trim()
          : baseName;

      let result;
      try {
        this._validateJob(job);
        result = await this.executeJob(job);
      } catch (execErr) {
        this.lastError = execErr.message;
        result = {
          id: jobId,
          ok: false,
          action: typeof job?.action === "string" ? job.action : null,
          error: execErr.message || String(execErr),
          finishedAt: new Date().toISOString(),
        };
        this._log("ERROR", `Job ${jobId} (${result.action || "unknown"}) failed: ${result.error}`);
      }

      await this._writeResult(jobId, result);
      await this._moveToDone(filePath);
      if (result.ok) {
        this._log(
          "INFO",
          `Job ${jobId} (${result.action}) ok${result.profileName ? ` [${result.profileName}]` : ""}${result.port ? ` :${result.port}` : ""}`,
        );
      }
    } catch (unexpectedErr) {
      this.lastError = unexpectedErr.message;
      this._log("ERROR", `Unexpected error handling ${path.basename(filePath)}: ${unexpectedErr.message}`);
      try {
        await this._writeResult(baseName, {
          id: baseName,
          ok: false,
          error: unexpectedErr.message || String(unexpectedErr),
          finishedAt: new Date().toISOString(),
        });
        await this._moveToDone(filePath);
      } catch (_) {}
    } finally {
      this._processingFiles.delete(filePath);
    }
  }

  async _writeResult(jobId, result) {
    const safeId = sanitizeFilenameId(jobId, `job-${Date.now()}`);
    const targetPath = assertPathInside(
      this.resultsDir,
      path.join(this.resultsDir, `${safeId}.json`),
      "result path",
    );
    const tempPath = `${targetPath}.tmp.${process.pid}.${++this._tmpCounter}`;
    await fsP.mkdir(this.resultsDir, { recursive: true });
    await fsP.writeFile(tempPath, JSON.stringify(result, null, 2), "utf8");
    await fsP.rename(tempPath, targetPath);
    return targetPath;
  }

  async _moveToDone(filePath) {
    try {
      await fsP.access(filePath);
    } catch (_) {
      return;
    }

    await fsP.mkdir(this.doneDir, { recursive: true });
    const fileName = path.basename(filePath);
    let destPath = assertPathInside(
      this.doneDir,
      path.join(this.doneDir, fileName),
      "done path",
    );

    if (fs.existsSync(destPath)) {
      const ext = path.extname(fileName);
      const stem = path.basename(fileName, ext);
      destPath = assertPathInside(
        this.doneDir,
        path.join(this.doneDir, `${stem}-${Date.now()}${ext}`),
        "done path",
      );
    }

    await fsP.rename(filePath, destPath);
  }

  _validateJob(job) {
    if (!job || typeof job !== "object" || Array.isArray(job)) {
      throw new Error("Job payload must be a JSON object");
    }
    if (typeof job.id !== "string" || !job.id.trim()) {
      throw new Error("Job 'id' is required and must be a non-empty string");
    }
    if (typeof job.action !== "string" || !job.action.trim()) {
      throw new Error("Job 'action' is required and must be a non-empty string");
    }
    if (!ALLOWED_ACTIONS.has(job.action)) {
      throw new Error(`Unsupported action: ${job.action}`);
    }

    if (job.action === "setFileInput" || job.action === "interceptAndClick") {
      if (!Array.isArray(job.files) || job.files.length === 0) {
        throw new Error(`Action '${job.action}' requires a non-empty 'files' array`);
      }
      for (const file of job.files) {
        if (!isAbsoluteFilePath(file)) {
          throw new Error(`Upload file path must be absolute: ${String(file)}`);
        }
        let stat;
        try {
          stat = fs.statSync(file);
        } catch (_) {
          throw new Error(`Upload file does not exist: ${file}`);
        }
        if (!stat.isFile()) {
          throw new Error(`Upload path is not a regular file: ${file}`);
        }
      }
    }

    if (job.action === "interceptAndClick" || job.action === "click" || job.action === "type") {
      if (typeof job.selector !== "string" || !job.selector.trim()) {
        throw new Error(`Action '${job.action}' requires a non-empty 'selector'`);
      }
    }

    if (job.action === "type" && typeof job.text !== "string") {
      throw new Error("Action 'type' requires a string 'text'");
    }

    if (job.action === "evaluate") {
      if (typeof job.expression !== "string" || !job.expression.trim()) {
        throw new Error("Action 'evaluate' requires a non-empty 'expression'");
      }
    }

    if (job.action === "navigate") {
      const targetUrl = job.newTabUrl || job.url || job.text;
      if (!isValidNavigationUrl(targetUrl)) {
        throw new Error("Action 'navigate' requires a valid http/https/file URL in 'newTabUrl', 'url', or 'text'");
      }
    }

    if (job.newTabUrl !== undefined && job.newTabUrl !== null && job.newTabUrl !== "") {
      if (!isValidNavigationUrl(job.newTabUrl)) {
        throw new Error(`Invalid 'newTabUrl': ${job.newTabUrl}`);
      }
    }
  }

  async _collectRunningEntries() {
    const map = new Map();

    if (this.runtimePorts) {
      const registry = await this.runtimePorts.readAll();
      for (const [profileId, entry] of Object.entries(registry)) {
        if (!entry || !entry.port) continue;
        map.set(profileId, {
          profileId,
          name: entry.name || "Profile",
          port: Number(entry.port),
          pid: entry.pid || null,
          startedAt: entry.startedAt || null,
          runtime: this.browserLauncher?.getRuntimeEntry?.(profileId)?.runtime || null,
        });
      }
    }

    if (this.browserLauncher?.getRunningProfiles) {
      for (const profileId of this.browserLauncher.getRunningProfiles()) {
        const live = this.browserLauncher.getRuntimeEntry?.(profileId);
        if (!live) continue;
        const existing = map.get(profileId) || {};
        map.set(profileId, {
          ...existing,
          profileId,
          name: live.name || existing.name || "Profile",
          port: live.port || existing.port || null,
          pid: live.pid || existing.pid || null,
          startedAt: live.startedAt || existing.startedAt || null,
          runtime: live.runtime,
        });
      }
    }

    return Array.from(map.values());
  }

  async _findProfileRecord({ profileId, profileName }) {
    if (!this.profileManager) return null;

    if (profileId) {
      const direct = await this.profileManager.getProfile(String(profileId).trim());
      if (direct) return direct;
    }

    if (profileName) {
      const needle = String(profileName).trim().toLowerCase();
      const all = (await this.profileManager.getAllProfiles()) || [];
      return (
        all.find((p) => String(p?.name || "").trim().toLowerCase() === needle) ||
        null
      );
    }

    return null;
  }

  async _resolveTarget(job, options = {}) {
    const runningEntries = await this._collectRunningEntries();
    const requestedPort = Number(job.port);
    const requestedId = typeof job.profileId === "string" ? job.profileId.trim() : "";
    const requestedName =
      typeof job.profileName === "string" ? job.profileName.trim() : "";

    // 1. Explicit port
    if (Number.isInteger(requestedPort) && requestedPort > 0 && requestedPort <= 65535) {
      const byPort = runningEntries.find((e) => Number(e.port) === requestedPort);
      if (byPort) return byPort;
      return {
        profileId: requestedId || null,
        name: requestedName || `Port ${requestedPort}`,
        port: requestedPort,
        runtime: null,
      };
    }

    // 2. Explicit profileId
    if (requestedId) {
      const byId = runningEntries.find((e) => e.profileId === requestedId);
      if (byId) return byId;

      if (options.allowAutoLaunch || job.autoLaunch === true) {
        return await this._autoLaunchProfile({ profileId: requestedId, profileName: requestedName });
      }
      throw new Error(`Profile '${requestedId}' is not running`);
    }

    // 3. Explicit profileName (case-insensitive)
    if (requestedName) {
      const needle = requestedName.toLowerCase();
      const byName = runningEntries.find(
        (e) => String(e.name || "").trim().toLowerCase() === needle,
      );
      if (byName) return byName;

      if (options.allowAutoLaunch || job.autoLaunch === true) {
        return await this._autoLaunchProfile({ profileName: requestedName });
      }
      throw new Error(`Profile '${requestedName}' is not running`);
    }

    // 4. Active switched profile fallback
    if (this.activeProfileId) {
      const activeEntry = runningEntries.find(
        (e) => e.profileId === this.activeProfileId,
      );
      if (activeEntry) return activeEntry;
    }

    // 5. Single running profile fallback
    if (runningEntries.length === 1) {
      return runningEntries[0];
    }

    if (runningEntries.length > 1) {
      throw new Error(
        "Multiple profiles are running; specify profileId, profileName, port, or use switchProfile first",
      );
    }

    throw new Error("No running profile found");
  }

  async _autoLaunchProfile({ profileId, profileName }) {
    if (!this.browserLauncher || !this.profileManager) {
      throw new Error("Profile cannot be auto-launched: launcher/profileManager unavailable");
    }

    const record = await this._findProfileRecord({ profileId, profileName });
    if (!record) {
      throw new Error(
        `Profile not found: ${profileId || profileName}`,
      );
    }

    const already = this.browserLauncher.getRuntimeEntry?.(record.id);
    if (!already) {
      await this.browserLauncher.launch(record.id);
    }

    const entries = await this._collectRunningEntries();
    const launchedEntry = entries.find((e) => e.profileId === record.id);
    if (!launchedEntry) {
      throw new Error(`Profile '${record.name}' launched but runtime port was not registered`);
    }
    launchedEntry._justLaunched = !already;
    return launchedEntry;
  }

  async _withBrowser(target, fn) {
    if (target.runtime?.browser && target.runtime.browser.isConnected?.()) {
      return await fn(target.runtime.browser);
    }

    if (!target.port) {
      throw new Error(`No remote debugging port available for profile ${target.name || target.profileId}`);
    }

    const puppeteer = this._getPuppeteer();
    const browser = await puppeteer.connect({
      browserURL: `http://127.0.0.1:${target.port}`,
      defaultViewport: null,
    });

    try {
      return await fn(browser);
    } finally {
      if (typeof browser.disconnect === "function") {
        await browser.disconnect();
      }
    }
  }

  async _selectPage(browser, job, timeoutMs) {
    if (job.newTabUrl) {
      const page = await browser.newPage();
      await page.goto(job.newTabUrl, { waitUntil: "load", timeout: timeoutMs });
      return page;
    }

    const pages = await browser.pages();
    if (!pages || pages.length === 0) {
      throw new Error("No open pages in profile browser");
    }

    if (typeof job.urlContains === "string" && job.urlContains.trim()) {
      const needle = job.urlContains.trim().toLowerCase();
      const matched = pages.find((p) =>
        String(p.url?.() || "").toLowerCase().includes(needle),
      );
      if (matched) return matched;
    }

    return pages[0];
  }

  async _collectPageSummaries(browser) {
    const pages = await browser.pages();
    return await Promise.all(
      pages.map(async (p) => ({
        url: p.url(),
        title: await p.title().catch(() => ""),
      })),
    );
  }

  async _findFileInput(page, job, timeoutMs) {
    if (typeof job.selector === "string" && job.selector.trim()) {
      const selector = job.selector.trim();
      await page.waitForSelector(selector, { timeout: timeoutMs });
      const el = await page.$(selector);
      if (!el) throw new Error(`File input not found for selector: ${selector}`);
      return el;
    }

    await page
      .waitForSelector('input[type="file"]', { timeout: Math.min(timeoutMs, 5000) })
      .catch(() => null);

    const inputs = await page.$$('input[type="file"]');
    if (!inputs || inputs.length === 0) {
      throw new Error("No input[type=file] element found on page");
    }

    if (inputs.length > 1 && typeof job.acceptContains === "string" && job.acceptContains.trim()) {
      const needle = job.acceptContains.trim().toLowerCase();
      for (const input of inputs) {
        const accept = await input.evaluate((el) => el.getAttribute("accept") || "").catch(() => "");
        if (accept.toLowerCase().includes(needle)) {
          return input;
        }
      }
    }

    return inputs[0];
  }

  async _humanClick(page, selector, timeoutMs) {
    await page.waitForSelector(selector, { timeout: timeoutMs });
    const el = await page.$(selector);
    if (!el) throw new Error(`Element not found: ${selector}`);

    await el.evaluate((node) => {
      node.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
    }).catch(() => {});

    const box = await el.boundingBox();
    if (box && box.width > 0 && box.height > 0 && page.mouse) {
      const jitterX = (Math.random() - 0.5) * Math.min(box.width * 0.3, 12);
      const jitterY = (Math.random() - 0.5) * Math.min(box.height * 0.3, 8);
      const targetX = box.x + box.width / 2 + jitterX;
      const targetY = box.y + box.height / 2 + jitterY;

      await page.mouse.move(targetX, targetY, { steps: randomInt(8, 16) });
      await sleep(randomInt(40, 120));
      await page.mouse.down();
      await sleep(randomInt(25, 65));
      await page.mouse.up();
      return;
    }

    await el.click();
  }

  async _humanType(page, selector, text, clearExisting, timeoutMs) {
    await page.waitForSelector(selector, { timeout: timeoutMs });
    const el = await page.$(selector);
    if (!el) throw new Error(`Element not found: ${selector}`);

    await el.click().catch(() => el.focus());
    if (clearExisting) {
      await el.evaluate((node) => {
        if ("value" in node) node.value = "";
      }).catch(() => {});
    }

    for (const ch of text) {
      await page.keyboard.type(ch, { delay: randomInt(25, 75) });
    }
  }

  async executeJob(job) {
    const timeoutMs = clampTimeout(job.timeoutMs);
    const action = job.action;

    if (action === "listProfiles") {
      const runningEntries = await this._collectRunningEntries();
      const runningById = new Map(runningEntries.map((e) => [e.profileId, e]));
      const stored = this.profileManager
        ? (await this.profileManager.getAllProfiles()) || []
        : [];
      const seen = new Set();
      const profiles = [];

      for (const p of stored) {
        seen.add(p.id);
        const run = runningById.get(p.id);
        profiles.push({
          profileId: p.id,
          name: p.name || "Profile",
          running: Boolean(run),
          port: run ? run.port : null,
          pid: run ? run.pid : null,
          active: p.id === this.activeProfileId,
        });
      }

      for (const run of runningEntries) {
        if (seen.has(run.profileId)) continue;
        profiles.push({
          profileId: run.profileId,
          name: run.name || "Profile",
          running: true,
          port: run.port,
          pid: run.pid || null,
          active: run.profileId === this.activeProfileId,
        });
      }

      return {
        id: job.id,
        ok: true,
        action,
        activeProfileId: this.activeProfileId,
        activeProfileName: this.activeProfileName,
        profiles,
        error: null,
        finishedAt: new Date().toISOString(),
      };
    }

    if (action === "launchProfile") {
      if (!job.profileId && !job.profileName) {
        throw new Error("Action 'launchProfile' requires 'profileId' or 'profileName'");
      }
      const target = await this._autoLaunchProfile({
        profileId: job.profileId,
        profileName: job.profileName,
      });

      if (job.setActive !== false) {
        this.activeProfileId = target.profileId;
        this.activeProfileName = target.name;
      }

      return await this._withBrowser(target, async (browser) => {
        const page = await this._selectPage(browser, job, timeoutMs);
        if (job.focus !== false && typeof page.bringToFront === "function") {
          await page.bringToFront().catch(() => {});
        }
        const pages = await this._collectPageSummaries(browser);
        return {
          id: job.id,
          ok: true,
          action,
          profileId: target.profileId,
          profileName: target.name,
          port: target.port,
          launched: Boolean(target._justLaunched),
          pageUrl: page.url(),
          pages,
          error: null,
          finishedAt: new Date().toISOString(),
        };
      });
    }

    if (action === "switchProfile") {
      if (!job.profileId && !job.profileName && !(Number(job.port) > 0)) {
        throw new Error("Action 'switchProfile' requires 'profileId', 'profileName', or 'port'");
      }

      const previousProfileId = this.activeProfileId;
      const target = await this._resolveTarget(job, {
        allowAutoLaunch: job.autoLaunch !== false,
      });

      if (
        job.closePrevious === true &&
        previousProfileId &&
        previousProfileId !== target.profileId &&
        this.browserLauncher?.isRunning?.(previousProfileId)
      ) {
        await this.browserLauncher.close(previousProfileId);
      }

      this.activeProfileId = target.profileId || null;
      this.activeProfileName = target.name || null;

      return await this._withBrowser(target, async (browser) => {
        const page = await this._selectPage(browser, job, timeoutMs);
        if (typeof page.bringToFront === "function") {
          await page.bringToFront().catch(() => {});
        }
        const pages = await this._collectPageSummaries(browser);
        return {
          id: job.id,
          ok: true,
          action,
          profileId: target.profileId,
          profileName: target.name,
          previousProfileId,
          port: target.port,
          launched: Boolean(target._justLaunched),
          pageUrl: page.url(),
          pages,
          error: null,
          finishedAt: new Date().toISOString(),
        };
      });
    }

    if (action === "closeProfile") {
      if (!this.browserLauncher?.close) {
        throw new Error("BrowserLauncher unavailable to close profile");
      }
      const target = await this._resolveTarget(job, { allowAutoLaunch: false });
      if (!target.profileId) {
        throw new Error("Cannot close profile without a resolved profileId");
      }
      await this.browserLauncher.close(target.profileId);
      if (this.activeProfileId === target.profileId) {
        this.activeProfileId = null;
        this.activeProfileName = null;
      }
      return {
        id: job.id,
        ok: true,
        action,
        profileId: target.profileId,
        profileName: target.name,
        closed: true,
        error: null,
        finishedAt: new Date().toISOString(),
      };
    }

    const target = await this._resolveTarget(job, {
      allowAutoLaunch: job.autoLaunch === true,
    });

    return await this._withBrowser(target, async (browser) => {
      if (action === "ping") {
        let pageUrl = null;
        if (job.newTabUrl) {
          const opened = await this._selectPage(browser, job, timeoutMs);
          pageUrl = opened.url();
        }
        const pages = await this._collectPageSummaries(browser);
        const result = {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pages,
          error: null,
          finishedAt: new Date().toISOString(),
        };
        if (target.profileId) result.profileId = target.profileId;
        if (pageUrl) result.pageUrl = pageUrl;
        return result;
      }

      const page = await this._selectPage(browser, job, timeoutMs);

      if (action === "setFileInput") {
        const input = await this._findFileInput(page, job, timeoutMs);
        await input.uploadFile(...job.files);
        const fileCount = await input.evaluate((el) =>
          el.files ? el.files.length : 0,
        );
        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          fileCount,
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      if (action === "interceptAndClick") {
        await page.waitForSelector(job.selector, { timeout: timeoutMs });
        const [fileChooser] = await Promise.all([
          page.waitForFileChooser({ timeout: timeoutMs }),
          page.click(job.selector),
        ]);
        await fileChooser.accept(job.files);
        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          fileCount: job.files.length,
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      if (action === "evaluate") {
        const evaluated = await page.evaluate((expr) => {
          return (0, eval)(expr);
        }, job.expression);

        let serializable;
        try {
          serializable =
            evaluated === undefined ? null : JSON.parse(JSON.stringify(evaluated));
        } catch (err) {
          throw new Error(`Evaluate result is not JSON-serializable: ${err.message}`);
        }

        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          value: serializable,
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      if (action === "click") {
        await this._humanClick(page, job.selector, timeoutMs);
        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      if (action === "type") {
        await this._humanType(page, job.selector, job.text, job.clear === true, timeoutMs);
        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      if (action === "navigate") {
        if (!job.newTabUrl) {
          const targetUrl = job.url || job.text;
          await page.goto(targetUrl, { waitUntil: "load", timeout: timeoutMs });
        }
        return {
          id: job.id,
          ok: true,
          action,
          profileName: target.name,
          port: target.port,
          pageUrl: page.url(),
          error: null,
          finishedAt: new Date().toISOString(),
        };
      }

      throw new Error(`Unhandled action: ${action}`);
    });
  }
}

module.exports = FridayBridge;
module.exports.ALLOWED_ACTIONS = ALLOWED_ACTIONS;
module.exports.getDefaultBridgeDir = getDefaultBridgeDir;
module.exports.sanitizeFilenameId = sanitizeFilenameId;
