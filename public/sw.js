/*
 * App-Shell-Only Service Worker + Web Share Target Receiver
 *
 * Security policy (§18):
 * - NEVER caches GitHub API responses, cross-origin requests, or auth credentials.
 * - NEVER caches version.json so version checks always read live release metadata.
 * - Only caches same-origin static application shell assets.
 * - Intercepts same-origin POST ./share-target requests from Android Chrome WebAPKs,
 *   stores shared files cleanly in IndexedDB (pendingShares), and redirects to /#/share-incoming.
 */

const CACHE_NAME = 'gh-issue-tracker-shell-v2';
const SHELL_URLS = ['./', './index.html', './favicon.svg', './manifest.webmanifest'];
const SHARE_DB_NAME = 'github-issue-tracker-db';
const SHARE_DB_VERSION = 2;
const STORE_CACHE = 'cache';
const STORE_DRAFTS = 'drafts';
const STORE_PENDING_SHARES = 'pendingShares';
const MAX_SHARED_FILE_BYTES = 10 * 1024 * 1024;

function openShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, SHARE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        const drafts = db.createObjectStore(STORE_DRAFTS, { keyPath: 'id' });
        drafts.createIndex('by_repo', 'repoFullName', { unique: false });
        drafts.createIndex('by_updated', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_SHARES)) {
        const shares = db.createObjectStore(STORE_PENDING_SHARES, { keyPath: 'id' });
        shares.createIndex('by_received', 'receivedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function handleShareTargetPost(request) {
  const shareId = `pwa-share-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const formData = await request.formData();
    const title = typeof formData.get('title') === 'string' ? formData.get('title').trim() : '';
    const text = typeof formData.get('text') === 'string' ? formData.get('text').trim() : '';
    const url = typeof formData.get('url') === 'string' ? formData.get('url').trim() : '';
    const rawFiles = formData.getAll('files');

    const files = [];
    const warnings = [];
    for (const entry of rawFiles) {
      if (entry && typeof entry === 'object' && typeof entry.size === 'number' && typeof entry.arrayBuffer === 'function') {
        const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : 'shared-screenshot.png';
        if (entry.size > MAX_SHARED_FILE_BYTES) {
          warnings.push(`${name} exceeds the 10 MB attachment limit and was skipped.`);
          continue;
        }
        files.push({
          name,
          type: entry.type || 'application/octet-stream',
          size: entry.size,
          blob: entry,
        });
      }
    }

    if (files.length > 0 || title || text || url || warnings.length > 0) {
      const db = await openShareDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PENDING_SHARES, 'readwrite');
        tx.objectStore(STORE_PENDING_SHARES).put({
          id: shareId,
          receivedAt: Date.now(),
          source: 'pwa-share-target',
          title: title || undefined,
          text: text || undefined,
          url: url || undefined,
          files,
          warnings: warnings.length > 0 ? warnings : undefined,
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Share write failed'));
      });
      db.close();
    }
  } catch {
    // Redirect safely into app even if FormData/IDB parsing fails
  }

  return Response.redirect(`./#/share-incoming?shareId=${encodeURIComponent(shareId)}`, 303);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Strict security boundary: never intercept cross-origin calls (e.g., api.github.com)
  if (url.origin !== self.location.origin) return;

  // Handle Web Share Target POST before hitting static GitHub Pages host
  if (request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShareTargetPost(request));
    return;
  }

  if (request.method !== 'GET') return;

  // Never cache Authorization-bearing requests or live version metadata
  if (request.headers.has('Authorization') || url.pathname.endsWith('/version.json')) return;

  // Only cache static built assets and navigation shell
  const isShellNavigation = request.mode === 'navigate';
  const isStaticAsset =
    url.pathname.includes('/assets/') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.webmanifest');

  if (!isShellNavigation && !isStaticAsset) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html'))),
  );
});
