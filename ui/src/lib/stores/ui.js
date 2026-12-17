/**
 * UI Stores — reactive state for view routing, modals, panels.
 */

import { writable } from 'svelte/store';

const THEME_STORAGE_KEY = 'hbrowser-theme';

function getSystemTheme() {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function normalizeThemePreference(value) {
  return value === 'dark' || value === 'light' || value === 'system' ? value : 'system';
}

function resolveThemePreference(value) {
  const preference = normalizeThemePreference(value);
  return preference === 'system' ? currentSystemTheme : preference;
}

function getInitialThemePreference() {
  if (typeof window === 'undefined') return 'system';

  try {
    const saved = window.localStorage?.getItem(THEME_STORAGE_KEY);
    return normalizeThemePreference(saved);
  } catch (_) {
    return 'system';
  }
}

function applyTheme(value) {
  if (typeof document === 'undefined') return;

  const normalized = value === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = normalized;
  document.documentElement.style.colorScheme = normalized;
}

let currentSystemTheme = getSystemTheme();
let currentThemePreference = getInitialThemePreference();

export const themePreference = writable(currentThemePreference);
export const theme = writable(resolveThemePreference(currentThemePreference));

theme.subscribe(applyTheme);

export function setTheme(value) {
  themePreference.set(normalizeThemePreference(value));
}

export function toggleTheme() {
  theme.update((value) => {
    const next = value === 'dark' ? 'light' : 'dark';
    themePreference.set(next);
    return next;
  });
}

themePreference.subscribe((value) => {
  currentThemePreference = normalizeThemePreference(value);
  theme.set(resolveThemePreference(currentThemePreference));

  try {
    window.localStorage?.setItem(THEME_STORAGE_KEY, currentThemePreference);
  } catch (_) {}
});

if (typeof window !== 'undefined' && window.matchMedia) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const handleSystemThemeChange = () => {
    currentSystemTheme = media.matches ? 'dark' : 'light';
    if (currentThemePreference === 'system') {
      theme.set(currentSystemTheme);
    }
  };

  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', handleSystemThemeChange);
  } else if (typeof media.addListener === 'function') {
    media.addListener(handleSystemThemeChange);
  }
}

// Current active view: 'profiles' | 'settings'
export const currentView = writable('profiles');

// Create profile panel
export const createPanelOpen = writable(false);

// Edit profile panel
export const editPanelOpen = writable(false);
export const editProfileId = writable(null);

// Share modal
export const shareModalOpen = writable(false);
export const shareTargetIds = writable([]);

// Context menu
export const activeContextMenu = writable(null);

// Defaults panel
export const defaultsPanelOpen = writable(false);

// Settings — engine download state
export const engineDownloading = writable(null);
