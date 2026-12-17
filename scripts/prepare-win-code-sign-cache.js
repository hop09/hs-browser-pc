const fs = require("fs");
const fsp = require("fs/promises");
const https = require("https");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const VERSION = "2.6.0";
const CACHE_NAME = `winCodeSign-${VERSION}`;
const ARCHIVE_URL = `https://github.com/electron-userland/electron-builder-binaries/releases/download/${CACHE_NAME}/${CACHE_NAME}.7z`;

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
}

function cacheRoot() {
  return path.join(localAppData(), "electron-builder", "Cache", "winCodeSign");
}

function isUsable(dir) {
  return (
    fs.existsSync(path.join(dir, "rcedit-x64.exe")) &&
    fs.existsSync(path.join(dir, "rcedit-ia32.exe")) &&
    fs.existsSync(path.join(dir, "windows-10", "x64", "signtool.exe"))
  );
}

function findExistingUsableCache(root, target) {
  if (!fs.existsSync(root)) return null;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(root, entry.name);
    if (candidate === target) continue;
    if (isUsable(candidate)) return candidate;
  }
  return null;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      windowsHide: true,
      ...options,
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

function download(url, destination) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        response.resume();
        download(new URL(response.headers.location, url).toString(), destination)
          .then(resolve, reject);
        return;
      }

      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Download failed with HTTP ${response.statusCode}`));
        return;
      }

      const file = fs.createWriteStream(destination);
      response.pipe(file);
      file.on("finish", () => file.close(resolve));
      file.on("error", reject);
    });
    request.on("error", reject);
  });
}

async function copyDir(source, target) {
  await fsp.rm(target, { recursive: true, force: true });
  await fsp.cp(source, target, { recursive: true });
}

async function main() {
  if (process.platform !== "win32") return;

  const root = cacheRoot();
  const target = path.join(root, CACHE_NAME);
  if (isUsable(target)) return;

  await fsp.mkdir(root, { recursive: true });

  const existing = findExistingUsableCache(root, target);
  if (existing) {
    await copyDir(existing, target);
    return;
  }

  const sevenZip = path.join(
    process.cwd(),
    "node_modules",
    "7zip-bin",
    "win",
    "x64",
    "7za.exe",
  );
  if (!fs.existsSync(sevenZip)) {
    throw new Error(`7za.exe not found at ${sevenZip}`);
  }

  const tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "hbrowser-win-code-sign-"));
  const archive = path.join(tempRoot, `${CACHE_NAME}.7z`);
  try {
    await download(ARCHIVE_URL, archive);
    await fsp.rm(target, { recursive: true, force: true });
    await fsp.mkdir(target, { recursive: true });

    await run(sevenZip, [
      "x",
      "-bd",
      archive,
      `-o${target}`,
      "rcedit-*.exe",
      "windows-10\\*",
      "windows-6\\*",
      "appxAssets\\*",
      "openssl-ia32\\*",
    ]);

    if (!isUsable(target)) {
      throw new Error("Prepared winCodeSign cache is missing required Windows tools");
    }
  } finally {
    await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(`[prepare-win-code-sign-cache] ${error.message}`);
  process.exit(1);
});
