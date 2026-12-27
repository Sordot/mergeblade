import type { ActiveEnemy } from '../../engine';
import { getEnemyScreenAnchor, getFeelConfig, getRefScale, TELEGRAPH_TUNING } from './constants';

export interface TelegraphDrawOptions {
  bobClock: number;
  highContrast: boolean;
  reducedMotion: boolean;
  blockWindowBonusSec?: number;
  dodgeWindowBonusSec?: number;
}

const OBSIDIAN_BACKING = '#08050e';

export function drawTelegraphOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  enemy: ActiveEnemy,
  options: TelegraphDrawOptions,
): void {
  const {
    bobClock,
    highContrast,
    reducedMotion,
    blockWindowBonusSec = 0,
    dodgeWindowBonusSec = 0,
  } = options;
  const feel = getFeelConfig();
  const { x, footY, scale } = getEnemyScreenAnchor(w, h, enemy.distance);
  const refScale = getRefScale(h);
  const centerY = footY - 58 * scale;
  const duration = Math.max(0.01, enemy.phaseDurationSec);
  const progress = Math.min(1, enemy.phaseElapsedSec / duration);
  const remainingSec = Math.max(0, duration - enemy.phaseElapsedSec);
  const isBlockOnly = enemy.currentDefenseType === 'block_only';
  const isFeinting = enemy.feintRemainingSec > 0;

  const sweetSpotThresholdSec = isBlockOnly
    ? Math.min(
        TELEGRAPH_TUNING.sweetSpotBlockMaxSec,
        TELEGRAPH_TUNING.sweetSpotBlockSec + blockWindowBonusSec,
      )
    : Math.min(
        TELEGRAPH_TUNING.sweetSpotDodgeMaxSec,
        TELEGRAPH_TUNING.sweetSpotDodgeSec + dodgeWindowBonusSec,
      );
  const isSweetSpot = !isFeinting && remainingSec <= sweetSpotThresholdSec;
  const timeSinceWindowOpen = isSweetSpot ? sweetSpotThresholdSec - remainingSec : -1;

  // Horizontal shudder + amber pulse while a heavy move holds its mid-telegraph feint
  const feintPulse = isFeinting ? 0.5 + 0.5 * Math.sin(bobClock * 26) : 0;
  const shudderScale = reducedMotion ? 0 : feel.feintShudderScale;
  const feintShudderX = isFeinting
    ? Math.sin(bobClock * 44) * TELEGRAPH_TUNING.feintShudderAmp * shudderScale * refScale
    : 0;
  const drawX = x + feintShudderX;

  const ringColor = isFeinting
    ? TELEGRAPH_TUNING.colors.feintRing
    : isBlockOnly
      ? TELEGRAPH_TUNING.colors.blockRing
      : TELEGRAPH_TUNING.colors.dodgeRing;
  const accentColor = isFeinting
    ? TELEGRAPH_TUNING.colors.feintAccent
    : isBlockOnly
      ? TELEGRAPH_TUNING.colors.blockAccent
      : TELEGRAPH_TUNING.colors.dodgeAccent;

  const targetRadius = TELEGRAPH_TUNING.targetRadius * refScale;
  const expandSpan = TELEGRAPH_TUNING.outerExpandRadius * refScale;
  const easedProgress = Math.pow(progress, feel.telegraphRingEaseExponent);
  const outerRadius = targetRadius + (1 - easedProgress) * expandSpan;

  // Exact geometric sweet-spot band matching the live Perfect Parry / Tight Dodge timing window
  const sweetSpotEntryProgress = Math.max(0, Math.min(0.95, 1 - sweetSpotThresholdSec / duration));
  const sweetSpotBandOuterR = Math.max(
    targetRadius + 8 * refScale,
    targetRadius + (1 - Math.pow(sweetSpotEntryProgress, feel.telegraphRingEaseExponent)) * expandSpan,
  );
  const strokeMult = highContrast ? TELEGRAPH_TUNING.highContrastStrokeMult : 1;

  ctx.save();

  // 1. Visible Sweet-Spot Target Band (annular timing zone between targetRadius & sweetSpotBandOuterR)
  const bandMidR = (targetRadius + sweetSpotBandOuterR) * 0.5;
  const bandThickness = Math.max(6 * refScale, sweetSpotBandOuterR - targetRadius);

  // Dark obsidian backing halo ensures legibility on bright Frostspire snow & Ashen embers (0 shadowBlur)
  ctx.strokeStyle = highContrast ? 'rgba(8, 5, 14, 0.84)' : 'rgba(8, 5, 14, 0.56)';
  ctx.lineWidth = bandThickness + 6 * refScale;
  ctx.beginPath();
  ctx.arc(drawX, centerY, bandMidR, 0, Math.PI * 2);
  ctx.stroke();

  // Shaded sweet-spot target band (brightens decisively when WINDOW OPEN)
  ctx.strokeStyle = isFeinting
    ? `rgba(245, 158, 11, ${0.22 + feintPulse * 0.16})`
    : isSweetSpot
      ? isBlockOnly
        ? 'rgba(255, 231, 147, 0.42)'
        : 'rgba(255, 228, 230, 0.44)'
      : isBlockOnly
        ? 'rgba(56, 189, 248, 0.2)'
        : 'rgba(244, 63, 94, 0.22)';
  ctx.lineWidth = bandThickness;
  ctx.beginPath();
  ctx.arc(drawX, centerY, bandMidR, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp sweet-spot entry boundary ring (shows players where the trigger zone begins)
  ctx.strokeStyle = isFeinting
    ? 'rgba(254, 240, 138, 0.72)'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : isBlockOnly
        ? 'rgba(253, 224, 71, 0.72)'
        : 'rgba(253, 164, 175, 0.78)';
  ctx.lineWidth = (isSweetSpot ? 2.6 : 1.7) * strokeMult * refScale;
  ctx.setLineDash(isSweetSpot ? [] : [5 * refScale, 4 * refScale]);
  ctx.beginPath();
  ctx.arc(drawX, centerY, sweetSpotBandOuterR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 2. Inner Core Target Ring with obsidian backing + WINDOW OPEN lock flash
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = (isSweetSpot ? 8.5 : 6.4) * strokeMult * refScale;
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
  ctx.stroke();

  if (isSweetSpot) {
    // Crisp 1-2 frame WINDOW OPEN peak white/gold expanding lock flash (static clean ring under reducedMotion)
    if (feel.windowOpenFlashOpacity > 0.01) {
      if (reducedMotion) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.85, feel.windowOpenFlashOpacity);
        ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
        ctx.lineWidth = 3.2 * refScale;
        ctx.beginPath();
        ctx.arc(drawX, centerY, targetRadius + 4 * refScale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (
        timeSinceWindowOpen >= 0 &&
        timeSinceWindowOpen <= TELEGRAPH_TUNING.windowOpenFlashDurationSec
      ) {
        const flashT = timeSinceWindowOpen / TELEGRAPH_TUNING.windowOpenFlashDurationSec;
        const flashAlpha = feel.windowOpenFlashOpacity * (1 - flashT);
        const flashR = targetRadius + flashT * 16 * refScale;
        ctx.save();
        ctx.globalAlpha = flashAlpha;
        ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
        ctx.lineWidth = (7 - flashT * 3.8) * refScale;
        ctx.beginPath();
        ctx.arc(drawX, centerY, flashR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  ctx.strokeStyle = isSweetSpot
    ? isBlockOnly
      ? '#ffe793'
      : '#ffffff'
    : isFeinting
      ? '#fbbf24'
      : isBlockOnly
        ? '#fde047'
        : '#fb7185';
  ctx.lineWidth = (isSweetSpot ? 4.4 : isFeinting ? 3.4 : 3.0) * strokeMult * refScale;
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Directional Quick-Time Ticks when WINDOW OPEN (inward ▶◀ for Hold/Parry, outward ▲ for Tap Dodge)
  if (isSweetSpot) {
    drawSweetSpotDirectionalTicks(ctx, drawX, centerY, targetRadius, sweetSpotBandOuterR, refScale, isBlockOnly);
  }

  // 4. Contracting Outer Ring with solid dark obsidian backing ring (zero shadowBlur)
  const outerLineW = strokeMult * (isFeinting ? 5.2 : isBlockOnly ? 4.8 : 4.5) * refScale;

  if (isFeinting) {
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.32 + feintPulse * 0.26})`;
    ctx.lineWidth = outerLineW + 6 * refScale;
    ctx.beginPath();
    ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Obsidian backing ring under outer contracting ring
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = outerLineW + 3.4 * refScale;
  if (!isBlockOnly) {
    ctx.setLineDash([12 * refScale, 6 * refScale]);
  }
  ctx.beginPath();
  ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Colored outer contracting ring
  ctx.strokeStyle = isSweetSpot
    ? isBlockOnly
      ? '#ffe793'
      : '#ffffff'
    : isFeinting && feintPulse > 0.5
      ? '#fef08a'
      : ringColor;
  ctx.lineWidth = outerLineW;
  ctx.beginPath();
  ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 5. Inner core backdrop fill (obsidian core + subtle danger tint for crisp emblem contrast)
  ctx.fillStyle = highContrast ? 'rgba(8, 5, 14, 0.88)' : 'rgba(8, 5, 14, 0.72)';
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius - 2 * refScale, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isFeinting
    ? `rgba(245, 158, 11, ${0.22 + feintPulse * 0.2})`
    : isBlockOnly
      ? `rgba(56, 189, 248, ${0.14 + progress * 0.22})`
      : `rgba(244, 63, 94, ${0.18 + progress * 0.26})`;
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius - 2 * refScale, 0, Math.PI * 2);
  ctx.fill();

  // 6. Unmistakable Geometric Center Silhouette: Shield Crest (block_only) vs Jagged Double-Chevron (dodge_only)
  if (isBlockOnly) {
    drawShieldCrestEmblem(ctx, drawX, centerY, refScale * 1.08, isFeinting, isSweetSpot);
  } else {
    drawDodgeChevronEmblem(ctx, drawX, centerY, refScale * 1.1, isFeinting, isSweetSpot);
  }

  // 7. Top Sub-Tag: Combo Chain Pip Bar (COMBO 1/2 -> 2/2) or INCOMING SHOT
  if (enemy.isFiringApproachShot || enemy.comboStep === 1 || enemy.comboStep === 2) {
    const isCombo = !enemy.isFiringApproachShot;
    const topLabel = isCombo ? `COMBO ${enemy.comboStep}/2` : 'INCOMING SHOT';
    const topW = (isCombo ? 124 : 122) * refScale;
    const topH = 20 * refScale;
    const topY = centerY - Math.max(targetRadius, sweetSpotBandOuterR) - topH - 8 * refScale;

    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.beginPath();
    ctx.roundRect(drawX - topW * 0.5 - 2 * refScale, topY - 2 * refScale, topW + 4 * refScale, topH + 4 * refScale, 999);
    ctx.fill();

    ctx.fillStyle = isCombo ? 'rgba(59, 17, 94, 0.96)' : 'rgba(120, 53, 15, 0.96)';
    ctx.strokeStyle = isCombo ? '#e879f9' : '#fbbf24';
    ctx.lineWidth = (highContrast ? 3 : 2) * refScale;
    ctx.beginPath();
    ctx.roundRect(drawX - topW * 0.5, topY, topW, topH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${Math.round(9.5 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isCombo ? '#f5d0fe' : '#fef08a';
    ctx.fillText(topLabel, isCombo ? drawX - 15 * refScale : drawX, topY + topH * 0.5);

    // Chained combo pip dots directly beside COMBO label
    if (isCombo) {
      const pipY = topY + topH * 0.5;
      const pip1X = drawX + 35 * refScale;
      const pip2X = drawX + 49 * refScale;
      const pipR = 3.6 * refScale;

      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 1.8 * refScale;
      ctx.beginPath();
      ctx.moveTo(pip1X + pipR, pipY);
      ctx.lineTo(pip2X - pipR, pipY);
      ctx.stroke();

      // Pip 1 (always active/lit during combo)
      ctx.fillStyle = '#ffe793';
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = 1.4 * refScale;
      ctx.beginPath();
      ctx.arc(pip1X, pipY, pipR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pip 2 (hollow upcoming on step 1, bright gold on step 2)
      ctx.fillStyle = enemy.comboStep === 2 ? '#ffe793' : 'rgba(17, 11, 28, 0.95)';
      ctx.strokeStyle = enemy.comboStep === 2 ? OBSIDIAN_BACKING : '#e879f9';
      ctx.lineWidth = 1.6 * refScale;
      ctx.beginPath();
      ctx.arc(pip2X, pipY, pipR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Speeding projectile streak approaching camera during mid-approach ranged shots
    if (enemy.isFiringApproachShot && progress > 0.25) {
      const travel = Math.min(1, (progress - 0.25) / 0.75);
      const startY = centerY;
      const endY = h * 0.78;
      const projY = startY + (endY - startY) * travel;
      const projTailY = Math.max(startY, projY - 36 * refScale * (0.4 + travel));
      ctx.strokeStyle = isBlockOnly ? '#7dd3fc' : '#fda4af';
      ctx.lineWidth = (3 + travel * 4) * refScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(drawX, projTailY);
      ctx.lineTo(drawX, projY);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(drawX, projY, (3.5 + travel * 3.5) * refScale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 8. Crisp Dynamic Action Prompt Badge
  let badgeLabel: string;
  if (isFeinting) {
    badgeLabel = highContrast
      ? isBlockOnly
        ? '■ FEINT — HOLD!'
        : '▲ FEINT — HOLD!'
      : 'FEINT — HOLD!';
  } else if (isBlockOnly) {
    if (isSweetSpot) {
      badgeLabel = highContrast ? '■ PARRY NOW!' : 'PARRY NOW!';
    } else {
      badgeLabel = highContrast ? '■ HOLD / PARRY' : 'HOLD / PARRY';
    }
  } else {
    badgeLabel = highContrast ? '▲ TAP DODGE!' : 'TAP DODGE!';
  }

  const badgePulseScale =
    !reducedMotion && isSweetSpot ? 1.05 + 0.03 * Math.sin(bobClock * 32) : 1;
  const badgeW = (isFeinting ? 156 : isBlockOnly ? 150 : 146) * refScale;
  const badgeH = 26 * refScale;
  const badgeCenterY = centerY + Math.max(targetRadius, sweetSpotBandOuterR) + 18 * refScale;

  ctx.save();
  ctx.translate(drawX, badgeCenterY);
  if (badgePulseScale !== 1) {
    ctx.scale(badgePulseScale, badgePulseScale);
  }

  // Solid dark obsidian outer frame (high-contrast adds 4px bold rim)
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.beginPath();
  ctx.roundRect(
    -badgeW * 0.5 - 2.5 * refScale,
    -badgeH * 0.5 - 2.5 * refScale,
    badgeW + 5 * refScale,
    badgeH + 5 * refScale,
    999,
  );
  ctx.fill();

  ctx.fillStyle = highContrast
    ? OBSIDIAN_BACKING
    : isFeinting
      ? 'rgba(113, 52, 10, 0.96)'
      : isSweetSpot
        ? isBlockOnly
          ? 'rgba(113, 76, 14, 0.96)'
          : 'rgba(136, 19, 55, 0.98)'
        : isBlockOnly
          ? 'rgba(8, 30, 48, 0.95)'
          : 'rgba(54, 10, 18, 0.95)';
  ctx.strokeStyle = isFeinting
    ? '#fbbf24'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : ringColor;
  ctx.lineWidth = (highContrast ? 4 : isSweetSpot ? 2.8 : 2.2) * refScale;
  ctx.beginPath();
  ctx.roundRect(-badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.font = `900 ${Math.round(11 * refScale)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.fillText(badgeLabel, 1.5 * refScale, 1.5 * refScale);
  ctx.fillStyle = isFeinting
    ? '#fef08a'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : accentColor;
  ctx.fillText(badgeLabel, 0, 0);
  ctx.restore();

  // 9. Move Identity Label directly beneath the action badge (with hard obsidian shadow)
  const moveName = enemy.activeMove?.name;
  if (moveName) {
    const moveLabel = moveName.toUpperCase();
    const moveY = badgeCenterY + badgeH * 0.5 + 13 * refScale;
    ctx.font = `800 ${Math.round(10 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(moveLabel, drawX + 1.5 * refScale, moveY + 1.5 * refScale);
    ctx.lineWidth = 3.6 * refScale;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.strokeText(moveLabel, drawX, moveY);
    ctx.fillStyle = isFeinting ? '#fde047' : '#f1f5f9';
    ctx.fillText(moveLabel, drawX, moveY);
  }

  ctx.restore();
}

/**
 * Draws crisp directional quick-time markers around the target ring when the sweet spot opens:
 * - `block_only`: 4 bold inward-pointing lock ticks (▶ ◀ ▼ ▲) signaling Hold / Parry timing
 * - `dodge_only`: 4 outward flare chevrons signaling explosive Tap Dodge timing
 */
function drawSweetSpotDirectionalTicks(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  targetRadius: number,
  bandOuterR: number,
  refScale: number,
  isBlockOnly: boolean,
): void {
  const tickR = isBlockOnly ? targetRadius + 2 * refScale : bandOuterR + 4 * refScale;
  const angles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];

  for (let i = 0; i < angles.length; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angles[i]);

    if (isBlockOnly) {
      // Inward-pointing gold lock wedge (pointing toward center along -X from +X)
      const tipX = tickR;
      const backX = tickR + 9 * refScale;
      const halfH = 5.5 * refScale;
      ctx.fillStyle = '#ffe793';
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = 2 * refScale;
      ctx.beginPath();
      ctx.moveTo(tipX, 0);
      ctx.lineTo(backX, -halfH);
      ctx.lineTo(backX, halfH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Outward crimson-white flare chevron pointing away from center along +X
      const baseX = tickR;
      const tipX = tickR + 9 * refScale;
      const halfH = 6 * refScale;
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = 5 * refScale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, -halfH);
      ctx.lineTo(tipX, 0);
      ctx.lineTo(baseX, halfH);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6 * refScale;
      ctx.beginPath();
      ctx.moveTo(baseX, -halfH);
      ctx.lineTo(tipX, 0);
      ctx.lineTo(baseX, halfH);
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawShieldCrestEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  refScale: number,
  isFeinting: boolean,
  isSweetSpot: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(refScale, refScale);

  // Dark obsidian outer contour
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(14, -10);
  ctx.lineTo(11.5, 5);
  ctx.lineTo(0, 16);
  ctx.lineTo(-11.5, 5);
  ctx.lineTo(-14, -10);
  ctx.closePath();
  ctx.fill();

  // Bold shield-crest geometric icon (electric cyan + shining gold crest)
  ctx.fillStyle = isFeinting
    ? 'rgba(217, 119, 6, 0.96)'
    : isSweetSpot
      ? '#f5c84c'
      : 'rgba(14, 116, 144, 0.96)';
  ctx.strokeStyle = isSweetSpot ? '#ffffff' : '#ffe793';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -13.5);
  ctx.lineTo(11.5, -8.5);
  ctx.lineTo(9.5, 4);
  ctx.lineTo(0, 13.5);
  ctx.lineTo(-9.5, 4);
  ctx.lineTo(-11.5, -8.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner vertical & horizontal crest cross for instant silhouette clarity
  ctx.strokeStyle = isSweetSpot ? '#08050e' : '#e0f2fe';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -8.5);
  ctx.lineTo(0, 8.5);
  ctx.moveTo(-6, -2.5);
  ctx.lineTo(6, -2.5);
  ctx.stroke();

  ctx.restore();
}

function drawDodgeChevronEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  refScale: number,
  isFeinting: boolean,
  isSweetSpot: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(refScale, refScale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Jagged double-chevron icon (two crisp stacked upward burst chevrons)
  const drawPair = (stroke: string, width: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    // Top chevron
    ctx.beginPath();
    ctx.moveTo(-11, -1);
    ctx.lineTo(0, -12);
    ctx.lineTo(11, -1);
    ctx.stroke();
    // Bottom chevron
    ctx.beginPath();
    ctx.moveTo(-11, 9);
    ctx.lineTo(0, -2);
    ctx.lineTo(11, 9);
    ctx.stroke();
  };

  drawPair(OBSIDIAN_BACKING, 7.2);
  drawPair(
    isFeinting ? '#fbbf24' : isSweetSpot ? '#ffffff' : '#fb7185',
    3.6,
  );
  if (!isSweetSpot) {
    drawPair(isFeinting ? '#fef08a' : '#ffe4e6', 1.4);
  }

  ctx.restore();
}
