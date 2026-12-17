# HS Browser (PC Desktop App)

**HS Browser** is a portable Windows Electron + Svelte antidetect browser manager (`com.hstech.hbrowser`) that launches isolated `ix` Chromium profiles with per-profile fingerprinting, proxy forwarding, cookie injection/cloud sync, and **Friday Bridge** local file-based automation.

---

## Features

- **Isolated `ix` Chromium Profiles:** Launches per-profile browser instances (`142-0502` engine) with protected static/dynamic fingerprint configs and per-profile `--user-data-dir`.
- **Proxy & SOCKS Auth Forwarder:** Direct HTTP/HTTPS proxies plus an automatic local HTTP-to-SOCKS4/5 forwarder for authenticated SOCKS proxies.
- **Cloud Sync & Cookie Injection:** Syncs profile metadata and `cookies.json` via CDP `Network.setCookies`.
- **Runtime Port Registry (`data/runtime-ports.json`):** Atomically tracks `{ profileId: { name, port, pid, startedAt } }` for every running profile and cleans up stale entries on startup.
- **Friday Bridge (Local Automation & Profile Switching):** Watches `C:\Users\<user>\Documents\Friday Bridge\jobs\` for JSON jobs, executes them over CDP without opening Windows file dialogs or listening on any network port, writes results to `results/`, and archives jobs to `done/`.

---

## Prerequisites (Windows)

- **Windows 10 / 11 (64-bit)**
- **Node.js 20+** (includes `npm`)
- **Git**

---

## Installation & Build Process

### 1. Clone the repository
```bat
git clone https://github.com/hop09/hs-browser-pc.git
cd hs-browser-pc
```

### 2. Install dependencies
```bat
npm install
```

### 3. Run syntax checks and unit tests
```bat
npm run check
```

### 4. Run in development mode
```bat
npm start
```
*(Builds the Svelte UI in `ui/` with Vite and launches Electron.)*

### 5. Build the Windows Installer (`.exe`)
```bat
npm run dist
```
This runs `scripts/prepare-win-code-sign-cache.js`, builds `ui/dist/`, and packages the NSIS installer into:
- `dist\HS-Browser-Setup-2.0.0.exe`

---

## Updating an Existing Installation (Preserving Profiles & Data)

If you already have HS Browser installed (for example in `F:\HBrowser\HS Browser\`):

1. **Back up** `F:\HBrowser\HS Browser\data\` before updating (recommended).
2. Close HS Browser and all running profile browser windows.
3. Run `dist\HS-Browser-Setup-2.0.0.exe` and choose `F:\HBrowser\HS Browser\` as the installation folder.
4. Launch HS Browser. Your existing `data\profiles\`, `data\browser-data\`, `data\auth\`, and settings remain intact, and `data\runtime-ports.json` is automatically initialized.

> On first profile launch, if the `142-0502` `ix` Chromium engine is not yet present, HS Browser automatically downloads and installs it.

---

## Friday Bridge Usage

Friday Bridge auto-starts with HS Browser (toggleable under **Settings → Friday Bridge**, **ON** by default) and creates:

```text
C:\Users\<username>\Documents\Friday Bridge\
├── jobs\       <- Drop *.json job files here
├── results\    <- <job id>.json results appear here
├── done\       <- Processed job files are moved here
└── bridge.log  <- Bridge activity & error log
```

### Supported Actions
- **Browser / Page Actions:** `ping`, `setFileInput`, `interceptAndClick`, `evaluate`, `click`, `type`, `navigate`
- **Profile Switching Actions:** `listProfiles`, `launchProfile`, `switchProfile`, `closeProfile`

### Example Jobs

**Switch & focus a profile (auto-launches if closed):**
```json
{
  "id": "switch-amanda-1",
  "action": "switchProfile",
  "profileName": "Amanda Miller",
  "closePrevious": false
}
```

**Set a file input without opening the Windows file picker:**
```json
{
  "id": "upload-cover-1",
  "action": "setFileInput",
  "profileName": "Amanda Miller",
  "urlContains": "facebook.com",
  "acceptContains": "image",
  "files": ["C:\\Users\\hop\\Documents\\cover.jpg"]
}
```
