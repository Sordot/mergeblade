import type { BiomeId, BiomePalette } from '../../engine';
import { getRefScale, ROAD_PERSPECTIVE } from './constants';

export function drawSkyAndHorizon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: BiomePalette,
  biomeId: BiomeId,
  scrollDistance: number,
): void {
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const refScale = getRefScale(h);
  const cx = w * 0.5;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, palette.skyTop);
  skyGrad.addColorStop(0.55, palette.skyMid);
  skyGrad.addColorStop(1, palette.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-16, -16, w + 32, horizonY + 20);

  // Moon / celestial disc anchored proportionally near upper-right horizon
  const moonX = cx + Math.min(w * 0.34, h * 0.38);
  const moonY = h * 0.16;
  const moonGlowR = 64 * refScale;
  const moonGlow = ctx.createRadialGradient(
    moonX,
    moonY,
    4 * refScale,
    moonX,
    moonY,
    moonGlowR,
  );
  moonGlow.addColorStop(0, 'rgba(226, 232, 240, 0.38)');
  moonGlow.addColorStop(0.45, `${palette.accentColor}26`);
  moonGlow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonGlowR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 13 * refScale, 0, Math.PI * 2);
  ctx.fill();

  // Distant jagged mountain range spanning full viewport width
  ctx.fillStyle = palette.mountainColor;
  ctx.beginPath();
  ctx.moveTo(-16, horizonY);
  const peaks = [
    [0.08, 0.06],
    [0.19, 0.03],
    [0.31, 0.085],
    [0.44, 0.04],
    [0.56, 0.09],
    [0.7, 0.035],
    [0.83, 0.075],
    [0.94, 0.045],
  ];
  for (const [xFrac, yFrac] of peaks) {
    ctx.lineTo(w * xFrac, horizonY - h * yFrac);
  }
  ctx.lineTo(w + 16, horizonY);
  ctx.closePath();
  ctx.fill();

  // 0.35x parallax midground biome silhouettes (treeline / volcanic spires / citadel buttresses)
  const parallaxPhase = (scrollDistance * ROAD_PERSPECTIVE.parallaxFactor) % 1;
  ctx.save();
  ctx.fillStyle = palette.groundBottom;
  ctx.globalAlpha = 0.72;
  const silhouetteCount = ROAD_PERSPECTIVE.silhouetteCount;
  for (let i = 0; i < silhouetteCount; i++) {
    const slot = (i + parallaxPhase) / silhouetteCount;
    const spread = (0.14 + slot * 0.42) * w;
    const hFrac = 0.03 + slot * 0.055;
    const silH = h * hFrac;
    const silW = (10 + slot * 26) * refScale;

    for (const dir of [-1, 1]) {
      const sx = cx + dir * spread;
      ctx.beginPath();
      if (biomeId === 'iron_citadel') {
        // Pointed citadel tower spires
        ctx.moveTo(sx - silW * 0.45, horizonY);
        ctx.lineTo(sx - silW * 0.45, horizonY - silH * 0.72);
        ctx.lineTo(sx, horizonY - silH * 1.15);
        ctx.lineTo(sx + silW * 0.45, horizonY - silH * 0.72);
        ctx.lineTo(sx + silW * 0.45, horizonY);
      } else if (biomeId === 'ashen_wastes') {
        // Jagged basalt crags
        ctx.moveTo(sx - silW * 0.6, horizonY);
        ctx.lineTo(sx - silW * 0.15, horizonY - silH * 1.1);
        ctx.lineTo(sx + silW * 0.25, horizonY - silH * 0.65);
        ctx.lineTo(sx + silW * 0.6, horizonY);
      } else {
        // Pine & ruin treeline
        ctx.moveTo(sx - silW * 0.5, horizonY);
        ctx.lineTo(sx, horizonY - silH);
        ctx.lineTo(sx + silW * 0.5, horizonY);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // Ground plane
  const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  groundGrad.addColorStop(0, palette.groundTop);
  groundGrad.addColorStop(0.55, palette.groundTop);
  groundGrad.addColorStop(1, palette.groundBottom);
  ctx.fillStyle = groundGrad;
  ctx.fillRect(-16, horizonY, w + 32, h - horizonY + 20);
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

  // Height-proportional road width prevents widescreen stretching and expands side scenery
  const topHalfW = Math.min(w * 0.11, h * 0.055);
  const bottomHalfW = Math.min(w * 0.62, h * 0.36);

  // Road trapezoid body
  const roadGrad = ctx.createLinearGradient(0, horizonY, 0, bottomY);
  roadGrad.addColorStop(0, palette.groundTop);
  roadGrad.addColorStop(0.45, palette.roadColor);
  roadGrad.addColorStop(1, palette.groundBottom);

  ctx.fillStyle = roadGrad;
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

  // Scrolling perspective lane markers, roadside pillars & wider atmospheric silhouettes
  const segmentCount = ROAD_PERSPECTIVE.segmentCount;
  const phase = (scrollDistance * 2.2) % 1;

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

    // Biome-specific roadside silhouette props (zero shadowBlur)
    const pillarH = (12 + perspT * 62) * refScale;
    const pillarW = (4 + perspT * 18) * refScale;
    const margin = (10 + perspT * 30) * refScale;
    const leftX = cx - halfW - margin - pillarW * 0.5;
    const rightX = cx + halfW + margin + pillarW * 0.5;
    drawBiomeRoadsideProp(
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
    drawBiomeRoadsideProp(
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

    // Expanded widescreen outer pine/monolith silhouettes visible on tablets & desktops
    const outerOffset = halfW + margin + pillarW + (36 + perspT * 110) * refScale;
    if (outerOffset < w * 0.55) {
      const treeH = (16 + perspT * 84) * refScale;
      const treeW = (8 + perspT * 30) * refScale;
      ctx.fillStyle = palette.mountainColor;

      // Left outer silhouette
      ctx.beginPath();
      ctx.moveTo(cx - outerOffset, y - treeH);
      ctx.lineTo(cx - outerOffset - treeW * 0.5, y);
      ctx.lineTo(cx - outerOffset + treeW * 0.5, y);
      ctx.closePath();
      ctx.fill();

      // Right outer silhouette
      ctx.beginPath();
      ctx.moveTo(cx + outerOffset, y - treeH);
      ctx.lineTo(cx + outerOffset - treeW * 0.5, y);
      ctx.lineTo(cx + outerOffset + treeW * 0.5, y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawBiomeRoadsideProp(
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
    // Twisted gnarled swamp roots & glowing toxic spore bulbs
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
    // Jagged basalt volcanic spires with glowing orange-gold magma fissures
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
    // Faceted glacial crystal obelisks with bright ice-cyan edge glints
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
    // Obsidian fortress pillars draped with dark-violet & shining gold-trimmed war banners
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
    // Twilight Road: obsidian lantern posts topped with warm gold-lit lanterns
    const postW = Math.max(2, propW * 0.34);
    ctx.fillStyle = '#110b1c';
    ctx.fillRect(px - postW * 0.5, baseY - propH, postW, propH);
    // Horizontal lantern crossbar extending roadward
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
