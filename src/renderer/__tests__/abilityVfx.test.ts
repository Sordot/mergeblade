import { describe, expect, it, vi } from 'vitest';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionSystem,
  createEmptyGrid,
  type HeroClassId,
  type WeaponVisualArchetype,
} from '../../engine';
import { CombatCanvasRenderer } from '../combatCanvas';
import * as abilityModule from '../combat/abilityVfxRenderer';
import {
  createAbilityVfxState,
  drawAbilityVfxOverlay,
  drawEnemyUltimateDebuffVisuals,
  triggerFlurrySlashVfx,
  triggerUltimateCastVfx,
  triggerWeaponSpecialVfx,
  updateAbilityVfxState,
} from '../combat/abilityVfxRenderer';
import { drawEnemy } from '../combat/enemyRenderer';
import * as telegraphModule from '../combat/telegraphRenderer';
import type { EnemyGhostHpState, RenderedEnemyBounds } from '../combat/types';

const ALL_CLASSES: readonly HeroClassId[] = ['vanguard', 'skirmisher', 'runesmith'];
const ALL_WEAPONS: readonly WeaponVisualArchetype[] = [
  'dagger',
  'sword',
  'axe',
  'warhammer',
  'greatsword',
  'arcane_staff',
  'unarmed',
];

function createAbilitySpyContext() {
  let drawCalls = 0;
  let shadowBlurTouched = false;
  let gradientCalls = 0;
  const labelsDrawn: string[] = [];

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
      labelsDrawn.push(text);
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
    labelsDrawn,
  };
}

describe('Class Ultimates & Weapon Specials Canvas VFX (abilityVfxRenderer)', () => {
  it('renders all 3 Class Ultimates, 5 Flurry cross-slashes, 6 Weapon Specials, Stun halo, Sunder crackle & status pills with 0 shadowBlur or gradient allocations', () => {
    const spy = createAbilitySpyContext();
    const loadout = computePlayerLoadout(createEmptyGrid());
    const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
    const enemy = {
      ...combat.enemy!,
      distance: 0,
      stunRemainingSec: 1.8,
      sunderRemainingSec: 4.5,
      sunderDamageTakenMult: 1.25,
      sunderAttackIntervalMult: 1.35,
      statuses: {
        ...combat.enemy!.statuses,
        bleedStacks: 5,
        bleedRemainingSec: 4.0,
      },
    };
    const bounds: RenderedEnemyBounds = {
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
    const ghostHp: EnemyGhostHpState = {
      enemyId: enemy.instanceId,
      ghostHpRatio: 1,
      lastHpRatio: 1,
      holdSec: 0,
    };

    // 1. Enemy status pills for STUNNED, SUNDER, and BLEED ×5 (standard & high-contrast)
    for (const hc of [false, true]) {
      drawEnemy(spy.ctx, 420, 640, {
        enemy,
        bobClock: 0.8,
        enemyFlashRemainingSec: 0,
        enemyHitAnimRemainingSec: 0,
        enemyRecoilRemainingSec: 0,
        enemyStrikeAnimRemainingSec: 0,
        enemyStaggerAnimRemainingSec: 0,
        knockdownSquashRemainingSec: 0.1,
        blockWindowBonusSec: 0,
        ghostHp,
        isPunishActive: true,
        punishMultiplier: 1.5,
        reducedMotion: false,
        highContrast: hc,
        outBounds: bounds,
      });
    }
    expect(spy.labelsDrawn.some((t) => t.includes('STUNNED'))).toBe(true);
    expect(spy.labelsDrawn.some((t) => t.includes('SUNDER') || t.includes('SND+25%'))).toBe(true);
    expect(spy.labelsDrawn.some((t) => t.includes('×5'))).toBe(true);

    // 2. All 3 Class Ultimates + 5 Flurry hits across full motion & reducedMotion
    for (const reducedMotion of [false, true]) {
      drawEnemyUltimateDebuffVisuals(spy.ctx, 420, 640, enemy, bounds, 1.4, reducedMotion);

      for (const heroClassId of ALL_CLASSES) {
        const vfx = createAbilityVfxState();
        triggerUltimateCastVfx(vfx, heroClassId);
        if (heroClassId === 'skirmisher') {
          for (let h = 0; h < 5; h++) {
            triggerFlurrySlashVfx(vfx, h, h === 4);
          }
        }
        for (const frac of [0.05, 0.25, 0.65]) {
          vfx.ultimateElapsedSec = vfx.ultimateDurationSec * frac;
          drawAbilityVfxOverlay(spy.ctx, 420, 640, vfx, enemy, bounds, reducedMotion);
        }
        const drip = updateAbilityVfxState(vfx, 0.45, true, reducedMotion);
        expect(drip).toBe(!reducedMotion);
      }

      // 3. All 6 Weapon Specials (+ unarmed fallback)
      for (const archetype of ALL_WEAPONS) {
        const vfx = createAbilityVfxState();
        triggerWeaponSpecialVfx(vfx, archetype, true);
        vfx.specialElapsedSec = vfx.specialDurationSec * 0.35;
        drawAbilityVfxOverlay(spy.ctx, 420, 640, vfx, enemy, bounds, reducedMotion);
      }
    }

    expect(spy.getDrawCalls()).toBeGreaterThan(200);
    expect(spy.wasShadowBlurTouched()).toBe(false);
    expect(spy.getGradientCalls()).toBe(0);
  });

  it('draws debuff visuals and Special/Ultimate overlays strictly BEFORE drawTelegraphOverlay', () => {
    const callOrder: string[] = [];
    const debuffSpy = vi
      .spyOn(abilityModule, 'drawEnemyUltimateDebuffVisuals')
      .mockImplementation((...args) => {
        callOrder.push('debuffVisuals');
        return args.length as unknown as void;
      });
    const overlaySpy = vi
      .spyOn(abilityModule, 'drawAbilityVfxOverlay')
      .mockImplementation((...args) => {
        callOrder.push('abilityOverlay');
        return args.length as unknown as void;
      });
    const telegraphSpy = vi
      .spyOn(telegraphModule, 'drawTelegraphOverlay')
      .mockImplementation((...args) => {
        callOrder.push('telegraphOverlay');
        return args.length as unknown as void;
      });

    try {
      const loadout = computePlayerLoadout(createEmptyGrid(), 'runesmith');
      const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
      combat.enemy = {
        ...combat.enemy!,
        distance: 0,
        phase: 'telegraph',
        phaseElapsedSec: 0.4,
        sunderRemainingSec: 5.0,
      };

      const spy = createAbilitySpyContext();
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
        renderer.ingestEvents([
          {
            type: 'ultimate_cast',
            heroClassId: 'runesmith',
            abilityName: 'Lightning Strike',
            weaponArchetype: 'warhammer',
            damage: 110,
            crit: true,
            isPunish: false,
            shieldGain: 5,
            debuffDurationSec: 6.0,
          },
        ]);
        renderer.render(fakeCanvas, combat, false, undefined, {
          biomeId: 'twilight_road',
          reducedMotion: false,
        });
      } finally {
        (globalThis as { window?: unknown }).window = prevWindow;
      }

      expect(callOrder).toEqual(['debuffVisuals', 'abilityOverlay', 'telegraphOverlay']);
      expect(spy.wasShadowBlurTouched()).toBe(false);
    } finally {
      debuffSpy.mockRestore();
      overlaySpy.mockRestore();
      telegraphSpy.mockRestore();
    }
  });
});
