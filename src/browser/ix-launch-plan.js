const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const IX_ALPHABET =
  "hTy1bfRJz4nLPcBCO7WtmNIaGvVeul5Zo8kq32UxrYw_-0gsjp96SDFXQiEMKdHA";

function md5(value) {
  return crypto.createHash("md5").update(String(value)).digest("hex");
}

function encodeProtectedText(jsonText) {
  const base64 = Buffer.from(jsonText).toString("base64");
  let encoded = "";
  for (const ch of base64) {
    const index = BASE64_ALPHABET.indexOf(ch);
    encoded += index === -1 ? ch : IX_ALPHABET[index];
  }
  return encoded;
}

function isProtectedText(value) {
  return (
    typeof value === "string" &&
    value.length > 20 &&
    !value.trimStart().startsWith("{") &&
    /^[A-Za-z0-9_-]+={0,2}$/.test(value.trim())
  );
}

function toProtectedBlob(value) {
  if (value === undefined || value === null) return "";
  if (isProtectedText(value)) return value;
  return encodeProtectedText(
    typeof value === "string" ? value : JSON.stringify(value),
  );
}

function toPlainBlob(value) {
  if (value === undefined || value === null) return "";
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function writeProfileBlob(profileDir, profileId, suffix, value, written, options = {}) {
  if (value === undefined || value === null) return null;
  const file = path.join(profileDir, md5(`${profileId}${suffix}`));
  fs.writeFileSync(
    file,
    options.protected ? toProtectedBlob(value) : toPlainBlob(value),
  );
  written.push({ suffix, file, protected: Boolean(options.protected) });
  return file;
}

function formatValue(value) {
  if (typeof value === "boolean") return value ? "1" : "0";
  if (Array.isArray(value)) return value.filter(Boolean).join(",");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function addSwitch(args, name, value) {
  if (value === undefined || value === null || value === "") return;
  const prefix = name.startsWith("--") ? name : `--${name}`;
  if (args.some((arg) => arg === prefix || arg.startsWith(`${prefix}=`))) return;
  args.push(`${prefix}=${formatValue(value)}`);
}

function addFlag(args, name, enabled) {
  if (!enabled) return;
  const flag = name.startsWith("--") ? name : `--${name}`;
  if (!args.includes(flag)) args.push(flag);
}

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function getPath(source, dottedPath) {
  return dottedPath.split(".").reduce((current, key) => {
    if (current === undefined || current === null) return undefined;
    return current[key];
  }, source);
}

function pick(fp, paths) {
  for (const item of paths) {
    const value = getPath(fp, item);
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function compact(value) {
  if (Array.isArray(value)) {
    const arr = value.map(compact).filter((item) => item !== undefined);
    return arr.length ? arr : undefined;
  }
  if (!value || typeof value !== "object") return value;

  const out = {};
  for (const [key, item] of Object.entries(value)) {
    const next = compact(item);
    if (next !== undefined && next !== null && next !== "") out[key] = next;
  }
  return Object.keys(out).length ? out : undefined;
}

function screenSize(screen) {
  if (!screen || typeof screen !== "object") return undefined;
  const width = firstDefined(screen.width, screen.screen_width);
  const height = firstDefined(screen.height, screen.screen_height);
  return width && height ? `${width},${height}` : undefined;
}

function geolocationSetting(geo) {
  if (!geo || typeof geo !== "object") return geo;
  return compact({
    latitude: firstDefined(geo.latitude, geo.lat),
    longitude: firstDefined(geo.longitude, geo.lon, geo.lng),
    accuracy: geo.accuracy,
    permission: geo.permission,
  });
}

function webgpuSetting(webgpu) {
  if (!webgpu || typeof webgpu !== "object") return webgpu;
  return compact({
    vendor: webgpu.vendor,
    architecture: webgpu.architecture,
    device: webgpu.device,
    description: webgpu.description,
    driver: webgpu.driver,
  });
}

function buildStaticConfig(fp, openInfo) {
  if (typeof openInfo.static === "string") return openInfo.static;
  const s = fp.static || {};
  return compact({
    ...(openInfo.static || {}),
    MaxTouchPoints: firstDefined(s.maxTouchPoints, s.max_touch_points),
    BlockPage: s.blockPage,
    FoceSafeBrowsing: firstDefined(s.forceSafeBrowsing, s.foceSafeBrowsing),
    PasswordExportPath: s.passwordExportPath,
    PasswordImportPath: s.passwordImportPath,
    UserAgentMetadata: firstDefined(s.userAgentMetadata, s.user_agent_metadata),
    TTSEngines: firstDefined(s.ttsEngines, s.tts_engines),
    RestoreLastSession: s.restoreLastSession,
    AutomationControlled: s.automationControlled,
    PersistExtensions: s.persistExtensions,
    MediaDevices: firstDefined(s.mediaDevices, s.media_devices),
    DeviceName: firstDefined(s.deviceName, s.device_name),
    ProductType: firstDefined(s.productType, s.product_type),
    MinWindowWidth: firstDefined(s.minWindowWidth, s.min_window_width),
    JsHeapSizeLimit: firstDefined(s.jsHeapSizeLimit, s.js_heap_size_limit),
  });
}

function buildDynamicConfig(fp, openInfo) {
  if (typeof openInfo.dynamic === "string") return openInfo.dynamic;
  const d = fp.dynamic || {};
  const webrtc = d.webrtc || {};
  return compact({
    ...(openInfo.dynamic || {}),
    BlockList: firstDefined(d.blockList, d.block_list, d.BlockList),
    WebRTCLocalAddress: firstDefined(webrtc.localIp, webrtc.local_ip, d.webrtcLocalAddress),
    WebRTCAddress: firstDefined(webrtc.publicIp, webrtc.public_ip, d.webrtcAddress),
    PublicIP: firstDefined(webrtc.publicIp, webrtc.public_ip, d.publicIp, d.public_ip),
  });
}

function buildWebglConfig(fp, openInfo) {
  if (fp.webglfp) return fp.webglfp;
  const webgl = fp.webgl || {};
  return compact({
    ...(openInfo.webglfp || {}),
    UNMASKED_VENDOR_WEBGL: firstDefined(webgl.UNMASKED_VENDOR_WEBGL, webgl.vendor),
    UNMASKED_RENDERER_WEBGL: firstDefined(webgl.UNMASKED_RENDERER_WEBGL, webgl.renderer),
    SUPPORTED_EXTENSIONS: firstDefined(webgl.SUPPORTED_EXTENSIONS, webgl.supportedExtensions),
  });
}

function addMappedProtectedSwitches(args, fp) {
  if (pick(fp, ["window.lockScreenSize", "window.lock_screen_size"]) === true) {
    addSwitch(args, "protected-screensize", screenSize(pick(fp, ["static.screen"])));
  }

  const mappings = [
    ["protected-timezone", ["dynamic.timezone", "timezone"]],
    ["protected-acceptlang", ["static.acceptLanguage", "static.accept_language", "static.language"]],
    ["protected-langs", ["static.languages"]],
    ["protected-platform", ["static.platform"]],
    ["protected-vendor", ["static.vendor"]],
    ["protected-hardwareconcurrency", ["static.hardwareConcurrency", "static.hardware_concurrency"]],
    ["protected-devicememory", ["static.deviceMemory", "static.device_memory"]],
    ["protected-memory", ["static.memory"]],
    ["protected-userid", ["identity.userId", "identity.user_id", "userId"]],
    ["protected-mark", ["identity.mark", "mark"]],
    ["protected-geolocationsetting", ["dynamic.geolocation", "geolocation"], geolocationSetting],
    ["protected-canvasmark", ["noise.canvas", "canvas"]],
    ["protected-audiofp", ["noise.audio", "audio"]],
    ["protected-clientrectfp", ["noise.clientRects", "noise.client_rects", "clientRects"]],
    ["protected-webglmark", ["webgl.mark", "webgl.webglMark"]],
    ["protected-webgpu", ["webgpu", "webgl.webgpu"], webgpuSetting],
    ["protected-proxyuser", ["proxy.user", "proxy.username"]],
    ["protected-proxypassword", ["proxy.password"]],
    ["protected-enabledonottrack", ["privacy.doNotTrack", "privacy.dnt"]],
    ["protected-media-identifier", ["privacy.mediaIdentifier"]],
    ["protected-media-identifier-for-domain", ["privacy.mediaIdentifierForDomain"]],
    ["protected-allowscanports", ["privacy.allowScanPorts"]],
    ["protected-cookie-new-impl", ["privacy.cookieNewImpl"]],
    ["protected-disablesavepassword", ["privacy.disableSavePassword"]],
    ["protected-disable-password-saving-prompt", ["privacy.disablePasswordSavingPrompt"]],
    ["protected-disableextensions", ["privacy.disableExtensions"]],
    ["protected-disablebackgroundmode", ["privacy.disableBackgroundMode"]],
    ["protected-enablechromeversion", ["privacy.enableChromeVersion"]],
    ["protected-hidedebugpanel", ["privacy.hideDebugPanel"]],
    ["protected-forceprocessexit", ["privacy.forceProcessExit"]],
    ["protected-keep-bgwin-visible", ["privacy.keepBackgroundWindowVisible"]],
    ["protected-lock-ext-bubble", ["privacy.lockExtensionBubble"]],
    ["protected-enable-translation-agent", ["privacy.enableTranslationAgent"]],
    ["protected-content", ["content"]],
    ["protected-gems", ["gems"]],
    ["protected-customicon", ["customIcon", "custom_icon"]],
  ];

  for (const [name, paths, transform] of mappings) {
    const raw = pick(fp, paths);
    const value = transform ? transform(raw) : raw;
    addSwitch(args, name, value);
  }

  if (fp.protected && typeof fp.protected === "object") {
    for (const [name, value] of Object.entries(fp.protected)) {
      if (name.startsWith("_")) continue;
      const switchName = name.startsWith("protected-") ? name : `protected-${name}`;
      addSwitch(args, switchName, value);
    }
  }
}

function addChromiumSwitches(args, fp) {
  const userAgent = pick(fp, ["static.userAgent", "static.user_agent"]);
  const lang = pick(fp, ["static.language"]);
  const acceptLang = pick(fp, ["static.acceptLanguage", "static.accept_language", "static.language"]);
  const windowSize = pick(fp, ["window.size"]);

  addSwitch(args, "user-agent", userAgent);
  addSwitch(args, "lang", lang);
  addSwitch(args, "accept-lang", acceptLang);
  addSwitch(args, "window-size", windowSize);

  for (const flag of fp.flags || []) addFlag(args, flag, true);
  for (const extraArg of fp.args || []) args.push(String(extraArg));
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function buildLaunchPlan(options) {
  const profileId = String(options.profileId);
  const fp = options.fingerprint || {};
  const openInfo = options.openInfo || {};
  const chromeData =
    options.chromeData || path.join(os.tmpdir(), "ix-profile-launcher", "Browser Data");
  const profileDir =
    options.profileDir ||
    (openInfo.dir ? path.join(chromeData, openInfo.dir) : path.join(chromeData, md5(profileId)));
  const baseArgs = options.baseArgs || firstDefined(fp.baseArgs, openInfo.base, []);

  if (!Array.isArray(baseArgs)) {
    throw new Error("base args must be a JSON array");
  }

  fs.mkdirSync(profileDir, { recursive: true });

  const written = [];
  const staticPath = writeProfileBlob(profileDir, profileId, "StaticConfig", buildStaticConfig(fp, openInfo), written, {
    protected: true,
  });
  const dynamicPath = writeProfileBlob(
    profileDir,
    profileId,
    "DynamicConfig",
    buildDynamicConfig(fp, openInfo),
    written,
    { protected: true },
  );
  const webglPath = writeProfileBlob(profileDir, profileId, "WebGLFP", buildWebglConfig(fp, openInfo), written);
  const basicPath = writeProfileBlob(
    profileDir,
    profileId,
    "BasicConfig",
    firstDefined(fp.basicConfig, openInfo.basic),
    written,
    { protected: true },
  );
  const cookiesPath = writeProfileBlob(
    profileDir,
    profileId,
    "CookiesFile",
    firstDefined(fp.cookies, fp.cookie, openInfo.cookie),
    written,
  );
  writeProfileBlob(
    profileDir,
    profileId,
    "PasswordImportPath",
    firstDefined(fp.passwordImport, fp.password, openInfo.password, ""),
    written,
  );
  writeProfileBlob(
    profileDir,
    profileId,
    "PasswordExportPath",
    firstDefined(fp.passwordExport, fp.password, openInfo.password, ""),
    written,
  );

  const args = [...baseArgs];
  addSwitch(args, "user-data-dir", profileDir);
  addSwitch(args, "protected-staticconfig", staticPath && path.resolve(staticPath));
  addSwitch(args, "protected-dynamicconfig", dynamicPath && path.resolve(dynamicPath));
  addSwitch(args, "protected-webglfp", webglPath && path.resolve(webglPath));
  addSwitch(args, "protected-basicconfig", basicPath && path.resolve(basicPath));
  addSwitch(args, "protected-cookiesfile", cookiesPath && path.resolve(cookiesPath));

  addMappedProtectedSwitches(args, fp);
  addChromiumSwitches(args, fp);

  const extended = firstDefined(fp.extended, options.extended);
  if (extended) {
    addSwitch(args, "extended-parameters", encodeProtectedText(JSON.stringify(extended)));
  }

  const remoteDebuggingPort = options.remoteDebuggingPort || "auto";
  if (remoteDebuggingPort !== "off") {
    addSwitch(
      args,
      "remote-debugging-port",
      remoteDebuggingPort === "auto" ? await getFreePort() : remoteDebuggingPort,
    );
  }

  for (const url of options.urls || []) args.push(url);

  return {
    chrome: path.resolve(options.chrome),
    profileId,
    profileDir,
    written,
    args,
  };
}

module.exports = {
  buildLaunchPlan,
  encodeProtectedText,
  getFreePort,
};
