// Raise VERSION with every release: that is what makes phones fetch the new files.
const VERSION = 'df-app-1';
const SHELL = ['./', 'app.css', 'manifest.webmanifest', 'vendor/leaflet.js', 'vendor/leaflet.css',
  ...['app', 'ui', 'geo', 'store', 'zip', 'sensors', 'camera', 'map', 'export', 'labels', 'demo'].map(f => `js/${f}.js`),
  ...['logo.svg', 'mark.svg', 'favicon.svg', 'hero-owl.jpg', 'icon-192.png', 'icon-512.png', 'just-sans-300.woff2', 'just-sans-400.woff2', 'just-sans-500.woff2', 'just-sans-600.woff2', 'libertinus-serif-400.woff2'].map(f => `assets/${f}`)];
const TILES = ['service.pdok.nl', 'tile.openstreetmap.org'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('df-app-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (TILES.includes(u.hostname)) return e.respondWith(tile(e));
  if (u.origin === location.origin) e.respondWith(caches.open(VERSION).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
async function tile(e) {
  const c = await caches.open('df-tiles'), hit = await c.match(e.request.url); if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) e.waitUntil(c.put(e.request.url, r.clone()).catch(() => {})); // storage full: still show the tile
  return r;
}
