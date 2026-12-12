// App-shell cache only. Files are fetched with ?v=VERSION so CDN caches in front of the site
// (e.g. Cloudflare, 4 h) can never hand us a mix of old and new files. Map tiles, search, directions and the
// historical borders always go to the network (tile policies forbid offline packs; the borders are large and
// would compete with the saved maps for storage); the browser's HTTP cache handles them.
const VERSION = 'v9';
const CACHE = `map-doodle-${VERSION}`;
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/main.js', 'js/config.js', 'js/editor.js', 'js/gallery.js', 'js/gestures.js', 'js/history.js',
  'js/mapview.js', 'js/drawing.js', 'js/store.js', 'js/exporter.js', 'js/search.js', 'js/ui.js', 'js/ink.js',
  'js/routing.js', 'js/borders.js', 'js/directions.js', 'js/layerpanel.js', 'js/areasearch.js',
  'data/marnet.json', // sea lanes for Sail directions (works offline)
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(`${u}${u.includes('?') ? '&' : '?'}v=${VERSION}`, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // tiles, search: network
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    // Cache-first. Releases bump VERSION, which installs a fresh, consistent shell.
    if (hit) return hit;
    try {
      return await fetch(e.request);
    } catch {
      if (e.request.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
