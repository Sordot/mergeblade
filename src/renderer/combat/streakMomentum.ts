import { getRefScale, STREAK_MOMENTUM_TUNING } from './constants';
import type { StreakMomentumState, StreakMomentumTier } from './types';

export function resolveStreakMomentumTier(streak: number): StreakMomentumTier {
  if (streak >= STREAK_MOMENTUM_TUNING.tier2MinStreak) return 2;
  if (streak >= STREAK_MOMENTUM_TUNING.tier1MinStreak) return 1;
  return 0;
}

export function createStreakMomentumState(): StreakMomentumState {
  return {
    prevStreak: 0,
    activeTier: 0,
    peakTier: 0,
    visualIntensity: 0,
    breakFadeRemainingSec: 0,
    edgeMoteAccumSec: 0,
  };
}

export function resetStreakMomentumState(state: StreakMomentumState): void {
  state.prevStreak = 0;
  state.activeTier = 0;
  state.peakTier = 0;
  state.visualIntensity = 0;
  state.breakFadeRemainingSec = 0;
  state.edgeMoteAccumSec = 0;
}

/**
 * Syncs read-only `defenseStreak` into `StreakMomentumState`.
 * Triggers the smooth `280ms` cool-down fade strictly when dropping from `>= 3` to `0`
 * (and NOT when dropping from `1` or `2`).
 */
export function syncStreakMomentum(
  state: StreakMomentumState,
  currentStreak: number,
): { brokeHighStreak: boolean; enteredTier: 0 | 1 | 2 } {
  const safeStreak = Math.max(0, Math.floor(currentStreak));
  const prevTier = resolveStreakMomentumTier(state.prevStreak);
  const nextTier = resolveStreakMomentumTier(safeStreak);
  let brokeHighStreak = false;
  let enteredTier: 0 | 1 | 2 = 0;

  if (state.prevStreak >= STREAK_MOMENTUM_TUNING.tier1MinStreak && safeStreak === 0) {
    state.breakFadeRemainingSec = STREAK_MOMENTUM_TUNING.breakFadeDurationSec;
    state.peakTier = prevTier;
    brokeHighStreak = true;
  } else if (safeStreak === 0 && state.prevStreak < STREAK_MOMENTUM_TUNING.tier1MinStreak) {
    state.breakFadeRemainingSec = 0;
    state.peakTier = 0;
  }

  if (nextTier > prevTier) {
    enteredTier = nextTier;
  }

  state.prevStreak = safeStreak;
  state.activeTier = nextTier;
  if (nextTier > 0) {
    state.breakFadeRemainingSec = 0;
    state.peakTier = nextTier;
  }

  return { brokeHighStreak, enteredTier };
}

/**
 * Advances smoothed momentum intensity and break cool-down timers in-place.
 * Returns `true` when an ultra-sparse outer-margin gold dust mote should spawn (Tier 2 only).
 */
export function advanceStreakMomentum(
  state: StreakMomentumState,
  vfxDt: number,
  reducedMotion: boolean,
): boolean {
  const targetIntensity =
    state.activeTier === 2 ? 1.0 : state.activeTier === 1 ? 0.65 : 0;

  if (state.breakFadeRemainingSec > 0) {
    state.breakFadeRemainingSec = Math.max(0, state.breakFadeRemainingSec - vfxDt);
    if (state.breakFadeRemainingSec === 0 && state.activeTier === 0) {
      state.peakTier = 0;
      state.visualIntensity = 0;
    }
  }

  if (reducedMotion) {
    state.visualIntensity = targetIntensity;
    state.edgeMoteAccumSec = 0;
    return false;
  }

  const delta = targetIntensity - state.visualIntensity;
  const step = Math.min(1, vfxDt * STREAK_MOMENTUM_TUNING.intensityRampRate);
  state.visualIntensity += delta * step;
  if (Math.abs(targetIntensity - state.visualIntensity) < 0.004) {
    state.visualIntensity = targetIntensity;
  }

  if (state.activeTier >= 2) {
    state.edgeMoteAccumSec += vfxDt;
    if (state.edgeMoteAccumSec >= STREAK_MOMENTUM_TUNING.edgeMoteIntervalSec) {
      state.edgeMoteAccumSec = 0;
      return true;
    }
  } else {
    state.edgeMoteAccumSec = 0;
  }

  return false;
}

function drawDiamondPip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

/**
 * Draws purely geometric Obsidian & Gold outer-corner momentum framing strictly inside
 * the outer `<= 12%` viewport margins (keeping the central `>= 76%` enemy & reticle
 * corridor untouched). Uses zero shadow-blur and zero per-frame gradient allocations.
 * Must be invoked BEFORE `drawTelegraphOverlay`.
 */
export function drawStreakMomentumFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: Readonly<StreakMomentumState>,
  clockSec: number,
  reducedMotion: boolean,
): void {
  const isCoolingDown = state.activeTier === 0 && state.breakFadeRemainingSec > 0;
  if (!isCoolingDown && state.activeTier === 0 && state.visualIntensity <= 0.01) {
    return;
  }

  const refScale = getRefScale(h);
  const effectiveTier: StreakMomentumTier = isCoolingDown ? state.peakTier : state.activeTier;
  if (effectiveTier === 0) return;

  const fadeRatio = isCoolingDown
    ? Math.max(0, state.breakFadeRemainingSec / STREAK_MOMENTUM_TUNING.breakFadeDurationSec)
    : Math.max(0.15, state.visualIntensity);

  // Strict outer-margin geometry bounds (<= 11.5% of viewport W/H so center >= 77% is clear)
  const inset = Math.max(6, Math.min(12 * refScale, w * 0.025, h * 0.02));
  const armW = Math.min(w * 0.095, (effectiveTier >= 2 ? 48 : 38) * refScale);
  const armH = Math.min(h * 0.085, (effectiveTier >= 2 ? 44 : 34) * refScale);
  const edgeBandW = Math.min(w * 0.028, (effectiveTier >= 2 ? 12 : 9) * refScale);
  const edgeBandH = Math.min(h * 0.02, (effectiveTier >= 2 ? 9 : 7) * refScale);

  const breath = reducedMotion
    ? 0.56
    : 0.48 + 0.16 * (0.5 + 0.5 * Math.sin(clockSec * (effectiveTier >= 2 ? 3.2 : 2.1)));
  const bracketAlpha = Math.min(1, breath * (effectiveTier >= 2 ? 1.2 : 1.0)) * fadeRatio;

  const edgeBaseAlpha =
    (effectiveTier >= 2
      ? STREAK_MOMENTUM_TUNING.tier2EdgeAlpha
      : STREAK_MOMENTUM_TUNING.tier1EdgeAlpha) * fadeRatio;

  const primaryStroke = isCoolingDown
    ? '#64748b'
    : effectiveTier >= 2
      ? '#ffe793'
      : '#f5c84c';
  const filigreeStroke = isCoolingDown ? '#94a3b8' : '#ffe793';
  const edgeFill = isCoolingDown ? '#475569' : '#f5c84c';

  ctx.save();
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  // 1. Subtle low-alpha stepped outer edge bars (pure fillRect — zero per-frame gradients)
  if (edgeBaseAlpha > 0.005) {
    ctx.fillStyle = edgeFill;
    // Outer band
    ctx.globalAlpha = edgeBaseAlpha;
    ctx.fillRect(0, 0, edgeBandW * 0.55, h);
    ctx.fillRect(w - edgeBandW * 0.55, 0, edgeBandW * 0.55, h);
    ctx.fillRect(0, 0, w, edgeBandH * 0.5);
    ctx.fillRect(0, h - edgeBandH * 0.5, w, edgeBandH * 0.5);

    // Tapered inner step (half alpha, still well inside outer <= 3% band)
    ctx.globalAlpha = edgeBaseAlpha * 0.45;
    ctx.fillRect(edgeBandW * 0.55, 0, edgeBandW * 0.45, h);
    ctx.fillRect(w - edgeBandW, 0, edgeBandW * 0.45, h);
  }

  // 2. Four layered Obsidian-Gold outer corner L-brackets (top-left, top-right, bottom-left, bottom-right)
  const leftX = inset;
  const rightX = w - inset;
  const topY = inset;
  const bottomY = h - inset;

  const traceOuterBrackets = () => {
    ctx.beginPath();
    // Top-left
    ctx.moveTo(leftX, topY + armH);
    ctx.lineTo(leftX, topY);
    ctx.lineTo(leftX + armW, topY);
    // Top-right
    ctx.moveTo(rightX - armW, topY);
    ctx.lineTo(rightX, topY);
    ctx.lineTo(rightX, topY + armH);
    // Bottom-left
    ctx.moveTo(leftX, bottomY - armH);
    ctx.lineTo(leftX, bottomY);
    ctx.lineTo(leftX + armW, bottomY);
    // Bottom-right
    ctx.moveTo(rightX - armW, bottomY);
    ctx.lineTo(rightX, bottomY);
    ctx.lineTo(rightX, bottomY - armH);
  };

  // #08050e dark obsidian keyline behind brackets for crisp contrast across all 5 biomes
  traceOuterBrackets();
  ctx.strokeStyle = '#08050e';
  ctx.globalAlpha = Math.min(0.86, bracketAlpha * 1.15);
  ctx.lineWidth = (effectiveTier >= 2 ? 6.2 : 5.2) * refScale;
  ctx.stroke();

  // Primary burnished / shining gold corner L-brackets
  traceOuterBrackets();
  ctx.strokeStyle = primaryStroke;
  ctx.globalAlpha = bracketAlpha;
  ctx.lineWidth = (effectiveTier >= 2 ? 2.6 : 2.2) * refScale;
  ctx.stroke();

  // 3. Tier 2 (5x+ UNTOUCHABLE): crisp double-line shining-gold inner filigree & 4-pt corner diamonds
  if (effectiveTier >= 2) {
    const innerOff = 5.5 * refScale;
    const innerArmW = armW * 0.62;
    const innerArmH = armH * 0.62;

    ctx.beginPath();
    ctx.moveTo(leftX + innerOff, topY + innerOff + innerArmH);
    ctx.lineTo(leftX + innerOff, topY + innerOff);
    ctx.lineTo(leftX + innerOff + innerArmW, topY + innerOff);

    ctx.moveTo(rightX - innerOff - innerArmW, topY + innerOff);
    ctx.lineTo(rightX - innerOff, topY + innerOff);
    ctx.lineTo(rightX - innerOff, topY + innerOff + innerArmH);

    ctx.moveTo(leftX + innerOff, bottomY - innerOff - innerArmH);
    ctx.lineTo(leftX + innerOff, bottomY - innerOff);
    ctx.lineTo(leftX + innerOff + innerArmW, bottomY - innerOff);

    ctx.moveTo(rightX - innerOff - innerArmW, bottomY - innerOff);
    ctx.lineTo(rightX - innerOff, bottomY - innerOff);
    ctx.lineTo(rightX - innerOff, bottomY - innerOff - innerArmH);

    ctx.strokeStyle = filigreeStroke;
    ctx.globalAlpha = bracketAlpha * 0.78;
    ctx.lineWidth = 1.4 * refScale;
    ctx.stroke();

    // Calm pulsing 4-point diamond corner glints (static under reducedMotion)
    const glintPulse = reducedMotion ? 0.82 : 0.62 + 0.36 * (0.5 + 0.5 * Math.sin(clockSec * 4.4));
    const diamondR = 3.8 * refScale;
    const dOff = innerOff + 4 * refScale;

    for (let c = 0; c < 4; c++) {
      const cx = c === 0 || c === 2 ? leftX + dOff : rightX - dOff;
      const cy = c === 0 || c === 1 ? topY + dOff : bottomY - dOff;

      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = fadeRatio * 0.8;
      drawDiamondPip(ctx, cx, cy, diamondR + 1.4 * refScale);
      ctx.fill();

      ctx.fillStyle = isCoolingDown ? '#94a3b8' : '#fffbeb';
      ctx.globalAlpha = glintPulse * fadeRatio;
      drawDiamondPip(ctx, cx, cy, diamondR);
      ctx.fill();
    }
  }

  ctx.restore();
}
