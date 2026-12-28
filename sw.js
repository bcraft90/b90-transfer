'use strict';
const CACHE='b90-v3.3.0',FILES=['./','./index.html','./style.css','./app.js','./relay.js','./style.css?v=3.3.0','./app.js?v=3.3.0','./relay.js?v=3.3.0','./account.js?v=3.3.0','./ui.js?v=3.3.0','./blob-client.js?v=3.3.0','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('b90-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}
 if(FILES.some(p=>new URL(p,self.location.href).href===e.request.url)){e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))}
});
