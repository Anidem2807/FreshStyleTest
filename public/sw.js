// Service worker de Somos Style: la app abre sin señal (tianguis) y las fotos quedan en caché.
// - Páginas: red primero, caché si no hay señal.
// - Archivos de la app (/assets, con hash) y fotos: caché primero.
// - API: nunca se guarda aquí (el catálogo y las ventas pendientes ya viven en el teléfono).
const VERSION = 'snoopstyle-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/brand-header.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate' && !url.pathname.endsWith('.html')) { // páginas sueltas (privacidad) no reemplazan la app
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copia = res.clone();
          caches.open(VERSION).then((c) => c.put('/', copia));
          return res;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/img/') || /\.(png|jpg|webp|svg|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copia = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copia));
            }
            return res;
          }),
      ),
    );
  }
});

// Avisos al celular del equipo (cita nueva). El contenido llega cifrado desde el Worker (src/worker/lib/push.ts).
self.addEventListener('push', (e) => {
  let a = {};
  try { a = e.data ? e.data.json() : {}; } catch { a = { cuerpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(
    self.registration.showNotification(a.titulo || 'Somos Style', {
      body: a.cuerpo || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: a.tag || undefined,
      renotify: !!a.tag, // confirmada o cancelada reemplaza al aviso de esa cita y vuelve a sonar
      data: { url: a.url || '/equipo/agenda' },
      lang: 'es-MX',
    }),
  );
});

// Al tocar el aviso: abre la agenda en ese día (usa la ventana de la app si ya está abierta).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/equipo/agenda', location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      const abierta = ventanas.find((v) => new URL(v.url).origin === location.origin);
      if (abierta) return abierta.focus().then((v) => (v || abierta).navigate(url)).catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    }),
  );
});
