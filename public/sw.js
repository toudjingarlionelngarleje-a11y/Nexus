/* Cache only a public offline screen. Never store account pages, API responses or private images. */
const OFFLINE_CACHE = 'vendiai-offline-v1';
const OFFLINE_PAGE = '/hors-ligne.html';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_PAGE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('vendiai-offline-') && name !== OFFLINE_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return;
  const url = new URL(req.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/api/') ||
    /^\/(proprietaire|securite)(\/|$)/.test(url.pathname)
  )
    return;
  event.respondWith(
    fetch(req).catch(
      async () =>
        (await (await caches.open(OFFLINE_CACHE)).match(OFFLINE_PAGE)) ??
        new Response('VendiAI · Hors ligne / Offline', {
          status: 503,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        }),
    ),
  );
});
