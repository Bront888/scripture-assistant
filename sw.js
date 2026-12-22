/*
 * Service worker: lets the panel and overlay open with no internet after the first visit.
 * Pages and scripts use "network first, cache if the network is down or slow", so a new
 * deploy shows up straight away. The speech model is cached by the page itself (js/voice.js).
 */
const CACHE = 'sa-shell-v3';
const SHELL = [
  './', 'index.html', 'overlay.html', 'guide.html', 'css/panel.css',
  'js/parser.js', 'js/obs.js', 'js/voice.js', 'js/app.js',
  'data/kjv.js', 'vendor/vosk.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map((u) => cache.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('sa-shell-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/models/')) return;            // big model files: handled by the page
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await withTimeout(fetch(req), 4000);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
      if (hit) return hit;
      throw e;
    }
  })());
});
