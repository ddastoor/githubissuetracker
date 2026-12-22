/*
 * App-Shell-Only Service Worker
 *
 * Security policy (§18):
 * - NEVER caches GitHub API responses, cross-origin requests, or auth credentials.
 * - NEVER caches version.json so version checks always read live release metadata.
 * - Only caches same-origin static application shell assets.
 */

const CACHE_NAME = 'gh-issue-tracker-shell-v1';
const SHELL_URLS = ['./', './index.html', './favicon.svg', './manifest.webmanifest'];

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
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Strict security boundary: never intercept cross-origin calls (e.g., api.github.com)
  if (url.origin !== self.location.origin) return;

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
