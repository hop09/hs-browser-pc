const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { getExtensionsPath } = require("./paths");

const DEPRECATED_BUILT_IN_EXTENSIONS = new Set(["fingerprint-spoofer"]);

function readManifest(extensionPath) {
  const manifestPath = path.join(extensionPath, "manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return {};
  }
}

function hashId(value) {
  return crypto
    .createHash("sha1")
    .update(String(value || ""))
    .digest("hex")
    .slice(0, 12);
}

function getIconFromManifest(manifest = {}, extensionPath = "") {
  const icons = manifest.icons || {};
  const candidates = ["128", "64", "48", "32", "16"];
  for (const size of candidates) {
    if (!icons[size]) continue;
    const iconPath = path.join(extensionPath, icons[size]);
    if (fs.existsSync(iconPath)) return pathToFileURL(iconPath).toString();
  }
  const actionIcon = manifest.action?.default_icon;
  if (typeof actionIcon === "string") {
    const iconPath = path.join(extensionPath, actionIcon);
    if (fs.existsSync(iconPath)) return pathToFileURL(iconPath).toString();
  }
  if (actionIcon && typeof actionIcon === "object") {
    for (const size of candidates) {
      if (!actionIcon[size]) continue;
      const iconPath = path.join(extensionPath, actionIcon[size]);
      if (fs.existsSync(iconPath)) return pathToFileURL(iconPath).toString();
    }
  }
  return "";
}

function normalizeBuiltInExtension(dirName, extensionPath) {
  const manifest = readManifest(extensionPath);
  if (!manifest) return null;
  return {
    id: dirName,
    type: "built-in",
    path: extensionPath,
    name: manifest.name || dirName,
    version: manifest.version || "",
    description: manifest.description || "",
    icon: getIconFromManifest(manifest, extensionPath),
    enabledByDefault: true,
  };
}

function normalizeUserExtension(entry, index = 0) {
  if (!entry || typeof entry !== "object") return null;
  const extensionPath = typeof entry.path === "string" ? entry.path.trim() : "";
  if (!extensionPath) return null;
  const manifest = readManifest(extensionPath);
  if (!manifest) return null;
  return {
    id: entry.id || `user-${hashId(extensionPath)}`,
    type: "user",
    path: extensionPath,
    name: entry.name || manifest.name || path.basename(extensionPath),
    version: entry.version || manifest.version || "",
    description: entry.description || manifest.description || "",
    icon: entry.icon || getIconFromManifest(manifest, extensionPath),
    addedAt: entry.addedAt || new Date(Date.now() + index).toISOString(),
  };
}

function listBuiltInExtensions() {
  const root = getExtensionsPath();
  if (!fs.existsSync(root)) return [];
  const entries = fs.readdirSync(root, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .filter((entry) => !DEPRECATED_BUILT_IN_EXTENSIONS.has(entry.name))
    .map((entry) =>
      normalizeBuiltInExtension(entry.name, path.join(root, entry.name)),
    )
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function getBuiltInDefaultsMap() {
  return Object.fromEntries(listBuiltInExtensions().map((ext) => [ext.id, true]));
}

function loadUserExtensionPool(poolPath) {
  try {
    if (!fs.existsSync(poolPath)) return [];
    const raw = JSON.parse(fs.readFileSync(poolPath, "utf8"));
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw
      .map(normalizeUserExtension)
      .filter(Boolean)
      .filter((ext) => {
        const key = path.resolve(ext.path).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  } catch {
    return [];
  }
}

function saveUserExtensionPool(poolPath, extensions) {
  const normalized = Array.isArray(extensions)
    ? extensions.map(normalizeUserExtension).filter(Boolean)
    : [];
  fs.mkdirSync(path.dirname(poolPath), { recursive: true });
  fs.writeFileSync(poolPath, JSON.stringify(normalized, null, 2), "utf8");
  return normalized;
}

function addUserExtension(poolPath, extensionPath) {
  const normalized = normalizeUserExtension({ path: extensionPath });
  if (!normalized) {
    throw new Error("Selected folder does not contain a valid manifest.json");
  }
  const pool = loadUserExtensionPool(poolPath);
  const existingIndex = pool.findIndex(
    (ext) => path.resolve(ext.path).toLowerCase() === path.resolve(extensionPath).toLowerCase(),
  );
  const nextPool =
    existingIndex >= 0
      ? pool.map((ext, index) => (index === existingIndex ? { ...ext, ...normalized } : ext))
      : [...pool, normalized];
  saveUserExtensionPool(poolPath, nextPool);
  return normalized;
}

module.exports = {
  listBuiltInExtensions,
  getBuiltInDefaultsMap,
  loadUserExtensionPool,
  saveUserExtensionPool,
  addUserExtension,
  normalizeUserExtension,
};
