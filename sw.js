/* Shadab Pharmacy PWA service worker — no API caching, no paid services. */
'use strict';
const CACHE_VERSION='shadab-shell-v2-20261210-deep-light';
const SHELL_CACHE=CACHE_VERSION;
const SHELL_URLS=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_URLS.map(async url=>{
      try{const response=await fetch(url,{cache:'reload'});if(response.ok)await cache.put(url,response)}catch(_){}
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('shadab-shell-')&&k!==SHELL_CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('message',event=>{
  if(event.data&&event.data.type==='SKIP_WAITING')self.skipWaiting();
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return; // Firebase/CDN/API traffic is never cached.
  if(req.mode==='navigate'){
    event.respondWith((async()=>{
      const cache=await caches.open(SHELL_CACHE);
      try{
        const fresh=await fetch(req);
        if(fresh&&fresh.ok)await cache.put('./',fresh.clone());
        return fresh;
      }catch(_){
        return (await cache.match(req))||(await cache.match('./'))||
          new Response('Shadab Pharmacy is offline. Please reconnect to the internet and try again.',{
            status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}
          });
      }
    })());
    return;
  }
  if(url.pathname.endsWith('/sw.js'))return;
  event.respondWith((async()=>{
    const cache=await caches.open(SHELL_CACHE);
    const cached=await cache.match(req);
    const network=fetch(req).then(response=>{
      if(response&&response.ok)cache.put(req,response.clone()).catch(()=>{});
      return response;
    }).catch(()=>null);
    return cached||(await network)||new Response('',{status:504});
  })());
});
