import { spriteAtlas } from '../../assets/sprites';
import type { CombatState, EnemyArchetype } from '../../engine';
import {
  ELEMENTAL_KO_TUNING,
  getEnemyScreenAnchor,
  getRefScale,
  ROAD_PERSPECTIVE,
} from './constants';
import type { EnemyKoTier, KoDissolveState, RoadAdvanceState } from './types';

export interface EnemyEntranceStrideTransform {
  scaleMult: number;
  depthOffsetY: number;
  alpha: number;
}

const STRIDE_TRANSFORM_SCRATCH: EnemyEntranceStrideTransform = {
  scaleMult: 1,
  depthOffsetY: 0,
  alpha: 1,
};

export function createKoDissolveState(): KoDissolveState {
  return {
    active: false,
    archetype: 'bandit',
    tier: 'standard',
    frameIndex: 0,
    x: 0,
    y: 0,
    size: 156,
    footY: 0,
    scale: 1,
    sliceCount: ELEMENTAL_KO_TUNING.koStandardSlices,
    elapsedSec: 0,
    durationSec: ELEMENTAL_KO_TUNING.koStandardDurationSec,
  };
}

export function resetKoDissolveState(state: KoDissolveState): void {
  state.active = false;
  state.elapsedSec = 0;
}

export function createRoadAdvanceState(): RoadAdvanceState {
  return {
    surgeActive: false,
    surgeElapsedSec: 0,
    extraScrollDistance: 0,
    strideActive: false,
    strideElapsedSec: 0,
    seenWaveNumber: -1,
    seenEnemyKey: null,
    hadEnemyInWave: false,
  };
}

export function resetRoadAdvanceState(state: RoadAdvanceState): void {
  state.surgeActive = false;
  state.surgeElapsedSec = 0;
  state.extraScrollDistance = 0;
  state.strideActive = false;
  state.strideElapsedSec = 0;
  state.seenWaveNumber = -1;
  state.seenEnemyKey = null;
  state.hadEnemyInWave = false;
}

export function resolveEnemyKoTier(
  archetype: EnemyArchetype,
  enemyName: string,
  isBoss?: boolean,
  isMidBoss?: boolean,
): EnemyKoTier {
  if (isBoss || archetype.endsWith('_boss')) {
    return 'boss';
  }
  if (isMidBoss || /champion|elite/i.test(enemyName)) {
    return 'champion';
  }
  return 'standard';
}

/**
 * Captures the defeated enemy's exact last rendered frame, draw rectangle, and tier
 * into the pre-allocated `KoDissolveState` (zero object allocations, 0ms simulation stall).
 */
export function captureKoDissolveSnapshot(
  koState: KoDissolveState,
  params: {
    archetype: EnemyArchetype;
    tier: EnemyKoTier;
    frameIndex: number;
    x: number;
    y: number;
    size: number;
    footY: number;
    scale: number;
    viewportW: number;
    viewportH: number;
    hasLiveSnapshot: boolean;
    reducedMotion: boolean;
  },
): void {
  koState.active = true;
  koState.archetype = params.archetype;
  koState.tier = params.tier;
  koState.sliceCount =
    params.tier === 'standard'
      ? ELEMENTAL_KO_TUNING.koStandardSlices
      : ELEMENTAL_KO_TUNING.koEliteSlices;
  koState.elapsedSec = 0;
  koState.durationSec = params.reducedMotion
    ? ELEMENTAL_KO_TUNING.koReducedDurationSec
    : params.tier === 'standard'
      ? ELEMENTAL_KO_TUNING.koStandardDurationSec
      : ELEMENTAL_KO_TUNING.koEliteDurationSec;

  if (params.hasLiveSnapshot && params.size > 0) {
    koState.frameIndex = params.frameIndex;
    koState.x = params.x;
    koState.y = params.y;
    koState.size = params.size;
    koState.footY = params.footY;
    koState.scale = params.scale;
    return;
  }

  const anchor = getEnemyScreenAnchor(params.viewportW, params.viewportH, 0);
  const baseSize =
    params.tier === 'boss' ? 182 : params.tier === 'champion' ? 168 : 156;
  const scaledSize = baseSize * anchor.scale;
  const sprite = spriteAtlas.getEnemySprite(params.archetype);
  koState.frameIndex = sprite ? sprite.tags.death.from : 0;
  koState.x = anchor.x - scaledSize * 0.5;
  koState.y = anchor.footY + (-baseSize + 10) * anchor.scale;
  koState.size = scaledSize;
  koState.footY = anchor.footY;
  koState.scale = anchor.scale;
}

export function advanceKoDissolve(koState: KoDissolveState, dt: number): void {
  if (!koState.active) return;
  koState.elapsedSec += dt;
  if (koState.elapsedSec >= koState.durationSec) {
    koState.active = false;
    koState.elapsedSec = 0;
  }
}

/**
 * Renders the defeated enemy's pixelated integer horizontal strip-slice obsidian dissolve
 * (`8` bands standard, `10` bands champion/boss) using nearest-neighbor `ctx.drawImage`
 * slicing (zero `OffscreenCanvas`, zero `getImageData`, zero shadow-blur).
 */
export function drawKoDissolveGhost(
  ctx: CanvasRenderingContext2D,
  koState: KoDissolveState,
  reducedMotion: boolean,
): void {
  if (!koState.active || koState.durationSec <= 0) return;

  const progress = Math.min(1, koState.elapsedSec / koState.durationSec);
  const centerX = koState.x + koState.size * 0.5;
  const s = Math.max(0.45, koState.scale);
  const isElite = koState.tier !== 'standard';

  // Fading grounded contact shadow
  const shadowAlpha = Math.max(0, 1 - progress * 1.15);
  if (shadowAlpha > 0.02) {
    const rx = (koState.tier === 'boss' ? 58 : 46) * s;
    const ry = (koState.tier === 'boss' ? 15.5 : 12.5) * s;
    ctx.fillStyle = `rgba(8, 5, 14, ${(0.34 * shadowAlpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(centerX, koState.footY + 4 * s, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Compact radial obsidian-and-gold ground shock-ring on Champion & Road Boss KO
  if (isElite && !reducedMotion && progress < 0.85) {
    const ringT = progress / 0.85;
    const ringEase = 1 - Math.pow(1 - ringT, 3);
    const ringRx = (34 + ringEase * (koState.tier === 'boss' ? 54 : 40)) * s;
    const ringRy = ringRx * 0.27;
    const ringAlpha = (1 - ringT) * 0.78;

    ctx.save();
    ctx.globalAlpha = ringAlpha;
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(2.5, 4.2 * s);
    ctx.beginPath();
    ctx.ellipse(centerX, koState.footY + 4 * s, ringRx, ringRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = koState.tier === 'boss' ? '#ffe793' : '#f5c84c';
    ctx.lineWidth = Math.max(1.2, 1.9 * s);
    ctx.stroke();
    ctx.restore();
  }

  const enemySprite = spriteAtlas.getEnemySprite(koState.archetype);

  // Accessibility reducedMotion path: crisp 220ms stationary opacity fade (zero slice drift)
  if (reducedMotion) {
    const fadeAlpha = Math.max(0, 1 - progress);
    if (fadeAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    if (enemySprite) {
      const rect =
        enemySprite.frames[koState.frameIndex] ??
        enemySprite.frames[enemySprite.tags.death.from] ??
        enemySprite.frames[0];
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        enemySprite.image,
        rect.x,
        rect.y,
        rect.w,
        rect.h,
        koState.x,
        koState.y,
        koState.size,
        koState.size,
      );
      ctx.imageSmoothingEnabled = prevSmooth;
    } else {
      ctx.fillStyle = '#1a112b';
      ctx.fillRect(
        koState.x + koState.size * 0.26,
        koState.y + koState.size * 0.18,
        koState.size * 0.48,
        koState.size * 0.72,
      );
    }
    ctx.restore();
    return;
  }

  const sliceCount = koState.sliceCount;
  const inSnapPhase = koState.elapsedSec <= ELEMENTAL_KO_TUNING.koSnapFlashSec;
  const snapRatio = inSnapPhase
    ? 1 - koState.elapsedSec / ELEMENTAL_KO_TUNING.koSnapFlashSec
    : 0;
  const dissolveSpan = Math.max(
    0.05,
    koState.durationSec - ELEMENTAL_KO_TUNING.koSnapFlashSec,
  );
  const dissolveGlobal = inSnapPhase
    ? 0
    : Math.min(1, (koState.elapsedSec - ELEMENTAL_KO_TUNING.koSnapFlashSec) / dissolveSpan);

  ctx.save();
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;

  const rect = enemySprite
    ? (enemySprite.frames[koState.frameIndex] ??
      enemySprite.frames[enemySprite.tags.death.from] ??
      enemySprite.frames[0])
    : null;
  const srcFrameH = rect ? rect.h : 64;
  const srcFrameW = rect ? rect.w : 64;

  for (let band = 0; band < sliceCount; band++) {
    const srcRow0 = Math.floor((band * srcFrameH) / sliceCount);
    const srcRow1 = Math.floor(((band + 1) * srcFrameH) / sliceCount);
    const sliceH = srcRow1 - srcRow0;
    if (sliceH <= 0) continue;

    // Bottom strips dissolve first and drift gently upward + alternating outward
    const bottomOrder = (sliceCount - 1 - band) / Math.max(1, sliceCount - 1);
    const bandLead = (1 - bottomOrder) * 0.24;
    const bandT = inSnapPhase
      ? 0
      : Math.max(0, Math.min(1, (dissolveGlobal - bandLead) / 0.76));
    if (bandT >= 0.995) continue;

    const dir = (band & 1) === 0 ? -1 : 1;
    const driftAmpPx = (3.2 + ((band * 3) % 5) * 1.15) * s;
    const driftX = inSnapPhase ? 0 : dir * driftAmpPx * bandT;
    const liftY = inSnapPhase ? 0 : (3.5 + bottomOrder * 9.5) * bandT * s;
    // Quantized 6-step opacity decay keeps pixel-art dissolve crisp
    const rawAlpha = inSnapPhase ? 1 : Math.max(0, 1 - bandT);
    const bandAlpha = inSnapPhase ? 1 : Math.ceil(rawAlpha * 6) / 6;

    const destY = koState.y + (srcRow0 / srcFrameH) * koState.size - liftY;
    const destH = (sliceH / srcFrameH) * koState.size;
    const destX = koState.x + driftX;

    ctx.globalAlpha = bandAlpha;
    if (enemySprite && rect) {
      ctx.drawImage(
        enemySprite.image,
        rect.x,
        rect.y + srcRow0,
        srcFrameW,
        sliceH,
        destX,
        destY,
        koState.size,
        destH,
      );

      // 0-70ms white-gold high-contrast death snap across integer strips
      if (snapRatio > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.66, snapRatio * 0.66);
        ctx.drawImage(
          enemySprite.image,
          rect.x,
          rect.y + srcRow0,
          srcFrameW,
          sliceH,
          destX,
          destY,
          koState.size,
          destH,
        );
        ctx.restore();
      }
    } else {
      // Unloaded/headless integer-sliced obsidian-and-gold fallback strips
      const insetX = koState.size * 0.25;
      const bodyW = koState.size * 0.5;
      ctx.fillStyle = inSnapPhase ? '#ffe793' : '#1a112b';
      ctx.fillRect(destX + insetX, destY, bodyW, Math.max(1, destH - 0.5));
      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = 1;
      ctx.strokeRect(destX + insetX, destY, bodyW, Math.max(1, destH - 0.5));
    }

    // Dissolving obsidian-ash & gold-ember pixel trim along active separating bands
    if (!inSnapPhase && bandT > 0.12 && bandT < 0.82) {
      const fleckX = centerX + driftX * 1.45 + dir * (10 + (band % 3) * 5) * s;
      const fleckSz = Math.max(1.6, (isElite ? 3.2 : 2.5) * s);
      ctx.globalAlpha = bandAlpha * 0.9;
      ctx.fillStyle = '#08050e';
      ctx.fillRect(fleckX - 1, destY + destH * 0.35 - 1, fleckSz + 2, fleckSz + 2);
      ctx.fillStyle = (band & 1) === 0 ? '#ffe793' : '#7c3aed';
      ctx.fillRect(fleckX, destY + destH * 0.35, fleckSz, fleckSz);
    }
  }

  ctx.imageSmoothingEnabled = prevSmooth;
  ctx.restore();
}

/**
 * Detects mid-wave next-enemy arrivals read-only from `CombatState`, triggering
 * the `~340ms` road-scroll surge and `~240ms` depth stride-in (yielding stride
 * scale bounce cleanly to Boss Intro arrival settles when `enemy.isBoss` is true).
 */
export function syncRoadAdvanceOnFrame(
  roadState: RoadAdvanceState,
  combat: CombatState,
): boolean {
  if (combat.waveNumber !== roadState.seenWaveNumber) {
    roadState.seenWaveNumber = combat.waveNumber;
    roadState.seenEnemyKey = combat.enemy
      ? `${combat.waveNumber}:${combat.enemy.instanceId}`
      : null;
    roadState.hadEnemyInWave = combat.enemy !== null;
    roadState.surgeActive = false;
    roadState.surgeElapsedSec = 0;
    roadState.strideActive = false;
    roadState.strideElapsedSec = 0;
    return false;
  }

  if (!combat.enemy) {
    return false;
  }

  const nextKey = `${combat.waveNumber}:${combat.enemy.instanceId}`;
  if (nextKey === roadState.seenEnemyKey) {
    roadState.hadEnemyInWave = true;
    return false;
  }

  const isMidWaveTransition =
    roadState.hadEnemyInWave && combat.status === 'fighting';
  roadState.seenEnemyKey = nextKey;
  roadState.hadEnemyInWave = true;

  if (!isMidWaveTransition) {
    return false;
  }

  roadState.surgeActive = true;
  roadState.surgeElapsedSec = 0;

  // Defer depth scale bounce when Road Boss spawns so Boss Intro arrival settle owns the entrance
  if (combat.enemy.isBoss) {
    roadState.strideActive = false;
    roadState.strideElapsedSec = 0;
  } else {
    roadState.strideActive = true;
    roadState.strideElapsedSec = 0;
  }

  return true;
}

export function getRoadAdvanceScrollMultiplier(
  roadState: RoadAdvanceState,
  reducedMotion: boolean,
): number {
  if (reducedMotion || !roadState.surgeActive) {
    return 1.0;
  }
  const t = Math.min(
    1,
    Math.max(0, roadState.surgeElapsedSec / ELEMENTAL_KO_TUNING.roadSurgeDurationSec),
  );
  const decay = Math.pow(1 - t, 3);
  return 1 + ELEMENTAL_KO_TUNING.roadSurgePeakExtraMult * decay;
}

export function advanceRoadAdvance(
  roadState: RoadAdvanceState,
  dt: number,
  reducedMotion: boolean,
): void {
  if (roadState.surgeActive) {
    if (!reducedMotion) {
      const mult = getRoadAdvanceScrollMultiplier(roadState, false);
      roadState.extraScrollDistance +=
        (mult - 1) * ELEMENTAL_KO_TUNING.roadSurgeBaseRate * dt;
    }
    roadState.surgeElapsedSec += dt;
    if (roadState.surgeElapsedSec >= ELEMENTAL_KO_TUNING.roadSurgeDurationSec) {
      roadState.surgeActive = false;
      roadState.surgeElapsedSec = 0;
    }
  }

  if (roadState.strideActive) {
    const strideDur = reducedMotion
      ? ELEMENTAL_KO_TUNING.enemyStrideReducedFadeSec
      : ELEMENTAL_KO_TUNING.enemyStrideDurationSec;
    roadState.strideElapsedSec += dt;
    if (roadState.strideElapsedSec >= strideDur) {
      roadState.strideActive = false;
      roadState.strideElapsedSec = 0;
    }
  }
}

/**
 * Computes the zero-allocation stride-in depth scale (`0.76x -> 1.0x`), subtle
 * horizon depth lift, and `reducedMotion` stationary fade-in alpha for newly
 * spawned non-Boss enemies.
 */
export function getEnemyEntranceStrideTransform(
  roadState: RoadAdvanceState,
  isBoss: boolean,
  viewportH: number,
  reducedMotion: boolean,
): EnemyEntranceStrideTransform {
  STRIDE_TRANSFORM_SCRATCH.scaleMult = 1;
  STRIDE_TRANSFORM_SCRATCH.depthOffsetY = 0;
  STRIDE_TRANSFORM_SCRATCH.alpha = 1;

  if (isBoss || !roadState.strideActive) {
    return STRIDE_TRANSFORM_SCRATCH;
  }

  if (reducedMotion) {
    const fadeT = Math.min(
      1,
      Math.max(0, roadState.strideElapsedSec / ELEMENTAL_KO_TUNING.enemyStrideReducedFadeSec),
    );
    STRIDE_TRANSFORM_SCRATCH.alpha = 0.25 + 0.75 * fadeT;
    return STRIDE_TRANSFORM_SCRATCH;
  }

  const t = Math.min(
    1,
    Math.max(0, roadState.strideElapsedSec / ELEMENTAL_KO_TUNING.enemyStrideDurationSec),
  );
  const easeOut = 1 - Math.pow(1 - t, 3);
  const startScale = ELEMENTAL_KO_TUNING.enemyStrideStartScale;
  STRIDE_TRANSFORM_SCRATCH.scaleMult = startScale + (1 - startScale) * easeOut;
  STRIDE_TRANSFORM_SCRATCH.depthOffsetY =
    -(1 - easeOut) * ELEMENTAL_KO_TUNING.enemyStrideDepthLiftPx * getRefScale(viewportH);
  STRIDE_TRANSFORM_SCRATCH.alpha = Math.min(1, 0.55 + easeOut * 0.55);
  return STRIDE_TRANSFORM_SCRATCH;
}

/**
 * Draws `6` (`3` left, `3` right) ultra-subtle low-alpha (`<= 0.16`) forward
 * perspective speed-lines hugging ONLY the extreme outer `10%` edges of the
 * viewport during the peak `180ms` of a mid-wave road-advance rush.
 */
export function drawRoadAdvanceSpeedLines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  roadState: RoadAdvanceState,
  reducedMotion: boolean,
): void {
  if (
    reducedMotion ||
    !roadState.surgeActive ||
    roadState.surgeElapsedSec >= ELEMENTAL_KO_TUNING.roadSpeedLineWindowSec
  ) {
    return;
  }

  const winT = roadState.surgeElapsedSec / ELEMENTAL_KO_TUNING.roadSpeedLineWindowSec;
  const envelope = Math.sin(winT * Math.PI);
  const alpha = Math.min(
    ELEMENTAL_KO_TUNING.roadSpeedLineMaxAlpha,
    ELEMENTAL_KO_TUNING.roadSpeedLineMaxAlpha * envelope,
  );
  if (alpha <= 0.01) return;

  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const marginW = w * ELEMENTAL_KO_TUNING.roadOuterMarginFrac;
  const refScale = getRefScale(h);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#ffe793';
  ctx.lineWidth = Math.max(1, 1.35 * refScale);
  ctx.lineCap = 'round';

  for (let i = 0; i < 3; i++) {
    const laneFrac = 0.22 + i * 0.28;
    const yStart = horizonY + (h - horizonY) * (0.16 + i * 0.17 + winT * 0.12);
    const segLen = (26 + i * 14) * refScale;

    // Left outer <= 10% edge
    const lx0 = marginW * (0.86 - laneFrac * 0.45);
    const lx1 = Math.max(2, lx0 - marginW * 0.28);
    ctx.beginPath();
    ctx.moveTo(lx0, yStart);
    ctx.lineTo(lx1, yStart + segLen);
    ctx.stroke();

    // Right outer <= 10% edge
    const rx0 = w - lx0;
    const rx1 = Math.min(w - 2, w - lx1);
    ctx.beginPath();
    ctx.moveTo(rx0, yStart);
    ctx.lineTo(rx1, yStart + segLen);
    ctx.stroke();
  }

  ctx.restore();
}
