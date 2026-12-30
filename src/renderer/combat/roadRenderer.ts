import { spriteAtlas } from '../../assets/sprites';
import type { BiomeId, BiomePalette } from '../../engine';
import {
  BIOME_ROAD_PROFILES,
  getRefScale,
  ROAD_PERSPECTIVE,
  type BiomeRoadProfile,
} from './constants';

const FALLBACK_MOUNTAIN_PEAKS: readonly [number, number][] = [
  [0.08, 0.06],
  [0.19, 0.03],
  [0.31, 0.085],
  [0.44, 0.04],
  [0.56, 0.09],
  [0.7, 0.035],
  [0.83, 0.075],
  [0.94, 0.045],
];

const PARALLAX_DIRS: readonly (-1 | 1)[] = [-1, 1];
const FOG_BAND_SPANS: readonly [number, number, number, number] = [0.045, 0.1, 0.16, 0.22];
const FOG_BAND_ALPHAS: readonly [number, number, number, number] = [0.54, 0.34, 0.18, 0.08];
const BASALT_JAG_OFFSETS: readonly number[] = [-0.28, -0.14, 0.06, 0.24, -0.19, 0.16];

/** Latched per-frame from `drawSkyAndHorizon` so `CombatCanvasRenderer` needs zero signature changes. */
let latchedReducedMotion = false;

export function getBiomeRoadProfile(biomeId?: BiomeId): BiomeRoadProfile {
  if (biomeId && Object.prototype.hasOwnProperty.call(BIOME_ROAD_PROFILES, biomeId)) {
    return BIOME_ROAD_PROFILES[biomeId];
  }
  return BIOME_ROAD_PROFILES.twilight_road;
}

function fillTrapezoid(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y0: number,
  halfW0: number,
  y1: number,
  halfW1: number,
): void {
  ctx.beginPath();
  ctx.moveTo(Math.round(cx - halfW0), Math.round(y0));
  ctx.lineTo(Math.round(cx + halfW0), Math.round(y0));
  ctx.lineTo(Math.round(cx + halfW1), Math.round(y1));
  ctx.lineTo(Math.round(cx - halfW1), Math.round(y1));
  ctx.closePath();
  ctx.fill();
}

function fillSideQuad(
  ctx: CanvasRenderingContext2D,
  x0Inner: number,
  x0Outer: number,
  y0: number,
  x1Inner: number,
  x1Outer: number,
  y1: number,
): void {
  ctx.beginPath();
  ctx.moveTo(Math.round(x0Inner), Math.round(y0));
  ctx.lineTo(Math.round(x0Outer), Math.round(y0));
  ctx.lineTo(Math.round(x1Outer), Math.round(y1));
  ctx.lineTo(Math.round(x1Inner), Math.round(y1));
  ctx.closePath();
  ctx.fill();
}

/**
 * Renders the biome sky vista (`320x160` handcrafted pixel art via nearest-neighbor cover-crop
 * anchored squarely to `horizonY + 4` with subtle camera-linked horizontal parallax) and stepped
 * dark ground-plane bands below `horizonY` (zero `createLinearGradient` or `createRadialGradient`).
 */
export function drawSkyAndHorizon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: BiomePalette,
  biomeId: BiomeId,
  scrollDistance: number,
  cameraSwayPx: number = 0,
  reducedMotion: boolean = false,
): void {
  latchedReducedMotion = reducedMotion;
  const horizonY = Math.round(h * ROAD_PERSPECTIVE.horizonYFrac);
  const groundSpan = h - horizonY + 20;
  const profile = getBiomeRoadProfile(biomeId);

  // 1. Stepped dark ground-plane bands below horizonY (zero gradient allocations)
  const g0H = Math.ceil(groundSpan * 0.24);
  const g1H = Math.ceil(groundSpan * 0.36);
  ctx.fillStyle = profile.vergeGroundBands[0];
  ctx.fillRect(-16, horizonY, w + 32, g0H + 2);
  ctx.fillStyle = profile.vergeGroundBands[1];
  ctx.fillRect(-16, horizonY + g0H, w + 32, g1H + 2);
  ctx.fillStyle = profile.vergeGroundBands[2];
  ctx.fillRect(-16, horizonY + g0H + g1H, w + 32, groundSpan - g0H - g1H + 4);

  // 2. Handcrafted 320x160 pixel-art biome vista (nearest-neighbor horizon-anchored cover-crop)
  const backdropImg = spriteAtlas.getBiomeBackdropImage(biomeId);
  if (backdropImg) {
    const imgW = backdropImg.naturalWidth;
    const imgH = backdropImg.naturalHeight;
    const destH = Math.ceil(horizonY) + 4;

    const clampedParallaxPx = reducedMotion
      ? 0
      : Math.max(-8, Math.min(8, -cameraSwayPx * 0.65));
    const overscanPx = reducedMotion ? 0 : 10;
    const destX = -overscanPx + clampedParallaxPx;
    const destW = w + overscanPx * 2;

    const coverScale = Math.max(destW / imgW, destH / imgH);
    const srcW = Math.min(imgW, destW / coverScale);
    const srcH = Math.min(imgH, destH / coverScale);

    const maxSx = Math.max(0, imgW - srcW);
    const parallaxSrcShift =
      maxSx > 0.5 && !reducedMotion ? clampedParallaxPx / coverScale : 0;
    const sx = Math.max(0, Math.min(maxSx, maxSx * 0.5 - parallaxSrcShift));
    const sy = Math.max(0, imgH - srcH);

    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      backdropImg,
      sx,
      sy,
      srcW,
      srcH,
      parallaxSrcShift !== 0 ? -overscanPx : destX,
      0,
      destW,
      destH,
    );
    ctx.imageSmoothingEnabled = prevSmoothing;
    return;
  }

  // 3. Procedural unloaded fallback (zero per-frame gradient or array allocations)
  drawProceduralSkyFallback(
    ctx,
    w,
    h,
    horizonY,
    palette,
    biomeId,
    reducedMotion ? 0 : scrollDistance,
  );
}

function drawProceduralSkyFallback(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  horizonY: number,
  palette: BiomePalette,
  biomeId: BiomeId,
  scrollDistance: number,
): void {
  const refScale = getRefScale(h);
  const cx = w * 0.5;

  // Stepped sky bands (zero createLinearGradient)
  const band1Y = Math.round(horizonY * 0.42);
  const band2Y = Math.round(horizonY * 0.74);
  ctx.fillStyle = palette.skyTop;
  ctx.fillRect(-16, -16, w + 32, band1Y + 18);
  ctx.fillStyle = palette.skyMid;
  ctx.fillRect(-16, band1Y, w + 32, band2Y - band1Y + 2);
  ctx.fillStyle = palette.skyBottom;
  ctx.fillRect(-16, band2Y, w + 32, horizonY - band2Y + 20);

  // Layered celestial halo & disc
  const moonX = cx + Math.min(w * 0.34, h * 0.38);
  const moonY = h * 0.16;
  ctx.save();
  ctx.fillStyle = palette.accentColor;
  ctx.globalAlpha = 0.08;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 54 * refScale, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 28 * refScale, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 13 * refScale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Distant mountain range
  ctx.fillStyle = palette.mountainColor;
  ctx.beginPath();
  ctx.moveTo(-16, horizonY + 2);
  for (let i = 0; i < FALLBACK_MOUNTAIN_PEAKS.length; i++) {
    const peak = FALLBACK_MOUNTAIN_PEAKS[i];
    ctx.lineTo(w * peak[0], horizonY - h * peak[1]);
  }
  ctx.lineTo(w + 16, horizonY + 2);
  ctx.closePath();
  ctx.fill();

  // 0.35x parallax midground silhouettes
  const parallaxPhase = (((scrollDistance * ROAD_PERSPECTIVE.parallaxFactor) % 1) + 1) % 1;
  ctx.save();
  ctx.fillStyle = palette.groundBottom;
  ctx.globalAlpha = 0.72;
  const silhouetteCount = ROAD_PERSPECTIVE.silhouetteCount;
  for (let i = 0; i < silhouetteCount; i++) {
    const slot = (i + parallaxPhase) / silhouetteCount;
    const spread = (0.14 + slot * 0.42) * w;
    const silH = h * (0.03 + slot * 0.055);
    const silW = (10 + slot * 26) * refScale;

    for (let d = 0; d < PARALLAX_DIRS.length; d++) {
      const dir = PARALLAX_DIRS[d];
      const sx = cx + dir * spread;
      ctx.beginPath();
      if (biomeId === 'iron_citadel') {
        ctx.moveTo(sx - silW * 0.45, horizonY);
        ctx.lineTo(sx - silW * 0.45, horizonY - silH * 0.72);
        ctx.lineTo(sx, horizonY - silH * 1.15);
        ctx.lineTo(sx + silW * 0.45, horizonY - silH * 0.72);
        ctx.lineTo(sx + silW * 0.45, horizonY);
      } else if (biomeId === 'ashen_wastes') {
        ctx.moveTo(sx - silW * 0.6, horizonY);
        ctx.lineTo(sx - silW * 0.15, horizonY - silH * 1.1);
        ctx.lineTo(sx + silW * 0.25, horizonY - silH * 0.65);
        ctx.lineTo(sx + silW * 0.6, horizonY);
      } else {
        ctx.moveTo(sx - silW * 0.5, horizonY);
        ctx.lineTo(sx, horizonY - silH);
        ctx.lineTo(sx + silW * 0.5, horizonY);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Renders one of 5 bespoke biome-authentic perspective road surfaces, foreshortened
 * seams/planks/cracks/curbs, dark combat-safe center corridor, stepped horizon fog blend,
 * Boss Phase 2 Enrage crimson edge overlay, and 48x64 pixel-art roadside props
 * (zero shadow-blur, zero `createLinearGradient` / `createRadialGradient`, zero heap churn).
 */
export function drawPerspectiveRoad(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scrollDistance: number,
  palette: BiomePalette,
  biomeId: BiomeId,
  isBossEnraged: boolean = false,
  reducedMotionOverride?: boolean,
  clockSecOverride?: number,
): void {
  const reducedMotion =
    reducedMotionOverride !== undefined ? reducedMotionOverride : latchedReducedMotion;
  const effectiveScroll = reducedMotion ? 0 : scrollDistance;
  const animClockSec = reducedMotion
    ? 0
    : clockSecOverride !== undefined
      ? clockSecOverride
      : typeof performance !== 'undefined'
        ? performance.now() * 0.001
        : 0;

  const profile = getBiomeRoadProfile(biomeId);
  const cx = w * 0.5;
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const bottomY = h + 8;
  const roadSpanY = bottomY - horizonY;
  const refScale = getRefScale(h);

  // Height-proportional road width prevents widescreen stretching and preserves prop anchors
  const topHalfW = Math.min(w * 0.11, h * 0.055);
  const bottomHalfW = Math.min(w * 0.62, h * 0.36);
  const halfWSpan = bottomHalfW - topHalfW;

  // Subtle dark verge grounding strip at horizonY
  ctx.save();
  ctx.fillStyle = profile.vergeGroundBands[2];
  ctx.globalAlpha = 0.38;
  ctx.fillRect(-16, Math.round(horizonY - 1), w + 32, Math.round(8 * refScale));
  ctx.restore();

  // Base trapezoid roadbed fill
  ctx.fillStyle = profile.courseColors[0];
  fillTrapezoid(ctx, cx, horizonY, topHalfW, bottomY, bottomHalfW);

  // Foreshortened perspective courses, biome-specific surface joinery & shoulder curb blocks
  const isTimber = profile.surfaceStyle === 'timber_causeway';
  const courseCount = isTimber
    ? ROAD_PERSPECTIVE.timberCourseCount
    : ROAD_PERSPECTIVE.surfaceCourseCount;
  const rawPhase = (((effectiveScroll * 2.2 * courseCount) / ROAD_PERSPECTIVE.segmentCount) % 1 + 1) % 1;
  const scrollWhole = Math.floor(
    (effectiveScroll * 2.2 * courseCount) / ROAD_PERSPECTIVE.segmentCount,
  );

  for (let i = -1; i < courseCount; i++) {
    const t0 = Math.max(0, (i + rawPhase) / courseCount);
    const t1 = Math.min(1, (i + 1 + rawPhase) / courseCount);
    if (t1 <= t0 + 0.001) continue;

    const p0 = Math.pow(t0, 2.15);
    const p1 = Math.pow(t1, 2.15);
    const y0 = horizonY + roadSpanY * p0;
    const y1 = horizonY + roadSpanY * p1;
    const bandH = y1 - y0;
    if (bandH < 0.75) continue;

    const hw0 = topHalfW + halfWSpan * p0;
    const hw1 = topHalfW + halfWSpan * p1;
    const courseId = i - scrollWhole;
    const parity = ((courseId % 2) + 2) % 2;

    // Alternating stone/plank/basalt/plate course tone
    if (parity === 1) {
      ctx.fillStyle = profile.courseColors[1];
      fillTrapezoid(ctx, cx, y0, hw0, y1, hw1);
    }

    // Biome-specific surface detail (seams, planks, fractures, frost glints, rivets)
    drawBiomeCourseDetail(
      ctx,
      profile,
      cx,
      y0,
      y1,
      hw0,
      hw1,
      p0,
      p1,
      courseId,
      parity,
      refScale,
      reducedMotion,
    );
  }

  // Dark, low-noise central combat corridor (keeps enemy shadows, Chill shards, sigils & sparks high-contrast)
  drawCombatSafeCenterCorridor(
    ctx,
    profile,
    cx,
    horizonY,
    bottomY,
    topHalfW,
    bottomHalfW,
    refScale,
  );

  // Biome-specific continuous curbs, rails, snow-drifts, magma fissures & gilded Citadel inlays
  drawBiomeCurbs(
    ctx,
    profile,
    cx,
    horizonY,
    bottomY,
    topHalfW,
    bottomHalfW,
    rawPhase,
    scrollWhole,
    courseCount,
    refScale,
    animClockSec,
    reducedMotion,
  );

  // Stepped atmospheric horizon fog blend across top ~22% of road (zero per-frame gradients)
  drawHorizonAtmosphericBlend(ctx, profile, cx, horizonY, roadSpanY, topHalfW, halfWSpan);

  // Phase 2 Boss Enrage crimson-gold tension rim overlay (cleanly frames all 5 biome curbs)
  if (isBossEnraged) {
    drawBossEnrageCurbOverlay(ctx, cx, horizonY, bottomY, topHalfW, bottomHalfW, refScale);
  }

  // Scrolling 48x64 pixel-art roadside props (anchored along road verges outside curbs)
  drawRoadsideProps(
    ctx,
    w,
    cx,
    horizonY,
    bottomY,
    topHalfW,
    bottomHalfW,
    effectiveScroll,
    biomeId,
    palette,
    refScale,
  );
}

/** Convenience alias for `drawPerspectiveRoad`. */
export const drawRoad = drawPerspectiveRoad;

function drawBiomeCourseDetail(
  ctx: CanvasRenderingContext2D,
  profile: BiomeRoadProfile,
  cx: number,
  y0: number,
  y1: number,
  hw0: number,
  hw1: number,
  _p0: number,
  p1: number,
  courseId: number,
  parity: number,
  refScale: number,
  reducedMotion: boolean,
): void {
  const seamH = Math.max(1, Math.round((0.9 + p1 * 2.1) * refScale));
  const midY = (y0 + y1) * 0.5;
  const midHW = (hw0 + hw1) * 0.5;

  switch (profile.surfaceStyle) {
    case 'obsidian_flagstones': {
      // Horizontal recessed mortar joint + alternating course top-edge bevel
      ctx.fillStyle = profile.seamColor;
      fillTrapezoid(ctx, cx, y0, hw0, Math.min(y1, y0 + seamH), hw0 + (hw1 - hw0) * 0.08);

      if (parity === 0 && y1 - y0 > 3) {
        ctx.fillStyle = profile.bevelHighlightColor;
        fillTrapezoid(
          ctx,
          cx,
          y0 + seamH,
          hw0 * 0.98,
          Math.min(y1, y0 + seamH + Math.max(1, seamH * 0.65)),
          hw0 * 0.98,
        );
      }

      // Staggered running-bond vertical flagstone mortar joints
      ctx.strokeStyle = profile.seamColor;
      ctx.lineWidth = Math.max(1, (0.8 + p1 * 1.4) * refScale);
      const shift = parity === 0 ? -0.16 : 0.16;
      for (let j = -1; j <= 1; j++) {
        const frac = j * 0.48 + shift;
        if (Math.abs(frac) > 0.88) continue;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx + hw0 * frac), Math.round(y0));
        ctx.lineTo(Math.round(cx + hw1 * frac), Math.round(y1));
        ctx.stroke();
      }
      break;
    }

    case 'timber_causeway': {
      // Dark stagnant-water gap between weathered bog-oak boardwalk planks
      const gapH = Math.max(1, Math.round((1.1 + p1 * 2.6) * refScale));
      ctx.fillStyle = profile.seamColor;
      fillTrapezoid(ctx, cx, y0, hw0, Math.min(y1, y0 + gapH), hw0 + (hw1 - hw0) * 0.1);

      if (y1 - y0 > gapH + 2) {
        // Subtle weathered top-plank rim
        ctx.fillStyle = profile.bevelHighlightColor;
        fillTrapezoid(
          ctx,
          cx,
          y0 + gapH,
          hw0 * 0.96,
          Math.min(y1, y0 + gapH + Math.max(1, Math.round(1.1 * refScale))),
          hw0 * 0.96,
        );

        // Subtle dark wood-grain notch on outer plank thirds
        const grainSide = ((courseId * 3) & 1) === 0 ? -1 : 1;
        const gx = cx + grainSide * midHW * 0.52;
        const gw = Math.max(3, midHW * 0.18);
        ctx.fillStyle = '#100e0b';
        ctx.fillRect(Math.round(gx - gw * 0.5), Math.round(midY), Math.round(gw), 1);

        // Crisp iron nail/bolt head pixel pairs near left & right stringer beams
        if (p1 > 0.08) {
          const nailSz = Math.max(1.5, Math.round((1.4 + p1 * 2.0) * refScale));
          for (let side = -1; side <= 1; side += 2) {
            const nx = Math.round(cx + side * (midHW * 0.86) - nailSz * 0.5);
            const ny = Math.round(midY - nailSz * 0.5);
            ctx.fillStyle = '#070b0a';
            ctx.fillRect(nx - 1, ny - 1, nailSz + 2, nailSz + 2);
            ctx.fillStyle = profile.curbSecondaryColor;
            ctx.fillRect(nx, ny, nailSz, nailSz);
          }
        }
      }
      break;
    }

    case 'volcanic_basalt': {
      // Jagged diagonal-stepped volcanic basalt fracture seam across slab course
      const jagIdx = ((courseId % BASALT_JAG_OFFSETS.length) + BASALT_JAG_OFFSETS.length) %
        BASALT_JAG_OFFSETS.length;
      const jagA = BASALT_JAG_OFFSETS[jagIdx];
      const jagB = BASALT_JAG_OFFSETS[(jagIdx + 2) % BASALT_JAG_OFFSETS.length];
      const stepY = y0 + (y1 - y0) * 0.24;

      ctx.strokeStyle = profile.seamColor;
      ctx.lineWidth = Math.max(1.2, (1.1 + p1 * 2.1) * refScale);
      ctx.beginPath();
      ctx.moveTo(Math.round(cx - hw0), Math.round(y0));
      ctx.lineTo(Math.round(cx - hw0 * 0.48), Math.round(stepY + jagA * (y1 - y0) * 0.4));
      ctx.lineTo(Math.round(cx + hw0 * 0.08), Math.round(y0 + 1));
      ctx.lineTo(Math.round(cx + hw0 * 0.54), Math.round(stepY + jagB * (y1 - y0) * 0.4));
      ctx.lineTo(Math.round(cx + hw0), Math.round(y0));
      ctx.stroke();

      // Diagonal side-slab basalt fracture (kept outside central combat lane)
      const diagSide = parity === 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(cx + diagSide * hw0 * 0.58), Math.round(y0));
      ctx.lineTo(Math.round(cx + diagSide * hw1 * 0.72), Math.round(y1));
      ctx.stroke();
      break;
    }

    case 'frosted_flagstones': {
      // Crisp dark-indigo recessed keep flagstone joints
      ctx.fillStyle = profile.seamColor;
      fillTrapezoid(ctx, cx, y0, hw0, Math.min(y1, y0 + seamH), hw0);

      ctx.strokeStyle = profile.seamColor;
      ctx.lineWidth = Math.max(1, (0.85 + p1 * 1.4) * refScale);
      const jointFrac = parity === 0 ? 0.54 : 0.68;
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        ctx.moveTo(Math.round(cx + side * hw0 * jointFrac), Math.round(y0));
        ctx.lineTo(Math.round(cx + side * hw1 * jointFrac), Math.round(y1));
        ctx.stroke();
      }

      // Sparse diagonal pale-cyan frost-sheen glints strictly near outer >74% edges
      if (!reducedMotion && p1 > 0.14 && ((courseId * 5) & 3) === 1) {
        const glintSide = (courseId & 1) === 0 ? -1 : 1;
        const gx0 = cx + glintSide * midHW * 0.76;
        const gx1 = cx + glintSide * midHW * 0.87;
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.globalAlpha = 0.24;
        ctx.lineWidth = Math.max(1, 1.3 * refScale);
        ctx.beginPath();
        ctx.moveTo(Math.round(gx0), Math.round(y0 + seamH + 1));
        ctx.lineTo(Math.round(gx1), Math.round(midY + (y1 - midY) * 0.45));
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'citadel_plates': {
      // Precision-cut beveled obsidian-iron fortress plate seams + outer iron corner rivets
      ctx.fillStyle = profile.seamColor;
      fillTrapezoid(ctx, cx, y0, hw0, Math.min(y1, y0 + seamH), hw0);

      if (y1 - y0 > seamH + 2) {
        ctx.fillStyle = profile.bevelHighlightColor;
        for (let side = -1; side <= 1; side += 2) {
          fillSideQuad(
            ctx,
            cx + side * hw0 * 0.58,
            cx + side * hw0 * 0.92,
            y0 + seamH,
            cx + side * hw0 * 0.58,
            cx + side * hw0 * 0.92,
            Math.min(y1, y0 + seamH + Math.max(1, Math.round(1.2 * refScale))),
          );
        }
      }

      // Recessed outer plate grid seams
      ctx.strokeStyle = profile.seamColor;
      ctx.lineWidth = Math.max(1, (0.9 + p1 * 1.5) * refScale);
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        ctx.moveTo(Math.round(cx + side * hw0 * 0.58), Math.round(y0));
        ctx.lineTo(Math.round(cx + side * hw1 * 0.58), Math.round(y1));
        ctx.stroke();
      }

      // Recessed iron corner rivets along outer fortress plates (|x - cx| >= 0.66 * halfW)
      if (p1 > 0.1 && y1 - y0 > 5) {
        const rivetSz = Math.max(1.5, Math.round((1.4 + p1 * 1.9) * refScale));
        const ry = Math.round(y0 + seamH + Math.max(1.5, (y1 - y0) * 0.22));
        for (let side = -1; side <= 1; side += 2) {
          for (let r = 0; r < 2; r++) {
            const frac = r === 0 ? 0.66 : 0.86;
            const rx = Math.round(cx + side * (hw0 + (hw1 - hw0) * 0.25) * frac - rivetSz * 0.5);
            ctx.fillStyle = '#08050e';
            ctx.fillRect(rx - 1, ry - 1, rivetSz + 2, rivetSz + 2);
            ctx.fillStyle = '#64748b';
            ctx.fillRect(rx, ry, rivetSz, rivetSz);
          }
        }
      }
      break;
    }
  }
}

function drawCombatSafeCenterCorridor(
  ctx: CanvasRenderingContext2D,
  profile: BiomeRoadProfile,
  cx: number,
  horizonY: number,
  bottomY: number,
  topHalfW: number,
  bottomHalfW: number,
  refScale: number,
): void {
  const safeFrac = ROAD_PERSPECTIVE.centerSafeCorridorFrac;
  ctx.save();
  ctx.fillStyle = profile.centerCorridorColor;
  ctx.globalAlpha = profile.centerCorridorAlpha;
  fillTrapezoid(ctx, cx, horizonY, topHalfW * safeFrac, bottomY, bottomHalfW * safeFrac);

  // Subtle biome-matched corridor framing (wheel-ruts on Twilight Road; dark carpet border on Citadel)
  if (profile.surfaceStyle === 'obsidian_flagstones') {
    ctx.globalAlpha = 0.34;
    ctx.fillStyle = '#08050e';
    for (let side = -1; side <= 1; side += 2) {
      fillSideQuad(
        ctx,
        cx + side * topHalfW * 0.42,
        cx + side * topHalfW * 0.54,
        horizonY,
        cx + side * bottomHalfW * 0.42,
        cx + side * bottomHalfW * 0.54,
        bottomY,
      );
    }
  } else if (profile.surfaceStyle === 'citadel_plates') {
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(1.2, 1.8 * refScale);
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.moveTo(Math.round(cx + side * topHalfW * safeFrac), Math.round(horizonY));
      ctx.lineTo(Math.round(cx + side * bottomHalfW * safeFrac), Math.round(bottomY));
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawBiomeCurbs(
  ctx: CanvasRenderingContext2D,
  profile: BiomeRoadProfile,
  cx: number,
  horizonY: number,
  bottomY: number,
  topHalfW: number,
  bottomHalfW: number,
  rawPhase: number,
  scrollWhole: number,
  courseCount: number,
  refScale: number,
  animClockSec: number,
  reducedMotion: boolean,
): void {
  const roadSpanY = bottomY - horizonY;
  const halfWSpan = bottomHalfW - topHalfW;
  const curbTopW = Math.max(1.6, 2.4 * refScale);
  const curbBotW = Math.max(8, 16 * refScale);

  // 1. Continuous architectural curb / stringer / snow-drift / gilded rail base on both shoulders
  for (let side = -1; side <= 1; side += 2) {
    const tIn = cx + side * (topHalfW - curbTopW * 0.35);
    const tOut = cx + side * (topHalfW + curbTopW * 0.65);
    const bIn = cx + side * (bottomHalfW - curbBotW * 0.35);
    const bOut = cx + side * (bottomHalfW + curbBotW * 0.65);

    if (profile.surfaceStyle === 'frosted_flagstones') {
      // Layered pixel-stepped snow-drift shoulder (#475569 shadow -> #94a3b8 drift -> #cbd5e1 frost ridge)
      ctx.fillStyle = profile.curbSecondaryColor;
      fillSideQuad(
        ctx,
        cx + side * (topHalfW - curbTopW * 0.65),
        tOut + side * curbTopW * 0.3,
        horizonY,
        cx + side * (bottomHalfW - curbBotW * 0.65),
        bOut + side * curbBotW * 0.3,
        bottomY,
      );
      ctx.fillStyle = profile.curbBaseColor;
      fillSideQuad(ctx, tIn, tOut, horizonY, bIn, bOut, bottomY);
      ctx.strokeStyle = profile.curbHighlightColor;
      ctx.lineWidth = Math.max(1.2, 2.0 * refScale);
      ctx.beginPath();
      ctx.moveTo(Math.round(tIn), Math.round(horizonY));
      ctx.lineTo(Math.round(bIn), Math.round(bottomY));
      ctx.stroke();
    } else if (profile.surfaceStyle === 'citadel_plates') {
      // Heavy dark-steel curb slab inlaid with burnished dark-gold architectural border rails
      ctx.fillStyle = profile.curbBaseColor;
      fillSideQuad(ctx, tIn, tOut, horizonY, bIn, bOut, bottomY);

      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = Math.max(1.5, 2.4 * refScale);
      ctx.beginPath();
      ctx.moveTo(Math.round(tIn), Math.round(horizonY));
      ctx.lineTo(Math.round(bIn), Math.round(bottomY));
      ctx.moveTo(Math.round(tOut), Math.round(horizonY));
      ctx.lineTo(Math.round(bOut), Math.round(bottomY));
      ctx.stroke();

      // Burnished dark-gold inlay strip (#a16207 base + #ca8a04 gold core)
      const gTopIn = cx + side * topHalfW;
      const gTopOut = cx + side * (topHalfW + curbTopW * 0.32);
      const gBotIn = cx + side * bottomHalfW;
      const gBotOut = cx + side * (bottomHalfW + curbBotW * 0.32);
      ctx.fillStyle = profile.curbSecondaryColor;
      fillSideQuad(ctx, gTopIn, gTopOut, horizonY, gBotIn, gBotOut, bottomY);

      ctx.strokeStyle = profile.curbHighlightColor;
      ctx.lineWidth = Math.max(1, 1.5 * refScale);
      ctx.beginPath();
      ctx.moveTo(Math.round((gTopIn + gTopOut) * 0.5), Math.round(horizonY));
      ctx.lineTo(Math.round((gBotIn + gBotOut) * 0.5), Math.round(bottomY));
      ctx.stroke();
    } else {
      // Chunky curbstone / timber stringer / jagged basalt ridge shoulder
      ctx.fillStyle = profile.curbBaseColor;
      fillSideQuad(ctx, tIn, tOut, horizonY, bIn, bOut, bottomY);

      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = Math.max(1.3, 2.0 * refScale);
      ctx.beginPath();
      ctx.moveTo(Math.round(tIn), Math.round(horizonY));
      ctx.lineTo(Math.round(bIn), Math.round(bottomY));
      ctx.stroke();

      if (profile.surfaceStyle === 'obsidian_flagstones') {
        // Faint twilight silver-lavender outer rim highlight
        ctx.save();
        ctx.strokeStyle = profile.curbHighlightColor;
        ctx.globalAlpha = 0.44;
        ctx.lineWidth = Math.max(1, 1.4 * refScale);
        ctx.beginPath();
        ctx.moveTo(Math.round(tOut), Math.round(horizonY));
        ctx.lineTo(Math.round(bOut), Math.round(bottomY));
        ctx.stroke();
        ctx.restore();
      } else if (profile.surfaceStyle === 'timber_causeway') {
        // Weathered timber stringer top highlight
        ctx.strokeStyle = profile.bevelHighlightColor;
        ctx.lineWidth = Math.max(1, 1.5 * refScale);
        ctx.beginPath();
        ctx.moveTo(Math.round((tIn + tOut) * 0.5), Math.round(horizonY));
        ctx.lineTo(Math.round((bIn + bOut) * 0.5), Math.round(bottomY));
        ctx.stroke();
      }
    }
  }

  // 2. Per-course foreshortened curbstone joints, guard posts, moss tufts & recessed outer magma veins
  const emberPulse = reducedMotion ? 0.34 : 0.3 + 0.14 * (0.5 + 0.5 * Math.sin(animClockSec * 2.3));

  for (let i = 0; i < courseCount; i++) {
    const t0 = (i + rawPhase) / courseCount;
    const t1 = Math.min(1, (i + 1 + rawPhase) / courseCount);
    const p0 = Math.pow(t0, 2.15);
    const p1 = Math.pow(t1, 2.15);
    if (p1 < 0.07) continue;

    const y0 = horizonY + roadSpanY * p0;
    const y1 = horizonY + roadSpanY * p1;
    const hw0 = topHalfW + halfWSpan * p0;
    const hw1 = topHalfW + halfWSpan * p1;
    const cw0 = curbTopW + (curbBotW - curbTopW) * p0;
    const cw1 = curbTopW + (curbBotW - curbTopW) * p1;
    const courseId = i - scrollWhole;

    for (let side = -1; side <= 1; side += 2) {
      const edgeX0 = cx + side * hw0;
      const edgeX1 = cx + side * hw1;

      if (profile.surfaceStyle === 'obsidian_flagstones') {
        // Chipped curbstone block cut + muted dark-moss crevice pip
        ctx.strokeStyle = '#08050e';
        ctx.lineWidth = Math.max(1, (1 + p0 * 1.6) * refScale);
        ctx.beginPath();
        ctx.moveTo(Math.round(edgeX0 - side * cw0 * 0.35), Math.round(y0));
        ctx.lineTo(Math.round(edgeX0 + side * cw0 * 0.65), Math.round(y0));
        ctx.stroke();

        if (((courseId + (side > 0 ? 1 : 0)) & 1) === 0) {
          const pipSz = Math.max(1.5, Math.round((1.5 + p0 * 2.4) * refScale));
          ctx.fillStyle = profile.curbSecondaryColor;
          ctx.fillRect(
            Math.round(edgeX0 - pipSz * 0.5),
            Math.round(y0 + 1),
            pipSz,
            pipSz,
          );
        }
      } else if (profile.surfaceStyle === 'timber_causeway') {
        // Periodic wooden boardwalk guard posts + muted murky-moss outer verge tufts
        if (((courseId % 3) + 3) % 3 === 0) {
          const postW = Math.max(2, Math.round((2.2 + p0 * 5.2) * refScale));
          const postH = Math.max(4, Math.round((4.5 + p0 * 12) * refScale));
          const px = Math.round(edgeX0 + side * cw0 * 0.25 - postW * 0.5);
          const py = Math.round(y0 - postH * 0.72);
          ctx.fillStyle = '#070b0a';
          ctx.fillRect(px - 1, py - 1, postW + 2, postH + 2);
          ctx.fillStyle = '#221e18';
          ctx.fillRect(px, py, postW, postH);
          ctx.fillStyle = '#332d24';
          ctx.fillRect(px, py, postW, Math.max(1, Math.round(postH * 0.22)));
        } else if ((courseId & 1) === 1) {
          const tuftW = Math.max(2, Math.round((2 + p0 * 4.5) * refScale));
          const tuftH = Math.max(1.5, Math.round((1.5 + p0 * 2.8) * refScale));
          ctx.fillStyle = profile.curbHighlightColor;
          ctx.fillRect(
            Math.round(edgeX0 + side * cw0 * 0.65 - tuftW * 0.5),
            Math.round(y0),
            tuftW,
            tuftH,
          );
        }
      } else if (profile.surfaceStyle === 'volcanic_basalt') {
        // Recessed outer-curb magma-ember vein glints (0.30-0.44 alpha; zero center glow)
        if (((courseId + (side > 0 ? 1 : 0)) % 2) === 0) {
          ctx.save();
          ctx.globalAlpha = emberPulse;
          ctx.strokeStyle = profile.curbSecondaryColor;
          ctx.lineWidth = Math.max(1.4, (1.4 + p0 * 2.2) * refScale);
          ctx.beginPath();
          ctx.moveTo(Math.round(edgeX0 + side * cw0 * 0.08), Math.round(y0 + 1));
          ctx.lineTo(
            Math.round((edgeX0 + edgeX1) * 0.5 + side * cw0 * 0.36),
            Math.round((y0 + y1) * 0.5),
          );
          ctx.lineTo(Math.round(edgeX1 + side * cw1 * 0.14), Math.round(y1 - 1));
          ctx.stroke();

          ctx.strokeStyle = profile.curbHighlightColor;
          ctx.lineWidth = Math.max(0.9, (0.8 + p0 * 1.1) * refScale);
          ctx.stroke();
          ctx.restore();
        }
      } else if (profile.surfaceStyle === 'frosted_flagstones') {
        // Stepped pixel snow-drift notches along outer curb
        if (((courseId + (side < 0 ? 1 : 0)) & 1) === 0) {
          const driftW = Math.max(2, Math.round((2.2 + p0 * 5.4) * refScale));
          const driftH = Math.max(1.5, Math.round((1.5 + p0 * 2.8) * refScale));
          const dx = side < 0 ? Math.round(edgeX0 - driftW * 0.35) : Math.round(edgeX0 - driftW * 0.65);
          ctx.fillStyle = profile.curbHighlightColor;
          ctx.fillRect(dx, Math.round(y0), driftW, driftH);
        }
      } else if (profile.surfaceStyle === 'citadel_plates') {
        // Transverse dark-steel curb joints & iron curb rivets flanking the gold inlay
        ctx.strokeStyle = '#08050e';
        ctx.lineWidth = Math.max(1, (0.9 + p0 * 1.4) * refScale);
        ctx.beginPath();
        ctx.moveTo(Math.round(edgeX0 - side * cw0 * 0.35), Math.round(y0));
        ctx.lineTo(Math.round(edgeX0 + side * cw0 * 0.65), Math.round(y0));
        ctx.stroke();
      }
    }
  }
}

function drawHorizonAtmosphericBlend(
  ctx: CanvasRenderingContext2D,
  profile: BiomeRoadProfile,
  cx: number,
  horizonY: number,
  roadSpanY: number,
  topHalfW: number,
  halfWSpan: number,
): void {
  const curbPad = 8;
  let prevSpan = 0;
  ctx.save();
  for (let b = 0; b < 4; b++) {
    const nextSpan = FOG_BAND_SPANS[b];
    const y0 = horizonY + roadSpanY * prevSpan;
    const y1 = horizonY + roadSpanY * nextSpan;
    const hw0 = topHalfW + halfWSpan * prevSpan + curbPad;
    const hw1 = topHalfW + halfWSpan * nextSpan + curbPad;
    ctx.fillStyle = profile.horizonFogBands[Math.min(2, b)];
    ctx.globalAlpha = FOG_BAND_ALPHAS[b];
    fillTrapezoid(ctx, cx, y0, hw0, y1, hw1);
    prevSpan = nextSpan;
  }
  ctx.restore();
}

function drawBossEnrageCurbOverlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  horizonY: number,
  bottomY: number,
  topHalfW: number,
  bottomHalfW: number,
  refScale: number,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(225, 29, 72, 0.28)';
  ctx.lineWidth = Math.max(3, 4.8 * refScale);
  ctx.beginPath();
  ctx.moveTo(Math.round(cx - topHalfW), Math.round(horizonY));
  ctx.lineTo(Math.round(cx - bottomHalfW), Math.round(bottomY));
  ctx.moveTo(Math.round(cx + topHalfW), Math.round(horizonY));
  ctx.lineTo(Math.round(cx + bottomHalfW), Math.round(bottomY));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(251, 113, 133, 0.68)';
  ctx.lineWidth = Math.max(1.5, 2.2 * refScale);
  ctx.stroke();
  ctx.restore();
}

function drawRoadsideProps(
  ctx: CanvasRenderingContext2D,
  w: number,
  cx: number,
  horizonY: number,
  bottomY: number,
  topHalfW: number,
  bottomHalfW: number,
  scrollDistance: number,
  biomeId: BiomeId,
  palette: BiomePalette,
  refScale: number,
): void {
  const propImg = spriteAtlas.getBiomePropImage(biomeId);
  const segmentCount = ROAD_PERSPECTIVE.segmentCount;
  const phase = (((scrollDistance * 2.2) % 1) + 1) % 1;
  const prevSmoothing = ctx.imageSmoothingEnabled;
  if (propImg) {
    ctx.imageSmoothingEnabled = false;
  }

  for (let i = 0; i < segmentCount; i++) {
    const linearT = (i + phase) / segmentCount;
    const perspT = Math.pow(linearT, 2.2);
    const y = horizonY + (bottomY - horizonY) * perspT;
    const halfW = topHalfW + (bottomHalfW - topHalfW) * perspT;
    const margin = (10 + perspT * 32) * refScale;

    if (propImg) {
      const spriteH = (16 + perspT * 78) * refScale;
      const spriteW = spriteH * 0.75;
      const leftX = cx - halfW - margin - spriteW * 0.35;
      const rightX = cx + halfW + margin + spriteW * 0.35;
      const alpha = Math.min(1, 0.42 + perspT * 0.68);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        propImg,
        Math.round(leftX - spriteW * 0.5),
        Math.round(y - spriteH),
        Math.round(spriteW),
        Math.round(spriteH),
      );
      ctx.translate(Math.round(rightX), Math.round(y));
      ctx.scale(-1, 1);
      ctx.drawImage(
        propImg,
        -Math.round(spriteW * 0.5),
        -Math.round(spriteH),
        Math.round(spriteW),
        Math.round(spriteH),
      );
      ctx.restore();

      const outerOffset = halfW + margin + spriteW + (38 + perspT * 108) * refScale;
      if (outerOffset < w * 0.54 && i % 2 === 1) {
        const outerH = spriteH * 0.74;
        const outerW = outerH * 0.75;
        ctx.save();
        ctx.globalAlpha = alpha * 0.52;
        ctx.drawImage(
          propImg,
          Math.round(cx - outerOffset - outerW * 0.5),
          Math.round(y - outerH * 0.92),
          Math.round(outerW),
          Math.round(outerH),
        );
        ctx.translate(Math.round(cx + outerOffset), Math.round(y + outerH * 0.08));
        ctx.scale(-1, 1);
        ctx.drawImage(
          propImg,
          -Math.round(outerW * 0.5),
          -Math.round(outerH),
          Math.round(outerW),
          Math.round(outerH),
        );
        ctx.restore();
      }
    } else {
      const pillarH = (12 + perspT * 62) * refScale;
      const pillarW = (4 + perspT * 18) * refScale;
      const leftX = cx - halfW - margin - pillarW * 0.5;
      const rightX = cx + halfW + margin + pillarW * 0.5;
      drawBiomeRoadsidePropFallback(
        ctx,
        leftX,
        y,
        pillarW,
        pillarH,
        perspT,
        biomeId,
        palette,
        -1,
        i % 2 === 0,
      );
      drawBiomeRoadsidePropFallback(
        ctx,
        rightX,
        y,
        pillarW,
        pillarH,
        perspT,
        biomeId,
        palette,
        1,
        i % 2 === 0,
      );
    }
  }

  ctx.imageSmoothingEnabled = prevSmoothing;
}

function drawBiomeRoadsidePropFallback(
  ctx: CanvasRenderingContext2D,
  px: number,
  baseY: number,
  propW: number,
  propH: number,
  perspT: number,
  biomeId: BiomeId,
  palette: BiomePalette,
  side: -1 | 1,
  hasAccent: boolean,
): void {
  const alpha = 0.48 + perspT * 0.48;
  ctx.save();
  ctx.globalAlpha = alpha;

  if (biomeId === 'blighted_mire') {
    ctx.strokeStyle = '#141c1a';
    ctx.lineWidth = Math.max(2, propW * 0.42);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, baseY);
    ctx.quadraticCurveTo(
      px - side * propW * 0.7,
      baseY - propH * 0.48,
      px + side * propW * 0.35,
      baseY - propH * 0.92,
    );
    ctx.stroke();

    if (hasAccent && perspT > 0.1) {
      const bulbR = Math.max(2, propW * 0.32);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.32)';
      ctx.beginPath();
      ctx.arc(px + side * propW * 0.35, baseY - propH * 0.92, bulbR * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6ee7b7';
      ctx.beginPath();
      ctx.arc(px + side * propW * 0.35, baseY - propH * 0.92, bulbR, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (biomeId === 'ashen_wastes') {
    ctx.fillStyle = '#180d0b';
    ctx.beginPath();
    ctx.moveTo(px - propW * 0.62, baseY);
    ctx.lineTo(px - propW * 0.25, baseY - propH * 0.65);
    ctx.lineTo(px + side * propW * 0.15, baseY - propH * 1.12);
    ctx.lineTo(px + propW * 0.58, baseY - propH * 0.45);
    ctx.lineTo(px + propW * 0.65, baseY);
    ctx.closePath();
    ctx.fill();

    if (hasAccent && perspT > 0.12) {
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = Math.max(1, propW * 0.12);
      ctx.beginPath();
      ctx.moveTo(px, baseY - propH * 0.15);
      ctx.lineTo(px - side * propW * 0.12, baseY - propH * 0.55);
      ctx.lineTo(px + side * propW * 0.08, baseY - propH * 0.88);
      ctx.stroke();
    }
  } else if (biomeId === 'frostspire_keep') {
    ctx.fillStyle = '#10243b';
    ctx.beginPath();
    ctx.moveTo(px - propW * 0.52, baseY);
    ctx.lineTo(px - propW * 0.34, baseY - propH * 0.78);
    ctx.lineTo(px, baseY - propH * 1.14);
    ctx.lineTo(px + propW * 0.34, baseY - propH * 0.78);
    ctx.lineTo(px + propW * 0.52, baseY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = hasAccent ? '#7dd3fc' : 'rgba(186, 230, 253, 0.5)';
    ctx.lineWidth = Math.max(1, propW * 0.11);
    ctx.beginPath();
    ctx.moveTo(px, baseY - propH * 1.12);
    ctx.lineTo(px, baseY - propH * 0.15);
    ctx.stroke();
  } else if (biomeId === 'iron_citadel') {
    ctx.fillStyle = '#120a1e';
    ctx.fillRect(px - propW * 0.48, baseY - propH, propW * 0.96, propH);
    if (hasAccent && perspT > 0.12) {
      const bannerW = propW * 0.68;
      const bannerH = propH * 0.54;
      const bannerY = baseY - propH * 0.88;
      ctx.fillStyle = '#2e154c';
      ctx.beginPath();
      ctx.moveTo(px - bannerW * 0.5, bannerY);
      ctx.lineTo(px + bannerW * 0.5, bannerY);
      ctx.lineTo(px + bannerW * 0.5, bannerY + bannerH * 0.78);
      ctx.lineTo(px, bannerY + bannerH);
      ctx.lineTo(px - bannerW * 0.5, bannerY + bannerH * 0.78);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = Math.max(1, propW * 0.1);
      ctx.stroke();
    }
  } else {
    const postW = Math.max(2, propW * 0.34);
    ctx.fillStyle = '#110b1c';
    ctx.fillRect(px - postW * 0.5, baseY - propH, postW, propH);
    const armLen = propW * 0.72;
    const armX = side < 0 ? px : px - armLen;
    ctx.fillRect(armX, baseY - propH * 0.92, armLen, Math.max(1.5, postW * 0.45));

    if (hasAccent && perspT > 0.1) {
      const lx = side < 0 ? px + armLen * 0.85 : px - armLen * 0.85;
      const ly = baseY - propH * 0.82;
      const glowR = Math.max(2.5, propW * 0.42);
      ctx.fillStyle = 'rgba(245, 200, 76, 0.28)';
      ctx.beginPath();
      ctx.arc(lx, ly, glowR * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.accentColor || '#ffe793';
      ctx.beginPath();
      ctx.arc(lx, ly, glowR * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
