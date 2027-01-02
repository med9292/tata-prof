// Réseau d'abord, copie locale si hors ligne (l'IA et la voix demandent Internet).
// La bibliothèque « Mes cours » a son propre cache local par compte dans app.js :
// ce service worker garantit surtout que l'application elle-même (page, scripts,
// styles) peut se rouvrir sans connexion pour relire les cours enregistrés.
const CACHE = 'tp10';
const APP_SHELL = ['/', '/index.html', '/app.js', '/style.css', '/config.js', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const u = new URL(event.request.url);
  if (event.request.method !== 'GET' || u.origin !== location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
