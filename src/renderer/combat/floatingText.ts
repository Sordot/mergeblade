import type { CombatState } from '../../engine';
import { FLOATING_TEXT_TUNING, getRefScale, TIMING_TUNING } from './constants';
import type {
  FloatingTextLane,
  FloatingTextState,
  FloatingTextTier,
  ScreenFlashState,
} from './types';

export function createFloatingTextState(): FloatingTextState {
  return {
    floatingTexts: [],
    verdictBanner: null,
    damageRightSlot: 0,
  };
}

export function resetFloatingTextState(state: FloatingTextState): void {
  state.floatingTexts = [];
  state.verdictBanner = null;
  state.damageRightSlot = 0;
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
  // Respect an urgent higher-priority banner during its first 180ms peak
  if (
    state.verdictBanner &&
    state.verdictBanner.priority > priority &&
    state.verdictBanner.elapsed < FLOATING_TEXT_TUNING.verdictPeakProtectSec
  ) {
    return;
  }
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

function resolveNonOverlappingY(
  state: FloatingTextState,
  lane: FloatingTextLane,
  baseY: number,
): number {
  let y = baseY;
  for (let attempt = 0; attempt < 5; attempt++) {
    const collides = state.floatingTexts.some(
      (ft) =>
        ft.lane === lane && Math.abs(ft.yNorm - y) < FLOATING_TEXT_TUNING.minLaneSeparationYNorm,
    );
    if (!collides) return y;
    y -= FLOATING_TEXT_TUNING.minLaneSeparationYNorm;
  }
  return Math.max(0.24, y);
}

function enforceDamageNumberCap(state: FloatingTextState): void {
  const damageIndices: number[] = [];
  for (let i = 0; i < state.floatingTexts.length; i++) {
    const lane = state.floatingTexts[i].lane;
    if (lane === 'damage_right' || lane === 'tick_left') {
      damageIndices.push(i);
    }
  }
  while (damageIndices.length >= FLOATING_TEXT_TUNING.maxActiveDamageNumbers) {
    const oldestIdx = damageIndices.shift()!;
    const oldest = state.floatingTexts[oldestIdx];
    // Expedite fade on oldest damage popup rather than hard-popping it away
    oldest.elapsed = Math.max(oldest.elapsed, oldest.duration * 0.72);
    if (damageIndices.length >= FLOATING_TEXT_TUNING.maxActiveDamageNumbers) {
      state.floatingTexts.splice(oldestIdx, 1);
      for (let j = 0; j < damageIndices.length; j++) {
        damageIndices[j] -= 1;
      }
    }
  }
}

/**
 * Spawns a player weapon damage popup strictly on the right torso flank
 * (outside the center telegraph zone) with deterministic stagger and >= 24px spacing.
 */
export function spawnDamageNumber(
  state: FloatingTextState,
  text: string,
  color: string,
  tier: FloatingTextTier,
): void {
  enforceDamageNumberCap(state);
  const slot = state.damageRightSlot % 3;
  state.damageRightSlot = (state.damageRightSlot + 1) % 3;
  const xNorm = 0.67 + slot * 0.045;
  const baseY = 0.45 + (slot === 1 ? -0.025 : slot === 2 ? 0.02 : 0);
  const yNorm = resolveNonOverlappingY(state, 'damage_right', baseY);

  state.floatingTexts.push({
    text,
    lane: 'damage_right',
    tier,
    xNorm,
    yNorm,
    vyNorm: -0.115,
    color,
    elapsed: 0,
    duration: tier === 'major' ? 0.76 : 0.64,
  });
}

/**
 * Spawns or coalesces secondary micro-ticks (companion hits, DoT ticks, sustain pills,
 * player hits) within 180ms so rapid ticks sum cleanly without text spam.
 */
export function spawnCoalescedFlankTick(
  state: FloatingTextState,
  lane: FloatingTextLane,
  coalesceKey: string,
  prefix: string,
  suffix: string,
  amount: number,
  color: string,
  tier: FloatingTextTier,
): void {
  const existing = state.floatingTexts.find(
    (ft) =>
      ft.lane === lane &&
      ft.coalesceKey === coalesceKey &&
      ft.elapsed <= FLOATING_TEXT_TUNING.tickCoalesceWindowSec,
  );
  if (existing && existing.numericValue !== undefined) {
    existing.numericValue += amount;
    existing.text = `${existing.coalescePrefix ?? prefix}${existing.numericValue}${existing.coalesceSuffix ?? suffix}`;
    existing.elapsed = Math.min(existing.elapsed, 0.05);
    return;
  }

  if (lane === 'tick_left') {
    enforceDamageNumberCap(state);
  }

  const xNorm = lane === 'tick_left' ? 0.28 : lane === 'sustain_left' ? 0.25 : 0.74;
  const baseY = lane === 'tick_left' ? 0.5 : lane === 'sustain_left' ? 0.64 : 0.64;
  const yNorm = resolveNonOverlappingY(state, lane, baseY);

  state.floatingTexts.push({
    text: `${prefix}${amount}${suffix}`,
    lane,
    tier,
    xNorm,
    yNorm,
    vyNorm: -0.095,
    color,
    elapsed: 0,
    duration: tier === 'micro' ? 0.62 : 0.7,
    coalesceKey,
    coalescePrefix: prefix,
    coalesceSuffix: suffix,
    numericValue: amount,
  });
}

export function updateFloatingTextState(state: FloatingTextState, vfxDt: number): void {
  if (state.verdictBanner) {
    state.verdictBanner.elapsed += vfxDt;
    if (state.verdictBanner.elapsed >= state.verdictBanner.duration) {
      state.verdictBanner = null;
    }
  }

  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.elapsed += vfxDt;
    ft.yNorm += ft.vyNorm * vfxDt;
    if (ft.elapsed >= ft.duration) {
      state.floatingTexts.splice(i, 1);
    }
  }
}

export function drawFloatingTexts(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: FloatingTextState,
  reducedMotion: boolean,
): void {
  const cx = w * 0.5;
  const laneSpan = Math.min(w * 0.92, h * 0.78);
  const refScale = getRefScale(h);

  for (const ft of state.floatingTexts) {
    const progress = Math.min(1, ft.elapsed / Math.max(0.01, ft.duration));
    // Clean opacity fade strictly across the final 35% of lifetime
    const alpha =
      progress < FLOATING_TEXT_TUNING.fadeStartProgress
        ? 1
        : Math.max(
            0,
            1 - (progress - FLOATING_TEXT_TUNING.fadeStartProgress) / FLOATING_TEXT_TUNING.fadeTailSpan,
          );

    // Snappy 0-90ms pop-in scale (instant under reducedMotion)
    let popScale = 1;
    if (!reducedMotion && ft.elapsed < FLOATING_TEXT_TUNING.popInDurationSec) {
      const p = ft.elapsed / FLOATING_TEXT_TUNING.popInDurationSec;
      popScale = p < 0.55 ? 0.78 + (p / 0.55) * 0.3 : 1.08 - ((p - 0.55) / 0.45) * 0.08;
    }

    const basePx = FLOATING_TEXT_TUNING.tierFontPx[ft.tier];
    const strokePx = FLOATING_TEXT_TUNING.tierStrokePx[ft.tier];

    const drawX = cx + (ft.xNorm - 0.5) * laneSpan;
    const drawY = ft.yNorm * h;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(drawX, drawY);
    if (popScale !== 1) ctx.scale(popScale, popScale);
    ctx.font = `900 ${Math.round(basePx * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokePx * refScale;
    ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;
    ctx.strokeText(ft.text, 0, 0);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, 0, 0);
    ctx.restore();
  }
}

/**
 * Dedicated single-slot lower-center defense/verdict banner positioned cleanly
 * above the thumb controls and well below the protected enemy telegraph zone.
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

  let popScale = 1;
  if (!reducedMotion && banner.elapsed < FLOATING_TEXT_TUNING.popInDurationSec) {
    const p = banner.elapsed / FLOATING_TEXT_TUNING.popInDurationSec;
    popScale = p < 0.55 ? 0.8 + (p / 0.55) * 0.28 : 1.08 - ((p - 0.55) / 0.45) * 0.08;
  }

  const cx = w * 0.5;
  const cy = h * FLOATING_TEXT_TUNING.verdictYFrac;
  const fontPx = Math.round(19 * refScale);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (popScale !== 1) ctx.scale(popScale, popScale);

  ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
  const textW = ctx.measureText(banner.text).width;
  const pillW = Math.max(108 * refScale, textW + 28 * refScale);
  const pillH = 30 * refScale;

  ctx.fillStyle = banner.bgColor;
  ctx.strokeStyle = banner.borderColor;
  ctx.lineWidth = 2 * refScale;
  ctx.beginPath();
  ctx.roundRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4 * refScale;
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

  // Snappy elastic pop-in during the first 0.2s, steady hold, subtle fade at tail
  const popT = Math.min(1, elapsed / 0.18);
  const bannerScale = 0.8 + 0.2 * (1 - Math.pow(1 - popT, 3));
  const alpha = progress > 0.88 ? Math.max(0.2, 1 - (progress - 0.88) / 0.12) : 1;

  const cy = h * 0.44;
  const ribbonH = 88 * refScale;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(w * 0.5, cy);
  ctx.scale(bannerScale, bannerScale);

  // Full-width dramatic translucent dark-gold ribbon
  const ribbonGrad = ctx.createLinearGradient(-w * 0.48, 0, w * 0.48, 0);
  ribbonGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
  ribbonGrad.addColorStop(0.18, 'rgba(15, 23, 42, 0.86)');
  ribbonGrad.addColorStop(0.5, 'rgba(30, 22, 10, 0.94)');
  ribbonGrad.addColorStop(0.82, 'rgba(15, 23, 42, 0.86)');
  ribbonGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');

  ctx.fillStyle = ribbonGrad;
  ctx.fillRect(-w * 0.5, -ribbonH * 0.5, w, ribbonH);

  // Crisp gold accent lines top & bottom
  const lineGrad = ctx.createLinearGradient(-w * 0.36, 0, w * 0.36, 0);
  lineGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
  lineGrad.addColorStop(0.25, '#fbbf24');
  lineGrad.addColorStop(0.5, '#fef08a');
  lineGrad.addColorStop(0.75, '#fbbf24');
  lineGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');

  ctx.fillStyle = lineGrad;
  ctx.fillRect(-w * 0.4, -ribbonH * 0.5, w * 0.8, 2.5 * refScale);
  ctx.fillRect(-w * 0.4, ribbonH * 0.5 - 2.5 * refScale, w * 0.8, 2.5 * refScale);

  // Bold title with lightweight double-stroke gold glow (no shadowBlur)
  const headline = combat.isBossWave ? 'BOSS DEFEATED!' : 'WAVE CLEAR!';
  const subline = combat.isBossWave
    ? 'ROAD CONQUERED • +1 ASCENSION KEY'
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

  // Sublabel
  ctx.font = `800 ${Math.round(12 * refScale)}px system-ui, sans-serif`;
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
    ctx.globalAlpha = alpha;
    ctx.fillStyle = grad;
    ctx.fillRect(-16, -16, w + 32, h + 32);
  } else {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = screenFlash.color;
    ctx.lineWidth = 14;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }
  ctx.restore();
}
