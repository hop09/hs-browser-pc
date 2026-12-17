// ─────────────────────────────────────────────────────────
//  Hamza Extractor v4.3 — Side Panel + Export + Built-in HQ Resolver + Downloads
// ─────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);

const HARDCODED_FB_REELS_DOC_ID  = '26383488447980540';
const HARDCODED_FB_PHOTOS_DOC_ID = '25560123913661870';
const HARDCODED_COLLECTION_ID    = '';

const state = {
  mode: 'reels',
  running: false,
  stopping: false,
  lastItems: [],
  lastMeta: null,
  pollTimer: null,
  targetTabId: null,
  logLines: []
};

const ACTIONS = {
  json: { label: 'Export JSON', export: 'json', download: false },
  csv: { label: 'Export CSV', export: 'csv', download: false },
  urls: { label: 'Export URLs TXT', export: 'urls', download: false },
  download: { label: 'Download Content', export: null, download: true },
  json_download: { label: 'Export JSON + Download', export: 'json', download: true },
  csv_download: { label: 'Export CSV + Download', export: 'csv', download: true }
};

// ── Init ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  wireEvents();
  await loadSettings();
  switchTab(localStorage.getItem('hamza_mode') || 'reels');
  setStatus('Ready', 'Open a Facebook profile Reels or Photos tab, choose an action, then press Start.');
  await hydrateActiveTabHint();
});

function wireEvents() {
  $('tabReels').addEventListener('click', () => switchTab('reels'));
  $('tabPhotos').addEventListener('click', () => switchTab('photos'));
  $('startBtn').addEventListener('click', startWorkflow);
  $('stopBtn').addEventListener('click', stopWorkflow);
  $('openTargetBtn').addEventListener('click', openTargetTab);
  $('downloadLastBtn').addEventListener('click', () => downloadMediaFromLast());
  $('exportLastJsonBtn').addEventListener('click', () => exportLast('json'));
  $('exportLastCsvBtn').addEventListener('click', () => exportLast('csv'));
  $('exportLastUrlsBtn')?.addEventListener('click', () => exportLast('urls'));
  $('copyYtdlpBtn')?.addEventListener('click', copyYtDlpCommand);
  $('copyYtdlpBtnHq')?.addEventListener('click', copyYtDlpCommand);
  $('clearLogBtn').addEventListener('click', () => resetLog());
  $('downloadsFolderBtn').addEventListener('click', () => chrome.downloads.showDefaultFolder());
  $('saveSettingsBtn').addEventListener('click', saveSettings);
  ['maxPages','delay','downloadDelay','downloadLimit','folderPrefix','resolverWait','actionType','deepResolver','resolveReels','resolvePhotos','fallbackThumbs','docId','collectionId','imgDocId','imgCollectionId']
    .forEach(id => $(id)?.addEventListener('change', saveSettings));
}

function switchTab(mode) {
  state.mode = mode === 'photos' ? 'photos' : 'reels';
  document.body.dataset.mode = state.mode;
  localStorage.setItem('hamza_mode', state.mode);
  const photos = state.mode === 'photos';
  $('tabReels').classList.toggle('active', !photos);
  $('tabPhotos').classList.toggle('active', photos);
  $('modeBadge').textContent = photos ? 'PHOTOS' : 'REELS';
  $('modeBadge').className = 'badge ' + (photos ? 'badge-green' : 'badge-blue');
  $('targetHelp').textContent = photos
    ? 'Target: Facebook profile Photos tab. Built-in HQ mode resolves larger image URLs before downloading.'
    : 'Target: Facebook profile Reels tab. Built-in HQ mode resolves playable MP4 URLs before downloading.';
  $('openTargetBtn').textContent = photos ? 'Open Photos Tab' : 'Open Reels Tab';
  renderStats(0, 0, 0, 0);
  state.lastItems = [];
  state.lastMeta = null;
  updateLastButtons();
}

async function loadSettings() {
  $('docId').value           = localStorage.getItem('fb_reels_doc_id')         || HARDCODED_FB_REELS_DOC_ID;
  $('collectionId').value    = localStorage.getItem('fb_reels_collection_id')  || HARDCODED_COLLECTION_ID;
  $('imgDocId').value        = localStorage.getItem('fb_photos_doc_id')        || HARDCODED_FB_PHOTOS_DOC_ID;
  $('imgCollectionId').value = localStorage.getItem('fb_photos_collection_id') || HARDCODED_COLLECTION_ID;
  $('maxPages').value        = localStorage.getItem('hamza_max_pages')         || '20';
  $('delay').value           = localStorage.getItem('hamza_extract_delay')     || '1500';
  $('downloadDelay').value   = localStorage.getItem('hamza_download_delay')    || '450';
  $('downloadLimit').value   = localStorage.getItem('hamza_download_limit')    || '0';
  $('folderPrefix').value    = localStorage.getItem('hamza_folder_prefix')     || 'Hamza Extractor';
  if ($('resolverWait')) $('resolverWait').value = localStorage.getItem('hamza_resolver_wait') || '2600';
  $('actionType').value      = localStorage.getItem('hamza_action_type')       || 'json';
  if ($('deepResolver')) $('deepResolver').checked = localStorage.getItem('hamza_deep_resolver') !== '0';
  $('resolveReels').checked = localStorage.getItem('hamza_resolve_reels') !== '0';
  if ($('resolvePhotos')) $('resolvePhotos').checked = localStorage.getItem('hamza_resolve_photos') !== '0';
  $('fallbackThumbs').checked = localStorage.getItem('hamza_fallback_thumbs') === '1';
}

function saveSettings() {
  localStorage.setItem('fb_reels_doc_id', String($('docId').value || '').trim());
  localStorage.setItem('fb_reels_collection_id', String($('collectionId').value || '').trim());
  localStorage.setItem('fb_photos_doc_id', String($('imgDocId').value || '').trim());
  localStorage.setItem('fb_photos_collection_id', String($('imgCollectionId').value || '').trim());
  localStorage.setItem('hamza_max_pages', String($('maxPages').value || '20'));
  localStorage.setItem('hamza_extract_delay', String($('delay').value || '1500'));
  localStorage.setItem('hamza_download_delay', String($('downloadDelay').value || '450'));
  localStorage.setItem('hamza_download_limit', String($('downloadLimit').value || '0'));
  localStorage.setItem('hamza_folder_prefix', String($('folderPrefix').value || 'Hamza Extractor'));
  if ($('resolverWait')) localStorage.setItem('hamza_resolver_wait', String($('resolverWait').value || '2600'));
  localStorage.setItem('hamza_action_type', String($('actionType').value || 'json'));
  if ($('deepResolver')) localStorage.setItem('hamza_deep_resolver', $('deepResolver').checked ? '1' : '0');
  localStorage.setItem('hamza_resolve_reels', $('resolveReels').checked ? '1' : '0');
  if ($('resolvePhotos')) localStorage.setItem('hamza_resolve_photos', $('resolvePhotos').checked ? '1' : '0');
  localStorage.setItem('hamza_fallback_thumbs', $('fallbackThumbs').checked ? '1' : '0');
  setStatus('Settings saved', 'Your extraction and download preferences are saved in this browser.');
}

// ── UI helpers ────────────────────────────────────────────
function setStatus(title, detail = '') {
  $('statusTitle').textContent = title;
  $('statusDetail').textContent = detail;
}

function pushLog(line) {
  const stamp = new Date().toLocaleTimeString();
  state.logLines.push(`[${stamp}] ${line}`);
  while (state.logLines.length > 160) state.logLines.shift();
  $('log').textContent = state.logLines.join('\n');
  $('log').scrollTop = $('log').scrollHeight;
}

function resetLog() {
  state.logLines = [];
  $('log').textContent = 'Log cleared.';
}

function renderStats(total = 0, batches = 0, last = 0, downloads = 0) {
  $('totalStat').textContent = total;
  $('batchStat').textContent = batches;
  $('lastStat').textContent = last;
  $('downloadStat').textContent = downloads;
}

function setRunning(isRunning) {
  state.running = isRunning;
  $('startBtn').disabled = isRunning;
  $('stopBtn').disabled = !isRunning;
  $('tabReels').disabled = isRunning;
  $('tabPhotos').disabled = isRunning;
  $('actionType').disabled = isRunning;
  $('busyDot').classList.toggle('live', isRunning);
}

function updateLastButtons() {
  const hasItems = state.lastItems.length > 0;
  $('downloadLastBtn').disabled = !hasItems;
  $('exportLastJsonBtn').disabled = !hasItems;
  $('exportLastCsvBtn').disabled = !hasItems;
  if ($('exportLastUrlsBtn')) $('exportLastUrlsBtn').disabled = !hasItems;
}


function sanitizeName(input, fallback = 'file') {
  const cleaned = String(input || fallback)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/(www\.|web\.|m\.)?facebook\.com\//.test(tab.url || '')) {
    throw new Error('Open a facebook.com profile tab first.');
  }
  return tab;
}

async function hydrateActiveTabHint() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const ok = tab?.url && /^https:\/\/(www\.|web\.|m\.)?facebook\.com\//.test(tab.url);
    $('activeTabHint').textContent = ok ? 'Facebook tab detected' : 'Open a Facebook profile tab';
    $('activeTabHint').className = 'pill ' + (ok ? 'ok' : 'warn');
  } catch {
    $('activeTabHint').textContent = 'Tab check unavailable';
    $('activeTabHint').className = 'pill warn';
  }
}

// ── CSV builders ──────────────────────────────────────────
function csvEscape(v) { return '"' + String(v ?? '').replaceAll('"', '""') + '"'; }
function toCsvReels(items) {
  const cols = ['reel_id','url','title','owner','thumbnail','video_url','hd_url','sd_url','source'];
  return [cols.join(','), ...items.map(x => cols.map(c => csvEscape(x[c])).join(','))].join('\n');
}
function toCsvPhotos(items) {
  const cols = ['photo_id','highres_url','full_url','thumbnail_url','width','height','accessibility_caption','photo_page_url'];
  return [cols.join(','), ...items.map(x => cols.map(c => csvEscape(x[c])).join(','))].join('\n');
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: true, conflictAction: 'uniquify' }, (downloadId) => {
      const err = chrome.runtime.lastError;
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      if (err) reject(new Error(err.message));
      else resolve(downloadId);
    });
  });
}

function extensionForUrl(url, mode, fallbackThumb = false) {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const match = pathname.match(/\.([a-z0-9]{2,5})$/i);
    if (match) return match[1].replace('jpeg', 'jpg');
  } catch {}
  if (mode === 'reels' && !fallbackThumb) return 'mp4';
  return mode === 'photos' || fallbackThumb ? 'jpg' : 'bin';
}

function mediaCandidate(item, mode, allowThumbFallback = true) {
  if (mode === 'photos') {
    const url = item.highres_url || item.full_url || item.original_url || item.viewer_image_url || item.thumbnail_url;
    return url ? { url, fallbackThumb: false, resolved: false } : null;
  }
  const url = item.hd_url || item.browser_native_hd_url || item.playable_url_quality_hd || item.video_url || item.sd_url || item.playable_url || item.browser_native_sd_url;
  if (url) return { url, fallbackThumb: false, resolved: false };
  if (allowThumbFallback && $('fallbackThumbs').checked && item.thumbnail) return { url: item.thumbnail, fallbackThumb: true, resolved: false };
  return null;
}

function fileNameForItem(item, index, mode, candidate) {
  const folderRoot = sanitizeName($('folderPrefix').value || 'Hamza Extractor', 'Hamza Extractor');
  const folderMode = mode === 'photos' ? 'Photos' : 'Reels';
  const id = sanitizeName(item.photo_id || item.reel_id || String(index + 1).padStart(4, '0'), String(index + 1));
  const title = sanitizeName(item.title || item.accessibility_caption || '', '');
  const ext = extensionForUrl(candidate.url, mode, candidate.fallbackThumb);
  const base = title ? `${id}-${title}` : id;
  return `${folderRoot}/${folderMode}/${sanitizeName(base, id)}.${ext}`;
}

async function downloadSingle(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' }, (downloadId) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(downloadId);
    });
  });
}

function reelDisplayId(item, index) {
  return item.reel_id || (String(item.url || '').match(/\/(?:reel|reels)\/(\d+)/) || [])[1] || String(index + 1).padStart(4, '0');
}

async function resolveReelMedia(item, index) {
  if (!$('resolveReels')?.checked) return null;
  const reelId = reelDisplayId(item, index);
  const reelUrl = item.url && /\/reel[s]?\//.test(item.url) ? item.url : (reelId ? `https://www.facebook.com/reel/${reelId}` : '');
  if (!reelUrl || /\/reel\/?$/.test(reelUrl)) return null;

  const tab = state.targetTabId ? { id: state.targetTabId } : await getActiveTab();
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    args: [reelUrl],
    func: async (targetUrl) => {
      const normalizeText = (text) => String(text || '')
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\\u0025/gi, '%')
        .replace(/\\u0026/gi, '&')
        .replace(/\\u003d/gi, '=')
        .replace(/\\u003a/gi, ':')
        .replace(/\\u002f/gi, '/')
        .replace(/\u0025/gi, '%')
        .replace(/\u0026/gi, '&')
        .replace(/\u003d/gi, '=')
        .replace(/\u003a/gi, ':')
        .replace(/\u002f/gi, '/')
        .replace(/\\\//g, '/')
        .replace(/\\"/g, '"');

      const cleanUrl = (url) => {
        let s = normalizeText(url).trim();
        s = s.replace(/^["']+|["']+$/g, '');
        s = s.replace(/\\/g, '');
        s = s.replace(/,(?:null|false|true)$/i, '');
        return s;
      };

      const validVideo = (url) => /^https?:\/\//i.test(url) && (/\.mp4(?:\?|$)/i.test(url) || /video[^/]*\.fbcdn\.net/i.test(url) || /\.fbsbx\.com/i.test(url));

      const extractVideo = (html) => {
        const text = normalizeText(html);
        const candidates = [];
        const keys = [
          'browser_native_hd_url', 'playable_url_quality_hd', 'hd_src',
          'browser_native_sd_url', 'playable_url', 'sd_src',
          'preferred_video_url', 'download_url'
        ];

        for (const key of keys) {
          const re = new RegExp('"' + key + '"\\s*:\\s*"([^"\\n]+)"', 'g');
          let m;
          while ((m = re.exec(text))) {
            const url = cleanUrl(m[1]);
            if (validVideo(url)) candidates.push({ key, url });
          }
        }

        const general = /https?:\/\/[^"'<>\s\\]+(?:\.mp4|video[^"'<>\s\\]*fbcdn\.net|\.fbsbx\.com)[^"'<>\s\\]*/gi;
        let m;
        while ((m = general.exec(text))) {
          const url = cleanUrl(m[0]);
          if (validVideo(url)) candidates.push({ key: 'direct_scan', url });
        }

        const seen = new Set();
        return candidates.filter(c => c.url && !seen.has(c.url) && seen.add(c.url));
      };

      try {
        const res = await fetch(targetUrl, {
          method: 'GET',
          credentials: 'include',
          headers: { 'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }
        });
        const html = await res.text();
        const candidates = extractVideo(html);
        return { ok: true, status: res.status, targetUrl, candidates };
      } catch (e) {
        return { ok: false, targetUrl, error: e?.message || String(e) };
      }
    }
  });

  if (!result?.ok) {
    pushLog(`Resolver failed for ${reelId}: ${result?.error || 'unknown error'}`);
    return null;
  }
  const found = Array.isArray(result.candidates) ? result.candidates[0] : null;
  if (!found?.url) return null;
  item.video_url = found.url;
  if (/hd|quality_hd/i.test(found.key || '')) item.hd_url = found.url;
  else item.sd_url = found.url;
  item.resolved_from_reel_page = true;
  item.resolved_key = found.key || 'reel_page';
  return { url: found.url, fallbackThumb: false, resolved: true };
}


async function resolvePhotoMedia(item, index) {
  if (!$('resolvePhotos')?.checked) return null;
  const pageUrl = item.photo_page_url || (item.photo_id ? `https://www.facebook.com/photo.php?fbid=${item.photo_id}` : '');
  if (!pageUrl || !/^https?:\/\/(www\.|web\.|m\.)?facebook\.com\//i.test(pageUrl)) return null;

  const tab = state.targetTabId ? { id: state.targetTabId } : await getActiveTab();
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    args: [pageUrl, item.full_url || item.thumbnail_url || ''],
    func: async (targetUrl, currentUrl) => {
      const normalizeText = (text) => String(text || '')
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\\u0025/gi, '%')
        .replace(/\\u0026/gi, '&')
        .replace(/\\u003d/gi, '=')
        .replace(/\\u003a/gi, ':')
        .replace(/\\u002f/gi, '/')
        .replace(/\u0025/gi, '%')
        .replace(/\u0026/gi, '&')
        .replace(/\u003d/gi, '=')
        .replace(/\u003a/gi, ':')
        .replace(/\u002f/gi, '/')
        .replace(/\\\//g, '/')
        .replace(/\\"/g, '"');

      const cleanUrl = (url) => normalizeText(url).trim().replace(/^['"]+|['"]+$/g, '').replace(/\\/g, '');
      const validImage = (url) => /^https?:\/\//i.test(url) && /(?:scontent|fbcdn)\.[^/]+/i.test(url) && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(url) && !/emoji|static|safe_image|rsrc\.php/i.test(url);
      const hintScore = (url) => {
        let score = 0;
        const decoded = decodeURIComponent(url);
        const wh = decoded.match(/[?&](?:w|width)=(\d{2,5}).*?[?&](?:h|height)=(\d{2,5})/i);
        if (wh) score += Number(wh[1]) * Number(wh[2]);
        const sizes = [...decoded.matchAll(/[sp](\d{3,5})x(\d{3,5})/gi)].map(m => Number(m[1]) * Number(m[2]));
        if (sizes.length) score += Math.max(...sizes);
        if (/\boh=/.test(decoded)) score += 200000;
        if (/\/v\/t39\.|\/v\/t1\.|\/v\/t51\./.test(decoded)) score += 100000;
        if (/s960|p960|960x960/i.test(decoded)) score += 921600;
        if (/s2048|p2048|2048x2048/i.test(decoded)) score += 4194304;
        if (/s320|p320|320x/i.test(decoded)) score -= 300000;
        return score || decoded.length;
      };

      const extractImages = (html) => {
        const text = normalizeText(html);
        const out = [];
        const keyed = /"(?:uri|url|src)"\s*:\s*"(https?:\\?\/\\?\/[^"\n]+(?:jpe?g|png|webp)[^"\n]*)"/gi;
        let m;
        while ((m = keyed.exec(text))) {
          const url = cleanUrl(m[1]);
          if (validImage(url)) out.push(url);
        }
        const general = /https?:\/\/[^"'<>()\s\\]+\.(?:jpe?g|png|webp)[^"'<>()\s\\]*/gi;
        while ((m = general.exec(text))) {
          const url = cleanUrl(m[0]);
          if (validImage(url)) out.push(url);
        }
        if (validImage(currentUrl)) out.push(cleanUrl(currentUrl));
        const unique = [...new Set(out)].map(url => ({ url, score: hintScore(url) }));
        unique.sort((a, b) => b.score - a.score);
        return unique.slice(0, 10);
      };

      try {
        const res = await fetch(targetUrl, { method: 'GET', credentials: 'include' });
        const html = await res.text();
        return { ok: true, status: res.status, targetUrl, candidates: extractImages(html) };
      } catch (e) {
        return { ok: false, targetUrl, error: e?.message || String(e) };
      }
    }
  });

  if (!result?.ok) {
    pushLog(`Photo resolver failed for ${item.photo_id || index + 1}: ${result?.error || 'unknown error'}`);
    return null;
  }
  const found = Array.isArray(result.candidates) ? result.candidates[0] : null;
  if (!found?.url) return null;
  item.highres_url = found.url;
  item.highres_score = found.score || '';
  item.resolved_from_photo_page = true;
  return { url: found.url, fallbackThumb: false, resolved: true };
}


function resolverWaitMs() {
  return Math.max(800, Number($('resolverWait')?.value || 2600));
}

function directVideoScore(url, key = '', source = '') {
  const text = decodeURIComponent(String(url || ''));
  let score = 0;
  if (/browser_native_hd_url|playable_url_quality_hd|hd_src|quality_hd/i.test(key)) score += 100000000;
  if (/browser_native_sd_url|playable_url|sd_src/i.test(key)) score += 50000000;
  if (/video|source|currentSrc/i.test(source)) score += 20000000;
  if (/\.mp4(?:\?|$)/i.test(text)) score += 8000000;
  if (/fbsbx\.com|video[^/]*\.fbcdn\.net/i.test(text)) score += 6000000;
  if (/1080|1920x1080|1080x1920|hd/i.test(text)) score += 2500000;
  if (/720|1280x720|720x1280/i.test(text)) score += 1200000;
  const dims = [...text.matchAll(/(\d{3,5})x(\d{3,5})/g)].map(m => Number(m[1]) * Number(m[2]));
  if (dims.length) score += Math.max(...dims);
  if (/bytestart|byteend|range=/i.test(text)) score -= 9000000;
  if (/thumbnail|sprite|preview|image/i.test(text)) score -= 5000000;
  return score + Math.min(text.length, 5000);
}

function directImageScore(url, naturalWidth = 0, naturalHeight = 0, source = '') {
  const text = decodeURIComponent(String(url || ''));
  let score = (Number(naturalWidth) || 0) * (Number(naturalHeight) || 0);
  const dims = [...text.matchAll(/[spmx](\d{3,5})x(\d{3,5})/gi)].map(m => Number(m[1]) * Number(m[2]));
  if (dims.length) score = Math.max(score, Math.max(...dims));
  if (/s2048|p2048|2048x2048|4096/i.test(text)) score += 4194304;
  if (/s1440|p1440|1440x/i.test(text)) score += 2073600;
  if (/s960|p960|960x960/i.test(text)) score += 921600;
  if (/safe_image|emoji|static|rsrc\.php|profile_pic_header/i.test(text)) score -= 2000000;
  if (/img|currentSrc|natural/i.test(source)) score += 100000;
  return score || text.length;
}

async function openBackgroundResolverTab(targetUrl, kind) {
  const waitMs = resolverWaitMs();
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: targetUrl, active: false });
    for (let i = 0; i < 12; i++) {
      if (state.stopping) break;
      await sleep(350);
      const current = await chrome.tabs.get(tab.id).catch(() => null);
      if (current?.status === 'complete') break;
    }
    if (!state.stopping) await sleep(waitMs);

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      args: [kind],
      func: (mediaKind) => {
        const normalizeText = (text) => String(text || '')
          .replace(/&quot;/g, '"')
          .replace(/&#34;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/\\u0025/gi, '%')
          .replace(/\\u0026/gi, '&')
          .replace(/\\u003d/gi, '=')
          .replace(/\\u003a/gi, ':')
          .replace(/\\u002f/gi, '/')
          .replace(/\u0025/gi, '%')
          .replace(/\u0026/gi, '&')
          .replace(/\u003d/gi, '=')
          .replace(/\u003a/gi, ':')
          .replace(/\u002f/gi, '/')
          .replace(/\\\//g, '/')
          .replace(/\\"/g, '"');

        const cleanUrl = (url) => {
          let s = normalizeText(url).trim();
          s = s.replace(/^['"]+|['"]+$/g, '').replace(/\\/g, '');
          s = s.replace(/,(?:null|false|true)$/i, '');
          return s;
        };

        const validVideo = (url) => /^https?:\/\//i.test(url) && !/^blob:/i.test(url) && (/\.mp4(?:\?|$)/i.test(url) || /video[^/]*\.fbcdn\.net/i.test(url) || /\.fbsbx\.com/i.test(url));
        const validImage = (url) => /^https?:\/\//i.test(url) && /(?:scontent|fbcdn)\.[^/]+/i.test(url) && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(url) && !/emoji|static|safe_image|rsrc\.php/i.test(url);

        const videoScore = (url, key = '', source = '') => {
          const text = decodeURIComponent(String(url || ''));
          let score = 0;
          if (/browser_native_hd_url|playable_url_quality_hd|hd_src|quality_hd/i.test(key)) score += 100000000;
          if (/browser_native_sd_url|playable_url|sd_src/i.test(key)) score += 50000000;
          if (/video|source|currentSrc/i.test(source)) score += 20000000;
          if (/\.mp4(?:\?|$)/i.test(text)) score += 8000000;
          if (/fbsbx\.com|video[^/]*\.fbcdn\.net/i.test(text)) score += 6000000;
          if (/1080|1920x1080|1080x1920|hd/i.test(text)) score += 2500000;
          if (/720|1280x720|720x1280/i.test(text)) score += 1200000;
          const dims = [...text.matchAll(/(\d{3,5})x(\d{3,5})/g)].map(m => Number(m[1]) * Number(m[2]));
          if (dims.length) score += Math.max(...dims);
          if (/bytestart|byteend|range=/i.test(text)) score -= 9000000;
          if (/thumbnail|sprite|preview|image/i.test(text)) score -= 5000000;
          return score + Math.min(text.length, 5000);
        };

        const imageScore = (url, naturalWidth = 0, naturalHeight = 0, source = '') => {
          const text = decodeURIComponent(String(url || ''));
          let score = (Number(naturalWidth) || 0) * (Number(naturalHeight) || 0);
          const dims = [...text.matchAll(/[spmx](\d{3,5})x(\d{3,5})/gi)].map(m => Number(m[1]) * Number(m[2]));
          if (dims.length) score = Math.max(score, Math.max(...dims));
          if (/s2048|p2048|2048x2048|4096/i.test(text)) score += 4194304;
          if (/s1440|p1440|1440x/i.test(text)) score += 2073600;
          if (/s960|p960|960x960/i.test(text)) score += 921600;
          if (/safe_image|emoji|static|rsrc\.php|profile_pic_header/i.test(text)) score -= 2000000;
          if (/img|currentSrc|natural/i.test(source)) score += 100000;
          return score || text.length;
        };

        const html = normalizeText(document.documentElement?.innerHTML || '');
        const scriptText = normalizeText([...document.scripts].map(s => s.textContent || '').join('\n'));
        const perfUrls = (() => {
          try { return performance.getEntriesByType('resource').map(e => e.name || '').filter(Boolean); }
          catch { return []; }
        })();

        if (mediaKind === 'photos') {
          const candidates = [];
          const add = (url, source, w = 0, h = 0) => {
            url = cleanUrl(url || '');
            if (validImage(url)) candidates.push({ url, source, width: w || '', height: h || '', score: imageScore(url, w, h, source) });
          };
          [...document.images].forEach(img => {
            add(img.currentSrc || img.src, 'img-currentSrc', img.naturalWidth, img.naturalHeight);
            add(img.src, 'img-src', img.naturalWidth, img.naturalHeight);
            const srcset = img.getAttribute('srcset') || '';
            srcset.split(',').forEach(part => add(part.trim().split(/\s+/)[0], 'img-srcset', img.naturalWidth, img.naturalHeight));
          });
          const keyed = /"(?:uri|url|src)"\s*:\s*"(https?:\\?\/\\?\/[^"\n]+(?:jpe?g|png|webp)[^"\n]*)"/gi;
          let m;
          const text = scriptText + '\n' + html;
          while ((m = keyed.exec(text))) add(m[1], 'page-keyed');
          const general = /https?:\/\/[^"'<>()\s\\]+\.(?:jpe?g|png|webp)[^"'<>()\s\\]*/gi;
          while ((m = general.exec(text))) add(m[0], 'page-scan');
          perfUrls.forEach(u => add(u, 'performance'));
          const seen = new Set();
          const unique = candidates.filter(c => c.url && !seen.has(c.url) && seen.add(c.url));
          unique.sort((a, b) => b.score - a.score);
          return { ok: true, kind: mediaKind, page: location.href, candidates: unique.slice(0, 25) };
        }

        const candidates = [];
        const add = (url, key = '', source = '') => {
          url = cleanUrl(url || '');
          if (validVideo(url)) candidates.push({ url, key, source, score: videoScore(url, key, source) });
        };
        [...document.querySelectorAll('video')].forEach(video => {
          add(video.currentSrc || '', 'video.currentSrc', 'video');
          add(video.src || '', 'video.src', 'video');
          [...video.querySelectorAll('source')].forEach(src => add(src.src || src.getAttribute('src') || '', 'source.src', 'source'));
        });
        const text = scriptText + '\n' + html;
        const keys = [
          'browser_native_hd_url','playable_url_quality_hd','hd_src','hd_src_no_ratelimit',
          'browser_native_sd_url','playable_url','sd_src','sd_src_no_ratelimit',
          'preferred_video_url','download_url','progressive_url','video_url'
        ];
        for (const key of keys) {
          const re = new RegExp('"' + key + '"\\s*:\\s*"([^"\\n]+)"', 'g');
          let m;
          while ((m = re.exec(text))) add(m[1], key, 'page-keyed');
        }
        const general = /https?:\/\/[^"'<>\s\\]+(?:\.mp4|video[^"'<>\s\\]*fbcdn\.net|\.fbsbx\.com)[^"'<>\s\\]*/gi;
        let m;
        while ((m = general.exec(text))) add(m[0], 'direct_scan', 'page-scan');
        perfUrls.forEach(u => add(u, 'performance', 'performance'));
        const seen = new Set();
        const unique = candidates.filter(c => c.url && !seen.has(c.url) && seen.add(c.url));
        unique.sort((a, b) => b.score - a.score);
        return { ok: true, kind: mediaKind, page: location.href, candidates: unique.slice(0, 25) };
      }
    });
    return result || { ok: false, error: 'Resolver tab returned no result.' };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), targetUrl };
  } finally {
    if (tab?.id) {
      try { await chrome.tabs.remove(tab.id); } catch {}
    }
  }
}

async function resolveReelMediaDeep(item, index) {
  if (!$('deepResolver')?.checked) return null;
  const reelId = reelDisplayId(item, index);
  const reelUrl = item.url && /\/reel[s]?\//.test(item.url) ? item.url : (reelId ? `https://www.facebook.com/reel/${reelId}` : '');
  if (!reelUrl || /\/reel\/?$/.test(reelUrl)) return null;
  const result = await openBackgroundResolverTab(reelUrl, 'reels');
  if (!result?.ok) {
    pushLog(`Deep resolver failed for ${reelId}: ${result?.error || 'unknown error'}`);
    return null;
  }
  const found = Array.isArray(result.candidates) ? result.candidates[0] : null;
  if (!found?.url) return null;
  item.video_url = found.url;
  item.hd_url = found.url;
  item.resolved_from_deep_tab = true;
  item.resolved_key = found.key || found.source || 'deep_tab';
  item.resolved_score = found.score || '';
  return { url: found.url, fallbackThumb: false, resolved: true, deep: true };
}

async function resolvePhotoMediaDeep(item, index) {
  if (!$('deepResolver')?.checked) return null;
  const pageUrl = item.photo_page_url || (item.photo_id ? `https://www.facebook.com/photo.php?fbid=${item.photo_id}` : '');
  if (!pageUrl || !/^https?:\/\/(www\.|web\.|m\.)?facebook\.com\//i.test(pageUrl)) return null;
  const result = await openBackgroundResolverTab(pageUrl, 'photos');
  if (!result?.ok) {
    pushLog(`Deep photo resolver failed for ${item.photo_id || index + 1}: ${result?.error || 'unknown error'}`);
    return null;
  }
  const found = Array.isArray(result.candidates) ? result.candidates[0] : null;
  if (!found?.url) return null;
  item.highres_url = found.url;
  item.highres_score = found.score || '';
  item.resolved_from_deep_tab = true;
  return { url: found.url, fallbackThumb: false, resolved: true, deep: true };
}

function urlsText(items, mode) {
  const urls = [];
  for (const item of items || []) {
    if (mode === 'reels') {
      const rid = item.reel_id || (String(item.url || '').match(/\/(?:reel|reels)\/(\d+)/) || [])[1] || '';
      const page = rid ? `https://www.facebook.com/reel/${rid}` : (item.url || '');
      if (page && !/\/reel\/?$/.test(page)) urls.push(page.split('?')[0]);
    } else {
      const page = item.photo_page_url || (item.photo_id ? `https://www.facebook.com/photo.php?fbid=${item.photo_id}` : '');
      if (page) urls.push(page);
      else if (item.highres_url || item.full_url || item.thumbnail_url) urls.push(item.highres_url || item.full_url || item.thumbnail_url);
    }
  }
  return [...new Set(urls)].join('\n') + '\n';
}

function hqDownloaderCommand(mode) {
  return 'No external command needed. Use Download Content with Deep HQ Resolver enabled.';
}

async function copyYtDlpCommand() {
  try {
    await navigator.clipboard.writeText(hqDownloaderCommand(state.mode));
    setStatus('No external command needed', 'Use Download Content with Deep HQ Resolver enabled.');
    pushLog('Built-in HQ resolver is enabled; no third-party command required.');
  } catch (e) {
    setStatus('No external command needed', 'Use Download Content with Deep HQ Resolver enabled.');
  }
}

async function exportUrls(items, meta, mode) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const text = urlsText(items, mode);
  const name = mode === 'photos' ? `fb-photo-urls-${stamp}.txt` : `fb-reel-urls-${stamp}.txt`;
  return downloadText(name, text, 'text/plain');
}

async function downloadMedia(items, mode) {
  const limit = Math.max(0, Number($('downloadLimit').value || 0));
  const delay = Math.max(0, Number($('downloadDelay').value || 0));
  const queue = items
    .map((item, index) => ({ item, index }))
    .filter(entry => {
      if (mode === 'photos') return Boolean(entry.item.highres_url || entry.item.full_url || entry.item.thumbnail_url || entry.item.photo_page_url || entry.item.photo_id);
      return Boolean(entry.item.video_url || entry.item.hd_url || entry.item.sd_url || entry.item.thumbnail || entry.item.reel_id || entry.item.url);
    })
    .slice(0, limit > 0 ? limit : undefined);

  if (!queue.length) {
    pushLog(mode === 'reels' ? 'No reel links or media candidates found.' : 'No downloadable photo URLs found.');
    return { ok: 0, failed: 0, skipped: items.length };
  }

  let ok = 0, failed = 0, skipped = 0, resolved = 0;
  setStatus('Downloading content', `${queue.length} items queued.`);
  for (const entry of queue) {
    if (state.stopping) break;
    let candidate = null;

    if (mode === 'photos') {
      const pid = entry.item.photo_id || entry.index + 1;
      if ($('deepResolver')?.checked) {
        pushLog(`Deep resolving Photo HQ: ${pid}`);
        try {
          candidate = await resolvePhotoMediaDeep(entry.item, entry.index);
          if (candidate?.resolved) resolved++;
        } catch (e) {
          pushLog(`Deep photo resolver error for ${pid}: ${e.message}`);
        }
      }
      if (!candidate && $('resolvePhotos')?.checked) {
        pushLog(`Resolving Photo HQ: ${pid}`);
        try {
          candidate = await resolvePhotoMedia(entry.item, entry.index);
          if (candidate?.resolved) resolved++;
        } catch (e) {
          pushLog(`Photo resolver error for ${pid}: ${e.message}`);
        }
      }
    }

    if (!candidate) candidate = mediaCandidate(entry.item, mode, false);

    if (!candidate && mode === 'reels') {
      const rid = reelDisplayId(entry.item, entry.index);
      if ($('deepResolver')?.checked) {
        pushLog(`Deep resolving Reel MP4: ${rid}`);
        try {
          candidate = await resolveReelMediaDeep(entry.item, entry.index);
          if (candidate?.resolved) resolved++;
        } catch (e) {
          pushLog(`Deep resolver error for ${rid}: ${e.message}`);
        }
      }
      if (!candidate) {
        pushLog(`Resolving Reel MP4: ${rid}`);
        try {
          candidate = await resolveReelMedia(entry.item, entry.index);
          if (candidate?.resolved) resolved++;
        } catch (e) {
          pushLog(`Resolver error for ${rid}: ${e.message}`);
        }
      }
    }

    if (!candidate) candidate = mediaCandidate(entry.item, mode, true);
    if (!candidate) {
      skipped++;
      pushLog(`Skipped: no downloadable media for ${mode === 'reels' ? reelDisplayId(entry.item, entry.index) : (entry.item.photo_id || entry.index + 1)}`);
      continue;
    }

    const filename = fileNameForItem(entry.item, entry.index, mode, candidate);
    try {
      await downloadSingle(candidate.url, filename);
      ok++;
      renderStats(items.length, state.lastMeta?.pagesFetched || 0, state.lastMeta?.lastPageNew || 0, ok);
      pushLog(`Download ${ok}/${queue.length}: ${filename}${candidate.resolved ? (mode === 'photos' ? ' [resolved HQ]' : ' [resolved MP4]') : candidate.fallbackThumb ? ' [thumbnail]' : ''}`);
    } catch (e) {
      failed++;
      pushLog(`Download failed: ${filename} — ${e.message}`);
    }
    if (delay) await sleep(delay);
  }
  const detail = `${ok} queued${resolved ? `, ${resolved} MP4 resolved` : ''}${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}.`;
  setStatus(state.stopping ? 'Stopped' : 'Downloads queued', detail);
  return { ok, failed, skipped, resolved };
}

async function exportItems(items, meta, mode, format) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (mode === 'photos') {
    if (format === 'csv') return downloadText(`fb-photos-${stamp}.csv`, toCsvPhotos(items), 'text/csv');
    return downloadText(`fb-photos-${stamp}.json`, JSON.stringify({ meta, items }, null, 2), 'application/json');
  }
  if (format === 'csv') return downloadText(`fb-reels-${stamp}.csv`, toCsvReels(items), 'text/csv');
  return downloadText(`fb-reels-${stamp}.json`, JSON.stringify({ meta, items }, null, 2), 'application/json');
}

// ── Main workflow ─────────────────────────────────────────
async function startWorkflow() {
  if (state.running) return;
  saveSettings();
  state.stopping = false;
  state.lastItems = [];
  state.lastMeta = null;
  updateLastButtons();
  renderStats(0, 0, 0, 0);
  resetLog();
  setRunning(true);

  const action = ACTIONS[$('actionType').value] || ACTIONS.json;
  const mode = state.mode;
  const modeLabel = mode === 'photos' ? 'Photos' : 'Reels';

  try {
    const tab = await getActiveTab();
    state.targetTabId = tab.id;
    await setPageCancelFlag(tab.id, mode, false);
    setStatus(`Running ${modeLabel}`, `${action.label} started.`);
    pushLog(`${modeLabel} extraction started: ${action.label}`);

    const result = await runExtractor(tab, mode);
    if (!result?.ok) throw new Error(result?.error || 'Extraction failed.');

    const items = result.items || [];
    const meta = result.meta || {};
    state.lastItems = items;
    state.lastMeta = meta;
    renderStats(items.length, meta.pagesFetched || 0, meta.lastPageNew || 0, 0);
    updateLastButtons();

    pushLog(`Done. Found ${items.length} ${mode}. Batches: ${meta.pagesFetched || 0}. ${meta.note || ''}`);
    setStatus('Extraction complete', `${items.length} ${modeLabel.toLowerCase()} found.`);

    if (action.export && !state.stopping) {
      const exportLabel = action.export === 'urls' ? 'URLs TXT' : action.export.toUpperCase();
      pushLog(`Saving ${exportLabel} export…`);
      if (action.export === 'urls') await exportUrls(items, meta, mode);
      else await exportItems(items, meta, mode, action.export);
      pushLog(`${exportLabel} export sent to Downloads.`);
    }

    if (action.download && !state.stopping) {
      await downloadMedia(items, mode);
    }
  } catch (e) {
    pushLog(`ERROR: ${e.message}`);
    setStatus('Error', e.message);
  } finally {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
    setRunning(false);
    state.stopping = false;
    await hydrateActiveTabHint();
  }
}

async function stopWorkflow() {
  state.stopping = true;
  setStatus('Stopping…', 'The current extraction/download will stop safely.');
  pushLog('Stop requested by user.');
  try {
    const tab = await getActiveTab();
    await setPageCancelFlag(tab.id, state.mode, true);
  } catch (e) {
    pushLog(`Stop signal note: ${e.message}`);
  }
}

async function setPageCancelFlag(tabId, mode, value) {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [mode, value],
    func: (modeName, flagValue) => {
      if (modeName === 'photos') window.__HAMZA_PHOTOS_CANCEL__ = Boolean(flagValue);
      else window.__HAMZA_REELS_CANCEL__ = Boolean(flagValue);
    }
  });
}

async function runExtractor(tab, mode) {
  const maxPages = Math.max(1, Number($('maxPages').value || 20));
  const delay = Math.max(250, Number($('delay').value || 1500));
  const docId = mode === 'photos'
    ? String($('imgDocId').value || HARDCODED_FB_PHOTOS_DOC_ID).trim()
    : String($('docId').value || HARDCODED_FB_REELS_DOC_ID).trim();
  const collId = mode === 'photos'
    ? String($('imgCollectionId').value || HARDCODED_COLLECTION_ID).trim()
    : String($('collectionId').value || HARDCODED_COLLECTION_ID).trim();

  state.pollTimer = setInterval(async () => {
    try {
      const progressName = mode === 'photos' ? '__HAMZA_PHOTOS_PROGRESS__' : '__HAMZA_REELS_PROGRESS__';
      const [{ result: p }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        args: [progressName],
        func: (name) => window[name] || null
      });
      if (p) {
        renderStats(p.total || 0, p.pagesFetched || 0, p.lastPageNew || 0, 0);
        if (Array.isArray(p.lines)) {
          $('log').textContent = p.lines.join('\n');
          $('log').scrollTop = $('log').scrollHeight;
        }
      }
    } catch {}
  }, 700);

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    args: [maxPages, delay, docId, collId],
    func: mode === 'photos' ? pageExtractorPhotos : pageExtractorReels
  });
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = null;
  return result;
}

async function openTargetTab() {
  try {
    const tab = await getActiveTab();
    const url = new URL(tab.url);
    if (state.mode === 'photos') {
      if (!url.href.includes('sk=photos') && !url.pathname.includes('/photos')) url.searchParams.set('sk', 'photos');
    } else {
      if (!url.href.includes('sk=reels_tab') && !url.pathname.includes('/reels')) url.searchParams.set('sk', 'reels_tab');
    }
    await chrome.tabs.update(tab.id, { url: url.href });
    setStatus('Tab updated', state.mode === 'photos' ? 'Opening profile Photos tab.' : 'Opening profile Reels tab.');
  } catch (e) {
    setStatus('Error', e.message);
    pushLog(`ERROR: ${e.message}`);
  }
}

async function downloadMediaFromLast() {
  if (!state.lastItems.length || state.running) return;
  state.stopping = false;
  setRunning(true);
  try { await downloadMedia(state.lastItems, state.mode); }
  finally { setRunning(false); state.stopping = false; }
}

async function exportLast(format) {
  if (!state.lastItems.length || state.running) return;
  try {
    if (format === 'urls') await exportUrls(state.lastItems, state.lastMeta || {}, state.mode);
    else await exportItems(state.lastItems, state.lastMeta || {}, state.mode, format);
    setStatus('Export ready', `${format === 'urls' ? 'URLs TXT' : format.toUpperCase()} sent to Downloads.`);
  } catch (e) {
    setStatus('Export error', e.message);
  }
}


// ════════════════════════════════════════════════════════════
//  PAGE INJECTED — REELS extractor
// ════════════════════════════════════════════════════════════
async function pageExtractorReels(maxPages, delay, docIdOverride, collectionIdOverride) {
  window.__HAMZA_REELS_CANCEL__ = false;
  const sleep  = ms=>new Promise(r=>setTimeout(r,ms));
  const uniq   = arr=>[...new Map(arr.map(x=>[x.reel_id||x.url,x])).values()];
  const decode = s=>{ try{return decodeURIComponent(String(s||'').replaceAll('\\/','/'))}catch{return String(s||'')} };
  const allScriptText = ()=>[...document.scripts].map(s=>s.textContent||'').join('\n');
  const progressLines=[];
  function pushProgress(line,patch={}){
    const stamp=new Date().toLocaleTimeString();
    progressLines.push(`[${stamp}] ${line}`);
    while(progressLines.length>80) progressLines.shift();
    window.__HAMZA_REELS_PROGRESS__={...(window.__HAMZA_REELS_PROGRESS__||{}),lines:progressLines.slice(),...patch};
  }
  pushProgress('Starting…',{total:0,pagesFetched:0,lastPageNew:0});

  function parseVisibleReels(){
    return [...document.querySelectorAll('a[href*="/reel/"],a[href*="/reels/"]')].map(a=>{
      const href=new URL(a.getAttribute('href'),location.origin).href.split('?')[0];
      const id=(href.match(/\/(?:reel|reels)\/(\d+)/)||[])[1]||'';
      const card=a.closest('[role="article"],[data-pagelet],div');
      const img=card?.querySelector('img')||a.querySelector('img');
      const txt=(card?.innerText||a.innerText||'').trim().replace(/\s+/g,' ').slice(0,300);
      return {reel_id:id,url:id?`https://www.facebook.com/reel/${id}`:href,title:txt,owner:'',thumbnail:img?.src||'',source:'dom'};
    }).filter(x=>x.reel_id||x.url);
  }
  async function waitForInitial(){
    for(let i=0;i<12;i++){if(window.__HAMZA_REELS_CANCEL__)break;const g=parseVisibleReels();if(g.length)return g;window.scrollBy(0,650);await sleep(700);}
    return parseVisibleReels();
  }
  function getDtsg(){
    try{if(window.require)return window.require('DTSGInitialData')?.token||'';}catch{}
    const inp=document.querySelector('[name="fb_dtsg"]');if(inp?.value)return inp.value;
    return(allScriptText().match(/"DTSGInitialData"[^\n]+?"token"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/)||[])[1]?.replace(/\\\//g,'/')||'';
  }
  function getLsd(){
    try{if(window.require)return window.require('LSD')?.token||'';}catch{}
    const txt=allScriptText();
    return(document.querySelector('[name="lsd"]')?.value||(txt.match(/"LSD"[^\n]+?"token"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/)||[])[1]||(txt.match(/"lsd"\s*:\s*"([^"\\]+)"/)||[])[1]||'').replace(/\\\//g,'/');
  }
  function jazoest(token){let s=0;for(const c of String(token||''))s+=c.charCodeAt(0);return'2'+s;}
  function getViewerId(){
    try{if(window.require){const ud=window.require('CurrentUserInitialData');return String(ud?.USER_ID||ud?.ACCOUNT_ID||'');}}catch{}
    const txt=allScriptText();
    return(txt.match(/"USER_ID"\s*:\s*"(\d+)"/)|| txt.match(/"actorID"\s*:\s*"(\d+)"/)||[])[1]||'';
  }
  function getSpin(){
    const txt=allScriptText();
    return{
      rev:(txt.match(/"client_revision"\s*:\s*(\d+)/)||[])[1]||'',
      hsi:(txt.match(/"hsi"\s*:\s*"([^"]+)"/) ||[])[1]||'',
      spin_t:(txt.match(/"__spin_t"\s*:\s*(\d+)/)||[])[1]||'',
      spin_b:'trunk'
    };
  }
  function findCursorDocCollection(){
    const all=allScriptText()+document.documentElement.innerHTML;
    const dec=s=>{try{return decodeURIComponent(String(s||'').replaceAll('\\/','/'))}catch{return String(s||'')}};
    let cursor='',docId='',collectionId='';
    for(const re of[/"end_cursor"\s*:\s*"([A-Za-z0-9+/=_\-]{40,})"/,/"cursor"\s*:\s*"([A-Za-z0-9+/=_\-]{40,})"/]){
      const m=all.match(re);if(m?.[1]){cursor=dec(m[1]);break;}
    }
    const cands=[];
    [...document.scripts].forEach(s=>{
      const ms=(s.textContent||'').match(/"doc_id"\s*:\s*"(\d{10,})"/g);
      if(ms) ms.forEach(x=>{const id=x.match(/"doc_id"\s*:\s*"(\d{10,})"/)?.[1];if(id)cands.push({id});});
    });
    for(const re of[
      /section_type[":\s]*"?REELS"?[^}]{0,300}?"id"\s*:\s*"(YXBwX2NvbGxlY3Rpb2[A-Za-z0-9_\-=]+)"/,
      /(YXBwX2NvbGxlY3Rpb246[A-Za-z0-9_\-=]+)/
    ]){const m=all.match(re);if(m?.[1]){collectionId=dec(m[1]);break;}}
    return{cursor,docId:cands[0]?.id||'',collectionId};
  }
  function parseMaybeMultiJson(text){
    const clean=text.replace(/^for\s*\(;;\);/,'').trim();
    const parsed=[];
    try{parsed.push(JSON.parse(clean));return parsed;}catch{}
    for(const line of clean.split('\n').map(x=>x.trim()).filter(Boolean)){try{parsed.push(JSON.parse(line.replace(/^for\s*\(;;\);/,'')));}catch{}}
    return parsed;
  }
  function textReelIds(text){
    const out=[],seen=new Set();let m;
    const re=/(?:facebook\.com\/(?:reel|reels)\/|\/(?:reel|reels)\/)(\d{6,})/g;
    while((m=re.exec(text||''))){if(!seen.has(m[1])){seen.add(m[1]);out.push({reel_id:m[1],url:`https://www.facebook.com/reel/${m[1]}`,title:'',owner:'',thumbnail:'',source:'graphql-text'});}}
    return out;
  }
  function extractReelsFromGraphql(jsonList,rawText){
    const out=[];let nextCursor='';let hasNext=false;const seen=new WeakSet();
    const textOf=v=>!v?'':(typeof v==='string'?v:(v.text||v.message?.text||v.title?.text||''));
    const imgOf=x=>x?.preferred_thumbnail?.image?.uri||x?.thumbnail?.uri||x?.thumbnail_image?.uri||x?.image?.uri||x?.image?.url||x?.preview_image?.uri||'';
    function emit(id,url,x,source='graphql'){
      id=String(id||(url?.match(/\/(?:reel|reels)\/(\d+)/)||[])[1]||'');
      if(!id&&!url)return;
      const hd=x?.playable_url_quality_hd||x?.browser_native_hd_url||x?.hd_src||x?.videoDeliveryLegacyFields?.browser_native_hd_url||'';
      const sd=x?.playable_url||x?.browser_native_sd_url||x?.sd_src||x?.videoDeliveryLegacyFields?.browser_native_sd_url||'';
      const direct=decode(hd||sd||x?.preferred_video_url||x?.download_url||'');
      out.push({
        reel_id:id,
        url:id?`https://www.facebook.com/reel/${id}`:String(url).split('?')[0],
        title:textOf(x?.message)||textOf(x?.title)||textOf(x?.creation_story?.message),
        owner:x?.owner?.name||x?.author?.name||x?.actors?.[0]?.name||'',
        thumbnail:imgOf(x),
        video_url:direct,
        hd_url:decode(hd),
        sd_url:decode(sd),
        source
      });
    }
    function walk(x){
      if(!x||typeof x!=='object'||seen.has(x))return;seen.add(x);
      if(x.page_info){nextCursor=x.page_info.end_cursor||x.page_info.cursor||nextCursor;hasNext=Boolean(x.page_info.has_next_page??hasNext);}
      if((x.end_cursor||x.cursor)&&String(x.end_cursor||x.cursor).length>20)nextCursor=x.end_cursor||x.cursor||nextCursor;
      if(typeof x.url==='string'&&/\/(?:reel|reels)\//.test(x.url))emit('',x.url,x);
      if((x.playable_url||x.playable_url_quality_hd||x.browser_native_hd_url||x.browser_native_sd_url)&&(x.id||x.video_id))emit(x.id||x.video_id,'',x);
      if(typeof x.permalink_url==='string'&&/\/(?:reel|reels)\//.test(x.permalink_url))emit('',x.permalink_url,x);
      if(x.video_id)emit(x.video_id,'',x);
      if(x.reel_id)emit(x.reel_id,'',x);
      if((x.__typename||'').toLowerCase().includes('video')&&x.id)emit(x.id,'',x);
      if(x.short_form_video_context?.video?.id)emit(x.short_form_video_context.video.id,'',x.short_form_video_context.video);
      if(x.video?.id&&((x.video.__typename||'').toLowerCase().includes('video')||x.video.playable_url))emit(x.video.id,'',x.video);
      if(Array.isArray(x))x.forEach(walk);else Object.values(x).forEach(walk);
    }
    for(const j of jsonList)walk(j);
    return{items:uniq(out.concat(textReelIds(rawText||''))),nextCursor:decode(nextCursor),hasNext};
  }
  function relayFlags(){
    return{
      __relay_internal__pv__FBReels_deprecate_short_form_video_context_gkrelayprovider:true,
      __relay_internal__pv__FBReelsMediaFooter_comet_enable_reels_ads_gkrelayprovider:true,
      __relay_internal__pv__FBUnifiedVideoMediaContentContainer_comet_reels_video_footer_defer_loading_gkrelayprovider:false,
      __relay_internal__pv__FBUnifiedVideoMediaContentContainer_comet_video_document_picture_in_picture_gkrelayprovider:false,
      __relay_internal__pv__ShouldEnableBakedInTextUnifiedVideorelayprovider:false,
      __relay_internal__pv__FBUnifiedVideoMediaFooter_comet_enable_reels_ads_gkrelayprovider:true,
      __relay_internal__pv__FBUnifiedVideoMediaFooter_enable_meta_ai_pill_gkrelayprovider:true,
      __relay_internal__pv__FBUnifiedVideoMediaFooter_enable_ai_embodiment_chat_pill_gkrelayprovider:false,
      __relay_internal__pv__FBUnifiedVideoMediaFooter_enable_group_character_ai_info_pill_gkrelayprovider:true,
      __relay_internal__pv__FBUnifiedVideoMediaFooter_enable_video_augment_pills_gkrelayprovider:false,
      __relay_internal__pv__FBUnifiedVideoFeedbackBar_comet_reels_save_button_gkrelayprovider:false,
      __relay_internal__pv__usePushPipEngagementCounts_comet_video_document_picture_in_picture_gkrelayprovider:false,
      __relay_internal__pv__FBReels_enable_view_dubbed_audio_type_gkrelayprovider:true,
      __relay_internal__pv__FBUnifiedVideoMenu_fb_reels_ranking_debug_tool_gkrelayprovider:false
    };
  }
  async function graphqlPageReels(docId,cursor,fb_dtsg,lsd,viewerId,collectionId,spin){
    const scale=window.devicePixelRatio||1;
    const variables={count:10,cursor,renderLocation:null,scale,useDefaultActor:false,id:collectionId,...relayFlags()};
    const bodyObj={
      av:viewerId,__aaid:'0',__user:viewerId,__a:'1',__req:String(Math.random()).slice(2,4),
      dpr:String(scale),__ccg:'GOOD',__rev:spin.rev||'',__hsi:spin.hsi||'',
      __spin_r:spin.rev||'',__spin_b:spin.spin_b||'trunk',__spin_t:spin.spin_t||'',
      __crn:'comet.fbweb.CometProfileReelsTabTabRoute',
      fb_dtsg,jazoest:jazoest(fb_dtsg),lsd:lsd||'',
      fb_api_caller_class:'RelayModern',
      fb_api_req_friendly_name:'ProfileCometAppCollectionReelsRendererPaginationQuery',
      server_timestamps:'true',variables:JSON.stringify(variables),doc_id:docId
    };
    Object.keys(bodyObj).forEach(k=>(bodyObj[k]===undefined||bodyObj[k]===null||bodyObj[k]==='')&&delete bodyObj[k]);
    const res=await fetch('/api/graphql/',{
      method:'POST',credentials:'include',
      headers:{'content-type':'application/x-www-form-urlencoded','x-fb-friendly-name':'ProfileCometAppCollectionReelsRendererPaginationQuery',...(lsd?{'x-fb-lsd':lsd}:{})},
      body:new URLSearchParams(bodyObj)
    });
    const text=await res.text();
    return{status:res.status,text,jsonList:parseMaybeMultiJson(text)};
  }

  try{
    let items=await waitForInitial();
    const initialCount=items.length;
    pushProgress(`Starter reels: ${initialCount}`,{total:items.length,initialCount});
    const fb_dtsg=getDtsg(),lsd=getLsd(),viewerId=getViewerId(),spin=getSpin();
    let{cursor,docId,collectionId}=findCursorDocCollection();
    if(docIdOverride) docId=docIdOverride;
    if(collectionIdOverride) collectionId=collectionIdOverride;
    let pagesFetched=0,pagesWithItems=0,note='',lastStatus='';
    pushProgress(`cursor:${cursor?'✓':'✗'} | docId:${docId?'✓':'✗'} | collection:${collectionId?'✓':'✗'}`,{total:items.length});
    if(!fb_dtsg||!viewerId||!cursor||!docId||!collectionId){
      note='Starter reels only. Missing: '+[!fb_dtsg&&'dtsg',!viewerId&&'viewer',!cursor&&'cursor',!docId&&'docId',!collectionId&&'collection'].filter(Boolean).join(', ');
    }else{
      for(let p=0;p<maxPages;p++){
        if(window.__HAMZA_REELS_CANCEL__){note='Stopped by user.';pushProgress('Stopped by user.',{total:items.length,pagesFetched,lastPageNew:0});break;}
        pushProgress(`Batch ${p+1}/${maxPages}…`,{total:items.length,pagesFetched,lastPageNew:0});
        const r=await graphqlPageReels(docId,cursor,fb_dtsg,lsd,viewerId,collectionId,spin);
        if(window.__HAMZA_REELS_CANCEL__){note='Stopped by user.';pushProgress('Stopped by user.',{total:items.length,pagesFetched,lastPageNew:0});break;}
        lastStatus=r.status;
        const parsed=extractReelsFromGraphql(r.jsonList,r.text);
        pagesFetched++;
        if(!parsed.items.length&&!parsed.nextCursor){note='Stopped: no reels/cursor. '+r.text.slice(0,200);pushProgress(`Batch ${p+1}: stopped.`,{total:items.length,pagesFetched,lastPageNew:0});break;}
        const before=items.length;
        items=uniq(items.concat(parsed.items));
        const newCount=items.length-before;
        if(newCount>0)pagesWithItems++;
        pushProgress(`Batch ${p+1}: +${newCount} reels, total ${items.length}`,{total:items.length,pagesFetched,lastPageNew:newCount});
        if(!parsed.nextCursor||parsed.nextCursor===cursor){note=note||'Export completed.';break;}
        cursor=parsed.nextCursor;
        await sleep(delay);
      }
    }
    return{ok:true,items:uniq(items),meta:{url:location.href,initialCount,pagesFetched,pagesWithItems,docId,collectionId,lastStatus,note}};
  }catch(e){return{ok:false,error:e.message};}
}

// ════════════════════════════════════════════════════════════
//  PAGE INJECTED — PHOTOS extractor
//  Query: ProfileCometAppCollectionPhotosRendererPaginationQuery
//  doc_id: 25560123913661870
//  Response path: data.node.pageItems.edges[].node
// ════════════════════════════════════════════════════════════
async function pageExtractorPhotos(maxPages, delay, docIdOverride, collectionIdOverride) {
  window.__HAMZA_PHOTOS_CANCEL__ = false;
  const sleep  = ms=>new Promise(r=>setTimeout(r,ms));
  const uniq   = arr=>[...new Map(arr.map(x=>[x.photo_id||x.photo_page_url,x])).values()];
  const decode = s=>{try{return decodeURIComponent(String(s||'').replaceAll('\\/','/'))}catch{return String(s||'')}};
  const allScriptText = ()=>[...document.scripts].map(s=>s.textContent||'').join('\n');
  const progressLines=[];
  function pushProgress(line,patch={}){
    const stamp=new Date().toLocaleTimeString();
    progressLines.push(`[${stamp}] ${line}`);
    while(progressLines.length>80)progressLines.shift();
    window.__HAMZA_PHOTOS_PROGRESS__={...(window.__HAMZA_PHOTOS_PROGRESS__||{}),lines:progressLines.slice(),...patch};
  }
  pushProgress('Starting…',{total:0,pagesFetched:0,lastPageNew:0});

  // DOM scrape — photos already rendered on page
  function parseVisiblePhotos(){
    const out=[],seen=new Set();
    [...document.querySelectorAll('a[href*="photo.php"],a[href*="/photos/"],a[href*="/photo/"]')].forEach(a=>{
      const href=a.getAttribute('href')||'';
      const full=new URL(href,location.origin).href;
      const fbid=(full.match(/fbid=(\d+)/)||full.match(/\/photo[s]?\/(\d+)/)||[])[1]||'';
      if(!fbid||seen.has(fbid))return;
      seen.add(fbid);
      const img=a.querySelector('img');
      out.push({
        photo_id:fbid,
        full_url:img?.src||'',
        thumbnail_url:img?.src||'',
        width:img?.naturalWidth||'',
        height:img?.naturalHeight||'',
        accessibility_caption:img?.alt||'',
        photo_page_url:full.split('&set=')[0]
      });
    });
    return out;
  }
  async function waitForInitialPhotos(){
    for(let i=0;i<12;i++){if(window.__HAMZA_PHOTOS_CANCEL__)break;const g=parseVisiblePhotos();if(g.length>=4)return g;window.scrollBy(0,650);await sleep(700);}
    return parseVisiblePhotos();
  }

  // Shared token helpers
  function getDtsg(){
    try{if(window.require)return window.require('DTSGInitialData')?.token||'';}catch{}
    const inp=document.querySelector('[name="fb_dtsg"]');if(inp?.value)return inp.value;
    return(allScriptText().match(/"DTSGInitialData"[^\n]+?"token"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/)||[])[1]?.replace(/\\\//g,'/')||'';
  }
  function getLsd(){
    try{if(window.require)return window.require('LSD')?.token||'';}catch{}
    const txt=allScriptText();
    return(document.querySelector('[name="lsd"]')?.value||(txt.match(/"LSD"[^\n]+?"token"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/)||[])[1]||(txt.match(/"lsd"\s*:\s*"([^"\\]+)"/)||[])[1]||'').replace(/\\\//g,'/');
  }
  function jazoest(token){let s=0;for(const c of String(token||''))s+=c.charCodeAt(0);return'2'+s;}
  function getViewerId(){
    try{if(window.require){const ud=window.require('CurrentUserInitialData');return String(ud?.USER_ID||ud?.ACCOUNT_ID||'');}}catch{}
    const txt=allScriptText();
    return(txt.match(/"USER_ID"\s*:\s*"(\d+)"/)|| txt.match(/"actorID"\s*:\s*"(\d+)"/)||[])[1]||'';
  }
  function getSpin(){
    const txt=allScriptText();
    return{
      rev:(txt.match(/"client_revision"\s*:\s*(\d+)/)||[])[1]||'',
      hsi:(txt.match(/"hsi"\s*:\s*"([^"]+)"/) ||[])[1]||'',
      spin_t:(txt.match(/"__spin_t"\s*:\s*(\d+)/)||[])[1]||'',
      spin_b:'trunk'
    };
  }

  // Find photos collection ID — tries multiple strategies
  function findPhotosCollection(){
    const all=allScriptText()+document.documentElement.innerHTML;
    const dec=s=>{try{return decodeURIComponent(String(s||'').replaceAll('\\/','/'))}catch{return String(s||'')}};
    let cursor='',collectionId='';

    // Cursor
    for(const re of[/"end_cursor"\s*:\s*"([A-Za-z0-9+/=_\-]{40,})"/,/"cursor"\s*:\s*"([A-Za-z0-9+/=_\-]{40,})"/]){
      const m=all.match(re);if(m?.[1]){cursor=dec(m[1]);break;}
    }

    // Strategy 1: near section_type PHOTOS
    const s1=all.match(/section_type[":\s]*"?PHOTOS"?[^}]{0,400}?"id"\s*:\s*"(YXBwX2NvbGxlY3Rpb2[A-Za-z0-9_\-=]+)"/);
    if(s1?.[1]){collectionId=dec(s1[1]);}

    // Strategy 2: near CometProfilePhotosTabRoute
    if(!collectionId){
      const s2=all.match(/CometProfilePhotosTabRoute[^}]{0,500}?"id"\s*:\s*"(YXBwX2NvbGxlY3Rpb2[A-Za-z0-9_\-=]+)"/);
      if(s2?.[1])collectionId=dec(s2[1]);
    }

    // Strategy 3: near sk=photos
    if(!collectionId){
      const s3=all.match(/sk=photos[^}]{0,500}?"id"\s*:\s*"(YXBwX2NvbGxlY3Rpb2[A-Za-z0-9_\-=]+)"/);
      if(s3?.[1])collectionId=dec(s3[1]);
    }

    // Strategy 4: any collection ID whose base64 decodes to contain "photo"
    if(!collectionId){
      for(const[,id] of all.matchAll(/(YXBwX2NvbGxlY3Rpb246[A-Za-z0-9_\-=]+)/g)){
        try{const b=atob(id.replace(/-/g,'+').replace(/_/g,'/')+'===');if(b.toLowerCase().includes('photo')){collectionId=id;break;}}catch{}
      }
    }

    // Strategy 5: first collection ID found anywhere
    if(!collectionId){
      const s5=all.match(/(YXBwX2NvbGxlY3Rpb246[A-Za-z0-9_\-=]+)/);
      if(s5?.[1])collectionId=dec(s5[1]);
    }

    return{cursor,collectionId};
  }

  // Parse FB's multi-line JSON response format
  function parseMaybeMultiJson(text){
    const clean=text.replace(/^for\s*\(;;\);/,'').trim();
    const parsed=[];
    try{parsed.push(JSON.parse(clean));return parsed;}catch{}
    for(const line of clean.split('\n').map(x=>x.trim()).filter(Boolean)){
      try{parsed.push(JSON.parse(line.replace(/^for\s*\(;;\);/,'')));}catch{}
    }
    return parsed;
  }

  // Extract photos from GraphQL JSON response
  // Response shape: data.node.pageItems.edges[].node
  //   node.node  = Photo { id, viewer_image{uri,width,height}, accessibility_caption }
  //   node.image = { uri }  (thumbnail)
  //   node.url   = photo page URL
  function extractPhotosFromGraphql(jsonList){
    const out=[];let nextCursor='';let hasNext=false;

    function processEdge(edge){
      const item=edge?.node; if(!item)return;
      const inner=item.node||{};
      const photo_id=inner?.id||(item?.url?.match(/fbid=(\d+)/)||[])[1]||'';
      function bestImage(root){
        const imgs=[];const seen=new WeakSet();
        const valid=u=>typeof u==='string'&&/^https?:\/\//.test(u)&&/(?:scontent|fbcdn)\.[^/]+/i.test(u)&&/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(u);
        const score=(u,w,h)=>{
          let sc=(Number(w)||0)*(Number(h)||0);const d=decodeURIComponent(u||'');
          const sizes=[...d.matchAll(/[sp](\d{3,5})x(\d{3,5})/gi)].map(m=>Number(m[1])*Number(m[2]));
          if(sizes.length)sc=Math.max(sc,Math.max(...sizes));
          if(/s2048|p2048|2048x2048/i.test(d))sc+=4194304;
          if(/s960|p960|960x960/i.test(d))sc+=921600;
          if(/s320|p320|320x/i.test(d))sc-=300000;
          return sc||d.length;
        };
        function walk(x){
          if(!x||typeof x!=='object'||seen.has(x))return;seen.add(x);
          const u=x.uri||x.url||x.src;
          if(valid(u))imgs.push({uri:u,width:x.width||'',height:x.height||'',score:score(u,x.width,x.height)});
          if(Array.isArray(x))x.forEach(walk);else Object.values(x).forEach(walk);
        }
        walk(root);imgs.sort((a,b)=>b.score-a.score);return imgs[0]||{};
      }
      const best=bestImage(item)||bestImage(inner)||{};
      // full_url: use the largest image returned by API, not the visible DOM thumbnail
      const full_url=best.uri||inner?.viewer_image?.uri||inner?.image?.uri||item?.image?.uri||'';
      const thumbnail_url=item?.image?.uri||inner?.viewer_image?.uri||full_url||'';
      const width =best.width||inner?.viewer_image?.width ||'';
      const height=best.height||inner?.viewer_image?.height||'';
      const accessibility_caption=inner?.accessibility_caption||'';
      const photo_page_url=item?.url||(photo_id?`https://www.facebook.com/photo.php?fbid=${photo_id}`:'');
      if(!photo_id&&!photo_page_url)return;
      out.push({photo_id,full_url,thumbnail_url,width,height,accessibility_caption,photo_page_url});
    }

    function walk(x){
      if(!x||typeof x!=='object')return;
      if(x.page_info){nextCursor=x.page_info.end_cursor||nextCursor;hasNext=Boolean(x.page_info.has_next_page??hasNext);}
      if(Array.isArray(x.edges)){x.edges.forEach(processEdge);return;}
      if(Array.isArray(x))x.forEach(walk);
      else Object.values(x).forEach(v=>{if(v&&typeof v==='object')walk(v);});
    }
    for(const j of jsonList)walk(j);
    return{items:uniq(out),nextCursor:decode(nextCursor),hasNext};
  }

  // GraphQL POST for photos
  async function graphqlPagePhotos(docId,cursor,fb_dtsg,lsd,viewerId,collectionId,spin){
    const scale=window.devicePixelRatio||1;
    const variables={
      count:8,
      created_time_end:null,
      created_time_start:null,
      cursor:cursor||null,
      scale,
      tagged_user_ids:null,
      id:collectionId
    };
    const bodyObj={
      av:viewerId,__aaid:'0',__user:viewerId,__a:'1',
      __req:String(Math.random()).slice(2,4),dpr:String(scale),__ccg:'GOOD',
      __rev:spin.rev||'',__hsi:spin.hsi||'',
      __spin_r:spin.rev||'',__spin_b:spin.spin_b||'trunk',__spin_t:spin.spin_t||'',
      __crn:'comet.fbweb.CometProfilePhotosTabRoute',
      fb_dtsg,jazoest:jazoest(fb_dtsg),lsd:lsd||'',
      fb_api_caller_class:'RelayModern',
      fb_api_req_friendly_name:'ProfileCometAppCollectionPhotosRendererPaginationQuery',
      server_timestamps:'true',variables:JSON.stringify(variables),doc_id:docId
    };
    Object.keys(bodyObj).forEach(k=>(bodyObj[k]===undefined||bodyObj[k]===null||bodyObj[k]==='')&&delete bodyObj[k]);
    const res=await fetch('/api/graphql/',{
      method:'POST',credentials:'include',
      headers:{
        'content-type':'application/x-www-form-urlencoded',
        'x-fb-friendly-name':'ProfileCometAppCollectionPhotosRendererPaginationQuery',
        ...(lsd?{'x-fb-lsd':lsd}:{})
      },
      body:new URLSearchParams(bodyObj)
    });
    const text=await res.text();
    return{status:res.status,text,jsonList:parseMaybeMultiJson(text)};
  }

  // Main
  try{
    let items=await waitForInitialPhotos();
    const initialCount=items.length;
    pushProgress(`Starter photos: ${initialCount}`,{total:items.length,initialCount});

    const fb_dtsg=getDtsg(),lsd=getLsd(),viewerId=getViewerId(),spin=getSpin();
    let{cursor,collectionId}=findPhotosCollection();
    const docId=docIdOverride||'25560123913661870';
    if(collectionIdOverride)collectionId=collectionIdOverride;

    let pagesFetched=0,pagesWithItems=0,note='',lastStatus='';
    pushProgress(`cursor:${cursor?'✓':'✗'} | collection:${collectionId?'✓':'✗'} | dtsg:${fb_dtsg?'✓':'✗'}`,{total:items.length});

    if(!fb_dtsg||!viewerId||!collectionId){
      note='Starter photos only. Missing: '+
        [!fb_dtsg&&'dtsg',!viewerId&&'viewer',!collectionId&&'collectionId'].filter(Boolean).join(', ')+
        '\nTip: Must be on a Facebook profile Photos tab (sk=photos).';
    }else{
      for(let p=0;p<maxPages;p++){
        if(window.__HAMZA_PHOTOS_CANCEL__){note='Stopped by user.';pushProgress('Stopped by user.',{total:items.length,pagesFetched,lastPageNew:0});break;}
        pushProgress(`Batch ${p+1}/${maxPages}…`,{total:items.length,pagesFetched,lastPageNew:0});
        const r=await graphqlPagePhotos(docId,cursor,fb_dtsg,lsd,viewerId,collectionId,spin);
        if(window.__HAMZA_PHOTOS_CANCEL__){note='Stopped by user.';pushProgress('Stopped by user.',{total:items.length,pagesFetched,lastPageNew:0});break;}
        lastStatus=r.status;
        const parsed=extractPhotosFromGraphql(r.jsonList);
        const errMsg=r.jsonList.flatMap(j=>j?.errors||[]).map(e=>e.message||'').filter(Boolean).join(' | ');
        pagesFetched++;
        if(!parsed.items.length&&!parsed.nextCursor){
          note='Stopped: no photos/cursor. '+(errMsg||r.text.slice(0,200));
          pushProgress(`Batch ${p+1}: stopped.`,{total:items.length,pagesFetched,lastPageNew:0});
          break;
        }
        const before=items.length;
        items=uniq(items.concat(parsed.items));
        const newCount=items.length-before;
        if(newCount>0)pagesWithItems++;
        pushProgress(`Batch ${p+1}: +${newCount} photos, total ${items.length}`,{total:items.length,pagesFetched,lastPageNew:newCount});
        if(!parsed.nextCursor||parsed.nextCursor===cursor){note=note||'Export completed.';break;}
        cursor=parsed.nextCursor;
        await sleep(delay);
      }
    }
    return{ok:true,items:uniq(items),meta:{url:location.href,initialCount,pagesFetched,pagesWithItems,docId,collectionId,lastStatus,note}};
  }catch(e){return{ok:false,error:e.message};}
}
