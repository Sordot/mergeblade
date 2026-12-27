import { describe, expect, it } from 'vitest';
import { FLOATING_TEXT_TUNING } from '../combat/constants';
import {
  computeFloatingTextPopScale,
  createFloatingTextState,
  resetFloatingTextState,
  setVerdictBanner,
  spawnCoalescedFlankTick,
  spawnDamageNumber,
  updateFloatingTextState,
} from '../combat/floatingText';

describe('renderer floatingText zoning, coalescing & verdict banner', () => {
  it('places primary damage numbers strictly on the right flank with >= 24px lane separation', () => {
    const state = createFloatingTextState();

    spawnDamageNumber(state, '-24', '#ffffff', 'standard');
    spawnDamageNumber(state, 'CRIT -52!', '#ffe793', 'major');
    spawnDamageNumber(state, '-19', '#ffffff', 'standard');

    expect(state.floatingTexts).toHaveLength(3);
    for (const ft of state.floatingTexts) {
      expect(ft.lane).toBe('damage_right');
      expect(ft.xNorm).toBeGreaterThanOrEqual(0.67);
    }

    for (let i = 0; i < state.floatingTexts.length; i++) {
      for (let j = i + 1; j < state.floatingTexts.length; j++) {
        const dy = Math.abs(state.floatingTexts[i].yNorm - state.floatingTexts[j].yNorm);
        expect(dy).toBeGreaterThanOrEqual(FLOATING_TEXT_TUNING.minLaneSeparationYNorm - 1e-6);
      }
    }
  });

  it('caps full-opacity damage numbers at MAX_ACTIVE_DAMAGE_NUMBERS (5) and expedites fade on overflow', () => {
    const state = createFloatingTextState();

    for (let i = 0; i < 9; i++) {
      spawnDamageNumber(state, `-${10 + i}`, '#ffffff', 'standard');
    }

    const damageTexts = state.floatingTexts.filter(
      (ft) => ft.lane === 'damage_right' || ft.lane === 'tick_left',
    );
    const fullOpacityDamage = damageTexts.filter(
      (ft) => ft.elapsed / ft.duration < FLOATING_TEXT_TUNING.fadeStartProgress,
    );
    // At most 5 full-opacity damage numbers; at most 1 fast-fading overflow slot
    expect(fullOpacityDamage.length).toBeLessThanOrEqual(
      FLOATING_TEXT_TUNING.maxActiveDamageNumbers,
    );
    expect(damageTexts.length).toBeLessThanOrEqual(FLOATING_TEXT_TUNING.maxActiveDamageNumbers + 1);
    expect(damageTexts[0].elapsed).toBeGreaterThanOrEqual(damageTexts[0].duration * 0.72);
  });

  it('coalesces matching flank ticks within 180ms and spawns a new entry after 180ms', () => {
    const state = createFloatingTextState();

    spawnCoalescedFlankTick(state, 'tick_left', 'status_burn', '🔥 -', '', 8, '#fb923c', 'micro');
    updateFloatingTextState(state, 0.1);
    spawnCoalescedFlankTick(state, 'tick_left', 'status_burn', '🔥 -', '', 12, '#fb923c', 'micro');

    expect(state.floatingTexts).toHaveLength(1);
    expect(state.floatingTexts[0].text).toBe('🔥 -20');
    expect(state.floatingTexts[0].numericValue).toBe(20);
    expect(state.floatingTexts[0].xNorm).toBeLessThan(0.35);

    // Advance past the 180ms coalesce window so a new tick creates a distinct popup
    updateFloatingTextState(state, 0.2);
    spawnCoalescedFlankTick(state, 'tick_left', 'status_burn', '🔥 -', '', 7, '#fb923c', 'micro');
    expect(state.floatingTexts).toHaveLength(2);
    expect(state.floatingTexts[1].text).toBe('🔥 -7');
  });

  it('protects higher-priority verdict banners during their 180ms peak and allows escalation', () => {
    const state = createFloatingTextState();

    setVerdictBanner(state, 'GUARD CRUSH!', '#fb7185', '#ef4444', 'rgba(69,10,18,0.95)', 3, 0.78);
    expect(state.verdictBanner?.text).toBe('GUARD CRUSH!');

    // Lower-priority banner within 180ms peak is ignored
    updateFloatingTextState(state, 0.08);
    setVerdictBanner(state, 'BLOCK', '#67e8f9', '#38bdf8', 'rgba(12,34,58,0.92)', 1, 0.6);
    expect(state.verdictBanner?.text).toBe('GUARD CRUSH!');

    // After 180ms peak, replacement succeeds; reset clears cleanly
    updateFloatingTextState(state, 0.12);
    setVerdictBanner(state, 'PARRY!', '#ffe793', '#f5c84c', 'rgba(68,43,9,0.92)', 2, 0.72);
    expect(state.verdictBanner?.text).toBe('PARRY!');

    resetFloatingTextState(state);
    expect(state.verdictBanner).toBeNull();
    expect(state.floatingTexts).toHaveLength(0);
  });

  it('computes punchy elastic pop-in scale for crit/major vs standard hits and bypasses under reducedMotion', () => {
    // Major / Crit hits overshoot from 0.65 -> 1.38 -> 1.0 over 85ms
    expect(computeFloatingTextPopScale(0, 'major', false)).toBeCloseTo(0.65, 3);
    expect(computeFloatingTextPopScale(0, 'crit', false)).toBeCloseTo(0.65, 3);
    const critPeak = computeFloatingTextPopScale(
      FLOATING_TEXT_TUNING.popInDurationSec * 0.52,
      'crit',
      false,
    );
    expect(critPeak).toBeCloseTo(1.38, 2);
    expect(computeFloatingTextPopScale(FLOATING_TEXT_TUNING.popInDurationSec, 'major', false)).toBe(
      1,
    );

    // Standard hits overshoot gently from 0.80 -> 1.18 -> 1.0
    expect(computeFloatingTextPopScale(0, 'standard', false)).toBeCloseTo(0.8, 3);
    const stdPeak = computeFloatingTextPopScale(
      FLOATING_TEXT_TUNING.popInDurationSec * 0.52,
      'standard',
      false,
    );
    expect(stdPeak).toBeCloseTo(1.18, 2);

    // Reduced Motion always snaps straight to 1.0 and disables ballistic horizontal kick
    expect(computeFloatingTextPopScale(0, 'major', true)).toBe(1);
    expect(computeFloatingTextPopScale(0.04, 'crit', true)).toBe(1);

    const state = createFloatingTextState();
    spawnDamageNumber(state, '★ 84!', '#ffe793', 'crit');
    const xBefore = state.floatingTexts[0].xNorm;
    updateFloatingTextState(state, 0.05, true);
    expect(state.floatingTexts[0].xNorm).toBe(xBefore);

    updateFloatingTextState(state, 0.05, false);
    expect(state.floatingTexts[0].xNorm).toBeGreaterThan(xBefore);
  });
});
