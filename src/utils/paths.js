const path = require('path');
const fs = require('fs');
let app = null;
try {
    ({ app } = require('electron'));
} catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

// Get the application root directory
// Works both in development and when packaged
function getAppRoot() {
    // Packaged app: data/engine live beside the installed executable.
    if (app && app.isPackaged) {
        return path.dirname(process.execPath);
    }

    // Development mode - use the project directory. Electron exposes
    // process.resourcesPath even in dev, but that points at node_modules/electron/dist.
    return path.resolve(__dirname, '..', '..');
}

function resolveInside(parentDir, targetPath, label = 'path', options = {}) {
    const parent = path.resolve(parentDir);
    const target = path.resolve(targetPath);
    const relative = path.relative(parent, target);
    const escapes = relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
    if (escapes || (relative === '' && !options.allowParent)) {
        throw new Error(`Refusing unsafe ${label}: ${targetPath}`);
    }
    return target;
}

function assertPathInside(parentDir, targetPath, label = 'path') {
    return resolveInside(parentDir, targetPath, label);
}

// Get the data directory path
function getDataPath(...subPaths) {
    let baseDir;

    // Strict Portability: Always use './data' relative to executable (prod) or project root (dev)
    if (app && app.isPackaged) {
        baseDir = path.join(path.dirname(process.execPath), 'data');
    } else {
        baseDir = path.join(getAppRoot(), 'data');
    }

    for (const subPath of subPaths) {
        const parts = String(subPath).split(/[\/]+/);
        if (!subPath || path.isAbsolute(String(subPath)) || parts.some(part => part === '..' || part === '')) {
            throw new Error(`Refusing unsafe data path segment: ${subPath}`);
        }
    }

    const dataPath = resolveInside(baseDir, path.join(baseDir, ...subPaths), 'data path', { allowParent: subPaths.length === 0 });
    ensureDirectory(dataPath);
    return dataPath;
}

// Get the ix-compatible browser engine path
function getIxEnginePath(...subPaths) {
    const engineDirName = '142-0502';
    const candidates = [];

    if (app && app.isPackaged && process.resourcesPath) {
        candidates.push(path.join(process.resourcesPath, engineDirName));
        candidates.push(path.join(process.resourcesPath, 'app.asar.unpacked', engineDirName));
    }

    candidates.push(getIxEngineInstallPath());

    const engineDir = candidates.find(dir => fs.existsSync(path.join(dir, 'chrome.exe'))) || getIxEngineInstallPath();
    return path.join(engineDir, ...subPaths);
}

// Writable fallback install path for auto-downloaded engine builds
function getIxEngineInstallPath(...subPaths) {
    if (app && app.isPackaged) {
        return path.join(app.getPath('userData'), 'engine', '142-0502', ...subPaths);
    }

    return path.join(getAppRoot(), '142-0502', ...subPaths);
}

// Get the extensions path
function getExtensionsPath() {
    // In production, extensions are likely in resources/extensions
    if (app && app.isPackaged) {
        return path.join(process.resourcesPath, 'extensions');
    }
    return path.join(getAppRoot(), 'extensions');
}

// Get profile data path
function getProfilePath(profileId) {
    const profilesRoot = getDataPath('profiles');
    return assertPathInside(profilesRoot, path.join(profilesRoot, String(profileId)), 'profile path');
}

// Get browser user data path for a profile
function getBrowserDataPath(profileId) {
    const browserDataRoot = getDataPath('browser-data');
    return assertPathInside(browserDataRoot, path.join(browserDataRoot, String(profileId)), 'browser data path');
}

// Ensure a directory exists
function ensureDirectory(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
    return dirPath;
}

// Check if a file exists
function fileExists(filePath) {
    return fs.existsSync(filePath);
}

module.exports = {
    getAppRoot,
    getDataPath,
    getIxEnginePath,
    getIxEngineInstallPath,
    getExtensionsPath,
    getProfilePath,
    getBrowserDataPath,
    ensureDirectory,
    fileExists,
    resolveInside,
    assertPathInside
};
