/* Shadab Pharmacy Service Worker — offline-first verified PWA updates r21 Safari cache refresh. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v21-20261218';
const SHELL_CACHE = CACHE_VERSION;
const APP_SHELL_URL = new URL('./index.html', self.registration.scope).href;
const ROOT_URL = new URL('./', self.registration.scope).href;
const APP_SHELL_FETCH_URL = new URL('./index.html?sp_build=20261218-safari-r21', self.registration.scope).href;
const BUILD_MARKER = '2026-12-18-safari-cache-refresh-r21';
const OPTIONAL_SHELL_URLS = [
  new URL('./manifest.webmanifest', self.registration.scope).href,
  new URL('./icon-192.png', self.registration.scope).href,
  new URL('./icon-512.png', self.registration.scope).href,
  new URL('./apple-touch-icon.png', self.registration.scope).href
];

/* Firebase compat runtimes are required by several existing app modules.
   Pre-cache these exact pinned CDN files so an already-authenticated device
   can still start the local app when the network is unavailable. */
const FIREBASE_RUNTIME_URLS = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js'
];
const isFirebaseRuntime = url =>
  url.origin === 'https://www.gstatic.com' &&
  FIREBASE_RUNTIME_URLS.includes(url.href);

async function fetchWithTimeout(request, ms = 10000) {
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

async function makeVerifiedShell(response) {
  if (!response || !response.ok) return null;
  const type = response.headers.get('content-type') || '';
  if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) return null;
  const body = await response.clone().text();
  if (!body || body.length < 100000 ||
      !/SHADAB PHARMACY/i.test(body) ||
      !body.includes(BUILD_MARKER)) return null;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': type || 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function fetchAndCacheShell(timeout = 15000) {
  try {
    const response = await fetchWithTimeout(APP_SHELL_FETCH_URL, timeout);
    const shell = await makeVerifiedShell(response);
    if (!shell) return null;
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(APP_SHELL_URL, shell.clone());
    await cache.put(ROOT_URL, shell.clone());
    return shell;
  } catch (_) {
    return null;
  }
}

async function cacheOptionalAssets(cache) {
  await Promise.all(OPTIONAL_SHELL_URLS.map(async url => {
    try {
      const response = await fetchWithTimeout(url, 5000);
      if (response && response.ok) await cache.put(url, response);
    } catch (_) {
      // Optional icons/manifest never block a valid app-shell update.
    }
  }));
}

async function cacheFirebaseRuntime(cache) {
  await Promise.all(FIREBASE_RUNTIME_URLS.map(async url => {
    try {
      const request = new Request(url, {
        method: 'GET', mode: 'no-cors', credentials: 'omit', cache: 'no-store'
      });
      const response = await fetchWithTimeout(request, 10000);
      // Opaque no-cors responses are cacheable and usable as classic scripts.
      if (response && (response.ok || response.type === 'opaque')) {
        await cache.put(request, response.clone());
      }
    } catch (_) {
      // Firebase CDN availability must not prevent installation of the app shell.
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await fetchAndCacheShell(20000);
    if (!shell) {
      throw new Error('Required app shell could not be fetched or verified; previous worker remains active.');
    }
    const cache = await caches.open(SHELL_CACHE);
    await cacheOptionalAssets(cache);
    await cacheFirebaseRuntime(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const current = await caches.open(SHELL_CACHE);
    const verified = await current.match(APP_SHELL_URL);
    if (!verified || !verified.ok) {
      throw new Error('Refusing activation without a verified app shell.');
    }
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE)
      .map(key => caches.delete(key)));
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.pathname.endsWith('/sw.js')) return;

  if (url.origin !== self.location.origin) {
    if (!isFirebaseRuntime(url)) return;
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const fresh = await fetchWithTimeout(request, 8000);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) {
          await cache.put(request, fresh.clone());
        }
        return fresh;
      } catch (_) {
        return Response.error();
      }
    })());
    return;
  }

  const navigation = request.mode === 'navigate';

  if (navigation) {
    /* Offline-first navigation:
       - Existing shell is returned immediately, without waiting for internet.
       - A verified newer shell is fetched and stored in the background.
       - The refreshed shell is used on the next launch, avoiding mid-startup swaps. */
    const backgroundRefresh = fetchAndCacheShell(15000);
    event.waitUntil(backgroundRefresh.then(() => undefined));
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(APP_SHELL_URL) || await cache.match(ROOT_URL);
      if (cached) return cached;

      /* First visit has no local shell yet, so it must connect once. */
      const fresh = await backgroundRefresh;
      if (fresh) return fresh;

      const oldKeys = (await caches.keys())
        .filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE).reverse();
      for (const oldKey of oldKeys) {
        const oldCache = await caches.open(oldKey);
        const fallback = await oldCache.match(APP_SHELL_URL) || await oldCache.match(ROOT_URL);
        if (fallback) return fallback;
      }
      return new Response('Shadab Pharmacy offline shell is not available on this device yet. Connect once and reopen the app.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    })());
    return;
  }

  /* Other same-origin GET assets remain cache-first with a background refresh. */
  const refresh = fetchWithTimeout(request, 8000).then(async response => {
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);
  event.waitUntil(refresh);

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const fresh = await refresh;
    if (fresh && fresh.ok) return fresh;
    return new Response('', { status: 504 });
  })());
});
