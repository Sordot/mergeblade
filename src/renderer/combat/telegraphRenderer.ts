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
const TICK_ANGLES: readonly number[] = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];

// Reusable scratch structs to guarantee zero per-frame object allocations in hot draw loop
const FALLBACK_SPRITE_RECT: SpriteRectBounds = { x: 0, y: 0, width: 156, height: 156 };
const VIEWPORT_BOUNDS_SCRATCH: ViewportClampBounds = { width: 0, height: 0, hudSafeTopY: 0 };
const RESOLVED_APEX_SCRATCH: ResolvedStrikeApex = { x: 0, y: 0, px: 32, py: 24, clamped: false };
const DASH_PATTERN_SCRATCH: [number, number] = [0, 0];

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

  // Compact reticle sizing (~45-50% smaller than Slice 4.5, softly scaled with sprite & Feel Tuner)
  const narrowPhoneClamp = w < 420 ? 0.9 : 1.0;
  const spriteFactor = Math.max(0.84, Math.min(1.12, spriteScale));
  const hcScale = highContrast ? TELEGRAPH_TUNING.highContrastScaleMult : 1.0;
  const reticleScale = spriteFactor * narrowPhoneClamp * feel.telegraphRingScale * hcScale;

  const targetRadius = Math.max(11, TELEGRAPH_TUNING.targetRadius * reticleScale);
  const expandSpan = TELEGRAPH_TUNING.outerExpandRadius * reticleScale;
  const easedProgress = Math.pow(progress, feel.telegraphRingEaseExponent);
  const outerRadius = targetRadius + (1 - easedProgress) * expandSpan;

  // Exact geometric sweet-spot annular band matching live Perfect Parry / Tight Dodge timing
  const sweetSpotEntryProgress = Math.max(0, Math.min(0.95, 1 - sweetSpotThresholdSec / duration));
  const sweetSpotBandOuterR = Math.max(
    targetRadius + 4.5 * reticleScale,
    targetRadius +
      (1 - Math.pow(sweetSpotEntryProgress, feel.telegraphRingEaseExponent)) * expandSpan,
  );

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
    Math.max(targetRadius, sweetSpotBandOuterR),
    RESOLVED_APEX_SCRATCH,
    enemy.activeMove?.animVariant,
  );

  // Subtle horizontal shudder on feint pause
  const feintPulse = isFeinting ? 0.5 + 0.5 * Math.sin(bobClock * 26) : 0;
  const shudderScale = reducedMotion ? 0 : feel.feintShudderScale;
  const feintShudderX = isFeinting
    ? Math.sin(bobClock * 44) * TELEGRAPH_TUNING.feintShudderAmp * shudderScale * refScale
    : 0;
  const drawX = apex.x + feintShudderX;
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
  // A. COMPACT HOLLOW WEAPON-GLINT RETICLE (anchored directly on strike apex)
  // ---------------------------------------------------------------------------

  // 1. Translucent hollow center tint (lets sprite weapon glint shine straight through)
  ctx.fillStyle = isFeinting
    ? `rgba(245, 158, 11, ${(0.1 + feintPulse * 0.06).toFixed(3)})`
    : isSweetSpot
      ? isBlockOnly
        ? 'rgba(255, 231, 147, 0.16)'
        : 'rgba(255, 228, 230, 0.16)'
      : isBlockOnly
        ? 'rgba(56, 189, 248, 0.10)'
        : 'rgba(244, 63, 94, 0.11)';
  ctx.beginPath();
  ctx.arc(drawX, drawY, targetRadius, 0, Math.PI * 2);
  ctx.fill();

  // 2. Visible Sweet-Spot Annular Timing Band (between targetRadius & sweetSpotBandOuterR)
  const bandMidR = (targetRadius + sweetSpotBandOuterR) * 0.5;
  const bandThickness = Math.max(3.5 * reticleScale, sweetSpotBandOuterR - targetRadius);

  // Tight dark obsidian framing under the band for bright Frostspire/Ashen sky contrast (0 shadowBlur)
  ctx.strokeStyle = highContrast ? 'rgba(8, 5, 14, 0.72)' : 'rgba(8, 5, 14, 0.44)';
  ctx.lineWidth = bandThickness + (3 + hcBackingExtra) * reticleScale;
  ctx.beginPath();
  ctx.arc(drawX, drawY, bandMidR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isFeinting
    ? `rgba(245, 158, 11, ${(0.18 + feintPulse * 0.14).toFixed(3)})`
    : isSweetSpot
      ? isBlockOnly
        ? 'rgba(255, 231, 147, 0.34)'
        : 'rgba(255, 228, 230, 0.38)'
      : isBlockOnly
        ? 'rgba(56, 189, 248, 0.15)'
        : 'rgba(244, 63, 94, 0.16)';
  ctx.lineWidth = bandThickness;
  ctx.beginPath();
  ctx.arc(drawX, drawY, bandMidR, 0, Math.PI * 2);
  ctx.stroke();

  // Sweet-spot entry boundary ring (dashed until WINDOW OPEN, solid when active)
  ctx.strokeStyle = isFeinting
    ? 'rgba(254, 240, 138, 0.75)'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : isBlockOnly
        ? 'rgba(253, 224, 71, 0.68)'
        : 'rgba(253, 164, 175, 0.74)';
  ctx.lineWidth = (isSweetSpot ? 1.9 : 1.25) * (highContrast ? 1.25 : 1) * reticleScale;
  if (!isSweetSpot) {
    DASH_PATTERN_SCRATCH[0] = 3.5 * reticleScale;
    DASH_PATTERN_SCRATCH[1] = 3.0 * reticleScale;
    ctx.setLineDash(DASH_PATTERN_SCRATCH);
  }
  ctx.beginPath();
  ctx.arc(drawX, drawY, sweetSpotBandOuterR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Inner Target Ring with crisp obsidian backing + WINDOW OPEN lock flash
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = (isSweetSpot ? 5.2 : 4.2) * reticleScale + hcBackingExtra;
  ctx.beginPath();
  ctx.arc(drawX, drawY, targetRadius, 0, Math.PI * 2);
  ctx.stroke();

  if (isSweetSpot && feel.windowOpenFlashOpacity > 0.01) {
    if (reducedMotion) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, feel.windowOpenFlashOpacity);
      ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
      ctx.lineWidth = 2.4 * reticleScale;
      ctx.beginPath();
      ctx.arc(drawX, drawY, targetRadius + 3 * reticleScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (
      timeSinceWindowOpen >= 0 &&
      timeSinceWindowOpen <= TELEGRAPH_TUNING.windowOpenFlashDurationSec
    ) {
      const flashT = timeSinceWindowOpen / TELEGRAPH_TUNING.windowOpenFlashDurationSec;
      const flashAlpha = feel.windowOpenFlashOpacity * (1 - flashT);
      const flashR = targetRadius + flashT * 10 * reticleScale;
      ctx.save();
      ctx.globalAlpha = flashAlpha;
      ctx.strokeStyle = isBlockOnly ? '#ffe793' : '#ffffff';
      ctx.lineWidth = (4.8 - flashT * 2.6) * reticleScale;
      ctx.beginPath();
      ctx.arc(drawX, drawY, flashR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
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
  ctx.lineWidth = (isSweetSpot ? 2.8 : 2.1) * (highContrast ? 1.2 : 1) * reticleScale;
  ctx.beginPath();
  ctx.arc(drawX, drawY, targetRadius, 0, Math.PI * 2);
  ctx.stroke();

  // 4. Delicate 4-point hollow pixel glint reticle at the apex (leaves center open for sprite sparkle)
  drawApexPixelGlint(ctx, drawX, drawY, reticleScale, isBlockOnly, isFeinting, isSweetSpot, progress);

  // 5. Compact Directional Sweet-Spot Lock Ticks (6-8px inward ▶◀ for Parry, outward ▲ for Dodge)
  if (isSweetSpot) {
    drawCompactSweetSpotTicks(
      ctx,
      drawX,
      drawY,
      targetRadius,
      sweetSpotBandOuterR,
      reticleScale,
      isBlockOnly,
    );
  }

  // 6. Contracting Outer Ring (tight 2.6-3.0px colored stroke over 4.5px obsidian backing)
  const outerLineW = (isFeinting ? 2.9 : 2.7) * (highContrast ? 1.2 : 1) * reticleScale;

  if (isFeinting) {
    // Amber dashed stutter halo around apex during feint pause
    DASH_PATTERN_SCRATCH[0] = 5 * reticleScale;
    DASH_PATTERN_SCRATCH[1] = 4 * reticleScale;
    ctx.setLineDash(DASH_PATTERN_SCRATCH);
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.45 + feintPulse * 0.35).toFixed(3)})`;
    ctx.lineWidth = outerLineW + 3.2 * reticleScale;
    ctx.beginPath();
    ctx.arc(drawX, drawY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Obsidian backing ring under outer contracting ring
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = outerLineW + 2.0 * reticleScale + hcBackingExtra;
  if (!isBlockOnly) {
    DASH_PATTERN_SCRATCH[0] = 7.5 * reticleScale;
    DASH_PATTERN_SCRATCH[1] = 4.5 * reticleScale;
    ctx.setLineDash(DASH_PATTERN_SCRATCH);
  }
  ctx.beginPath();
  ctx.arc(drawX, drawY, outerRadius, 0, Math.PI * 2);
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
  ctx.arc(drawX, drawY, outerRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Pinpoint apex flash on final strike beat (t -> 0)
  if (!isFeinting && progress >= 0.94 && !reducedMotion) {
    const snapT = (progress - 0.94) / 0.06;
    const snapR = Math.max(2.5, (1 - snapT) * 7 * reticleScale);
    ctx.fillStyle = isBlockOnly ? '#ffe793' : '#ffffff';
    ctx.beginPath();
    ctx.arc(drawX, drawY, snapR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 7. High-Contrast Outer-Rim Geometric Pip (■ block_only vs ▲ dodge_only, clear of center)
  if (highContrast) {
    drawHighContrastRimPip(
      ctx,
      drawX,
      drawY,
      Math.max(targetRadius, sweetSpotBandOuterR),
      reticleScale,
      isBlockOnly,
      isFeinting,
      isSweetSpot,
    );
  }

  // 8. Speeding mid-approach ranged projectile launched directly from weapon apex
  if (enemy.isFiringApproachShot && progress > 0.25) {
    const travel = Math.min(1, (progress - 0.25) / 0.75);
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
  // B. DECOUPLED TELEGRAPH ACTION PILL (Upper Header Slot Below Enemy HP Bar)
  // ---------------------------------------------------------------------------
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
    bobClock,
    highContrast,
    reducedMotion,
  );

  // ---------------------------------------------------------------------------
  // C. DEV-ONLY STRIKE-APEX DEBUG CROSSHAIR (?dev=1 -> Feel Tuner -> Apex Debug)
  // ---------------------------------------------------------------------------
  if (feel.showApexDebug) {
    drawApexDebugOverlay(ctx, apex.x, apex.y, enemy.definitionId, moveId, apex.px, apex.py, apex.clamped);
  }

  ctx.restore();
}

/**
 * Draws a delicate 4-point pixel glint reticle with a hollow center gap so the
 * enemy's actual gleaming pixel weapon starburst shines cleanly through the ring.
 */
function drawApexPixelGlint(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  reticleScale: number,
  isBlockOnly: boolean,
  isFeinting: boolean,
  isSweetSpot: boolean,
  progress: number,
): void {
  const innerGap = 2.6 * reticleScale;
  const armLen = (isSweetSpot ? 6.2 : 4.6 + progress * 1.1) * reticleScale;

  ctx.lineCap = 'round';
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = 2.8 * reticleScale;
  ctx.beginPath();
  ctx.moveTo(cx - armLen, cy);
  ctx.lineTo(cx - innerGap, cy);
  ctx.moveTo(cx + innerGap, cy);
  ctx.lineTo(cx + armLen, cy);
  ctx.moveTo(cx, cy - armLen);
  ctx.lineTo(cx, cy - innerGap);
  ctx.moveTo(cx, cy + innerGap);
  ctx.lineTo(cx, cy + armLen);
  ctx.stroke();

  ctx.strokeStyle = isFeinting
    ? '#fef08a'
    : isSweetSpot
      ? '#ffffff'
      : isBlockOnly
        ? '#7dd3fc'
        : '#fda4af';
  ctx.lineWidth = 1.4 * reticleScale;
  ctx.beginPath();
  ctx.moveTo(cx - armLen, cy);
  ctx.lineTo(cx - innerGap, cy);
  ctx.moveTo(cx + innerGap, cy);
  ctx.lineTo(cx + armLen, cy);
  ctx.moveTo(cx, cy - armLen);
  ctx.lineTo(cx, cy - innerGap);
  ctx.moveTo(cx, cy + innerGap);
  ctx.lineTo(cx, cy + armLen);
  ctx.stroke();
}

/**
 * Draws compact 6–8px directional quick-time markers around the compact reticle when WINDOW OPEN:
 * - `block_only`: 4 crisp inward gold lock wedges (▶ ◀) snapping toward the weapon apex
 * - `dodge_only`: 4 crisp outward white-crimson warning chevrons (▲) radiating off the apex
 */
function drawCompactSweetSpotTicks(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  targetRadius: number,
  bandOuterR: number,
  reticleScale: number,
  isBlockOnly: boolean,
): void {
  const tickR = isBlockOnly ? targetRadius + 1.5 * reticleScale : bandOuterR + 2.5 * reticleScale;

  for (let i = 0; i < TICK_ANGLES.length; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(TICK_ANGLES[i]);

    if (isBlockOnly) {
      const tipX = tickR;
      const backX = tickR + 6.8 * reticleScale;
      const halfH = 4.0 * reticleScale;
      ctx.fillStyle = '#ffe793';
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = 1.7 * reticleScale;
      ctx.beginPath();
      ctx.moveTo(tipX, 0);
      ctx.lineTo(backX, -halfH);
      ctx.lineTo(backX, halfH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      const baseX = tickR;
      const tipX = tickR + 6.8 * reticleScale;
      const halfH = 4.4 * reticleScale;
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = 4.0 * reticleScale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, -halfH);
      ctx.lineTo(tipX, 0);
      ctx.lineTo(baseX, halfH);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.0 * reticleScale;
      ctx.beginPath();
      ctx.moveTo(baseX, -halfH);
      ctx.lineTo(tipX, 0);
      ctx.lineTo(baseX, halfH);
      ctx.stroke();
    }

    ctx.restore();
  }
}

/**
 * High-contrast outer-rim geometric pip tucked at top-right (-45°) of the compact reticle
 * so colorblind cues (`■` block_only vs `▲` dodge_only) remain unmistakable without hiding the sprite.
 */
function drawHighContrastRimPip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rimRadius: number,
  reticleScale: number,
  isBlockOnly: boolean,
  isFeinting: boolean,
  isSweetSpot: boolean,
): void {
  const angle = -Math.PI * 0.25;
  const px = cx + Math.cos(angle) * (rimRadius + 6 * reticleScale);
  const py = cy + Math.sin(angle) * (rimRadius + 6 * reticleScale);
  const r = 6.2 * reticleScale;

  ctx.save();
  ctx.translate(px, py);

  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.beginPath();
  ctx.arc(0, 0, r + 2 * reticleScale, 0, Math.PI * 2);
  ctx.fill();

  const fill = isFeinting
    ? '#fbbf24'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : isBlockOnly
        ? '#38bdf8'
        : '#fb7185';
  ctx.fillStyle = fill;
  ctx.strokeStyle = OBSIDIAN_BACKING;
  ctx.lineWidth = 1.4 * reticleScale;

  if (isBlockOnly) {
    // Bold high-contrast square (■)
    const half = r * 0.72;
    ctx.fillRect(-half, -half, half * 2, half * 2);
    ctx.strokeRect(-half, -half, half * 2, half * 2);
  } else {
    // Bold high-contrast upward triangle (▲)
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.85, r * 0.72);
    ctx.lineTo(-r * 0.85, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders the sleek, compact Telegraph Action Pill in the protected upper telegraph header
 * slot directly beneath the Enemy HP / Status bar — decoupled from the enemy silhouette & weapon reticle.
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
  bobClock: number,
  highContrast: boolean,
  reducedMotion: boolean,
): void {
  const isCombo = !enemy.isFiringApproachShot && (enemy.comboStep === 1 || enemy.comboStep === 2);
  const isApproachShot = enemy.isFiringApproachShot;

  let actionLabel: string;
  if (isFeinting) {
    actionLabel = highContrast
      ? isBlockOnly
        ? '■ FEINT — HOLD!'
        : '▲ FEINT — HOLD!'
      : 'FEINT — HOLD!';
  } else if (isBlockOnly) {
    if (isSweetSpot) {
      actionLabel = highContrast ? '■ PARRY NOW!' : 'PARRY NOW!';
    } else {
      actionLabel = highContrast ? '■ HOLD / PARRY' : 'HOLD / PARRY';
    }
  } else {
    actionLabel = highContrast ? '▲ TAP DODGE!' : 'TAP DODGE!';
  }

  const prefixTag = isApproachShot ? 'SHOT • ' : '';
  const fullLabel = `${prefixTag}${actionLabel}`;

  const comboExtraW = isCombo ? 44 * refScale : 0;
  const pillW = Math.min(
    viewportW - 24,
    (isFeinting ? 148 : isApproachShot ? 168 : 136) * refScale + comboExtraW,
  );
  const pillH = 22 * refScale;
  const clampedX = Math.max(pillW * 0.5 + 10, Math.min(viewportW - pillW * 0.5 - 10, centerX));
  const pillCenterY = Math.max(62 * refScale, hudBottomY + pillH * 0.5 + 3 * refScale);

  const badgePulseScale =
    !reducedMotion && isSweetSpot ? 1.04 + 0.025 * Math.sin(bobClock * 32) : 1;

  ctx.save();
  ctx.translate(clampedX, pillCenterY);
  if (badgePulseScale !== 1) {
    ctx.scale(badgePulseScale, badgePulseScale);
  }

  // Solid obsidian backing frame
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.beginPath();
  ctx.roundRect(
    -pillW * 0.5 - 2 * refScale,
    -pillH * 0.5 - 2 * refScale,
    pillW + 4 * refScale,
    pillH + 4 * refScale,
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
          ? 'rgba(8, 30, 48, 0.94)'
          : 'rgba(54, 10, 18, 0.94)';
  ctx.strokeStyle = isFeinting
    ? '#fbbf24'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : ringColor;
  ctx.lineWidth = (highContrast ? 3.2 : isSweetSpot ? 2.4 : 1.8) * refScale;
  ctx.beginPath();
  ctx.roundRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH, 999);
  ctx.fill();
  ctx.stroke();

  // Action text (shifted slightly left when combo pips occupy right tail)
  const textOffsetX = isCombo ? -16 * refScale : 0;
  ctx.font = `900 ${Math.round(10 * refScale)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = OBSIDIAN_BACKING;
  ctx.fillText(fullLabel, textOffsetX + 1.2 * refScale, 1.2 * refScale);
  ctx.fillStyle = isFeinting
    ? '#fef08a'
    : isSweetSpot
      ? isBlockOnly
        ? '#ffe793'
        : '#ffffff'
      : accentColor;
  ctx.fillText(fullLabel, textOffsetX, 0);

  // Integrated compact Combo Chain Pip Dots (● ○ / ● ●) tucked cleanly on right side of pill
  if (isCombo) {
    const pip1X = pillW * 0.5 - 25 * refScale;
    const pip2X = pillW * 0.5 - 12 * refScale;
    const pipR = 3.2 * refScale;

    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.6 * refScale;
    ctx.beginPath();
    ctx.moveTo(pip1X + pipR, 0);
    ctx.lineTo(pip2X - pipR, 0);
    ctx.stroke();

    ctx.fillStyle = '#ffe793';
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 1.2 * refScale;
    ctx.beginPath();
    ctx.arc(pip1X, 0, pipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = enemy.comboStep === 2 ? '#ffe793' : 'rgba(17, 11, 28, 0.95)';
    ctx.strokeStyle = enemy.comboStep === 2 ? OBSIDIAN_BACKING : '#e879f9';
    ctx.lineWidth = 1.4 * refScale;
    ctx.beginPath();
    ctx.arc(pip2X, 0, pipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  // Crisp compact move-name caption cleanly below the header pill (above sprite head)
  const moveName = enemy.activeMove?.name;
  if (moveName) {
    const moveLabel = moveName.toUpperCase();
    const moveY = pillCenterY + pillH * 0.5 + 9 * refScale;
    ctx.font = `800 ${Math.round(8.8 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(moveLabel, clampedX + 1.2 * refScale, moveY + 1.2 * refScale);
    ctx.lineWidth = 3.2 * refScale;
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
  // Crisp magenta & gold pixel crosshair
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
