/**
 * Confirm Modal Store — drives the shared ConfirmModal component.
 *
 * Usage:
 *   import { openConfirm } from '$lib/stores/confirm.js';
 *
 *   openConfirm({
 *     title: 'Delete profile?',
 *     message: 'This cannot be undone.',
 *     confirmLabel: 'Delete',
 *     variant: 'danger',        // 'default' | 'danger' | 'info'
 *     onConfirm: () => { ... },
 *     onCancel: () => { ... }   // optional
 *   });
 */

import { writable } from 'svelte/store';

const defaults = {
  open: false,
  title: 'Confirm',
  message: '',
  confirmLabel: 'Confirm',
  cancelLabel: 'Cancel',
  variant: 'default',
  icon: null,
  showCancel: true,
  onConfirm: null,
  onCancel: null
};

export const confirmModal = writable({ ...defaults });

export function openConfirm(opts = {}) {
  confirmModal.set({ ...defaults, open: true, ...opts });
}

export function closeConfirm() {
  confirmModal.set({ ...defaults });
}
