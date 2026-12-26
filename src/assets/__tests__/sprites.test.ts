import { describe, expect, it } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import { STARTER_COMPANIONS, STARTER_ITEMS } from '../../data/items';
import {
  COMPANION_ICON_MANIFEST,
  ENEMY_SPRITE_MANIFEST,
  ENV_SPRITE_MANIFEST,
  ITEM_ICON_MANIFEST,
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

  it('falls back gracefully to null before images finish loading (non-browser/loading safe)', async () => {
    const atlas = new SpriteAtlas();
    await atlas.preloadAll();

    expect(atlas.getEnemySprite('bandit')).toBeNull();
    expect(atlas.getWeaponSprite('sword')).toBeNull();
    expect(atlas.getItemIconUrl('unknown_archetype')).toBeNull();
    expect(atlas.getCompanionIconUrl('unknown_companion')).toBeNull();
  });
});
