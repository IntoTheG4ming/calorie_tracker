const CACHE_NAME = 'cal-tracker-v2.0.0';
const ASSETS = [
  './',
  './index.html',
  './app.js',
  './icon.svg',
  './manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('generativelanguage.googleapis.com') ||
      e.request.url.includes('script.google.com')) {
    return;
  }

  const url = new URL(e.request.url);
  const isStaticAsset = url.origin === self.location.origin &&
    (url.pathname === '/' || url.pathname.endsWith('/') ||
     ASSETS.some((a) => url.pathname.endsWith(a.replace('./', '/'))));

  if (isStaticAsset) {
    // Network-first per gli asset della app: chi ha la PWA installata riceve
    // sempre gli aggiornamenti, con fallback alla cache in caso di offline.
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request))
    );
  } else {
    e.respondWith(
      caches.match(e.request).then((res) => res || fetch(e.request))
    );
  }
});