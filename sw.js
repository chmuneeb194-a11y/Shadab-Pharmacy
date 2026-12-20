/* Shadab Pharmacy PWA service worker — resilient cache-first app shell.
   A new worker MUST NOT replace the previous worker unless the new app shell
   has been fetched and committed successfully. Network refresh never blocks
   a cached navigation response. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v6-20261220-r25';
const SHELL_CACHE = CACHE_VERSION;
const APP_SHELL_URL = new URL('./', self.registration.scope).href;
const OPTIONAL_SHELL_URLS = [
  new URL('./manifest.webmanifest', self.registration.scope).href,
  new URL('./icon-192.png', self.registration.scope).href,
  new URL('./icon-512.png', self.registration.scope).href,
  new URL('./apple-touch-icon.png', self.registration.scope).href
];

async function fetchWithTimeout(request, ms = 5000) {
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
      // Icons/manifest are useful but are not allowed to block app-shell install.
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);

    // The app shell is REQUIRED. If it cannot be fetched and stored, fail this
    // installation so the browser keeps the previously working service worker.
    const shellResponse = await fetchWithTimeout(APP_SHELL_URL, 25000);
    if (!shellResponse || !shellResponse.ok) {
      throw new Error('Required Shadab Pharmacy app shell could not be fetched.');
    }
    const contentType = shellResponse.headers.get('content-type') || '';
    if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      throw new Error('App-shell response was not HTML; preserving previous worker.');
    }
    /* A host's branded 404/login page can return HTTP 200. Verify the shell before
       committing it so an invalid page cannot replace the last known-good cache. */
    const shellProbe = await shellResponse.clone().text();
    if (!/<title[^>]*>\s*SHADAB PHARMACY\s*<\/title>/i.test(shellProbe) ||
        !/2026-12-20-auth-session-ownership-r25/.test(shellProbe)) {
      throw new Error('Shadab Pharmacy build marker missing; preserving previous worker.');
    }
    await cache.put(APP_SHELL_URL, shellResponse.clone());

    // Optional assets are best-effort and never invalidate the verified shell.
    await cacheOptionalAssets(cache);

    // Only take control after the new shell is safely committed.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const currentCache = await caches.open(SHELL_CACHE);
    const verifiedShell = await currentCache.match(APP_SHELL_URL);

    // Defensive rollback protection: never delete the old working shell unless
    // this version contains a valid cached app shell.
    if (verifiedShell && verifiedShell.ok) {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
            .map(key => caches.delete(key))
      );
    }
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
  if (url.origin !== self.location.origin) return; // Firebase/API/CDN traffic is not cached.
  if (url.pathname.endsWith('/sw.js')) return;

  const isNavigation = request.mode === 'navigate';
  const requestKey = isNavigation ? APP_SHELL_URL : request;

  const refreshPromise = (async () => {
    const response = await fetchWithTimeout(request, 15000);
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(requestKey, response.clone());
    }
    return response;
  })().catch(() => null);

  // Refresh in the background. This does not delay a cache hit response.
  event.waitUntil(refreshPromise);

  event.respondWith((async () => {
    const currentCache = await caches.open(SHELL_CACHE);
    let cached = await currentCache.match(isNavigation ? APP_SHELL_URL : request);

    // During a failed/partial update, retain access to the previous app shell.
    if (!cached && isNavigation) {
      const keys = (await caches.keys())
        .filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
        .reverse();
      for (const key of keys) {
        const oldCache = await caches.open(key);
        cached = await oldCache.match(APP_SHELL_URL);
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
