import { describe, expect, it } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import { STARTER_COMPANIONS, STARTER_ITEMS } from '../../data/items';
import { selectEnemySpriteFrame } from '../../renderer/combat/enemyRenderer';
import {
  ALL_ENEMY_SPRITE_TAGS,
  COMPANION_ICON_MANIFEST,
  ENEMY_SPRITE_MANIFEST,
  ENV_SPRITE_MANIFEST,
  ITEM_ICON_MANIFEST,
  parseAsepriteMetadata,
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
    ] as const) {
      expect(atlas.getEnvSpriteUrl(envId)).toBe(ENV_SPRITE_MANIFEST[envId]);
      expect(ENV_SPRITE_MANIFEST[envId]).toMatch(/^\/assets\/env\/.*\.png$/);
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
    expect(ALL_ENEMY_SPRITE_TAGS).toHaveLength(7);
    expect(parsed.tags.idle).toEqual({ from: 0, to: 1, direction: 'pingpong' });
    expect(parsed.tags.approach).toEqual({ from: 2, to: 3, direction: 'forward' });
    expect(parsed.tags.telegraph).toEqual({ from: 4, to: 6, direction: 'forward' });
    expect(parsed.tags.strike).toEqual({ from: 7, to: 8, direction: 'forward' });
    expect(parsed.tags.stagger).toEqual({ from: 9, to: 9, direction: 'forward' });
    expect(parsed.tags.hit).toEqual({ from: 10, to: 10, direction: 'forward' });
    expect(parsed.tags.death).toEqual({ from: 11, to: 11, direction: 'forward' });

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
      currentDefenseType: 'block_only' as const,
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
    expect(atlas.getItemIconUrl('unknown_archetype')).toBeNull();
    expect(atlas.getCompanionIconUrl('unknown_companion')).toBeNull();
  });
});
