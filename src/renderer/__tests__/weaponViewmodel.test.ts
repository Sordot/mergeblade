import { describe, expect, it, vi } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import { STARTER_WEAPONS } from '../../data/items';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
  type Rarity,
  type WeaponVisualArchetype,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import * as telegraphModule from '../combat/telegraphRenderer';
import * as weaponModule from '../combat/weaponRenderer';
import {
  computeWeaponPose,
  createForegroundGuardState,
  drawWeaponViewmodel,
  RARITY_SHEEN_PROFILES,
  resolveClampedGuardContact,
  resolveRaritySheenProfile,
  resolveWeaponViewmodelProfile,
  WEAPON_VIEWMODEL_PROFILES,
  type DrawWeaponParams,
} from '../combat/weaponRenderer';
import { GUARD_CLASH_TUNING } from '../combat/constants';

const PLAYABLE_ARCHETYPES: readonly WeaponVisualArchetype[] = [
  'dagger',
  'sword',
  'axe',
  'warhammer',
  'greatsword',
  'arcane_staff',
];

const ALL_RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

function createSpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let gradientCalls = 0;
  const moveToCoords: Array<{ x: number; y: number }> = [];

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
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
    moveTo: (x: number, y: number) => {
      moveToCoords.push({ x, y });
    },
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
    moveToCoords,
  };
}

describe('Weapon-Specific Viewmodel Profiles & Rarity Gleam', () => {
  it('maps every weapon definition in src/data/items.ts to a distinct, non-fallback archetype profile', () => {
    expect(STARTER_WEAPONS.length).toBeGreaterThanOrEqual(6);

    for (const weapon of STARTER_WEAPONS) {
      expect(weapon.category).toBe('weapon');
      expect(weapon.archetype).toBeDefined();

      const byId = resolveWeaponViewmodelProfile(weapon.id);
      const byArchetype = resolveWeaponViewmodelProfile(weapon.archetype);
      expect(byId.isFallback, `Weapon "${weapon.id}" fell back unexpectedly`).toBe(false);
      expect(byArchetype.isFallback).toBe(false);
      expect(byId.profile).toEqual(byArchetype.profile);
    }

    // All 6 playable weapon archetypes must have unique trail styles & distinct idle modes
    const trailStyles = new Set(
      PLAYABLE_ARCHETYPES.map((a) => WEAPON_VIEWMODEL_PROFILES[a].trailStyle),
    );
    const idleModes = new Set(
      PLAYABLE_ARCHETYPES.map((a) => WEAPON_VIEWMODEL_PROFILES[a].idleMode),
    );
    expect(trailStyles.size).toBe(6);
    expect(idleModes.size).toBe(6);

    // Unknown IDs & unarmed fall back safely without throwing
    const fallback = resolveWeaponViewmodelProfile('mystery_void_blade');
    expect(fallback.isFallback).toBe(true);
    expect(fallback.profile.archetype).toBe('unarmed');
  });

  it('escalates rarity sheen parameters monotonically from Common (disabled) up to Legendary', () => {
    const common = resolveRaritySheenProfile('common');
    const nullTier = resolveRaritySheenProfile(null);
    expect(common).toEqual(nullTier);
    expect(common.enabled).toBe(false);
    expect(common.intervalSec).toBe(0);
    expect(common.sparkleCount).toBe(0);
    expect(common.emitsTipMote).toBe(false);

    const uncommon = RARITY_SHEEN_PROFILES.uncommon;
    const rare = RARITY_SHEEN_PROFILES.rare;
    const epic = RARITY_SHEEN_PROFILES.epic;
    const legendary = RARITY_SHEEN_PROFILES.legendary;

    expect(uncommon.enabled).toBe(true);
    expect(rare.enabled).toBe(true);
    expect(epic.enabled).toBe(true);
    expect(legendary.enabled).toBe(true);

    // Sweep intervals tighten monotonically as rarity rises
    expect(uncommon.intervalSec).toBeGreaterThan(rare.intervalSec);
    expect(rare.intervalSec).toBeGreaterThan(epic.intervalSec);
    expect(epic.intervalSec).toBeGreaterThan(legendary.intervalSec);

    // Tier & flourish progression
    expect(epic.emitsTipMote).toBe(true);
    expect(legendary.emitsTipMote).toBe(true);
    expect(legendary.sparkleCount).toBe(2);
    expect(legendary.obsidianFramedGoldCore).toBe(true);
    expect(legendary.hitBurstBonus).toBeGreaterThan(epic.hitBurstBonus);
  });

  it('zeroes out idle sway/bobbing and disables looping sheen glints under reducedMotion: true', () => {
    for (const archetype of PLAYABLE_ARCHETYPES) {
      const profile = WEAPON_VIEWMODEL_PROFILES[archetype];
      const baseParams: DrawWeaponParams = {
        archetype,
        rarity: 'legendary',
        isDefendActive: false,
        isMarching: true,
        bobClock: 1.37,
        sheenClockSec: 0.22, // Inside active sheen sweep window
        weaponAnim: { kind: 'idle', elapsed: 0, duration: 0.01 },
        weaponAnimPunish: false,
      };

      const reducedPose = computeWeaponPose(420, 640, { ...baseParams, reducedMotion: true });
      expect(reducedPose.offsetX).toBe(0);
      expect(reducedPose.offsetY).toBe(0);
      expect(reducedPose.angle).toBeCloseTo(profile.baseRestAngle, 6);

      const livePose = computeWeaponPose(420, 640, { ...baseParams, reducedMotion: false });
      expect(Math.hypot(livePose.offsetX, livePose.offsetY)).toBeGreaterThan(0);

      // Periodic sheen sweep & ambient Legendary sparkles must be suppressed under reducedMotion
      const reducedSweepSpy = createSpyContext();
      drawWeaponViewmodel(reducedSweepSpy.ctx, 420, 640, {
        ...baseParams,
        sheenClockSec: 0.22,
        reducedMotion: true,
      });

      const reducedIdleGapSpy = createSpyContext();
      drawWeaponViewmodel(reducedIdleGapSpy.ctx, 420, 640, {
        ...baseParams,
        sheenClockSec: 1.05, // Outside 0.50s sweep window
        reducedMotion: true,
      });

      expect(reducedSweepSpy.getDrawCalls()).toBe(reducedIdleGapSpy.getDrawCalls());

      // Whereas with reducedMotion: false, active sweep draws extra specular glint & sparkles
      const fullSweepSpy = createSpyContext();
      drawWeaponViewmodel(fullSweepSpy.ctx, 420, 640, {
        ...baseParams,
        sheenClockSec: 0.22,
        reducedMotion: false,
      });
      expect(fullSweepSpy.getDrawCalls()).toBeGreaterThan(reducedSweepSpy.getDrawCalls());
    }
  });

  it('renders all 6 weapon archetypes across all 5 rarities and swing phases with zero shadowBlur or gradient allocations', () => {
    const spy = createSpyContext();
    const archetypes: readonly WeaponVisualArchetype[] = [...PLAYABLE_ARCHETYPES, 'unarmed'];
    const swingFractions = [0, 0.1, 0.36, 0.72];

    for (const archetype of archetypes) {
      for (const rarity of ALL_RARITIES) {
        for (const frac of swingFractions) {
          drawWeaponViewmodel(spy.ctx, 420, 640, {
            archetype,
            rarity,
            isDefendActive: false,
            isMarching: false,
            bobClock: 0.9,
            sheenClockSec: 0.2,
            weaponAnim: {
              kind: frac === 0 ? 'idle' : 'basic',
              elapsed: frac * 0.32,
              duration: 0.32,
            },
            weaponAnimPunish: rarity === 'epic',
            isPunishWindowActive: rarity === 'legendary',
            swingCount: rarity === 'rare' ? 1 : 0,
            isCrit: rarity === 'legendary',
            didHit: true,
            reducedMotion: false,
            enemyTargetX: 210,
            enemyTargetY: 300,
          });
        }

        // Guard & Dodge stances
        drawWeaponViewmodel(spy.ctx, 420, 640, {
          archetype,
          rarity,
          isDefendActive: true,
          isMarching: false,
          bobClock: 0.4,
          weaponAnim: { kind: 'block', elapsed: 0.08, duration: 0.22 },
          weaponAnimPunish: false,
        });
        drawWeaponViewmodel(spy.ctx, 420, 640, {
          archetype,
          rarity,
          isDefendActive: false,
          isMarching: false,
          bobClock: 0.4,
          weaponAnim: { kind: 'dodge', elapsed: 0.1, duration: 0.22 },
          weaponAnimPunish: false,
        });
      }
    }

    expect(spy.getDrawCalls()).toBeGreaterThan(200);
    expect(spy.wasShadowBlurTouched()).toBe(false);
    expect(spy.getGradientCalls()).toBe(0);
  });

  it('alternates Dagger twin cross-cut stroke direction across consecutive swings', () => {
    const spyEven = createSpyContext();
    drawWeaponViewmodel(spyEven.ctx, 420, 640, {
      archetype: 'dagger',
      rarity: 'rare',
      isDefendActive: false,
      isMarching: false,
      bobClock: 0,
      weaponAnim: { kind: 'basic', elapsed: 0.08, duration: 0.22 },
      weaponAnimPunish: false,
      swingCount: 0,
      enemyTargetX: 210,
      enemyTargetY: 300,
    });

    const spyOdd = createSpyContext();
    drawWeaponViewmodel(spyOdd.ctx, 420, 640, {
      archetype: 'dagger',
      rarity: 'rare',
      isDefendActive: false,
      isMarching: false,
      bobClock: 0,
      weaponAnim: { kind: 'basic', elapsed: 0.08, duration: 0.22 },
      weaponAnimPunish: false,
      swingCount: 1,
      enemyTargetX: 210,
      enemyTargetY: 300,
    });

    expect(spyEven.moveToCoords.length).toBeGreaterThan(0);
    expect(spyOdd.moveToCoords.length).toBeGreaterThan(0);
    // First cross-cut moveTo X mirrors symmetrically around targetX = 210
    const dxEven = spyEven.moveToCoords[0].x - 210;
    const dxOdd = spyOdd.moveToCoords[0].x - 210;
    expect(dxEven).not.toBe(0);
    expect(dxOdd).toBeCloseTo(-dxEven, 4);
  });

  it('draws the weapon viewmodel and slash trail strictly BEFORE drawTelegraphOverlay so swings never hide incoming Defend reticles', () => {
    const callOrder: string[] = [];
    const weaponSpy = vi
      .spyOn(weaponModule, 'drawWeaponViewmodel')
      .mockImplementation((...args) => {
        callOrder.push('weaponViewmodel');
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
      combat.enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph',
        phaseElapsedSec: 0.45,
      };

      const spyCtx = createSpyContext();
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
        renderer.ingestEvents([
          {
            type: 'player_attack',
            kind: 'basic',
            weaponArchetype: 'greatsword',
            damage: 42,
            crit: true,
            isPunish: true,
            hit: true,
          },
        ]);
        renderer.render(fakeCanvas, combat, false, undefined, {
          biomeId: 'twilight_road',
          reducedMotion: false,
        });
      } finally {
        (globalThis as { window?: unknown }).window = prevWindow;
      }

      expect(callOrder).toEqual(['weaponViewmodel', 'telegraphOverlay']);
      expect(spyCtx.wasShadowBlurTouched()).toBe(false);
    } finally {
      weaponSpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});

describe('Foreground Parry & Block Clash (First-Person Defend Feel)', () => {
  it('resolves valid archetype-matched guard poses and lower-canvas contact coordinates (y >= h * 0.58) for all 6 weapons', () => {
    const viewports: Array<[number, number]> = [
      [1280, 720],
      [420, 640],
      [390, 844],
    ];

    for (const [w, h] of viewports) {
      const minY = h * GUARD_CLASH_TUNING.lowerBandMinYFrac;
      for (const archetype of PLAYABLE_ARCHETYPES) {
        const guard = createForegroundGuardState();
        guard.active = true;
        guard.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec;

        const pose = computeWeaponPose(w, h, {
          archetype,
          rarity: 'epic',
          isDefendActive: true,
          isMarching: false,
          bobClock: 0.4,
          weaponAnim: { kind: 'block', elapsed: 0.06, duration: 0.18 },
          weaponAnimPunish: false,
          guardState: guard,
        });

        expect(pose.phase).toBe('guard');
        expect(pose.guardBlend).toBeCloseTo(1, 4);
        expect(pose.guardContactY).toBeGreaterThanOrEqual(minY - 0.001);
        expect(pose.guardContactY).toBeLessThanOrEqual(h * 0.92 + 0.001);
        expect(pose.guardContactX).toBeGreaterThan(0);
        expect(pose.guardContactX).toBeLessThan(w);

        // Extreme negative local Y still clamps safely inside lower foreground band
        const clamped = resolveClampedGuardContact(
          w,
          h,
          pose.baseX,
          pose.baseY,
          pose.offsetX,
          -h,
          pose.angle,
          pose.refScale,
          WEAPON_VIEWMODEL_PROFILES[archetype],
        );
        expect(clamped.y).toBeGreaterThanOrEqual(minY - 0.001);
      }
    }
  });

  it('transitions cleanly across idle -> active guard -> decay/whiff -> Perfect kick -> Early Block (standard vs heavy) -> Guard Shatter -> 2-hit combo re-snap', () => {
    const w = 420;
    const h = 640;
    const baseInput = {
      archetype: 'sword' as WeaponVisualArchetype,
      rarity: 'rare' as Rarity,
      isDefendActive: false,
      isMarching: false,
      bobClock: 0,
      weaponAnim: { kind: 'idle' as const, elapsed: 0, duration: 0.01 },
      weaponAnimPunish: false,
    };

    // 1. Idle baseline
    const idleGuard = createForegroundGuardState();
    const idlePose = computeWeaponPose(w, h, { ...baseInput, guardState: idleGuard });
    expect(idlePose.phase).toBe('idle');

    // 2. Active guard raise midpoint -> full raise -> anti-turtle expiry decay dip
    const raisedGuard = createForegroundGuardState();
    raisedGuard.active = true;
    raisedGuard.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec * 0.5;
    const midRaisePose = computeWeaponPose(w, h, {
      ...baseInput,
      isDefendActive: true,
      guardState: raisedGuard,
    });
    expect(midRaisePose.phase).toBe('guard');
    expect(midRaisePose.guardBlend).toBeGreaterThan(0.5);
    expect(midRaisePose.guardBlend).toBeLessThan(1);

    raisedGuard.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec;
    const freshGuardPose = computeWeaponPose(w, h, {
      ...baseInput,
      isDefendActive: true,
      guardState: raisedGuard,
    });
    raisedGuard.decayRatio = 0.9;
    const decayedGuardPose = computeWeaponPose(w, h, {
      ...baseInput,
      isDefendActive: true,
      guardState: raisedGuard,
    });
    expect(decayedGuardPose.offsetY).toBeGreaterThan(freshGuardPose.offsetY);

    // 3. Whiff recovery dip
    const whiffGuard = createForegroundGuardState();
    whiffGuard.inWhiffDip = true;
    const whiffPose = computeWeaponPose(w, h, { ...baseInput, guardState: whiffGuard });
    expect(whiffPose.offsetY).toBeGreaterThan(idlePose.offsetY);

    // 4. Perfect Defend upward counter-ready deflection kick
    const perfectGuard = createForegroundGuardState();
    perfectGuard.clashKind = 'perfect';
    perfectGuard.clashElapsedSec = GUARD_CLASH_TUNING.perfectKickDurationSec * 0.5;
    perfectGuard.clashDurationSec = GUARD_CLASH_TUNING.perfectClashDurationSec;
    perfectGuard.clashStreak = 4;
    const perfectPose = computeWeaponPose(w, h, { ...baseInput, guardState: perfectGuard });
    expect(perfectPose.phase).toBe('clash_perfect');
    expect(perfectPose.offsetY).toBeLessThan(freshGuardPose.offsetY);

    // 5. Early Block standard brace recoil vs heavyImpact (+40% deeper strain)
    const earlyStd = createForegroundGuardState();
    earlyStd.clashKind = 'early_block';
    earlyStd.clashElapsedSec = GUARD_CLASH_TUNING.earlyBlockDurationSec * 0.45;
    earlyStd.clashDurationSec = GUARD_CLASH_TUNING.earlyBlockDurationSec;
    earlyStd.clashHeavy = false;
    const earlyStdPose = computeWeaponPose(w, h, { ...baseInput, guardState: earlyStd });

    const earlyHeavy = createForegroundGuardState();
    earlyHeavy.clashKind = 'early_block';
    earlyHeavy.clashElapsedSec = GUARD_CLASH_TUNING.earlyBlockDurationSec * 0.45;
    earlyHeavy.clashDurationSec = GUARD_CLASH_TUNING.earlyBlockDurationSec;
    earlyHeavy.clashHeavy = true;
    const earlyHeavyPose = computeWeaponPose(w, h, { ...baseInput, guardState: earlyHeavy });

    expect(earlyStdPose.phase).toBe('clash_early');
    expect(earlyStdPose.offsetY).toBeGreaterThan(freshGuardPose.offsetY);
    expect(earlyHeavyPose.offsetY).toBeGreaterThan(earlyStdPose.offsetY);

    // 6. Guard Shatter staggered drop
    const shatterGuard = createForegroundGuardState();
    shatterGuard.clashKind = 'guard_shatter';
    shatterGuard.clashElapsedSec = GUARD_CLASH_TUNING.guardShatterDropDurationSec * 0.45;
    shatterGuard.clashDurationSec = GUARD_CLASH_TUNING.guardShatterDropDurationSec;
    const shatterPose = computeWeaponPose(w, h, { ...baseInput, guardState: shatterGuard });
    expect(shatterPose.phase).toBe('clash_shatter');
    expect(shatterPose.offsetY).toBeGreaterThan(idlePose.offsetY + 15);

    // 7. 2-hit combo instant alternating re-snap within 0.85s window
    const comboGuardA = createForegroundGuardState();
    comboGuardA.active = true;
    comboGuardA.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec;
    comboGuardA.sinceLastDefendSec = 0.35;
    comboGuardA.comboParity = 0;
    comboGuardA.comboReSnapRemainingSec = 0.05;

    const comboGuardB = { ...comboGuardA, comboParity: 1 as const };
    const poseA = computeWeaponPose(w, h, {
      ...baseInput,
      isDefendActive: true,
      guardState: comboGuardA,
    });
    const poseB = computeWeaponPose(w, h, {
      ...baseInput,
      isDefendActive: true,
      guardState: comboGuardB,
    });
    expect(poseA.angle).not.toBeCloseTo(poseB.angle, 3);
    expect(poseA.offsetX).not.toBeCloseTo(poseB.offsetX, 2);
  });

  it('zeroes kick/recoil/jolt motion under reducedMotion: true and renders all 3 clashes across all 6 archetypes with 0 shadowBlur and 0 gradients', () => {
    const spy = createSpyContext();
    const w = 420;
    const h = 640;

    for (const archetype of PLAYABLE_ARCHETYPES) {
      const raised = createForegroundGuardState();
      raised.active = true;
      raised.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec;
      const raisedPose = computeWeaponPose(w, h, {
        archetype,
        rarity: 'legendary',
        isDefendActive: true,
        isMarching: false,
        bobClock: 0.5,
        weaponAnim: { kind: 'idle', elapsed: 0, duration: 0.01 },
        weaponAnimPunish: false,
        reducedMotion: true,
        guardState: raised,
      });

      const clashConfigs = [
        { kind: 'perfect' as const, dur: GUARD_CLASH_TUNING.perfectClashDurationSec, heavy: false, streak: 4 },
        { kind: 'early_block' as const, dur: GUARD_CLASH_TUNING.earlyBlockDurationSec, heavy: false, streak: 0 },
        { kind: 'early_block' as const, dur: GUARD_CLASH_TUNING.earlyBlockDurationSec, heavy: true, streak: 0 },
        { kind: 'guard_shatter' as const, dur: GUARD_CLASH_TUNING.guardShatterDropDurationSec, heavy: true, streak: 0 },
      ];

      for (const cfg of clashConfigs) {
        const g = createForegroundGuardState();
        g.active = cfg.kind !== 'guard_shatter';
        g.raiseElapsedSec = GUARD_CLASH_TUNING.raiseSnapSec;
        g.clashKind = cfg.kind;
        g.clashElapsedSec = cfg.dur * 0.4;
        g.clashDurationSec = cfg.dur;
        g.clashHeavy = cfg.heavy;
        g.clashStreak = cfg.streak;

        // Under reducedMotion, Perfect & Early Block keep zero kick/recoil jolt vs raised stance
        const clashPose = computeWeaponPose(w, h, {
          archetype,
          rarity: 'legendary',
          isDefendActive: g.active,
          isMarching: false,
          bobClock: 0.5,
          weaponAnim: { kind: 'idle', elapsed: 0, duration: 0.01 },
          weaponAnimPunish: false,
          reducedMotion: true,
          guardState: g,
        });
        if (cfg.kind === 'perfect' || cfg.kind === 'early_block') {
          expect(clashPose.offsetX).toBeCloseTo(raisedPose.offsetX, 4);
          expect(clashPose.offsetY).toBeCloseTo(raisedPose.offsetY, 4);
          expect(clashPose.angle).toBeCloseTo(raisedPose.angle, 4);
        }

        // Draw both reducedMotion and full motion passes
        drawWeaponViewmodel(spy.ctx, w, h, {
          archetype,
          rarity: 'legendary',
          isDefendActive: g.active,
          isMarching: false,
          bobClock: 0.5,
          weaponAnim: { kind: 'idle', elapsed: 0, duration: 0.01 },
          weaponAnimPunish: cfg.kind === 'perfect',
          reducedMotion: true,
          guardState: g,
        });
        drawWeaponViewmodel(spy.ctx, w, h, {
          archetype,
          rarity: 'legendary',
          isDefendActive: g.active,
          isMarching: false,
          bobClock: 0.5,
          weaponAnim: { kind: 'idle', elapsed: 0, duration: 0.01 },
          weaponAnimPunish: cfg.kind === 'perfect',
          reducedMotion: false,
          guardState: g,
        });
      }
    }

    expect(spy.getDrawCalls()).toBeGreaterThan(200);
    expect(spy.wasShadowBlurTouched()).toBe(false);
    expect(spy.getGradientCalls()).toBe(0);
  });
});
