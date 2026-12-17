const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("path");
const RuntimePortRegistry = require("../src/browser/runtime-ports");
const FridayBridge = require("../src/browser/friday-bridge");

function makeTempDir(prefix = "hs-friday-bridge-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function waitForFile(filePath, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

function createMockElement({ accept = "", initialFiles = [] } = {}) {
  const state = {
    files: [...initialFiles],
    clicked: 0,
    focused: 0,
  };
  return {
    state,
    async uploadFile(...paths) {
      state.files = [...paths];
    },
    async evaluate(fn, arg) {
      if (typeof fn === "function") {
        return fn(
          {
            files: state.files,
            value: "",
            getAttribute: (name) => (name === "accept" ? accept : null),
            scrollIntoView: () => {},
          },
          arg,
        );
      }
      return null;
    },
    async boundingBox() {
      return { x: 100, y: 200, width: 80, height: 30 };
    },
    async click() {
      state.clicked += 1;
    },
    async focus() {
      state.focused += 1;
    },
  };
}

function createMockPage({ url = "https://www.facebook.com/page", title = "Facebook Page", fileInputs = [] } = {}) {
  let currentUrl = url;
  const events = {
    mouseMoves: [],
    mouseDowns: 0,
    mouseUps: 0,
    typed: [],
    clicks: [],
    broughtToFront: 0,
    navigatedTo: [],
    fileChooserAccepted: [],
  };

  const page = {
    events,
    url: () => currentUrl,
    title: async () => title,
    async bringToFront() {
      events.broughtToFront += 1;
    },
    async waitForSelector(selector) {
      if (selector === "#missing") throw new Error("Timeout waiting for #missing");
      return true;
    },
    async $(selector) {
      if (selector === "#missing") return null;
      if (selector === "input[type=file]" || selector === 'input[type="file"]') {
        return fileInputs[0] || null;
      }
      if (selector === "#video-input") {
        return fileInputs[1] || fileInputs[0] || null;
      }
      return createMockElement();
    },
    async $$(selector) {
      if (selector.includes("file")) return fileInputs;
      return [];
    },
    async click(selector) {
      events.clicks.push(selector);
    },
    async waitForFileChooser() {
      return {
        async accept(files) {
          events.fileChooserAccepted.push(files);
        },
      };
    },
    async evaluate(fn, arg) {
      return fn(arg);
    },
    async goto(targetUrl) {
      currentUrl = targetUrl;
      events.navigatedTo.push(targetUrl);
    },
    mouse: {
      async move(x, y, opts) {
        events.mouseMoves.push({ x, y, opts });
      },
      async down() {
        events.mouseDowns += 1;
      },
      async up() {
        events.mouseUps += 1;
      },
    },
    keyboard: {
      async type(ch, opts) {
        events.typed.push({ ch, opts });
      },
    },
  };

  return page;
}

function createHarness() {
  const root = makeTempDir();
  const bridgeDir = path.join(root, "Friday Bridge");
  const registryPath = path.join(root, "runtime-ports.json");
  const runtimePorts = new RuntimePortRegistry({
    filePath: registryPath,
    isProcessAlive: () => true,
  });

  const sampleImage = path.join(root, "cover.jpg");
  const sampleVideo = path.join(root, "reel.mp4");
  fs.writeFileSync(sampleImage, "fake-jpg");
  fs.writeFileSync(sampleVideo, "fake-mp4");

  const storedProfiles = new Map([
    ["p-amanda", { id: "p-amanda", name: "Amanda Miller" }],
    ["p-john", { id: "p-john", name: "John Doe" }],
  ]);

  const liveMap = new Map();
  let nextPort = 9300;

  const browserLauncher = {
    runtimePorts,
    isRunning: (id) => liveMap.has(id),
    getRunningProfiles: () => Array.from(liveMap.keys()),
    getRuntimeEntry: (id) => liveMap.get(id) || null,
    async launch(id) {
      const profile = storedProfiles.get(id);
      if (!profile) throw new Error(`Profile not found: ${id}`);
      const port = ++nextPort;
      const imageInput = createMockElement({ accept: "image/*" });
      const videoInput = createMockElement({ accept: "video/mp4" });
      const page = createMockPage({
        url: `https://www.facebook.com/${id}`,
        title: `${profile.name} - Facebook`,
        fileInputs: [imageInput, videoInput],
      });
      const browser = {
        isConnected: () => true,
        pages: async () => [page],
        newPage: async () => createMockPage({ url: "about:blank", title: "New Tab" }),
        disconnect: async () => {},
      };
      const entry = {
        profileId: id,
        name: profile.name,
        port,
        pid: 40000 + port,
        startedAt: new Date().toISOString(),
        runtime: {
          browser,
          pages: async () => browser.pages(),
          isConnected: () => true,
        },
        page,
        imageInput,
        videoInput,
      };
      liveMap.set(id, entry);
      await runtimePorts.register(id, {
        name: profile.name,
        port,
        pid: entry.pid,
        startedAt: entry.startedAt,
      });
      return entry.runtime;
    },
    async close(id) {
      liveMap.delete(id);
      await runtimePorts.remove(id);
    },
  };

  const profileManager = {
    async getProfile(id) {
      return storedProfiles.get(id) || null;
    },
    async getAllProfiles() {
      return Array.from(storedProfiles.values());
    },
  };

  const bridge = new FridayBridge({
    bridgeDir,
    browserLauncher,
    profileManager,
    runtimePorts,
    pollIntervalMs: 100,
    retryParseDelayMs: 30,
  });

  return {
    root,
    bridgeDir,
    sampleImage,
    sampleVideo,
    runtimePorts,
    browserLauncher,
    bridge,
    cleanup() {
      bridge.stop();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

test("FridayBridge watches jobs/, runs ping & setFileInput, writes results, moves jobs to done/", async () => {
  const h = createHarness();
  try {
    await h.browserLauncher.launch("p-amanda");
    h.bridge.start();

    assert.equal(fs.existsSync(h.bridge.jobsDir), true);
    assert.equal(fs.existsSync(h.bridge.resultsDir), true);
    assert.equal(fs.existsSync(h.bridge.doneDir), true);
    assert.equal(fs.existsSync(h.bridge.logFile), true);

    // 1. Ping job dropped into jobs/
    const pingJobPath = path.join(h.bridge.jobsDir, "job-ping-1.json");
    fs.writeFileSync(
      pingJobPath,
      JSON.stringify({
        id: "ping-1",
        action: "ping",
        profileName: "amanda miller",
      }),
    );

    const pingResult = await waitForFile(path.join(h.bridge.resultsDir, "ping-1.json"));
    assert.equal(pingResult.ok, true);
    assert.equal(pingResult.action, "ping");
    assert.equal(pingResult.profileName, "Amanda Miller");
    assert.equal(pingResult.pages.length, 1);
    assert.equal(pingResult.pages[0].url, "https://www.facebook.com/p-amanda");
    assert.equal(fs.existsSync(pingJobPath), false);
    assert.equal(fs.existsSync(path.join(h.bridge.doneDir, "job-ping-1.json")), true);

    // 2. setFileInput selecting input[accept*=video] among multiple inputs
    const uploadJobPath = path.join(h.bridge.jobsDir, "job-upload-1.json");
    fs.writeFileSync(
      uploadJobPath,
      JSON.stringify({
        id: "upload-1",
        action: "setFileInput",
        profileName: "Amanda Miller",
        acceptContains: "video",
        files: [h.sampleVideo],
      }),
    );

    const uploadResult = await waitForFile(path.join(h.bridge.resultsDir, "upload-1.json"));
    assert.equal(uploadResult.ok, true);
    assert.equal(uploadResult.fileCount, 1);
    const liveAmanda = h.browserLauncher.getRuntimeEntry("p-amanda");
    assert.deepEqual(liveAmanda.videoInput.state.files, [h.sampleVideo]);
    assert.deepEqual(liveAmanda.imageInput.state.files, []);
  } finally {
    h.cleanup();
  }
});

test("FridayBridge supports interceptAndClick, evaluate, click, type, navigate, and external puppeteer.connect", async () => {
  const h = createHarness();
  let disconnectedCount = 0;

  try {
    const extPage = createMockPage({
      url: "https://example.com/form",
      title: "External Form",
      fileInputs: [createMockElement({ accept: "image/*" })],
    });
    const extBridge = new FridayBridge({
      bridgeDir: h.bridgeDir,
      runtimePorts: h.runtimePorts,
      puppeteer: {
        async connect({ browserURL }) {
          assert.equal(browserURL, "http://127.0.0.1:9455");
          return {
            pages: async () => [extPage],
            newPage: async () => extPage,
            disconnect: async () => {
              disconnectedCount += 1;
            },
          };
        },
      },
    });
    extBridge.ensureDirectoriesSync();

    await h.runtimePorts.register("ext-prof", { name: "External", port: 9455, pid: 7777 });

    const rIntercept = await extBridge.executeJob({
      id: "j-intercept",
      action: "interceptAndClick",
      port: 9455,
      selector: "#pick-btn",
      files: [h.sampleImage],
    });
    assert.equal(rIntercept.ok, true);
    assert.equal(rIntercept.fileCount, 1);
    assert.deepEqual(extPage.events.fileChooserAccepted, [[h.sampleImage]]);

    const rEval = await extBridge.executeJob({
      id: "j-eval",
      action: "evaluate",
      port: 9455,
      expression: "1 + 2",
    });
    assert.equal(rEval.value, 3);

    const rClick = await extBridge.executeJob({
      id: "j-click",
      action: "click",
      port: 9455,
      selector: "#submit-btn",
    });
    assert.equal(rClick.ok, true);
    assert.equal(extPage.events.mouseMoves.length, 1);
    assert.equal(extPage.events.mouseDowns, 1);
    assert.equal(extPage.events.mouseUps, 1);

    const rType = await extBridge.executeJob({
      id: "j-type",
      action: "type",
      port: 9455,
      selector: "#caption",
      text: "hi",
    });
    assert.equal(rType.ok, true);
    assert.equal(extPage.events.typed.map((t) => t.ch).join(""), "hi");

    const rNav = await extBridge.executeJob({
      id: "j-nav",
      action: "navigate",
      port: 9455,
      text: "https://www.facebook.com/reels/create",
    });
    assert.equal(rNav.pageUrl, "https://www.facebook.com/reels/create");
    assert.equal(disconnectedCount, 5);
  } finally {
    h.cleanup();
  }
});

test("FridayBridge handles profile switching (listProfiles, launchProfile, switchProfile, closeProfile)", async () => {
  const h = createHarness();
  try {
    h.bridge.ensureDirectoriesSync();

    // Switch to Amanda Miller (auto-launches)
    const sw1 = await h.bridge.executeJob({
      id: "sw-1",
      action: "switchProfile",
      profileName: "amanda miller",
    });
    assert.equal(sw1.ok, true);
    assert.equal(sw1.profileId, "p-amanda");
    assert.equal(sw1.launched, true);
    assert.equal(h.bridge.activeProfileId, "p-amanda");

    // Ping without profileId/profileName uses active switched profile!
    const pingActive = await h.bridge.executeJob({
      id: "ping-active",
      action: "ping",
    });
    assert.equal(pingActive.profileId, "p-amanda");

    // Switch to John Doe while keeping Amanda open, bringing John to front
    const sw2 = await h.bridge.executeJob({
      id: "sw-2",
      action: "switchProfile",
      profileName: "John Doe",
    });
    assert.equal(sw2.ok, true);
    assert.equal(sw2.profileId, "p-john");
    assert.equal(sw2.previousProfileId, "p-amanda");
    assert.equal(h.browserLauncher.getRuntimeEntry("p-john").page.events.broughtToFront, 1);

    // listProfiles shows both running and John active
    const listed = await h.bridge.executeJob({
      id: "list-1",
      action: "listProfiles",
    });
    assert.equal(listed.activeProfileId, "p-john");
    const johnItem = listed.profiles.find((p) => p.profileId === "p-john");
    assert.equal(johnItem.running, true);
    assert.equal(johnItem.active, true);

    // Switch back to Amanda with closePrevious=true closes John
    const sw3 = await h.bridge.executeJob({
      id: "sw-3",
      action: "switchProfile",
      profileId: "p-amanda",
      closePrevious: true,
    });
    assert.equal(sw3.profileId, "p-amanda");
    assert.equal(sw3.launched, false);
    assert.equal(h.browserLauncher.isRunning("p-john"), false);

    // closeProfile closes active profile
    const closed = await h.bridge.executeJob({
      id: "close-1",
      action: "closeProfile",
    });
    assert.equal(closed.closed, true);
    assert.equal(h.bridge.activeProfileId, null);
  } finally {
    h.cleanup();
  }
});

test("FridayBridge rejects invalid JSON and missing/relative upload paths without crashing", async () => {
  const h = createHarness();
  try {
    h.bridge.start();

    // Bad JSON
    const badJsonPath = path.join(h.bridge.jobsDir, "bad-json.json");
    fs.writeFileSync(badJsonPath, "{not valid json");
    const badJsonRes = await waitForFile(path.join(h.bridge.resultsDir, "bad-json.json"));
    assert.equal(badJsonRes.ok, false);
    assert.match(badJsonRes.error, /Invalid job JSON/);
    assert.equal(fs.existsSync(path.join(h.bridge.doneDir, "bad-json.json")), true);

    // Relative file path rejected
    const badUploadPath = path.join(h.bridge.jobsDir, "bad-upload.json");
    fs.writeFileSync(
      badUploadPath,
      JSON.stringify({
        id: "bad-upload",
        action: "setFileInput",
        files: ["relative/cover.jpg"],
      }),
    );
    const badUploadRes = await waitForFile(path.join(h.bridge.resultsDir, "bad-upload.json"));
    assert.equal(badUploadRes.ok, false);
    assert.match(badUploadRes.error, /must be absolute/);
  } finally {
    h.cleanup();
  }
});
