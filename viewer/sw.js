const cacheName = 'league-public-__VERSION__';
const base = self.registration.scope;
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  for (const file of ['index.html','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png',...__SEASON_FILES__]) {
    const url = new URL(file, base);
    const response = await fetch(url, {cache:'reload'});
    if (!response.ok) throw Error(file);
    await cache.put(url, response);
  }
})()));
self.addEventListener('message', e => { if(e.data==='apply') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('league-public-') && key!==cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if(e.request.method!=='GET' || !e.request.url.startsWith(base) || e.request.url.includes('version.json')) return;
  if (new URL(e.request.url).pathname.startsWith(new URL('publisher/',base).pathname)) return;
  e.respondWith((async()=>{
    const cache = await caches.open(cacheName);
    return await cache.match(e.request.mode==='navigate' ? new URL('index.html',base) : e.request) || fetch(e.request);
  })());
});
