import { describe, expect, it, vi } from 'vitest';
import { getBiomeWaveEnemies } from '../../data/biomes';
import { ALL_ENEMIES, ENEMIES_BY_ID } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import * as dramaModule from '../combat/bossDramaRenderer';
import {
  advanceBossDramaTimers,
  createBossDramaState,
  drawBehindEnemyDrama,
  drawBossArenaAtmosphere,
  drawBossDramaCrest,
  getBossArrivalSettleRatio,
  isChampionEnemy,
  syncBossDramaState,
} from '../combat/bossDramaRenderer';
import { BOSS_DRAMA_TUNING } from '../combat/constants';
import * as enemyModule from '../combat/enemyRenderer';
import * as roadModule from '../combat/roadRenderer';
import * as telegraphModule from '../combat/telegraphRenderer';
import type { RenderedEnemyBounds } from '../combat/types';

function createDramaSpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let gradientCalls = 0;
  const drawnTexts: string[] = [];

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
    moveTo: () => {},
    lineTo: () => {},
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
    drawnTexts,
  };
}

const SAMPLE_BOUNDS: RenderedEnemyBounds = {
  x: 130,
  y: 260,
  width: 160,
  height: 160,
  centerX: 210,
  scale: 1,
  hudBottomY: 245,
  hpBarTopY: 215,
  valid: true,
};

describe('Boss Intro Beats, Phase 2 Enrage Arena & Champion Visual Identity', () => {
  it('triggers Boss Intro once per unique Boss spawn, counts down to 0, and auto-yields title crest on active telegraphs', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const bossEnemies = getBiomeWaveEnemies('twilight_road', 10, 0);
    const combat = createCombatState(loadout, createCompanionSystem([]), 10, bossEnemies);
    const state = createBossDramaState();

    // First observation triggers Boss Intro once (ROAD BOSS on Wave 10)
    const first = syncBossDramaState(state, combat);
    expect(first).toEqual({
      triggeredBossIntro: true,
      triggeredEnrage: false,
      triggeredChampion: false,
    });
    expect(state.bossIntroActive).toBe(true);
    expect(state.bossIntroKicker).toBe('ROAD BOSS');

    // Subsequent frames on the same Boss do not re-trigger
    const second = syncBossDramaState(state, combat);
    expect(second.triggeredBossIntro).toBe(false);

    // At 200ms, Boss Title Crest renders cleanly when no active telegraph is present
    advanceBossDramaTimers(state, 0.2, false);
    const visibleSpy = createDramaSpyContext();
    drawBossDramaCrest(visibleSpy.ctx, 420, 640, combat.enemy, SAMPLE_BOUNDS, state, false);
    expect(visibleSpy.getDrawCalls()).toBeGreaterThan(0);
    expect(visibleSpy.drawnTexts).toContain('ROAD BOSS');
    expect(visibleSpy.wasShadowBlurTouched()).toBe(false);
    expect(visibleSpy.getGradientCalls()).toBe(0);

    // Active telegraph (or activeMove) immediately suppresses the title crest (0 draw calls)
    const telegraphingBoss = {
      ...combat.enemy!,
      phase: 'telegraph' as const,
      activeMove: combat.enemy!.moves[0],
    };
    const suppressedSpy = createDramaSpyContext();
    drawBossDramaCrest(suppressedSpy.ctx, 420, 640, telegraphingBoss, SAMPLE_BOUNDS, state, false);
    expect(suppressedSpy.getDrawCalls()).toBe(0);

    // Counting past 0.95s finishes intro beat cleanly
    advanceBossDramaTimers(state, BOSS_DRAMA_TUNING.bossIntroDurationSec, false);
    expect(state.bossIntroActive).toBe(false);

    // Endless Wave 15 Boss shows ENDLESS BOSS kicker
    const endlessBoss = createCombatState(
      loadout,
      createCompanionSystem([]),
      15,
      getBiomeWaveEnemies('twilight_road', 15, 0),
    );
    const endlessSync = syncBossDramaState(state, endlessBoss);
    expect(endlessSync.triggeredBossIntro).toBe(true);
    expect(state.bossIntroKicker).toBe('ENDLESS BOSS');
  });

  it('triggers Phase 2 Enrage once on isEnraged false -> true, persists arena/sigil state, and resets cleanly on Boss KO or non-Boss spawn', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const bossCombat = createCombatState(
      loadout,
      createCompanionSystem([]),
      10,
      getBiomeWaveEnemies('iron_citadel', 10, 0),
    );
    const state = createBossDramaState();

    syncBossDramaState(state, bossCombat);
    expect(state.enrageArenaActive).toBe(false);

    // Transition into Phase 2 Enraged
    const enragedCombat = {
      ...bossCombat,
      enemy: { ...bossCombat.enemy!, isEnraged: true },
    };
    const enrageSync = syncBossDramaState(state, enragedCombat);
    expect(enrageSync.triggeredEnrage).toBe(true);
    expect(state.enrageArenaActive).toBe(true);
    expect(state.enrageBurstActive).toBe(true);
    expect(state.enrageCrestActive).toBe(true);

    // Repeated sync does not re-trigger one-shot burst
    expect(syncBossDramaState(state, enragedCombat).triggeredEnrage).toBe(false);

    // Advancing normal motion emits sparse outer-margin embers while keeping the road/biome stationary
    let emberCount = 0;
    const initialRoadScroll = enragedCombat.roadScrollDistance;
    for (let i = 0; i < 6; i++) {
      const step = advanceBossDramaTimers(state, 0.2, false);
      if (step.spawnEnrageEmber) emberCount += 1;
    }
    expect(emberCount).toBeGreaterThanOrEqual(2);
    expect(enragedCombat.roadScrollDistance).toBe(initialRoadScroll);

    // Draw persistent sky tint, behind-enemy octagonal sigil & enrage burst with 0 shadowBlur / 0 gradients
    state.enrageBurstActive = true;
    state.enrageBurstElapsedSec = 0.2;
    const spy = createDramaSpyContext();
    drawBossArenaAtmosphere(spy.ctx, 1280, 720, state);
    drawBehindEnemyDrama(spy.ctx, 1280, 720, enragedCombat.enemy, state, 1.5, false);
    expect(spy.getDrawCalls()).toBeGreaterThan(8);
    expect(spy.wasShadowBlurTouched()).toBe(false);
    expect(spy.getGradientCalls()).toBe(0);

    // Verify CombatCanvasRenderer keeps sky/biome and road scroll 100% stationary during Boss Phase 2
    const skyScrollSamples: number[] = [];
    const roadScrollSamples: number[] = [];
    const skySpy = vi
      .spyOn(roadModule, 'drawSkyAndHorizon')
      .mockImplementation((_ctx, _w, _h, _pal, _biome, scrollDist) => {
        skyScrollSamples.push(scrollDist);
      });
    const roadSpy = vi
      .spyOn(roadModule, 'drawPerspectiveRoad')
      .mockImplementation((_ctx, _w, _h, scrollDist) => {
        roadScrollSamples.push(scrollDist);
      });
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };
    try {
      const fakeCanvas = {
        clientWidth: 640,
        clientHeight: 640,
        width: 640,
        height: 640,
        getContext: () => spy.ctx,
      } as unknown as HTMLCanvasElement;
      const renderer = new CombatCanvasRenderer();
      const stationaryEnraged = {
        ...enragedCombat,
        roadScrollDistance: 4.25,
        enemy: { ...enragedCombat.enemy, distance: 0, isEnraged: true },
      };
      for (let f = 0; f < 5; f++) {
        renderer.updateVfx(0.1, false);
        renderer.render(fakeCanvas, stationaryEnraged, false);
      }
      expect(skyScrollSamples).toEqual([4.25, 4.25, 4.25, 4.25, 4.25]);
      expect(roadScrollSamples).toEqual([4.25, 4.25, 4.25, 4.25, 4.25]);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      skySpy.mockRestore();
      roadSpy.mockRestore();
    }

    // Boss KO resets persistent arena state cleanly
    syncBossDramaState(state, { ...enragedCombat, enemy: null });
    expect(state.enrageArenaActive).toBe(false);
    expect(state.prevEnraged).toBe(false);
    expect(state.enrageBurstActive).toBe(false);
  });

  it('renders Champion gilded halo & pedestal strictly for Champions (never regular mobs or full Bosses) and respects reducedMotion', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const regCombat = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);
    const champCombat = createCombatState(
      loadout,
      createCompanionSystem([]),
      5,
      getBiomeWaveEnemies('twilight_road', 5, 0),
    );
    const bossCombat = createCombatState(
      loadout,
      createCompanionSystem([]),
      10,
      getBiomeWaveEnemies('twilight_road', 10, 0),
    );

    expect(isChampionEnemy(regCombat.enemy)).toBe(false);
    expect(isChampionEnemy(champCombat.enemy)).toBe(true);
    expect(isChampionEnemy(bossCombat.enemy)).toBe(false);

    // Regular mob produces 0 behind-enemy drama draw calls
    const regState = createBossDramaState();
    syncBossDramaState(regState, regCombat);
    const regSpy = createDramaSpyContext();
    drawBehindEnemyDrama(regSpy.ctx, 420, 640, regCombat.enemy, regState, 0.5, false);
    expect(regSpy.getDrawCalls()).toBe(0);

    // Champion triggers arrival accent and renders halo + pedestal cleanly in both normal & reducedMotion
    const champState = createBossDramaState();
    const champSync = syncBossDramaState(champState, champCombat);
    expect(champSync.triggeredChampion).toBe(true);
    for (const reducedMotion of [false, true]) {
      const champSpy = createDramaSpyContext();
      drawBehindEnemyDrama(
        champSpy.ctx,
        420,
        640,
        champCombat.enemy,
        champState,
        0.9,
        reducedMotion,
      );
      expect(champSpy.getDrawCalls()).toBeGreaterThan(6);
      expect(champSpy.wasShadowBlurTouched()).toBe(false);
      expect(champSpy.getGradientCalls()).toBe(0);
    }

    // Reduced Motion disables Boss landing squash bounce, enrage scroll surge, and ember spawns
    const bossState = createBossDramaState();
    syncBossDramaState(bossState, bossCombat);
    bossState.bossIntroElapsedSec = 0.14;
    expect(getBossArrivalSettleRatio(bossState, false)).toBeGreaterThan(0);
    expect(getBossArrivalSettleRatio(bossState, true)).toBe(0);

    bossState.enrageArenaActive = true;
    for (let i = 0; i < 6; i++) {
      const rmStep = advanceBossDramaTimers(bossState, 0.25, true);
      expect(rmStep.spawnEnrageEmber).toBe(false);
    }
  });

  it('draws behind-enemy drama BEFORE drawEnemy and Boss crest BEFORE drawTelegraphOverlay', () => {
    const callOrder: string[] = [];
    const behindSpy = vi
      .spyOn(dramaModule, 'drawBehindEnemyDrama')
      .mockImplementation((...args) => {
        callOrder.push('behindEnemyDrama');
        return args.length as unknown as void;
      });
    const enemySpy = vi.spyOn(enemyModule, 'drawEnemy').mockImplementation((...args) => {
      callOrder.push('enemy');
      return args.length as unknown as void;
    });
    const crestSpy = vi.spyOn(dramaModule, 'drawBossDramaCrest').mockImplementation((...args) => {
      callOrder.push('bossDramaCrest');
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
      const combat = createCombatState(loadout, createCompanionSystem([]), 10, [
        ALL_ENEMIES.find((e) => e.id === 'iron_warlord')!,
      ]);
      combat.enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph',
        phaseElapsedSec: 0.4,
      };

      const spy = createDramaSpyContext();
      const fakeCanvas = {
        clientWidth: 420,
        clientHeight: 640,
        width: 420,
        height: 640,
        getContext: () => spy.ctx,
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

      expect(callOrder).toEqual(['behindEnemyDrama', 'enemy', 'bossDramaCrest', 'telegraphOverlay']);
      expect(spy.wasShadowBlurTouched()).toBe(false);
    } finally {
      behindSpy.mockRestore();
      enemySpy.mockRestore();
      crestSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
