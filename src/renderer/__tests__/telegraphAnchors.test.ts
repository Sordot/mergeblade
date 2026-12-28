import { describe, expect, it } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  DEFAULT_BIOME_PALETTE,
  DEFAULT_FEEL_CONFIG,
  getFeelConfig,
  PARTICLE_TUNING,
  resetFeelOverrides,
  SHAKE_TUNING,
  TELEGRAPH_TUNING,
  updateFeelOverrides,
  WEAPON_FEEL_PROFILES,
} from '../combat/constants';
import { createAmbientParticlePool, drawBiomeWeather } from '../combat/particles';
import {
  DEFAULT_STRIKE_APEX_ANCHOR,
  ENEMY_STRIKE_APEX_ANCHORS,
  MOVE_STRIKE_APEX_OVERRIDES,
  VARIANT_STRIKE_APEX_ANCHORS,
  getStrikeApexAnchor,
  resolveEnemyStrikeApex,
  type ResolvedStrikeApex,
} from '../combat/telegraphAnchors';
import {
  drawApexParryFlare,
  drawTelegraphOverlay,
  type ApexScreenSnapshot,
} from '../combat/telegraphRenderer';
import { computePlayerLoadout, createCombatState, createCompanionSystem, createEmptyGrid } from '../../engine';

describe('Strike-Apex Telegraph Anchors (Slice 4.8)', () => {
  it('defines explicit valid 64x64 frame coordinates for all 15 enemies and Road Bosses', () => {
    expect(ALL_ENEMIES).toHaveLength(15);

    for (const enemy of ALL_ENEMIES) {
      const anchor = ENEMY_STRIKE_APEX_ANCHORS[enemy.id];
      expect(anchor, `Missing strike-apex anchor for enemy "${enemy.id}"`).toBeDefined();
      expect(Number.isInteger(anchor.px)).toBe(true);
      expect(Number.isInteger(anchor.py)).toBe(true);
      expect(anchor.px).toBeGreaterThanOrEqual(0);
      expect(anchor.px).toBeLessThanOrEqual(63);
      expect(anchor.py).toBeGreaterThanOrEqual(0);
      expect(anchor.py).toBeLessThanOrEqual(63);
    }
  });

  it('validates all per-move overrides reference real enemies/moves with valid 0..63 coordinates', () => {
    const enemyMap = new Map(ALL_ENEMIES.map((e) => [e.id, e]));

    for (const [key, anchor] of Object.entries(MOVE_STRIKE_APEX_OVERRIDES)) {
      const [enemyId, moveId] = key.split(':');
      const enemy = enemyMap.get(enemyId);
      expect(enemy, `Override "${key}" references unknown enemy`).toBeDefined();
      const hasMove =
        enemy!.moves.some((m) => m.id === moveId) ||
        enemy!.approachShot?.move.id === moveId;
      expect(hasMove, `Override "${key}" references unknown move "${moveId}"`).toBe(true);
      expect(anchor.px).toBeGreaterThanOrEqual(0);
      expect(anchor.px).toBeLessThanOrEqual(63);
      expect(anchor.py).toBeGreaterThanOrEqual(0);
      expect(anchor.py).toBeLessThanOrEqual(63);
    }
  });

  it('resolves per-move overrides when present and falls back cleanly to enemy default or generic fallback', () => {
    // Specific override (Bone Slinger boot kick vs default bow shot)
    expect(getStrikeApexAnchor('bone_slinger', 'bone_kick')).toEqual(
      MOVE_STRIKE_APEX_OVERRIDES['bone_slinger:bone_kick'],
    );
    expect(getStrikeApexAnchor('bone_slinger', 'bone_arrow')).toEqual(
      ENEMY_STRIKE_APEX_ANCHORS.bone_slinger,
    );

    // Shieldbearer shield bash vs spear thrust
    expect(getStrikeApexAnchor('shieldbearer', 'shield_bash')).toEqual(
      MOVE_STRIKE_APEX_OVERRIDES['shieldbearer:shield_bash'],
    );
    expect(getStrikeApexAnchor('shieldbearer', 'spear_thrust')).toEqual(
      ENEMY_STRIKE_APEX_ANCHORS.shieldbearer,
    );

    // Unknown enemy falls back cleanly to { px: 32, py: 24 }
    expect(getStrikeApexAnchor('unknown_void_foe', 'mystery_slash')).toEqual(
      DEFAULT_STRIKE_APEX_ANCHOR,
    );
  });

  it('maps sprite frame coordinates accurately into screen space and clamps safely inside viewport & HUD bounds', () => {
    // 1. Exact un-clamped mapping on centered 156x156 sprite
    const spriteRect = { x: 222, y: 295, width: 156, height: 156 };
    const viewport = { width: 600, height: 640, hudSafeTopY: 220 };
    const resolved = resolveEnemyStrikeApex(
      'road_bandit',
      'quick_slash',
      spriteRect,
      viewport,
      16,
    );
    const expectedX = 222 + ((58 + 0.5) / 64) * 156;
    const expectedY = 295 + ((7 + 0.5) / 64) * 156;
    expect(resolved.x).toBeCloseTo(expectedX, 4);
    expect(resolved.y).toBeCloseTo(expectedY, 4);
    expect(resolved.px).toBe(58);
    expect(resolved.py).toBe(7);
    expect(resolved.clamped).toBe(false);

    // 2. Clamping against top HUD safe floor for tall overhead weapons (Obsidian Warden)
    const highSpriteRect = { x: 110, y: 120, width: 182, height: 182 };
    const tightViewport = { width: 390, height: 640, hudSafeTopY: 160 };
    const clampedTop = resolveEnemyStrikeApex(
      'obsidian_warden',
      'citadel_breaker',
      highSpriteRect,
      tightViewport,
      18,
    );
    // Raw y = 120 + (6.5 / 64) * 182 = 138.48 < hudSafeTopY(160) + margin(26) = 186
    expect(clampedTop.y).toBe(186);
    expect(clampedTop.clamped).toBe(true);

    // 3. Clamping against right screen edge & zero-allocation out-param reuse
    const rightEdgeRect = { x: 290, y: 260, width: 156, height: 156 };
    const scratch: ResolvedStrikeApex = { x: 0, y: 0, px: 0, py: 0, clamped: false };
    const ret = resolveEnemyStrikeApex(
      'road_bandit',
      'quick_slash',
      rightEdgeRect,
      { width: 390, height: 640, hudSafeTopY: 120 },
      16,
      scratch,
    );
    expect(ret).toBe(scratch);
    // Raw x = 290 + (58.5 / 64) * 156 = 432.59 > 390 - 24 = 366
    expect(scratch.x).toBe(366);
    expect(scratch.clamped).toBe(true);
  });

  it('defines valid variant strike-apex anchors for all 15 alt attacks and all 5 Boss signature attacks (Slice 4.9)', () => {
    for (const enemy of ALL_ENEMIES) {
      const altAnchor = VARIANT_STRIKE_APEX_ANCHORS[`${enemy.id}:alt`];
      expect(altAnchor, `Missing :alt anchor for "${enemy.id}"`).toBeDefined();
      expect(Number.isInteger(altAnchor.px) && altAnchor.px >= 0 && altAnchor.px <= 63).toBe(true);
      expect(Number.isInteger(altAnchor.py) && altAnchor.py >= 0 && altAnchor.py <= 63).toBe(true);

      if (enemy.isBoss) {
        const sigAnchor = VARIANT_STRIKE_APEX_ANCHORS[`${enemy.id}:signature`];
        expect(sigAnchor, `Missing :signature anchor for boss "${enemy.id}"`).toBeDefined();
        expect(Number.isInteger(sigAnchor.px) && sigAnchor.px >= 0 && sigAnchor.px <= 63).toBe(true);
        expect(Number.isInteger(sigAnchor.py) && sigAnchor.py >= 0 && sigAnchor.py <= 63).toBe(true);
      }
    }

    // Variant resolution works when no move override exists (e.g., Iron Brute Overhead Crush -> alt)
    expect(getStrikeApexAnchor('iron_brute', 'delayed_crush', 'alt')).toEqual(
      VARIANT_STRIKE_APEX_ANCHORS['iron_brute:alt'],
    );
    expect(getStrikeApexAnchor('glacier_sovereign_boss', 'absolute_zero', 'signature')).toEqual(
      VARIANT_STRIKE_APEX_ANCHORS['glacier_sovereign_boss:signature'],
    );
  });

  it('enforces Slice 4.10 linear reticle timing, planted shake caps, zero normal-hit shake & enemyRecoilScale tuner', () => {
    expect(DEFAULT_FEEL_CONFIG.telegraphRingEaseExponent).toBe(1.0);
    expect(DEFAULT_FEEL_CONFIG.enemyRecoilScale).toBe(1.0);
    expect(TELEGRAPH_TUNING.targetRadius).toBe(12);
    expect(TELEGRAPH_TUNING.targetRadius + TELEGRAPH_TUNING.outerExpandRadius).toBe(38);
    expect(TELEGRAPH_TUNING.feintShudderAmp).toBeLessThanOrEqual(1.0);

    expect(SHAKE_TUNING.maxDesktopPx).toBeLessThanOrEqual(2.6);
    expect(SHAKE_TUNING.maxPortraitPx).toBeLessThanOrEqual(1.8);

    for (const profile of Object.values(WEAPON_FEEL_PROFILES)) {
      expect(profile.normalShakePx).toBe(0);
    }

    // Override, clamp, and reset enemyRecoilScale cleanly
    const clampedHigh = updateFeelOverrides({ enemyRecoilScale: 4.0 });
    expect(clampedHigh.enemyRecoilScale).toBe(1.5);
    expect(getFeelConfig().enemyRecoilScale).toBe(1.5);

    const clampedLow = updateFeelOverrides({ enemyRecoilScale: -1.0 });
    expect(clampedLow.enemyRecoilScale).toBe(0);

    const reset = resetFeelOverrides();
    expect(reset.enemyRecoilScale).toBe(1.0);
    expect(reset.telegraphRingEaseExponent).toBe(1.0);
  });

  it('renders sole strike-apex reticle across wind-up, feint, and sweet-spot with zero overhead pill/text, reclaimed top clearance, and zero shadowBlur', () => {
    expect(TELEGRAPH_TUNING.sweetSpotDefendSec).toBe(0.28);
    expect(TELEGRAPH_TUNING.sweetSpotDefendMaxSec).toBe(0.43);

    let shadowBlurTouched = false;
    let drawCalls = 0;
    let fillTextCalls = 0;
    let roundRectCalls = 0;
    const mockCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      roundRect: () => {
        roundRectCalls += 1;
      },
      stroke: () => {
        drawCalls += 1;
      },
      fill: () => {
        drawCalls += 1;
      },
      fillRect: () => {
        drawCalls += 1;
      },
      strokeRect: () => {
        drawCalls += 1;
      },
      fillText: () => {
        drawCalls += 1;
        fillTextCalls += 1;
      },
      strokeText: () => {},
      measureText: (t: string) => ({ width: t.length * 6 }),
      set shadowBlur(_v: number) {
        shadowBlurTouched = true;
      },
    } as unknown as CanvasRenderingContext2D;

    const loadout = computePlayerLoadout(createEmptyGrid());
    const boss = ALL_ENEMIES.find((e) => e.id === 'obsidian_warden')!;
    const combat = createCombatState(loadout, createCompanionSystem([]), 10, [boss]);
    const enemy = {
      ...combat.enemy!,
      distance: 0,
      phase: 'telegraph' as const,
      activeMove: boss.moves.find((m) => m.animVariant === 'signature') ?? boss.moves[0],
      phaseDurationSec: 1.0,
      phaseElapsedSec: 0.3,
      feintRemainingSec: 0,
      comboStep: 1 as const,
    };
    const outApex: ApexScreenSnapshot = { x: 0, y: 0, xNorm: 0, yNorm: 0, valid: false };

    // Realistic 640px melee bounds for Obsidian Warden (overhead py=5..6 weapon tip sits cleanly below HP/Status bar)
    const wardenBounds = {
      x: 119,
      y: 269.6,
      width: 182,
      height: 182,
      centerX: 210,
      scale: 1,
      hpBarTopY: 215.6,
      hudBottomY: 245.6, // Even with active status pills beneath the HP bar!
      valid: true,
    };

    // Phase A: Wind-up — tall overhead weapon apex sits directly on true sprite tip without clamping
    drawTelegraphOverlay(mockCtx, 420, 640, enemy, {
      bobClock: 0.5,
      highContrast: false,
      reducedMotion: false,
      enemyBounds: wardenBounds,
      outApex,
    });
    expect(outApex.valid).toBe(true);
    const expectedRawApexY = 269.6 + ((getStrikeApexAnchor('obsidian_warden', enemy.activeMove.id, enemy.activeMove.animVariant).py + 0.5) / 64) * 182;
    expect(outApex.y).toBeCloseTo(expectedRawApexY, 3);

    // Phase B: Feint freeze + High Contrast
    drawTelegraphOverlay(
      mockCtx,
      420,
      640,
      { ...enemy, feintRemainingSec: 0.2 },
      {
        bobClock: 0.5,
        highContrast: true,
        reducedMotion: false,
        enemyBounds: wardenBounds,
        outApex,
      },
    );

    // Phase C: Sweet-spot starburst (remaining = 0.20s <= 0.28s)
    drawTelegraphOverlay(
      mockCtx,
      420,
      640,
      { ...enemy, phaseElapsedSec: 0.8, feintRemainingSec: 0 },
      {
        bobClock: 0.6,
        highContrast: true,
        reducedMotion: true,
        enemyBounds: wardenBounds,
        outApex,
      },
    );

    // Confirm zero floating overhead wait/defend pills or text captions rendered
    expect(fillTextCalls).toBe(0);
    expect(roundRectCalls).toBe(0);

    // Dev-only showApexDebug toggle still renders debug coordinate label cleanly
    updateFeelOverrides({ showApexDebug: true });
    drawTelegraphOverlay(mockCtx, 420, 640, enemy, {
      bobClock: 0.6,
      highContrast: false,
      reducedMotion: false,
      enemyBounds: wardenBounds,
      outApex,
    });
    expect(fillTextCalls).toBe(1);
    resetFeelOverrides();

    // Apex Parry Starburst & Early Block Glint
    drawApexParryFlare(
      mockCtx,
      640,
      { active: true, x: outApex.x, y: outApex.y, perfect: true, heavy: true, elapsed: 0.05, duration: 0.22 },
      false,
    );
    drawApexParryFlare(
      mockCtx,
      640,
      { active: true, x: outApex.x, y: outApex.y, perfect: false, heavy: false, elapsed: 0.04, duration: 0.15 },
      true,
    );

    expect(drawCalls).toBeGreaterThan(20);
    expect(shadowBlurTouched).toBe(false);
  });

  it('draws a zero-text combo echo & twin diamond pips on Hit 1 of a 2-hit combo and collapses to single-hit silhouette on Hit 2', () => {
    const runPass = (comboStep: 0 | 1 | 2, hasFollowUp: boolean, reducedMotion: boolean) => {
      let strokeCalls = 0;
      let fillCalls = 0;
      let fillTextCalls = 0;
      let roundRectCalls = 0;
      let shadowBlurTouched = false;

      const mockCtx = {
        save: () => {},
        restore: () => {},
        translate: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arc: () => {},
        roundRect: () => {
          roundRectCalls += 1;
        },
        stroke: () => {
          strokeCalls += 1;
        },
        fill: () => {
          fillCalls += 1;
        },
        fillRect: () => {},
        strokeRect: () => {},
        fillText: () => {
          fillTextCalls += 1;
        },
        strokeText: () => {},
        measureText: (t: string) => ({ width: t.length * 6 }),
        set shadowBlur(_v: number) {
          shadowBlurTouched = true;
        },
      } as unknown as CanvasRenderingContext2D;

      const loadout = computePlayerLoadout(createEmptyGrid());
      const stalker = ALL_ENEMIES.find((e) => e.id === 'shadow_stalker')!;
      const combat = createCombatState(loadout, createCompanionSystem([]), 1, [stalker]);
      const baseMove = { ...stalker.moves[0], heavyImpact: false, followUpMoveId: hasFollowUp ? 'shadow_cut_2' : undefined };
      const enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph' as const,
        activeMove: baseMove,
        phaseDurationSec: 0.85,
        phaseElapsedSec: 0.25,
        feintRemainingSec: 0,
        comboStep,
      };

      drawTelegraphOverlay(mockCtx, 420, 640, enemy, {
        bobClock: 0.4,
        highContrast: false,
        reducedMotion,
      });

      return { strokeCalls, fillCalls, fillTextCalls, roundRectCalls, shadowBlurTouched };
    };

    const hit1 = runPass(1, true, false);
    const hit1Reduced = runPass(1, true, true);
    const hit2 = runPass(2, false, false);
    const single = runPass(0, false, false);

    // Hit 1 adds outer echo diamond (2 strokes) + twin bottom pips (2 strokes + 2 fills) with zero text/pills
    expect(hit1.strokeCalls).toBe(single.strokeCalls + 4);
    expect(hit1.fillCalls).toBe(single.fillCalls + 2);
    expect(hit1Reduced.strokeCalls).toBe(single.strokeCalls + 4);
    expect(hit1Reduced.fillCalls).toBe(single.fillCalls + 2);
    expect(hit1.fillTextCalls).toBe(0);
    expect(hit1.roundRectCalls).toBe(0);
    expect(hit1.shadowBlurTouched).toBe(false);

    // Hit 2 collapses identically back to a clean single-hit reticle
    expect(hit2.strokeCalls).toBe(single.strokeCalls);
    expect(hit2.fillCalls).toBe(single.fillCalls);
    expect(hit2.fillTextCalls).toBe(0);
    expect(hit2.roundRectCalls).toBe(0);
  });

  it('dampens ambient biome particles to subtle alpha (<= 0.34), compact size (<= 2.5px), softens center corridor, and disables under reducedMotion', () => {
    const pool = createAmbientParticlePool();
    expect(pool).toHaveLength(PARTICLE_TUNING.ambientPoolCount);
    expect(PARTICLE_TUNING.ambientPoolCount).toBeLessThanOrEqual(12);
    expect(PARTICLE_TUNING.ambientDenseBiomeCount).toBeLessThanOrEqual(10);

    const runWeatherPass = (
      biomeId: 'twilight_road' | 'blighted_mire' | 'ashen_wastes' | 'frostspire_keep' | 'iron_citadel',
      reducedMotion: boolean,
      customPool = pool,
    ) => {
      let drawCount = 0;
      let maxAlpha = 0;
      let maxDim = 0;
      let currentAlpha = 1;
      let shadowBlurTouched = false;

      const mockCtx = {
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        arc: (_x: number, _y: number, r: number) => {
          maxDim = Math.max(maxDim, r * 2);
        },
        fill: () => {
          drawCount += 1;
          maxAlpha = Math.max(maxAlpha, currentAlpha);
        },
        fillRect: (_x: number, _y: number, rw: number, rh: number) => {
          drawCount += 1;
          maxDim = Math.max(maxDim, rw, rh);
          maxAlpha = Math.max(maxAlpha, currentAlpha);
        },
        set globalAlpha(v: number) {
          currentAlpha = v;
        },
        get globalAlpha() {
          return currentAlpha;
        },
        set shadowBlur(_v: number) {
          shadowBlurTouched = true;
        },
      } as unknown as CanvasRenderingContext2D;

      drawBiomeWeather(mockCtx, 420, 640, customPool, biomeId, DEFAULT_BIOME_PALETTE, reducedMotion);
      return { drawCount, maxAlpha, maxDim, shadowBlurTouched };
    };

    for (const biome of [
      'twilight_road',
      'blighted_mire',
      'ashen_wastes',
      'frostspire_keep',
      'iron_citadel',
    ] as const) {
      const normal = runWeatherPass(biome, false);
      const expectedCap =
        biome === 'frostspire_keep' || biome === 'ashen_wastes'
          ? PARTICLE_TUNING.ambientDenseBiomeCount
          : PARTICLE_TUNING.ambientPoolCount;
      expect(normal.drawCount).toBe(expectedCap);
      expect(normal.maxAlpha).toBeLessThanOrEqual(PARTICLE_TUNING.ambientAlphaMax + 0.001);
      expect(normal.maxDim).toBeLessThanOrEqual(PARTICLE_TUNING.ambientSizeMaxPx + 0.001);
      expect(normal.shadowBlurTouched).toBe(false);

      // Reduced motion disables ambient biome weather completely
      const reduced = runWeatherPass(biome, true);
      expect(reduced.drawCount).toBe(0);
    }

    // Verify central enemy corridor attenuation (0.35x) on a dead-center particle
    const centeredPool = [{ xNorm: 0.5, yNorm: 0.45, vxNorm: 0, vyNorm: 0, size: 1.5, phase: 0 }];
    const centered = runWeatherPass('ashen_wastes', false, centeredPool);
    expect(centered.drawCount).toBe(1);
    expect(centered.maxAlpha).toBeLessThanOrEqual(
      PARTICLE_TUNING.ambientAlphaMax * PARTICLE_TUNING.ambientCenterCorridorAttenuation + 0.001,
    );
  });
});
