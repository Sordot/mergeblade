import { WAVES_PER_BIOME, type CombatState } from '../../engine';
import { FLOATING_TEXT_TUNING, getRefScale, TIMING_TUNING } from './constants';
import type {
  FloatingText,
  FloatingTextLane,
  FloatingTextPipKind,
  FloatingTextState,
  RenderedEnemyBounds,
  ScreenFlashState,
} from './types';

export const MAX_FLOATING_TEXTS = FLOATING_TEXT_TUNING.maxSlots;

// Bounded measureText width cache cleared on canvas resize (zero per-frame allocations)
const MAX_TEXT_MEASURE_CACHE = 128;
const textWidthCache = new Map<string, number>();
let lastMeasureViewportKey = '';

// Cached gradients for Wave Outro / Hit Vignette only (zero gradients inside drawFloatingCombatText)
let cachedOutroWidth = -1;
let cachedOutroRibbonGrad: CanvasGradient | null = null;
let cachedOutroLineGrad: CanvasGradient | null = null;
let cachedVignetteKey = '';
let cachedVignetteGrad: CanvasGradient | null = null;

export interface FctAnchorContext {
  viewportW: number;
  viewportH: number;
  enemyBounds?: Readonly<RenderedEnemyBounds> | null;
}

export function invalidateFloatingTextCaches(): void {
  textWidthCache.clear();
  cachedOutroWidth = -1;
  cachedOutroRibbonGrad = null;
  cachedOutroLineGrad = null;
  cachedVignetteKey = '';
  cachedVignetteGrad = null;
}

function measureTextWidthCached(
  ctx: CanvasRenderingContext2D,
  font: string,
  text: string,
  viewportKey: string,
): number {
  if (viewportKey !== lastMeasureViewportKey) {
    textWidthCache.clear();
    lastMeasureViewportKey = viewportKey;
  }
  const cacheKey = `${font}|${text}`;
  const hit = textWidthCache.get(cacheKey);
  if (hit !== undefined) return hit;

  const width = ctx.measureText(text).width;
  if (textWidthCache.size >= MAX_TEXT_MEASURE_CACHE) {
    textWidthCache.clear();
  }
  textWidthCache.set(cacheKey, width);
  return width;
}

export function createFloatingTextState(): FloatingTextState {
  const slots: FloatingText[] = new Array<FloatingText>(MAX_FLOATING_TEXTS);
  for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
    slots[i] = {
      active: false,
      text: '',
      kicker: '',
      lane: 'basic_right',
      tier: 'basic',
      pip: 'none',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      gravity: 0,
      color: '#f8f4ff',
      rimColor: '',
      fontPx: 15,
      strokePx: 3.6,
      popPeakScale: 1,
      popDurationSec: 0.08,
      fadeTailSec: 0.18,
      elapsed: 0,
      duration: 0.6,
      coalesceKey: '',
      coalescePrefix: '',
      coalesceSuffix: '',
      numericValue: 0,
      hasNumericValue: false,
    };
  }
  return {
    slots,
    overwriteCursor: 0,
    activeCount: 0,
    verdictBanner: null,
    basicLaneCursor: 0,
    heroLaneCursor: 0,
    dotLaneCursor: 0,
    companionLaneCursor: 0,
  };
}

export function resetFloatingTextState(state: FloatingTextState): void {
  for (let i = 0; i < state.slots.length; i++) {
    state.slots[i].active = false;
    state.slots[i].elapsed = 0;
  }
  state.overwriteCursor = 0;
  state.activeCount = 0;
  state.verdictBanner = null;
  state.basicLaneCursor = 0;
  state.heroLaneCursor = 0;
  state.dotLaneCursor = 0;
  state.companionLaneCursor = 0;
}

/**
 * Computes snappy elastic scale-punch for combat text (`1.38x -> 1.0x` on Crits/Punish,
 * `1.32x -> 1.0x` on Specials/Ultimates, `1.14x -> 1.0x` on Basic hits; strictly `1.0x` under reducedMotion).
 */
export function computeFloatingTextPopScale(
  elapsedSec: number,
  popPeakScale: number,
  popDurationSec: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion || popPeakScale <= 1 || popDurationSec <= 0 || elapsedSec < 0 || elapsedSec >= popDurationSec) {
    return 1;
  }
  const p = elapsedSec / popDurationSec;
  const startScale = popPeakScale >= 1.3 ? 0.68 : 0.84;
  const peakAt = 0.45;
  if (p < peakAt) {
    return startScale + (p / peakAt) * (popPeakScale - startScale);
  }
  return popPeakScale - ((p - peakAt) / (1 - peakAt)) * (popPeakScale - 1);
}

function resolveEnemyCenter(anchor: FctAnchorContext): {
  cx: number;
  midY: number;
  hpTopY: number;
  refScale: number;
} {
  const refScale = getRefScale(anchor.viewportH);
  const b = anchor.enemyBounds;
  if (b && b.valid) {
    return {
      cx: b.centerX,
      midY: b.y + b.height * 0.48,
      hpTopY: b.hpBarTopY,
      refScale,
    };
  }
  return {
    cx: anchor.viewportW * 0.5,
    midY: anchor.viewportH * 0.47,
    hpTopY: anchor.viewportH * 0.28,
    refScale,
  };
}

/**
 * Acquires an inactive slot from the fixed 28-entry ring buffer or recycles the
 * oldest active slot cleanly (zero runtime heap allocations).
 */
function acquireRingSlot(state: FloatingTextState): FloatingText {
  const slots = state.slots;
  for (let i = 0; i < slots.length; i++) {
    if (!slots[i].active) {
      state.activeCount += 1;
      return slots[i];
    }
  }
  // Pool full: recycle oldest active slot (FIFO round-robin tie-break on same-frame bursts)
  const len = slots.length;
  let oldestIdx = state.overwriteCursor % len;
  let maxAgeRatio = slots[oldestIdx].elapsed / Math.max(0.01, slots[oldestIdx].duration);
  for (let offset = 1; offset < len; offset++) {
    const idx = (state.overwriteCursor + offset) % len;
    const ratio = slots[idx].elapsed / Math.max(0.01, slots[idx].duration);
    if (ratio > maxAgeRatio) {
      maxAgeRatio = ratio;
      oldestIdx = idx;
    }
  }
  state.overwriteCursor = (oldestIdx + 1) % len;
  return slots[oldestIdx];
}

/**
 * Zero-allocation anti-overlap nudge: scans same-lane active slots spawned within
 * the last `150ms`; if another sits within `20px` vertically and `34px` horizontally,
 * nudges initial `y` upward by `18px` with alternating `±10px` horizontal jitter.
 */
function applyAntiOverlapNudge(
  state: FloatingTextState,
  lane: FloatingTextLane,
  baseX: number,
  baseY: number,
  minY: number,
  viewportW: number,
  refScale: number,
): { x: number; y: number } {
  const slots = state.slots;
  const minDy = FLOATING_TEXT_TUNING.antiOverlapMinDyPx * refScale;
  const minDx = FLOATING_TEXT_TUNING.antiOverlapMinDxPx * refScale;
  const nudgeY = FLOATING_TEXT_TUNING.antiOverlapNudgeYPx * refScale;
  const jitterX = FLOATING_TEXT_TUNING.antiOverlapJitterXPx * refScale;

  let x = baseX;
  let y = baseY;
  for (let attempt = 0; attempt < 5; attempt++) {
    let collides = false;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s.active || s.lane !== lane) continue;
      if (s.elapsed > FLOATING_TEXT_TUNING.antiOverlapWindowSec) continue;
      if (Math.abs(s.y - y) < minDy && Math.abs(s.x - x) < minDx) {
        collides = true;
        break;
      }
    }
    if (!collides) break;
    y = Math.max(minY, y - nudgeY);
    x += (attempt & 1) === 0 ? jitterX : -jitterX;
  }

  const clampedX = Math.max(24, Math.min(viewportW - 24, x));
  return { x: clampedX, y: Math.max(minY, y) };
}

function tryCoalesceSlot(
  state: FloatingTextState,
  lane: FloatingTextLane,
  coalesceKey: string,
  prefix: string,
  suffix: string,
  amount: number,
): FloatingText | null {
  if (!coalesceKey) return null;
  const slots = state.slots;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (
      s.active &&
      s.lane === lane &&
      s.coalesceKey === coalesceKey &&
      s.hasNumericValue &&
      s.elapsed <= FLOATING_TEXT_TUNING.tickCoalesceWindowSec
    ) {
      s.numericValue += amount;
      s.text = `${s.coalescePrefix || prefix}${s.numericValue}${s.coalesceSuffix || suffix}`;
      s.elapsed = Math.min(s.elapsed, 0.04);
      return s;
    }
  }
  return null;
}

/**
 * Tier 1 — Basic Weapon Hits (Enemy Upper-Right Torso Lane, `enemyCenterX + 18..42px`).
 */
export function spawnBasicDamageText(
  state: FloatingTextState,
  amount: number,
  anchor: FctAnchorContext,
): FloatingText {
  const { cx, midY, refScale } = resolveEnemyCenter(anchor);
  const idx = state.basicLaneCursor++ % 3;
  const rawX = cx + (18 + idx * 12) * refScale;
  const rawY = midY - (10 + (idx === 1 ? 8 : 0)) * refScale;
  const pos = applyAntiOverlapNudge(
    state,
    'basic_right',
    rawX,
    rawY,
    Math.max(48, anchor.viewportH * 0.2),
    anchor.viewportW,
    refScale,
  );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.text = `-${amount}`;
  slot.kicker = '';
  slot.lane = 'basic_right';
  slot.tier = 'basic';
  slot.pip = 'none';
  slot.x = pos.x;
  slot.y = pos.y;
  slot.vx = (26 + idx * 11) * refScale;
  slot.vy = -66 * refScale;
  slot.gravity = 155 * refScale;
  slot.color = '#f8f4ff';
  slot.rimColor = '';
  slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx.basic;
  slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.basic;
  slot.popPeakScale = 1.14;
  slot.popDurationSec = 0.08;
  slot.fadeTailSec = 0.18;
  slot.elapsed = 0;
  slot.duration = 0.6;
  slot.coalesceKey = '';
  slot.coalescePrefix = '';
  slot.coalesceSuffix = '';
  slot.numericValue = amount;
  slot.hasNumericValue = true;
  return slot;
}

/**
 * Tier 2 — Crits, `1.5x` Punish Counters, & Combined Punish Crits (Hero Center-High Peak Lane).
 */
export function spawnHeroDamageText(
  state: FloatingTextState,
  amount: number,
  variant: 'crit' | 'punish' | 'punish_crit',
  anchor: FctAnchorContext,
): FloatingText {
  const { cx, midY, hpTopY, refScale } = resolveEnemyCenter(anchor);
  const idx = state.heroLaneCursor++ % 3;
  const lateral = (idx - 1) * 14 * refScale;
  const safeMinY = Math.max(48 * refScale, hpTopY + 26 * refScale);
  const rawX = cx + lateral;
  const rawY = Math.max(safeMinY, midY - 26 * refScale);
  const pos = applyAntiOverlapNudge(
    state,
    'hero_center',
    rawX,
    rawY,
    safeMinY,
    anchor.viewportW,
    refScale,
  );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.text = `${amount}!`;
  slot.kicker =
    variant === 'punish_crit' ? 'PUNISH CRIT' : variant === 'punish' ? 'PUNISH' : 'CRIT';
  slot.lane = 'hero_center';
  slot.tier = variant;
  slot.pip = 'crit_diamond';
  slot.x = pos.x;
  slot.y = pos.y;
  slot.vx = (idx - 1) * 12 * refScale;
  slot.vy = -78 * refScale;
  slot.gravity = 112 * refScale;
  slot.color =
    variant === 'punish_crit' ? '#fffbeb' : variant === 'punish' ? '#f5c84c' : '#ffe793';
  slot.rimColor = variant === 'punish_crit' ? '#f5c84c' : '';
  slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx[variant];
  slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx[variant];
  slot.popPeakScale = 1.38;
  slot.popDurationSec = 0.11;
  slot.fadeTailSec = 0.22;
  slot.elapsed = 0;
  slot.duration = 0.86;
  slot.coalesceKey = '';
  slot.coalescePrefix = '';
  slot.coalesceSuffix = '';
  slot.numericValue = amount;
  slot.hasNumericValue = true;
  return slot;
}

/**
 * Tier 3 — Weapon Specials & Class Ultimates (Center-Upper Crest Lane, with deterministic
 * 5-position horizontal fan `[-56, -28, 0, +28, +56]` for Skirmisher Shadow Flurry).
 */
export function spawnAbilityDamageText(
  state: FloatingTextState,
  amount: number,
  color: string,
  anchor: FctAnchorContext,
  options?: {
    kicker?: string;
    flurryHitIndex?: number;
    isCrit?: boolean;
    pip?: FloatingTextPipKind;
  },
): FloatingText {
  const { cx, midY, hpTopY, refScale } = resolveEnemyCenter(anchor);
  const safeMinY = Math.max(46 * refScale, hpTopY + 22 * refScale);
  const isFlurry = options?.flurryHitIndex !== undefined;

  let rawX = cx;
  let rawY = Math.max(safeMinY, midY - 34 * refScale);
  let vx = 0;
  let fontPx = 22;

  if (isFlurry) {
    const fi = Math.max(0, Math.min(4, Math.floor(options!.flurryHitIndex!)));
    const fanOffset = FLOATING_TEXT_TUNING.flurryFanOffsetsPx[fi] * refScale;
    rawX = cx + fanOffset;
    rawY = Math.max(safeMinY, midY - (14 + fi * 6) * refScale);
    vx = fanOffset * 0.28;
    fontPx = fi >= 4 || options?.isCrit ? 23 : 21;
  }

  const pos = isFlurry
    ? { x: Math.max(24, Math.min(anchor.viewportW - 24, rawX)), y: rawY }
    : applyAntiOverlapNudge(
        state,
        'ability_crest',
        rawX,
        rawY,
        safeMinY,
        anchor.viewportW,
        refScale,
      );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.text = `${amount}!`;
  slot.kicker = options?.kicker ?? '';
  slot.lane = 'ability_crest';
  slot.tier = 'ability';
  slot.pip = options?.pip ?? (options?.isCrit ? 'crit_diamond' : 'none');
  slot.x = pos.x;
  slot.y = pos.y;
  slot.vx = vx;
  slot.vy = -72 * refScale;
  slot.gravity = 104 * refScale;
  slot.color = color;
  slot.rimColor = options?.isCrit ? '#f5c84c' : '';
  slot.fontPx = fontPx;
  slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.ability;
  slot.popPeakScale = 1.32;
  slot.popDurationSec = 0.1;
  slot.fadeTailSec = 0.22;
  slot.elapsed = 0;
  slot.duration = 0.84;
  slot.coalesceKey = '';
  slot.coalescePrefix = '';
  slot.coalesceSuffix = '';
  slot.numericValue = amount;
  slot.hasNumericValue = true;
  return slot;
}

/**
 * Tier 4 — Elemental DOT Ticks strictly on the enemy's Left Outer Flank (`enemyCenterX - 38..-62px`),
 * rendered with crisp 4px drawn vector pips instead of OS emojis.
 */
export function spawnDotTickText(
  state: FloatingTextState,
  status: 'burn' | 'bleed' | 'shock',
  amount: number,
  anchor: FctAnchorContext,
): FloatingText {
  const key = `dot_${status}`;
  const coalesced = tryCoalesceSlot(state, 'dot_left', key, '-', '', amount);
  if (coalesced) return coalesced;

  const { cx, midY, refScale } = resolveEnemyCenter(anchor);
  const idx = state.dotLaneCursor++ % 3;
  const rawX = cx - (38 + idx * 12) * refScale;
  const rawY = midY + (idx - 1) * 10 * refScale;
  const pos = applyAntiOverlapNudge(
    state,
    'dot_left',
    rawX,
    rawY,
    Math.max(48, anchor.viewportH * 0.22),
    anchor.viewportW,
    refScale,
  );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.text = `-${amount}`;
  slot.kicker = '';
  slot.lane = 'dot_left';
  slot.tier = 'dot';
  slot.pip =
    status === 'burn' ? 'burn_diamond' : status === 'bleed' ? 'bleed_caret' : 'shock_zig';
  slot.x = pos.x;
  slot.y = pos.y;
  slot.vx = -(26 + idx * 9) * refScale;
  slot.vy = -34 * refScale;
  slot.gravity = 52 * refScale;
  slot.color =
    status === 'burn' ? '#fb923c' : status === 'bleed' ? '#fb7185' : '#7dd3fc';
  slot.rimColor = '';
  slot.fontPx = status === 'shock' ? 13 : 12.5;
  slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.dot;
  slot.popPeakScale = 1.1;
  slot.popDurationSec = 0.07;
  slot.fadeTailSec = 0.16;
  slot.elapsed = 0;
  slot.duration = 0.52;
  slot.coalesceKey = key;
  slot.coalescePrefix = '-';
  slot.coalesceSuffix = '';
  slot.numericValue = amount;
  slot.hasNumericValue = true;
  return slot;
}

/**
 * Tier 5a — Companion Damage anchored on the enemy's Lower-Right Flank
 * (`enemyCenterX + 34..58px`, `enemyMidY + 12..26px`).
 */
export function spawnCompanionDamageText(
  state: FloatingTextState,
  amount: number,
  anchor: FctAnchorContext,
): FloatingText {
  const coalesced = tryCoalesceSlot(state, 'companion_right', 'pet_atk', '-', '', amount);
  if (coalesced) return coalesced;

  const { cx, midY, refScale } = resolveEnemyCenter(anchor);
  const idx = state.companionLaneCursor++ % 3;
  const rawX = cx + (34 + idx * 12) * refScale;
  const rawY = midY + (12 + idx * 7) * refScale;
  const pos = applyAntiOverlapNudge(
    state,
    'companion_right',
    rawX,
    rawY,
    Math.max(60, anchor.viewportH * 0.25),
    anchor.viewportW,
    refScale,
  );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.text = `-${amount}`;
  slot.kicker = '';
  slot.lane = 'companion_right';
  slot.tier = 'companion';
  slot.pip = 'companion_chev';
  slot.x = pos.x;
  slot.y = pos.y;
  slot.vx = 24 * refScale;
  slot.vy = -30 * refScale;
  slot.gravity = 42 * refScale;
  slot.color = '#fda4af';
  slot.rimColor = '';
  slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx.companion;
  slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.companion;
  slot.popPeakScale = 1.12;
  slot.popDurationSec = 0.075;
  slot.fadeTailSec = 0.16;
  slot.elapsed = 0;
  slot.duration = 0.56;
  slot.coalesceKey = 'pet_atk';
  slot.coalescePrefix = '-';
  slot.coalesceSuffix = '';
  slot.numericValue = amount;
  slot.hasNumericValue = true;
  return slot;
}

/**
 * Tier 5b — Player Heal (`+HP`), Shield (`+SHD`), Incoming Damage (`-HP` / `SHD -`),
 * and Defend Callouts (`PERFECT!`, `BLOCKED`, `GUARD BREAK!`) anchored in the lower
 * foreground band directly above the Bottom-Centered HUD Console (`y ≈ h * 0.72..0.78`).
 */
export function spawnPlayerVitalityText(
  state: FloatingTextState,
  kind: 'heal' | 'shield' | 'player_hp' | 'player_shd' | 'callout',
  valueOrText: number | string,
  anchor: FctAnchorContext,
  calloutColor?: string,
): FloatingText {
  const refScale = getRefScale(anchor.viewportH);
  const h = anchor.viewportH;
  const w = anchor.viewportW;

  if (kind !== 'callout' && typeof valueOrText === 'number') {
    const prefix =
      kind === 'heal'
        ? '+'
        : kind === 'shield'
          ? '+'
          : kind === 'player_shd'
            ? 'SHD -'
            : '-';
    const suffix = kind === 'heal' ? ' HP' : kind === 'shield' ? ' SHD' : '';
    const coalesced = tryCoalesceSlot(
      state,
      'player_vitality',
      `vital_${kind}`,
      prefix,
      suffix,
      valueOrText,
    );
    if (coalesced) return coalesced;
  }

  const rawX =
    kind === 'heal'
      ? w * 0.35
      : kind === 'shield'
        ? w * 0.38
        : kind === 'player_hp' || kind === 'player_shd'
          ? w * 0.65
          : w * 0.5;
  const rawY =
    kind === 'heal'
      ? h * 0.76
      : kind === 'shield'
        ? h * 0.735
        : kind === 'player_hp'
          ? h * 0.735
          : kind === 'player_shd'
            ? h * 0.765
            : h * 0.74;

  const pos = applyAntiOverlapNudge(
    state,
    'player_vitality',
    rawX,
    rawY,
    h * 0.64,
    w,
    refScale,
  );

  const slot = acquireRingSlot(state);
  slot.active = true;
  slot.kicker = '';
  slot.lane = 'player_vitality';
  slot.x = pos.x;
  slot.y = pos.y;
  slot.rimColor = '';
  slot.elapsed = 0;

  if (kind === 'heal' && typeof valueOrText === 'number') {
    slot.text = `+${valueOrText} HP`;
    slot.tier = 'vitality_heal';
    slot.pip = 'heal_plus';
    slot.vx = -6 * refScale;
    slot.vy = -38 * refScale;
    slot.gravity = 0;
    slot.color = '#34d399';
    slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx.vitality_heal;
    slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.vitality_heal;
    slot.popPeakScale = 1.16;
    slot.popDurationSec = 0.08;
    slot.fadeTailSec = 0.2;
    slot.duration = 0.68;
    slot.coalesceKey = 'vital_heal';
    slot.coalescePrefix = '+';
    slot.coalesceSuffix = ' HP';
    slot.numericValue = valueOrText;
    slot.hasNumericValue = true;
  } else if (kind === 'shield' && typeof valueOrText === 'number') {
    slot.text = `+${valueOrText} SHD`;
    slot.tier = 'vitality_shield';
    slot.pip = 'shield_hex';
    slot.vx = -6 * refScale;
    slot.vy = -35 * refScale;
    slot.gravity = 0;
    slot.color = '#38bdf8';
    slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx.vitality_shield;
    slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.vitality_shield;
    slot.popPeakScale = 1.14;
    slot.popDurationSec = 0.08;
    slot.fadeTailSec = 0.18;
    slot.duration = 0.66;
    slot.coalesceKey = 'vital_shield';
    slot.coalescePrefix = '+';
    slot.coalesceSuffix = ' SHD';
    slot.numericValue = valueOrText;
    slot.hasNumericValue = true;
  } else if ((kind === 'player_hp' || kind === 'player_shd') && typeof valueOrText === 'number') {
    const isShd = kind === 'player_shd';
    slot.text = isShd ? `SHD -${valueOrText}` : `-${valueOrText}`;
    slot.tier = 'vitality_hit';
    slot.pip = isShd ? 'shield_hex' : 'none';
    slot.vx = 14 * refScale;
    // Brief downward drop-kick on incoming player damage (calm linear drift under reducedMotion)
    slot.vy = (isShd ? -22 : 34) * refScale;
    slot.gravity = (isShd ? 40 : 92) * refScale;
    slot.color = isShd ? '#67e8f9' : '#fb7185';
    slot.fontPx = isShd ? 13.5 : FLOATING_TEXT_TUNING.tierFontPx.vitality_hit;
    slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.vitality_hit;
    slot.popPeakScale = isShd ? 1.12 : 1.24;
    slot.popDurationSec = 0.09;
    slot.fadeTailSec = 0.2;
    slot.duration = 0.7;
    slot.coalesceKey = `vital_${kind}`;
    slot.coalescePrefix = isShd ? 'SHD -' : '-';
    slot.coalesceSuffix = '';
    slot.numericValue = valueOrText;
    slot.hasNumericValue = true;
  } else {
    slot.text = String(valueOrText);
    slot.tier = 'callout';
    slot.pip = 'none';
    slot.vx = 0;
    slot.vy = -26 * refScale;
    slot.gravity = 0;
    slot.color = calloutColor ?? '#ffe793';
    slot.fontPx = FLOATING_TEXT_TUNING.tierFontPx.callout;
    slot.strokePx = FLOATING_TEXT_TUNING.tierStrokePx.callout;
    slot.popPeakScale = 1.24;
    slot.popDurationSec = 0.09;
    slot.fadeTailSec = 0.2;
    slot.duration = 0.66;
    slot.coalesceKey = '';
    slot.coalescePrefix = '';
    slot.coalesceSuffix = '';
    slot.numericValue = 0;
    slot.hasNumericValue = false;
  }

  return slot;
}

export function setVerdictBanner(
  state: FloatingTextState,
  text: string,
  color: string,
  borderColor: string,
  bgColor: string,
  priority: 1 | 2 | 3,
  duration: number,
): void {
  if (
    state.verdictBanner &&
    state.verdictBanner.priority > priority &&
    state.verdictBanner.elapsed < FLOATING_TEXT_TUNING.verdictPeakProtectSec
  ) {
    return;
  }
  if (state.verdictBanner) {
    state.verdictBanner.text = text;
    state.verdictBanner.color = color;
    state.verdictBanner.borderColor = borderColor;
    state.verdictBanner.bgColor = bgColor;
    state.verdictBanner.priority = priority;
    state.verdictBanner.elapsed = 0;
    state.verdictBanner.duration = duration;
  } else {
    state.verdictBanner = {
      text,
      color,
      borderColor,
      bgColor,
      priority,
      elapsed: 0,
      duration,
    };
  }
}

export function updateFloatingTextState(
  state: FloatingTextState,
  realDt: number,
  reducedMotion: boolean = false,
): void {
  if (state.verdictBanner) {
    state.verdictBanner.elapsed += realDt;
    if (state.verdictBanner.elapsed >= state.verdictBanner.duration) {
      state.verdictBanner = null;
    }
  }

  const slots = state.slots;
  let activeCount = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s.active) continue;
    s.elapsed += realDt;
    if (s.elapsed >= s.duration) {
      s.active = false;
      continue;
    }
    activeCount += 1;
    if (reducedMotion) {
      // Calm linear upward drift under reducedMotion (zero ballistic kick or drop bounce)
      s.y += FLOATING_TEXT_TUNING.reducedMotionDriftVyPx * realDt;
    } else {
      s.x += s.vx * realDt;
      s.vy += s.gravity * realDt;
      s.y += s.vy * realDt;
    }
  }
  state.activeCount = activeCount;
}

function drawVectorPip(
  ctx: CanvasRenderingContext2D,
  pip: FloatingTextPipKind,
  px: number,
  py: number,
  refScale: number,
): void {
  if (pip === 'none') return;
  const r = 4.2 * refScale;

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';

  if (pip === 'crit_diamond' || pip === 'burn_diamond' || pip === 'shield_hex') {
    const rx = pip === 'shield_hex' ? r * 0.92 : r;
    const ry = pip === 'burn_diamond' ? r * 1.25 : r;
    ctx.beginPath();
    ctx.moveTo(px, py - ry);
    ctx.lineTo(px + rx, py);
    ctx.lineTo(px, py + ry);
    ctx.lineTo(px - rx, py);
    ctx.closePath();
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(1.8, 2.4 * refScale);
    ctx.stroke();
    ctx.fillStyle =
      pip === 'burn_diamond'
        ? '#fb923c'
        : pip === 'shield_hex'
          ? '#38bdf8'
          : '#ffe793';
    ctx.fill();
  } else if (pip === 'bleed_caret') {
    ctx.beginPath();
    ctx.moveTo(px, py - r * 1.2);
    ctx.lineTo(px + r * 0.88, py + r * 0.35);
    ctx.lineTo(px, py + r);
    ctx.lineTo(px - r * 0.88, py + r * 0.35);
    ctx.closePath();
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(1.8, 2.4 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#fb7185';
    ctx.fill();
  } else if (pip === 'shock_zig') {
    ctx.beginPath();
    ctx.moveTo(px + r * 0.5, py - r * 1.1);
    ctx.lineTo(px - r * 0.65, py + r * 0.08);
    ctx.lineTo(px + r * 0.25, py + r * 0.08);
    ctx.lineTo(px - r * 0.45, py + r * 1.15);
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(2.6, 3.4 * refScale);
    ctx.stroke();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = Math.max(1.3, 1.7 * refScale);
    ctx.stroke();
  } else if (pip === 'companion_chev') {
    ctx.beginPath();
    ctx.moveTo(px - r * 0.7, py - r * 0.85);
    ctx.lineTo(px + r * 0.75, py);
    ctx.lineTo(px - r * 0.7, py + r * 0.85);
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(2.6, 3.4 * refScale);
    ctx.stroke();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = Math.max(1.3, 1.8 * refScale);
    ctx.stroke();
  } else if (pip === 'heal_plus') {
    const arm = r * 0.95;
    const thick = r * 0.55;
    ctx.beginPath();
    ctx.moveTo(px - thick * 0.5, py - arm);
    ctx.lineTo(px + thick * 0.5, py - arm);
    ctx.lineTo(px + thick * 0.5, py - thick * 0.5);
    ctx.lineTo(px + arm, py - thick * 0.5);
    ctx.lineTo(px + arm, py + thick * 0.5);
    ctx.lineTo(px + thick * 0.5, py + thick * 0.5);
    ctx.lineTo(px + thick * 0.5, py + arm);
    ctx.lineTo(px - thick * 0.5, py + arm);
    ctx.lineTo(px - thick * 0.5, py + thick * 0.5);
    ctx.lineTo(px - arm, py + thick * 0.5);
    ctx.lineTo(px - arm, py - thick * 0.5);
    ctx.lineTo(px - thick * 0.5, py - thick * 0.5);
    ctx.closePath();
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(1.6, 2.2 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#34d399';
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws all active Floating Combat Text slots from the fixed 28-slot ring buffer
 * strictly BEFORE `drawTelegraphOverlay` (zero shadow-blur, zero per-frame gradients,
 * strict >= 12px typography floor).
 */
export function drawFloatingCombatText(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: FloatingTextState,
  reducedMotion: boolean,
): void {
  if (state.activeCount === 0) return;

  const refScale = getRefScale(h);
  const shadowOff = FLOATING_TEXT_TUNING.shadowOffsetPx * refScale;
  const viewportKey = `${w}x${h}`;
  const slots = state.slots;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;

  let activeFont = '';
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s.active) continue;

    const remaining = Math.max(0, s.duration - s.elapsed);
    const alpha =
      s.fadeTailSec > 0 && remaining < s.fadeTailSec
        ? Math.max(0, remaining / s.fadeTailSec)
        : 1;
    if (alpha <= 0.01) continue;

    const popScale = computeFloatingTextPopScale(
      s.elapsed,
      s.popPeakScale,
      s.popDurationSec,
      reducedMotion,
    );
    const fontPx = Math.max(
      FLOATING_TEXT_TUNING.minFontPx,
      Math.round(s.fontPx * refScale),
    );
    const fontStr = `900 ${fontPx}px system-ui, sans-serif`;
    if (fontStr !== activeFont) {
      ctx.font = fontStr;
      activeFont = fontStr;
    }

    const textW = s.pip !== 'none' ? measureTextWidthCached(ctx, fontStr, s.text, viewportKey) : 0;
    const pipOffsetX = s.pip !== 'none' ? -(textW * 0.5 + 8 * refScale) : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y);
    if (popScale !== 1) {
      ctx.scale(popScale, popScale);
    }

    // Optional >= 12px crisp kicker tag above Hero Crits / Punish / Punish Crit
    if (s.kicker) {
      const kickerPx = Math.max(
        FLOATING_TEXT_TUNING.minFontPx,
        Math.round(12 * refScale),
      );
      const kickerFont = `900 ${kickerPx}px system-ui, sans-serif`;
      ctx.font = kickerFont;
      activeFont = kickerFont;
      const kickerY = -(fontPx * 0.72 + 4 * refScale);
      ctx.lineWidth = Math.max(3, 3.6 * refScale);
      ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
      ctx.strokeText(s.kicker, 0, kickerY);
      ctx.fillStyle = s.tier === 'punish_crit' ? '#ffe793' : s.color;
      ctx.fillText(s.kicker, 0, kickerY);

      ctx.font = fontStr;
      activeFont = fontStr;
    }

    // Crisp drawn geometric vector micro-pip (no OS color emojis)
    if (s.pip !== 'none') {
      drawVectorPip(ctx, s.pip, pipOffsetX, 0, refScale);
    }

    // Hard 2px obsidian drop-shadow -> thick #08050e rounded stroke -> optional gold accent rim -> fill
    ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.fillText(s.text, shadowOff, shadowOff);

    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.lineWidth = Math.max(3.2, s.strokePx * refScale);
    ctx.strokeText(s.text, 0, 0);

    if (s.rimColor) {
      ctx.strokeStyle = s.rimColor;
      ctx.lineWidth = Math.max(1.4, 2.0 * refScale);
      ctx.strokeText(s.text, 0, 0);
    }

    ctx.fillStyle = s.color;
    ctx.fillText(s.text, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

/** Backwards-compatible alias for `drawFloatingCombatText`. */
export const drawFloatingTexts = drawFloatingCombatText;

function traceChamferedPill(
  ctx: CanvasRenderingContext2D,
  halfW: number,
  halfH: number,
  cut: number,
): void {
  ctx.beginPath();
  ctx.moveTo(-halfW + cut, -halfH);
  ctx.lineTo(halfW - cut, -halfH);
  ctx.lineTo(halfW, -halfH + cut);
  ctx.lineTo(halfW, halfH - cut);
  ctx.lineTo(halfW - cut, halfH);
  ctx.lineTo(-halfW + cut, halfH);
  ctx.lineTo(-halfW, halfH - cut);
  ctx.lineTo(-halfW, -halfH + cut);
  ctx.closePath();
}

/**
 * Dedicated single-slot lower-center defense/verdict banner rendered in a compact
 * chamfered obsidian backing pill cleanly above thumb controls and below the telegraph zone.
 */
export function drawVerdictBanner(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: FloatingTextState,
  reducedMotion: boolean,
): void {
  const banner = state.verdictBanner;
  if (!banner) return;

  const refScale = getRefScale(h);
  const progress = Math.min(1, banner.elapsed / Math.max(0.01, banner.duration));
  const alpha =
    progress < FLOATING_TEXT_TUNING.fadeStartProgress
      ? 1
      : Math.max(
          0,
          1 -
            (progress - FLOATING_TEXT_TUNING.fadeStartProgress) /
              FLOATING_TEXT_TUNING.fadeTailSpan,
        );

  const popScale = computeFloatingTextPopScale(
    banner.elapsed,
    banner.priority >= 2 ? 1.28 : 1.16,
    0.09,
    reducedMotion,
  );

  const cx = w * 0.5;
  const cy = h * FLOATING_TEXT_TUNING.verdictYFrac;
  const fontPx = Math.max(FLOATING_TEXT_TUNING.minFontPx, Math.round(17 * refScale));
  const fontStr = `900 ${fontPx}px system-ui, sans-serif`;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (popScale !== 1) ctx.scale(popScale, popScale);

  ctx.font = fontStr;
  const textW = measureTextWidthCached(ctx, fontStr, banner.text, `${w}x${h}`);
  const pillW = Math.max(122 * refScale, textW + 34 * refScale);
  const pillH = 32 * refScale;
  const halfW = pillW * 0.5;
  const halfH = pillH * 0.5;
  const cut = 8 * refScale;
  const shadowOff = FLOATING_TEXT_TUNING.shadowOffsetPx * refScale;

  ctx.save();
  ctx.translate(0, 2.5 * refScale);
  traceChamferedPill(ctx, halfW + 1.5 * refScale, halfH + 1.5 * refScale, cut);
  ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
  ctx.fill();
  ctx.restore();

  traceChamferedPill(ctx, halfW, halfH, cut);
  ctx.fillStyle = 'rgba(8, 5, 14, 0.9)';
  ctx.fill();
  ctx.fillStyle = banner.bgColor;
  ctx.fill();
  ctx.strokeStyle = banner.borderColor;
  ctx.lineWidth = 2.2 * refScale;
  ctx.stroke();

  traceChamferedPill(
    ctx,
    halfW - 3 * refScale,
    halfH - 3 * refScale,
    Math.max(3, cut - 2 * refScale),
  );
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1 * refScale;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
  ctx.fillText(banner.text, shadowOff, 1 + shadowOff);
  ctx.lineWidth = 4.4 * refScale;
  ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
  ctx.strokeText(banner.text, 0, 1);
  ctx.fillStyle = banner.color;
  ctx.fillText(banner.text, 0, 1);

  ctx.restore();
}

export function drawWaveOutroBanner(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  combat: CombatState,
): void {
  const refScale = getRefScale(h);
  const totalSec = TIMING_TUNING.waveOutroTotalSec;
  const elapsed = Math.max(0, totalSec - combat.outroRemainingSec);
  const progress = Math.min(1, elapsed / totalSec);

  const popT = Math.min(1, elapsed / 0.18);
  const bannerScale = 0.8 + 0.2 * (1 - Math.pow(1 - popT, 3));
  const alpha = progress > 0.88 ? Math.max(0.2, 1 - (progress - 0.88) / 0.12) : 1;

  const cy = h * 0.44;
  const ribbonH = 88 * refScale;

  if (cachedOutroWidth !== w || !cachedOutroRibbonGrad || !cachedOutroLineGrad) {
    cachedOutroWidth = w;
    const ribbonGrad = ctx.createLinearGradient(-w * 0.48, 0, w * 0.48, 0);
    ribbonGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
    ribbonGrad.addColorStop(0.18, 'rgba(15, 23, 42, 0.86)');
    ribbonGrad.addColorStop(0.5, 'rgba(30, 22, 10, 0.94)');
    ribbonGrad.addColorStop(0.82, 'rgba(15, 23, 42, 0.86)');
    ribbonGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    cachedOutroRibbonGrad = ribbonGrad;

    const lineGrad = ctx.createLinearGradient(-w * 0.36, 0, w * 0.36, 0);
    lineGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
    lineGrad.addColorStop(0.25, '#fbbf24');
    lineGrad.addColorStop(0.5, '#fef08a');
    lineGrad.addColorStop(0.75, '#fbbf24');
    lineGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    cachedOutroLineGrad = lineGrad;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(w * 0.5, cy);
  ctx.scale(bannerScale, bannerScale);

  ctx.fillStyle = cachedOutroRibbonGrad;
  ctx.fillRect(-w * 0.5, -ribbonH * 0.5, w, ribbonH);

  ctx.fillStyle = cachedOutroLineGrad;
  ctx.fillRect(-w * 0.4, -ribbonH * 0.5, w * 0.8, 2.5 * refScale);
  ctx.fillRect(-w * 0.4, ribbonH * 0.5 - 2.5 * refScale, w * 0.8, 2.5 * refScale);

  const isRoadBossVictory = combat.isBossWave && combat.waveNumber === WAVES_PER_BIOME;
  const isEndlessBoss = combat.isBossWave && combat.waveNumber > WAVES_PER_BIOME;
  const headline = isRoadBossVictory
    ? 'BOSS DEFEATED!'
    : isEndlessBoss
      ? 'ENDLESS BOSS SLAIN!'
      : combat.isMidBossWave
        ? 'CHAMPION DEFEATED!'
        : 'WAVE CLEAR!';
  const subline = isRoadBossVictory
    ? 'ROAD CONQUERED • +1 ASCENSION KEY'
    : isEndlessBoss
      ? `WAVE ${combat.waveNumber} COMPLETE • COLLECTING EPIC LOOT`
      : combat.isMidBossWave
        ? 'MID-BOSS CLEARED • RARE+ LOOT & COMPANION BOX'
        : `WAVE ${combat.waveNumber} COMPLETE • COLLECTING LOOT`;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(32 * refScale)}px system-ui, sans-serif`;
  ctx.lineWidth = 10 * refScale;
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.3)';
  ctx.strokeText(headline, 0, -9 * refScale);
  ctx.lineWidth = 6 * refScale;
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.94)';
  ctx.strokeText(headline, 0, -9 * refScale);
  ctx.fillStyle = '#fde047';
  ctx.fillText(headline, 0, -9 * refScale);

  ctx.font = `800 ${Math.max(FLOATING_TEXT_TUNING.minFontPx, Math.round(12 * refScale))}px system-ui, sans-serif`;
  ctx.fillStyle = '#fef3c7';
  ctx.fillText(subline, 0, 21 * refScale);

  ctx.restore();
}

export function drawScreenFlash(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  screenFlash: ScreenFlashState | null,
  reducedMotion: boolean,
): void {
  if (!screenFlash) return;
  const progress = Math.min(1, screenFlash.elapsed / screenFlash.duration);
  const alpha = screenFlash.maxAlpha * (1 - progress) * (reducedMotion ? 0.35 : 1);
  if (alpha <= 0.01) return;

  ctx.save();
  if (screenFlash.style === 'vignette') {
    const key = `${w}x${h}|${screenFlash.color}`;
    if (cachedVignetteKey !== key || !cachedVignetteGrad) {
      const grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        w * 0.22,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.72,
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, screenFlash.color);
      cachedVignetteGrad = grad;
      cachedVignetteKey = key;
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = cachedVignetteGrad;
    ctx.fillRect(-16, -16, w + 32, h + 32);
  } else {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = screenFlash.color;
    ctx.lineWidth = 14;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }
  ctx.restore();
}
