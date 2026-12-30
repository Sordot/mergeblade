import type {
  BiomeId,
  EnemyArchetype,
  RoadChoiceKind,
  WeaponVisualArchetype,
} from '../engine';

export type EnemySpriteTag =
  | 'idle'
  | 'approach'
  | 'telegraph'
  | 'strike'
  | 'stagger'
  | 'hit'
  | 'death'
  | 'telegraph_alt'
  | 'strike_alt'
  | 'telegraph_sig'
  | 'strike_sig';

export const BASE_ENEMY_SPRITE_TAGS: readonly EnemySpriteTag[] = [
  'idle',
  'approach',
  'telegraph',
  'strike',
  'stagger',
  'hit',
  'death',
] as const;

export const ALL_ENEMY_SPRITE_TAGS: readonly EnemySpriteTag[] = [
  ...BASE_ENEMY_SPRITE_TAGS,
  'telegraph_alt',
  'strike_alt',
  'telegraph_sig',
  'strike_sig',
] as const;

export interface SpriteFrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
  durationMs: number;
}

export interface SpriteTagRange {
  from: number;
  to: number;
  direction: string;
}

export interface EnemySpriteAsset {
  archetype: EnemyArchetype;
  image: HTMLImageElement;
  frameWidth: number;
  frameHeight: number;
  frames: readonly SpriteFrameRect[];
  tags: Readonly<Record<EnemySpriteTag, SpriteTagRange>>;
}

export interface WeaponSpriteAsset {
  archetype: WeaponVisualArchetype;
  image: HTMLImageElement;
  width: number;
  height: number;
}

interface AsepriteJsonFrame {
  frame: { x: number; y: number; w: number; h: number };
  duration?: number;
}

interface AsepriteJsonTag {
  name: string;
  from: number;
  to: number;
  direction?: string;
}

interface AsepriteJsonData {
  frames?: AsepriteJsonFrame[];
  meta?: {
    frameTags?: AsepriteJsonTag[];
  };
}

export const ENEMY_SPRITE_MANIFEST: Readonly<
  Record<EnemyArchetype, { sheetUrl: string; dataUrl: string }>
> = {
  bandit: {
    sheetUrl: '/assets/enemies/bandit.png',
    dataUrl: '/assets/enemies/bandit.json',
  },
  boar: {
    sheetUrl: '/assets/enemies/boar.png',
    dataUrl: '/assets/enemies/boar.json',
  },
  brute: {
    sheetUrl: '/assets/enemies/brute.png',
    dataUrl: '/assets/enemies/brute.json',
  },
  shieldbearer: {
    sheetUrl: '/assets/enemies/shieldbearer.png',
    dataUrl: '/assets/enemies/shieldbearer.json',
  },
  stalker: {
    sheetUrl: '/assets/enemies/stalker.png',
    dataUrl: '/assets/enemies/stalker.json',
  },
  bone_slinger: {
    sheetUrl: '/assets/enemies/bone_slinger.png',
    dataUrl: '/assets/enemies/bone_slinger.json',
  },
  plague_alchemist: {
    sheetUrl: '/assets/enemies/plague_alchemist.png',
    dataUrl: '/assets/enemies/plague_alchemist.json',
  },
  frost_revenant: {
    sheetUrl: '/assets/enemies/frost_revenant.png',
    dataUrl: '/assets/enemies/frost_revenant.json',
  },
  magma_sentinel: {
    sheetUrl: '/assets/enemies/magma_sentinel.png',
    dataUrl: '/assets/enemies/magma_sentinel.json',
  },
  valkyrie_lancer: {
    sheetUrl: '/assets/enemies/valkyrie_lancer.png',
    dataUrl: '/assets/enemies/valkyrie_lancer.json',
  },
  warlord_boss: {
    sheetUrl: '/assets/enemies/warlord_boss.png',
    dataUrl: '/assets/enemies/warlord_boss.json',
  },
  mire_hydra_boss: {
    sheetUrl: '/assets/enemies/mire_hydra_boss.png',
    dataUrl: '/assets/enemies/mire_hydra_boss.json',
  },
  behemoth_boss: {
    sheetUrl: '/assets/enemies/behemoth_boss.png',
    dataUrl: '/assets/enemies/behemoth_boss.json',
  },
  glacier_sovereign_boss: {
    sheetUrl: '/assets/enemies/glacier_sovereign_boss.png',
    dataUrl: '/assets/enemies/glacier_sovereign_boss.json',
  },
  warden_boss: {
    sheetUrl: '/assets/enemies/warden_boss.png',
    dataUrl: '/assets/enemies/warden_boss.json',
  },
} as const;

export const WEAPON_SPRITE_MANIFEST: Readonly<Record<WeaponVisualArchetype, string>> = {
  sword: '/assets/weapons/sword.png',
  axe: '/assets/weapons/axe.png',
  dagger: '/assets/weapons/dagger.png',
  warhammer: '/assets/weapons/warhammer.png',
  greatsword: '/assets/weapons/greatsword.png',
  arcane_staff: '/assets/weapons/arcane_staff.png',
  unarmed: '/assets/weapons/unarmed.png',
} as const;

export const ITEM_ICON_MANIFEST: Readonly<Record<string, string>> = {
  sword: '/assets/items/sword.png',
  axe: '/assets/items/axe.png',
  dagger: '/assets/items/dagger.png',
  warhammer: '/assets/items/warhammer.png',
  greatsword: '/assets/items/greatsword.png',
  arcane_staff: '/assets/items/arcane_staff.png',
  chestplate: '/assets/items/chestplate.png',
  shield: '/assets/items/shield.png',
  buckler: '/assets/items/buckler.png',
  flame_relic: '/assets/items/flame_relic.png',
  frost_relic: '/assets/items/frost_relic.png',
  bastion_relic: '/assets/items/bastion_relic.png',
  storm_relic: '/assets/items/storm_relic.png',
  blood_relic: '/assets/items/blood_relic.png',
  chrono_prism: '/assets/items/chrono_prism.png',
  titan_core: '/assets/items/titan_core.png',
} as const;

export const COMPANION_ICON_MANIFEST: Readonly<Record<string, string>> = {
  ember_fox: '/assets/companions/ember_fox.png',
  thunder_hawk: '/assets/companions/thunder_hawk.png',
  aegis_golem: '/assets/companions/aegis_golem.png',
  crystal_tortoise: '/assets/companions/crystal_tortoise.png',
  moss_sprite: '/assets/companions/moss_sprite.png',
  sun_wisp: '/assets/companions/sun_wisp.png',
} as const;

export const BIOME_BACKDROP_MANIFEST: Readonly<Record<BiomeId, string>> = {
  twilight_road: '/assets/env/bg_twilight_road.png',
  blighted_mire: '/assets/env/bg_blighted_mire.png',
  ashen_wastes: '/assets/env/bg_ashen_wastes.png',
  frostspire_keep: '/assets/env/bg_frostspire_keep.png',
  iron_citadel: '/assets/env/bg_iron_citadel.png',
} as const;

export const BIOME_PROP_MANIFEST: Readonly<Record<BiomeId, string>> = {
  twilight_road: '/assets/env/prop_twilight_road.png',
  blighted_mire: '/assets/env/prop_blighted_mire.png',
  ashen_wastes: '/assets/env/prop_ashen_wastes.png',
  frostspire_keep: '/assets/env/prop_frostspire_keep.png',
  iron_citadel: '/assets/env/prop_iron_citadel.png',
} as const;

export type EnvSpriteId =
  | 'chest_closed'
  | 'chest_open'
  | 'companion_box_closed'
  | 'companion_box_open'
  | 'bg_twilight_road'
  | 'bg_blighted_mire'
  | 'bg_ashen_wastes'
  | 'bg_frostspire_keep'
  | 'bg_iron_citadel'
  | 'prop_twilight_road'
  | 'prop_blighted_mire'
  | 'prop_ashen_wastes'
  | 'prop_frostspire_keep'
  | 'prop_iron_citadel';

export const ENV_SPRITE_MANIFEST: Readonly<Record<EnvSpriteId, string>> = {
  chest_closed: '/assets/env/chest_closed.png',
  chest_open: '/assets/env/chest_open.png',
  companion_box_closed: '/assets/env/companion_box_closed.png',
  companion_box_open: '/assets/env/companion_box_open.png',
  bg_twilight_road: BIOME_BACKDROP_MANIFEST.twilight_road,
  bg_blighted_mire: BIOME_BACKDROP_MANIFEST.blighted_mire,
  bg_ashen_wastes: BIOME_BACKDROP_MANIFEST.ashen_wastes,
  bg_frostspire_keep: BIOME_BACKDROP_MANIFEST.frostspire_keep,
  bg_iron_citadel: BIOME_BACKDROP_MANIFEST.iron_citadel,
  prop_twilight_road: BIOME_PROP_MANIFEST.twilight_road,
  prop_blighted_mire: BIOME_PROP_MANIFEST.blighted_mire,
  prop_ashen_wastes: BIOME_PROP_MANIFEST.ashen_wastes,
  prop_frostspire_keep: BIOME_PROP_MANIFEST.frostspire_keep,
  prop_iron_citadel: BIOME_PROP_MANIFEST.iron_citadel,
} as const;

export const ROAD_FORK_VIGNETTE_MANIFEST: Readonly<Record<RoadChoiceKind, string>> = {
  standard: '/assets/ui/road_standard.png',
  elite_ambush: '/assets/ui/road_elite_ambush.png',
  blood_shrine: '/assets/ui/road_blood_shrine.png',
  wandering_tinker: '/assets/ui/road_wandering_tinker.png',
} as const;

const DEFAULT_ENEMY_TAGS: Readonly<Record<EnemySpriteTag, SpriteTagRange>> = {
  idle: { from: 0, to: 1, direction: 'pingpong' },
  approach: { from: 2, to: 3, direction: 'forward' },
  telegraph: { from: 4, to: 6, direction: 'forward' },
  strike: { from: 7, to: 8, direction: 'forward' },
  stagger: { from: 9, to: 9, direction: 'forward' },
  hit: { from: 10, to: 10, direction: 'forward' },
  death: { from: 11, to: 11, direction: 'forward' },
  telegraph_alt: { from: 4, to: 6, direction: 'forward' },
  strike_alt: { from: 7, to: 8, direction: 'forward' },
  telegraph_sig: { from: 4, to: 6, direction: 'forward' },
  strike_sig: { from: 7, to: 8, direction: 'forward' },
};

function buildDefaultFrames(frameCount: number, frameSize: number = 64): SpriteFrameRect[] {
  return Array.from({ length: frameCount }, (_, idx) => ({
    x: idx * frameSize,
    y: 0,
    w: frameSize,
    h: frameSize,
    durationMs: 200,
  }));
}

export function parseAsepriteMetadata(json: AsepriteJsonData | null): {
  frames: SpriteFrameRect[];
  tags: Record<EnemySpriteTag, SpriteTagRange>;
} {
  const frames: SpriteFrameRect[] =
    json?.frames && json.frames.length > 0
      ? json.frames.map((entry) => ({
          x: entry.frame.x,
          y: entry.frame.y,
          w: entry.frame.w,
          h: entry.frame.h,
          durationMs: entry.duration ?? 200,
        }))
      : buildDefaultFrames(12, 64);

  const maxIdx = Math.max(0, frames.length - 1);
  const rawByName = new Map<EnemySpriteTag, AsepriteJsonTag>();
  if (json?.meta?.frameTags) {
    for (const tag of json.meta.frameTags) {
      if ((ALL_ENEMY_SPRITE_TAGS as readonly string[]).includes(tag.name)) {
        rawByName.set(tag.name as EnemySpriteTag, tag);
      }
    }
  }

  const clampRange = (range: { from: number; to: number; direction?: string }): SpriteTagRange => {
    const from = Math.max(0, Math.min(maxIdx, range.from));
    const to = Math.max(from, Math.min(maxIdx, range.to));
    return {
      from,
      to,
      direction: range.direction ?? 'forward',
    };
  };

  const idleRaw = rawByName.get('idle');
  const idleRange: SpriteTagRange = idleRaw
    ? clampRange(idleRaw)
    : clampRange(DEFAULT_ENEMY_TAGS.idle);

  const resolveTag = (name: EnemySpriteTag): SpriteTagRange => {
    if (name === 'idle') return idleRange;
    const raw = rawByName.get(name);
    if (raw && raw.from <= maxIdx) {
      return clampRange(raw);
    }
    if (!json) {
      return clampRange(DEFAULT_ENEMY_TAGS[name]);
    }
    // Graceful fallback to idle when a tag is missing or out-of-range
    return { ...idleRange };
  };

  const telegraphRange = resolveTag('telegraph');
  const strikeRange = resolveTag('strike');

  const resolveOptionalVariantTag = (
    name: 'telegraph_alt' | 'strike_alt' | 'telegraph_sig' | 'strike_sig',
    fallback: SpriteTagRange,
  ): SpriteTagRange => {
    const raw = rawByName.get(name);
    if (raw && raw.from <= maxIdx) {
      return clampRange(raw);
    }
    return { ...fallback };
  };

  const tags: Record<EnemySpriteTag, SpriteTagRange> = {
    idle: idleRange,
    approach: resolveTag('approach'),
    telegraph: telegraphRange,
    strike: strikeRange,
    stagger: resolveTag('stagger'),
    hit: resolveTag('hit'),
    death: resolveTag('death'),
    telegraph_alt: resolveOptionalVariantTag('telegraph_alt', telegraphRange),
    strike_alt: resolveOptionalVariantTag('strike_alt', strikeRange),
    telegraph_sig: resolveOptionalVariantTag('telegraph_sig', telegraphRange),
    strike_sig: resolveOptionalVariantTag('strike_sig', strikeRange),
  };

  return { frames, tags };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function fetchJsonSafe(url: string): Promise<AsepriteJsonData | null> {
  if (typeof fetch === 'undefined') {
    return null;
  }
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return (await response.json()) as AsepriteJsonData;
  } catch {
    return null;
  }
}

/**
 * Lightweight typed sprite atlas manager that preloads exported Aseprite PNGs
 * and JSON frame tags once on boot and exposes synchronous render-loop getters
 * with graceful null fallbacks while loading or offline.
 */
export class SpriteAtlas {
  private readonly enemies = new Map<EnemyArchetype, EnemySpriteAsset>();
  private readonly weapons = new Map<WeaponVisualArchetype, WeaponSpriteAsset>();
  private readonly biomeBackdrops = new Map<BiomeId, HTMLImageElement>();
  private readonly biomeProps = new Map<BiomeId, HTMLImageElement>();
  private preloadPromise: Promise<void> | null = null;

  private async loadBiomeAssets(biomeId: BiomeId): Promise<void> {
    const [bgImg, propImg] = await Promise.all([
      loadHtmlImage(BIOME_BACKDROP_MANIFEST[biomeId]),
      loadHtmlImage(BIOME_PROP_MANIFEST[biomeId]),
    ]);
    if (bgImg && bgImg.naturalWidth > 0) {
      this.biomeBackdrops.set(biomeId, bgImg);
    }
    if (propImg && propImg.naturalWidth > 0) {
      this.biomeProps.set(biomeId, propImg);
    }
  }

  public preloadAll(): Promise<void> {
    if (this.preloadPromise) {
      return this.preloadPromise;
    }

    if (typeof window === 'undefined') {
      this.preloadPromise = Promise.resolve();
      return this.preloadPromise;
    }

    // Prioritize Biome 1 (twilight_road) vista & roadside prop first on boot
    const orderedBiomes: readonly BiomeId[] = [
      'twilight_road',
      'blighted_mire',
      'ashen_wastes',
      'frostspire_keep',
      'iron_citadel',
    ];
    const primaryBiomeLoad = this.loadBiomeAssets('twilight_road');
    const secondaryBiomeLoads = orderedBiomes
      .slice(1)
      .map((biomeId) => this.loadBiomeAssets(biomeId));

    const enemyLoads = (Object.keys(ENEMY_SPRITE_MANIFEST) as EnemyArchetype[]).map(
      async (archetype) => {
        const entry = ENEMY_SPRITE_MANIFEST[archetype];
        const [img, metadata] = await Promise.all([
          loadHtmlImage(entry.sheetUrl),
          fetchJsonSafe(entry.dataUrl),
        ]);
        if (!img || img.naturalWidth <= 0) return;

        const parsed = parseAsepriteMetadata(metadata);
        const firstFrame = parsed.frames[0];
        this.enemies.set(archetype, {
          archetype,
          image: img,
          frameWidth: firstFrame?.w ?? 64,
          frameHeight: firstFrame?.h ?? 64,
          frames: parsed.frames,
          tags: parsed.tags,
        });
      },
    );

    const weaponLoads = (Object.keys(WEAPON_SPRITE_MANIFEST) as WeaponVisualArchetype[]).map(
      async (archetype) => {
        const img = await loadHtmlImage(WEAPON_SPRITE_MANIFEST[archetype]);
        if (!img || img.naturalWidth <= 0) return;

        this.weapons.set(archetype, {
          archetype,
          image: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      },
    );

    // Warm browser cache for UI item, companion & chest/box icons in the background
    const chestAndBoxUrls = [
      ENV_SPRITE_MANIFEST.chest_closed,
      ENV_SPRITE_MANIFEST.chest_open,
      ENV_SPRITE_MANIFEST.companion_box_closed,
      ENV_SPRITE_MANIFEST.companion_box_open,
    ];
    const iconWarmups = [
      ...Object.values(ITEM_ICON_MANIFEST),
      ...Object.values(COMPANION_ICON_MANIFEST),
      ...Object.values(ROAD_FORK_VIGNETTE_MANIFEST),
      ...chestAndBoxUrls,
    ].map((url) => loadHtmlImage(url));

    this.preloadPromise = Promise.all([
      primaryBiomeLoad,
      ...enemyLoads,
      ...weaponLoads,
      ...secondaryBiomeLoads,
      ...iconWarmups,
    ]).then(() => undefined);
    return this.preloadPromise;
  }

  public getEnemySprite(archetypeId: EnemyArchetype): EnemySpriteAsset | null {
    const asset = this.enemies.get(archetypeId);
    if (!asset || !asset.image.complete || asset.image.naturalWidth <= 0) {
      return null;
    }
    return asset;
  }

  public getWeaponSprite(archetypeId: WeaponVisualArchetype): WeaponSpriteAsset | null {
    const asset = this.weapons.get(archetypeId);
    if (!asset || !asset.image.complete || asset.image.naturalWidth <= 0) {
      return null;
    }
    return asset;
  }

  public getItemIconUrl(archetypeId: string): string | null {
    return ITEM_ICON_MANIFEST[archetypeId] ?? null;
  }

  public getCompanionIconUrl(companionId: string): string | null {
    return COMPANION_ICON_MANIFEST[companionId] ?? null;
  }

  public getEnvSpriteUrl(envId: EnvSpriteId): string | null {
    return ENV_SPRITE_MANIFEST[envId] ?? null;
  }

  public getRoadForkVignetteUrl(kind: RoadChoiceKind): string {
    return ROAD_FORK_VIGNETTE_MANIFEST[kind] ?? ROAD_FORK_VIGNETTE_MANIFEST.standard;
  }

  public getBiomeBackdropImage(biomeId: BiomeId): HTMLImageElement | null {
    const img = this.biomeBackdrops.get(biomeId);
    if (!img || !img.complete || img.naturalWidth <= 0) {
      return null;
    }
    return img;
  }

  public getBiomePropImage(biomeId: BiomeId): HTMLImageElement | null {
    const img = this.biomeProps.get(biomeId);
    if (!img || !img.complete || img.naturalWidth <= 0) {
      return null;
    }
    return img;
  }
}

export const spriteAtlas = new SpriteAtlas();
