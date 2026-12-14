// TrueTrack Service Worker v1
// Estratégia: Network-first para APIs, Cache-first para assets estáticos

// v2: o v1 podia ter guardado respostas de erro (CSS/JS 404 durante um deploy) e servir para sempre.
const CACHE_NAME = 'truetrack-v7'; // v7: favicon novo (09/11/2026). v6: marca TrueTrack (01/10/2026)
const OFFLINE_URL = '/offline.html';

const STATIC_ASSETS = [
  '/manifest.json',
  '/images/icon-192.png',
  '/images/icon-512.png',
  '/images/logo-icon.svg',
];

// ── Install: pré-cache de assets estáticos ───────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// ── Activate: limpa caches antigos ───────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// ── Fetch: Network-first para /api/, Cache-first para o resto ────────────────
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Ignora requests de outros domínios
  if (url.origin !== self.location.origin) return;

  // Ignora métodos não-GET
  if (event.request.method !== 'GET') return;

  // Network-first para rotas de API (sempre dados frescos)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() =>
        new Response(JSON.stringify({ error: 'Offline' }), {
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    return;
  }

  // Cache-first para assets estáticos (_next/static, imagens)
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/images/')
  ) {
    event.respondWith(
      caches.match(event.request).then(
        (cached) => cached || fetch(event.request).then((res) => {
          // só guarda resposta boa: erro guardado aqui quebra a página até limpar o cache
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        })
      )
    );
    return;
  }

  // Network-first para páginas (com fallback para cache)
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

// ── Push: recebe notificações push do servidor ────────────────────────────────
self.addEventListener('push', (event) => {
  // Os dois emissores (API /api/push/send e o monitor da VPS) mandam o texto no
  // campo "body" — "message" ficava sempre vazio e caía no texto de reserva.
  let data = { title: 'TrueTrack', body: 'Nova atualização disponível.' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {}

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body || data.message,
      icon: '/images/icon-192.png',
      badge: '/images/icon-192.png',
      tag: data.tag || 'upfiy-notification',
      renotify: true,
      requireInteraction: false,
      data: { url: data.url || '/dashboard/notifications' },
      actions: [
        { action: 'open', title: 'Ver' },
        { action: 'close', title: 'Fechar' },
      ],
    })
  );
});

// ── Notification click: abre o app na URL correta ────────────────────────────
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') return;

  const targetUrl = event.notification.data?.url || '/dashboard/notifications';

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // Se já tem uma janela aberta, foca ela e navega
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && 'focus' in client) {
            client.focus();
            client.navigate(targetUrl);
            return;
          }
        }
        // Senão abre uma nova janela
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      })
  );
});
