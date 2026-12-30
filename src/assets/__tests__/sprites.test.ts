import { describe, expect, it } from 'vitest';
import { BIOMES } from '../../data/biomes';
import { ALL_ENEMIES } from '../../data/enemies';
import { STARTER_COMPANIONS, STARTER_ITEMS } from '../../data/items';
import { selectEnemySpriteFrame } from '../../renderer/combat/enemyRenderer';
import {
  ALL_ENEMY_SPRITE_TAGS,
  BASE_ENEMY_SPRITE_TAGS,
  BIOME_BACKDROP_MANIFEST,
  BIOME_PROP_MANIFEST,
  COMPANION_ICON_MANIFEST,
  ENEMY_SPRITE_MANIFEST,
  ENV_SPRITE_MANIFEST,
  ITEM_ICON_MANIFEST,
  parseAsepriteMetadata,
  ROAD_FORK_VIGNETTE_MANIFEST,
  SpriteAtlas,
  WEAPON_SPRITE_MANIFEST,
} from '../sprites';

describe('SpriteAtlas Manifest & Fallback Safety', () => {
  it('maps every item archetype, companion ID, enemy/boss archetype, and weapon visual to an exported asset path', () => {
    const atlas = new SpriteAtlas();

    for (const item of STARTER_ITEMS) {
      const url = atlas.getItemIconUrl(item.archetype);
      expect(url).toBeTruthy();
      expect(url).toBe(ITEM_ICON_MANIFEST[item.archetype]);
    }

    for (const companion of STARTER_COMPANIONS) {
      const url = atlas.getCompanionIconUrl(companion.id);
      expect(url).toBeTruthy();
      expect(url).toBe(COMPANION_ICON_MANIFEST[companion.id]);
    }

    expect(ALL_ENEMIES).toHaveLength(15);
    for (const enemy of ALL_ENEMIES) {
      const entry = ENEMY_SPRITE_MANIFEST[enemy.archetype];
      expect(entry.sheetUrl).toMatch(/^\/assets\/enemies\/.*\.png$/);
      expect(entry.dataUrl).toMatch(/^\/assets\/enemies\/.*\.json$/);
    }

    for (const weapon of [
      'sword',
      'axe',
      'dagger',
      'warhammer',
      'greatsword',
      'arcane_staff',
      'unarmed',
    ] as const) {
      expect(WEAPON_SPRITE_MANIFEST[weapon]).toMatch(/^\/assets\/weapons\/.*\.png$/);
    }

    for (const envId of [
      'chest_closed',
      'chest_open',
      'companion_box_closed',
      'companion_box_open',
      'bg_twilight_road',
      'bg_blighted_mire',
      'bg_ashen_wastes',
      'bg_frostspire_keep',
      'bg_iron_citadel',
      'prop_twilight_road',
      'prop_blighted_mire',
      'prop_ashen_wastes',
      'prop_frostspire_keep',
      'prop_iron_citadel',
    ] as const) {
      expect(atlas.getEnvSpriteUrl(envId)).toBe(ENV_SPRITE_MANIFEST[envId]);
      expect(ENV_SPRITE_MANIFEST[envId]).toMatch(/^\/assets\/env\/.*\.png$/);
    }

    expect(BIOMES).toHaveLength(5);
    for (const biome of BIOMES) {
      expect(BIOME_BACKDROP_MANIFEST[biome.id]).toBe(`/assets/env/bg_${biome.id}.png`);
      expect(BIOME_PROP_MANIFEST[biome.id]).toBe(`/assets/env/prop_${biome.id}.png`);
      expect(atlas.getEnvSpriteUrl(`bg_${biome.id}`)).toBe(BIOME_BACKDROP_MANIFEST[biome.id]);
      expect(atlas.getEnvSpriteUrl(`prop_${biome.id}`)).toBe(BIOME_PROP_MANIFEST[biome.id]);
    }

    for (const kind of [
      'standard',
      'elite_ambush',
      'blood_shrine',
      'wandering_tinker',
    ] as const) {
      expect(ROAD_FORK_VIGNETTE_MANIFEST[kind]).toBe(`/assets/ui/road_${kind}.png`);
      expect(atlas.getRoadForkVignetteUrl(kind)).toBe(ROAD_FORK_VIGNETTE_MANIFEST[kind]);
    }
  });

  it('parses all 7 Aseprite 12-frame tags cleanly and falls back missing/out-of-range tags to idle', () => {
    const full12FrameJson = {
      frames: Array.from({ length: 12 }, (_, idx) => ({
        frame: { x: idx * 64, y: 0, w: 64, h: 64 },
        duration: 150,
      })),
      meta: {
        frameTags: [
          { name: 'idle', from: 0, to: 1, direction: 'pingpong' },
          { name: 'approach', from: 2, to: 3, direction: 'forward' },
          { name: 'telegraph', from: 4, to: 6, direction: 'forward' },
          { name: 'strike', from: 7, to: 8, direction: 'forward' },
          { name: 'stagger', from: 9, to: 9, direction: 'forward' },
          { name: 'hit', from: 10, to: 10, direction: 'forward' },
          { name: 'death', from: 11, to: 11, direction: 'forward' },
        ],
      },
    };

    const parsed = parseAsepriteMetadata(full12FrameJson);
    expect(parsed.frames).toHaveLength(12);
    expect(BASE_ENEMY_SPRITE_TAGS).toHaveLength(7);
    expect(ALL_ENEMY_SPRITE_TAGS).toHaveLength(11);
    expect(parsed.tags.idle).toEqual({ from: 0, to: 1, direction: 'pingpong' });
    expect(parsed.tags.approach).toEqual({ from: 2, to: 3, direction: 'forward' });
    expect(parsed.tags.telegraph).toEqual({ from: 4, to: 6, direction: 'forward' });
    expect(parsed.tags.strike).toEqual({ from: 7, to: 8, direction: 'forward' });
    expect(parsed.tags.stagger).toEqual({ from: 9, to: 9, direction: 'forward' });
    expect(parsed.tags.hit).toEqual({ from: 10, to: 10, direction: 'forward' });
    expect(parsed.tags.death).toEqual({ from: 11, to: 11, direction: 'forward' });
    // Legacy 12-frame JSON falls back optional alt/sig tags cleanly to telegraph/strike
    expect(parsed.tags.telegraph_alt).toEqual(parsed.tags.telegraph);
    expect(parsed.tags.strike_alt).toEqual(parsed.tags.strike);
    expect(parsed.tags.telegraph_sig).toEqual(parsed.tags.telegraph);
    expect(parsed.tags.strike_sig).toEqual(parsed.tags.strike);

    // Full 22-frame Boss JSON parses all 11 tags cleanly and selects alt/signature frames
    const full22FrameBossJson = {
      frames: Array.from({ length: 22 }, (_, idx) => ({
        frame: { x: idx * 64, y: 0, w: 64, h: 64 },
        duration: 150,
      })),
      meta: {
        frameTags: [
          ...full12FrameJson.meta.frameTags,
          { name: 'telegraph_alt', from: 12, to: 14, direction: 'forward' },
          { name: 'strike_alt', from: 15, to: 16, direction: 'forward' },
          { name: 'telegraph_sig', from: 17, to: 19, direction: 'forward' },
          { name: 'strike_sig', from: 20, to: 21, direction: 'forward' },
        ],
      },
    };
    const parsed22 = parseAsepriteMetadata(full22FrameBossJson);
    expect(parsed22.frames).toHaveLength(22);
    expect(parsed22.tags.telegraph_alt).toEqual({ from: 12, to: 14, direction: 'forward' });
    expect(parsed22.tags.strike_alt).toEqual({ from: 15, to: 16, direction: 'forward' });
    expect(parsed22.tags.telegraph_sig).toEqual({ from: 17, to: 19, direction: 'forward' });
    expect(parsed22.tags.strike_sig).toEqual({ from: 20, to: 21, direction: 'forward' });

    const bossDummy = {
      distance: 0,
      phase: 'telegraph' as const,
      phaseElapsedSec: 0.85,
      phaseDurationSec: 1.0,
      feintRemainingSec: 0,
      counterStanceRemainingSec: 0,
      approachDurationSec: 0.9,
      currentDefenseType: 'timed_defend' as const,
    };
    expect(
      selectEnemySpriteFrame({
        enemy: { ...bossDummy, activeMove: { animVariant: 'alt' } },
        tags: parsed22.tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.26,
      }),
    ).toEqual({ tag: 'telegraph_alt', frameIndex: 14 });
    expect(
      selectEnemySpriteFrame({
        enemy: { ...bossDummy, activeMove: { animVariant: 'signature' } },
        tags: parsed22.tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.26,
      }),
    ).toEqual({ tag: 'telegraph_sig', frameIndex: 19 });
    expect(
      selectEnemySpriteFrame({
        enemy: { ...bossDummy, phase: 'recover' },
        tags: parsed22.tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0.16,
        enemyStrikeAnimVariant: 'signature',
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.26,
      }),
    ).toEqual({ tag: 'strike_sig', frameIndex: 20 });

    // Partial/legacy metadata lacking approach, strike, or stagger falls back cleanly to idle
    const partialJson = {
      frames: Array.from({ length: 6 }, (_, idx) => ({
        frame: { x: idx * 64, y: 0, w: 64, h: 64 },
      })),
      meta: {
        frameTags: [
          { name: 'idle', from: 0, to: 1, direction: 'pingpong' },
          { name: 'telegraph', from: 2, to: 3, direction: 'forward' },
          { name: 'hit', from: 4, to: 4, direction: 'forward' },
          { name: 'death', from: 5, to: 5, direction: 'forward' },
        ],
      },
    };
    const fallbackParsed = parseAsepriteMetadata(partialJson);
    expect(fallbackParsed.tags.approach).toEqual(fallbackParsed.tags.idle);
    expect(fallbackParsed.tags.strike).toEqual(fallbackParsed.tags.idle);
    expect(fallbackParsed.tags.stagger).toEqual(fallbackParsed.tags.idle);
  });

  it('selects exact 12-frame poses across approach, 3-stage telegraph + feint hold, strike follow-through, stagger, counter-stance, and hit', () => {
    const { tags } = parseAsepriteMetadata(null);
    const baseEnemy = {
      distance: 0,
      phase: 'idle' as const,
      phaseElapsedSec: 0,
      phaseDurationSec: 1.0,
      feintRemainingSec: 0,
      counterStanceRemainingSec: 0,
      approachDurationSec: 0.8,
      currentDefenseType: 'timed_defend' as const,
    };

    // Idle loops frames 0..1
    expect(
      selectEnemySpriteFrame({
        enemy: baseEnemy,
        tags,
        bobClock: 0.2,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'idle', frameIndex: 0 });

    // Approaching loops frames 2..3
    expect(
      selectEnemySpriteFrame({
        enemy: { ...baseEnemy, distance: 0.6, phase: 'approaching' },
        tags,
        bobClock: 0.95,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'approach', frameIndex: 3 });

    // Telegraph 3-stage progression: <0.45 -> 4, feint or 0.45..0.78 -> 5, >=0.78 -> 6
    expect(
      selectEnemySpriteFrame({
        enemy: { ...baseEnemy, phase: 'telegraph', phaseElapsedSec: 0.2, phaseDurationSec: 1.0 },
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }).frameIndex,
    ).toBe(4);

    expect(
      selectEnemySpriteFrame({
        enemy: {
          ...baseEnemy,
          phase: 'telegraph',
          phaseElapsedSec: 0.85,
          phaseDurationSec: 1.0,
          feintRemainingSec: 0.2,
        },
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }).frameIndex,
    ).toBe(5);

    expect(
      selectEnemySpriteFrame({
        enemy: { ...baseEnemy, phase: 'telegraph', phaseElapsedSec: 0.82, phaseDurationSec: 1.0 },
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }).frameIndex,
    ).toBe(6);

    // Strike 160ms follow-through: >75ms remaining -> frame 7, <=75ms remaining -> frame 8
    expect(
      selectEnemySpriteFrame({
        enemy: baseEnemy,
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0.12,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'strike', frameIndex: 7 });

    expect(
      selectEnemySpriteFrame({
        enemy: baseEnemy,
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0.04,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'strike', frameIndex: 8 });

    // Stagger during active Punish Window recovery & Counter-Stance holds coiled frame 4
    expect(
      selectEnemySpriteFrame({
        enemy: { ...baseEnemy, phase: 'recover' },
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: true,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'stagger', frameIndex: 9 });

    expect(
      selectEnemySpriteFrame({
        enemy: { ...baseEnemy, counterStanceRemainingSec: 0.8 },
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        isPunishActive: false,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'telegraph', frameIndex: 4 });

    // Hit frame 10 takes top priority on damage impact
    expect(
      selectEnemySpriteFrame({
        enemy: baseEnemy,
        tags,
        bobClock: 0,
        enemyHitAnimRemainingSec: 0.06,
        enemyStrikeAnimRemainingSec: 0.1,
        enemyStaggerAnimRemainingSec: 0.15,
        isPunishActive: true,
        sweetSpotSec: 0.18,
      }),
    ).toEqual({ tag: 'hit', frameIndex: 10 });
  });

  it('falls back gracefully to null before images finish loading (non-browser/loading safe)', async () => {
    const atlas = new SpriteAtlas();
    await atlas.preloadAll();

    expect(atlas.getEnemySprite('bandit')).toBeNull();
    expect(atlas.getWeaponSprite('sword')).toBeNull();
    expect(atlas.getBiomeBackdropImage('twilight_road')).toBeNull();
    expect(atlas.getBiomePropImage('twilight_road')).toBeNull();
    expect(atlas.getItemIconUrl('unknown_archetype')).toBeNull();
    expect(atlas.getCompanionIconUrl('unknown_companion')).toBeNull();
  });
});
