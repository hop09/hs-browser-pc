const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const https = require("https");

// Portable Mode: Always store data in ./data directory
const portableDataPath = app.isPackaged
  ? path.join(path.dirname(process.execPath), "data")
  : path.join(__dirname, "data");

app.setPath("userData", portableDataPath);
app.setAppUserModelId("com.hstech.hbrowser");

// Ensure the directory exists (Electron might create it automatically, but good to be safe)
const fs = require("fs");
const fsP = fs.promises;
if (!fs.existsSync(portableDataPath)) {
  fs.mkdirSync(portableDataPath, { recursive: true });
}

const logger = require("./src/utils/file-logger");
const {
  listBuiltInExtensions,
  getBuiltInDefaultsMap,
  loadUserExtensionPool,
  saveUserExtensionPool,
  addUserExtension,
} = require("./src/utils/extension-manager");

// Setup global error handlers immediately
process.on("uncaughtException", (error) => {
  logger.error("Uncaught Exception", error);
});

const ProfileManager = require("./src/profiles/profile-manager");
const ProfileSchema = require("./src/profiles/profile-schema");
const {
  assertArray,
  assertCookies,
  assertCredentials,
  assertJsonSize,
  assertPageArgs,
  assertPermission,
  assertPlainObject,
  assertProfileData,
  assertProfileId,
  assertProxyBatch,
  assertProxyConfig,
  assertString,
  assertUsername,
} = require("./src/utils/ipc-validation");
const BrowserLauncher = require("./src/browser/launcher");
const FridayBridge = require("./src/browser/friday-bridge");
const RuntimePortRegistry = require("./src/browser/runtime-ports");
const ChromiumManager = require("./src/browser/chromium-manager");
const AuthManager = require("./src/cloud/auth-manager");
const SyncManager = require("./src/cloud/sync-manager");
const GeoLocationService = require("./src/utils/geolocation-service");
const {
  getDataPath,
  getAppRoot,
  getBrowserDataPath,
  getExtensionsPath,
  getIxEnginePath,
} = require("./src/utils/paths");

// Keep a global reference to prevent garbage collection
let mainWindow;
let profileManager;
let browserLauncher;
let runtimePorts;
let fridayBridge;
let chromiumManager;
let authManager;
let syncManager;
let geoLocationService;

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendAuthStateChanged(user = authManager?.getUser?.() ?? null) {
  sendToRenderer("auth:state-changed", user);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });
}

// Cache server profile metadata (populated when UI fetches profiles)
const remoteProfileCache = new Map();

/**
 * Extract full profile data from a raw server response object.
 */
function extractServerProfile(remote) {
  let data = null;
  if (
    remote.metadata &&
    typeof remote.metadata === "object" &&
    !Array.isArray(remote.metadata)
  ) {
    data = remote.metadata;
  } else if (remote.metadata && typeof remote.metadata === "string") {
    try {
      data = JSON.parse(remote.metadata);
    } catch (error) {
      logger.warn("[Main] Failed to parse remote profile metadata", error);
    }
  } else if (remote.data && typeof remote.data === "object") {
    data = remote.data;
  }
  if (!data) data = { ...remote };
  data.id = remote.id || data.id;
  if (!data.name && remote.name) data.name = remote.name;
  Object.assign(data, ProfileSchema.normalizeSharing({
    sharedWith: data.sharedWith ?? data.shared_with ?? remote.sharedWith ?? remote.shared_with,
    sharedBy: data.sharedBy ?? data.shared_by ?? remote.sharedBy ?? remote.shared_by,
    permission: data.permission ?? remote.permission,
  }));
  delete data.shared_with;
  delete data.shared_by;
  return data;
}

function getTimestamp(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : 0;
}

function chooseFreshProfile(localProfile, remoteProfile) {
  if (!localProfile) return remoteProfile;
  if (!remoteProfile) return localProfile;
  return getTimestamp(localProfile.updatedAt) > getTimestamp(remoteProfile.updatedAt)
    ? localProfile
    : remoteProfile;
}

function cacheProfile(profile) {
  const normalized = normalizeProfileExtensions(profile);
  if (normalized?.id) remoteProfileCache.set(normalized.id, { ...normalized, engine: "ix" });
}

function applyProfileToRemote(remote, profile) {
  if (!remote || !profile) return remote;
  const normalized = normalizeProfileExtensions(profile);
  const sharing = ProfileSchema.normalizeSharing(normalized);
  remote.name = normalized.name || remote.name;
  remote.notes = normalized.notes ?? remote.notes;
  remote.metadata = { ...normalized, ...sharing, engine: "ix" };
  remote.extensions = normalized.extensions;
  remote.defaultExtensions = normalized.defaultExtensions;
  remote.sharedWith = sharing.sharedWith;
  remote.shared_with = sharing.sharedWith;
  remote.sharedBy = sharing.sharedBy;
  remote.shared_by = sharing.sharedBy;
  remote.permission = sharing.permission;
  remote.engine = "ix";
  return remote;
}

function sharingIdentity(entry) {
  if (!entry) return "";
  if (typeof entry === "string") return entry.trim().toLowerCase();
  return String(entry.username || entry.email || entry.name || "").trim().toLowerCase();
}

async function updateLocalSharing(profileId, updater) {
  let updatedProfile = null;
  try {
    const localProfile = await profileManager.getProfile(profileId);
    if (localProfile) {
      const sharing = ProfileSchema.normalizeSharing(localProfile);
      const nextSharing = updater(sharing);
      updatedProfile = await profileManager.updateProfile(profileId, nextSharing);
      cacheProfile(updatedProfile);
      return updatedProfile;
    }
  } catch (error) {
    logger.warn(`[Main] Failed to update local sharing for ${profileId}`, error);
  }

  const cached = remoteProfileCache.get(profileId);
  if (cached) {
    const nextSharing = updater(ProfileSchema.normalizeSharing(cached));
    updatedProfile = { ...cached, ...nextSharing };
    cacheProfile(updatedProfile);
  }
  return updatedProfile;
}

function getExtensionPoolPath() {
  return path.join(app.getPath("userData"), "extension-pool.json");
}

function normalizeProfileExtensions(profile) {
  if (!profile) return profile;
  return {
    ...profile,
    defaultExtensions: {
      ...getBuiltInDefaultsMap(),
      ...(profile.defaultExtensions || {}),
      "fingerprint-spoofer": false,
    },
    extensions: Array.isArray(profile.extensions) ? profile.extensions : [],
  };
}

async function getAllProfilesSafe() {
  try {
    return (await profileManager.getAllProfiles()) || [];
  } catch (error) {
    logger.error("[Main] Failed to load local profiles", error);
    return [];
  }
}

async function syncExtensionAssignmentsFromProfiles() {
  const profiles = await getAllProfilesSafe();
  const pool = loadUserExtensionPool(getExtensionPoolPath());
  const assignedByExt = new Map();

  for (const profile of profiles) {
    for (const ext of profile.extensions || []) {
      if (!ext?.id && !ext?.path) continue;
      const key = ext.id || ext.path;
      if (!assignedByExt.has(key)) assignedByExt.set(key, []);
      assignedByExt.get(key).push(profile.id);
    }
  }

  const nextPool = pool.map((ext) => ({
    ...ext,
    assignedTo: assignedByExt.get(ext.id) || assignedByExt.get(ext.path) || [],
  }));
  saveUserExtensionPool(getExtensionPoolPath(), nextPool);
  return nextPool;
}

// ... (rest of imports and setup)

async function initialize() {
  logger.info("Application initializing...");
  await migrateLegacyDevData();
  logger.info("Paths", {
    appRoot: getAppRoot(),
    userData: app.getPath("userData"),
    enginePath: getIxEnginePath(),
    profilesPath: getDataPath("profiles"),
  });

  // Initialize managers
  profileManager = new ProfileManager(getDataPath("profiles"));
  chromiumManager = new ChromiumManager();
  chromiumManager.on("download-progress", (progress) => {
    sendToRenderer("chromium:downloadProgress", progress);
    sendToRenderer("chromium-download-progress", progress);
    if (progress?.stage === "downloading" && progress?.percent === 0) {
      sendToRenderer("chromium-download-start", progress);
    }
    if (progress?.stage === "complete") {
      sendToRenderer("chromium-download-complete", progress);
    }
  });
  authManager = new AuthManager(getDataPath("auth"));
  syncManager = new SyncManager(authManager);
  runtimePorts = new RuntimePortRegistry();
  await runtimePorts.clearStale();
  browserLauncher = new BrowserLauncher(
    chromiumManager,
    profileManager,
    syncManager,
    runtimePorts,
  );
  fridayBridge = new FridayBridge({
    browserLauncher,
    profileManager,
    runtimePorts,
    logger,
  });
  if (isFridayBridgeEnabled()) {
    fridayBridge.start();
  }
  geoLocationService = new GeoLocationService();

  // Forward Browser Status Events to Renderer (Toasts)
  browserLauncher.on("status", (data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("browser:status", data);
    }
  });

  // Handle token expiration
  syncManager.on("tokenExpired", async () => {
    logger.warn("Token expired - attempting auto-login");

    const success = await authManager.tryAutoLogin();
    if (success) {
      logger.info("Auto-login successful, session refreshed");
      sendAuthStateChanged();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("browser:status", {
          status: "success",
          message: "Session refreshed automatically",
          duration: 3000,
          profileId: "system",
        });
      }
      return;
    }

    logger.warn("Auto-login failed - logging out user");
    if (mainWindow) {
      await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Session Expired",
        message: "Your session has expired. Please log in again.",
        buttons: ["OK"],
      });
      authManager.logout();
      profileManager.cache = null;
      remoteProfileCache.clear();
      sendAuthStateChanged(null);
      mainWindow.loadFile(path.join(__dirname, "ui", "dist", "login.html"));
    }
  });

  // Load Auth State
  await authManager.init();
}

async function migrateLegacyDevData() {
  if (app.isPackaged) return;

  const legacyDataPath = path.join(path.dirname(process.execPath), "data");
  const currentDataPath = getDataPath();
  if (path.resolve(legacyDataPath) === path.resolve(currentDataPath)) return;

  try {
    await fsP.access(legacyDataPath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.warn("[Main] Legacy dev data check failed", error);
    }
    return;
  }

  for (const name of ["profiles", "browser-data", "auth"]) {
    const source = path.join(legacyDataPath, name);
    const target = path.join(currentDataPath, name);

    try {
      await fsP.access(source);
    } catch (error) {
      if (error.code !== "ENOENT") {
        logger.warn(`[Main] Legacy dev data source check failed for ${name}`, error);
      }
      continue;
    }

    await fsP.mkdir(target, { recursive: true });
    const entries = await fsP.readdir(source, { withFileTypes: true });
    let copied = 0;

    for (const entry of entries) {
      const sourceEntry = path.join(source, entry.name);
      const targetEntry = path.join(target, entry.name);
      try {
        await fsP.access(targetEntry);
        continue;
      } catch (error) {
        if (error.code !== "ENOENT") {
          logger.warn(`[Main] Legacy dev data target check failed for ${entry.name}`, error);
          continue;
        }
      }

      await fsP.cp(sourceEntry, targetEntry, { recursive: true, force: false });
      copied++;
    }

    if (copied > 0) {
      logger.info(`[Main] Migrated ${copied} legacy dev data item(s) from ${name}`);
    }
  }
}

// ... (app lifecycle)

// ---------------------------------------------
// IPC Handlers - Authentication
// ---------------------------------------------
ipcMain.handle("browser:getRunning", async () => {
  if (!browserLauncher) return [];
  return browserLauncher.getRunningProfiles();
});
// ---------------------------------------------
// IPC Handlers - Settings (Defaults)
// ---------------------------------------------
function readDefaultsFileSafe() {
  try {
    const defaultsPath = path.join(app.getPath("userData"), "defaults.json");
    if (!fs.existsSync(defaultsPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(defaultsPath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    logger.warn("Failed to read defaults.json", error);
    return {};
  }
}

function writeDefaultsFileSafe(defaults) {
  const defaultsPath = path.join(app.getPath("userData"), "defaults.json");
  fs.writeFileSync(defaultsPath, JSON.stringify(defaults, null, 2), "utf8");
}

function isFridayBridgeEnabled() {
  const defaults = readDefaultsFileSafe();
  if (defaults.fridayBridge && typeof defaults.fridayBridge.enabled === "boolean") {
    return defaults.fridayBridge.enabled;
  }
  return true;
}

ipcMain.handle("settings:loadDefaults", async () => {
  try {
    const defaultsPath = path.join(app.getPath("userData"), "defaults.json");
    if (!fs.existsSync(defaultsPath)) {
      return null; // No defaults set
    }
    const data = fs.readFileSync(defaultsPath, "utf8");
    return JSON.parse(data);
  } catch (error) {
    logger.error("Failed to load defaults", error);
    return null;
  }
});

ipcMain.handle("settings:saveDefaults", async (event, defaults) => {
  try {
    assertPlainObject(defaults, "defaults");
    assertJsonSize(defaults, "defaults");
    writeDefaultsFileSafe(defaults);
    if (fridayBridge && defaults.fridayBridge && typeof defaults.fridayBridge.enabled === "boolean") {
      if (defaults.fridayBridge.enabled) {
        fridayBridge.start();
      } else {
        fridayBridge.stop();
      }
    }
    return true;
  } catch (error) {
    logger.error("Failed to save defaults", error);
    throw error;
  }
});

ipcMain.handle("fridayBridge:getStatus", async () => {
  const enabled = isFridayBridgeEnabled();
  if (!fridayBridge) {
    return { enabled, running: false };
  }
  return { enabled, ...fridayBridge.getStatus() };
});

ipcMain.handle("fridayBridge:setEnabled", async (event, enabled) => {
  const nextEnabled = Boolean(enabled);
  const defaults = readDefaultsFileSafe();
  defaults.fridayBridge = {
    ...(defaults.fridayBridge || {}),
    enabled: nextEnabled,
  };
  writeDefaultsFileSafe(defaults);

  if (fridayBridge) {
    if (nextEnabled) {
      fridayBridge.start();
    } else {
      fridayBridge.stop();
    }
    return { enabled: nextEnabled, ...fridayBridge.getStatus() };
  }
  return { enabled: nextEnabled, running: false };
});

function getProxyPoolPath() {
  return path.join(app.getPath("userData"), "proxy-pool.json");
}

function normalizeProxyPoolEntry(proxy, index) {
  if (!proxy || typeof proxy !== "object") return null;

  const host = typeof proxy.host === "string" ? proxy.host.trim() : "";
  const port = Number.parseInt(proxy.port, 10);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;

  const allowedTypes = new Set(["http", "https", "socks4", "socks5"]);
  const status = ["unchecked", "checking", "live", "dead"].includes(
    proxy.status,
  )
    ? proxy.status
    : "unchecked";

  return {
    id: Number.isInteger(proxy.id) ? proxy.id : index + 1,
    type: allowedTypes.has(proxy.type) ? proxy.type : "http",
    host,
    port,
    username: typeof proxy.username === "string" ? proxy.username : "",
    password: typeof proxy.password === "string" ? proxy.password : "",
    status: status === "checking" ? "unchecked" : status,
    ip: typeof proxy.ip === "string" ? proxy.ip : null,
    country: typeof proxy.country === "string" ? proxy.country : null,
    countryName:
      typeof proxy.countryName === "string" ? proxy.countryName : null,
    region: typeof proxy.region === "string" ? proxy.region : null,
    city: typeof proxy.city === "string" ? proxy.city : null,
    lat: Number.isFinite(proxy.lat) ? proxy.lat : null,
    lng: Number.isFinite(proxy.lng) ? proxy.lng : null,
    timezone: typeof proxy.timezone === "string" ? proxy.timezone : null,
    isp: typeof proxy.isp === "string" ? proxy.isp : null,
    org: typeof proxy.org === "string" ? proxy.org : null,
    locationDisplay:
      typeof proxy.locationDisplay === "string" ? proxy.locationDisplay : null,
    geoError: typeof proxy.geoError === "string" ? proxy.geoError : null,
    latency: Number.isFinite(proxy.latency) ? proxy.latency : null,
    assignedTo: Array.isArray(proxy.assignedTo) ? proxy.assignedTo : [],
  };
}

ipcMain.handle("proxy:loadPool", async () => {
  try {
    const poolPath = getProxyPoolPath();
    if (!fs.existsSync(poolPath)) return { success: true, proxies: [] };

    const data = JSON.parse(fs.readFileSync(poolPath, "utf8"));
    const proxies = Array.isArray(data)
      ? data.map(normalizeProxyPoolEntry).filter(Boolean)
      : [];

    return { success: true, proxies };
  } catch (error) {
    logger.error("Failed to load proxy pool", error);
    return { success: false, error: error.message, proxies: [] };
  }
});

ipcMain.handle("proxy:savePool", async (event, proxies) => {
  try {
    assertProxyBatch(proxies, "proxies");
    const normalized = proxies.map(normalizeProxyPoolEntry).filter(Boolean);

    fs.writeFileSync(
      getProxyPoolPath(),
      JSON.stringify(normalized, null, 2),
      "utf8",
    );
    return { success: true, count: normalized.length };
  } catch (error) {
    logger.error("Failed to save proxy pool", error);
    return { success: false, error: error.message };
  }
});

function getAssignedBuiltInCounts(profiles, builtIns) {
  const counts = {};
  for (const ext of builtIns) counts[ext.id] = 0;
  for (const profile of profiles) {
    const toggles = profile.defaultExtensions || {};
    for (const ext of builtIns) {
      if (toggles[ext.id] !== false && profile.storage?.allowExtensions !== false) {
        counts[ext.id] += 1;
      }
    }
  }
  return counts;
}

function getExtensionInventory(profiles = []) {
  const builtIn = listBuiltInExtensions();
  const assignedCounts = getAssignedBuiltInCounts(profiles, builtIn);
  const user = loadUserExtensionPool(getExtensionPoolPath()).map((ext) => ({
    ...ext,
    assignedTo: profiles
      .filter((profile) =>
        (profile.extensions || []).some(
          (profileExt) =>
            profileExt.id === ext.id ||
            path.resolve(profileExt.path || "").toLowerCase() ===
              path.resolve(ext.path).toLowerCase(),
        ),
      )
      .map((profile) => profile.id),
  }));

  return {
    success: true,
    builtIn: builtIn.map((ext) => ({
      ...ext,
      assignedCount: assignedCounts[ext.id] || 0,
    })),
    user,
  };
}

// IPC Handler - List built-in default extensions from the extensions/ folder
ipcMain.handle("extensions:getDefaults", async () => {
  try {
    return listBuiltInExtensions();
  } catch (error) {
    logger.error("Failed to list default extensions", error);
    return [];
  }
});

ipcMain.handle("extensions:loadPool", async () => {
  try {
    const profiles = await getAllProfilesSafe();
    return getExtensionInventory(profiles);
  } catch (error) {
    logger.error("Failed to load extension pool", error);
    return { success: false, error: error.message, builtIn: [], user: [] };
  }
});

ipcMain.handle("extensions:saveUserPool", async (event, extensions) => {
  try {
    assertArray(extensions, "extensions", 500);
    assertJsonSize(extensions, "extensions");
    const saved = saveUserExtensionPool(getExtensionPoolPath(), extensions);
    return { success: true, user: saved };
  } catch (error) {
    logger.error("Failed to save user extension pool", error);
    return { success: false, error: error.message, user: [] };
  }
});

// IPC Handler - Extension folder picker
ipcMain.handle("extensions:selectFolder", async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory"],
      title: "Select Chrome Extension Folder",
    });
    if (!result.canceled && result.filePaths[0]) {
      const extPath = result.filePaths[0];
      return addUserExtension(getExtensionPoolPath(), extPath);
    }
    return null;
  } catch (error) {
    logger.error("Extension folder selection failed", error);
    return null;
  }
});

ipcMain.handle("extensions:deleteUserExtension", async (event, extensionId) => {
  try {
    extensionId = assertString(extensionId, "extensionId", { maxLength: 512 });
    const pool = loadUserExtensionPool(getExtensionPoolPath());
    const deleted = pool.find((ext) => ext.id === extensionId);
    const nextPool = pool.filter((ext) => ext.id !== extensionId);
    saveUserExtensionPool(getExtensionPoolPath(), nextPool);

    if (deleted) {
      const profiles = await profileManager.getAllProfiles();
      let changed = false;
      const updatedProfiles = profiles.map((profile) => {
        const nextExtensions = (profile.extensions || []).filter(
          (ext) => ext.id !== extensionId && ext.path !== deleted.path,
        );
        if (nextExtensions.length === (profile.extensions || []).length) {
          return profile;
        }
        changed = true;
        return { ...profile, extensions: nextExtensions, updatedAt: new Date().toISOString() };
      });
      if (changed) await profileManager.saveProfiles(updatedProfiles);
    }

    return { success: true };
  } catch (error) {
    logger.error("Failed to delete user extension", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("auth:login", async (event, credentials) => {
  const { username, password } = assertCredentials(credentials);
  const result = await authManager.login(username, password);
  if (result.success) {
    // Switch profile storage to this user's isolated directory so that
    // profiles from a previously-logged-in account are never mixed in.
    const userId = result.user?.id ?? result.user?.name ?? "default";
    await profileManager.switchUser(getDataPath("profiles", String(userId)));
    remoteProfileCache.clear();
    sendAuthStateChanged(result.user ?? authManager.getUser());

    // Redirect to Dashboard
    mainWindow.loadFile(path.join(__dirname, "ui", "dist", "index.html"));
    mainWindow.setSize(1200, 800);
    mainWindow.center();
  }
  return result;
});

ipcMain.handle(
  "auth:register",
  async (event, credentials) => {
    const { username, email, password } = assertCredentials(credentials);
    return await authManager.register(username, email, password);
  },
);

ipcMain.handle("auth:logout", async () => {
  // Close any open browser sessions belonging to the current user
  try {
    await browserLauncher.closeAll();
  } catch (error) {
    logger.warn("[Main] Failed to close browsers on logout", error);
  }

  authManager.logout();

  // Invalidate the in-memory profile cache and remote profile cache so the
  // next account that logs in starts completely fresh.
  profileManager.cache = null;
  remoteProfileCache.clear();
  sendAuthStateChanged(null);

  mainWindow.loadFile(path.join(__dirname, "ui", "dist", "login.html"));
  mainWindow.maximize();
});

ipcMain.handle("auth:get-user", () => {
  return authManager.getUser();
});

ipcMain.handle("auth:update-user", async (e, data) => {
  assertPlainObject(data, "user data");
  assertJsonSize(data, "user data", 64 * 1024);
  const result = await authManager.updateUser(data);
  if (result?.success) {
    sendAuthStateChanged(authManager.getUser() ?? result.user ?? null);
  }
  return result;
});

ipcMain.handle("sync:getRemoteProfiles", async () => {
  const remoteProfiles = await syncManager.getRemoteProfiles();
  const localProfiles = await profileManager.getAllProfiles();

  // Merge local-only extensions back into remote profiles + cache server data
  if (Array.isArray(remoteProfiles)) {
    return remoteProfiles.map((remote) => {
      let effectiveProfile = null;
      try {
        effectiveProfile = extractServerProfile(remote);
      } catch (error) {
        logger.warn("[Main] Failed to extract remote profile", error);
      }
      const local = localProfiles.find((p) => p.id === remote.id);
      effectiveProfile = chooseFreshProfile(local, effectiveProfile);
      cacheProfile(effectiveProfile);
      return applyProfileToRemote(remote, effectiveProfile);
    });
  }
  return remoteProfiles;
});

ipcMain.handle(
  "sync:getRemoteProfilesPage",
  async (event, pageArgs) => {
    const { page, perPage } = assertPageArgs(pageArgs);
    const result = await syncManager.getRemoteProfilesPage(page, perPage);
    const localProfiles = await profileManager.getAllProfiles();

    // Merge local-only extensions back into remote profiles + cache server data
    if (result && Array.isArray(result.data)) {
      result.data = result.data.map((remote) => {
        let effectiveProfile = null;
        try {
          effectiveProfile = extractServerProfile(remote);
        } catch (error) {
          logger.warn("[Main] Failed to extract remote profile", error);
        }
        const local = localProfiles.find((p) => p.id === remote.id);
        effectiveProfile = chooseFreshProfile(local, effectiveProfile);
        cacheProfile(effectiveProfile);
        return applyProfileToRemote(remote, effectiveProfile);
      });
    }
    return result;
  },
);

ipcMain.handle("sync:syncProfileMetadata", async (event, profile) => {
  try {
    assertProfileData(profile, "profile");
    assertProfileId(profile.id, "profile.id");
    const ok = await syncManager.syncProfileMetadata(profile);
    if (ok) cacheProfile(profile);
    return ok
      ? { success: true }
      : { success: false, error: "Cloud metadata sync failed" };
  } catch (e) {
    console.error("Sync metadata failed:", e);
    return { success: false, error: e.message };
  }
});

ipcMain.handle(
  "sync:shareProfile",
  async (event, payload) => {
    try {
      assertPlainObject(payload, "share payload");
      const profileId = assertProfileId(payload.profileId);
      const username = assertUsername(payload.username);
      const permission = assertPermission(payload.permission);
      const result = await syncManager.shareProfile(profileId, username, permission);
      const updatedProfile = await updateLocalSharing(profileId, (sharing) => {
        const next = ProfileSchema.normalizeSharing({
          ...sharing,
          sharedWith: [
            ...sharing.sharedWith.filter((entry) => sharingIdentity(entry) !== sharingIdentity(result.username)),
            { username: result.username, permission: result.permission },
          ],
        });
        return next;
      });
      return { ...result, profile: updatedProfile };
    } catch (e) {
      console.error("Share profile failed:", e);
      throw e;
    }
  },
);

// IPC Handlers - Browser Control

// Get the app root directory (portable)
const appRoot = path.dirname(process.execPath).includes("node_modules")
  ? __dirname
  : path.dirname(process.execPath);

const APP_VERSION_URL =
  "https://raw.githubusercontent.com/hop09/hbrowser-server/refs/heads/main/version.txt";

function fetchJson(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          "User-Agent": `HSBrowser/${app.getVersion()}`,
          Accept: "application/json,text/plain,*/*",
        },
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          fetchJson(nextUrl, timeoutMs).then(resolve, reject);
          return;
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`Version check failed with HTTP ${res.statusCode}`));
          return;
        }

        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error("Version check returned invalid JSON"));
          }
        });
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("Version check timed out"));
    });
    req.on("error", reject);
  });
}

function normalizeVersionCheck(data) {
  const latestVersion =
    data?.version === undefined || data?.version === null
      ? ""
      : String(data.version).trim();

  return {
    success: true,
    status: data?.status === true,
    currentVersion: app.getVersion(),
    latestVersion,
    updateRequired: data?.update_required === true,
    raw: data || null,
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 380,
    minWidth: 420,
    minHeight: 380,
    resizable: false,
    frame: false,
    titleBarStyle: "hidden",
    backgroundColor: "#f8f9fa",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
    },
    icon: path.join(__dirname, "assets", "app", "icon.png"),
  });

  // Always start with splash screen
  mainWindow.loadFile(path.join(__dirname, "ui", "splash.html"));
  mainWindow.center();
  mainWindow.show();

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  // Handle window resizing based on which page is loaded. Only allow the
  // app's own local pages to navigate the main window.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedAppNavigation(url)) {
      event.preventDefault();
      logger.warn(`[Main] Blocked main-window navigation to ${url}`);
      return;
    }
    resizeForPage(url);
  });

  mainWindow.webContents.on("did-navigate", (event, url) => {
    resizeForPage(url);
  });

  // Open DevTools in development
  if (process.argv.includes("--dev")) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function isAllowedAppNavigation(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "file:") return false;
    const pathname = decodeURIComponent(parsed.pathname).replace(/\\/g, "/");
    return (
      pathname.endsWith("/ui/splash.html") ||
      pathname.endsWith("/ui/dist/index.html") ||
      pathname.endsWith("/ui/dist/login.html")
    );
  } catch (_) {
    return false;
  }
}

function resizeForPage(url) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (url.includes("login.html")) {
    mainWindow.setMinimumSize(900, 600);
    mainWindow.setResizable(true);
    mainWindow.setSize(1200, 800);
    mainWindow.center();
    mainWindow.maximize();
  } else if (url.includes("index.html")) {
    mainWindow.setMinimumSize(900, 600);
    mainWindow.setResizable(true);
    mainWindow.setSize(1200, 800);
    mainWindow.center();
  }
}

// App lifecycle
app.whenReady().then(async () => {
  await initialize();
  createWindow();

  checkAndSetupChromium().catch((error) => {
    logger.error("[Main] Browser engine setup failed", error);
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("before-quit", () => {
  if (fridayBridge) {
    fridayBridge.stop();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// IPC Handlers - Window Controls
ipcMain.handle("window:minimize", () => mainWindow.minimize());
ipcMain.handle("window:maximize", () => {
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});
ipcMain.handle("window:close", () => mainWindow.close());

// IPC Handlers - Profile Management
ipcMain.handle("profiles:getAll", async () => {
  const profiles = await profileManager.getAllProfiles();
  return profiles.map(normalizeProfileExtensions);
});

ipcMain.handle("profiles:get", async (event, id) => {
  return normalizeProfileExtensions(await profileManager.getProfile(assertProfileId(id, "id")));
});

ipcMain.handle("profiles:share", async (event, profileId, username, permission = "read") => {
  profileId = assertProfileId(profileId);
  username = assertUsername(username);
  permission = assertPermission(permission);
  const result = await syncManager.shareProfile(profileId, username, permission);
  const updatedProfile = await updateLocalSharing(profileId, (sharing) => ProfileSchema.normalizeSharing({
    ...sharing,
    sharedWith: [
      ...sharing.sharedWith.filter((entry) => sharingIdentity(entry) !== sharingIdentity(result.username)),
      { username: result.username, permission: result.permission },
    ],
  }));
  return { ...result, profile: updatedProfile };
});

ipcMain.handle("profiles:unshare", async (event, profileId, email) => {
  profileId = assertProfileId(profileId);
  email = assertUsername(email, "email");
  const result = await syncManager.unshareProfile(profileId, email);
  const updatedProfile = await updateLocalSharing(profileId, (sharing) => ProfileSchema.normalizeSharing({
    ...sharing,
    sharedWith: sharing.sharedWith.filter((entry) => sharingIdentity(entry) !== sharingIdentity(result.username)),
  }));
  return { ...result, profile: updatedProfile };
});

ipcMain.handle("profiles:update", async (event, id, profileData) => {
  id = assertProfileId(id, "id");
  assertProfileData(profileData);
  const updatedProfile = await profileManager.updateProfile(id, profileData);
  await syncExtensionAssignmentsFromProfiles();
  const syncOk = await syncManager.syncProfileMetadata(updatedProfile);
  cacheProfile(updatedProfile);
  return {
    ...updatedProfile,
    syncState: syncOk ? "synced" : "sync_failed",
    syncError: syncOk ? null : "Cloud metadata sync failed",
  };
});

ipcMain.handle("profiles:create", async (event, profileData) => {
  assertProfileData(profileData);
  const newProfile = await profileManager.createProfile({
    ...profileData,
    defaultExtensions: {
      ...getBuiltInDefaultsMap(),
      ...(profileData.defaultExtensions || {}),
      "fingerprint-spoofer": false,
    },
  });
  await syncExtensionAssignmentsFromProfiles();
  const syncOk = await syncManager.syncProfileMetadata(newProfile);
  cacheProfile(newProfile);
  return {
    ...newProfile,
    syncState: syncOk ? "synced" : "sync_failed",
    syncError: syncOk ? null : "Cloud metadata sync failed",
  };
});

ipcMain.handle("profiles:delete", async (event, id) => {
  id = assertProfileId(id, "id");
  // 1. Try to delete from cloud first (since we are in Cloud-First/Hybrid mode)
  let cloudDeleted = false;
  let cloudError = null;
  try {
    cloudDeleted = await syncManager.deleteRemoteProfile(id);
    if (!cloudDeleted) {
      cloudError = "Cloud delete returned failure";
      logger.warn(`[Delete] Cloud delete failed for profile ${id}`);
    }
  } catch (err) {
    cloudError = err.message;
    logger.warn(`[Delete] Cloud delete threw for profile ${id}:`, err.message);
  }

  // 2. Try to delete locally
  let localDeleted = false;
  try {
    await profileManager.deleteProfile(id);
    localDeleted = true;
  } catch (error) {
    logger.warn(
      "Local profile delete failed (might not exist locally):",
      error.message,
    );
  }

  if (!localDeleted && !cloudDeleted) {
    return {
      success: false,
      error: cloudError || "Profile could not be deleted",
    };
  }

  return {
    success: true,
    localDeleted,
    cloudDeleted,
    // If cloud delete failed, caller can warn user that the profile may reappear on sync
    cloudError: cloudDeleted ? null : cloudError,
  };
});

ipcMain.handle("profiles:duplicate", async (event, id) => {
  const duplicate = await profileManager.duplicateProfile(assertProfileId(id, "id"));
  await syncExtensionAssignmentsFromProfiles();
  const syncOk = await syncManager.syncProfileMetadata(duplicate);
  cacheProfile(duplicate);
  return {
    ...duplicate,
    syncState: syncOk ? "synced" : "sync_failed",
    syncError: syncOk ? null : "Cloud metadata sync failed",
  };
});

ipcMain.handle("profiles:export", async (event, id) => {
  id = assertProfileId(id, "id");
  const profile = await profileManager.getProfile(id);
  if (!profile) throw new Error("Profile not found");
  const { filePath } = await dialog.showSaveDialog({
    defaultPath: `profile-${profile.name}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (filePath) {
    await profileManager.exportProfile(id, filePath);
    return true;
  }
  return false;
});

ipcMain.handle("profiles:import", async () => {
  const { filePaths } = await dialog.showOpenDialog({
    filters: [{ name: "JSON", extensions: ["json"] }],
    properties: ["openFile"],
  });
  if (filePaths && filePaths[0]) {
    const imported = await profileManager.importProfile(filePaths[0]);
    await syncExtensionAssignmentsFromProfiles();
    const syncOk = await syncManager.syncProfileMetadata(imported);
    cacheProfile(imported);
    return {
      ...imported,
      syncState: syncOk ? "synced" : "sync_failed",
      syncError: syncOk ? null : "Cloud metadata sync failed",
    };
  }
  return null;
});

// IPC Handlers - Cookie Management (read cookies.json from browser data dir)
ipcMain.handle("cookies:get", async (event, profileId) => {
  profileId = assertProfileId(profileId);
  try {
    const fsP = require("fs").promises;
    const cookiesPath = path.join(
      getBrowserDataPath(profileId),
      "Default",
      "cookies.json",
    );
    const data = await fsP.readFile(cookiesPath, "utf8");
    const cookies = JSON.parse(data);
    if (Array.isArray(cookies) && cookies.length > 0) return cookies;
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.warn(`[Main] Failed to read cookies.json for ${profileId}`, error);
    }
  }

  // Fallback: check profile.cookies from metadata
  try {
    const profile = await profileManager.getProfile(profileId);
    if (
      profile &&
      Array.isArray(profile.cookies) &&
      profile.cookies.length > 0
    ) {
      return profile.cookies;
    }
  } catch (error) {
    logger.warn(`[Main] Failed to load profile cookie fallback for ${profileId}`, error);
  }

  return [];
});

ipcMain.handle("cookies:save", async (event, profileId, cookies) => {
  try {
    profileId = assertProfileId(profileId);
    assertCookies(cookies);
    const fsP = require("fs").promises;
    const defaultDir = path.join(getBrowserDataPath(profileId), "Default");
    await fsP.mkdir(defaultDir, { recursive: true });
    const cookiesPath = path.join(defaultDir, "cookies.json");
    await fsP.writeFile(cookiesPath, JSON.stringify(cookies, null, 2), "utf8");

    const profile = await profileManager.getProfile(profileId);
    if (profile) {
      const updatedProfile = await profileManager.updateProfile(profileId, {
        cookies: Array.isArray(cookies) ? cookies : [],
      });
      const syncOk = await syncManager.syncProfileMetadata(updatedProfile);
      cacheProfile(updatedProfile);
      return {
        success: true,
        syncState: syncOk ? "synced" : "sync_failed",
        syncError: syncOk ? null : "Cloud metadata sync failed",
      };
    }

    return { success: true, syncState: "local_only" };
  } catch (err) {
    console.error("Failed to save cookies:", err);
    return { success: false, error: err.message };
  }
});

// IPC Handlers - Cache Management
ipcMain.handle("cache:getSize", async () => {
  return await profileManager.getCacheSize();
});

ipcMain.handle("cache:clearAll", async () => {
  return await profileManager.clearAllCaches();
});

// Detailed cache breakdown per category
ipcMain.handle("cache:getDetails", async () => {
  const fsP = require("fs").promises;

  async function dirSize(dirPath) {
    let total = 0;
    try {
      const entries = await fsP.readdir(dirPath, { withFileTypes: true });
      for (const e of entries) {
        const p = path.join(dirPath, e.name);
        if (e.isDirectory()) total += await dirSize(p);
        else if (e.isFile()) {
          try {
            total += (await fsP.stat(p)).size;
          } catch (error) {
            if (error.code !== "ENOENT") {
              logger.warn(`[Main] Failed to stat cache file ${p}`, error);
            }
          }
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        logger.warn(`[Main] Failed to read cache directory ${dirPath}`, error);
      }
    }
    return total;
  }

  function fmt(bytes) {
    if (bytes === 0) return "0 B";
    const k = 1024,
      sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  }

  // 1) Profile browser data
  const browserDataPath = getDataPath("browser-data");
  let profileDataSize = 0,
    profileCount = 0;
  try {
    const entries = await fsP.readdir(browserDataPath, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory()) {
        profileCount++;
        profileDataSize += await dirSize(path.join(browserDataPath, e.name));
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.warn("[Main] Failed to read browser data cache details", error);
    }
  }

  // 2) Bundled ix engine
  const ixEnginePath = getIxEnginePath();
  let ixSize = 0;
  let ixInstalled = false;
  try {
    await fsP.access(getIxEnginePath("chrome.exe"));
    ixInstalled = true;
    ixSize = await dirSize(ixEnginePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      logger.warn("[Main] Failed to check bundled ix engine", error);
    }
  }
  const engines = {
    ix: {
      installed: ixInstalled,
      size: ixSize,
      formatted: fmt(ixSize),
      path: ixEnginePath,
    },
  };

  // 3) Electron app caches
  const appCacheDirs = [
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "blob_storage",
    "Local Storage",
    "Session Storage",
    "Network",
    "SharedStorage",
    "Shared Dictionary",
    "logs",
  ];
  let appCacheSize = 0;
  const dataRoot = getDataPath();
  for (const dir of appCacheDirs) {
    appCacheSize += await dirSize(path.join(dataRoot, dir));
  }

  return {
    profileData: {
      size: profileDataSize,
      formatted: fmt(profileDataSize),
      count: profileCount,
    },
    engines,
    appCache: { size: appCacheSize, formatted: fmt(appCacheSize) },
  };
});

// Clear only profile browser data
ipcMain.handle("cache:clearBrowserData", async () => {
  return await profileManager.clearAllCaches();
});

// Clear Electron app caches
ipcMain.handle("cache:clearAppCache", async () => {
  const fsP = require("fs").promises;

  const appCacheDirs = [
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "blob_storage",
    "Local Storage",
    "Session Storage",
    "Network",
    "SharedStorage",
    "Shared Dictionary",
    "logs",
  ];
  let cleared = 0;
  const failures = [];
  const dataRoot = getDataPath();
  for (const dir of appCacheDirs) {
    const p = path.join(dataRoot, dir);
    try {
      await fsP.rm(p, { recursive: true, force: true });
      cleared++;
    } catch (error) {
      failures.push({ dir, error: error.message || String(error) });
      console.warn(`[Cache] Failed to clear app cache dir ${dir}:`, error);
    }
  }
  return {
    success: failures.length === 0,
    cleared,
    failures,
    error: failures.length ? `Failed to clear ${failures.length} app cache folder(s)` : null,
  };
});

// IPC Handlers - Browser Control

// IPC Handlers - Browser Control
function hasProxyForDetection(proxyConfig) {
  return !!(
    proxyConfig &&
    proxyConfig.enabled !== false &&
    proxyConfig.host &&
    proxyConfig.port
  );
}

async function detectGeoForProxyOrDirect(proxyConfig) {
  if (!hasProxyForDetection(proxyConfig)) {
    return await geoLocationService.detectCurrentIP();
  }

  const normalizedProxy = geoLocationService.normalizeProxyConfig(proxyConfig);
  if (!normalizedProxy) {
    throw new Error("Invalid proxy configuration for IP detection");
  }

  return await geoLocationService.detectIP(normalizedProxy);
}

ipcMain.handle("browser:launch", async (event, profileId) => {
  try {
    profileId = assertProfileId(profileId);
    // Auto-detect fingerprint before launch if modes are set to 'auto'
    try {
      const profile = await profileManager.getProfile(profileId);
      if (profile && profile.fingerprint) {
        const fp = profile.fingerprint;
        const needsAutoDetect =
          fp.languagesMode === "auto" ||
          fp.timezoneMode === "auto" ||
          fp.geolocationMode === "auto";

        if (needsAutoDetect) {
          logger.info(
            `[Main] Auto-detecting fingerprint for profile ${profileId} based on IP...`,
          );
          let geoData;
          try {
            geoData = await detectGeoForProxyOrDirect(profile.proxy);
          } catch (geoErr) {
            logger.warn(
              "[Main] Auto-detect geo failed, using existing values:",
              geoErr.message,
            );
          }

          if (geoData) {
            let updated = false;
            if (fp.timezoneMode === "auto" && geoData.timezone) {
              fp.timezone = geoData.timezone;
              updated = true;
            }
            if (fp.languagesMode === "auto" && geoData.languages) {
              fp.language = geoData.language || geoData.languages[0];
              fp.languages = geoData.languages;
              updated = true;
            }
            if (
              fp.geolocationMode === "auto" &&
              geoData.lat != null &&
              geoData.lng != null
            ) {
              fp.geolocation = {
                enabled: true,
                mode: "custom",
                latitude: geoData.lat,
                longitude: geoData.lng,
                accuracy: geoData.accuracy || 30,
              };
              updated = true;
            }
            if (updated) {
              profile.fingerprint = fp;
              const updatedProfile = await profileManager.updateProfile(profileId, profile);
              const syncOk = await syncManager.syncProfileMetadata(updatedProfile);
              cacheProfile(updatedProfile);
              logger.info(
                `[Main] Auto-detected fingerprint applied: TZ=${fp.timezone}, Lang=${fp.language}, sync=${syncOk ? "ok" : "failed"}`,
              );
            }
          }
        }
      }
    } catch (autoErr) {
      logger.warn(
        "[Main] Auto-detect fingerprint step failed (non-fatal):",
        autoErr.message,
      );
    }

    if (browserLauncher.isRunning(profileId)) {
      await browserLauncher.focusProfile(profileId);
      return { success: true, alreadyRunning: true, focused: true };
    }

    await browserLauncher.launch(profileId);
    return { success: true };
  } catch (error) {
    if (error.message.includes("Profile not found")) {
      logger.info(
        `[Main] Profile ${profileId} not found locally. Attempting to restore from cloud...`,
      );
      try {
        // Fetch specific profile from cloud list
        const remoteProfiles = await syncManager.getRemoteProfiles();
        const remoteProfile = remoteProfiles.find((p) => p.id === profileId);

        if (remoteProfile) {
          logger.info(`[Main] Found remote profile ${profileId}. Restoring...`);
          logger.info(
            `[Main] RAW Remote Profile:`,
            JSON.stringify(remoteProfile, null, 2),
          );

          let profileData = null;

          // Strategy 1: 'metadata' as Object
          if (
            remoteProfile.metadata &&
            typeof remoteProfile.metadata === "object" &&
            !Array.isArray(remoteProfile.metadata)
          ) {
            profileData = remoteProfile.metadata;
          }
          // Strategy 2: 'metadata' as String (JSON)
          else if (
            remoteProfile.metadata &&
            typeof remoteProfile.metadata === "string"
          ) {
            try {
              profileData = JSON.parse(remoteProfile.metadata);
              logger.info("[Main] Parsed metadata from string.");
            } catch (e) {
              logger.error("[Main] Failed to parse metadata string:", e);
            }
          }
          // Strategy 3: 'data' property?
          else if (remoteProfile.data) {
            profileData = remoteProfile.data;
            logger.info('[Main] Used "data" property.');
          }
          // Fallback: Use the wrapper itself (if it contains flattened props)
          else {
            profileData = remoteProfile;
            logger.warn("[Main] Falling back to remoteProfile wrapper.");
          }

          // Merge if needed (ensure ID is correct)
          if (!profileData) profileData = remoteProfile;

          logger.info(
            "[Main] Restoring profile data keys:",
            Object.keys(profileData),
          );
          if (profileData.fingerprint) {
            logger.info(
              "[Main] - Fingerprint found:",
              Object.keys(profileData.fingerprint),
            );
          } else {
            logger.warn("[Main] - No fingerprint found in extracted data!");
          }

          // Ensure ID is preserved
          profileData.id = profileId;
          // Ensure Name is preserved if missing
          if (!profileData.name && remoteProfile.name)
            profileData.name = remoteProfile.name;

          await profileManager.createProfile(profileData);

          // Retry launch
          await browserLauncher.launch(profileId);
          return { success: true };
        } else {
          logger.warn(`[Main] Profile ${profileId} not found on cloud either.`);
        }
      } catch (restoreError) {
        logger.error(`[Main] Failed to restore profile`, restoreError);
      }
    }
    logger.error(`[Main] Browser launch failed for ${profileId}`, error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("browser:close", async (event, profileId) => {
  try {
    await browserLauncher.close(assertProfileId(profileId));
    return { success: true };
  } catch (error) {
    logger.error(`[Main] Failed to close browser for ${profileId}`, error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("browser:focus", async (event, profileId) => {
  try {
    const info = await browserLauncher.focusProfile(assertProfileId(profileId));
    return { success: true, ...info };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("browser:isRunning", async (event, profileId) => {
  return browserLauncher.isRunning(assertProfileId(profileId));
});

ipcMain.handle("browser:cleanup", async () => {
  return await browserLauncher.closeAll();
});

// IPC Handlers - Chromium Management
ipcMain.handle("chromium:status", async () => {
  const installed = await chromiumManager.isInstalled();
  return {
    installed,
    version: installed ? "142-0502" : null,
    path: chromiumManager.getExecutablePath(),
  };
});

ipcMain.handle("chromium:download", async () => {
  const wasInstalled = await chromiumManager.isInstalled();
  try {
    const result = await chromiumManager.ensureInstalled();
    if (result && wasInstalled) {
      sendToRenderer("chromium-download-complete", {
        stage: "complete",
        percent: 100,
        message: "Browser engine ready.",
      });
    }
    return result;
  } catch (error) {
    sendToRenderer(
      "chromium-download-error",
      error.message || "Browser engine download failed",
    );
    throw error;
  }
});

ipcMain.handle("chromium:getEnginesStatus", async () => {
  return chromiumManager.getEnginesStatus();
});

ipcMain.handle("app:checkVersion", async () => {
  try {
    const data = await fetchJson(APP_VERSION_URL);
    return normalizeVersionCheck(data);
  } catch (error) {
    logger.warn("Version check failed", error.message || error);
    return {
      success: false,
      status: false,
      currentVersion: app.getVersion(),
      latestVersion: "",
      updateRequired: false,
      error: error.message || "Version check failed",
    };
  }
});

// IPC Handlers - Geolocation Detection
ipcMain.handle("geo:detect", async () => {
  try {
    const data = await geoLocationService.detectCurrentIP();
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// IPC Handlers - Geolocation through Proxy
ipcMain.handle("geo:detectThroughProxy", async (event, proxyConfig) => {
  try {
    assertProxyConfig(proxyConfig);
    if (!hasProxyForDetection(proxyConfig)) {
      throw new Error("Proxy host and port are required");
    }
    const data = await detectGeoForProxyOrDirect(proxyConfig);

    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// IPC Handlers - Proxy Management
ipcMain.handle("proxy:check", async (event, proxyConfig) => {
  try {
    assertProxyConfig(proxyConfig);
    const ProxyChecker = require("./src/utils/proxy-checker");
    const proxyChecker = new ProxyChecker();
    const result = await proxyChecker.checkProxy(proxyConfig);
    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("proxy:parseList", async (event, text) => {
  try {
    text = assertString(text, "proxy list", { maxLength: 1024 * 1024, trim: false });
    const ProxyChecker = require("./src/utils/proxy-checker");
    const proxyChecker = new ProxyChecker();
    const proxies = proxyChecker.parseProxyList(text);
    return { success: true, proxies };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle("proxy:checkMany", async (event, proxies) => {
  try {
    assertProxyBatch(proxies);
    const ProxyChecker = require("./src/utils/proxy-checker");
    const proxyChecker = new ProxyChecker();

    const results = await proxyChecker.checkProxies(proxies, (progress) => {
      mainWindow.webContents.send("proxy:checkProgress", progress);
    });

    return { success: true, results };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Helper function to get data file path (handles dev + packaged mode)
function getDataFilePath(filename) {
  const fs = require("fs");
  // 1. Check resources folder (packaged app)
  if (app.isPackaged && process.resourcesPath) {
    const resourcePath = path.join(process.resourcesPath, "data", filename);
    if (fs.existsSync(resourcePath)) return resourcePath;
  }
  // 2. Check userData folder
  try {
    const userDataPath = path.join(app.getPath("userData"), filename);
    if (fs.existsSync(userDataPath)) return userDataPath;
  } catch (e) {
    /* app not ready */
  }
  // 3. Development mode - data folder next to main.js
  return path.join(__dirname, "data", filename);
}

// Locale data handler
ipcMain.handle("locale:getData", async () => {
  try {
    const fs = require("fs");
    const localeDataPath = getDataFilePath("locale-data.json");
    const data = JSON.parse(fs.readFileSync(localeDataPath, "utf8"));
    return { success: true, data };
  } catch (error) {
    console.error("[Main] Failed to load locale data:", error.message);
    return { success: false, error: error.message };
  }
});

// IPC Handlers - Fingerprint Management
function platformFromOs(os) {
  const normalized = String(os || "").toLowerCase();
  if (normalized === "macos" || normalized === "mac") return "MacIntel";
  if (normalized === "linux") return "Linux x86_64";
  if (normalized === "windows" || normalized === "win32") return "Win32";
  return null;
}

ipcMain.handle(
  "fingerprint:generateFromIP",
  async (event, requestOrProxyConfig) => {
    try {
      const FingerprintManager = require("./src/browser/fingerprint");
      const fingerprintManager = new FingerprintManager();
      const request = requestOrProxyConfig || {};
      assertPlainObject(request, "fingerprint request");
      assertJsonSize(request, "fingerprint request", 64 * 1024);
      const proxyConfig = request.proxyConfig || request;
      if (hasProxyForDetection(proxyConfig)) assertProxyConfig(proxyConfig);
      const platform = request.platform || platformFromOs(request.os);
      const browser = request.browser || "chrome";

      // Detect IP location (through proxy if provided)
      const geoData = await detectGeoForProxyOrDirect(proxyConfig);

      // Generate fingerprint with location-based settings
      const fingerprint = fingerprintManager.generateRandomFingerprint({
        platform,
        browser,
      });

      // Override with location-detected values
      fingerprint.timezone = geoData.timezone;
      fingerprint.language = geoData.language;
      fingerprint.languages = geoData.languages;
      fingerprint.geolocation = {
        enabled: true,
        mode: "custom",
        latitude: geoData.lat,
        longitude: geoData.lng,
        accuracy: geoData.accuracy,
      };

      return {
        success: true,
        fingerprint,
        geoData: {
          ip: geoData.ip,
          country: geoData.country,
          countryName: geoData.countryName,
          city: geoData.city,
          timezone: geoData.timezone,
          timezoneSource: geoData.timezoneSource,
          timezoneDisplay: geoData.timezoneDisplay,
          timezoneOffset: geoData.timezoneOffset,
          language: geoData.language,
          languages: geoData.languages,
          locale: geoData.locale,
          locationDisplay: geoData.locationDisplay,
          lat: geoData.lat,
          lng: geoData.lng,
        },
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  },
);

ipcMain.handle("fingerprint:refresh", async () => {
  try {
    const FingerprintManager = require("./src/browser/fingerprint");
    const fingerprintManager = new FingerprintManager();
    const fingerprint = fingerprintManager.generateRandomFingerprint();
    return { success: true, fingerprint };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle(
  "fingerprint:generateForOS",
  async (event, platform, browser = "chrome") => {
    try {
      platform = assertString(platform, "platform", { maxLength: 64 });
      browser = assertString(browser, "browser", { maxLength: 64 });
      const FingerprintManager = require("./src/browser/fingerprint");
      const fingerprintManager = new FingerprintManager();
      const ua = fingerprintManager.getRandomUserAgentForPlatformAndBrowser(
        platform,
        browser,
      );
      return {
        success: true,
        userAgent: ua.ua,
        platform: ua.platform,
        vendor: ua.vendor || "Google Inc.",
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  },
);

ipcMain.handle("fingerprint:getLocaleData", async () => {
  try {
    const FingerprintManager = require("./src/browser/fingerprint");
    const fingerprintManager = new FingerprintManager();
    return {
      success: true,
      data: {
        timezones: fingerprintManager.getTimezones(),
        languages: fingerprintManager.getLanguages(),
        screenResolutions: fingerprintManager.getScreenResolutions(),
        webglConfigs: fingerprintManager.getWebGLConfigs(),
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
async function checkAndSetupChromium() {
  if (await chromiumManager.isInstalled()) {
    return true;
  }

  try {
    await chromiumManager.ensureInstalled();
    return true;
  } catch (error) {
    const message = `142-0502 engine is missing and automatic download failed: ${error.message}`;
    console.error("[Main]", message);
    sendToRenderer("chromium-download-error", message);
    dialog.showErrorBox("Browser Engine Download Failed", message);
    return false;
  }
}
