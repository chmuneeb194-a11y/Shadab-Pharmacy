/* Shadab Pharmacy PWA service worker — versioned, verified app-shell updates.
   The previous worker/cache remains active unless this worker has fetched and
   committed a valid index.html app shell. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v5-20261215';
const SHELL_CACHE = CACHE_VERSION;
const APP_SHELL_URL = new URL('./index.html', self.registration.scope).href;
const ROOT_URL = new URL('./', self.registration.scope).href;
const OPTIONAL_SHELL_URLS = [
  new URL('./manifest.webmanifest', self.registration.scope).href,
  new URL('./icon-192.png', self.registration.scope).href,
  new URL('./icon-512.png', self.registration.scope).href,
  new URL('./apple-touch-icon.png', self.registration.scope).href
];

async function fetchWithTimeout(request, ms = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, {
      cache: 'no-store',
      signal: controller.signal,
      credentials: 'same-origin'
    });
  } finally {
    clearTimeout(timer);
  }
}

async function cacheOptionalAssets(cache) {
  await Promise.all(OPTIONAL_SHELL_URLS.map(async url => {
    try {
      const response = await fetchWithTimeout(url, 4000);
      if (response && response.ok) await cache.put(url, response);
    } catch (_) {
      // Optional icons/manifest never block a valid app-shell install.
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const shellResponse = await fetchWithTimeout(APP_SHELL_URL, 10000);
    if (!shellResponse || !shellResponse.ok) {
      throw new Error('Required Shadab Pharmacy index.html could not be fetched.');
    }
    const contentType = shellResponse.headers.get('content-type') || '';
    if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new Error('App-shell response was not HTML; previous worker remains active.');
    }
    await cache.put(APP_SHELL_URL, shellResponse.clone());
    // Keep root alias too, for older installed shortcuts/start URLs.
    try { await cache.put(ROOT_URL, shellResponse.clone()); } catch (_) {}
    await cacheOptionalAssets(cache);
    // Activate only after index.html has been fetched and committed.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const currentCache = await caches.open(SHELL_CACHE);
    const verifiedShell = await currentCache.match(APP_SHELL_URL);
    if (!verifiedShell || !verifiedShell.ok) {
      // Defensive guard: do not purge any older known-good shell.
      await self.clients.claim();
      return;
    }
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
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  const isNavigation = request.mode === 'navigate';
  const requestKey = isNavigation ? APP_SHELL_URL : request;

  const refreshPromise = (async () => {
    const response = await fetchWithTimeout(request, 6000);
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(requestKey, response.clone());
    }
    return response;
  })().catch(() => null);

  // Navigation returns cached HTML immediately; network refresh is background-only.
  event.waitUntil(refreshPromise);
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    let cached = await cache.match(isNavigation ? APP_SHELL_URL : request);
    if (!cached && isNavigation) cached = await cache.match(ROOT_URL);

    // Last-resort fallback for an incomplete cache migration.
    if (!cached && isNavigation) {
      const keys = (await caches.keys())
        .filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
        .reverse();
      for (const key of keys) {
        const oldCache = await caches.open(key);
        cached = await oldCache.match(APP_SHELL_URL) || await oldCache.match(ROOT_URL);
        if (cached) break;
      }
    }
    if (cached) return cached;
    const fresh = await refreshPromise;
    if (fresh && fresh.ok) return fresh;
    if (isNavigation) {
      return new Response(
        'Shadab Pharmacy offline shell is not available on this device yet. Connect once and reload to save the app for offline use.',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }
    return new Response('', { status: 504 });
  })());
});
