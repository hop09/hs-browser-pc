const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("path");
const RuntimePortRegistry = require("../src/browser/runtime-ports");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "hs-runtime-ports-"));
}

test("RuntimePortRegistry registers, updates, and removes entries atomically", async () => {
  const tmpDir = makeTempDir();
  const filePath = path.join(tmpDir, "runtime-ports.json");
  const registry = new RuntimePortRegistry({ filePath });

  try {
    await Promise.all([
      registry.register("prof-1", { name: "Amanda Miller", port: 9222, pid: 1001 }),
      registry.register("prof-2", { name: "John Doe", port: 9223, pid: 1002 }),
    ]);

    const all = await registry.readAll();
    assert.equal(all["prof-1"].name, "Amanda Miller");
    assert.equal(all["prof-1"].port, 9222);
    assert.equal(all["prof-1"].pid, 1001);
    assert.ok(all["prof-1"].startedAt);
    assert.equal(all["prof-2"].port, 9223);

    const byName = await registry.findByProfileName("  amanda miller ");
    assert.equal(byName.profileId, "prof-1");
    assert.equal(byName.port, 9222);

    const byPort = await registry.findByPort(9223);
    assert.equal(byPort.profileId, "prof-2");

    const removed = await registry.remove("prof-1");
    assert.equal(removed, true);
    const afterRemove = await registry.readAll();
    assert.equal(afterRemove["prof-1"], undefined);
    assert.equal(afterRemove["prof-2"].port, 9223);

    const leftoverTmp = fs.readdirSync(tmpDir).filter((f) => f.includes(".tmp."));
    assert.deepEqual(leftoverTmp, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("RuntimePortRegistry clearStale removes dead PIDs and keeps live PIDs", async () => {
  const tmpDir = makeTempDir();
  const filePath = path.join(tmpDir, "runtime-ports.json");
  const alivePids = new Set([2002]);
  const registry = new RuntimePortRegistry({
    filePath,
    isProcessAlive: (pid) => alivePids.has(Number(pid)),
  });

  try {
    await registry.register("dead-prof", { name: "Dead", port: 9201, pid: 1001 });
    await registry.register("live-prof", { name: "Live", port: 9202, pid: 2002 });

    const removed = await registry.clearStale();
    assert.deepEqual(removed, ["dead-prof"]);

    const remaining = await registry.readAll();
    assert.deepEqual(Object.keys(remaining), ["live-prof"]);
    assert.equal(remaining["live-prof"].port, 9202);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
