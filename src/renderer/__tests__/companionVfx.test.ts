import { describe, expect, it, vi } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import * as companionVfxModule from '../combat/companionVfxRenderer';
import {
  MAX_COMPANION_CASTS,
  advanceCompanionCasts,
  createCompanionCastPool,
  drawCompanionCasts,
  resolveCompanionLaunchOrigin,
  spawnCompanionCast,
} from '../combat/companionVfxRenderer';
import { createHitParticlePool } from '../combat/particles';
import * as telegraphModule from '../combat/telegraphRenderer';

function createCompanionSpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let linearGradientCalls = 0;
  let radialGradientCalls = 0;
  const sampledYs: number[] = [];
  let translateY = 0;

  const recordY = (localY: number) => {
    sampledYs.push(translateY + localY);
  };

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
    restore: () => {
      translateY = 0;
    },
    setTransform: () => {},
    translate: (_x: number, y: number) => {
      translateY = y;
    },
    rotate: () => {},
    scale: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: (_x: number, y: number) => {
      recordY(y);
    },
    lineTo: (_x: number, y: number) => {
      recordY(y);
    },
    quadraticCurveTo: (_cx: number, cy: number, _x: number, y: number) => {
      recordY(cy);
      recordY(y);
    },
    arc: (_x: number, y: number) => {
      recordY(y);
    },
    ellipse: (_x: number, y: number) => {
      recordY(y);
    },
    roundRect: (_x: number, y: number, _w: number, h: number) => {
      recordY(y);
      recordY(y + h);
    },
    rect: (_x: number, y: number, _w: number, h: number) => {
      recordY(y);
      recordY(y + h);
    },
    clip: () => {},
    fill: () => {
      drawCalls += 1;
    },
    stroke: () => {
      drawCalls += 1;
    },
    fillRect: (_x: number, y: number, _w: number, h: number) => {
      drawCalls += 1;
      recordY(y);
      recordY(y + h);
    },
    strokeRect: (_x: number, y: number, _w: number, h: number) => {
      drawCalls += 1;
      recordY(y);
      recordY(y + h);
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
    sampledYs,
    reset: () => {
      drawCalls = 0;
      linearGradientCalls = 0;
      radialGradientCalls = 0;
      sampledYs.length = 0;
      translateY = 0;
    },
  };
}

describe('Companions Firing Into the Battlefield (Canvas Casts, Pool & Layering)', () => {
  it('centers launch origins symmetrically for 1, 2, and 3 slotted companions across desktop and portrait viewports without DOM calls', () => {
    for (const [w, h] of [
      [1280, 720],
      [390, 844],
    ] as const) {
      // 1 companion -> centered strictly at w * 0.5, y = h * 0.89
      const single = resolveCompanionLaunchOrigin(w, h, 0, 1, { x: 0, y: 0 });
      expect(single.x).toBeCloseTo(w * 0.5, 4);
      expect(single.y).toBeCloseTo(h * 0.89, 4);

      // 2 companions -> symmetric left/right of center
      const twoLeft = resolveCompanionLaunchOrigin(w, h, 0, 2, { x: 0, y: 0 });
      const twoRight = resolveCompanionLaunchOrigin(w, h, 1, 2, { x: 0, y: 0 });
      expect((twoLeft.x + twoRight.x) * 0.5).toBeCloseTo(w * 0.5, 4);
      expect(twoRight.x - twoLeft.x).toBeCloseTo(Math.min(96, w * 0.14), 4);

      // 3 companions -> slot 1 centered, slots 0 & 2 symmetric
      const three0 = resolveCompanionLaunchOrigin(w, h, 0, 3, { x: 0, y: 0 });
      const three1 = resolveCompanionLaunchOrigin(w, h, 1, 3, { x: 0, y: 0 });
      const three2 = resolveCompanionLaunchOrigin(w, h, 2, 3, { x: 0, y: 0 });
      expect(three1.x).toBeCloseTo(w * 0.5, 4);
      expect((three0.x + three2.x) * 0.5).toBeCloseTo(w * 0.5, 4);
      expect(three2.x - three1.x).toBeCloseTo(three1.x - three0.x, 4);
    }
  });

  it('manages the pre-allocated 6-slot cast pool, fires Attack impact sparks exactly once, expires cleanly, and recycles on overflow', () => {
    expect(MAX_COMPANION_CASTS).toBe(6);
    const pool = createCompanionCastPool();
    const initialSlotRefs = [...pool.slots];
    const particles = createHitParticlePool();

    const slot = spawnCompanionCast(pool, {
      role: 'attack',
      level: 3,
      slotIndex: 0,
      slotCount: 3,
      viewportW: 640,
      viewportH: 640,
      targetX: 320,
      targetY: 290,
      reducedMotion: false,
    });
    expect(slot.active).toBe(true);
    expect(slot.impactSpawned).toBe(false);

    // Mid-flight (< 0.66 * 0.30s = 0.198s): zero impact sparks yet
    advanceCompanionCasts(pool, 0.12, particles, 640, 640, false);
    expect(particles.activeCount).toBe(0);
    expect(slot.impactSpawned).toBe(false);

    // Crossing t >= 0.66 spawns Lv.3 10 crimson-gold sparks exactly once
    advanceCompanionCasts(pool, 0.1, particles, 640, 640, false);
    expect(slot.impactSpawned).toBe(true);
    expect(particles.activeCount).toBe(10);

    // Further frames before expiry do NOT re-spawn impact sparks
    advanceCompanionCasts(pool, 0.04, particles, 640, 640, false);
    expect(particles.activeCount).toBe(10);

    // Completing 0.30s deactivates the slot cleanly
    advanceCompanionCasts(pool, 0.08, particles, 640, 640, false);
    expect(slot.active).toBe(false);

    // Overflowing with 10 rapid casts recycles existing 6 slot objects without resizing or allocating
    for (let i = 0; i < 10; i++) {
      spawnCompanionCast(pool, {
        role: i % 3 === 0 ? 'attack' : i % 3 === 1 ? 'defend' : 'heal',
        level: ((i % 3) + 1) as 1 | 2 | 3,
        slotIndex: i % 3,
        slotCount: 3,
        viewportW: 640,
        viewportH: 640,
        reducedMotion: false,
      });
    }
    expect(pool.slots).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      expect(pool.slots[i]).toBe(initialSlotRefs[i]);
      expect(pool.slots[i].active).toBe(true);
    }
  });

  it('renders all 3 roles x star levels 1..3 in normal and reducedMotion with 0 shadowBlur, 0 gradients, and lower-foreground Defend/Heal bounds (y >= h * 0.62)', () => {
    const spy = createCompanionSpyContext();
    const pool = createCompanionCastPool();
    const w = 640;
    const h = 640;

    for (const role of ['attack', 'defend', 'heal'] as const) {
      for (const level of [1, 2, 3] as const) {
        for (const reducedMotion of [false, true]) {
          for (const s of pool.slots) s.active = false;
          spy.reset();

          const slot = spawnCompanionCast(pool, {
            role,
            level,
            slotIndex: level - 1,
            slotCount: 3,
            viewportW: w,
            viewportH: h,
            targetX: 320,
            targetY: 280,
            reducedMotion,
          });
          slot.elapsedSec = slot.durationSec * 0.45;

          drawCompanionCasts(spy.ctx, w, h, pool, reducedMotion);
          expect(spy.getDrawCalls()).toBeGreaterThan(0);
          expect(spy.wasShadowBlurTouched()).toBe(false);
          expect(spy.getLinearGradientCalls()).toBe(0);
          expect(spy.getRadialGradientCalls()).toBe(0);

          // Defend ward arches & Heal rune motes stay strictly inside lower foreground (y >= h * 0.62)
          if (role === 'defend' || role === 'heal') {
            expect(spy.sampledYs.length).toBeGreaterThan(0);
            const minY = Math.min(...spy.sampledYs);
            expect(minY).toBeGreaterThanOrEqual(h * 0.62);
          }
        }
      }
    }

    // Star-level visual escalation: ★★★ Lv.3 twin Attack bolts emit more draw calls than ★ Lv.1 single bolt
    for (const s of pool.slots) s.active = false;
    spy.reset();
    const lv1 = spawnCompanionCast(pool, {
      role: 'attack',
      level: 1,
      slotIndex: 0,
      slotCount: 1,
      viewportW: w,
      viewportH: h,
      reducedMotion: false,
    });
    lv1.elapsedSec = 0.12;
    drawCompanionCasts(spy.ctx, w, h, pool, false);
    const lv1Calls = spy.getDrawCalls();

    for (const s of pool.slots) s.active = false;
    spy.reset();
    const lv3 = spawnCompanionCast(pool, {
      role: 'attack',
      level: 3,
      slotIndex: 0,
      slotCount: 1,
      viewportW: w,
      viewportH: h,
      reducedMotion: false,
    });
    lv3.elapsedSec = 0.12;
    drawCompanionCasts(spy.ctx, w, h, pool, false);
    expect(spy.getDrawCalls()).toBeGreaterThan(lv1Calls);
  });

  it('draws companion battlefield casts strictly BEFORE drawTelegraphOverlay in CombatCanvasRenderer', () => {
    const order: string[] = [];
    const origDrawCasts = companionVfxModule.drawCompanionCasts;
    const castSpy = vi
      .spyOn(companionVfxModule, 'drawCompanionCasts')
      .mockImplementation((...args) => {
        order.push('companionCasts');
        return origDrawCasts(...args);
      });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation(() => {
        order.push('telegraph');
      });

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };
    try {
      const spy = createCompanionSpyContext();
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
      renderer.ingestEvents([
        {
          type: 'companion_action',
          action: {
            type: 'attack',
            companionId: 'ember_fox',
            companionInstanceId: 'fox_1',
            companionName: 'Ember Fox',
            triggeredAtSec: 1.5,
            reason: 'interval',
            damage: 14,
          },
        },
      ]);
      renderer.render(fakeCanvas, combat, false);

      expect(order).toEqual(['companionCasts', 'telegraph']);
      expect(spy.wasShadowBlurTouched()).toBe(false);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      castSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
