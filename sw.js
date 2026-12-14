/* Shadab Pharmacy PWA service worker — cache-first app shell.
   Online refresh runs in the background; it must never hold a cached app launch. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v3-20261214';
const SHELL_CACHE = CACHE_VERSION;
const SHELL_URLS = [
  './',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

async function fetchWithTimeout(request, ms = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_URLS.map(async url => {
      try {
        const response = await fetchWithTimeout(url, 5000);
        if (response && response.ok) await cache.put(url, response);
      } catch (_) {
        // Do not let a stalled network hold service-worker installation indefinitely.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
          .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Firebase/API/CDN traffic is never cached.
  if (url.pathname.endsWith('/sw.js')) return;

  const isNavigation = request.mode === 'navigate';
  const cacheKey = isNavigation ? './' : request;
  const refreshPromise = (async () => {
    const cache = await caches.open(SHELL_CACHE);
    const response = await fetchWithTimeout(request, 7000);
    if (response && response.ok) await cache.put(cacheKey, response.clone());
    return response;
  })().catch(() => null);

  // Register lifetime extension synchronously during the fetch event.
  event.waitUntil(refreshPromise);

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = isNavigation
      ? ((await cache.match(request)) || (await cache.match('./')))
      : await cache.match(request);

    // Cached app/assets return immediately, even if online refresh is stalled.
    if (cached) return cached;

    // First-ever navigation with no cached shell: wait only for the bounded network request.
    const fresh = await refreshPromise;
    if (fresh && fresh.ok) return fresh;

    if (isNavigation) {
      return new Response(
        'Shadab Pharmacy is not cached yet. Connect to the internet and reload once.',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
      );
    }
    return new Response('', { status: 504 });
  })());
});
