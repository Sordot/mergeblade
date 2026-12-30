import { describe, expect, it, vi } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
  type CombatEvent,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import { FLOATING_TEXT_TUNING, HITSTOP_TUNING, resetFeelOverrides } from '../combat/constants';
import * as floatingTextModule from '../combat/floatingText';
import {
  MAX_FLOATING_TEXTS,
  createFloatingTextState,
  drawFloatingCombatText,
  spawnAbilityDamageText,
  spawnBasicDamageText,
  spawnCompanionDamageText,
  spawnDotTickText,
  spawnHeroDamageText,
  spawnPlayerVitalityText,
  type FctAnchorContext,
} from '../combat/floatingText';
import * as telegraphModule from '../combat/telegraphRenderer';

const TEST_ANCHOR: FctAnchorContext = {
  viewportW: 1280,
  viewportH: 720,
  enemyBounds: {
    x: 560,
    y: 220,
    width: 160,
    height: 160,
    centerX: 640,
    scale: 1,
    hudBottomY: 204,
    hpBarTopY: 184,
    valid: true,
  },
};

function createCanvasSpyContext() {
  let shadowBlurTouched = false;
  let linearGradientCalls = 0;
  let radialGradientCalls = 0;
  const fontsSeen: string[] = [];
  let currentFont = '12px sans-serif';

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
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
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    clearRect: () => {},
    fillText: () => {},
    strokeText: () => {},
    measureText: (text: string) => ({ width: text.length * 7 }),
    drawImage: () => {},
    createLinearGradient: () => {
      linearGradientCalls += 1;
      return { addColorStop: () => {} };
    },
    createRadialGradient: () => {
      radialGradientCalls += 1;
      return { addColorStop: () => {} };
    },
  };

  Object.defineProperty(ctx, 'font', {
    get: () => currentFont,
    set: (val: string) => {
      currentFont = val;
      fontsSeen.push(val);
    },
  });

  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => 0,
    set: () => {
      shadowBlurTouched = true;
    },
  });

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    wasShadowBlurTouched: () => shadowBlurTouched,
    getLinearGradientCalls: () => linearGradientCalls,
    getRadialGradientCalls: () => radialGradientCalls,
    fontsSeen,
  };
}

function createTelegraphCombatState() {
  const loadout = computePlayerLoadout(createEmptyGrid());
  const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
  combat.enemy = {
    ...combat.enemy!,
    distance: 0,
    phase: 'telegraph',
    phaseElapsedSec: 0.45,
    phaseDurationSec: 0.65,
  };
  return combat;
}

describe('Visual-Only Micro Hit-Stop & 5-Lane Floating Combat Text Hierarchy', () => {
  it('enforces exact hit-stop duration tiers (0ms / 30ms / 42ms / 55ms) across combat events', () => {
    resetFeelOverrides();
    const renderer = new CombatCanvasRenderer();

    // Tier 0 (0ms): Basic non-crit swing never freezes
    renderer.ingestEvents([
      {
        type: 'player_attack',
        kind: 'basic',
        weaponArchetype: 'greatsword',
        damage: 40,
        crit: false,
        hit: true,
      },
    ]);
    expect(renderer.isVisualHitStopActive()).toBe(false);
    expect(renderer.getHitStopState().remainingSec).toBe(0);

    // Tier 0 (0ms): Elemental DOT ticks (burn / bleed / shock) never freeze
    for (const status of ['burn', 'bleed', 'shock'] as const) {
      renderer.ingestEvents([
        { type: 'status_tick', enemyInstanceId: 'e1', status, damage: 14, stacks: 1 },
      ]);
      expect(renderer.isVisualHitStopActive()).toBe(false);
    }

    // Tier 0 (0ms): Companion attacks never freeze
    renderer.ingestEvents([
      {
        type: 'companion_action',
        action: {
          type: 'attack',
          companionId: 'ember_fox',
          companionInstanceId: 'pet-1',
          companionName: 'Ember Fox',
          triggeredAtSec: 1.2,
          reason: 'interval',
          damage: 16,
        },
      },
    ]);
    expect(renderer.isVisualHitStopActive()).toBe(false);

    // Tier 0 (0ms): Standard mob KO never freezes
    renderer.ingestEvents([
      {
        type: 'enemy_defeated',
        enemyInstanceId: 'e1',
        enemyName: 'Road Bandit',
        archetype: 'bandit',
      },
    ]);
    expect(renderer.isVisualHitStopActive()).toBe(false);

    // Tier 0 (0ms) for Skirmisher Flurry hits 0..3; Tier 2 (42ms) on 5th finisher (hitIndex 4)
    for (let i = 0; i < 4; i++) {
      renderer.ingestEvents([
        {
          type: 'flurry_hit',
          source: 'ultimate_flurry',
          hitIndex: i,
          totalHits: 5,
          damage: 22,
          crit: false,
          isPunish: false,
          bleedStacksApplied: 1,
          totalBleedStacks: i + 1,
          weaponArchetype: 'dagger',
        },
      ]);
      expect(renderer.isVisualHitStopActive()).toBe(false);
    }
    renderer.ingestEvents([
      {
        type: 'flurry_hit',
        source: 'ultimate_flurry',
        hitIndex: 4,
        totalHits: 5,
        damage: 34,
        crit: true,
        isPunish: false,
        bleedStacksApplied: 1,
        totalBleedStacks: 5,
        weaponArchetype: 'dagger',
      },
    ]);
    expect(renderer.isVisualHitStopActive()).toBe(true);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(
      HITSTOP_TUNING.tier2SpecialOrFinisherSec,
      5,
    );
    expect(renderer.getHitStopState().activeTier).toBe(2);

    // Tier 1 (30ms): Standard Crit & Punish
    renderer.resetVfx();
    renderer.ingestEvents([
      {
        type: 'player_attack',
        kind: 'basic',
        weaponArchetype: 'sword',
        damage: 44,
        crit: true,
        hit: true,
      },
    ]);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(
      HITSTOP_TUNING.tier1CritOrPunishSec,
      5,
    );
    expect(renderer.getHitStopState().activeTier).toBe(1);

    // Tier 2 (42ms): Punish + Crit Combo and Weapon Special
    renderer.resetVfx();
    renderer.ingestEvents([
      {
        type: 'player_attack',
        kind: 'basic',
        weaponArchetype: 'axe',
        damage: 98,
        crit: true,
        isPunish: true,
        hit: true,
      },
    ]);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(
      HITSTOP_TUNING.tier2SpecialOrFinisherSec,
      5,
    );
    expect(renderer.getHitStopState().activeTier).toBe(2);

    renderer.resetVfx();
    renderer.ingestEvents([
      {
        type: 'player_attack',
        kind: 'special',
        weaponArchetype: 'warhammer',
        damage: 112,
        crit: false,
        hit: true,
      },
    ]);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(
      HITSTOP_TUNING.tier2SpecialOrFinisherSec,
      5,
    );

    // Tier 3 (55ms): Vanguard Knockdown, Runesmith Lightning Strike, Champion KO, Boss KO & Enrage
    const tier3Cases: CombatEvent[] = [
      {
        type: 'ultimate_cast',
        heroClassId: 'vanguard',
        abilityName: 'Bastion Knockdown',
        weaponArchetype: 'sword',
        damage: 210,
        crit: true,
        isPunish: false,
        shieldGain: 12,
      },
      {
        type: 'ultimate_cast',
        heroClassId: 'runesmith',
        abilityName: 'Lightning Strike',
        weaponArchetype: 'warhammer',
        damage: 190,
        crit: false,
        isPunish: false,
        shieldGain: 12,
      },
      {
        type: 'enemy_defeated',
        enemyInstanceId: 'c1',
        enemyName: 'Iron Champion',
        archetype: 'brute',
      },
      {
        type: 'enemy_defeated',
        enemyInstanceId: 'b1',
        enemyName: 'Iron Warlord',
        archetype: 'warlord_boss',
      },
      { type: 'boss_enraged', enemyInstanceId: 'b1', enemyName: 'Iron Warlord' },
    ];
    for (const evt of tier3Cases) {
      renderer.resetVfx();
      renderer.ingestEvents([evt]);
      expect(renderer.getHitStopState().remainingSec).toBeCloseTo(
        HITSTOP_TUNING.tier3UltimateOrBossSec,
        5,
      );
      expect(renderer.getHitStopState().activeTier).toBe(3);
    }
  });

  it('enforces the 120ms anti-chatter cooldown, permits strictly higher-tier override, and fires a 70ms release snap on exit', () => {
    resetFeelOverrides();
    const renderer = new CombatCanvasRenderer();

    // Start Tier 1 (30ms) Crit freeze
    expect(renderer.triggerHitStop(0.03, 0.8, 1)).toBe(true);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(0.03, 5);

    // Equal-tier spam during freeze is ignored
    expect(renderer.triggerHitStop(0.03, 0.8, 1)).toBe(false);

    // Complete the 30ms freeze -> arms 120ms cooldown & 70ms release snap
    renderer.updateVfx(0.03, false);
    const afterExit = renderer.getHitStopState();
    expect(afterExit.remainingSec).toBe(0);
    expect(afterExit.cooldownSec).toBeCloseTo(HITSTOP_TUNING.antiChatterCooldownSec, 5);
    expect(afterExit.releaseSnapSec).toBeCloseTo(HITSTOP_TUNING.releaseSnapDurationSec, 5);

    // Lower/equal tier blocked during the 120ms anti-chatter window
    renderer.updateVfx(0.05, false);
    expect(renderer.triggerHitStop(0.03, 0.8, 1)).toBe(false);

    // Strictly higher tier (Tier 3 55ms Boss KO) overrides cleanly mid-cooldown
    expect(renderer.triggerHitStop(0.055, 1.4, 3)).toBe(true);
    expect(renderer.getHitStopState().remainingSec).toBeCloseTo(0.055, 5);
    expect(renderer.getHitStopState().activeTier).toBe(3);

    // After full cooldown drains, Tier 1 is allowed again
    renderer.updateVfx(0.06, false);
    renderer.updateVfx(0.08, false);
    renderer.updateVfx(0.08, false);
    expect(renderer.getHitStopState().cooldownSec).toBe(0);
    expect(renderer.triggerHitStop(0.03, 0.8, 1)).toBe(true);
  });

  it('disables hit-stop and release snap cleanly under reducedMotion', () => {
    const renderer = new CombatCanvasRenderer();
    renderer.setReducedMotion(true);

    expect(renderer.triggerHitStop(0.055, 1.4, 3)).toBe(false);
    expect(renderer.isVisualHitStopActive()).toBe(false);
    expect(renderer.getHitStopState().releaseSnapSec).toBe(0);
  });

  it('keeps simulation, telegraphs, and FCT ticking uninterrupted during active visual hit-stop', () => {
    resetFeelOverrides();
    const renderer = new CombatCanvasRenderer();
    renderer.ingestEvents([
      {
        type: 'player_attack',
        kind: 'basic',
        weaponArchetype: 'sword',
        damage: 72,
        crit: true,
        hit: true,
      },
    ]);

    // Visual hit-stop is active, yet isInHitstop() MUST return false so CombatViewport never stalls stepCombat
    expect(renderer.isVisualHitStopActive()).toBe(true);
    expect(renderer.isInHitstop()).toBe(false);

    const fctSlot = renderer.getFloatingTextState().slots.find((s) => s.active);
    expect(fctSlot).toBeDefined();
    const elapsedBefore = fctSlot!.elapsed;
    const yBefore = fctSlot!.y;

    // Advance 16ms inside the 30ms visual hit-stop: FCT must advance with realDt
    renderer.updateVfx(0.016, false);
    expect(renderer.isVisualHitStopActive()).toBe(true);
    expect(fctSlot!.elapsed).toBeCloseTo(elapsedBefore + 0.016, 4);
    expect(fctSlot!.y).not.toBe(yBefore);
  });

  it('keeps all 5 FCT lanes spatially separated and fans Skirmisher 5-hit Flurry across 5 horizontal offsets', () => {
    const state = createFloatingTextState();

    const basic = spawnBasicDamageText(state, 31, TEST_ANCHOR);
    const crit = spawnHeroDamageText(state, 84, 'punish_crit', TEST_ANCHOR);
    const dot = spawnDotTickText(state, 'bleed', 9, TEST_ANCHOR);
    const pet = spawnCompanionDamageText(state, 15, TEST_ANCHOR);
    const vital = spawnPlayerVitalityText(state, 'heal', 24, TEST_ANCHOR);

    // DOT strictly left outer flank; basic upper-right; pet lower-right; crit high-center; vital lower HUD band
    expect(dot.x).toBeLessThan(TEST_ANCHOR.enemyBounds!.centerX - 30);
    expect(basic.x).toBeGreaterThan(TEST_ANCHOR.enemyBounds!.centerX + 14);
    expect(pet.x).toBeGreaterThan(TEST_ANCHOR.enemyBounds!.centerX + 30);
    expect(pet.y).toBeGreaterThan(basic.y);
    expect(Math.abs(crit.x - TEST_ANCHOR.enemyBounds!.centerX)).toBeLessThanOrEqual(20);
    expect(vital.y).toBeGreaterThanOrEqual(TEST_ANCHOR.viewportH * 0.68);

    // Skirmisher 5-hit Flurry deterministic fan [-56, -28, 0, +28, +56]
    const flurryState = createFloatingTextState();
    const xs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const slot = spawnAbilityDamageText(flurryState, 25 + i, '#fb7185', TEST_ANCHOR, {
        flurryHitIndex: i,
        pip: 'bleed_caret',
      });
      xs.push(slot.x);
    }
    expect(xs).toHaveLength(5);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]).toBeGreaterThan(xs[i - 1] + 20);
    }
  });

  it('nudges simultaneous same-lane spawns to prevent direct overlap and enforces ring-buffer cap across 100 spawns', () => {
    const state = createFloatingTextState();

    // Force two identical same-lane coordinates within 150ms -> anti-overlap nudges second vertically
    const a = spawnHeroDamageText(state, 60, 'crit', TEST_ANCHOR);
    state.heroLaneCursor = 0; // force identical rawX/rawY
    const b = spawnHeroDamageText(state, 65, 'crit', TEST_ANCHOR);
    expect(Math.abs(b.y - a.y) >= 12 || Math.abs(b.x - a.x) >= 8).toBe(true);

    for (let i = 0; i < 100; i++) {
      spawnBasicDamageText(state, 10 + i, TEST_ANCHOR);
    }
    expect(state.slots).toHaveLength(MAX_FLOATING_TEXTS);
    expect(state.activeCount).toBe(MAX_FLOATING_TEXTS);
  });

  it('draws FCT strictly BEFORE drawTelegraphOverlay with >= 12px fonts, 0 shadow-blur, and 0 per-frame gradients', () => {
    const spyCtx = createCanvasSpyContext();

    // 1. Direct drawFloatingCombatText audit across compact mobile & desktop viewports
    const state = createFloatingTextState();
    spawnBasicDamageText(state, 28, TEST_ANCHOR);
    spawnHeroDamageText(state, 120, 'punish_crit', TEST_ANCHOR);
    spawnDotTickText(state, 'burn', 11, TEST_ANCHOR);
    spawnDotTickText(state, 'bleed', 13, TEST_ANCHOR);
    spawnDotTickText(state, 'shock', 29, TEST_ANCHOR);
    spawnCompanionDamageText(state, 17, TEST_ANCHOR);
    spawnPlayerVitalityText(state, 'heal', 20, TEST_ANCHOR);
    spawnPlayerVitalityText(state, 'shield', 12, TEST_ANCHOR);

    drawFloatingCombatText(spyCtx.ctx, 390, 560, state, false);
    expect(spyCtx.wasShadowBlurTouched()).toBe(false);
    expect(spyCtx.getLinearGradientCalls()).toBe(0);
    expect(spyCtx.getRadialGradientCalls()).toBe(0);
    expect(spyCtx.fontsSeen.length).toBeGreaterThan(0);
    for (const font of spyCtx.fontsSeen) {
      const m = font.match(/(\d+)px/);
      expect(m).not.toBeNull();
      expect(Number(m![1])).toBeGreaterThanOrEqual(FLOATING_TEXT_TUNING.minFontPx);
    }

    // 2. Full CombatCanvasRenderer.render draw-order audit (FCT MUST execute BEFORE drawTelegraphOverlay)
    const callOrder: string[] = [];
    const origDrawFct = floatingTextModule.drawFloatingCombatText;
    const origDrawTelegraph = telegraphModule.drawTelegraphOverlay;

    const fctSpy = vi
      .spyOn(floatingTextModule, 'drawFloatingCombatText')
      .mockImplementation((...args) => {
        callOrder.push('fct');
        return origDrawFct(...args);
      });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation((...args) => {
        callOrder.push('telegraph');
        return origDrawTelegraph(...args);
      });

    try {
      const renderer = new CombatCanvasRenderer();
      renderer.ingestEvents([
        {
          type: 'player_attack',
          kind: 'basic',
          weaponArchetype: 'sword',
          damage: 90,
          crit: true,
          hit: true,
        },
      ]);
      expect(renderer.isVisualHitStopActive()).toBe(true);

      const mockCanvas = {
        clientWidth: 1280,
        clientHeight: 720,
        width: 1280,
        height: 720,
        getContext: () => spyCtx.ctx,
      } as unknown as HTMLCanvasElement;

      const originalWindow = (globalThis as { window?: unknown }).window;
      if (typeof originalWindow === 'undefined') {
        (globalThis as { window?: { devicePixelRatio: number } }).window = {
          devicePixelRatio: 1,
        };
      }
      try {
        renderer.render(mockCanvas, createTelegraphCombatState(), false);
      } finally {
        if (typeof originalWindow === 'undefined') {
          delete (globalThis as { window?: unknown }).window;
        }
      }

      const fctIdx = callOrder.indexOf('fct');
      const telegraphIdx = callOrder.indexOf('telegraph');
      expect(fctIdx).toBeGreaterThanOrEqual(0);
      expect(telegraphIdx).toBeGreaterThan(fctIdx);
      expect(spyCtx.wasShadowBlurTouched()).toBe(false);
    } finally {
      fctSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
