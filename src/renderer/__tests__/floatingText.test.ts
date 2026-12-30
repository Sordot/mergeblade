import { describe, expect, it } from 'vitest';
import { FLOATING_TEXT_TUNING } from '../combat/constants';
import {
  MAX_FLOATING_TEXTS,
  computeFloatingTextPopScale,
  createFloatingTextState,
  resetFloatingTextState,
  setVerdictBanner,
  spawnAbilityDamageText,
  spawnBasicDamageText,
  spawnCompanionDamageText,
  spawnDotTickText,
  spawnHeroDamageText,
  spawnPlayerVitalityText,
  updateFloatingTextState,
  type FctAnchorContext,
} from '../combat/floatingText';

const DEFAULT_ANCHOR: FctAnchorContext = {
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

describe('renderer floatingText 5-lane hierarchy, coalescing & verdict banner', () => {
  it('assigns basic hits to the upper-right lane and hero crits/punish to the center-high peak lane', () => {
    const state = createFloatingTextState();

    const basic = spawnBasicDamageText(state, 24, DEFAULT_ANCHOR);
    const crit = spawnHeroDamageText(state, 52, 'crit', DEFAULT_ANCHOR);
    const punish = spawnHeroDamageText(state, 68, 'punish', DEFAULT_ANCHOR);
    const punishCrit = spawnHeroDamageText(state, 114, 'punish_crit', DEFAULT_ANCHOR);

    expect(state.activeCount).toBe(4);
    expect(basic.lane).toBe('basic_right');
    expect(basic.x).toBeGreaterThanOrEqual(640 + 18);

    expect(crit.lane).toBe('hero_center');
    expect(crit.kicker).toBe('CRIT');
    expect(punish.kicker).toBe('PUNISH');
    expect(punishCrit.kicker).toBe('PUNISH CRIT');
    expect(punishCrit.fontPx).toBe(23);
    expect(punishCrit.rimColor).toBe('#f5c84c');
  });

  it('caps the pre-allocated ring buffer cleanly at MAX_FLOATING_TEXTS (28) with zero array growth', () => {
    const state = createFloatingTextState();
    expect(state.slots).toHaveLength(MAX_FLOATING_TEXTS);
    expect(MAX_FLOATING_TEXTS).toBe(28);

    for (let i = 0; i < 64; i++) {
      spawnBasicDamageText(state, 10 + i, DEFAULT_ANCHOR);
    }

    expect(state.slots).toHaveLength(MAX_FLOATING_TEXTS);
    expect(state.activeCount).toBe(MAX_FLOATING_TEXTS);
    expect(state.slots.filter((s) => s.active)).toHaveLength(MAX_FLOATING_TEXTS);
  });

  it('coalesces matching elemental DOT ticks within 180ms on the left flank and separates after 180ms', () => {
    const state = createFloatingTextState();

    const first = spawnDotTickText(state, 'burn', 8, DEFAULT_ANCHOR);
    updateFloatingTextState(state, 0.1, false);
    const coalesced = spawnDotTickText(state, 'burn', 12, DEFAULT_ANCHOR);

    expect(coalesced).toBe(first);
    expect(state.activeCount).toBe(1);
    expect(first.lane).toBe('dot_left');
    expect(first.pip).toBe('burn_diamond');
    expect(first.text).toBe('-20');
    expect(first.numericValue).toBe(20);
    expect(first.x).toBeLessThan(640 - 30);

    // Advance past the 180ms coalesce window so a new tick creates a distinct slot
    updateFloatingTextState(state, 0.2, false);
    const second = spawnDotTickText(state, 'burn', 7, DEFAULT_ANCHOR);
    expect(second).not.toBe(first);
    expect(state.activeCount).toBe(2);
    expect(second.text).toBe('-7');
  });

  it('places companion hits on the lower-right flank and player vitality in the lower HUD band', () => {
    const state = createFloatingTextState();

    const pet = spawnCompanionDamageText(state, 18, DEFAULT_ANCHOR);
    const heal = spawnPlayerVitalityText(state, 'heal', 22, DEFAULT_ANCHOR);
    const shd = spawnPlayerVitalityText(state, 'shield', 14, DEFAULT_ANCHOR);
    const dmg = spawnPlayerVitalityText(state, 'player_hp', 31, DEFAULT_ANCHOR);

    expect(pet.lane).toBe('companion_right');
    expect(pet.pip).toBe('companion_chev');
    expect(pet.x).toBeGreaterThan(640 + 30);

    expect(heal.lane).toBe('player_vitality');
    expect(heal.text).toBe('+22 HP');
    expect(heal.y).toBeGreaterThanOrEqual(DEFAULT_ANCHOR.viewportH * 0.68);

    expect(shd.text).toBe('+14 SHD');
    expect(shd.y).toBeGreaterThanOrEqual(DEFAULT_ANCHOR.viewportH * 0.68);

    expect(dmg.text).toBe('-31');
    expect(dmg.vy).toBeGreaterThan(0); // downward drop-kick on incoming player damage
  });

  it('protects higher-priority verdict banners during their 180ms peak and resets cleanly', () => {
    const state = createFloatingTextState();

    setVerdictBanner(state, 'GUARD BREAK!', '#fb7185', '#ef4444', 'rgba(69,10,18,0.95)', 3, 0.78);
    expect(state.verdictBanner?.text).toBe('GUARD BREAK!');

    // Lower-priority banner within 180ms peak is ignored
    updateFloatingTextState(state, 0.08, false);
    setVerdictBanner(state, 'BLOCKED', '#67e8f9', '#38bdf8', 'rgba(12,34,58,0.92)', 1, 0.6);
    expect(state.verdictBanner?.text).toBe('GUARD BREAK!');

    // After 180ms peak, replacement succeeds; reset clears cleanly
    updateFloatingTextState(state, 0.12, false);
    setVerdictBanner(state, 'PERFECT!', '#ffe793', '#f5c84c', 'rgba(68,43,9,0.92)', 2, 0.72);
    expect(state.verdictBanner?.text).toBe('PERFECT!');

    resetFloatingTextState(state);
    expect(state.verdictBanner).toBeNull();
    expect(state.activeCount).toBe(0);
    expect(state.slots.every((s) => !s.active)).toBe(true);
  });

  it('computes elastic pop-in scale for Crits/Abilities and locks to 1.0 + linear drift under reducedMotion', () => {
    // Hero Crits/Punish peak at 1.38x over 110ms
    expect(computeFloatingTextPopScale(0, 1.38, 0.11, false)).toBeCloseTo(0.68, 2);
    expect(computeFloatingTextPopScale(0.11 * 0.45, 1.38, 0.11, false)).toBeCloseTo(1.38, 2);
    expect(computeFloatingTextPopScale(0.11, 1.38, 0.11, false)).toBe(1);

    // Abilities peak at 1.32x over 100ms
    expect(computeFloatingTextPopScale(0.1 * 0.45, 1.32, 0.1, false)).toBeCloseTo(1.32, 2);

    // Reduced Motion always snaps straight to 1.0 and uses steady upward linear drift
    expect(computeFloatingTextPopScale(0, 1.38, 0.11, true)).toBe(1);
    expect(computeFloatingTextPopScale(0.05, 1.38, 0.11, true)).toBe(1);

    const state = createFloatingTextState();
    const slot = spawnAbilityDamageText(state, 96, '#ffe793', DEFAULT_ANCHOR, {
      flurryHitIndex: 4,
      isCrit: true,
    });
    const xBefore = slot.x;
    const yBefore = slot.y;
    updateFloatingTextState(state, 0.1, true);
    expect(slot.x).toBe(xBefore);
    expect(slot.y).toBeCloseTo(yBefore + FLOATING_TEXT_TUNING.reducedMotionDriftVyPx * 0.1, 3);
  });
});
