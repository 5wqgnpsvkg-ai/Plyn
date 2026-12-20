// Service worker: aplikace funguje i bez signálu (u plynoměru ve sklepě).
// Ukládá jen vlastní soubory aplikace. Požadavky na službu počasí jdou vždy přímo na internet.
const VERSION = 'plyn-0.1.0';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/theme-boot.js',
  './js/app.js',
  './js/store.js',
  './js/data.js',
  './js/util.js',
  './js/calc.js',
  './js/charts.js',
  './js/weather.js',
  './js/photos.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = vždy čerstvé soubory ze serveru, ne starší kopie z mezipaměti prohlížeče
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)
      .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
