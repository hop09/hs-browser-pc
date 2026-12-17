const fs = require("fs").promises;
const path = require("path");
const ProfileSchema = require("./profile-schema");
const { ensureDirectory, getDataPath, assertPathInside } = require("../utils/paths");

class ProfileManager {
  constructor(profilesPath) {
    this.profilesPath = profilesPath;
    this.profilesFile = path.join(profilesPath, "profiles.json");
    this.cache = null;
    this.writeLock = false;
    this.writeQueue = [];
    ensureDirectory(profilesPath);
  }

  /**
   * Load all profiles from storage
   */
  async loadProfiles() {
    try {
      const data = await fs.readFile(this.profilesFile, "utf8");
      this.cache = JSON.parse(data);
      return this.cache;
    } catch (error) {
      if (error.code === "ENOENT") {
        this.cache = [];
        return this.cache;
      }

      // Assume any other error during load is corruption/syntax error
      console.error(
        "[ProfileManager] corrupted profiles.json detected:",
        error.message,
      );
      // Backup corrupted file
      try {
        await fs.rename(
          this.profilesFile,
          this.profilesFile + ".corrupted_" + Date.now(),
        );
      } catch (e) {
        console.warn("[ProfileManager] Failed to back up corrupted profiles.json:", e);
      }

      this.cache = [];
      return this.cache;
    } finally {
      if (!Array.isArray(this.cache)) {
        this.cache = [];
      }
      // Deduplicate by id — keep last occurrence (most recently written wins)
      const seen = new Map();
      for (const profile of this.cache) {
        if (profile && profile.id) seen.set(profile.id, profile);
      }
      if (seen.size !== this.cache.length) {
        console.warn(
          `[ProfileManager] Removed ${this.cache.length - seen.size} duplicate profile(s). Saving deduplicated list.`,
        );
        this.cache = Array.from(seen.values());
        // Persist the cleaned list asynchronously (don't await — we're in finally)
        this.saveProfiles(this.cache).catch((e) =>
          console.error("[ProfileManager] Failed to save deduped profiles:", e),
        );
      }
    }
  }

  /**
   * Save profiles to storage (Atomic Write with Lock)
   */
  async saveProfiles(profiles) {
    // Simple queue mechanism
    if (this.writeLock) {
      return new Promise((resolve, reject) => {
        this.writeQueue.push({ profiles, resolve, reject });
      });
    }

    this.writeLock = true;
    this.cache = profiles;

    try {
      const tempFile = this.profilesFile + ".tmp";
      await fs.writeFile(tempFile, JSON.stringify(profiles, null, 2), "utf8");
      await fs.rename(tempFile, this.profilesFile);
    } catch (error) {
      console.error("Failed to save profiles:", error);
      throw error;
    } finally {
      this.writeLock = false;
      if (this.writeQueue.length > 0) {
        const next = this.writeQueue.shift();
        this.saveProfiles(next.profiles).then(next.resolve).catch(next.reject);
      }
    }
  }

  /**
   * Switch to a different user's profile directory.
   * Must be called whenever a new user logs in so that cached state
   * from the previous session is not served to the incoming user.
   *
   * @param {string} newProfilesPath - Absolute path to the new user's profiles folder
   */
  async switchUser(newProfilesPath) {
    // Wait for any in-flight write to finish before swapping paths
    while (this.writeLock) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    this.profilesPath = newProfilesPath;
    this.profilesFile = path.join(newProfilesPath, "profiles.json");
    this.cache = null; // force a fresh disk read on next access
    ensureDirectory(newProfilesPath);
  }

  /**
   * Get all profiles
   */
  async getAllProfiles() {
    if (this.cache === null) {
      await this.loadProfiles();
    }
    return this.cache;
  }

  /**
   * Get a single profile by ID
   */
  async getProfile(id) {
    const profiles = await this.getAllProfiles();
    return profiles.find((p) => p.id === id);
  }

  /**
   * Create a new profile
   */
  async createProfile(profileData = {}) {
    const profiles = await this.getAllProfiles();
    const newProfile = ProfileSchema.create(profileData);

    if (profiles.some((p) => p.id === newProfile.id)) {
      throw new Error(`Profile with id ${newProfile.id} already exists`);
    }

    const validation = ProfileSchema.validate(newProfile);
    if (!validation.valid) {
      throw new Error(`Invalid profile: ${validation.errors.join(", ")}`);
    }

    profiles.push(newProfile);
    await this.saveProfiles(profiles);

    return newProfile;
  }

  /**
   * Update an existing profile
   */
  async updateProfile(id, updates) {
    const profiles = await this.getAllProfiles();
    const index = profiles.findIndex((p) => p.id === id);

    if (index === -1) {
      throw new Error("Profile not found");
    }

    const updatedProfile = ProfileSchema.merge(profiles[index], updates);

    const validation = ProfileSchema.validate(updatedProfile);
    if (!validation.valid) {
      throw new Error(`Invalid profile: ${validation.errors.join(", ")}`);
    }

    profiles[index] = updatedProfile;
    await this.saveProfiles(profiles);

    return updatedProfile;
  }

  /**
   * Delete a profile
   */
  async deleteProfile(id) {
    const profiles = await this.getAllProfiles();
    const index = profiles.findIndex((p) => p.id === id);

    if (index === -1) {
      throw new Error("Profile not found");
    }

    profiles.splice(index, 1);
    await this.saveProfiles(profiles);

    // Optionally delete browser data directory
    const browserDataRoot = getDataPath("browser-data");
    const browserDataPath = assertPathInside(
      browserDataRoot,
      path.join(browserDataRoot, String(id)),
      "browser data path",
    );
    try {
      await fs.rm(browserDataPath, { recursive: true, force: true });
    } catch (e) {
      console.warn(`[ProfileManager] Profile ${id} was deleted, but browser data cleanup failed:`, e);
    }

    return true;
  }

  /**
   * Duplicate a profile
   */
  async duplicateProfile(id) {
    const original = await this.getProfile(id);
    if (!original) {
      throw new Error("Profile not found");
    }

    const {
      id: _id,
      createdAt,
      updatedAt,
      lastUsed,
      lastSession,
      syncState,
      syncError,
      sharedWith,
      sharedBy,
      permission,
      ...copyable
    } = original;

    const duplicate = ProfileSchema.create({
      ...copyable,
      name: `${original.name} (Copy)`,
      fingerprint: JSON.parse(JSON.stringify(original.fingerprint || {})), // Keep same fingerprint
    });

    const profiles = await this.getAllProfiles();
    profiles.push(duplicate);
    await this.saveProfiles(profiles);

    return duplicate;
  }

  /**
   * Export a profile to a file
   */
  async exportProfile(id, filePath) {
    const profile = await this.getProfile(id);
    if (!profile) {
      throw new Error("Profile not found");
    }

    const exportData = ProfileSchema.sanitize(profile, {
      includeProxy: true,
      includeCookies: false,
    });

    await fs.writeFile(filePath, JSON.stringify(exportData, null, 2), "utf8");
    return true;
  }

  /**
   * Import a profile from a file
   */
  async importProfile(filePath) {
    const data = await fs.readFile(filePath, "utf8");
    const importedProfile = JSON.parse(data);
    const {
      id,
      createdAt,
      updatedAt,
      lastUsed,
      lastSession,
      syncState,
      syncError,
      sharedWith,
      sharedBy,
      permission,
      ...importable
    } = importedProfile;

    // Create new profile with imported data but new ID
    const newProfile = ProfileSchema.create({
      ...importable,
      name: importedProfile.name + " (Imported)",
    });

    const profiles = await this.getAllProfiles();
    profiles.push(newProfile);
    await this.saveProfiles(profiles);

    return newProfile;
  }

  /**
   * Search profiles by name or tags
   */
  async searchProfiles(query) {
    const profiles = await this.getAllProfiles();
    const lowerQuery = query.toLowerCase();

    return profiles.filter(
      (p) =>
        p.name.toLowerCase().includes(lowerQuery) ||
        p.notes.toLowerCase().includes(lowerQuery) ||
        p.tags.some((t) => t.toLowerCase().includes(lowerQuery)),
    );
  }

  /**
   * Get profiles by tag
   */
  async getProfilesByTag(tag) {
    const profiles = await this.getAllProfiles();
    return profiles.filter((p) => p.tags.includes(tag));
  }

  /**
   * Get all unique tags
   */
  async getAllTags() {
    const profiles = await this.getAllProfiles();
    const tagSet = new Set();
    profiles.forEach((p) => p.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet);
  }

  /**
   * Calculate total cache size for all profiles
   * @returns {Object} { totalBytes, totalFormatted, profileCount }
   */
  async getCacheSize() {
    const browserDataPath = getDataPath("browser-data");
    let totalBytes = 0;
    let profileCount = 0;

    try {
      const entries = await fs.readdir(browserDataPath, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          profileCount++;
          const profilePath = assertPathInside(
            browserDataPath,
            path.join(browserDataPath, entry.name),
            "cache path",
          );
          totalBytes += await this._getDirectorySize(profilePath);
        }
      }
    } catch (e) {
      // Directory doesn't exist or is empty
      if (e.code !== "ENOENT") {
        console.error("Error calculating cache size:", e);
      }
    }

    return {
      totalBytes,
      totalFormatted: this._formatBytes(totalBytes),
      profileCount,
    };
  }

  /**
   * Clear all browser caches (keeps profile configs)
   * @returns {Object} { success, clearedBytes, clearedProfiles }
   */
  async clearAllCaches() {
    const browserDataPath = getDataPath("browser-data");
    let clearedBytes = 0;
    let clearedProfiles = 0;
    const failures = [];

    try {
      const entries = await fs.readdir(browserDataPath, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const profilePath = assertPathInside(
            browserDataPath,
            path.join(browserDataPath, entry.name),
            "cache path",
          );

          try {
            const profileBytes = await this._getDirectorySize(profilePath);
            await fs.rm(profilePath, { recursive: true, force: true });
            clearedBytes += profileBytes;
            clearedProfiles++;
          } catch (e) {
            failures.push({ profile: entry.name, error: e.message || String(e) });
            console.warn(`[ProfileManager] Failed to clear cache for ${entry.name}:`, e);
          }
        }
      }
    } catch (e) {
      if (e.code !== "ENOENT") {
        console.error("Error clearing caches:", e);
        throw e;
      }
    }

    return {
      success: failures.length === 0,
      clearedBytes,
      clearedFormatted: this._formatBytes(clearedBytes),
      clearedProfiles,
      failures,
      error: failures.length ? `Failed to clear ${failures.length} profile cache folder(s)` : null,
    };
  }

  /**
   * Calculate directory size recursively
   * @private
   */
  async _getDirectorySize(dirPath) {
    let totalSize = 0;

    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const entryPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          totalSize += await this._getDirectorySize(entryPath);
        } else if (entry.isFile()) {
          try {
            const stat = await fs.stat(entryPath);
            totalSize += stat.size;
          } catch (e) {
            // Skip files we can't stat
          }
        }
      }
    } catch (e) {
      // Skip directories we can't read
    }

    return totalSize;
  }

  /**
   * Format bytes to human-readable string
   * @private
   */
  _formatBytes(bytes) {
    if (bytes === 0) return "0 B";

    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  }
}

module.exports = ProfileManager;
