'use strict';
const CACHE='b90-v3.3.1',FILES=['./','./index.html','./style.css','./app.js','./relay.js','./style.css?v=3.3.1','./app.js?v=3.3.1','./relay.js?v=3.3.1','./account.js?v=3.3.1','./ui.js?v=3.3.1','./blob-client.js?v=3.3.1','./manifest.webmanifest?v=3.3.1','./b90.webp','./favicon.png?v=3.3.1','./icon-180.png?v=3.3.1','./icon-192.png?v=3.3.1','./icon-512.png?v=3.3.1'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('b90-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}
 if(FILES.some(p=>new URL(p,self.location.href).href===e.request.url)){e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))}
});
