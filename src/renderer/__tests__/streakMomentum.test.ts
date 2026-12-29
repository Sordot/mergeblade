import { describe, expect, it, vi } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import { STREAK_MOMENTUM_TUNING } from '../combat/constants';
import * as streakModule from '../combat/streakMomentum';
import * as telegraphModule from '../combat/telegraphRenderer';
import {
  advanceStreakMomentum,
  createStreakMomentumState,
  drawStreakMomentumFrame,
  resolveStreakMomentumTier,
  syncStreakMomentum,
} from '../combat/streakMomentum';

function createMomentumSpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let gradientCalls = 0;
  const pointCoords: Array<{ x: number; y: number }> = [];
  const fillRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const alphas: number[] = [];
  let currentAlpha = 1;

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    imageSmoothingEnabled: false,
    get globalAlpha() {
      return currentAlpha;
    },
    set globalAlpha(v: number) {
      currentAlpha = v;
    },
    save: () => {},
    restore: () => {},
    setTransform: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => {
      pointCoords.push({ x, y });
    },
    lineTo: (x: number, y: number) => {
      pointCoords.push({ x, y });
    },
    quadraticCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    roundRect: () => {},
    rect: () => {},
    clip: () => {},
    fill: () => {
      drawCalls += 1;
      alphas.push(currentAlpha);
    },
    stroke: () => {
      drawCalls += 1;
      alphas.push(currentAlpha);
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      drawCalls += 1;
      fillRects.push({ x, y, w, h });
      alphas.push(currentAlpha);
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
    createLinearGradient: () => {
      gradientCalls += 1;
      return { addColorStop: () => {} };
    },
    createRadialGradient: () => {
      gradientCalls += 1;
      return { addColorStop: () => {} };
    },
  } as unknown as CanvasRenderingContext2D;

  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => 0,
    set: () => {
      shadowBlurTouched = true;
    },
  });

  return {
    ctx,
    getDrawCalls: () => drawCalls,
    wasShadowBlurTouched: () => shadowBlurTouched,
    getGradientCalls: () => gradientCalls,
    pointCoords,
    fillRects,
    alphas,
  };
}

describe('Defense Streak Momentum Escalation (3x STREAK & 5x UNTOUCHABLE)', () => {
  it('resolves tiers cleanly (0 for 0..2, 1 for 3..4, 2 for 5+) and triggers 280ms cool-down strictly when dropping from >= 3 to 0', () => {
    expect(resolveStreakMomentumTier(0)).toBe(0);
    expect(resolveStreakMomentumTier(1)).toBe(0);
    expect(resolveStreakMomentumTier(2)).toBe(0);
    expect(resolveStreakMomentumTier(3)).toBe(1);
    expect(resolveStreakMomentumTier(4)).toBe(1);
    expect(resolveStreakMomentumTier(5)).toBe(2);
    expect(resolveStreakMomentumTier(9)).toBe(2);

    const state = createStreakMomentumState();

    // Dropping from 2 -> 0 must NOT trigger break cool-down
    expect(syncStreakMomentum(state, 2)).toEqual({ brokeHighStreak: false, enteredTier: 0 });
    expect(syncStreakMomentum(state, 0)).toEqual({ brokeHighStreak: false, enteredTier: 0 });
    expect(state.breakFadeRemainingSec).toBe(0);

    // Entering 3x -> Tier 1
    expect(syncStreakMomentum(state, 3)).toEqual({ brokeHighStreak: false, enteredTier: 1 });
    expect(state.activeTier).toBe(1);
    expect(state.peakTier).toBe(1);

    // Entering 5x -> Tier 2
    expect(syncStreakMomentum(state, 5)).toEqual({ brokeHighStreak: false, enteredTier: 2 });
    expect(state.activeTier).toBe(2);
    expect(state.peakTier).toBe(2);

    // Dropping from 5 -> 0 triggers 280ms cool-down
    expect(syncStreakMomentum(state, 0)).toEqual({ brokeHighStreak: true, enteredTier: 0 });
    expect(state.activeTier).toBe(0);
    expect(state.breakFadeRemainingSec).toBeCloseTo(
      STREAK_MOMENTUM_TUNING.breakFadeDurationSec,
      5,
    );
    expect(state.peakTier).toBe(2);

    // Advancing past 280ms extinguishes cleanly back to rest
    advanceStreakMomentum(state, 0.3, false);
    expect(state.breakFadeRemainingSec).toBe(0);
    expect(state.peakTier).toBe(0);
    expect(state.visualIntensity).toBe(0);
  });

  it('emits 0 draw calls at Tier 0 idle and keeps all Tier 1 / Tier 2 corner geometry strictly inside outer <= 12% viewport margins', () => {
    // 1. Tier 0 idle -> zero draw calls
    const idleState = createStreakMomentumState();
    const idleSpy = createMomentumSpyContext();
    drawStreakMomentumFrame(idleSpy.ctx, 1280, 720, idleState, 1.0, false);
    expect(idleSpy.getDrawCalls()).toBe(0);

    // 2. Tier 1 & Tier 2 across desktop (1280x720) and mobile portrait (390x844)
    const viewports: Array<[number, number]> = [
      [1280, 720],
      [390, 844],
    ];

    for (const [w, h] of viewports) {
      const marginX = w * STREAK_MOMENTUM_TUNING.maxOuterEdgeFrac;
      const marginY = h * STREAK_MOMENTUM_TUNING.maxOuterEdgeFrac;

      for (const streak of [3, 5]) {
        const st = createStreakMomentumState();
        syncStreakMomentum(st, streak);
        st.visualIntensity = 1;

        const spy = createMomentumSpyContext();
        drawStreakMomentumFrame(spy.ctx, w, h, st, 1.25, false);

        expect(spy.getDrawCalls()).toBeGreaterThan(0);
        expect(spy.wasShadowBlurTouched()).toBe(false);
        expect(spy.getGradientCalls()).toBe(0);

        // Every corner bracket / diamond vertex must reside strictly inside outer <= 12% X AND Y margins
        for (const pt of spy.pointCoords) {
          const inOuterX = pt.x <= marginX + 0.5 || pt.x >= w - marginX - 0.5;
          const inOuterY = pt.y <= marginY + 0.5 || pt.y >= h - marginY - 0.5;
          expect(
            inOuterX && inOuterY,
            `Corner point (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) intruded into center corridor on ${w}x${h}`,
          ).toBe(true);
        }

        // Every outer edge bar fillRect must stay strictly outside the central 76% rectangle
        for (const rect of spy.fillRects) {
          const isLeftEdge = rect.x + rect.w <= marginX;
          const isRightEdge = rect.x >= w - marginX;
          const isTopEdge = rect.y + rect.h <= marginY;
          const isBottomEdge = rect.y >= h - marginY;
          expect(isLeftEdge || isRightEdge || isTopEdge || isBottomEdge).toBe(true);
        }
      }
    }
  });

  it('disables breathing oscillation and edge mote spawning under reducedMotion: true with 0 shadowBlur or gradient calls', () => {
    const state = createStreakMomentumState();
    syncStreakMomentum(state, 5);

    // Under reducedMotion, advanceStreakMomentum never emits edge motes
    for (let i = 0; i < 10; i++) {
      expect(advanceStreakMomentum(state, 0.2, true)).toBe(false);
    }
    expect(state.visualIntensity).toBe(1);

    // Static alpha across different clock timestamps
    const spyA = createMomentumSpyContext();
    const spyB = createMomentumSpyContext();
    drawStreakMomentumFrame(spyA.ctx, 420, 640, state, 0.1, true);
    drawStreakMomentumFrame(spyB.ctx, 420, 640, state, 1.8, true);

    expect(spyA.alphas).toEqual(spyB.alphas);
    expect(spyA.wasShadowBlurTouched()).toBe(false);
    expect(spyA.getGradientCalls()).toBe(0);

    // Break cool-down also draws cleanly with zero shadowBlur/gradients
    syncStreakMomentum(state, 0);
    const coolSpy = createMomentumSpyContext();
    drawStreakMomentumFrame(coolSpy.ctx, 420, 640, state, 2.0, true);
    expect(coolSpy.getDrawCalls()).toBeGreaterThan(0);
    expect(coolSpy.wasShadowBlurTouched()).toBe(false);
    expect(coolSpy.getGradientCalls()).toBe(0);
  });

  it('draws streak momentum framing strictly BEFORE drawTelegraphOverlay during active telegraphs', () => {
    const callOrder: string[] = [];
    const streakSpy = vi
      .spyOn(streakModule, 'drawStreakMomentumFrame')
      .mockImplementation((...args) => {
        callOrder.push('streakMomentumFrame');
        return args.length as unknown as void;
      });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation((...args) => {
        callOrder.push('telegraphOverlay');
        return args.length as unknown as void;
      });

    try {
      const loadout = computePlayerLoadout(createEmptyGrid());
      const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
      combat.player.defenseStreak = 5;
      combat.enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph',
        phaseElapsedSec: 0.4,
      };

      const spyCtx = createMomentumSpyContext();
      const fakeCanvas = {
        clientWidth: 420,
        clientHeight: 640,
        width: 420,
        height: 640,
        getContext: () => spyCtx.ctx,
      } as unknown as HTMLCanvasElement;

      const prevWindow = (globalThis as { window?: unknown }).window;
      (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };
      try {
        const renderer = new CombatCanvasRenderer();
        renderer.render(fakeCanvas, combat, false, undefined, {
          biomeId: 'twilight_road',
          reducedMotion: false,
        });
      } finally {
        (globalThis as { window?: unknown }).window = prevWindow;
      }

      expect(callOrder).toEqual(['streakMomentumFrame', 'telegraphOverlay']);
      expect(spyCtx.wasShadowBlurTouched()).toBe(false);
    } finally {
      streakSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
