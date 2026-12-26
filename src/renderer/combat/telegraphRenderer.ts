import type { ActiveEnemy } from '../../engine';
import { getEnemyScreenAnchor, getFeelConfig, getRefScale, TELEGRAPH_TUNING } from './constants';

export interface TelegraphDrawOptions {
  bobClock: number;
  highContrast: boolean;
  reducedMotion: boolean;
  blockWindowBonusSec?: number;
  dodgeWindowBonusSec?: number;
}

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

  // Subtle horizontal shudder + amber flash while a heavy move holds its mid-telegraph feint
  const feintPulse = isFeinting ? 0.5 + 0.5 * Math.sin(bobClock * 26) : 0;
  const shudderScale = reducedMotion ? 0 : feel.feintShudderScale;
  const feintShudderX = isFeinting
    ? Math.sin(bobClock * 42) * TELEGRAPH_TUNING.feintShudderAmp * shudderScale * refScale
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
  // Configurable ease-in curve accelerates the outer ring smoothly into the tight defense window
  const easedProgress = Math.pow(progress, feel.telegraphRingEaseExponent);
  const outerRadius =
    targetRadius + (1 - easedProgress) * TELEGRAPH_TUNING.outerExpandRadius * refScale;

  ctx.save();

  // Inner core ring: lightweight multi-stroke glow replaces costly shadowBlur on mobile GPUs
  if (isSweetSpot) {
    ctx.strokeStyle = isBlockOnly ? 'rgba(253, 224, 71, 0.38)' : 'rgba(251, 113, 133, 0.42)';
    ctx.lineWidth = 9 * refScale;
    ctx.beginPath();
    ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp 1-2 frame window-open peak white/gold ring flash (static clean ring under reducedMotion)
    if (feel.windowOpenFlashOpacity > 0.01) {
      if (reducedMotion) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.75, feel.windowOpenFlashOpacity);
        ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
        ctx.lineWidth = 3 * refScale;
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
        const flashR = targetRadius + flashT * 14 * refScale;
        ctx.save();
        ctx.globalAlpha = flashAlpha;
        ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
        ctx.lineWidth = (6.5 - flashT * 3.5) * refScale;
        ctx.beginPath();
        ctx.arc(drawX, centerY, flashR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  ctx.strokeStyle = isSweetSpot ? '#ffffff' : isBlockOnly ? '#fde047' : '#fb7185';
  ctx.lineWidth = (isSweetSpot ? 4.2 : isFeinting ? 3.2 : 2.8) * refScale;
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Contracting outer ring: solid thick cyan for block_only, sharp dashed crimson for dodge_only
  if (isFeinting) {
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.26 + feintPulse * 0.24})`;
    ctx.lineWidth = 11 * refScale;
    ctx.beginPath();
    ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = isFeinting && feintPulse > 0.55 ? '#fef08a' : ringColor;
  ctx.lineWidth =
    (highContrast ? TELEGRAPH_TUNING.highContrastStrokeMult : 1) *
    (isFeinting ? 5.0 : isBlockOnly ? 4.6 : 4.2) *
    refScale;
  if (!isBlockOnly) {
    ctx.setLineDash([10 * refScale, 6 * refScale]);
  }
  ctx.beginPath();
  ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Translucent danger pulse fill
  ctx.fillStyle = isFeinting
    ? `rgba(245, 158, 11, ${0.18 + feintPulse * 0.22})`
    : isBlockOnly
      ? `rgba(56, 189, 248, ${0.12 + progress * 0.22})`
      : `rgba(244, 63, 94, ${0.15 + progress * 0.28})`;
  ctx.beginPath();
  ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
  ctx.fill();

  // Unmistakable defense emblem centered inside/above the ring
  if (isBlockOnly) {
    drawShieldLockEmblem(ctx, drawX, centerY, refScale * 1.05, isFeinting);
  } else {
    drawShatteredShieldEmblem(ctx, drawX, centerY, refScale * 1.08);
  }

  // Combo chain or mid-approach ranged shot sub-tag above the telegraph ring
  if (enemy.isFiringApproachShot || enemy.comboStep === 1 || enemy.comboStep === 2) {
    const topLabel = enemy.isFiringApproachShot
      ? 'INCOMING SHOT'
      : `COMBO ${enemy.comboStep}/2`;
    const topW = (enemy.isFiringApproachShot ? 116 : 92) * refScale;
    const topH = 18 * refScale;
    const topY = centerY - targetRadius - topH - 10 * refScale;

    ctx.fillStyle = enemy.isFiringApproachShot
      ? 'rgba(120, 53, 15, 0.95)'
      : 'rgba(88, 28, 135, 0.95)';
    ctx.strokeStyle = enemy.isFiringApproachShot ? '#fbbf24' : '#e879f9';
    ctx.lineWidth = 1.8 * refScale;
    ctx.beginPath();
    ctx.roundRect(drawX - topW * 0.5, topY, topW, topH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${Math.round(9.5 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = enemy.isFiringApproachShot ? '#fef08a' : '#f5d0fe';
    ctx.fillText(topLabel, drawX, topY + topH * 0.5);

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

  // Crisp explicit instruction badge (colorblind/high-contrast adds geometric ■ HOLD vs ▲ TAP markers)
  const badgeLabel = highContrast
    ? isBlockOnly
      ? '■ BLOCK • HOLD'
      : '▲ DODGE • LATE TAP'
    : isBlockOnly
      ? 'BLOCK ONLY • HOLD'
      : 'DODGE ONLY • LATE TAP';
  const badgeW = (isBlockOnly ? 152 : 172) * refScale;
  const badgeH = 24 * refScale;
  const badgeX = drawX - badgeW * 0.5;
  const badgeY = centerY + targetRadius + 12 * refScale;

  ctx.fillStyle = isBlockOnly ? 'rgba(8, 30, 48, 0.94)' : 'rgba(54, 10, 18, 0.94)';
  ctx.strokeStyle = isSweetSpot ? '#ffffff' : ringColor;
  ctx.lineWidth = 2 * refScale;
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.font = `900 ${Math.round(10.5 * refScale)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isSweetSpot ? '#ffffff' : accentColor;
  ctx.fillText(badgeLabel, drawX, badgeY + badgeH * 0.5);

  // Move identity label directly beneath the defense badge
  const moveName = enemy.activeMove?.name;
  if (moveName) {
    const moveLabel = moveName.toUpperCase();
    const moveY = badgeY + badgeH + 12 * refScale;
    ctx.font = `800 ${Math.round(10 * refScale)}px system-ui, sans-serif`;
    ctx.lineWidth = 3.2 * refScale;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.strokeText(moveLabel, drawX, moveY);
    ctx.fillStyle = isFeinting ? '#fde047' : '#e2e8f0';
    ctx.fillText(moveLabel, drawX, moveY);
  }

  ctx.restore();
}

function drawShieldLockEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  refScale: number,
  isFeinting: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(refScale, refScale);

  // Shield polygon (cyan fill + crisp gold border)
  ctx.fillStyle = isFeinting ? 'rgba(245, 158, 11, 0.92)' : 'rgba(14, 116, 144, 0.92)';
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(12, -9);
  ctx.lineTo(10, 4);
  ctx.lineTo(0, 14);
  ctx.lineTo(-10, 4);
  ctx.lineTo(-12, -9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner lock emblem
  ctx.strokeStyle = '#fef9c3';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, -3.5, 3.2, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.roundRect(-4.5, -3.5, 9, 7.5, 1.5);
  ctx.fill();

  ctx.restore();
}

function drawShatteredShieldEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  refScale: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(refScale, refScale);

  // Left shattered half
  ctx.fillStyle = 'rgba(153, 27, 27, 0.94)';
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-2, -14);
  ctx.lineTo(-12, -9);
  ctx.lineTo(-10, 4);
  ctx.lineTo(-2, 13);
  ctx.lineTo(-4, 2);
  ctx.lineTo(-1, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right shattered half (slightly offset outward to read as broken/unblockable)
  ctx.beginPath();
  ctx.moveTo(3, -13);
  ctx.lineTo(13, -8);
  ctx.lineTo(11, 5);
  ctx.lineTo(3, 14);
  ctx.lineTo(1, 3);
  ctx.lineTo(4, -3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright crimson-white crack slash through center
  ctx.strokeStyle = '#fecdd3';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-7, -12);
  ctx.lineTo(1, -2);
  ctx.lineTo(-2, 3);
  ctx.lineTo(8, 13);
  ctx.stroke();

  ctx.restore();
}
