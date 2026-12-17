const fs = require("fs");
const fsP = fs.promises;
const path = require("path");
const { getDataPath } = require("../utils/paths");

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

function defaultIsProcessAlive(pid) {
  const numericPid = Number(pid);
  if (!Number.isInteger(numericPid) || numericPid <= 0) return false;
  try {
    process.kill(numericPid, 0);
    return true;
  } catch (error) {
    return error && error.code !== "ESRCH";
  }
}

class RuntimePortRegistry {
  /**
   * Manages atomic reads/writes to <dataPath>/runtime-ports.json.
   */
  constructor(options = {}) {
    this.filePath =
      options.filePath || path.join(getDataPath(), "runtime-ports.json");
    this.isProcessAlive = options.isProcessAlive || defaultIsProcessAlive;
    this._writeChain = Promise.resolve();
    this._tmpCounter = 0;
  }

  _enqueue(task) {
    const next = this._writeChain.then(task, task);
    this._writeChain = next.catch(() => {});
    return next;
  }

  async _readMapUnlocked() {
    try {
      const raw = await fsP.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      return parsed;
    } catch (error) {
      if (error && error.code === "ENOENT") return {};
      return {};
    }
  }

  readAllSync() {
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      return parsed;
    } catch (_) {
      return {};
    }
  }

  async _renameWithRetry(tempPath, targetPath) {
    const maxAttempts = 5;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        await fsP.rename(tempPath, targetPath);
        return;
      } catch (error) {
        if (
          !RETRYABLE_RENAME_CODES.has(error?.code) ||
          attempt === maxAttempts - 1
        ) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
  }

  async _writeMapAtomicUnlocked(map) {
    const dir = path.dirname(this.filePath);
    await fsP.mkdir(dir, { recursive: true });

    const tempPath = `${this.filePath}.tmp.${process.pid}.${++this._tmpCounter}`;
    const payload = JSON.stringify(map, null, 2);

    try {
      await fsP.writeFile(tempPath, payload, "utf8");
      await this._renameWithRetry(tempPath, this.filePath);
    } catch (error) {
      try {
        await fsP.unlink(tempPath);
      } catch (_) {}
      throw error;
    }
  }

  async readAll() {
    return this._enqueue(() => this._readMapUnlocked());
  }

  async register(profileId, entry = {}) {
    const id = String(profileId || "").trim();
    if (!id) throw new Error("profileId is required");

    const port = Number(entry.port);
    const pid = Number(entry.pid);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid debugging port for ${id}: ${entry.port}`);
    }
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new Error(`Invalid child pid for ${id}: ${entry.pid}`);
    }

    const record = {
      name: String(entry.name || "Profile"),
      port,
      pid,
      startedAt: entry.startedAt || new Date().toISOString(),
    };

    return this._enqueue(async () => {
      const map = await this._readMapUnlocked();
      map[id] = record;
      await this._writeMapAtomicUnlocked(map);
      return record;
    });
  }

  async remove(profileId) {
    const id = String(profileId || "").trim();
    if (!id) return false;

    return this._enqueue(async () => {
      const map = await this._readMapUnlocked();
      if (!Object.prototype.hasOwnProperty.call(map, id)) {
        return false;
      }
      delete map[id];
      await this._writeMapAtomicUnlocked(map);
      return true;
    });
  }

  async clearStale() {
    return this._enqueue(async () => {
      const map = await this._readMapUnlocked();
      const removed = [];
      let changed = false;

      for (const [id, entry] of Object.entries(map)) {
        const port = Number(entry?.port);
        const pid = Number(entry?.pid);
        const valid =
          entry &&
          typeof entry === "object" &&
          Number.isInteger(port) &&
          port > 0 &&
          port <= 65535 &&
          Number.isInteger(pid) &&
          pid > 0 &&
          this.isProcessAlive(pid);

        if (!valid) {
          delete map[id];
          removed.push(id);
          changed = true;
        }
      }

      if (changed || !fs.existsSync(this.filePath)) {
        await this._writeMapAtomicUnlocked(map);
      }

      return removed;
    });
  }

  async clearAll() {
    return this._enqueue(async () => {
      await this._writeMapAtomicUnlocked({});
    });
  }

  async getEntry(profileId) {
    const id = String(profileId || "").trim();
    if (!id) return null;
    const map = await this.readAll();
    const entry = map[id];
    return entry ? { profileId: id, ...entry } : null;
  }

  async findByProfileName(profileName) {
    const target = String(profileName || "").trim().toLowerCase();
    if (!target) return null;
    const map = await this.readAll();
    for (const [profileId, entry] of Object.entries(map)) {
      if (String(entry?.name || "").trim().toLowerCase() === target) {
        return { profileId, ...entry };
      }
    }
    return null;
  }

  async findByPort(port) {
    const targetPort = Number(port);
    if (!Number.isInteger(targetPort) || targetPort <= 0) return null;
    const map = await this.readAll();
    for (const [profileId, entry] of Object.entries(map)) {
      if (Number(entry?.port) === targetPort) {
        return { profileId, ...entry };
      }
    }
    return null;
  }
}

module.exports = RuntimePortRegistry;
