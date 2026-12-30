const CACHE_NAME = 'mergeblade-offline-v10';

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
  '/assets/enemies/bone_slinger.json',
  '/assets/enemies/bone_slinger.png',
  '/assets/enemies/brute.json',
  '/assets/enemies/brute.png',
  '/assets/enemies/frost_revenant.json',
  '/assets/enemies/frost_revenant.png',
  '/assets/enemies/glacier_sovereign_boss.json',
  '/assets/enemies/glacier_sovereign_boss.png',
  '/assets/enemies/magma_sentinel.json',
  '/assets/enemies/magma_sentinel.png',
  '/assets/enemies/mire_hydra_boss.json',
  '/assets/enemies/mire_hydra_boss.png',
  '/assets/enemies/plague_alchemist.json',
  '/assets/enemies/plague_alchemist.png',
  '/assets/enemies/shieldbearer.json',
  '/assets/enemies/shieldbearer.png',
  '/assets/enemies/stalker.json',
  '/assets/enemies/stalker.png',
  '/assets/enemies/valkyrie_lancer.json',
  '/assets/enemies/valkyrie_lancer.png',
  '/assets/enemies/warden_boss.json',
  '/assets/enemies/warden_boss.png',
  '/assets/enemies/warlord_boss.json',
  '/assets/enemies/warlord_boss.png',
  '/assets/env/bg_ashen_wastes.png',
  '/assets/env/bg_blighted_mire.png',
  '/assets/env/bg_frostspire_keep.png',
  '/assets/env/bg_iron_citadel.png',
  '/assets/env/bg_twilight_road.png',
  '/assets/env/chest_closed.png',
  '/assets/env/chest_open.png',
  '/assets/env/companion_box_closed.png',
  '/assets/env/companion_box_open.png',
  '/assets/env/prop_ashen_wastes.png',
  '/assets/env/prop_blighted_mire.png',
  '/assets/env/prop_frostspire_keep.png',
  '/assets/env/prop_iron_citadel.png',
  '/assets/env/prop_twilight_road.png',
  '/assets/items/arcane_staff.png',
  '/assets/items/axe.png',
  '/assets/items/bastion_relic.png',
  '/assets/items/blood_relic.png',
  '/assets/items/buckler.png',
  '/assets/items/chestplate.png',
  '/assets/items/chrono_prism.png',
  '/assets/items/dagger.png',
  '/assets/items/flame_relic.png',
  '/assets/items/frost_relic.png',
  '/assets/items/greatsword.png',
  '/assets/items/shield.png',
  '/assets/items/storm_relic.png',
  '/assets/items/sword.png',
  '/assets/items/titan_core.png',
  '/assets/items/warhammer.png',
  '/assets/ui/road_blood_shrine.png',
  '/assets/ui/road_elite_ambush.png',
  '/assets/ui/road_standard.png',
  '/assets/ui/road_wandering_tinker.png',
  '/assets/weapons/arcane_staff.png',
  '/assets/weapons/axe.png',
  '/assets/weapons/dagger.png',
  '/assets/weapons/greatsword.png',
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
