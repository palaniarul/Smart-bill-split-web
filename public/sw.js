/* Minimal offline-first app-shell service worker (registered in production only).
 * Scope: caches static app shell and Vite content-hashed assets ONLY.
 * Never touches IndexedDB / Dexie records, never caches /api/*, *.json, /sw.js,
 * query-string URLs, or private/no-store responses.
 */
const CACHE_PREFIX = 'smart-split-bills-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const APP_SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
];

function isNeverCachePath(pathname) {
  const lower = pathname.toLowerCase();
  return (
    lower.endsWith('/sw.js') ||
    lower.includes('/api/') ||
    lower.endsWith('.json') ||
    lower.endsWith('.sqlite') ||
    lower.endsWith('.db')
  );
}

function isHashedStaticAsset(url) {
  return url.pathname.includes('/assets/') && !isNeverCachePath(url.pathname);
}

function isNetworkFirstShellAsset(url) {
  const lower = url.pathname.toLowerCase();
  return (
    lower.endsWith('/manifest.webmanifest') ||
    lower.endsWith('/icon.svg') ||
    lower.endsWith('/pwa-192x192.png') ||
    lower.endsWith('/pwa-512x512.png') ||
    lower.endsWith('/pwa-maskable-512x512.png') ||
    lower.endsWith('/apple-touch-icon.png')
  );
}

function isCacheableResponse(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
  if (cacheControl.includes('no-store') || cacheControl.includes('private')) return false;
  return true;
}

// Defer activation so open tabs do not silently run mixed app-shell versions.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS)));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.search !== '') return;
  if (isNeverCachePath(url.pathname)) return;

  // Navigation: network-first so users always get fresh index.html and asset hashes.
  // Offline fallback triggers ONLY on fetch() network rejection, never on HTTP 4xx/5xx.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match('./index.html').then((cached) => cached || Response.error()),
      ),
    );
    return;
  }

  // Non-hashed static shell metadata/icon: network-first with cache fallback.
  if (isNetworkFirstShellAsset(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableResponse(response)) {
            const clone = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || Response.error())),
    );
    return;
  }

  // Vite content-hashed static bundles (/assets/*): cache-first.
  if (isHashedStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (isCacheableResponse(response)) {
              const clone = response.clone();
              void caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return response;
          }),
      ),
    );
  }
});
