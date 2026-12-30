import { describe, expect, it, vi } from 'vitest';
import { BIOMES, BIOMES_BY_ID } from '../../data/biomes';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
  type BiomeId,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import * as bossDramaModule from '../combat/bossDramaRenderer';
import { BIOME_ROAD_PROFILES } from '../combat/constants';
import {
  advanceRoadAdvance,
  createRoadAdvanceState,
  syncRoadAdvanceOnFrame,
} from '../combat/elementalVfxRenderer';
import * as enemyModule from '../combat/enemyRenderer';
import * as roadModule from '../combat/roadRenderer';
import {
  drawRoad,
  drawSkyAndHorizon,
  getBiomeRoadProfile,
} from '../combat/roadRenderer';
import * as telegraphModule from '../combat/telegraphRenderer';

const ALL_BIOME_IDS: readonly BiomeId[] = [
  'twilight_road',
  'blighted_mire',
  'ashen_wastes',
  'frostspire_keep',
  'iron_citadel',
];

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  expect(clean).toMatch(/^[0-9a-fA-F]{6}$/);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function computeRelativeLuminance(hex: string): number {
  const [r8, g8, b8] = parseHexRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
}

function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = computeRelativeLuminance(hexA);
  const l2 = computeRelativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function createRoadSpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let linearGradientCalls = 0;
  let radialGradientCalls = 0;
  let imageDataCalls = 0;
  const strokeRecords: Array<{ color: string; xs: number[] }> = [];
  const traceOps: string[] = [];
  let activePathXs: number[] = [];

  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    imageSmoothingEnabled: false,
    save: () => {},
    restore: () => {},
    setTransform: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    beginPath: () => {
      activePathXs = [];
    },
    closePath: () => {},
    moveTo: (x: number, y: number) => {
      activePathXs.push(x);
      traceOps.push(`M:${x},${y}`);
    },
    lineTo: (x: number, y: number) => {
      activePathXs.push(x);
      traceOps.push(`L:${x},${y}`);
    },
    quadraticCurveTo: (_cx: number, _cy: number, x: number, y: number) => {
      activePathXs.push(x);
      traceOps.push(`Q:${x},${y}`);
    },
    arc: (x: number, y: number, r: number) => {
      activePathXs.push(x);
      traceOps.push(`A:${x},${y},${r}`);
    },
    ellipse: () => {},
    roundRect: () => {},
    rect: () => {},
    clip: () => {},
    fill: () => {
      drawCalls += 1;
      traceOps.push(`F:${String(ctx.fillStyle)}`);
    },
    stroke: () => {
      drawCalls += 1;
      strokeRecords.push({ color: String(ctx.strokeStyle), xs: [...activePathXs] });
      traceOps.push(`S:${String(ctx.strokeStyle)}:${ctx.globalAlpha.toFixed(3)}`);
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      drawCalls += 1;
      traceOps.push(`FR:${String(ctx.fillStyle)}:${x},${y},${w},${h}`);
    },
    strokeRect: () => {
      drawCalls += 1;
    },
    clearRect: () => {},
    fillText: () => {
      drawCalls += 1;
    },
    strokeText: () => {
      drawCalls += 1;
    },
    measureText: (text: string) => ({ width: text.length * 7 }),
    drawImage: () => {
      drawCalls += 1;
    },
    getImageData: () => {
      imageDataCalls += 1;
      return null;
    },
    createLinearGradient: () => {
      linearGradientCalls += 1;
      return { addColorStop: () => {} };
    },
    createRadialGradient: () => {
      radialGradientCalls += 1;
      return { addColorStop: () => {} };
    },
  };

  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => 0,
    set: () => {
      shadowBlurTouched = true;
    },
  });

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    getDrawCalls: () => drawCalls,
    wasShadowBlurTouched: () => shadowBlurTouched,
    getLinearGradientCalls: () => linearGradientCalls,
    getRadialGradientCalls: () => radialGradientCalls,
    getImageDataCalls: () => imageDataCalls,
    strokeRecords,
    traceOps,
    reset: () => {
      drawCalls = 0;
      linearGradientCalls = 0;
      radialGradientCalls = 0;
      imageDataCalls = 0;
      strokeRecords.length = 0;
      traceOps.length = 0;
    },
  };
}

describe('Biome-Specific Road Surface Textures & Curb Detail', () => {
  it('resolves 5 distinct BiomeRoadProfile configs across all biomes with a safe twilight_road fallback', () => {
    expect(BIOMES).toHaveLength(5);
    const seenStyles = new Set<string>();
    const seenCoursePrimary = new Set<string>();
    const seenCurbHighlights = new Set<string>();

    for (const biomeId of ALL_BIOME_IDS) {
      const profile = getBiomeRoadProfile(biomeId);
      expect(profile).toBe(BIOME_ROAD_PROFILES[biomeId]);
      expect(profile.biomeId).toBe(biomeId);
      seenStyles.add(profile.surfaceStyle);
      seenCoursePrimary.add(profile.courseColors[0]);
      seenCurbHighlights.add(profile.curbHighlightColor);

      // Validate all hex palette tokens
      for (const hex of [
        ...profile.vergeGroundBands,
        ...profile.courseColors,
        profile.centerCorridorColor,
        profile.seamColor,
        profile.bevelHighlightColor,
        profile.curbBaseColor,
        profile.curbHighlightColor,
        profile.curbSecondaryColor,
        ...profile.horizonFogBands,
      ]) {
        expect(hex).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }

    expect(seenStyles.size).toBe(5);
    expect(seenCoursePrimary.size).toBe(5);
    expect(seenCurbHighlights.size).toBe(5);
    expect(getBiomeRoadProfile(undefined)).toBe(BIOME_ROAD_PROFILES.twilight_road);
    expect(getBiomeRoadProfile('unknown_road' as BiomeId)).toBe(BIOME_ROAD_PROFILES.twilight_road);
  });

  it('executes drawRoad across all 5 biomes, enraged mode, roadAdvance surge, and reducedMotion with 0 shadowBlur and 0 gradients', () => {
    const spy = createRoadSpyContext();
    const roadAdv = createRoadAdvanceState();
    const loadout = computePlayerLoadout(createEmptyGrid());
    const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
    syncRoadAdvanceOnFrame(roadAdv, combat);
    combat.enemy = { ...combat.enemy!, instanceId: 'bandit_2' };
    expect(syncRoadAdvanceOnFrame(roadAdv, combat)).toBe(true);
    advanceRoadAdvance(roadAdv, 0.08, false);
    expect(roadAdv.extraScrollDistance).toBeGreaterThan(0);

    for (const biomeId of ALL_BIOME_IDS) {
      const palette = BIOMES_BY_ID[biomeId].palette;
      for (const isEnraged of [false, true]) {
        for (const reducedMotion of [false, true]) {
          spy.reset();
          drawSkyAndHorizon(
            spy.ctx,
            640,
            640,
            palette,
            biomeId,
            1.4 + roadAdv.extraScrollDistance,
            2.5,
            reducedMotion,
          );
          drawRoad(
            spy.ctx,
            640,
            640,
            1.4 + roadAdv.extraScrollDistance,
            palette,
            biomeId,
            isEnraged,
            reducedMotion,
            1.25,
          );
          expect(spy.getDrawCalls()).toBeGreaterThan(30);
          expect(spy.wasShadowBlurTouched()).toBe(false);
          expect(spy.getLinearGradientCalls()).toBe(0);
          expect(spy.getRadialGradientCalls()).toBe(0);
          expect(spy.getImageDataCalls()).toBe(0);
        }
      }
    }
  });

  it('freezes road scroll progression and magma/frost flickers identically under reducedMotion: true', () => {
    for (const biomeId of ['ashen_wastes', 'frostspire_keep'] as const) {
      const palette = BIOMES_BY_ID[biomeId].palette;
      const runA = createRoadSpyContext();
      const runB = createRoadSpyContext();

      drawRoad(runA.ctx, 640, 640, 0.25, palette, biomeId, false, true, 0.2);
      drawRoad(runB.ctx, 640, 640, 4.85, palette, biomeId, false, true, 9.7);

      expect(runA.traceOps).toEqual(runB.traceOps);
    }
  });

  it('preserves high-contrast dark center corridors across all 5 biomes and keeps Ashen Wastes magma veins strictly on outer curbs', () => {
    for (const biomeId of ALL_BIOME_IDS) {
      const profile = getBiomeRoadProfile(biomeId);
      const centerLum = computeRelativeLuminance(profile.centerCorridorColor);
      const courseLum0 = computeRelativeLuminance(profile.courseColors[0]);
      const courseLum1 = computeRelativeLuminance(profile.courseColors[1]);

      // Deep dark center corridor & roadbed (< 0.025 relative luminance)
      expect(centerLum).toBeLessThan(0.015);
      expect(courseLum0).toBeLessThan(0.025);
      expect(courseLum1).toBeLessThan(0.025);

      // >= 14:1 contrast against white-gold 0.28s reticle (#ffe793) and Chill ice ridge (#e0f2fe)
      expect(computeContrastRatio('#ffe793', profile.centerCorridorColor)).toBeGreaterThan(14);
      expect(computeContrastRatio('#e0f2fe', profile.centerCorridorColor)).toBeGreaterThan(14);
    }

    // Ashen Wastes magma ember veins (#ea580c / #b45309) must never cross the central 55% lane
    const spy = createRoadSpyContext();
    drawRoad(
      spy.ctx,
      640,
      640,
      0.6,
      BIOMES_BY_ID.ashen_wastes.palette,
      'ashen_wastes',
      false,
      false,
      1.0,
    );
    const cx = 320;
    const emberStrokes = spy.strokeRecords.filter(
      (s) => s.color.toLowerCase() === '#ea580c' || s.color.toLowerCase() === '#b45309',
    );
    expect(emberStrokes.length).toBeGreaterThan(0);
    for (const rec of emberStrokes) {
      for (const x of rec.xs) {
        // Even near horizon topHalfW (~35px), outer curb stays >= 34px from center
        expect(Math.abs(x - cx)).toBeGreaterThan(33);
      }
    }
  });

  it('draws perspective road strictly behind Boss/Champion ground sigils, enemy sprites, and telegraph reticles', () => {
    const order: string[] = [];
    const origDrawRoad = roadModule.drawPerspectiveRoad;
    const roadSpy = vi
      .spyOn(roadModule, 'drawPerspectiveRoad')
      .mockImplementation((...args) => {
        order.push('road');
        return origDrawRoad(...args);
      });
    const behindDramaSpy = vi
      .spyOn(bossDramaModule, 'drawBehindEnemyDrama')
      .mockImplementation(() => {
        order.push('behindDrama');
      });
    const enemySpy = vi.spyOn(enemyModule, 'drawEnemy').mockImplementation(() => {
      order.push('enemy');
    });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation(() => {
        order.push('telegraph');
      });

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };
    try {
      const spy = createRoadSpyContext();
      const fakeCanvas = {
        clientWidth: 640,
        clientHeight: 640,
        width: 640,
        height: 640,
        getContext: () => spy.ctx,
      } as unknown as HTMLCanvasElement;

      const loadout = computePlayerLoadout(createEmptyGrid());
      const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
      combat.enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph',
        phaseElapsedSec: 0.3,
        phaseDurationSec: 0.7,
      };

      const renderer = new CombatCanvasRenderer();
      renderer.render(fakeCanvas, combat, false, BIOMES_BY_ID.iron_citadel.palette, {
        biomeId: 'iron_citadel',
      });

      expect(order).toEqual(['road', 'behindDrama', 'enemy', 'telegraph']);
      expect(spy.wasShadowBlurTouched()).toBe(false);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      roadSpy.mockRestore();
      behindDramaSpy.mockRestore();
      enemySpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
