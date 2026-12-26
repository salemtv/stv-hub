/* Service Worker — sube el número de versión cuando publiques cambios en el código */
const V = 'v24'; 
const SHELL = 'ch-shell-' + V;
const DATA = 'ch-data';
const IMG = 'ch-img-v1';
const FONT = 'ch-font';
const ASSETS = [
  './', 'index.html', 'css/styles.css',
  'js/config.js', 'js/db.js', 'js/tmdb.js', 'js/sync.js', 'js/player.js', 'js/app.js',
  'manifest.webmanifest', 'icons/logo.png', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ch-shell-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 'api.themoviedb.org') return;

  // Fuente de iconos (Google): desde caché si existe
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req, { ignoreVary: true }).then(r => r || fetch(req).then(res => {
      if (res.ok) { const cl = res.clone(); caches.open(FONT).then(c => c.put(req, cl)); }
      return res;
    })));
    return;
  }

  // JSON de catálogo/overrides: red primero (para poder sincronizar), caché como respaldo
  if (u.origin === location.origin && u.pathname.includes('/data/')) {
    e.respondWith(netFirst(req, u));
    return;
  }
  // Imágenes: siempre desde caché si existen
  if (u.hostname === 'image.tmdb.org' || req.destination === 'image') {
    e.respondWith(caches.match(req, { ignoreVary: true }).then(r => r || fetch(req)));
    return;
  }
  if (u.origin === location.origin) e.respondWith(shell(req));
});

function netFirst(req, u) {
  const key = new Request(u.origin + u.pathname);
  return fetch(req, { cache: 'no-store' })
    .then(res => {
      if (res.ok) { const cl = res.clone(); caches.open(DATA).then(c => c.put(key, cl)); }
      return res;
    })
    .catch(() => caches.match(key).then(r => r || Response.error()));
}

function shell(req) {
  return caches.match(req, { ignoreSearch: true }).then(r => {
    if (r) return r;
    return fetch(req)
      .then(res => {
        if (res.ok) { const cl = res.clone(); caches.open(SHELL).then(c => c.put(req, cl)); }
        return res;
      })
      .catch(() => req.mode === 'navigate' ? caches.match('./') : Response.error());
  });
}
