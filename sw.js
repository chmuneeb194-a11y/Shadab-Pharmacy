/* Shadab Pharmacy PWA service worker — resilient cache-first app shell.
   A new worker MUST NOT replace the previous worker unless the new app shell
   has been fetched and committed successfully. Network refresh never blocks
   a cached navigation response. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v20-20261222-r38-catalogue-auth-refresh';
const SHELL_CACHE = CACHE_VERSION;
const APP_SHELL_URL = new URL('./', self.registration.scope).href;
const APP_SHELL_INDEX_URL = new URL('./index.html', self.registration.scope).href;
const BUILD_MARKER = '2026-12-22-r38-complete-catalogue-company-grouping-missing-products-auth-refresh';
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
    // Try the Pages root first, then the explicit index document. The shell is
    // large, so allow a slower first install on mobile connections.
    async function verifiedCandidate(url) {
      try {
        const response = await fetchWithTimeout(url, 60000);
        if (!response || !response.ok) return null;
        const type = response.headers.get('content-type') || '';
        if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) return null;
        const body = await response.clone().text();
        if (!/<title[^>]*>\s*SHADAB PHARMACY\s*<\/title>/i.test(body) || !body.includes(BUILD_MARKER)) return null;
        return response;
      } catch (_) { return null; }
    }
    let shellResponse = await verifiedCandidate(APP_SHELL_URL);
    if (!shellResponse) shellResponse = await verifiedCandidate(APP_SHELL_INDEX_URL);
    if (!shellResponse) throw new Error('Required Shadab Pharmacy app shell could not be fetched or verified.');
    await cache.put(APP_SHELL_URL, shellResponse.clone());
    await cache.put(APP_SHELL_INDEX_URL, shellResponse.clone());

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
  const requestKey = isNavigation ? (url.pathname.endsWith('/index.html') ? APP_SHELL_INDEX_URL : APP_SHELL_URL) : request;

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
    let cached = await currentCache.match(isNavigation ? requestKey : request);
    if (!cached && isNavigation) cached = await currentCache.match(APP_SHELL_URL) || await currentCache.match(APP_SHELL_INDEX_URL);

    // During a failed/partial update, retain access to the previous app shell.
    if (!cached && isNavigation) {
      const keys = (await caches.keys())
        .filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
        .reverse();
      for (const key of keys) {
        const oldCache = await caches.open(key);
        cached = await oldCache.match(requestKey) || await oldCache.match(APP_SHELL_URL) || await oldCache.match(APP_SHELL_INDEX_URL);
        if (cached) break;
      }
    }

    if (cached) return cached;

    const fresh = await refreshPromise;
    if (fresh && fresh.ok) return fresh;

    if (isNavigation) {
      return new Response(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SHADAB PHARMACY — Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071b2b;color:#eef8ff;font:16px system-ui;text-align:center}.box{max-width:420px;padding:28px;border:1px solid #398c9c;border-radius:20px;background:#102c40}button{padding:12px 22px;border:0;border-radius:12px;background:#e8bf67;font-weight:800}</style></head><body><main class="box"><h2>SHADAB PHARMACY</h2><p>This device has not saved the app shell yet.</p><p>Connect to the internet, open the app once, and reload. After the first successful load, the app shell can be used offline.</p><button onclick="location.reload()">Retry</button></main></body></html>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }
    return new Response('', { status: 504 });
  })());
});
