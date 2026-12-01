// Păstrează aplicația în cache ca să se deschidă și cu semnal slab.
// Cererile către Wikipedia, OpenStreetMap, Claude și Gemini merg mereu direct pe rețea.
const VERSION = 'ghid-v9';
const SHELL = ['./', 'index.html', 'style.css?v=9', 'app.js?v=9', 'manifest.webmanifest',
  'lib/data.js', 'lib/sun.js', 'lib/claude.js?v=9', 'lib/gemini.js?v=9', 'lib/tts.js', 'lib/anthropic-sdk.js', 'lib/gemini-tts.js', 'lib/google-genai.js',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // rețeaua întâi cu revalidare (ca să primești actualizările imediat), cache-ul dacă nu e semnal
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))),
  );
});
