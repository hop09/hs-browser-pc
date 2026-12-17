const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods to the renderer process
contextBridge.exposeInMainWorld('electronAPI', {
    // Window controls
    window: {
        minimize: () => ipcRenderer.invoke('window:minimize'),
        maximize: () => ipcRenderer.invoke('window:maximize'),
        close: () => ipcRenderer.invoke('window:close')
    },

    app: {
        checkVersion: () => ipcRenderer.invoke('app:checkVersion')
    },

    // Profile management
    profiles: {
        getAll: () => ipcRenderer.invoke('profiles:getAll'),
        get: (id) => ipcRenderer.invoke('profiles:get', id),
        create: (data) => ipcRenderer.invoke('profiles:create', data),
        update: (id, data) => ipcRenderer.invoke('profiles:update', id, data),
        delete: (id) => ipcRenderer.invoke('profiles:delete', id),
        duplicate: (id) => ipcRenderer.invoke('profiles:duplicate', id),
        export: (id) => ipcRenderer.invoke('profiles:export', id),
        import: () => ipcRenderer.invoke('profiles:import'),
        share: (id, email, permission = 'read') => ipcRenderer.invoke('profiles:share', id, email, permission),
        unshare: (id, email) => ipcRenderer.invoke('profiles:unshare', id, email)
    },

    // Browser control
    browser: {
        launch: (profileId) => ipcRenderer.invoke('browser:launch', profileId),
        close: (profileId) => ipcRenderer.invoke('browser:close', profileId),
        focus: (profileId) => ipcRenderer.invoke('browser:focus', profileId),
        isRunning: (profileId) => ipcRenderer.invoke('browser:isRunning', profileId),
        getRunning: () => ipcRenderer.invoke('browser:getRunning'),
        cleanup: () => ipcRenderer.invoke('browser:cleanup'),
        onStatus: (callback) => {
            const handler = (_event, data) => callback(data);
            ipcRenderer.on('browser:status', handler);
            return () => ipcRenderer.removeListener('browser:status', handler);
        }
    },

    // Chromium management
    chromium: {
        status: () => ipcRenderer.invoke('chromium:status'),
        download: () => ipcRenderer.invoke('chromium:download'),
        getEnginesStatus: () => ipcRenderer.invoke('chromium:getEnginesStatus'),
        onDownloadProgress: (callback) => {
            const handler = (_event, progress) => callback(progress);
            ipcRenderer.on('chromium:downloadProgress', handler);
            return () => ipcRenderer.removeListener('chromium:downloadProgress', handler);
        }
    },

    // Geolocation detection
    geo: {
        detect: () => ipcRenderer.invoke('geo:detect'),
        detectThroughProxy: (proxyConfig) => ipcRenderer.invoke('geo:detectThroughProxy', proxyConfig)
    },

    // Proxy management
    proxy: {
        loadPool: () => ipcRenderer.invoke('proxy:loadPool'),
        savePool: (proxies) => ipcRenderer.invoke('proxy:savePool', proxies),
        check: (proxyConfig) => ipcRenderer.invoke('proxy:check', proxyConfig),
        parseList: (text) => ipcRenderer.invoke('proxy:parseList', text),
        checkMany: (proxies) => ipcRenderer.invoke('proxy:checkMany', proxies),
        onCheckProgress: (callback) => {
            const handler = (_event, progress) => callback(progress);
            ipcRenderer.on('proxy:checkProgress', handler);
            return () => ipcRenderer.removeListener('proxy:checkProgress', handler);
        }
    },

    // Locale data (timezones, languages)
    locale: {
        getData: () => ipcRenderer.invoke('locale:getData')
    },

    // Fingerprint management
    fingerprint: {
        generateFromIP: (proxyConfig) => ipcRenderer.invoke('fingerprint:generateFromIP', proxyConfig),
        refresh: () => ipcRenderer.invoke('fingerprint:refresh'),
        generateForOS: (platform, browser = 'chrome') => ipcRenderer.invoke('fingerprint:generateForOS', platform, browser),
        getLocaleData: () => ipcRenderer.invoke('fingerprint:getLocaleData')
    },

    // Authentication
    auth: {
        login: (username, password) => ipcRenderer.invoke('auth:login', { username, password }),
        register: (username, email, password) => ipcRenderer.invoke('auth:register', { username, email, password }),
        getUser: () => ipcRenderer.invoke('auth:get-user'),
        updateUser: (data) => ipcRenderer.invoke('auth:update-user', data),
        logout: () => ipcRenderer.invoke('auth:logout'),
        onAuthStateChanged: (callback) => {
            const handler = (_event, user) => callback(user);
            ipcRenderer.on('auth:state-changed', handler);
            return () => ipcRenderer.removeListener('auth:state-changed', handler);
        }
    },

    // Cloud Sync
    sync: {
        getRemoteProfiles: () => ipcRenderer.invoke('sync:getRemoteProfiles'),
        getRemoteProfilesPage: (page, perPage = 20) => ipcRenderer.invoke('sync:getRemoteProfilesPage', { page, perPage }),
        syncProfileMetadata: (profile) => ipcRenderer.invoke('sync:syncProfileMetadata', profile),
        shareProfile: (profileId, username, permission) => ipcRenderer.invoke('sync:shareProfile', { profileId, username, permission })
    },

    // Cache Management
    cache: {
        getSize: () => ipcRenderer.invoke('cache:getSize'),
        clearAll: () => ipcRenderer.invoke('cache:clearAll'),
        getDetails: () => ipcRenderer.invoke('cache:getDetails'),
        clearBrowserData: () => ipcRenderer.invoke('cache:clearBrowserData'),
        clearAppCache: () => ipcRenderer.invoke('cache:clearAppCache')
    },

    // Cookie Management (per-profile browser cookies)
    cookies: {
        get: (profileId) => ipcRenderer.invoke('cookies:get', profileId),
        save: (profileId, cookies) => ipcRenderer.invoke('cookies:save', profileId, cookies)
    },

    // Settings (Defaults)
    settings: {
        loadDefaults: () => ipcRenderer.invoke('settings:loadDefaults'),
        saveDefaults: (defaults) => ipcRenderer.invoke('settings:saveDefaults', defaults)
    },

    // Friday Bridge
    fridayBridge: {
        getStatus: () => ipcRenderer.invoke('fridayBridge:getStatus'),
        setEnabled: (enabled) => ipcRenderer.invoke('fridayBridge:setEnabled', enabled)
    },

    // Extensions Management
    extensions: {
        selectFolder: () => ipcRenderer.invoke('extensions:selectFolder'),
        getDefaults: () => ipcRenderer.invoke('extensions:getDefaults'),
        loadPool: () => ipcRenderer.invoke('extensions:loadPool'),
        saveUserPool: (extensions) => ipcRenderer.invoke('extensions:saveUserPool', extensions),
        deleteUserExtension: (extensionId) => ipcRenderer.invoke('extensions:deleteUserExtension', extensionId)
    },

    // Chromium Download Events
    onDownloadStart: (callback) => {
        const handler = (...args) => callback(...args);
        ipcRenderer.on('chromium-download-start', handler);
        return () => ipcRenderer.removeListener('chromium-download-start', handler);
    },
    onDownloadProgress: (callback) => {
        const handler = (_event, value) => callback(value);
        ipcRenderer.on('chromium-download-progress', handler);
        return () => ipcRenderer.removeListener('chromium-download-progress', handler);
    },
    onDownloadComplete: (callback) => {
        const handler = (...args) => callback(...args);
        ipcRenderer.on('chromium-download-complete', handler);
        return () => ipcRenderer.removeListener('chromium-download-complete', handler);
    },
    onDownloadError: (callback) => {
        const handler = (_event, value) => callback(value);
        ipcRenderer.on('chromium-download-error', handler);
        return () => ipcRenderer.removeListener('chromium-download-error', handler);
    }
});

