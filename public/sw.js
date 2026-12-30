// Ensing CRM Service Worker — Modo Offline Completo + Network-First Seguro + Notificaciones (Android, iPhone y PC)
const CACHE_NAME = 'ensing-crm-shell-v4';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/brand/logo-dark.png',
  '/brand/logo-light.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(SHELL_ASSETS.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Helper: fetch con límite de tiempo para que una red "colgada" sin internet no congele el arranque offline
function fetchWithTimeout(req, ms = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network_timeout')), ms);
    fetch(req)
      .then((res) => { clearTimeout(timer); resolve(res); })
      .catch((err) => { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Nunca interceptar APIs, Supabase, WebSockets, webhooks ni orígenes externos
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/webhook/')
  ) {
    return;
  }

  // 1. Navegación HTML: Red primero (con timeout de 3.5s) para recibir actualizaciones al instante;
  //    si no hay internet, sirve instantáneamente la app desde caché para arrancar 100% offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(req, 3500)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = (await caches.match('/')) || (await caches.match('/index.html'));
          return cached || new Response('Sin conexión. Recarga cuando vuelva internet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        })
    );
    return;
  }

  // 2. Chunks con hash de Vite (/assets/*): Cache-First (inmutables) + guardado automático al descargar
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // 3. Otros recursos estáticos del mismo origen (logos, íconos, manifest, fuentes):
  //    Red primero con guardado automático en caché + respaldo offline inmediato.
  event.respondWith(
    fetchWithTimeout(req, 3500)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// Al tocar una notificación de recordatorio en PC o celular, enfocar el CRM y abrir el módulo correspondiente
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetModulo = event.notification?.data?.url || 'tareas';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          try {
            client.postMessage({ type: 'CRM_NAVIGATE', modulo: targetModulo });
          } catch (_) {}
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});
