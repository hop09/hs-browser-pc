/**
 * Utility functions — pure helpers used by multiple components.
 */

export function escapeHTML(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

export function escapeHTMLAttr(str) {
  return (str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatTime(isoStr) {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '—';
    const now = new Date();
    const diffMs = now - d;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHrs = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHrs < 24) return `${diffHrs}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;

    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '—';
  }
}

export function parseOS(ua) {
  if (!ua) return 'Unknown';
  if (/windows nt 10/i.test(ua) || /win10/i.test(ua)) return 'Windows 10';
  if (/windows nt 11/i.test(ua) || /win11/i.test(ua) || (/windows nt 10/i.test(ua) && /build\/2[2-9]/i.test(ua))) return 'Windows 11';
  if (/windows/i.test(ua) || /win/i.test(ua)) return 'Windows';
  if (/mac os x 1[4-9]|macos 1[4-9]/i.test(ua)) return 'macOS';
  if (/mac os x|macos|macintosh/i.test(ua)) return 'macOS';
  if (/linux/i.test(ua)) return 'Linux';
  if (/android/i.test(ua)) return 'Android';
  if (/iphone|ipad/i.test(ua)) return 'iOS';
  return 'Unknown';
}

export function parseBrowser(ua) {
  if (!ua) return 'Chrome';
  const edgeMatch = ua.match(/Edg\/([\d.]+)/);
  if (edgeMatch) return `Edge ${edgeMatch[1].split('.')[0]}`;
  const firefoxMatch = ua.match(/Firefox\/([\d.]+)/);
  if (firefoxMatch) return `Firefox ${firefoxMatch[1].split('.')[0]}`;
  const chromeMatch = ua.match(/Chrome\/([\d.]+)/);
  if (chromeMatch) return `Chrome ${chromeMatch[1].split('.')[0]}`;
  const safariMatch = ua.match(/Version\/([\d.]+).*Safari/);
  if (safariMatch) return `Safari ${safariMatch[1]}`;
  return 'Browser';
}

export function getOSIcon(osName) {
  const lc = osName.toLowerCase();
  if (lc.includes('windows')) {
    return '<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M3 12V6.5l8-1.1V12H3zm0 .5h8v6.6l-8-1.1V12.5zM12.5 12V5.2L22 3.8V12h-9.5zm0 .5H22v8.2l-9.5-1.3V12.5z"/></svg>';
  }
  if (lc.includes('mac') || lc.includes('ios')) {
    return '<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z"/></svg>';
  }
  if (lc.includes('linux')) {
    return '<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12.5 2C9.64 2 8.57 4.55 8.42 5.23c-.1.47-.14 1-.11 1.53-.71.41-1.27 1.04-1.56 1.79C5.99 10.35 7 12.5 7 12.5s-.73 1.67-.73 3c0 1.1.3 1.95.65 2.58-.77.56-1.66 1.35-1.66 2.42 0 1.5 1.88 1.5 2.24 1.5.53 0 1.36-.13 2.06-.5.56.3 1.18.5 1.94.5s1.38-.2 1.94-.5c.7.37 1.53.5 2.06.5.36 0 2.24 0 2.24-1.5 0-1.07-.89-1.86-1.66-2.42.35-.63.65-1.48.65-2.58 0-1.33-.73-3-.73-3s1.01-2.15.25-3.95c-.29-.75-.85-1.38-1.56-1.79.03-.53-.01-1.06-.11-1.53C14.43 4.55 13.36 2 12.5 2z"/></svg>';
  }
  if (lc.includes('android')) {
    return '<svg class="os-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18c0 .55.45 1 1 1h1v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h2v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h1c.55 0 1-.45 1-1V8H6v10zM3.5 8C2.67 8 2 8.67 2 9.5v7c0 .83.67 1.5 1.5 1.5S5 17.33 5 16.5v-7C5 8.67 4.33 8 3.5 8zm17 0c-.83 0-1.5.67-1.5 1.5v7c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-7c0-.83-.67-1.5-1.5-1.5zm-4.97-5.84l1.3-1.3c.2-.2.2-.51 0-.71-.2-.2-.51-.2-.71 0l-1.48 1.48A5.84 5.84 0 0 0 12 1c-.96 0-1.86.23-2.66.63L7.85.15c-.2-.2-.51-.2-.71 0-.2.2-.2.51 0 .71l1.31 1.31A5.97 5.97 0 0 0 6 7h12c0-2.12-1.1-3.98-2.75-5.03h.28zM10 5H9V4h1v1zm5 0h-1V4h1v1z"/></svg>';
  }
  return '<svg class="os-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
}

export function getSharedBadge(profile) {
  const sharedBy = profile.sharedBy || profile.shared_by;
  const sharedWith = profile.sharedWith || profile.shared_with;
  const isSharedByOther = !!sharedBy;
  const isSharedWithOthers = Array.isArray(sharedWith) && sharedWith.length > 0;

  if (isSharedByOther) {
    const byName = typeof sharedBy === 'string' ? sharedBy : (sharedBy.username || sharedBy.email || 'someone');
    return `<span class="shared-badge shared-badge--from" title="Shared by ${escapeHTMLAttr(byName)}">
      <svg class="shared-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
      <span>${escapeHTML(byName)}</span>
    </span>`;
  }

  if (isSharedWithOthers) {
    const count = sharedWith.length;
    const names = sharedWith.map(s => typeof s === 'string' ? s : (s.username || s.email || '?')).join(', ');
    return `<span class="shared-badge shared-badge--to" title="Shared with ${escapeHTMLAttr(names)}">
      <svg class="shared-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
      <span>${count}</span>
    </span>`;
  }

  return '';
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
