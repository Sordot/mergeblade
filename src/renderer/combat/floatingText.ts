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
  vxNorm: number,
  vyNorm: number,
  gravityYNorm: number,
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
    slot.vxNorm = vxNorm;
    slot.vyNorm = vyNorm;
    slot.gravityYNorm = gravityYNorm;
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
    vxNorm,
    vyNorm,
    gravityYNorm,
    color,
    elapsed: 0,
    duration,
    coalesceKey,
    coalescePrefix,
    coalesceSuffix,
    numericValue,
  };
}

/**
 * Computes punchy elastic pop-in scale for combat text (`0..85ms`):
 * - `crit` / `major`: `0.65 -> 1.38 -> 1.0`
 * - `standard` / `micro`: `0.80 -> 1.18 -> 1.0`
 * - `reducedMotion`: strictly `1.0`
 */
export function computeFloatingTextPopScale(
  elapsedSec: number,
  tier: FloatingTextTier,
  reducedMotion: boolean,
): number {
  if (reducedMotion || elapsedSec >= FLOATING_TEXT_TUNING.popInDurationSec || elapsedSec < 0) {
    return 1;
  }
  const p = elapsedSec / FLOATING_TEXT_TUNING.popInDurationSec;
  const isHeavyPop = tier === 'major' || tier === 'crit';
  const startScale = isHeavyPop ? 0.65 : 0.8;
  const peakScale = isHeavyPop ? 1.38 : 1.18;
  const peakAt = 0.52;
  if (p < peakAt) {
    return startScale + (p / peakAt) * (peakScale - startScale);
  }
  return peakScale - ((p - peakAt) / (1 - peakAt)) * (peakScale - 1);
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
  const isHeavyPop = tier === 'major' || tier === 'crit';

  state.floatingTexts.push(
    acquireFloatingText(
      text,
      'damage_right',
      tier,
      xNorm,
      yNorm,
      isHeavyPop ? 0.055 : 0.025,
      isHeavyPop ? -0.175 : -0.115,
      isHeavyPop ? 0.34 : 0.08,
      color,
      isHeavyPop ? 0.78 : 0.64,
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
  const vxNorm = lane === 'player_hit_right' ? 0.02 : -0.015;
  const gravityYNorm = lane === 'player_hit_right' ? 0.1 : 0.04;

  state.floatingTexts.push(
    acquireFloatingText(
      `${prefix}${amount}${suffix}`,
      lane,
      tier,
      xNorm,
      yNorm,
      vxNorm,
      -0.105,
      gravityYNorm,
      color,
      tier === 'micro' ? 0.64 : 0.72,
      coalesceKey,
      prefix,
      suffix,
      amount,
    ),
  );
}

export function updateFloatingTextState(
  state: FloatingTextState,
  vfxDt: number,
  reducedMotion: boolean = false,
): void {
  if (state.verdictBanner) {
    state.verdictBanner.elapsed += vfxDt;
    if (state.verdictBanner.elapsed >= state.verdictBanner.duration) {
      state.verdictBanner = null;
    }
  }

  // Zero-splice in-place compaction preserving FIFO order + optional ballistic kick/gravity arc
  const texts = state.floatingTexts;
  let write = 0;
  for (let read = 0; read < texts.length; read++) {
    const ft = texts[read];
    ft.elapsed += vfxDt;
    if (!reducedMotion) {
      ft.xNorm += ft.vxNorm * vfxDt;
      ft.vyNorm += ft.gravityYNorm * vfxDt;
    }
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
  const shadowOff = FLOATING_TEXT_TUNING.shadowOffsetPx * refScale;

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

    const popScale = computeFloatingTextPopScale(ft.elapsed, ft.tier, reducedMotion);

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

    if (popScale !== 1) {
      ctx.save();
      ctx.translate(drawX, drawY);
      ctx.scale(popScale, popScale);
      // Hard 2px offset obsidian drop-shadow -> heavy rounded stroke -> vibrant fill (0 shadowBlur)
      ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
      ctx.fillText(ft.text, shadowOff, shadowOff);
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    } else {
      ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
      ctx.fillText(ft.text, drawX + shadowOff, drawY + shadowOff);
      ctx.strokeText(ft.text, drawX, drawY);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, drawX, drawY);
    }
  }
  ctx.restore();
}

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
    banner.priority >= 2 ? 'major' : 'standard',
    reducedMotion,
  );

  const cx = w * 0.5;
  const cy = h * FLOATING_TEXT_TUNING.verdictYFrac;
  const fontPx = Math.round(18.5 * refScale);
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

  // Hard offset obsidian backing plate for crisp separation over road & thumb edge
  ctx.save();
  ctx.translate(0, 2.5 * refScale);
  traceChamferedPill(ctx, halfW + 1.5 * refScale, halfH + 1.5 * refScale, cut);
  ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
  ctx.fill();
  ctx.restore();

  // Chamfered dark obsidian pill body + colored 2px border
  traceChamferedPill(ctx, halfW, halfH, cut);
  ctx.fillStyle = 'rgba(8, 5, 14, 0.9)';
  ctx.fill();
  ctx.fillStyle = banner.bgColor;
  ctx.fill();
  ctx.strokeStyle = banner.borderColor;
  ctx.lineWidth = 2.2 * refScale;
  ctx.stroke();

  // Subtle gilded/tinted inner chamfer accent
  traceChamferedPill(ctx, halfW - 3 * refScale, halfH - 3 * refScale, Math.max(3, cut - 2 * refScale));
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1 * refScale;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = FLOATING_TEXT_TUNING.outlineColor;
  ctx.fillText(banner.text, shadowOff, 1 + shadowOff);
  ctx.lineWidth = 4.6 * refScale;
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
