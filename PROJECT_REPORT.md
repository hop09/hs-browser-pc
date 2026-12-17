# HBrowser — Project Analysis Report

_Generated: 2026-08-10_

## 1. Executive Summary

**HBrowser** (package name `hbrowser`, v2.0.0) is an **Electron desktop application that
manages many isolated, fingerprint-spoofed Chromium browser profiles** — an "anti‑detect"
/ multi-accounting browser in the same category as AdsPower, GoLogin, Multilogin, and
Incogniton.

Each profile gets its own browser data directory, proxy, and a synthetic device
fingerprint (user-agent, WebGL, canvas/audio noise, timezone, geolocation, hardware
concurrency, etc.). Profiles, cookies, and passwords sync to a cloud backend
(`hbrowser.app`, a Laravel API). The bundled default extensions (Facebook bulk-delete,
Facebook downloader, and a **Facebook token/cookie grabber**) reveal the primary intended
use case: **operating large numbers of Facebook/Meta accounts** (e.g. ad accounts).

The browser engine itself is a **custom Chromium build ("ix" engine, labelled `142-0502`
= Chromium 142.0.7444.176)** that accepts `--protected-*` command-line switches carrying
an obfuscated fingerprint config. The Electron app is essentially a launcher + profile
manager + cloud-sync client for that engine.

---

## 2. Technology Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Electron 28 |
| Main process | Node.js (CommonJS), ~7,600 LOC across `main.js`, `preload.js`, `src/` |
| UI (renderer) | Svelte 5 + Vite 7, 31 `.svelte` components |
| Browser control | `puppeteer-core` 21 over CDP (remote debugging port) |
| Browser engine | Custom Chromium 142 ("ix" build), auto-downloaded from `hsfb.io` |
| Cloud backend | Laravel API at `https://hbrowser.app` (auth + profile sync) |
| Proxy support | `socks`, `http(s)-proxy-agent`, custom local SOCKS→HTTP forwarder |
| Image/icons | `sharp`, `jimp`, `png-to-ico` (per-profile avatar generation) |
| Packaging | `electron-builder` → NSIS installer (Windows) |

---

## 3. Architecture

### 3.1 Process model
- **`main.js`** — Electron main process. Registers ~50 IPC handlers and wires together the
  manager classes. Portable by design: always stores data in `./data` next to the
  executable.
- **`preload.js`** — Context-isolated bridge exposing a namespaced `window.electronAPI`
  (profiles, browser, proxy, fingerprint, auth, sync, cache, cookies, extensions).
  `nodeIntegration: false`, `contextIsolation: true` — good baseline.
- **`ui/`** — Svelte SPA with three entry pages: `splash.html`, `login.html`,
  `index.html` (dashboard). Views: Profiles, Proxy, Extensions, Cache, Settings.

### 3.2 Core modules (`src/`)
| Module | Responsibility |
|--------|---------------|
| `profiles/profile-manager.js` | CRUD, atomic write w/ queue-lock, dedup, per-user dir switching, cache-size accounting |
| `profiles/profile-schema.js` | Profile shape, defaults, validation, merge, export sanitization |
| `browser/launcher.js` | The heart: builds launch args, spawns engine, connects via CDP, injects/syncs cookies, saves tab sessions, proxy auth |
| `browser/ix-launch-plan.js` | Encodes the "protected" fingerprint config into `--protected-*` switches (custom base64 substitution cipher) |
| `browser/chromium-manager.js` | Downloads/extracts/installs the ix engine zip |
| `browser/fingerprint.js` | Generates randomized fingerprints from bundled UA + locale data |
| `browser/profile-icon.js` | Generates per-profile avatar icons |
| `cloud/auth-manager.js` | Login/register, token + credential storage via `safeStorage`, auto-login |
| `cloud/sync-manager.js` | Zips essential profile data, uploads/downloads, metadata sync, sharing |
| `utils/proxy-forwarder.js` | Local HTTP-CONNECT proxy that tunnels through authenticated SOCKS4/5 |
| `utils/proxy-checker.js` | Proxy liveness/geo checks |
| `utils/geolocation-service.js` | IP→geo detection (direct or through proxy) for auto fingerprint |
| `utils/network-fetch.js` | Resilient fetch (Electron `net` → Node fetch fallback, retries) |
| `utils/paths.js` | Portable path resolution (dev vs packaged) |

### 3.3 Launch flow (per profile)
1. Resolve/auto-download the ix engine.
2. Cloud-download latest profile data (cookies, storage, prefs) into the profile dir.
3. Optionally auto-detect timezone/language/geo from the (proxied) IP.
4. Build Chromium args + an `ixFingerprint` object → `buildLaunchPlan()` writes encoded
   `StaticConfig`/`DynamicConfig`/`WebGLFP`/cookie blobs and passes `--protected-*` switches.
5. Spawn engine with `child_process.spawn`, connect Puppeteer to the remote-debugging port.
6. Inject cookies via CDP `Network.setCookies`; poll every 5 s to sync cookies + open tabs.
7. On close: final sync, cleanup of disabled storage, upload package to cloud.

### 3.4 Proxy handling
- HTTP/HTTPS proxies: passed via `--proxy-server`; auth via Puppeteer `page.authenticate()`.
- SOCKS4/5 **with auth**: Chromium can't embed SOCKS creds, so a **local forwarder**
  (`proxy-forwarder.js`) spins up a `127.0.0.1` HTTP-CONNECT listener that relays through
  the authenticated SOCKS proxy. For SOCKS-auth profiles the launcher also wipes and
  rebuilds `Default/` (keeping only cookies/bookmarks) to avoid stale proxy state.

---

## 4. Data & Cloud Sync

- **Local (portable):** everything under `./data` — `profiles/<userId>/profiles.json`,
  `browser-data/<profileId>/` (Chromium user-data dirs), `auth/`, plus pool files
  (`proxy-pool.json`, `extension-pool.json`, `defaults.json`).
- **Cloud (`hbrowser.app`):** profile **metadata** (full profile JSON incl. proxy creds &
  cookies array) is POSTed to `/api/profiles`; **session data** (cookies, Local/Session
  Storage, Login Data, bookmarks, history) is zipped and POSTed to
  `/api/profiles/{id}/sync`. Profiles can be **shared** with other users by username.
- Merge strategy: on fetch, local vs remote profile is chosen by `updatedAt` timestamp
  (last-writer-wins).

---

## 5. Notable Observations & Risks

### 5.1 Security / privacy
1. **Bundled Facebook "token/cookie grabber" enabled by default.**
   `extensions/get-token-cookie/` (manifest description in Vietnamese: "Công cụ hỗ trợ lấy
   token, cookie") reads **all** Facebook cookies and scrapes `EAAG*`/`EAAB*` access tokens
   from `business.facebook.com` / `adsmanager.facebook.com`, then can re-inject cookies
   across 8 Facebook domains. It is toggled **on** by default
   (`get-token-cookie: true` in `profile-schema.js`). The background script is literally
   named `backgroundSendToServer.js` (current build is a no-op stub, but the name signals
   intended exfiltration). **This is the single most significant finding** — anyone
   building/distributing this should understand it harvests Meta session tokens.
2. **Cookies & passwords stored/transmitted in the clear at the app layer.** Per-profile
   `cookies.json` is plaintext; the full profile (including `proxy.username`/`password` and
   the `cookies` array) is synced to the cloud as JSON metadata. Export sanitizes proxy
   creds/cookies, but sync does not.
3. **Credentials persisted for auto-login.** `auth-manager.js` saves the account
   username+password (encrypted via Electron `safeStorage` **when available**, else
   **plaintext fallback**). Same fallback applies to the auth token.
4. **Client-gated version enforcement.** `app:checkVersion` fetches a version file from a
   public GitHub raw URL and the UI can hard-block usage — trivially bypassable and a
   single point of remote control over all clients.
5. **Engine downloaded over the network and executed.** The ix engine zip is pulled from
   `https://hsfb.io/hop-browser/hop-browser.zip` with **no checksum/signature verification**
   before extraction and execution — supply-chain risk.

### 5.2 Legal / ethical
- Anti-detect fingerprint spoofing + bulk Facebook account tooling (bulk-delete, downloader,
  token grabber) typically violates Meta's Terms of Service and may run afoul of platform
  and regional laws depending on use. This is inherent to the product category; worth an
  explicit note for whoever owns/ships it.

### 5.3 Code quality
- Generally clean, modular, and defensively coded (atomic writes, write-queue lock,
  corruption backup, resilient fetch with fallback clients, fail-fast CDP connect).
- **Dead/legacy code:** `src/browser/launcher_camoufox.js` (unused alternate launcher),
  `ui/js/` legacy scripts alongside the Svelte app, `fingerprint-spoofer` extension
  referenced but force-disabled everywhere.
- **Repo hygiene:** the tree contains large artifacts that shouldn't be version-controlled —
  `142-0502/` (full Chromium engine), `dist/`, `data/browser-data/` (a real profile with
  Chromium component data), `node_modules/`, and **two ~366 MB `hop-browser*.zip`** engine
  archives plus `*.zip` extension bundles. ~28k files total; the actual source is only
  ~7.6k LOC (main/preload/src) + 31 Svelte components.
- `setupProfilePreferences()` in `launcher.js` carries confused commented-out
  deliberation (`PSOCK5` vs `Socks5`) — cosmetic cleanup opportunity.
- Not a git repository, and there is no test suite, README, or LICENSE file text (though
  `package.json` declares MIT).

---

## 6. Suggested Next Steps (optional)

- **Repo hygiene:** `git init` + a `.gitignore` excluding `node_modules/`, `dist/`,
  `142-0502/`, `data/`, and `*.zip`; remove the committed engine archives.
- **Security:** add checksum/signature verification for the engine download; stop
  syncing proxy credentials and cookies as plaintext metadata; make the default state of
  the Facebook token-grabber extension **opt-in** and document what it does.
- **Cleanup:** delete `launcher_camoufox.js` and the legacy `ui/js/` files if unused.
- **Docs:** add a `README.md` describing setup (`npm install`, `npm start`), the
  dev/build scripts, and the cloud backend dependency.

---

## 7. Quick Facts

- **Entry point:** `main.js` → `createWindow()` → `ui/splash.html` → login → dashboard.
- **Build:** `npm run dist` (electron-builder, NSIS, Windows target).
- **Dev run:** `npm run dev` (`vite build` the UI, then `electron . --dev`).
- **Backends:** auth `https://hbrowser.app/api/auth`, sync `https://hbrowser.app/api/...`,
  version `raw.githubusercontent.com/hop09/hbrowser-server/.../version.txt`,
  engine `https://hsfb.io/hop-browser/hop-browser.zip`.
- **Author:** Muhammad Hamza · **License:** MIT (declared).
