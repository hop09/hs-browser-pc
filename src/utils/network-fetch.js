const DEFAULT_TIMEOUT_MS = 45000;
const DEFAULT_RETRIES = 2;

function getElectronNet() {
  try {
    const { net } = require("electron");
    return typeof net?.fetch === "function" ? net : null;
  } catch (e) {
    return null;
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeHeaders(headers) {
  if (!headers) return {};

  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }

  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }

  return { ...headers };
}

function cloneRequestOptions(options) {
  return {
    ...options,
    headers: normalizeHeaders(options.headers),
  };
}

function collectErrorCodes(error) {
  const codes = new Set();
  let current = error;

  while (current) {
    if (current.code) codes.add(current.code);
    if (current.name) codes.add(current.name);
    current = current.cause;
  }

  return codes;
}

function isRetryableNetworkError(error) {
  const codes = collectErrorCodes(error);
  const retryableCodes = [
    "UND_ERR_CONNECT_TIMEOUT",
    "ETIMEDOUT",
    "ECONNRESET",
    "ECONNREFUSED",
    "EAI_AGAIN",
    "ENETUNREACH",
    "ENOTFOUND",
    "AbortError",
    "TimeoutError",
  ];

  if (retryableCodes.some((code) => codes.has(code))) return true;

  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("fetch failed") ||
    message.includes("timeout") ||
    message.includes("network")
  );
}

function describeNetworkError(error) {
  if (!error) return "unknown network error";

  const parts = [];
  let current = error;

  while (current) {
    const label = current.code || current.name;
    const message = current.message;
    if (label || message) {
      parts.push([label, message].filter(Boolean).join(": "));
    }
    current = current.cause;
  }

  return parts.join(" | ") || String(error);
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function resilientFetch(url, options = {}, config = {}) {
  const timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS;
  const retries = config.retries ?? DEFAULT_RETRIES;
  const clients = [];
  const electronNet = getElectronNet();

  if (electronNet) {
    clients.push({
      name: "electron",
      fetchImpl: electronNet.fetch.bind(electronNet),
    });
  }

  if (typeof fetch === "function") {
    clients.push({ name: "node", fetchImpl: fetch });
  }

  if (clients.length === 0) {
    throw new Error("No fetch implementation is available");
  }

  let lastError = null;

  for (const client of clients) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetchWithTimeout(
          client.fetchImpl,
          url,
          cloneRequestOptions(options),
          timeoutMs,
        );
      } catch (error) {
        lastError = error;

        if (!isRetryableNetworkError(error) || attempt === retries) {
          break;
        }

        await wait(Math.min(500 * 2 ** attempt, 2000));
      }
    }
  }

  const error = new Error(
    `Network request failed after retrying available clients: ${describeNetworkError(lastError)}`,
  );
  error.cause = lastError;
  throw error;
}

module.exports = {
  resilientFetch,
  describeNetworkError,
};
