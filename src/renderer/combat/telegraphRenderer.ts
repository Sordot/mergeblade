import type { ActiveEnemy } from '../../engine';
import { getEnemyScreenAnchor, getFeelConfig, getRefScale, TELEGRAPH_TUNING } from './constants';
import {
  resolveEnemyStrikeApex,
  type ResolvedStrikeApex,
  type SpriteRectBounds,
  type ViewportClampBounds,
} from './telegraphAnchors';
import type { RenderedEnemyBounds } from './types';

export interface TelegraphDrawOptions {
  bobClock: number;
  highContrast: boolean;
  reducedMotion: boolean;
  blockWindowBonusSec?: number;
  dodgeWindowBonusSec?: number;
  /** Exact rendered sprite bounding box & HUD floor written by `drawEnemy`. */
  enemyBounds?: RenderedEnemyBounds;
}

const OBSIDIAN_BACKING = '#08050e';

// Reusable scratch structs to guarantee zero per-frame object allocations in hot draw loop
const FALLBACK_SPRITE_RECT: SpriteRectBounds = { x: 0, y: 0, width: 156, height: 156 };
const VIEWPORT_BOUNDS_SCRATCH: ViewportClampBounds = { width: 0, height: 0, hudSafeTopY: 0 };
const RESOLVED_APEX_SCRATCH: ResolvedStrikeApex = { x: 0, y: 0, px: 32, py: 24, clamped: false };

export function drawTelegraphOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  enemy: ActiveEnemy,
  options: TelegraphDrawOptions,
): void {
  const {
    highContrast,
    reducedMotion,
    blockWindowBonusSec = 0,
    dodgeWindowBonusSec = 0,
    enemyBounds,
  } = options;
  const feel = getFeelConfig();
  const refScale = getRefScale(h);

  let spriteRect: SpriteRectBounds;
  let spriteCenterX: number;
  let spriteScale: number;
  let hudBottomY: number;

  if (enemyBounds && enemyBounds.valid) {
    spriteRect = enemyBounds;
    spriteCenterX = enemyBounds.centerX;
    spriteScale = enemyBounds.scale;
    hudBottomY = enemyBounds.hudBottomY;
  } else {
    const anchor = getEnemyScreenAnchor(w, h, enemy.distance);
    const drawSize = enemy.isBoss ? 182 : enemy.isMidBoss ? 168 : 156;
    FALLBACK_SPRITE_RECT.x = anchor.x - drawSize * 0.5 * anchor.scale;
    FALLBACK_SPRITE_RECT.y = anchor.footY + (-drawSize + 10) * anchor.scale;
    FALLBACK_SPRITE_RECT.width = drawSize * anchor.scale;
    FALLBACK_SPRITE_RECT.height = drawSize * anchor.scale;
    spriteRect = FALLBACK_SPRITE_RECT;
    spriteCenterX = anchor.x;
    spriteScale = anchor.scale;
    hudBottomY = Math.max(58 * refScale, anchor.footY - (enemy.isBoss ? 204 : 178) * anchor.scale);
  }

  const duration = Math.max(0.01, enemy.phaseDurationSec);
  const totalProgress = Math.min(1, enemy.phaseElapsedSec / duration);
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

  // Minimalist 2-ring geometry: 38px closing ring converging linearly onto 12px target ring
  const narrowPhoneClamp = w < 420 ? 0.92 : 1.0;
  const spriteFactor = Math.max(0.86, Math.min(1.1, spriteScale));
  const hcScale = highContrast ? TELEGRAPH_TUNING.highContrastScaleMult : 1.0;
  const reticleScale = spriteFactor * narrowPhoneClamp * feel.telegraphRingScale * hcScale;

  const targetRadius = Math.max(10, TELEGRAPH_TUNING.targetRadius * reticleScale);
  const expandSpan = TELEGRAPH_TUNING.outerExpandRadius * reticleScale;

  // Linear contraction (1.0 default) engineered to meet targetRadius the exact frame the window opens
  const preWindowSec = Math.max(0.05, duration - sweetSpotThresholdSec);
  const approachProgress = Math.min(1, Math.max(0, enemy.phaseElapsedSec / preWindowSec));
  const easedProgress = Math.pow(approachProgress, feel.telegraphRingEaseExponent);
  const outerRadius = targetRadius + (1 - easedProgress) * expandSpan;

  // Resolve exact pixel-accurate weapon-flash / strike apex clamped cleanly inside viewport & HUD
  const moveId = enemy.activeMove?.id ?? null;
  VIEWPORT_BOUNDS_SCRATCH.width = w;
  VIEWPORT_BOUNDS_SCRATCH.height = h;
  VIEWPORT_BOUNDS_SCRATCH.hudSafeTopY = Math.max(46 * refScale, hudBottomY + 2 * refScale);
  const apex = resolveEnemyStrikeApex(
    enemy.definitionId,
    moveId,
    spriteRect,
    VIEWPORT_BOUNDS_SCRATCH,
    targetRadius + 4 * reticleScale,
    RESOLVED_APEX_SCRATCH,
    enemy.activeMove?.animVariant,
  );

  // Zero reticle jitter — strike-apex stays rock-steady even during feint freezes
  const drawX = apex.x;
  const drawY = apex.y;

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
  const hcBackingExtra = highContrast ? 1.5 : 0;

  ctx.save();

  // ---------------------------------------------------------------------------
  // A. MINIMALIST 2-RING BINARY-SNAP RETICLE (anchored on strike apex)
  // ---------------------------------------------------------------------------
  if (!isSweetSpot) {
    // 1. Static Target Ring (12px hollow finish line, subdued 0.55 alpha while outer ring closes)
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (3.5 + hcBackingExtra) * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, targetRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = isFeinting ? 0.65 : 0.55;
    ctx.strokeStyle = isFeinting
      ? TELEGRAPH_TUNING.colors.feintRing
      : isBlockOnly
        ? '#bae6fd'
        : '#fecdd3';
    ctx.lineWidth = 2.0 * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, targetRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Single Closing Timing Ring (38px -> 12px linear contraction; freezes solid amber on feint)
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (4.5 + hcBackingExtra) * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2.5 * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // BINARY "PRESS NOW" LOCK RING — single blazing white-core ring framed by cyan/crimson
    const inSnapBeat =
      !reducedMotion &&
      timeSinceWindowOpen >= 0 &&
      timeSinceWindowOpen < TELEGRAPH_TUNING.windowOpenSnapDurationSec;
    const snapFrac = inSnapBeat
      ? 1 - timeSinceWindowOpen / TELEGRAPH_TUNING.windowOpenSnapDurationSec
      : 0;
    const snapScale = 1 + (TELEGRAPH_TUNING.windowOpenSnapScale - 1) * snapFrac;
    const lockR = targetRadius * snapScale;

    // Optional faint 0.12 interior flash strictly on the 45ms window-open beat
    if (inSnapBeat && feel.windowOpenFlashOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.12 * feel.windowOpenFlashOpacity * snapFrac;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(drawX, drawY, lockR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Obsidian outer backing
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (7.6 + hcBackingExtra) * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, lockR, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp colored outer rim (gold-cyan for block_only, hot crimson for dodge_only)
    ctx.strokeStyle = isBlockOnly ? '#38bdf8' : '#fb7185';
    ctx.lineWidth = 5.6 * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, lockR, 0, Math.PI * 2);
    ctx.stroke();

    // Blazing 3.5px pure bright white core
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5 * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, lockR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // High-Contrast Mode: one solid geometric shape marker (■ / ▲) neatly above top edge of target ring
  if (highContrast) {
    drawHighContrastTopMarker(
      ctx,
      drawX,
      drawY,
      targetRadius,
      reticleScale,
      isBlockOnly,
      isFeinting,
      isSweetSpot,
    );
  }

  // Speeding mid-approach ranged projectile launched directly from weapon apex
  if (enemy.isFiringApproachShot && totalProgress > 0.25) {
    const travel = Math.min(1, (totalProgress - 0.25) / 0.75);
    const endY = h * 0.78;
    const projX = drawX + (w * 0.5 - drawX) * travel * 0.7;
    const projY = drawY + (endY - drawY) * travel;
    const tailFrac = Math.max(0, travel - 0.22);
    const tailX = drawX + (w * 0.5 - drawX) * tailFrac * 0.7;
    const tailY = drawY + (endY - drawY) * tailFrac;

    ctx.strokeStyle = isBlockOnly ? '#7dd3fc' : '#fda4af';
    ctx.lineWidth = (2.6 + travel * 3.4) * refScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(projX, projY);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(projX, projY, (3 + travel * 3) * refScale, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // B. ULTRA-CLEAN UPPER ACTION PILL WITH EMBEDDED 2PX LINEAR COUNTDOWN BAR
  // ---------------------------------------------------------------------------
  const windowThresholdFrac = Math.max(0.05, Math.min(0.95, 1 - sweetSpotThresholdSec / duration));
  drawDecoupledTelegraphHeader(
    ctx,
    w,
    spriteCenterX,
    hudBottomY,
    refScale,
    enemy,
    isBlockOnly,
    isFeinting,
    isSweetSpot,
    ringColor,
    accentColor,
    totalProgress,
    windowThresholdFrac,
    highContrast,
  );

  // ---------------------------------------------------------------------------
  // C. DEV-ONLY STRIKE-APEX DEBUG CROSSHAIR (?dev=1 -> Feel Tuner -> Apex Debug)
  // ---------------------------------------------------------------------------
  if (feel.showApexDebug) {
    drawApexDebugOverlay(
      ctx,
      apex.x,
      apex.y,
      enemy.definitionId,
      moveId,
      apex.px,
      apex.py,
      apex.clamped,
    );
  }

  ctx.restore();
}

/**
 * High-contrast solid geometric shape marker placed cleanly above the top edge of the target ring
 * (`■` for block_only, `▲` for dodge_only) without cluttering the hollow ring interior.
 */
function drawHighContrastTopMarker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  targetRadius: number,
  reticleScale: number,
  isBlockOnly: boolean,
  isFeinting: boolean,
  isSweetSpot: boolean,
): void {
  const markerY = cy - targetRadius - 8.5 * reticleScale;
  const r = 4.6 * reticleScale;

  ctx.save();
  ctx.translate(cx, markerY);

  const fill = isFeinting
    ? TELEGRAPH_TUNING.colors.feintRing
    : isSweetSpot
      ? '#ffffff'
      : isBlockOnly
        ? TELEGRAPH_TUNING.colors.blockRing
        : TELEGRAPH_TUNING.colors.dodgeRing;

  ctx.fillStyle = fill;
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = 2.0 * reticleScale;

  if (isBlockOnly) {
    const half = r * 0.85;
    ctx.strokeRect(-half, -half, half * 2, half * 2);
    ctx.fillRect(-half, -half, half * 2, half * 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.95, r * 0.8);
    ctx.lineTo(-r * 0.95, r * 0.8);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Renders the ultra-clean Telegraph Action Pill below the Enemy HP / Status bar:
 * - Single-word copy: BLOCK -> PARRY! | DODGE -> DODGE! | WAIT...
 * - Inline combo pips (● ○) only during 2-hit combos
 * - Rock-steady 2px linear countdown bar along the bottom edge with a white Parry/Dodge threshold tick
 */
function drawDecoupledTelegraphHeader(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  centerX: number,
  hudBottomY: number,
  refScale: number,
  enemy: ActiveEnemy,
  isBlockOnly: boolean,
  isFeinting: boolean,
  isSweetSpot: boolean,
  ringColor: string,
  accentColor: string,
  totalProgress: number,
  windowThresholdFrac: number,
  highContrast: boolean,
): void {
  const isCombo = !enemy.isFiringApproachShot && (enemy.comboStep === 1 || enemy.comboStep === 2);
  const isApproachShot = enemy.isFiringApproachShot;

  let actionLabel: string;
  if (isFeinting) {
    actionLabel = highContrast ? (isBlockOnly ? '■ WAIT...' : '▲ WAIT...') : 'WAIT...';
  } else if (isBlockOnly) {
    actionLabel = isSweetSpot
      ? highContrast
        ? '■ PARRY!'
        : 'PARRY!'
      : highContrast
        ? '■ BLOCK'
        : 'BLOCK';
  } else {
    actionLabel = isSweetSpot
      ? highContrast
        ? '▲ DODGE!'
        : 'DODGE!'
      : highContrast
        ? '▲ DODGE'
        : 'DODGE';
  }

  const fullLabel = isApproachShot ? `SHOT • ${actionLabel}` : actionLabel;

  const comboExtraW = isCombo ? 38 * refScale : 0;
  const pillW = Math.min(
    viewportW - 24,
    (isApproachShot ? 132 : 96) * refScale + comboExtraW,
  );
  const pillH = 24 * refScale;
  const clampedX = Math.max(pillW * 0.5 + 10, Math.min(viewportW - pillW * 0.5 - 10, centerX));
  const pillCenterY = Math.max(62 * refScale, hudBottomY + pillH * 0.5 + 3 * refScale);

  ctx.save();
  ctx.translate(clampedX, pillCenterY);

  // Solid obsidian backing frame
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.beginPath();
  ctx.roundRect(
    -pillW * 0.5 - 2 * refScale,
    -pillH * 0.5 - 2 * refScale,
    pillW + 4 * refScale,
    pillH + 4 * refScale,
    8 * refScale,
  );
  ctx.fill();

  ctx.fillStyle = highContrast
    ? OBSIDIAN_BACKING
    : isFeinting
      ? 'rgba(113, 52, 10, 0.95)'
      : isSweetSpot
        ? isBlockOnly
          ? 'rgba(113, 76, 14, 0.96)'
          : 'rgba(136, 19, 55, 0.98)'
        : isBlockOnly
          ? 'rgba(8, 30, 48, 0.94)'
          : 'rgba(54, 10, 18, 0.94)';
  ctx.strokeStyle = isFeinting
    ? TELEGRAPH_TUNING.colors.feintRing
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : ringColor;
  ctx.lineWidth = (highContrast ? 2.8 : isSweetSpot ? 2.2 : 1.6) * refScale;
  ctx.beginPath();
  ctx.roundRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH, 6 * refScale);
  ctx.fill();
  ctx.stroke();

  // Crisp single-word action text slightly above the embedded 2px countdown bar
  const textOffsetX = isCombo ? -14 * refScale : 0;
  const textOffsetY = -1.5 * refScale;
  ctx.font = `900 ${Math.round(10.5 * refScale)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.fillText(fullLabel, textOffsetX + 1.0 * refScale, textOffsetY + 1.0 * refScale);
  ctx.fillStyle = isFeinting
    ? '#fef08a'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : accentColor;
  ctx.fillText(fullLabel, textOffsetX, textOffsetY);

  // Compact inline Combo Chain Pip Dots (● ○ / ● ●) only when part of a 2-hit combo
  if (isCombo) {
    const pip1X = pillW * 0.5 - 22 * refScale;
    const pip2X = pillW * 0.5 - 10 * refScale;
    const pipR = 2.8 * refScale;

    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.4 * refScale;
    ctx.beginPath();
    ctx.moveTo(pip1X + pipR, textOffsetY);
    ctx.lineTo(pip2X - pipR, textOffsetY);
    ctx.stroke();

    ctx.fillStyle = '#ffe793';
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 1.1 * refScale;
    ctx.beginPath();
    ctx.arc(pip1X, textOffsetY, pipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = enemy.comboStep === 2 ? '#ffe793' : 'rgba(17, 11, 28, 0.95)';
    ctx.strokeStyle = enemy.comboStep === 2 ? OBSIDIAN_BACKING : '#e879f9';
    ctx.lineWidth = 1.2 * refScale;
    ctx.beginPath();
    ctx.arc(pip2X, textOffsetY, pipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Razor-thin 2px linear progress bar along bottom edge with marked white window threshold tick
  const barInsetX = 6 * refScale;
  const barW = pillW - barInsetX * 2;
  const barH = Math.max(2, 2.2 * refScale);
  const barLeft = -pillW * 0.5 + barInsetX;
  const barTop = pillH * 0.5 - barH - 2.2 * refScale;

  // Track background
  ctx.fillStyle = 'rgba(8, 5, 14, 0.85)';
  ctx.fillRect(barLeft, barTop, barW, barH);

  // Linear fill
  ctx.fillStyle = isFeinting
    ? TELEGRAPH_TUNING.colors.feintRing
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : ringColor;
  ctx.fillRect(barLeft, barTop, barW * totalProgress, barH);

  // Exact Parry/Dodge window threshold white tick on right end of bar
  const tickX = barLeft + barW * windowThresholdFrac;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(tickX - 0.75 * refScale, barTop - 1.5 * refScale, 1.5 * refScale, barH + 3 * refScale);

  ctx.restore();

  // Crisp compact move-name caption cleanly below the header pill
  const moveName = enemy.activeMove?.name;
  if (moveName) {
    const moveLabel = moveName.toUpperCase();
    const moveY = pillCenterY + pillH * 0.5 + 8.5 * refScale;
    ctx.font = `800 ${Math.round(8.6 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(moveLabel, clampedX + 1.0 * refScale, moveY + 1.0 * refScale);
    ctx.lineWidth = 3.0 * refScale;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.strokeText(moveLabel, clampedX, moveY);
    ctx.fillStyle = isFeinting ? '#fde047' : '#e2e8f0';
    ctx.fillText(moveLabel, clampedX, moveY);
  }
}

function drawApexDebugOverlay(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  enemyId: string,
  moveId: string | null,
  px: number,
  py: number,
  clamped: boolean,
): void {
  ctx.save();
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(ax - 10, ay);
  ctx.lineTo(ax + 10, ay);
  ctx.moveTo(ax, ay - 10);
  ctx.lineTo(ax, ay + 10);
  ctx.stroke();

  ctx.strokeStyle = '#ff00ff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(ax - 9, ay);
  ctx.lineTo(ax + 9, ay);
  ctx.moveTo(ax, ay - 9);
  ctx.lineTo(ax, ay + 9);
  ctx.stroke();

  ctx.fillStyle = '#ffe793';
  ctx.fillRect(ax - 1.5, ay - 1.5, 3, 3);

  const tag = `${enemyId}:${moveId ?? 'default'} (${px},${py})${clamped ? ' [CLAMP]' : ''}`;
  ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const labelX = ax + 12;
  const labelY = ay - 12;
  const textW = ctx.measureText(tag).width + 8;
  ctx.fillStyle = 'rgba(8, 5, 14, 0.88)';
  ctx.strokeStyle = '#ff00ff';
  ctx.lineWidth = 1;
  ctx.fillRect(labelX - 4, labelY - 7, textW, 14);
  ctx.strokeRect(labelX - 4, labelY - 7, textW, 14);
  ctx.fillStyle = '#ffe793';
  ctx.fillText(tag, labelX, labelY);
  ctx.restore();
}
