/*
 * Zenith Journal service worker: makes the app open offline.
 * - Pages and app files: network first (always the current version when online), cached copy when offline.
 *   Serving code from the cache first could pair a new page with old scripts after an update.
 * - Fonts: served from cache immediately and refreshed in the background.
 * Trades are never stored here; they live in the browser's localStorage.
 * Bump VERSION when the list of app files changes.
 */
const VERSION = 'zenith-v18';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './assets/css/journal.css',
  './assets/js/metrics.js', './assets/js/csv.js', './assets/js/store.js', './assets/js/patterns.js', './assets/js/glass.js', './assets/js/journal.js',
  './assets/img/favicon.svg', './assets/img/icon-192.png', './assets/img/icon-512.png', './assets/img/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('zenith-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks a waiting update to take over when the person taps "Reload".
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

function remember(request, response) {
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    caches.open(VERSION).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => remember(request, response))
        .catch(() => caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
    );
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;

  if (sameOrigin) {
    event.respondWith(
      fetch(request)
        .then((response) => remember(request, response))
        .catch(() => caches.match(request, { ignoreSearch: true })),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => remember(request, response)).catch(() => cached);
      return cached || network;
    }),
  );
});
