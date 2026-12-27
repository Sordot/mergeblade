import { WAVES_PER_BIOME, type CombatState } from '../../engine';
import { FLOATING_TEXT_TUNING, getRefScale, TIMING_TUNING } from './constants';
import type {
  FloatingText,
  FloatingTextLane,
  FloatingTextState,
  FloatingTextTier,
  ScreenFlashState,
} from './types';

// Reusable object pool for expired FloatingText slots (eliminates per-hit GC allocations)
const MAX_RECYCLED_TEXTS = 32;
const freeTextPool: FloatingText[] = [];

// Bounded measureText width cache cleared on canvas resize
const MAX_TEXT_MEASURE_CACHE = 128;
const textWidthCache = new Map<string, number>();
let lastMeasureViewportKey = '';

// Cached gradients keyed by viewport dimensions / flash color (zero per-frame gradient churn)
let cachedOutroWidth = -1;
let cachedOutroRibbonGrad: CanvasGradient | null = null;
let cachedOutroLineGrad: CanvasGradient | null = null;

let cachedVignetteKey = '';
let cachedVignetteGrad: CanvasGradient | null = null;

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

function acquireFloatingText(
  text: string,
  lane: FloatingTextLane,
  tier: FloatingTextTier,
  xNorm: number,
  yNorm: number,
  vyNorm: number,
  color: string,
  duration: number,
  coalesceKey?: string,
  coalescePrefix?: string,
  coalesceSuffix?: string,
  numericValue?: number,
): FloatingText {
  const slot = freeTextPool.pop();
  if (slot) {
    slot.text = text;
    slot.lane = lane;
    slot.tier = tier;
    slot.xNorm = xNorm;
    slot.yNorm = yNorm;
    slot.vyNorm = vyNorm;
    slot.color = color;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.coalesceKey = coalesceKey;
    slot.coalescePrefix = coalescePrefix;
    slot.coalesceSuffix = coalesceSuffix;
    slot.numericValue = numericValue;
    return slot;
  }
  return {
    text,
    lane,
    tier,
    xNorm,
    yNorm,
    vyNorm,
    color,
    elapsed: 0,
    duration,
    coalesceKey,
    coalescePrefix,
    coalesceSuffix,
    numericValue,
  };
}

function releaseFloatingText(slot: FloatingText): void {
  if (freeTextPool.length < MAX_RECYCLED_TEXTS) {
    freeTextPool.push(slot);
  }
}

export function createFloatingTextState(): FloatingTextState {
  return {
    floatingTexts: [],
    verdictBanner: null,
    damageRightSlot: 0,
  };
}

export function resetFloatingTextState(state: FloatingTextState): void {
  for (let i = 0; i < state.floatingTexts.length; i++) {
    releaseFloatingText(state.floatingTexts[i]);
  }
  state.floatingTexts.length = 0;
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

function resolveNonOverlappingY(
  state: FloatingTextState,
  lane: FloatingTextLane,
  baseY: number,
): number {
  const texts = state.floatingTexts;
  const len = texts.length;
  const minSep = FLOATING_TEXT_TUNING.minLaneSeparationYNorm;
  let y = baseY;
  for (let attempt = 0; attempt < 5; attempt++) {
    let collides = false;
    for (let i = 0; i < len; i++) {
      const ft = texts[i];
      if (ft.lane === lane && Math.abs(ft.yNorm - y) < minSep) {
        collides = true;
        break;
      }
    }
    if (!collides) return y;
    y -= minSep;
  }
  return Math.max(0.24, y);
}

/**
 * Zero-allocation in-place damage cap enforcement preserving FIFO order.
 */
function enforceDamageNumberCap(state: FloatingTextState): void {
  const texts = state.floatingTexts;
  const cap = FLOATING_TEXT_TUNING.maxActiveDamageNumbers;
  let damageCount = 0;
  for (let i = 0; i < texts.length; i++) {
    const lane = texts[i].lane;
    if (lane === 'damage_right' || lane === 'tick_left') {
      damageCount += 1;
    }
  }
  if (damageCount < cap) return;

  const removeCount = damageCount - cap;
  let removed = 0;
  let expeditedOldest = false;
  let write = 0;

  for (let read = 0; read < texts.length; read++) {
    const ft = texts[read];
    const isDamage = ft.lane === 'damage_right' || ft.lane === 'tick_left';
    if (isDamage && removed < removeCount) {
      releaseFloatingText(ft);
      removed += 1;
      continue;
    }
    if (isDamage && !expeditedOldest) {
      ft.elapsed = Math.max(ft.elapsed, ft.duration * 0.72);
      expeditedOldest = true;
    }
    texts[write] = ft;
    write += 1;
  }
  texts.length = write;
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

  state.floatingTexts.push(
    acquireFloatingText(
      text,
      'damage_right',
      tier,
      xNorm,
      yNorm,
      -0.115,
      color,
      tier === 'major' ? 0.76 : 0.64,
    ),
  );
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
  const texts = state.floatingTexts;
  for (let i = 0; i < texts.length; i++) {
    const ft = texts[i];
    if (
      ft.lane === lane &&
      ft.coalesceKey === coalesceKey &&
      ft.elapsed <= FLOATING_TEXT_TUNING.tickCoalesceWindowSec &&
      ft.numericValue !== undefined
    ) {
      ft.numericValue += amount;
      ft.text = `${ft.coalescePrefix ?? prefix}${ft.numericValue}${ft.coalesceSuffix ?? suffix}`;
      ft.elapsed = Math.min(ft.elapsed, 0.05);
      return;
    }
  }

  if (lane === 'tick_left') {
    enforceDamageNumberCap(state);
  }

  const xNorm = lane === 'tick_left' ? 0.28 : lane === 'sustain_left' ? 0.25 : 0.74;
  const baseY = lane === 'tick_left' ? 0.5 : lane === 'sustain_left' ? 0.64 : 0.64;
  const yNorm = resolveNonOverlappingY(state, lane, baseY);

  state.floatingTexts.push(
    acquireFloatingText(
      `${prefix}${amount}${suffix}`,
      lane,
      tier,
      xNorm,
      yNorm,
      -0.095,
      color,
      tier === 'micro' ? 0.62 : 0.7,
      coalesceKey,
      prefix,
      suffix,
      amount,
    ),
  );
}

export function updateFloatingTextState(state: FloatingTextState, vfxDt: number): void {
  if (state.verdictBanner) {
    state.verdictBanner.elapsed += vfxDt;
    if (state.verdictBanner.elapsed >= state.verdictBanner.duration) {
      state.verdictBanner = null;
    }
  }

  // Zero-splice in-place compaction preserving FIFO order
  const texts = state.floatingTexts;
  let write = 0;
  for (let read = 0; read < texts.length; read++) {
    const ft = texts[read];
    ft.elapsed += vfxDt;
    ft.yNorm += ft.vyNorm * vfxDt;
    if (ft.elapsed >= ft.duration) {
      releaseFloatingText(ft);
    } else {
      texts[write] = ft;
      write += 1;
    }
  }
  texts.length = write;
}

export function drawFloatingTexts(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: FloatingTextState,
  reducedMotion: boolean,
): void {
  const texts = state.floatingTexts;
  if (texts.length === 0) return;

  const cx = w * 0.5;
  const laneSpan = Math.min(w * 0.92, h * 0.78);
  const refScale = getRefScale(h);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = FLOATING_TEXT_TUNING.outlineColor;

  let activeFont = '';
  for (let i = 0; i < texts.length; i++) {
    const ft = texts[i];
    const progress = Math.min(1, ft.elapsed / Math.max(0.01, ft.duration));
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
    if (!reducedMotion && ft.elapsed < FLOATING_TEXT_TUNING.popInDurationSec) {
      const p = ft.elapsed / FLOATING_TEXT_TUNING.popInDurationSec;
      popScale = p < 0.55 ? 0.78 + (p / 0.55) * 0.3 : 1.08 - ((p - 0.55) / 0.45) * 0.08;
    }

    const basePx = FLOATING_TEXT_TUNING.tierFontPx[ft.tier];
    const strokePx = FLOATING_TEXT_TUNING.tierStrokePx[ft.tier];
    const fontStr = `900 ${Math.round(basePx * refScale)}px system-ui, sans-serif`;
    if (fontStr !== activeFont) {
      ctx.font = fontStr;
      activeFont = fontStr;
    }

    const drawX = cx + (ft.xNorm - 0.5) * laneSpan;
    const drawY = ft.yNorm * h;

    ctx.globalAlpha = alpha;
    ctx.lineWidth = strokePx * refScale;
    ctx.fillStyle = ft.color;

    if (popScale !== 1) {
      ctx.save();
      ctx.translate(drawX, drawY);
      ctx.scale(popScale, popScale);
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    } else {
      ctx.strokeText(ft.text, drawX, drawY);
      ctx.fillText(ft.text, drawX, drawY);
    }
  }
  ctx.restore();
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
  const fontStr = `900 ${fontPx}px system-ui, sans-serif`;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (popScale !== 1) ctx.scale(popScale, popScale);

  ctx.font = fontStr;
  const textW = measureTextWidthCached(ctx, fontStr, banner.text, `${w}x${h}`);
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
