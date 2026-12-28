import { spriteAtlas } from '../../assets/sprites';
import type { BiomeId, BiomePalette } from '../../engine';
import { getRefScale, ROAD_PERSPECTIVE } from './constants';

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

/**
 * Module-scoped gradient cache keyed by `(ctx, viewportH, palette colors)` so
 * `createLinearGradient` runs ONLY on viewport resize or biome switch (zero per-frame calls,
 * zero `createRadialGradient` anywhere in `roadRenderer.ts`).
 */
interface RoadGradientCache {
  ctx: CanvasRenderingContext2D | null;
  h: number;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  groundTop: string;
  groundBottom: string;
  roadColor: string;
  skyGrad: CanvasGradient | null;
  groundGrad: CanvasGradient | null;
  roadGrad: CanvasGradient | null;
}

const gradCache: RoadGradientCache = {
  ctx: null,
  h: 0,
  skyTop: '',
  skyMid: '',
  skyBottom: '',
  groundTop: '',
  groundBottom: '',
  roadColor: '',
  skyGrad: null,
  groundGrad: null,
  roadGrad: null,
};

function ensureCachedGradients(
  ctx: CanvasRenderingContext2D,
  h: number,
  palette: BiomePalette,
): RoadGradientCache {
  if (
    gradCache.ctx === ctx &&
    gradCache.h === h &&
    gradCache.skyTop === palette.skyTop &&
    gradCache.skyMid === palette.skyMid &&
    gradCache.skyBottom === palette.skyBottom &&
    gradCache.groundTop === palette.groundTop &&
    gradCache.groundBottom === palette.groundBottom &&
    gradCache.roadColor === palette.roadColor &&
    gradCache.groundGrad !== null &&
    gradCache.roadGrad !== null
  ) {
    return gradCache;
  }

  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const bottomY = h + 8;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, palette.skyTop);
  skyGrad.addColorStop(0.55, palette.skyMid);
  skyGrad.addColorStop(1, palette.skyBottom);

  const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  groundGrad.addColorStop(0, palette.groundTop);
  groundGrad.addColorStop(0.55, palette.groundTop);
  groundGrad.addColorStop(1, palette.groundBottom);

  const roadGrad = ctx.createLinearGradient(0, horizonY, 0, bottomY);
  roadGrad.addColorStop(0, palette.groundTop);
  roadGrad.addColorStop(0.45, palette.roadColor);
  roadGrad.addColorStop(1, palette.groundBottom);

  gradCache.ctx = ctx;
  gradCache.h = h;
  gradCache.skyTop = palette.skyTop;
  gradCache.skyMid = palette.skyMid;
  gradCache.skyBottom = palette.skyBottom;
  gradCache.groundTop = palette.groundTop;
  gradCache.groundBottom = palette.groundBottom;
  gradCache.roadColor = palette.roadColor;
  gradCache.skyGrad = skyGrad;
  gradCache.groundGrad = groundGrad;
  gradCache.roadGrad = roadGrad;

  return gradCache;
}

/**
 * Renders the biome sky vista (`320x160` handcrafted pixel art via nearest-neighbor cover-crop
 * anchored squarely to `horizonY + 4` with subtle camera-linked horizontal parallax) and the
 * ground plane below `horizonY`. Automatically falls back to procedural sky/mountains while
 * the image is still loading.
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
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const cached = ensureCachedGradients(ctx, h, palette);

  // 1. Ground plane below horizonY (drawn first so horizonY + 4 vista base overlaps cleanly with zero seam)
  ctx.fillStyle = cached.groundGrad ?? palette.groundTop;
  ctx.fillRect(-16, horizonY, w + 32, h - horizonY + 20);

  // 2. Handcrafted 320x160 pixel-art biome vista (nearest-neighbor horizon-anchored cover-crop)
  const backdropImg = spriteAtlas.getBiomeBackdropImage(biomeId);
  if (backdropImg) {
    const imgW = backdropImg.naturalWidth;
    const imgH = backdropImg.naturalHeight;
    const destH = Math.ceil(horizonY) + 4;

    // Subtle horizontal parallax shift (±8px max, disabled under reducedMotion)
    const clampedParallaxPx = reducedMotion
      ? 0
      : Math.max(-8, Math.min(8, -cameraSwayPx * 0.65));
    const overscanPx = reducedMotion ? 0 : 10;
    const destX = -overscanPx + clampedParallaxPx;
    const destW = w + overscanPx * 2;

    // True 1:1 square-pixel cover-fit scale:
    // - Portrait phones (destW / destH < 2.0): full 160px height, center-crops horizontally around x=80..240 landmark
    // - Desktop widescreen (destW / destH >= 2.0): reveals full 320px panoramic width, bottom-anchored to horizonY + 4
    const coverScale = Math.max(destW / imgW, destH / imgH);
    const srcW = Math.min(imgW, destW / coverScale);
    const srcH = Math.min(imgH, destH / coverScale);

    // Center-crop horizontally (with source-space parallax when portrait slack is available)
    const maxSx = Math.max(0, imgW - srcW);
    const parallaxSrcShift =
      maxSx > 0.5 && !reducedMotion ? clampedParallaxPx / coverScale : 0;
    const sx = Math.max(0, Math.min(maxSx, maxSx * 0.5 - parallaxSrcShift));
    // Anchor bottom of sprite (y = imgH) squarely onto horizonY + 4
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
  drawProceduralSkyFallback(ctx, w, h, horizonY, palette, biomeId, scrollDistance, cached);
}

function drawProceduralSkyFallback(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  horizonY: number,
  palette: BiomePalette,
  biomeId: BiomeId,
  scrollDistance: number,
  cached: RoadGradientCache,
): void {
  const refScale = getRefScale(h);
  const cx = w * 0.5;

  ctx.fillStyle = cached.skyGrad ?? palette.skyTop;
  ctx.fillRect(-16, -16, w + 32, horizonY + 20);

  // Zero-gradient layered celestial halo & disc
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
  const parallaxPhase = (scrollDistance * ROAD_PERSPECTIVE.parallaxFactor) % 1;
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

export function drawPerspectiveRoad(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scrollDistance: number,
  palette: BiomePalette,
  biomeId: BiomeId,
): void {
  const cx = w * 0.5;
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const bottomY = h + 8;
  const refScale = getRefScale(h);
  const cached = ensureCachedGradients(ctx, h, palette);

  // Height-proportional road width prevents widescreen stretching and expands side scenery
  const topHalfW = Math.min(w * 0.11, h * 0.055);
  const bottomHalfW = Math.min(w * 0.62, h * 0.36);

  // Subtle dark verge grounding strip at horizonY so vista mist melts into road shoulders
  ctx.save();
  ctx.fillStyle = palette.groundBottom;
  ctx.globalAlpha = 0.32;
  ctx.fillRect(-16, horizonY - 1, w + 32, 8 * refScale);
  ctx.restore();

  // Road trapezoid body (uses cached gradient — zero per-frame createLinearGradient)
  ctx.fillStyle = cached.roadGrad ?? palette.roadColor;
  ctx.beginPath();
  ctx.moveTo(cx - topHalfW, horizonY);
  ctx.lineTo(cx + topHalfW, horizonY);
  ctx.lineTo(cx + bottomHalfW, bottomY);
  ctx.lineTo(cx - bottomHalfW, bottomY);
  ctx.closePath();
  ctx.fill();

  // Crisp road edges
  ctx.strokeStyle = palette.roadEdgeColor;
  ctx.lineWidth = Math.max(1.5, 2 * refScale);
  ctx.beginPath();
  ctx.moveTo(cx - topHalfW, horizonY);
  ctx.lineTo(cx - bottomHalfW, bottomY);
  ctx.moveTo(cx + topHalfW, horizonY);
  ctx.lineTo(cx + bottomHalfW, bottomY);
  ctx.stroke();

  // Scrolling perspective lane markers & pixel-art roadside props (48x64)
  const propImg = spriteAtlas.getBiomePropImage(biomeId);
  const segmentCount = ROAD_PERSPECTIVE.segmentCount;
  const phase = (scrollDistance * 2.2) % 1;
  const prevSmoothing = ctx.imageSmoothingEnabled;
  if (propImg) {
    ctx.imageSmoothingEnabled = false;
  }

  for (let i = 0; i < segmentCount; i++) {
    const linearT = (i + phase) / segmentCount;
    const perspT = Math.pow(linearT, 2.2);
    const y = horizonY + (bottomY - horizonY) * perspT;
    const halfW = topHalfW + (bottomHalfW - topHalfW) * perspT;

    // Dashed center road stone marker
    const dashLen = (4 + perspT * 24) * refScale;
    const dashW = (1.5 + perspT * 5) * refScale;
    ctx.fillStyle = palette.laneColor;
    ctx.fillRect(cx - dashW * 0.5, y, dashW, dashLen);

    const margin = (10 + perspT * 32) * refScale;

    if (propImg) {
      // Nearest-neighbor 48x64 pixel-art prop anchored at bottom-center (y = 63)
      const spriteH = (16 + perspT * 78) * refScale;
      const spriteW = spriteH * 0.75; // Exact 48:64 (3:4) square-pixel aspect ratio
      const leftX = cx - halfW - margin - spriteW * 0.35;
      const rightX = cx + halfW + margin + spriteW * 0.35;
      const alpha = Math.min(1, 0.42 + perspT * 0.68);

      ctx.save();
      ctx.globalAlpha = alpha;
      // Left verge prop
      ctx.drawImage(
        propImg,
        Math.round(leftX - spriteW * 0.5),
        Math.round(y - spriteH),
        Math.round(spriteW),
        Math.round(spriteH),
      );
      // Right verge prop (mirrored horizontally for natural road-facing symmetry & variety)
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

      // Distant outer verge props on widescreen tablets & desktops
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
