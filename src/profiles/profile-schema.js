const { v4: uuidv4 } = require('uuid');
const FingerprintManager = require('../browser/fingerprint');

const fingerprintManager = new FingerprintManager();

function normalizePermission(permission, sharedBy) {
    if (permission === 'read' || permission === 'write') return permission;
    return sharedBy ? 'read' : null;
}

function sharingIdentity(entry) {
    if (!entry) return '';
    if (typeof entry === 'string') return entry.trim().toLowerCase();
    return String(entry.username || entry.email || entry.name || '').trim().toLowerCase();
}

function normalizeSharedBy(value) {
    if (!value) return null;
    if (typeof value === 'string') return value.trim() || null;
    if (typeof value === 'object') {
        const username = value.username || value.email || value.name || '';
        return username ? { ...value, username } : null;
    }
    return null;
}

function normalizeSharedWith(value) {
    if (!Array.isArray(value)) return [];
    const byIdentity = new Map();
    for (const entry of value) {
        const identity = sharingIdentity(entry);
        if (!identity) continue;
        const permission = typeof entry === 'object' ? normalizePermission(entry.permission, true) : 'read';
        const normalized = typeof entry === 'string'
            ? { username: entry.trim(), permission }
            : { ...entry, username: entry.username || entry.email || entry.name, permission };
        const existing = byIdentity.get(identity);
        if (existing) {
            byIdentity.set(identity, {
                ...existing,
                permission: existing.permission === 'write' || permission === 'write' ? 'write' : existing.permission
            });
        } else {
            byIdentity.set(identity, normalized);
        }
    }
    return Array.from(byIdentity.values());
}

function normalizeSharing(profile = {}) {
    const sharedBy = normalizeSharedBy(profile.sharedBy ?? profile.shared_by);
    return {
        sharedWith: normalizeSharedWith(profile.sharedWith ?? profile.shared_with),
        sharedBy,
        permission: normalizePermission(profile.permission, sharedBy)
    };
}
const BUILT_IN_EXTENSION_DEFAULTS = {
    'fb-bulk-delete': true,
    'fb-downloader': true,
    'get-token-cookie': true,
    'fingerprint-spoofer': false
};

/**
 * Profile schema definition
 */
const ProfileSchema = {
    /**
     * Create a new profile with defaults
     */
    create(overrides = {}) {
        const id = overrides.id || uuidv4();
        const now = new Date().toISOString();

        // Generate a complete random fingerprint first
        const baseFingerprint = fingerprintManager.generateRandomFingerprint();

        // Merge any fingerprint overrides with the base fingerprint
        let fingerprint = baseFingerprint;
        if (overrides.fingerprint) {
            fingerprint = {
                ...baseFingerprint,
                ...overrides.fingerprint,
                // Deep merge nested objects
                screen: { ...baseFingerprint.screen, ...(overrides.fingerprint.screen || {}) },
                webgl: { ...baseFingerprint.webgl, ...(overrides.fingerprint.webgl || {}) },
                hardware: { ...baseFingerprint.hardware, ...(overrides.fingerprint.hardware || {}) },
                canvas: { ...baseFingerprint.canvas, ...(overrides.fingerprint.canvas || {}) },
                audio: { ...baseFingerprint.audio, ...(overrides.fingerprint.audio || {}) },
                webrtc: { ...baseFingerprint.webrtc, ...(overrides.fingerprint.webrtc || {}) },
                geolocation: { ...baseFingerprint.geolocation, ...(overrides.fingerprint.geolocation || {}) },
                mediaDevices: { ...baseFingerprint.mediaDevices, ...(overrides.fingerprint.mediaDevices || {}) }
            };
        }

        return {
            id,
            name: overrides.name || `Profile ${id.substring(0, 8)}`,
            pinned: overrides.pinned || false,
            notes: overrides.notes || '',
            noteColor: overrides.noteColor || 'gold',
            createdAt: now,
            updatedAt: now,
            lastUsed: null,
            lastSession: null,

            // Start page
            startUrl: overrides.startUrl || 'https://www.google.com',

            // Proxy configuration
            proxy: {
                enabled: false,
                type: 'http', // http, https, socks4, socks5
                host: '',
                port: '',
                username: '',
                password: '',
                ...overrides.proxy
            },

            // Fingerprint configuration (merged with defaults)
            fingerprint: {
                ...fingerprint,
                // Mode settings for "Based on IP" functionality
                languagesMode: 'auto', // 'auto' | 'manual'
                timezoneMode: 'auto',  // 'auto' | 'manual'
                geolocationMode: 'auto', // 'auto' | 'manual' | 'block'
                webrtcMode: 'based_on_ip', // 'disable' | 'real' | 'based_on_ip'
                fontsMode: 'masked', // 'real' | 'masked'
                fontsCount: 130,
                customDns: '',
                audioMode: 'noise',
                ...(overrides.fingerprint || {}),
                // Deep-merge hardware AFTER the top-level spread so it isn't overwritten
                hardware: {
                    ...(fingerprint.hardware || {}),
                    cpuCores: fingerprint.hardware?.cpuCores || 4,
                    memory: fingerprint.hardware?.memory || 8,
                    deviceMemory: fingerprint.hardware?.deviceMemory || fingerprint.hardware?.memory || 8,
                    concurrency: fingerprint.hardware?.cpuCores || fingerprint.hardware?.concurrency || 4,
                    ...(overrides.fingerprint?.hardware || {})
                }
            },

            // Storage settings
            storage: {
                lockSession: false,
                saveTabs: true,
                saveHistory: true,
                saveBookmarks: true,
                enableGoogleServices: false,
                savePasswords: true,
                enableLocalStorage: false,
                browserPlugins: true,
                allowExtensions: true,
                ...(overrides.storage || {}),
                enableGoogleServices: overrides.storage?.enableGoogleServices ?? overrides.storage?.googleServices ?? false
            },

            // Browser launch flags (user-togglable)
            launchFlags: {
                appMode: false,           // --app=<startUrl> (chromeless window)
                disableNotifications: true,
                disableInfobars: true,
                disablePopupBlocking: true,
                disablePasswordBubble: true,
                muteAudio: false,
                hideCrashRestore: true,
                allowDevTools: false,
                lockScreenSize: false,
                ...(overrides.launchFlags || {})
            },

            // Browser engine is fixed to the 142-0502 ix build.
            engine: 'ix',

            // Cookies (stored separately in browser data)
            cookies: overrides.cookies || [],

            // Custom bookmarks for this profile
            bookmarks: overrides.bookmarks || [
                { name: 'Google', url: 'https://www.google.com/' },
                { name: 'YouTube', url: 'https://www.youtube.com/' },
                { name: 'Gmail', url: 'https://mail.google.com/' },
                { name: 'Twitter/X', url: 'https://x.com/' },
                { name: 'Facebook', url: 'https://www.facebook.com/' },
                { name: 'Instagram', url: 'https://www.instagram.com/' },
                { name: 'Amazon', url: 'https://www.amazon.com/' },
                { name: 'Reddit', url: 'https://www.reddit.com/' }
            ],

            // Tags for organization
            tags: overrides.tags || [],

            // Custom metadata
            metadata: overrides.metadata || {},

            // Sharing info (server-owned sticky note, kept in one shape)
            ...normalizeSharing(overrides),

            // Built-in default extensions toggle state (local only)
            // Map of extension id -> boolean (enabled/disabled)
            defaultExtensions: {
                ...BUILT_IN_EXTENSION_DEFAULTS,
                ...(overrides.defaultExtensions || {}),
                'fingerprint-spoofer': false
            },

            // Local extensions (array of {path, name})
            // NOTE: Local only - NOT synced to cloud
            extensions: overrides.extensions || []
        };
    },

    /**
     * Validate profile data
     */
    validate(profile) {
        const errors = [];

        if (!profile.id) {
            errors.push('Profile ID is required');
        }

        if (!profile.name || profile.name.trim() === '') {
            errors.push('Profile name is required');
        }

        if (profile.proxy && profile.proxy.enabled) {
            if (!profile.proxy.host) {
                errors.push('Proxy host is required when proxy is enabled');
            }
            if (!profile.proxy.port) {
                errors.push('Proxy port is required when proxy is enabled');
            }
        }

        if (profile.fingerprint) {
            if (!profile.fingerprint.userAgent) {
                errors.push('User agent is required in fingerprint');
            }
        }

        if (profile.sharedWith !== undefined && !Array.isArray(profile.sharedWith)) {
            errors.push('Shared-with list must be an array');
        }
        if (profile.permission !== undefined && profile.permission !== null && !['read', 'write'].includes(profile.permission)) {
            errors.push('Sharing permission must be read or write');
        }
        if (profile.sharedBy !== undefined && profile.sharedBy !== null && !normalizeSharedBy(profile.sharedBy)) {
            errors.push('Shared-by value is invalid');
        }

        return {
            valid: errors.length === 0,
            errors
        };
    },

    /**
     * Merge profile update with existing profile
     */
    merge(existing, updates) {
        const merged = {
            ...existing,
            ...updates,
            updatedAt: new Date().toISOString()
        };

        // Deep merge nested objects
        if (updates.proxy) {
            merged.proxy = { ...existing.proxy, ...updates.proxy };
        }
        if (updates.fingerprint) {
            merged.fingerprint = { ...existing.fingerprint, ...updates.fingerprint };
            if (updates.fingerprint.screen) {
                merged.fingerprint.screen = { ...existing.fingerprint.screen, ...updates.fingerprint.screen };
            }
            if (updates.fingerprint.webgl) {
                merged.fingerprint.webgl = { ...existing.fingerprint.webgl, ...updates.fingerprint.webgl };
            }
            if (updates.fingerprint.hardware) {
                merged.fingerprint.hardware = { ...existing.fingerprint.hardware, ...updates.fingerprint.hardware };
            }
            if (updates.fingerprint.canvas) {
                merged.fingerprint.canvas = { ...existing.fingerprint.canvas, ...updates.fingerprint.canvas };
            }
            if (updates.fingerprint.audio) {
                merged.fingerprint.audio = { ...existing.fingerprint.audio, ...updates.fingerprint.audio };
            }
            if (updates.fingerprint.mediaDevices) {
                merged.fingerprint.mediaDevices = { ...existing.fingerprint.mediaDevices, ...updates.fingerprint.mediaDevices };
            }
        }
        if (updates.storage) {
            merged.storage = { ...existing.storage, ...updates.storage };
            if (updates.storage.googleServices !== undefined && updates.storage.enableGoogleServices === undefined) {
                merged.storage.enableGoogleServices = updates.storage.googleServices;
            }
        }
        if (updates.metadata) {
            merged.metadata = { ...existing.metadata, ...updates.metadata };
        }
        if (updates.lastSession) {
            merged.lastSession = { ...existing.lastSession, ...updates.lastSession };
        }
        const hasSharingUpdate = ['sharedWith', 'shared_with', 'sharedBy', 'shared_by', 'permission']
            .some((key) => Object.prototype.hasOwnProperty.call(updates, key));
        if (hasSharingUpdate) {
            Object.assign(merged, normalizeSharing({
                sharedWith: updates.sharedWith ?? updates.shared_with ?? existing.sharedWith,
                sharedBy: updates.sharedBy ?? updates.shared_by ?? existing.sharedBy,
                permission: updates.permission ?? existing.permission
            }));
        } else {
            Object.assign(merged, normalizeSharing(existing));
        }

        // Preserve immutable fields
        merged.id = existing.id;
        merged.createdAt = existing.createdAt;

        return merged;
    },

    /**
     * Sanitize profile for export (remove sensitive data)
     */
    sanitize(profile, options = {}) {
        const sanitized = { ...profile };

        if (!options.includeProxy) {
            if (sanitized.proxy) {
                sanitized.proxy = {
                    ...sanitized.proxy,
                    username: '',
                    password: ''
                };
            }
        }

        if (!options.includeCookies) {
            sanitized.cookies = [];
        }

        // Sharing belongs to the account/server, not to an exported profile file.
        sanitized.sharedWith = [];
        sanitized.sharedBy = null;
        sanitized.permission = null;

        return sanitized;
    },

    normalizeSharing,

    /**
     * Get default fingerprint
     */
    getDefaultFingerprint() {
        return fingerprintManager.generateRandomFingerprint();
    }
};

module.exports = ProfileSchema;
