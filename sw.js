const CACHE = 'feelgood-shell-v7.0.1';
const shell = ['index.html', 'style.css?v=7.0.1', 'app.js?v=7.0.1', 'manifest.json']
  .map(path => new URL(path, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(shell)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('feelgood-shell-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  // Only serve the app shell; do not cache Garmin files, user data or third-party requests.
  const navigation = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === new URL('index.html', scope).pathname);
  if (!navigation && !shell.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request, {cache: 'no-store'});
      // Keep the installed version's shell coherent for offline use; do not overwrite
      // it with a newer deployment while this service worker is still active.
      if (response.ok) return response;
      throw new Error('HTTP ' + response.status);
    } catch (error) {
      return (await cache.match(navigation ? shell[0] : request)) || Response.error();
    }
  })());
});
