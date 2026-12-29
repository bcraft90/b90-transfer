'use strict';
const CACHE='b90-v5.3.0',FILES=['./archive.js?v=5.3.0','./zipreader.js','./scanner.js?v=5.1.0','./jsqr-1.4.0.js','./desk.js?v=5.0.0','./desk.css?v=5.3.0','./language.js?v=5.3.0','./','./v4.js?v=5.0.0','./index.html','./style.css','./app.js','./relay.js','./style.css?v=5.0.0','./app.js?v=5.3.0','./relay.js?v=5.1.0','./account.js?v=5.0.0','./ui.js?v=5.0.0','./blob-client.js?v=5.0.0','./manifest.webmanifest?v=5.0.0','./b90.webp','./favicon.png?v=5.0.0','./icon-180.png?v=5.0.0','./icon-192.png?v=5.0.0','./icon-512.png?v=5.0.0'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('b90-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}
 if(FILES.some(p=>new URL(p,self.location.href).href===e.request.url)){e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))}
});
