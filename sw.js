const V = 'ascent-v8', F = ['./', 'index.html', 'style.css', 'logic.js', 'photos.js', 'zip.js', 'app.js', 'manifest.json', 'icon-180.png', 'icon-512.png'];
// Cache only real responses. A login redirect from the host must never be stored as the app.
const good = r => r && r.ok && !r.redirected;
self.addEventListener('install', e => e.waitUntil(
  caches.open(V).then(c => Promise.all(F.map(u => fetch(u, { cache: 'reload' }).then(r => good(r) && c.put(u, r)).catch(() => {}))))
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x))))
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    if (good(r)) { const c = r.clone(); caches.open(V).then(ch => ch.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
