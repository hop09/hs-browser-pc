/**
 * SyncManager - Handles profile data synchronization with the cloud server
 * Only syncs essential data: Cookies, Login Data (passwords), Local Storage
 */

const fs = require('fs');
const path = require('path');
const archiver = require('archiver');
const { EventEmitter } = require('events');
const logger = require('../utils/file-logger');
const { resilientFetch } = require('../utils/network-fetch');
const { assertPathInside } = require('../utils/paths');
const { safeExtractZip } = require('../utils/safe-zip');

class SyncManager extends EventEmitter {
    constructor(authManager, apiBase = 'https://hbrowser.app') {
        super();
        this.authManager = authManager;
        this.apiBase = apiBase;
        this.tokenExpiredNotified = false;
    }

    /**
     * Fetch wrapper with auto-login retry on 401
     */
    async fetchWithAuth(url, options = {}) {
        let token = this.authManager.getToken();

        options = {
            ...options,
            cache: options.cache || 'no-store',
            headers: { ...(options.headers || {}) }
        };

        options.headers['Authorization'] = `Bearer ${token}`;
        options.headers['Accept'] = 'application/json';

        let response = await resilientFetch(url, options);

        if (response.status === 401) {
            logger.info('[Sync] Token expired (401). Attempting auto-login...');
            const loginSuccess = await this.authManager.tryAutoLogin();

            if (loginSuccess) {
                logger.info('[Sync] Auto-login successful. Retrying request...');
                const newToken = this.authManager.getToken();
                options.headers['Authorization'] = `Bearer ${newToken}`;
                response = await resilientFetch(url, options);
            } else {
                logger.warn('[Sync] Auto-login failed. Emitting expiration event.');
                if (!this.tokenExpiredNotified) {
                    this.tokenExpiredNotified = true;
                    this.emit('tokenExpired');
                }
            }
        }

        return response;
    }

    /**
     * Check if response indicates token expiration (Legacy wrapper)
     */
    async checkTokenExpiration(response) {
        // Now handled by fetchWithAuth, but kept for compatibility if needed
        return response.status === 401;
    }

    /**
     * Files/folders to include in sync (relative to browser data folder)
     * These are the ONLY things that matter for session persistence
     */
    getSyncIncludes(storage = {}) {
        const includes = [
            'cookies.json',
            'Cookies',
            'Cookies-journal',
            'Cookies-wal',
            'Cookies-shm',
            'Network/Cookies',
            'Network/Cookies-journal',
            'Network/Cookies-wal',
            'Network/Cookies-shm',
            'Local Storage',
            'Session Storage',
            'Preferences',
            'Secure Preferences',
            'Web Data',
            'Web Data-journal',
            'Web Data-wal',
            'Web Data-shm'
        ];

        if (storage.savePasswords !== false) {
            includes.push(
                'Login Data',
                'Login Data-journal',
                'Login Data-wal',
                'Login Data-shm',
                'Login Data For Account',
                'Login Data For Account-journal'
            );
        }

        if (storage.saveBookmarks !== false) {
            includes.push('Bookmarks', 'Bookmarks.bak');
        }

        if (storage.saveHistory !== false) {
            includes.push(
                'History',
                'History-journal',
                'History Provider Cache',
                'History Provider Cache-journal',
                'Visited Links',
                'Top Sites',
                'Top Sites-journal',
                'Shortcuts',
                'Shortcuts-journal',
                'Favicons',
                'Favicons-journal'
            );
        }

        return includes;
    }

    cleanupSyncTempDir(tempDir, outputPath) {
        try {
            const safeTempDir = assertPathInside(path.dirname(outputPath), tempDir, 'sync temp path');
            if (!path.basename(safeTempDir).startsWith('sync_temp_')) {
                throw new Error(`Refusing unsafe sync temp path: ${tempDir}`);
            }
            fs.rmSync(safeTempDir, { recursive: true, force: true });
        } catch (e) {
            console.warn('[Sync] Failed to clean sync temp directory:', e.message || e);
        }
    }

    getSyncTempZipPath(browserDataPath, profileId, suffix) {
        const fileName = `${profileId}_${suffix}.zip`;
        if (path.basename(fileName) !== fileName) {
            throw new Error(`Refusing unsafe sync temp zip name: ${fileName}`);
        }
        const parentDir = path.resolve(browserDataPath, '..');
        return assertPathInside(parentDir, path.join(parentDir, fileName), 'sync temp zip path');
    }

    /**
     * Create a ZIP of essential profile data
     * Copies files to temp dir first to avoid file locks
     */
    async createSyncPackage(browserDataPath, outputPath, storage = {}) {
        const tempDir = path.join(path.dirname(outputPath), 'sync_temp_' + Date.now());

        // Create temp directory
        fs.mkdirSync(tempDir, { recursive: true });

        const includes = this.getSyncIncludes(storage);
        let filesCopied = 0;

        // Copy files to temp directory (avoids locks)
        for (const item of includes) {
            const srcPath = path.join(browserDataPath, 'Default', item);
            const destPath = path.join(tempDir, item);

            if (fs.existsSync(srcPath)) {
                try {
                    const stat = fs.statSync(srcPath);
                    if (stat.isDirectory()) {
                        fs.cpSync(srcPath, destPath, { recursive: true });
                    } else {
                        // Ensure parent directory exists (e.g. for Network/Cookies)
                        const parentDir = path.dirname(destPath);
                        if (!fs.existsSync(parentDir)) {
                            fs.mkdirSync(parentDir, { recursive: true });
                        }
                        fs.copyFileSync(srcPath, destPath);
                    }
                    filesCopied++;
                } catch (e) {
                    logger.warn(`[Sync] Skipping locked file: ${item} - ${e.message}`);
                }
            }
        }

        if (filesCopied === 0) {
            // Cleanup temp directory
            this.cleanupSyncTempDir(tempDir, outputPath);
            throw new Error('No files to sync');
        }

        // Now zip from temp directory (no locks)
        return new Promise((resolve, reject) => {
            const output = fs.createWriteStream(outputPath);
            const archive = archiver('zip', { zlib: { level: 9 } });

            output.on('close', () => {
                // Cleanup temp directory AFTER archive is complete
                this.cleanupSyncTempDir(tempDir, outputPath);
                resolve(archive.pointer());
            });

            archive.on('error', (err) => {
                this.cleanupSyncTempDir(tempDir, outputPath);
                reject(err);
            });

            archive.pipe(output);
            archive.directory(tempDir, false);
            archive.finalize();
        });
    }

    /**
     * Extract sync package to browser data folder
     */
    async extractSyncPackage(zipPath, browserDataPath) {
        const defaultPath = assertPathInside(
            browserDataPath,
            path.join(browserDataPath, 'Default'),
            'sync extraction path',
        );

        await safeExtractZip(zipPath, defaultPath, {
            allowedRoots: this.getSyncIncludes({}),
        });
    }

    /**
     * Upload profile data to server
     */
    async uploadProfile(profileId, browserDataPath, profileOrStorage = {}) {
        if (!this.authManager.getToken()) throw new Error('Not authenticated');

        const tempZip = this.getSyncTempZipPath(browserDataPath, profileId, 'sync');
        const storage = profileOrStorage?.storage || profileOrStorage || {};

        try {
            // Create sync package
            await this.createSyncPackage(browserDataPath, tempZip, storage);

            // Read file as buffer
            const fileBuffer = fs.readFileSync(tempZip);
            const blob = new Blob([fileBuffer], { type: 'application/zip' });

            // Use native FormData
            const formData = new FormData();
            formData.append('file', blob, `${profileId}.zip`);

            const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles/${profileId}/sync`, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                const message = await this.readErrorMessage(response, 'Upload failed');
                throw new Error(message);
            }

            return true;
        } finally {
            // Cleanup temp file
            if (fs.existsSync(tempZip)) {
                fs.unlinkSync(tempZip);
            }
        }
    }

    /**
     * Download profile data from server
     */
    async downloadProfile(profileId, browserDataPath) {
        if (!this.authManager.getToken()) throw new Error('Not authenticated');

        const tempZip = this.getSyncTempZipPath(browserDataPath, profileId, 'download');

        try {
            const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles/${profileId}/sync`);

            if (response.status === 404) {
                return false;
            }

            if (!response.ok) {
                const message = await this.readErrorMessage(response, 'Download failed');
                throw new Error(message);
            }

            // Save to temp file
            const buffer = await response.arrayBuffer();
            fs.writeFileSync(tempZip, Buffer.from(buffer));

            // Extract
            await this.extractSyncPackage(tempZip, browserDataPath);
            return true;
        } finally {
            if (fs.existsSync(tempZip)) {
                fs.unlinkSync(tempZip);
            }
        }
    }

    async readErrorMessage(response, fallback) {
        try {
            const data = await response.json();
            return data.error || data.message || fallback;
        } catch (_) {
            try {
                const text = await response.text();
                return text || fallback;
            } catch (_) {
                return fallback;
            }
        }
    }

    /**
     * Sync profile metadata (Cloud-First: Create or Update)
     */
    async syncProfileMetadata(profile) {
        if (!this.authManager.getToken()) {
            return false;
        }

        try {
            // Create a copy of the profile to modify for sync
            const profileToSync = { ...profile };

            // Remove runtime-only fields. Editable profile settings stay in
            // metadata so edits round-trip to the server and future launches.
            delete profileToSync.engine;
            delete profileToSync.syncState;
            delete profileToSync.syncError;
            // Sharing is owned by the share endpoint/server. Do not let stale
            // local metadata overwrite or resurrect sharing notes.
            delete profileToSync.sharedWith;
            delete profileToSync.sharedBy;
            delete profileToSync.permission;
            delete profileToSync.shared_with;
            delete profileToSync.shared_by;

            const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: profile.id,
                    name: profile.name,
                    notes: profile.notes || null,
                    metadata: profileToSync
                })
            });

            if (!response.ok) {
                const text = await response.text();
                logger.warn(`[Sync] Metadata sync failed: ${response.status} ${text}`);
                return false;  // Don't throw, just return false
            }

            return true;
        } catch (e) {
            logger.error('[Sync] Metadata sync error:', e.message);
            return false;  // Network error, don't crash
        }
    }

    /**
     * Get all profiles from server (handles pagination automatically)
     */
    async getRemoteProfiles() {
        if (!this.authManager.getToken()) return [];

        try {
            let allProfiles = [];
            let page = 1;
            let hasMore = true;

            while (hasMore) {
                logger.info(`[Sync] Fetching profiles page ${page}...`);

                const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles?page=${page}&per_page=20`);

                if (!response.ok) return allProfiles;

                const result = await response.json();

                // Handle both paginated and legacy non-paginated responses
                if (Array.isArray(result)) {
                    // Legacy response (non-paginated)
                    return result;
                }

                const profiles = result.data || [];
                allProfiles = allProfiles.concat(profiles);
                hasMore = result.has_more === true;
                page++;

                logger.info(`[Sync] Fetched ${profiles.length} profiles (page ${result.current_page}/${result.last_page}, total: ${result.total})`);
            }

            logger.info(`[Sync] Fetched all ${allProfiles.length} profiles`);
            return allProfiles;
        } catch (e) {
            logger.error('[Sync] Failed to fetch remote profiles:', e);
            throw e; // Propagate error to specific UI handling
        }
    }

    /**
     * Get a single page of profiles from server (for infinite scroll)
     * @param {number} page - Page number (1-indexed)
     * @param {number} perPage - Number of profiles per page
     * @returns {Object} { data: [], has_more: boolean, current_page, last_page, total }
     */
    async getRemoteProfilesPage(page = 1, perPage = 20) {
        if (!this.authManager.getToken()) return { data: [], has_more: false, current_page: 1, last_page: 1, total: 0 };

        try {
            logger.info(`[Sync] Fetching profiles page ${page} (per_page: ${perPage})...`);

            const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles?page=${page}&per_page=${perPage}`);

            if (!response.ok) {
                return { data: [], has_more: false, current_page: page, last_page: page, total: 0 };
            }

            const result = await response.json();

            // Handle legacy non-paginated response
            if (Array.isArray(result)) {
                return {
                    data: result,
                    has_more: false,
                    current_page: 1,
                    last_page: 1,
                    total: result.length
                };
            }

            logger.info(`[Sync] Fetched page ${result.current_page}/${result.last_page} (${result.data?.length || 0} profiles)`);
            return result;
        } catch (e) {
            logger.error('[Sync] Failed to fetch profiles page:', e);
            throw e;
        }
    }

    /**
     * Share a profile with another user
     */
    async shareProfile(profileId, username, permission) {
        if (!this.authManager.getToken()) throw new Error('Not authenticated');
        const cleanUsername = String(username || '').trim();
        const cleanPermission = permission === 'write' ? 'write' : 'read';
        if (!cleanUsername) throw new Error('Username or email is required');

        const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles/${profileId}/share`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username: cleanUsername, permission: cleanPermission })
        });

        if (!response.ok) {
            throw new Error(await this.readErrorMessage(response, 'Share failed'));
        }

        logger.info(`[Sync] Shared profile ${profileId} with ${cleanUsername}`);
        return { success: true, profileId, username: cleanUsername, permission: cleanPermission };
    }

    /**
     * Revoke profile access from a user
     */
    async unshareProfile(profileId, username) {
        if (!this.authManager.getToken()) throw new Error('Not authenticated');
        const cleanUsername = String(username || '').trim();
        if (!cleanUsername) throw new Error('Username or email is required');

        const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles/${profileId}/share`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username: cleanUsername })
        });

        if (!response.ok) {
            throw new Error(await this.readErrorMessage(response, 'Unshare failed'));
        }

        logger.info(`[Sync] Revoked profile ${profileId} access from ${cleanUsername}`);
        return { success: true, profileId, username: cleanUsername };
    }

    /**
     * Delete profile from server
     */
    async deleteRemoteProfile(profileId) {
        if (!this.authManager.getToken()) return false;

        try {
            const response = await this.fetchWithAuth(`${this.apiBase}/api/profiles/${profileId}`, {
                method: 'DELETE'
            });

            if (!response.ok) return false;
            return true;
        } catch (e) {
            logger.error('[Sync] Failed to delete remote profile:', e);
            return false;
        }
    }
}

module.exports = SyncManager;
