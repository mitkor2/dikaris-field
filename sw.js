// Raise VERSION with every release: that is what makes phones fetch the new files.
const VERSION = 'df-app-6';
const SHELL = ['./', 'app.css', 'manifest.webmanifest', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/jspdf.js', 'vendor/jszip.js', 'vendor/docx-preview.js',
  ...['app', 'ui', 'geo', 'store', 'zip', 'sensors', 'camera', 'map', 'export', 'labels', 'demo', 'pdf', 'plan', 'config', 'media', 'protocol', 'protocols', 'videogps', 'sync', 'docx', 'templates', 'pages', 'stt-worker'].map(f => `js/${f}.js`),
  ...'sq be bs bg ca cs da de et el es fr ga hr is it lv lb lt hu mk mt nb pl pt ro ru sr sk sl fi sv tr uk'.split(' ').map(l => `js/lang/${l}.json`),
  ...['logo.svg', 'mark.svg', 'favicon.svg', 'hero-owl.jpg', 'icon-192.png', 'icon-512.png', 'just-sans-300.woff2', 'just-sans-400.woff2', 'just-sans-500.woff2', 'just-sans-600.woff2', 'libertinus-serif-400.woff2', 'noto-gc-400.woff2', 'noto-gc-600.woff2', 'noto-pdf-400.ttf', 'noto-pdf-600.ttf'].map(f => `assets/${f}`)];
// Satellite images (server.arcgisonline.com) are left out on purpose: Esri does not allow storing them.
const TILES = ['service.pdok.nl', 'tile.openstreetmap.org', 'tile.opentopomap.org'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('df-app-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (TILES.includes(u.hostname)) return e.respondWith(tile(e));
  // Speech to text is large and optional: kept only once someone turns it on.
  if (u.origin === location.origin && u.pathname.includes('/vendor/stt/')) return e.respondWith(caches.open('df-stt').then(async c => (await c.match(e.request.url)) || fetch(e.request).then(r => { if (r.ok) e.waitUntil(c.put(e.request.url, r.clone())); return r; })));
  if (u.origin === location.origin) e.respondWith(caches.open(VERSION).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
async function tile(e) {
  const c = await caches.open('df-tiles'), hit = await c.match(e.request.url); if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) e.waitUntil(c.put(e.request.url, r.clone()).catch(() => {})); // storage full: still show the tile
  return r;
}
