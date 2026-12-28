import type { ActiveEnemy } from '../../engine';
import { getEnemyScreenAnchor, getFeelConfig, getRefScale, TELEGRAPH_TUNING } from './constants';
import {
  resolveEnemyStrikeApex,
  type ResolvedStrikeApex,
  type SpriteRectBounds,
  type ViewportClampBounds,
} from './telegraphAnchors';
import type { RenderedEnemyBounds } from './types';

export interface ApexScreenSnapshot {
  x: number;
  y: number;
  xNorm: number;
  yNorm: number;
  valid: boolean;
}

export interface ApexParryFlareState {
  active: boolean;
  x: number;
  y: number;
  perfect: boolean;
  heavy: boolean;
  elapsed: number;
  duration: number;
}

export interface TelegraphDrawOptions {
  bobClock: number;
  highContrast: boolean;
  reducedMotion: boolean;
  blockWindowBonusSec?: number;
  /** Exact rendered sprite bounding box & HUD floor written by `drawEnemy`. */
  enemyBounds?: RenderedEnemyBounds;
  /** Optional pre-allocated snapshot updated in-place with resolved screen & particle-norm apex coordinates. */
  outApex?: ApexScreenSnapshot;
}

const OBSIDIAN_BACKING = '#08050e';
const GOLD_BURNISHED = '#d4a238';
const GOLD_CORE = '#f5c84c';
const GOLD_GLEAM = '#ffe793';
const AMBER_FEINT = '#fbbf24';
const AMBER_LIGHT = '#fef08a';
const CRIMSON_HEAVY = '#f43f5e';
const CRIMSON_LIGHT = '#fda4af';

const DIAG_ANGLES = [
  Math.PI * 0.25,
  Math.PI * 0.75,
  Math.PI * 1.25,
  Math.PI * 1.75,
] as const;

// Reusable scratch structs to guarantee zero per-frame object allocations in hot draw loop
const FALLBACK_SPRITE_RECT: SpriteRectBounds = { x: 0, y: 0, width: 156, height: 156 };
const VIEWPORT_BOUNDS_SCRATCH: ViewportClampBounds = { width: 0, height: 0, hudSafeTopY: 0 };
const RESOLVED_APEX_SCRATCH: ResolvedStrikeApex = { x: 0, y: 0, px: 32, py: 24, clamped: false };

function traceDiamondPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
}

/**
 * Ground-Up Obsidian-Gold Blade-Lock Attack Indicator (Slice 4.14):
 * - Anchored strictly at pixel-accurate weapon/spell apex from `telegraphAnchors.ts`
 * - Hollow interior aperture keeps 17f/22f enemy weapon gleams crystal clear
 * - Phase A (Wind-Up): 4 converging Obsidian-Gold blade-jaws + dual sweeping timing arcs closing linearly
 * - Phase B (Feint Hold): halted amber tension lock with horizontal clamp bars (`WAIT...`)
 * - Phase C (Sweet Spot <= 0.28s + bonus): dramatic snap into a blazing pure-white & shining-gold
 *   4-point blade-glint starburst crown + expanding shock-diamond ring (`DEFEND!`)
 * - Heavy / Boss Signature Flair: crimson-gold outer threat fins without splitting input semantics
 */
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
    enemyBounds,
    outApex,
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
  const isHeavy = Boolean(enemy.activeMove?.heavyImpact);
  const isSignature = enemy.activeMove?.animVariant === 'signature';
  const isFeinting = enemy.feintRemainingSec > 0;

  const sweetSpotThresholdSec = Math.min(
    TELEGRAPH_TUNING.sweetSpotDefendMaxSec,
    TELEGRAPH_TUNING.sweetSpotDefendSec + blockWindowBonusSec,
  );
  const isSweetSpot = !isFeinting && remainingSec <= sweetSpotThresholdSec;
  const timeSinceWindowOpen = isSweetSpot ? sweetSpotThresholdSec - remainingSec : -1;

  const narrowPhoneClamp = w < 420 ? 0.92 : 1.0;
  const spriteFactor = Math.max(0.86, Math.min(1.12, spriteScale));
  const hcScale = highContrast ? TELEGRAPH_TUNING.highContrastScaleMult : 1.0;
  const reticleScale = spriteFactor * narrowPhoneClamp * feel.telegraphRingScale * hcScale;

  // Hollow central diamond aperture (13px base radius keeps sprite weapon gleam 100% unobstructed)
  const targetR = Math.max(11, (TELEGRAPH_TUNING.targetRadius + 1) * reticleScale);
  const travelSpan = (TELEGRAPH_TUNING.outerExpandRadius + 2) * reticleScale;

  // Linear convergence (1.0 default) engineered so jaws slam onto targetR the exact frame the 0.28s window opens
  const preWindowSec = Math.max(0.05, duration - sweetSpotThresholdSec);
  const approachProgress = Math.min(1, Math.max(0, enemy.phaseElapsedSec / preWindowSec));
  const easedProgress = Math.pow(approachProgress, feel.telegraphRingEaseExponent);
  const jawRadius = targetR + (1 - easedProgress) * travelSpan;

  // Resolve pixel-accurate weapon/spell strike apex clamped cleanly inside viewport & HUD
  const moveId = enemy.activeMove?.id ?? null;
  VIEWPORT_BOUNDS_SCRATCH.width = w;
  VIEWPORT_BOUNDS_SCRATCH.height = h;
  VIEWPORT_BOUNDS_SCRATCH.hudSafeTopY = Math.max(46 * refScale, hudBottomY + 2 * refScale);
  const apex = resolveEnemyStrikeApex(
    enemy.definitionId,
    moveId,
    spriteRect,
    VIEWPORT_BOUNDS_SCRATCH,
    targetR + 8 * reticleScale,
    RESOLVED_APEX_SCRATCH,
    enemy.activeMove?.animVariant,
  );

  const drawX = apex.x;
  const drawY = apex.y;

  if (outApex) {
    const laneSpan = Math.max(1, Math.min(w, h * 0.72));
    outApex.x = drawX;
    outApex.y = drawY;
    outApex.xNorm = 0.5 + (drawX - w * 0.5) / laneSpan;
    outApex.yNorm = drawY / Math.max(1, h);
    outApex.valid = true;
  }

  const hcExtra = highContrast ? 1.8 : 0;

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';

  // ---------------------------------------------------------------------------
  // A. OBSIDIAN-GOLD BLADE-LOCK STRIKE-APEX INDICATOR
  // ---------------------------------------------------------------------------
  if (!isSweetSpot) {
    // 1.Boss Signature / Heavy outer threat aura frame (hollow, zero shadowBlur)
    if (isSignature || isHeavy) {
      const threatOuterR = jawRadius + (isSignature ? 6.5 : 4.2) * reticleScale;
      ctx.save();
      ctx.globalAlpha = isFeinting ? 0.45 : 0.35 + easedProgress * 0.45;
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = (3.4 + hcExtra) * reticleScale;
      traceDiamondPath(ctx, drawX, drawY, threatOuterR);
      ctx.stroke();

      ctx.strokeStyle = isFeinting ? AMBER_FEINT : CRIMSON_HEAVY;
      ctx.lineWidth = (isSignature ? 1.9 : 1.4) * reticleScale;
      traceDiamondPath(ctx, drawX, drawY, threatOuterR);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Hollow Finish-Line Anchor Diamond (crisp obsidian backing + burnished gold perimeter)
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (4.0 + hcExtra) * reticleScale;
    traceDiamondPath(ctx, drawX, drawY, targetR);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = isFeinting ? 0.82 : 0.54 + easedProgress * 0.34;
    ctx.strokeStyle = isFeinting ? AMBER_FEINT : easedProgress > 0.72 ? GOLD_GLEAM : GOLD_BURNISHED;
    ctx.lineWidth = (1.9 + (highContrast ? 0.6 : 0)) * reticleScale;
    traceDiamondPath(ctx, drawX, drawY, targetR);
    ctx.stroke();
    ctx.restore();

    // 3. Dual Symmetrical Sweeping Timing Arcs (top & bottom radial closure cues)
    if (!isFeinting) {
      const arcSpan = Math.max(0.14, easedProgress * Math.PI * 0.42);
      const arcR = jawRadius + 1.5 * reticleScale;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.45 + easedProgress * 0.45;

      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = (3.6 + hcExtra) * reticleScale;
      ctx.beginPath();
      ctx.arc(drawX, drawY, arcR, -Math.PI * 0.5 - arcSpan, -Math.PI * 0.5 + arcSpan);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(drawX, drawY, arcR, Math.PI * 0.5 - arcSpan, Math.PI * 0.5 + arcSpan);
      ctx.stroke();

      ctx.strokeStyle = isHeavy ? CRIMSON_LIGHT : GOLD_GLEAM;
      ctx.lineWidth = 1.6 * reticleScale;
      ctx.beginPath();
      ctx.arc(drawX, drawY, arcR, -Math.PI * 0.5 - arcSpan, -Math.PI * 0.5 + arcSpan);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(drawX, drawY, arcR, Math.PI * 0.5 - arcSpan, Math.PI * 0.5 + arcSpan);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Four Converging Diagonal Obsidian-Gold Blade-Jaws (NE, SE, SW, NW)
    const jawColor = isFeinting
      ? AMBER_FEINT
      : easedProgress > 0.78
        ? GOLD_GLEAM
        : GOLD_CORE;
    const jawHighlight = isFeinting ? AMBER_LIGHT : '#ffffff';
    const armLen = (6.8 + easedProgress * 1.4) * reticleScale;
    const diagDist = jawRadius * 0.78;

    for (let i = 0; i < 4; i++) {
      const angle = DIAG_ANGLES[i];
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const jx = drawX + cosA * diagDist;
      const jy = drawY + sinA * diagDist;

      // Tangent arms forming an inward-pointing corner chevron bracket aligned to the diamond face
      const sx = cosA >= 0 ? -1 : 1;
      const sy = sinA >= 0 ? -1 : 1;

      // Heavy / Signature crimson outer fin behind each converging jaw
      if (isHeavy || isSignature) {
        const finX = jx + cosA * 3.4 * reticleScale;
        const finY = jy + sinA * 3.4 * reticleScale;
        ctx.strokeStyle = OBSIDIAN_BACKING;
        ctx.lineWidth = (4.2 + hcExtra) * reticleScale;
        ctx.beginPath();
        ctx.moveTo(finX + sx * armLen * 0.72, finY);
        ctx.lineTo(finX, finY);
        ctx.lineTo(finX, finY + sy * armLen * 0.72);
        ctx.stroke();

        ctx.strokeStyle = isFeinting ? AMBER_FEINT : CRIMSON_HEAVY;
        ctx.lineWidth = 2.0 * reticleScale;
        ctx.beginPath();
        ctx.moveTo(finX + sx * armLen * 0.72, finY);
        ctx.lineTo(finX, finY);
        ctx.lineTo(finX, finY + sy * armLen * 0.72);
        ctx.stroke();
      }

      // Solid #08050e obsidian backing
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = (5.2 + hcExtra) * reticleScale;
      ctx.beginPath();
      ctx.moveTo(jx + sx * armLen, jy);
      ctx.lineTo(jx, jy);
      ctx.lineTo(jx, jy + sy * armLen);
      ctx.stroke();

      // Molten gold jaw body
      ctx.strokeStyle = jawColor;
      ctx.lineWidth = (2.6 + (highContrast ? 0.5 : 0)) * reticleScale;
      ctx.beginPath();
      ctx.moveTo(jx + sx * armLen, jy);
      ctx.lineTo(jx, jy);
      ctx.lineTo(jx, jy + sy * armLen);
      ctx.stroke();

      // Specular inner vertex gleam
      ctx.fillStyle = jawHighlight;
      const dotR = 1.3 * reticleScale;
      ctx.fillRect(jx - dotR, jy - dotR, dotR * 2, dotR * 2);
    }

    // 5. Phase B Feint Tension-Freeze Horizontal Clamp Bars (═ left & right of diamond)
    if (isFeinting) {
      const clampInner = targetR + 3.0 * reticleScale;
      const clampOuter = clampInner + 8.5 * reticleScale;
      const barOffset = 2.4 * reticleScale;

      for (let side = -1; side <= 1; side += 2) {
        const x1 = drawX + side * clampInner;
        const x2 = drawX + side * clampOuter;

        ctx.strokeStyle = OBSIDIAN_BACKING;
        ctx.lineWidth = (4.4 + hcExtra) * reticleScale;
        ctx.beginPath();
        ctx.moveTo(x1, drawY - barOffset);
        ctx.lineTo(x2, drawY - barOffset);
        ctx.moveTo(x1, drawY + barOffset);
        ctx.lineTo(x2, drawY + barOffset);
        ctx.stroke();

        ctx.strokeStyle = AMBER_LIGHT;
        ctx.lineWidth = 2.0 * reticleScale;
        ctx.beginPath();
        ctx.moveTo(x1, drawY - barOffset);
        ctx.lineTo(x2, drawY - barOffset);
        ctx.moveTo(x1, drawY + barOffset);
        ctx.lineTo(x2, drawY + barOffset);
        ctx.stroke();
      }
    }
  } else {
    // -------------------------------------------------------------------------
    // PHASE C — SWEET SPOT OPEN (<= 0.28s + bonus): BLAZING BLADE-GLINT STARBURST!
    // -------------------------------------------------------------------------
    const inSnapBeat =
      !reducedMotion &&
      timeSinceWindowOpen >= 0 &&
      timeSinceWindowOpen < TELEGRAPH_TUNING.windowOpenSnapDurationSec;
    const snapFrac = inSnapBeat
      ? 1 - timeSinceWindowOpen / TELEGRAPH_TUNING.windowOpenSnapDurationSec
      : 0;
    const snapScale = 1 + (TELEGRAPH_TUNING.windowOpenSnapScale - 1) * snapFrac;
    const lockR = targetR * snapScale;

    // 1. One-shot expanding golden shock-diamond halo on window-open frame (0 allocations, 0 blur)
    if (inSnapBeat) {
      const shockProgress = 1 - snapFrac;
      const shockR = targetR * (1.08 + shockProgress * 0.68);
      ctx.save();
      ctx.globalAlpha = (1 - shockProgress) * 0.85 * feel.windowOpenFlashOpacity;
      ctx.strokeStyle = isHeavy ? CRIMSON_LIGHT : GOLD_GLEAM;
      ctx.lineWidth = 2.2 * reticleScale;
      traceDiamondPath(ctx, drawX, drawY, shockR);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle 55ms translucent core flash that immediately clears so weapon gleam shines through
    if (inSnapBeat && feel.windowOpenFlashOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.16 * feel.windowOpenFlashOpacity * snapFrac;
      ctx.fillStyle = '#ffffff';
      traceDiamondPath(ctx, drawX, drawY, lockR);
      ctx.fill();
      ctx.restore();
    }

    // 2. Heavy / Boss Signature Crimson-Gold Diagonal Corner Spurs when locked
    if (isHeavy || isSignature) {
      const spurInner = lockR * 0.82;
      const spurOuter = lockR * (isSignature ? 1.48 : 1.34);
      ctx.strokeStyle = OBSIDIAN_BACKING;
      ctx.lineWidth = (4.8 + hcExtra) * reticleScale;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = DIAG_ANGLES[i];
        ctx.moveTo(drawX + Math.cos(a) * spurInner, drawY + Math.sin(a) * spurInner);
        ctx.lineTo(drawX + Math.cos(a) * spurOuter, drawY + Math.sin(a) * spurOuter);
      }
      ctx.stroke();

      ctx.strokeStyle = CRIMSON_HEAVY;
      ctx.lineWidth = 2.4 * reticleScale;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = DIAG_ANGLES[i];
        ctx.moveTo(drawX + Math.cos(a) * spurInner, drawY + Math.sin(a) * spurInner);
        ctx.lineTo(drawX + Math.cos(a) * spurOuter, drawY + Math.sin(a) * spurOuter);
      }
      ctx.stroke();
    }

    // 3. Four Cardinal Blade-Glint Starburst Needles (N, E, S, W) flaring from the locked diamond
    const spikeBase = lockR - 0.5 * reticleScale;
    const spikeTip = lockR + (9.5 + snapFrac * 3.5) * reticleScale;
    ctx.lineCap = 'round';

    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (6.0 + hcExtra) * reticleScale;
    ctx.beginPath();
    ctx.moveTo(drawX, drawY - spikeBase);
    ctx.lineTo(drawX, drawY - spikeTip);
    ctx.moveTo(drawX + spikeBase, drawY);
    ctx.lineTo(drawX + spikeTip, drawY);
    ctx.moveTo(drawX, drawY + spikeBase);
    ctx.lineTo(drawX, drawY + spikeTip);
    ctx.moveTo(drawX - spikeBase, drawY);
    ctx.lineTo(drawX - spikeTip, drawY);
    ctx.stroke();

    ctx.strokeStyle = GOLD_CORE;
    ctx.lineWidth = 3.6 * reticleScale;
    ctx.beginPath();
    ctx.moveTo(drawX, drawY - spikeBase);
    ctx.lineTo(drawX, drawY - spikeTip);
    ctx.moveTo(drawX + spikeBase, drawY);
    ctx.lineTo(drawX + spikeTip, drawY);
    ctx.moveTo(drawX, drawY + spikeBase);
    ctx.lineTo(drawX, drawY + spikeTip);
    ctx.moveTo(drawX - spikeBase, drawY);
    ctx.lineTo(drawX - spikeTip, drawY);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.9 * reticleScale;
    ctx.beginPath();
    ctx.moveTo(drawX, drawY - spikeBase);
    ctx.lineTo(drawX, drawY - spikeTip + 1.5 * reticleScale);
    ctx.moveTo(drawX + spikeBase, drawY);
    ctx.lineTo(drawX + spikeTip - 1.5 * reticleScale, drawY);
    ctx.moveTo(drawX, drawY + spikeBase);
    ctx.lineTo(drawX, drawY + spikeTip - 1.5 * reticleScale);
    ctx.moveTo(drawX - spikeBase, drawY);
    ctx.lineTo(drawX - spikeTip + 1.5 * reticleScale, drawY);
    ctx.stroke();

    ctx.lineCap = 'butt';

    // 4. Locked Hollow White-Gold Diamond Crown
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (8.2 + hcExtra) * reticleScale;
    traceDiamondPath(ctx, drawX, drawY, lockR);
    ctx.stroke();

    ctx.strokeStyle = GOLD_CORE;
    ctx.lineWidth = 5.6 * reticleScale;
    traceDiamondPath(ctx, drawX, drawY, lockR);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.1 * reticleScale;
    traceDiamondPath(ctx, drawX, drawY, lockR);
    ctx.stroke();
  }

  // High-Contrast Mode: crisp top crest emblem above the reticle
  if (highContrast) {
    drawHighContrastCrest(ctx, drawX, drawY, targetR, reticleScale, isFeinting, isSweetSpot, isHeavy);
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

    ctx.save();
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = (5.0 + travel * 3.8) * refScale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(projX, projY);
    ctx.stroke();

    ctx.strokeStyle = isSweetSpot ? '#ffffff' : GOLD_GLEAM;
    ctx.lineWidth = (2.6 + travel * 3.2) * refScale;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(projX, projY);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(projX, projY, (3.2 + travel * 2.8) * refScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // B. RHYTHMIC SECONDARY FILL-TO-GOLD-ZONE BEAT BAR (below Enemy HP bar)
  // ---------------------------------------------------------------------------
  const windowThresholdFrac = Math.max(0.08, Math.min(0.92, 1 - sweetSpotThresholdSec / duration));
  drawRhythmicBeatHeader(
    ctx,
    w,
    spriteCenterX,
    hudBottomY,
    refScale,
    enemy,
    isHeavy,
    isFeinting,
    isSweetSpot,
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
 * Stateless, zero-allocation strike-apex parry starburst / early-block steel glint
 * rendered directly at `(flare.x, flare.y)` on Defend impact!
 */
export function drawApexParryFlare(
  ctx: CanvasRenderingContext2D,
  viewportH: number,
  flare: ApexParryFlareState,
  reducedMotion: boolean,
): void {
  if (!flare.active || flare.duration <= 0) return;
  const t = Math.min(1, Math.max(0, flare.elapsed / flare.duration));
  if (t >= 1) return;

  const refScale = getRefScale(viewportH);
  const fade = 1 - t;
  const easeOut = 1 - (1 - t) * (1 - t);
  const cx = flare.x;
  const cy = flare.y;

  ctx.save();
  ctx.translate(cx, cy);

  if (flare.perfect) {
    // Blazing Shining-Gold + Pure-White 4-Point Blade-Clash Starburst & Expanding Diamond Ring
    const ringR = (12 + (reducedMotion ? 10 : easeOut * 34)) * refScale;
    const spikeLen = (18 + (reducedMotion ? 4 : easeOut * 24)) * refScale * (0.45 + fade * 0.55);
    const diagLen = spikeLen * 0.58;

    ctx.globalAlpha = fade * 0.92;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 4.5 * refScale;
    traceDiamondPath(ctx, 0, 0, ringR);
    ctx.stroke();

    ctx.strokeStyle = flare.heavy ? CRIMSON_LIGHT : GOLD_GLEAM;
    ctx.lineWidth = 2.4 * refScale;
    traceDiamondPath(ctx, 0, 0, ringR);
    ctx.stroke();

    // Diagonal golden sub-rays
    ctx.lineCap = 'round';
    ctx.strokeStyle = GOLD_CORE;
    ctx.lineWidth = 2.6 * refScale;
    ctx.beginPath();
    ctx.moveTo(-diagLen, -diagLen);
    ctx.lineTo(diagLen, diagLen);
    ctx.moveTo(diagLen, -diagLen);
    ctx.lineTo(-diagLen, diagLen);
    ctx.stroke();

    // Primary 4-point white-gold clash cross
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 5.4 * refScale;
    ctx.beginPath();
    ctx.moveTo(0, -spikeLen);
    ctx.lineTo(0, spikeLen);
    ctx.moveTo(-spikeLen, 0);
    ctx.lineTo(spikeLen, 0);
    ctx.stroke();

    ctx.strokeStyle = GOLD_GLEAM;
    ctx.lineWidth = 3.4 * refScale;
    ctx.beginPath();
    ctx.moveTo(0, -spikeLen);
    ctx.lineTo(0, spikeLen);
    ctx.moveTo(-spikeLen, 0);
    ctx.lineTo(spikeLen, 0);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8 * refScale;
    ctx.beginPath();
    ctx.moveTo(0, -spikeLen * 0.82);
    ctx.lineTo(0, spikeLen * 0.82);
    ctx.moveTo(-spikeLen * 0.82, 0);
    ctx.lineTo(spikeLen * 0.82, 0);
    ctx.stroke();
  } else {
    // Early Block: compact muted-steel deflection spark at the strike apex
    const ringR = (9 + (reducedMotion ? 4 : easeOut * 14)) * refScale;
    const crossLen = (10 + (reducedMotion ? 2 : easeOut * 8)) * refScale * fade;

    ctx.globalAlpha = fade * 0.8;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 3.6 * refScale;
    traceDiamondPath(ctx, 0, 0, ringR);
    ctx.stroke();

    ctx.strokeStyle = flare.heavy ? CRIMSON_LIGHT : '#cbd5e1';
    ctx.lineWidth = 1.8 * refScale;
    traceDiamondPath(ctx, 0, 0, ringR);
    ctx.stroke();

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.0 * refScale;
    ctx.beginPath();
    ctx.moveTo(-crossLen, -crossLen);
    ctx.lineTo(crossLen, crossLen);
    ctx.moveTo(crossLen, -crossLen);
    ctx.lineTo(-crossLen, crossLen);
    ctx.stroke();
  }

  ctx.restore();
}

function drawHighContrastCrest(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  targetR: number,
  reticleScale: number,
  isFeinting: boolean,
  isSweetSpot: boolean,
  isHeavy: boolean,
): void {
  const markerY = cy - targetR - 11.5 * reticleScale;
  const r = 5.0 * reticleScale;

  ctx.save();
  ctx.translate(cx, markerY);

  if (isFeinting) {
    ctx.fillStyle = AMBER_LIGHT;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 2.2 * reticleScale;
    ctx.strokeRect(-r, -r * 0.45, r * 2, r * 0.9);
    ctx.fillRect(-r, -r * 0.45, r * 2, r * 0.9);
  } else if (isSweetSpot) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 2.6 * reticleScale;
    traceDiamondPath(ctx, 0, 0, r * 1.15);
    ctx.stroke();
    ctx.fill();
  } else {
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.lineWidth = 3.2 * reticleScale;
    traceDiamondPath(ctx, 0, 0, r);
    ctx.stroke();
    ctx.strokeStyle = isHeavy ? CRIMSON_LIGHT : GOLD_GLEAM;
    ctx.lineWidth = 1.8 * reticleScale;
    traceDiamondPath(ctx, 0, 0, r);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders the rhythmic secondary Fill-to-Gold-Zone Beat Bar directly below the Enemy HP bar:
 * - State copy: INCOMING (or HEAVY • INCOMING / SHOT • INCOMING) -> WAIT... -> blazing DEFEND!
 * - Linked diamond combo pips (◆ ◇) on 2-hit combos
 * - Linear progress bar driving right into a pre-shaded Shining-Gold Sweet-Spot Zone
 */
function drawRhythmicBeatHeader(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  centerX: number,
  hudBottomY: number,
  refScale: number,
  enemy: ActiveEnemy,
  isHeavy: boolean,
  isFeinting: boolean,
  isSweetSpot: boolean,
  totalProgress: number,
  windowThresholdFrac: number,
  highContrast: boolean,
): void {
  const isCombo = !enemy.isFiringApproachShot && (enemy.comboStep === 1 || enemy.comboStep === 2);
  const isApproachShot = enemy.isFiringApproachShot;

  let actionLabel: string;
  if (isFeinting) {
    actionLabel = highContrast ? '═ WAIT...' : 'WAIT...';
  } else if (isSweetSpot) {
    actionLabel = highContrast ? '◆ DEFEND!' : 'DEFEND!';
  } else if (isApproachShot) {
    actionLabel = 'SHOT • INCOMING';
  } else if (isHeavy) {
    actionLabel = 'HEAVY • INCOMING';
  } else {
    actionLabel = 'INCOMING';
  }

  const comboExtraW = isCombo ? 38 * refScale : 0;
  const baseW = isApproachShot || (isHeavy && !isSweetSpot && !isFeinting) ? 136 : 108;
  const pillW = Math.min(viewportW - 24, baseW * refScale + comboExtraW);
  const pillH = 25 * refScale;
  const clampedX = Math.max(pillW * 0.5 + 10, Math.min(viewportW - pillW * 0.5 - 10, centerX));
  const pillCenterY = Math.max(62 * refScale, hudBottomY + pillH * 0.5 + 3 * refScale);

  ctx.save();
  ctx.translate(clampedX, pillCenterY);

  // Solid obsidian outer backing frame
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

  const litGoldBanner = isSweetSpot && !highContrast;
  ctx.fillStyle = highContrast
    ? OBSIDIAN_BACKING
    : isFeinting
      ? 'rgba(113, 52, 10, 0.95)'
      : litGoldBanner
        ? '#f5c84c'
        : isHeavy
          ? 'rgba(54, 10, 24, 0.95)'
          : 'rgba(24, 16, 40, 0.95)';
  ctx.strokeStyle = isFeinting
    ? AMBER_FEINT
    : isSweetSpot
      ? '#ffffff'
      : isHeavy
        ? CRIMSON_HEAVY
        : GOLD_CORE;
  ctx.lineWidth = (highContrast ? 2.8 : isSweetSpot ? 2.4 : 1.7) * refScale;
  ctx.beginPath();
  ctx.roundRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH, 6 * refScale);
  ctx.fill();
  ctx.stroke();

  // Action copy above the embedded fill-to-gold-zone beat bar
  const textOffsetX = isCombo ? -14 * refScale : 0;
  const textOffsetY = -2.2 * refScale;
  ctx.font = `900 ${Math.round((isSweetSpot ? 11.5 : 10.2) * refScale)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (litGoldBanner) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText(actionLabel, textOffsetX, textOffsetY + 0.9 * refScale);
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(actionLabel, textOffsetX, textOffsetY);
  } else {
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(actionLabel, textOffsetX + 1.0 * refScale, textOffsetY + 1.0 * refScale);
    ctx.fillStyle = isFeinting
      ? AMBER_LIGHT
      : isSweetSpot
        ? '#ffffff'
        : isHeavy
          ? '#ffe4e6'
          : GOLD_GLEAM;
    ctx.fillText(actionLabel, textOffsetX, textOffsetY);
  }

  // Linked diamond combo pips (◆ — ◇) on 2-hit combos
  if (isCombo) {
    const pip1X = pillW * 0.5 - 22 * refScale;
    const pip2X = pillW * 0.5 - 10 * refScale;
    const pipR = 3.2 * refScale;

    ctx.strokeStyle = litGoldBanner ? OBSIDIAN_BACKING : '#c084fc';
    ctx.lineWidth = 1.4 * refScale;
    ctx.beginPath();
    ctx.moveTo(pip1X + pipR, textOffsetY);
    ctx.lineTo(pip2X - pipR, textOffsetY);
    ctx.stroke();

    ctx.fillStyle = litGoldBanner ? OBSIDIAN_BACKING : GOLD_GLEAM;
    ctx.strokeStyle = litGoldBanner ? '#ffffff' : OBSIDIAN_BACKING;
    ctx.lineWidth = 1.1 * refScale;
    traceDiamondPath(ctx, pip1X, textOffsetY, pipR);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle =
      enemy.comboStep === 2
        ? litGoldBanner
          ? OBSIDIAN_BACKING
          : GOLD_GLEAM
        : 'rgba(17, 11, 28, 0.95)';
    ctx.strokeStyle =
      enemy.comboStep === 2
        ? litGoldBanner
          ? '#ffffff'
          : OBSIDIAN_BACKING
        : '#e879f9';
    ctx.lineWidth = 1.2 * refScale;
    traceDiamondPath(ctx, pip2X, textOffsetY, pipR);
    ctx.fill();
    ctx.stroke();
  }

  // Embedded 3.4px Fill-to-Gold-Zone Rhythmic Beat Bar
  const barInsetX = 6 * refScale;
  const barW = pillW - barInsetX * 2;
  const barH = Math.max(2.6, 3.4 * refScale);
  const barLeft = -pillW * 0.5 + barInsetX;
  const barTop = pillH * 0.5 - barH - 2.2 * refScale;
  const goldZoneX = barLeft + barW * windowThresholdFrac;
  const goldZoneW = Math.max(2, barLeft + barW - goldZoneX);

  // Dark obsidian track
  ctx.fillStyle = 'rgba(8, 5, 14, 0.9)';
  ctx.fillRect(barLeft, barTop, barW, barH);

  // Pre-shaded 0.28s Shining-Gold Sweet-Spot Target Zone on the right end
  ctx.fillStyle = isSweetSpot ? '#ffffff' : 'rgba(245, 200, 76, 0.36)';
  ctx.fillRect(goldZoneX, barTop, goldZoneW, barH);

  // Linear beat fill sweeping left -> right into the gold zone
  ctx.fillStyle = isFeinting
    ? AMBER_FEINT
    : isSweetSpot
      ? '#ffffff'
      : isHeavy
        ? CRIMSON_HEAVY
        : GOLD_CORE;
  ctx.fillRect(barLeft, barTop, barW * totalProgress, barH);

  // Crisp bright threshold gate tick marking exact start of the Perfect Defend zone
  ctx.fillStyle = litGoldBanner ? OBSIDIAN_BACKING : '#ffffff';
  ctx.fillRect(
    goldZoneX - 0.85 * refScale,
    barTop - 1.4 * refScale,
    1.7 * refScale,
    barH + 2.8 * refScale,
  );

  ctx.restore();

  // Move-name caption cleanly below the header pill
  const moveName = enemy.activeMove?.name;
  if (moveName) {
    const moveLabel = moveName.toUpperCase();
    const moveY = pillCenterY + pillH * 0.5 + 8.8 * refScale;
    ctx.font = `800 ${Math.round(9.0 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.fillStyle = OBSIDIAN_BACKING;
    ctx.fillText(moveLabel, clampedX + 1.0 * refScale, moveY + 1.0 * refScale);
    ctx.lineWidth = 3.2 * refScale;
    ctx.strokeStyle = OBSIDIAN_BACKING;
    ctx.strokeText(moveLabel, clampedX, moveY);
    ctx.fillStyle = isFeinting ? AMBER_LIGHT : isSweetSpot ? GOLD_GLEAM : '#e2e8f0';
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

  ctx.fillStyle = GOLD_GLEAM;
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
  ctx.fillStyle = GOLD_GLEAM;
  ctx.fillText(tag, labelX, labelY);
  ctx.restore();
}
