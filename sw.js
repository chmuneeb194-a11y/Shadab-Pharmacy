/* Shadab Pharmacy Service Worker v6 - verified mobile app-shell update. */
'use strict';

const CACHE_VERSION = 'shadab-shell-v12-20261216';
const SHELL_CACHE = CACHE_VERSION;
const APP_SHELL_URL = new URL('./index.html', self.registration.scope).href;
const ROOT_URL = new URL('./', self.registration.scope).href;
const APP_SHELL_FETCH_URL = new URL('./index.html?sp_build=20261216-login-v12', self.registration.scope).href;
const OPTIONAL_SHELL_URLS = [
  new URL('./manifest.webmanifest', self.registration.scope).href,
  new URL('./icon-192.png', self.registration.scope).href,
  new URL('./icon-512.png', self.registration.scope).href,
  new URL('./apple-touch-icon.png', self.registration.scope).href
];

async function fetchWithTimeout(request, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { cache: 'no-store', signal: controller.signal, credentials: 'same-origin' });
  } finally { clearTimeout(timer); }
}

async function cacheOptionalAssets(cache) {
  await Promise.all(OPTIONAL_SHELL_URLS.map(async url => {
    try {
      const response = await fetchWithTimeout(url, 4000);
      if (response && response.ok) await cache.put(url, response);
    } catch (_) { /* An icon/manifest failure must not block the app shell. */ }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const response = await fetchWithTimeout(APP_SHELL_FETCH_URL, 15000);
    if (!response || !response.ok) throw new Error('Required app shell could not be fetched; previous worker stays active.');
    const type = response.headers.get('content-type') || '';
    if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) throw new Error('App-shell response was not HTML.');
    const body = await response.clone().text();
    if (!body || body.length < 100000 || !/SHADAB PHARMACY/i.test(body) || !/2026-12-15-catalogue-unified-renderer-v11/.test(body)) {
      throw new Error('New app shell did not pass its build-integrity check; previous worker stays active.');
    }
    const shell = new Response(body, { status: 200, headers: { 'Content-Type': type || 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    await cache.put(APP_SHELL_URL, shell.clone());
    await cache.put(ROOT_URL, shell.clone());
    await cacheOptionalAssets(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const current = await caches.open(SHELL_CACHE);
    const verified = await current.match(APP_SHELL_URL);
    if (!verified || !verified.ok) throw new Error('Refusing activation without a verified app shell.');
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('shadab-shell-') && key !== SHELL_CACHE).map(key => caches.delete(key)));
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
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;
  const navigation = request.mode === 'navigate';
  const key = navigation ? APP_SHELL_URL : request;
  const refresh = (async () => {
    const response = await fetchWithTimeout(request, navigation ? 12000 : 6000);
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(key, response.clone());
    }
    return response;
  })().catch(() => null);
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Network-first for app navigation prevents iPhone/Android PWA from repeatedly
    // opening an old cached HTML shell after a successful deployment.
    if (navigation) {
      const fresh = await refresh;
      if (fresh && fresh.ok) return fresh;
      const cached = await cache.match(APP_SHELL_URL) || await cache.match(ROOT_URL);
      if (cached) return cached;
    } else {
      const cached = await cache.match(request);
      if (cached) { event.waitUntil(refresh); return cached; }
      const fresh = await refresh;
      if (fresh && fresh.ok) return fresh;
    }
    if (navigation) {
      const oldKeys = (await caches.keys()).filter(k => k.startsWith('shadab-shell-') && k !== SHELL_CACHE).reverse();
      for (const oldKey of oldKeys) {
        const oldCache = await caches.open(oldKey);
        const fallback = await oldCache.match(APP_SHELL_URL) || await oldCache.match(ROOT_URL);
        if (fallback) return fallback;
      }
      return new Response('Shadab Pharmacy offline shell is not available on this device yet. Connect once and reopen the app.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
    return new Response('', { status: 504 });
  })());
});
