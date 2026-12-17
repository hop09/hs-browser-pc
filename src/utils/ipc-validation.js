const MAX_JSON_BYTES = 1024 * 1024;
const MAX_COOKIES = 1000;
const MAX_PROXY_BATCH = 500;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

function fail(message) {
  throw new Error(message);
}

function assertPlainObject(value, name = "value") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(`${name} must be an object`);
  }
  return value;
}

function assertArray(value, name = "value", maxLength = 10000) {
  if (!Array.isArray(value)) fail(`${name} must be an array`);
  if (value.length > maxLength) fail(`${name} is too large`);
  return value;
}

function assertString(value, name = "value", options = {}) {
  const { required = true, maxLength = 10000, trim = true } = options;
  if (value === undefined || value === null) {
    if (required) fail(`${name} is required`);
    return "";
  }
  if (typeof value !== "string") fail(`${name} must be a string`);
  const normalized = trim ? value.trim() : value;
  if (required && !normalized) fail(`${name} is required`);
  if (normalized.length > maxLength) fail(`${name} is too long`);
  return normalized;
}

function assertProfileId(value, name = "profileId") {
  const id = assertString(value, name, { maxLength: 128 });
  if (!PROFILE_ID_PATTERN.test(id) || id.includes("..")) {
    fail(`${name} is invalid`);
  }
  return id;
}

function assertUsername(value, name = "username") {
  return assertString(value, name, { maxLength: 254 });
}

function assertPermission(value) {
  if (value === undefined || value === null || value === "") return "read";
  if (value !== "read" && value !== "write") fail("permission must be read or write");
  return value;
}

function assertJsonSize(value, name = "value", maxBytes = MAX_JSON_BYTES) {
  let json;
  try {
    json = JSON.stringify(value ?? null);
  } catch (_) {
    fail(`${name} must be JSON serializable`);
  }
  if (Buffer.byteLength(json, "utf8") > maxBytes) {
    fail(`${name} is too large`);
  }
  return value;
}

function assertProfileData(value, name = "profileData") {
  assertPlainObject(value, name);
  assertJsonSize(value, name, 2 * MAX_JSON_BYTES);
  if (value.id !== undefined) assertProfileId(value.id, `${name}.id`);
  if (value.name !== undefined) assertString(value.name, `${name}.name`, { maxLength: 200 });
  if (value.cookies !== undefined) assertCookies(value.cookies, `${name}.cookies`);
  if (value.proxy !== undefined) assertProxyConfig(value.proxy, `${name}.proxy`, { required: false });
  return value;
}

function assertCookies(value, name = "cookies") {
  assertArray(value, name, MAX_COOKIES);
  assertJsonSize(value, name, 512 * 1024);
  for (const [index, cookie] of value.entries()) {
    assertPlainObject(cookie, `${name}[${index}]`);
    assertString(cookie.name, `${name}[${index}].name`, { maxLength: 256 });
    if (typeof cookie.value !== "string") fail(`${name}[${index}].value must be a string`);
    if (cookie.value.length > 8192) fail(`${name}[${index}].value is too long`);
    if (cookie.domain !== undefined) assertString(cookie.domain, `${name}[${index}].domain`, { required: false, maxLength: 255 });
    if (cookie.path !== undefined) assertString(cookie.path, `${name}[${index}].path`, { required: false, maxLength: 1024 });
  }
  return value;
}

function assertProxyConfig(value, name = "proxyConfig", options = {}) {
  const { required = true } = options;
  if (value === undefined || value === null) {
    if (required) fail(`${name} is required`);
    return {};
  }
  assertPlainObject(value, name);
  assertJsonSize(value, name, 64 * 1024);
  const proxy = value.proxyConfig && typeof value.proxyConfig === "object" ? value.proxyConfig : value;
  const enabled = proxy.enabled !== false;
  if (required && enabled) {
    assertString(proxy.host, `${name}.host`, { maxLength: 255 });
    const port = Number(proxy.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`${name}.port is invalid`);
  }
  if (proxy.type !== undefined && !["http", "https", "socks4", "socks5"].includes(proxy.type)) {
    fail(`${name}.type is invalid`);
  }
  return value;
}

function assertProxyBatch(value, name = "proxies") {
  assertArray(value, name, MAX_PROXY_BATCH);
  assertJsonSize(value, name, MAX_JSON_BYTES);
  return value;
}

function assertPageArgs(value = {}) {
  const args = value && typeof value === "object" ? value : {};
  const page = Number(args.page ?? 1);
  const perPage = Number(args.perPage ?? 20);
  if (!Number.isInteger(page) || page < 1 || page > 10000) fail("page is invalid");
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) fail("perPage is invalid");
  return { page, perPage };
}

function assertCredentials(value = {}) {
  assertPlainObject(value, "credentials");
  return {
    username: assertString(value.username, "username", { maxLength: 254 }),
    email: value.email === undefined ? undefined : assertString(value.email, "email", { maxLength: 254 }),
    password: assertString(value.password, "password", { maxLength: 1024, trim: false }),
  };
}

module.exports = {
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
};
