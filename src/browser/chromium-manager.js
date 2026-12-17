const fs = require("fs");
const fsp = require("fs").promises;
const path = require("path");
const os = require("os");
const http = require("http");
const https = require("https");
const EventEmitter = require("events");
const { execSync } = require("child_process");
const { getIxEnginePath, getIxEngineInstallPath } = require("../utils/paths");
const { safeExtractZip } = require("../utils/safe-zip");

const IX_ENGINE = "ix";
const IX_ENGINE_URL = "https://hsfb.io/hop-browser/hop-browser.zip";

class ChromiumManager extends EventEmitter {
  constructor() {
    super();
    this.executablePath = getIxEnginePath("chrome.exe");
    this.downloadPromise = null;
  }

  getActiveEngine() {
    return IX_ENGINE;
  }

  async isInstalled() {
    return fs.existsSync(this.executablePath);
  }

  isEngineInstalled(engine = IX_ENGINE) {
    return engine === IX_ENGINE && fs.existsSync(this.executablePath);
  }

  getExecutablePath() {
    return fs.existsSync(this.executablePath) ? this.executablePath : null;
  }

  getExecutablePathForEngine() {
    return this.getExecutablePath();
  }

  async getVersion() {
    const execPath = this.getExecutablePath();
    if (!execPath) return null;

    try {
      const result = execSync(`"${execPath}" --version`, {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 5000,
      });
      return result.trim();
    } catch (e) {
      return "Unknown";
    }
  }

  getEnginesStatus() {
    const installed = this.isEngineInstalled(IX_ENGINE);
    return {
      active: IX_ENGINE,
      ix: {
        installed,
        path: this.getExecutablePath(),
        label: "142-0502",
        description: "Auto-downloaded ix-compatible Chromium engine",
      },
    };
  }

  async ensureInstalled() {
    if (await this.isInstalled()) return true;
    if (!this.downloadPromise) {
      this.downloadPromise = this.downloadAndInstall().finally(() => {
        this.downloadPromise = null;
      });
    }
    return this.downloadPromise;
  }

  async downloadAndInstall() {
    const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "hbrowser-engine-"));
    const zipPath = path.join(tempRoot, "hop-browser.zip");
    const extractDir = path.join(tempRoot, "extract");
    const installDir = getIxEngineInstallPath();

    try {
      this.emitProgress("downloading", 0, "Downloading browser engine...");
      await this.downloadFile(IX_ENGINE_URL, zipPath);

      this.emitProgress("extracting", 0, "Extracting browser engine...");
      await fsp.mkdir(extractDir, { recursive: true });
      await safeExtractZip(zipPath, extractDir);

      const chromeDir = await this.findChromeDirectory(extractDir);
      if (!chromeDir) {
        throw new Error("Downloaded browser archive does not contain chrome.exe");
      }

      this.emitProgress("installing", 0, "Installing browser engine...");
      await this.replaceInstallDirectory(chromeDir, installDir);

      this.executablePath = getIxEnginePath("chrome.exe");
      if (!(await this.isInstalled())) {
        throw new Error("Browser engine install finished, but chrome.exe was not found");
      }

      this.emitProgress("complete", 100, "Browser engine ready.");
      return true;
    } finally {
      await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  downloadFile(url, destination, redirectCount = 0) {
    if (redirectCount > 5) {
      return Promise.reject(new Error("Too many redirects while downloading browser engine"));
    }

    return new Promise((resolve, reject) => {
      const client = url.startsWith("https:") ? https : http;
      const request = client.get(url, (response) => {
        if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
          response.resume();
          const nextUrl = new URL(response.headers.location, url).toString();
          this.downloadFile(nextUrl, destination, redirectCount + 1).then(resolve, reject);
          return;
        }

        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Browser download failed with HTTP ${response.statusCode}`));
          return;
        }

        const total = Number(response.headers["content-length"] || 0);
        let received = 0;
        const file = fs.createWriteStream(destination);

        response.on("data", (chunk) => {
          received += chunk.length;
          if (total > 0) {
            this.emitProgress(
              "downloading",
              Math.min(99, Math.round((received / total) * 100)),
              "Downloading browser engine...",
            );
          }
        });

        response.pipe(file);
        file.on("finish", () => file.close(resolve));
        file.on("error", reject);
      });

      request.on("error", reject);
      request.setTimeout(120000, () => {
        request.destroy(new Error("Browser download timed out"));
      });
    });
  }

  async findChromeDirectory(rootDir) {
    const stack = [rootDir];
    while (stack.length > 0) {
      const current = stack.pop();
      const entries = await fsp.readdir(current, { withFileTypes: true });
      if (entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === "chrome.exe")) {
        return current;
      }

      for (const entry of entries) {
        if (entry.isDirectory()) stack.push(path.join(current, entry.name));
      }
    }
    return null;
  }

  async replaceInstallDirectory(sourceDir, installDir) {
    if (path.basename(installDir) !== "142-0502") {
      throw new Error(`Refusing to replace unexpected browser engine path: ${installDir}`);
    }

    await fsp.mkdir(path.dirname(installDir), { recursive: true });
    await fsp.rm(installDir, { recursive: true, force: true });
    await this.copyDirectory(sourceDir, installDir);
  }

  async copyDirectory(sourceDir, targetDir) {
    await fsp.mkdir(targetDir, { recursive: true });
    const entries = await fsp.readdir(sourceDir, { withFileTypes: true });
    for (const entry of entries) {
      const sourcePath = path.join(sourceDir, entry.name);
      const targetPath = path.join(targetDir, entry.name);
      if (entry.isDirectory()) {
        await this.copyDirectory(sourcePath, targetPath);
      } else if (entry.isFile()) {
        await fsp.copyFile(sourcePath, targetPath);
      }
    }
  }

  emitProgress(stage, percent, message) {
    this.emit("download-progress", {
      engine: IX_ENGINE,
      stage,
      percent,
      message,
    });
  }
}

module.exports = ChromiumManager;
