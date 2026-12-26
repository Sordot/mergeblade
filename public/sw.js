const CACHE_NAME = 'mergeblade-offline-v2';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/companions/aegis_golem.png',
  '/assets/companions/crystal_tortoise.png',
  '/assets/companions/ember_fox.png',
  '/assets/companions/moss_sprite.png',
  '/assets/companions/sun_wisp.png',
  '/assets/companions/thunder_hawk.png',
  '/assets/enemies/bandit.json',
  '/assets/enemies/bandit.png',
  '/assets/enemies/behemoth_boss.json',
  '/assets/enemies/behemoth_boss.png',
  '/assets/enemies/boar.json',
  '/assets/enemies/boar.png',
  '/assets/enemies/brute.json',
  '/assets/enemies/brute.png',
  '/assets/enemies/shieldbearer.json',
  '/assets/enemies/shieldbearer.png',
  '/assets/enemies/stalker.json',
  '/assets/enemies/stalker.png',
  '/assets/enemies/warden_boss.json',
  '/assets/enemies/warden_boss.png',
  '/assets/enemies/warlord_boss.json',
  '/assets/enemies/warlord_boss.png',
  '/assets/items/axe.png',
  '/assets/items/bastion_relic.png',
  '/assets/items/blood_relic.png',
  '/assets/items/buckler.png',
  '/assets/items/chestplate.png',
  '/assets/items/chrono_prism.png',
  '/assets/items/dagger.png',
  '/assets/items/flame_relic.png',
  '/assets/items/frost_relic.png',
  '/assets/items/shield.png',
  '/assets/items/storm_relic.png',
  '/assets/items/sword.png',
  '/assets/items/titan_core.png',
  '/assets/items/warhammer.png',
  '/assets/weapons/axe.png',
  '/assets/weapons/dagger.png',
  '/assets/weapons/sword.png',
  '/assets/weapons/unarmed.png',
  '/assets/weapons/warhammer.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with cached app shell fallback for offline launches
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/'))),
    );
    return;
  }

  // Static sprites, icons, manifest & hashed Vite chunks: cache-first with network cache-fill
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
