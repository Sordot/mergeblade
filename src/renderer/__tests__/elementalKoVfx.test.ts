import { describe, expect, it, vi } from 'vitest';
import { spriteAtlas, type EnemySpriteAsset } from '../../assets/sprites';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import { ELEMENTAL_KO_TUNING, getEnemyScreenAnchor } from '../combat/constants';
import * as elemModule from '../combat/elementalVfxRenderer';
import {
  advanceKoDissolve,
  advanceRoadAdvance,
  captureKoDissolveSnapshot,
  createKoDissolveState,
  createRoadAdvanceState,
  drawKoDissolveGhost,
  drawRoadAdvanceSpeedLines,
  getEnemyEntranceStrideTransform,
  getRoadAdvanceScrollMultiplier,
  resolveEnemyKoTier,
  syncRoadAdvanceOnFrame,
} from '../combat/elementalVfxRenderer';
import { drawEnemy } from '../combat/enemyRenderer';
import * as telegraphModule from '../combat/telegraphRenderer';
import type { EnemyGhostHpState, RenderedEnemyBounds } from '../combat/types';

function createSpyCanvasContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let gradientCalls = 0;
  let imageDataCalls = 0;
  const lineSegmentsX: Array<[number, number]> = [];
  const drawnTexts: string[] = [];
  const drawImageSlices: Array<{ sy: number; sh: number; dx: number; dy: number }> = [];
  let lastMoveX = 0;

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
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
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number) => {
      lastMoveX = x;
    },
    lineTo: (x: number) => {
      lineSegmentsX.push([lastMoveX, x]);
      lastMoveX = x;
    },
    quadraticCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    roundRect: () => {},
    rect: () => {},
    clip: () => {},
    fill: () => {
      drawCalls += 1;
    },
    stroke: () => {
      drawCalls += 1;
    },
    fillRect: () => {
      drawCalls += 1;
    },
    strokeRect: () => {
      drawCalls += 1;
    },
    clearRect: () => {},
    fillText: (text: string) => {
      drawCalls += 1;
      drawnTexts.push(text);
    },
    strokeText: () => {
      drawCalls += 1;
    },
    measureText: (text: string) => ({ width: text.length * 7 }),
    drawImage: (...args: unknown[]) => {
      drawCalls += 1;
      if (args.length >= 9) {
        drawImageSlices.push({
          sy: Number(args[2]),
          sh: Number(args[4]),
          dx: Number(args[5]),
          dy: Number(args[6]),
        });
      }
    },
    getImageData: () => {
      imageDataCalls += 1;
      return null;
    },
    createLinearGradient: () => {
      gradientCalls += 1;
      return { addColorStop: () => {} };
    },
    createRadialGradient: () => {
      gradientCalls += 1;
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
    getGradientCalls: () => gradientCalls,
    getImageDataCalls: () => imageDataCalls,
    lineSegmentsX,
    drawnTexts,
    drawImageSlices,
    resetTelemetry: () => {
      drawCalls = 0;
      gradientCalls = 0;
      imageDataCalls = 0;
      lineSegmentsX.length = 0;
      drawnTexts.length = 0;
      drawImageSlices.length = 0;
    },
  };
}

function makeEnemyCombatState() {
  const loadout = computePlayerLoadout(createEmptyGrid());
  const companions = createCompanionSystem([]);
  return createCombatState(loadout, companions, 1, ALL_ENEMIES);
}

describe('Clean Status Pills (Zero On-Sprite Elemental Clutter), Obsidian KO Dissolve & Road-Advance Transitions', () => {
  it('communicates elemental statuses solely via compact pills beneath the Enemy HP bar with zero on-sprite elemental VFX', () => {
    const state = makeEnemyCombatState();
    const enemy = state.enemy!;
    enemy.distance = 0;
    enemy.statuses = {
      burnStacks: 2,
      burnTickAccumSec: 0,
      burnRemainingSec: 3,
      chillRemainingSec: 3,
      bleedStacks: 3,
      bleedTickAccumSec: 0,
      bleedRemainingSec: 4,
      shockStacks: 2,
      shockRemainingSec: 3,
    };

    const harness = createSpyCanvasContext();
    const ghostHp: EnemyGhostHpState = {
      enemyId: null,
      ghostHpRatio: 1,
      lastHpRatio: 1,
      holdSec: 0,
    };
    drawEnemy(harness.ctx, 640, 640, {
      enemy,
      bobClock: 1.0,
      enemyFlashRemainingSec: 0,
      enemyHitAnimRemainingSec: 0,
      enemyRecoilRemainingSec: 0,
      enemyStrikeAnimRemainingSec: 0,
      enemyStaggerAnimRemainingSec: 0,
      blockWindowBonusSec: 0,
      ghostHp,
      isPunishActive: false,
      punishMultiplier: 1.5,
      reducedMotion: false,
      highContrast: false,
    });

    expect(harness.drawnTexts).toContain('🩸 ×3');
    expect(harness.drawnTexts).toContain('🔥2');
    expect(harness.drawnTexts).toContain('❄️');
    expect(harness.drawnTexts).toContain('⚡2');
    expect('drawOnSpriteElementalVfx' in elemModule).toBe(false);
    expect(harness.wasShadowBlurTouched()).toBe(false);
  });

  it('slices KO dissolve into 8 integer bands for standard mobs and 10 bands for Champions/Bosses without OffscreenCanvas or getImageData', () => {
    const ko = createKoDissolveState();
    const harness = createSpyCanvasContext();

    const fakeSprite: EnemySpriteAsset = {
      archetype: 'bandit',
      image: {} as HTMLImageElement,
      frameWidth: 64,
      frameHeight: 64,
      frames: Array.from({ length: 17 }, (_, idx) => ({
        x: idx * 64,
        y: 0,
        w: 64,
        h: 64,
        durationMs: 100,
      })),
      tags: {
        idle: { from: 0, to: 1, direction: 'forward' },
        approach: { from: 2, to: 3, direction: 'forward' },
        telegraph: { from: 4, to: 6, direction: 'forward' },
        strike: { from: 7, to: 8, direction: 'forward' },
        stagger: { from: 9, to: 9, direction: 'forward' },
        hit: { from: 10, to: 10, direction: 'forward' },
        death: { from: 11, to: 11, direction: 'forward' },
        telegraph_alt: { from: 12, to: 14, direction: 'forward' },
        strike_alt: { from: 15, to: 16, direction: 'forward' },
        telegraph_sig: { from: 12, to: 14, direction: 'forward' },
        strike_sig: { from: 15, to: 16, direction: 'forward' },
      },
    };
    const spriteSpy = vi
      .spyOn(spriteAtlas, 'getEnemySprite')
      .mockReturnValue(fakeSprite);

    try {
      expect(resolveEnemyKoTier('bandit', 'Road Bandit')).toBe('standard');
      captureKoDissolveSnapshot(ko, {
        archetype: 'bandit',
        tier: 'standard',
        frameIndex: 11,
        x: 242,
        y: 294,
        size: 156,
        footY: 440,
        scale: 1,
        viewportW: 640,
        viewportH: 640,
        hasLiveSnapshot: true,
        reducedMotion: false,
      });
      expect(ko.active).toBe(true);
      expect(ko.sliceCount).toBe(8);

      advanceKoDissolve(ko, 0.12);
      drawKoDissolveGhost(harness.ctx, ko, false);
      expect(harness.drawImageSlices).toHaveLength(8);
      const totalStdSourceH = harness.drawImageSlices.reduce((acc, s) => acc + s.sh, 0);
      expect(totalStdSourceH).toBe(64);
      for (const s of harness.drawImageSlices) {
        expect(Number.isInteger(s.sy)).toBe(true);
        expect(Number.isInteger(s.sh)).toBe(true);
      }
      expect(harness.drawImageSlices[0].dx).toBeLessThan(242);
      expect(harness.drawImageSlices[1].dx).toBeGreaterThan(242);

      harness.resetTelemetry();
      expect(resolveEnemyKoTier('warlord_boss', 'Iron Warlord')).toBe('boss');
      expect(resolveEnemyKoTier('brute', 'Champion Iron Brute', false, true)).toBe('champion');
      captureKoDissolveSnapshot(ko, {
        archetype: 'warlord_boss',
        tier: 'boss',
        frameIndex: 11,
        x: 229,
        y: 268,
        size: 182,
        footY: 440,
        scale: 1,
        viewportW: 640,
        viewportH: 640,
        hasLiveSnapshot: true,
        reducedMotion: false,
      });
      expect(ko.sliceCount).toBe(10);
      advanceKoDissolve(ko, 0.11);
      drawKoDissolveGhost(harness.ctx, ko, false);
      expect(harness.drawImageSlices).toHaveLength(10);
      expect(harness.drawImageSlices.reduce((acc, s) => acc + s.sh, 0)).toBe(64);

      harness.resetTelemetry();
      captureKoDissolveSnapshot(ko, {
        archetype: 'bandit',
        tier: 'standard',
        frameIndex: 11,
        x: 242,
        y: 294,
        size: 156,
        footY: 440,
        scale: 1,
        viewportW: 640,
        viewportH: 640,
        hasLiveSnapshot: true,
        reducedMotion: true,
      });
      expect(ko.durationSec).toBeCloseTo(ELEMENTAL_KO_TUNING.koReducedDurationSec);
      advanceKoDissolve(ko, 0.1);
      drawKoDissolveGhost(harness.ctx, ko, true);
      expect(harness.drawImageSlices).toHaveLength(1);
      expect(harness.drawImageSlices[0].dx).toBe(242);

      advanceKoDissolve(ko, 0.2);
      expect(ko.active).toBe(false);
      expect(harness.wasShadowBlurTouched()).toBe(false);
      expect(harness.getImageDataCalls()).toBe(0);
    } finally {
      spriteSpy.mockRestore();
    }
  });

  it('pulses road-advance surge (2.4x -> 1.0x), keeps speed-lines in outer 10% margins, syncs stride outBounds, and defers stride bounce on Road Bosses', () => {
    const road = createRoadAdvanceState();
    const state = makeEnemyCombatState();

    expect(syncRoadAdvanceOnFrame(road, state)).toBe(false);
    expect(road.surgeActive).toBe(false);

    state.enemy = {
      ...state.enemy!,
      instanceId: 'boar_2',
      archetype: 'boar',
      isBoss: false,
    };
    expect(syncRoadAdvanceOnFrame(road, state)).toBe(true);
    expect(road.surgeActive).toBe(true);
    expect(road.strideActive).toBe(true);
    expect(getRoadAdvanceScrollMultiplier(road, false)).toBeCloseTo(2.4, 2);
    expect(getRoadAdvanceScrollMultiplier(road, true)).toBe(1.0);

    const harness = createSpyCanvasContext();
    advanceRoadAdvance(road, 0.06, false);
    drawRoadAdvanceSpeedLines(harness.ctx, 640, 640, road, false);
    expect(harness.lineSegmentsX.length).toBe(6);
    for (const [x0, x1] of harness.lineSegmentsX) {
      const inLeftMargin = x0 <= 64.01 && x1 <= 64.01;
      const inRightMargin = x0 >= 575.99 && x1 >= 575.99;
      expect(inLeftMargin || inRightMargin).toBe(true);
    }

    harness.resetTelemetry();
    drawRoadAdvanceSpeedLines(harness.ctx, 640, 640, road, true);
    expect(harness.getDrawCalls()).toBe(0);

    const stride = getEnemyEntranceStrideTransform(road, false, 640, false);
    expect(stride.scaleMult).toBeGreaterThanOrEqual(0.76);
    expect(stride.scaleMult).toBeLessThan(1.0);
    const outBounds: RenderedEnemyBounds = {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      centerX: 0,
      scale: 1,
      hudBottomY: 0,
      hpBarTopY: 0,
      valid: false,
    };
    const ghostHp: EnemyGhostHpState = { enemyId: null, ghostHpRatio: 1, lastHpRatio: 1, holdSec: 0 };
    state.enemy.distance = 0;
    drawEnemy(harness.ctx, 640, 640, {
      enemy: state.enemy,
      bobClock: 0,
      enemyFlashRemainingSec: 0,
      enemyHitAnimRemainingSec: 0,
      enemyRecoilRemainingSec: 0,
      enemyStrikeAnimRemainingSec: 0,
      enemyStaggerAnimRemainingSec: 0,
      entranceStrideScaleMult: stride.scaleMult,
      entranceStrideDepthOffsetY: stride.depthOffsetY,
      entranceStrideAlpha: stride.alpha,
      blockWindowBonusSec: 0,
      ghostHp,
      isPunishActive: false,
      punishMultiplier: 1.5,
      reducedMotion: false,
      highContrast: false,
      outBounds,
    });
    const baseAnchor = getEnemyScreenAnchor(640, 640, 0);
    expect(outBounds.valid).toBe(true);
    expect(outBounds.scale).toBeCloseTo(baseAnchor.scale * stride.scaleMult, 4);

    advanceRoadAdvance(road, 0.4, false);
    expect(road.surgeActive).toBe(false);
    expect(road.strideActive).toBe(false);
    expect(getRoadAdvanceScrollMultiplier(road, false)).toBe(1.0);

    state.enemy = {
      ...state.enemy,
      instanceId: 'warlord_boss_3',
      archetype: 'warlord_boss',
      isBoss: true,
    };
    expect(syncRoadAdvanceOnFrame(road, state)).toBe(true);
    expect(road.surgeActive).toBe(true);
    expect(road.strideActive).toBe(false);
    expect(getEnemyEntranceStrideTransform(road, true, 640, false).scaleMult).toBe(1);
  });

  it('draws KO dissolve and road speed-lines strictly BEFORE drawTelegraphOverlay in CombatCanvasRenderer', () => {
    const state = makeEnemyCombatState();
    const enemy = state.enemy!;
    enemy.distance = 0;
    enemy.phase = 'telegraph';
    enemy.phaseElapsedSec = 0.25;
    enemy.phaseDurationSec = 0.7;

    const callOrder: string[] = [];
    const koSpy = vi
      .spyOn(elemModule, 'drawKoDissolveGhost')
      .mockImplementation(() => {
        callOrder.push('ko_dissolve');
      });
    const speedSpy = vi
      .spyOn(elemModule, 'drawRoadAdvanceSpeedLines')
      .mockImplementation(() => {
        callOrder.push('road_speed_lines');
      });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation(() => {
        callOrder.push('telegraph');
      });

    try {
      const harness = createSpyCanvasContext();
      const prevWin = (globalThis as { window?: unknown }).window;
      (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };
      try {
        const fakeCanvas = {
          clientWidth: 640,
          clientHeight: 640,
          width: 640,
          height: 640,
          getContext: () => harness.ctx,
        } as unknown as HTMLCanvasElement;

        const renderer = new CombatCanvasRenderer();
        renderer.ingestEvents([
          {
            type: 'enemy_defeated',
            enemyInstanceId: 'bandit_0',
            enemyName: 'Road Bandit',
            archetype: 'bandit',
          },
        ]);
        renderer.render(fakeCanvas, state, false, undefined, { reducedMotion: false });
      } finally {
        (globalThis as { window?: unknown }).window = prevWin;
      }

      const telegraphIdx = callOrder.indexOf('telegraph');
      expect(telegraphIdx).toBeGreaterThan(0);
      expect(callOrder.indexOf('road_speed_lines')).toBeGreaterThanOrEqual(0);
      expect(callOrder.indexOf('road_speed_lines')).toBeLessThan(telegraphIdx);
      expect(callOrder.indexOf('ko_dissolve')).toBeGreaterThanOrEqual(0);
      expect(callOrder.indexOf('ko_dissolve')).toBeLessThan(telegraphIdx);
    } finally {
      koSpy.mockRestore();
      speedSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
