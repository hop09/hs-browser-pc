/**
 * Profile Defaults Store — persists default settings for new profiles.
 * Loaded from disk on mount, saved on every change.
 */
import { writable, get } from 'svelte/store';

export const profileDefaults = writable(null); // null = not yet loaded

const EMPTY_DEFAULTS = {
  engine: 'ix',
  fridayBridge: {
    enabled: true
  },
  proxy: {
    enabled: false,
    type: 'http',
    host: '',
    port: '',
    username: '',
    password: ''
  },
  bookmarks: [
    { name: 'Google', url: 'https://www.google.com/' },
    { name: 'YouTube', url: 'https://www.youtube.com/' },
    { name: 'Gmail', url: 'https://mail.google.com/' },
    { name: 'Twitter/X', url: 'https://x.com/' },
    { name: 'Facebook', url: 'https://www.facebook.com/' },
    { name: 'Instagram', url: 'https://www.instagram.com/' },
    { name: 'Amazon', url: 'https://www.amazon.com/' },
    { name: 'Reddit', url: 'https://www.reddit.com/' }
  ],
  bookmarksEnabled: true,
  group: '',
  defaultExtensions: {
    'fb-bulk-delete': true,
    'fb-downloader': true,
    'get-token-cookie': true,
    'fingerprint-spoofer': false
  },
  extensions: [],
  startUrl: 'https://www.google.com',
  noteColor: 'gold',
  storage: {
    saveTabs: true,
    saveHistory: true,
    saveBookmarks: true,
    savePasswords: true,
    enableGoogleServices: false,
    allowExtensions: true,
    browserPlugins: true
  },
  fingerprint: {
    languagesMode: 'auto',
    timezoneMode: 'auto',
    geolocationMode: 'auto',
    webrtcMode: 'based_on_ip',
    canvasMode: 'noise',
    webglImageMode: 'noise',
    webglMetaMode: 'noise',
    audioMode: 'noise',
    mediaDeviceMode: 'masked',
    clientRectsMode: 'noise',
    fontsMode: 'masked',
    doNotTrack: 'default',
    fpOs: 'windows',
    fpBrowser: 'chrome',
    language: 'en-US',
    timezone: '',
    geoLat: '',
    geoLng: '',
    fpCpuCores: '4',
    fpMemory: '8',
    fpScreenRes: 'auto'
  },
  launchFlags: {
    appMode: false,
    disableNotifications: true,
    disableInfobars: true,
    disablePopupBlocking: true,
    disablePasswordBubble: true,
    muteAudio: false,
    hideCrashRestore: true,
    allowDevTools: false,
    lockScreenSize: false
  }
};

/**
 * Load defaults from disk. Returns the merged defaults object.
 */
export async function loadDefaults() {
  try {
    const saved = await window.electronAPI.settings.loadDefaults();
    const merged = saved ? deepMerge(structuredClone(EMPTY_DEFAULTS), saved) : structuredClone(EMPTY_DEFAULTS);
    profileDefaults.set(merged);
    return merged;
  } catch (err) {
    console.error('Failed to load profile defaults:', err);
    const fallback = structuredClone(EMPTY_DEFAULTS);
    profileDefaults.set(fallback);
    return fallback;
  }
}

/**
 * Save current defaults to disk.
 */
export async function saveDefaults(data) {
  try {
    profileDefaults.set(data);
    await window.electronAPI.settings.saveDefaults(data);
    return true;
  } catch (err) {
    console.error('Failed to save profile defaults:', err);
    return false;
  }
}

/**
 * Get current defaults (sync).
 */
export function getDefaults() {
  return get(profileDefaults) || structuredClone(EMPTY_DEFAULTS);
}

export function getEmptyDefaults() {
  return structuredClone(EMPTY_DEFAULTS);
}

/** Deep merge: target gets values from source where source has them */
function deepMerge(target, source) {
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      if (!target[key] || typeof target[key] !== 'object') target[key] = {};
      deepMerge(target[key], source[key]);
    } else {
      target[key] = source[key];
    }
  }
  return target;
}
