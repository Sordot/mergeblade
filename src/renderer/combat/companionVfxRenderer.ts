import { COMPANION_VFX_TUNING, getRefScale } from './constants';
import {
  spawnCompanionAttackImpactSparks,
  type HitParticlePool,
} from './particles';
import type {
  CompanionCastLevel,
  CompanionCastPool,
  CompanionCastRole,
  CompanionCastSlot,
} from './types';

export const MAX_COMPANION_CASTS = COMPANION_VFX_TUNING.maxCasts;

export interface CompanionLaunchOrigin {
  x: number;
  y: number;
}

const ORIGIN_SCRATCH: CompanionLaunchOrigin = { x: 0, y: 0 };
const CURVE_PT_A = { x: 0, y: 0 };
const CURVE_PT_B = { x: 0, y: 0 };
const HEAL_MOTE_X_OFFSETS: readonly number[] = [-0.88, 0.88, -0.36, 0.36, -1.24, 1.24];
const HEAL_MOTE_PHASE_OFFSETS: readonly number[] = [0.0, 0.1, 0.18, 0.24, 0.06, 0.15];

function clampLevel(level: number): CompanionCastLevel {
  if (level >= 3) return 3;
  if (level === 2) return 2;
  return 1;
}

/**
 * Deterministically computes a companion slot's bottom-cradle launch origin from
 * viewport dimensions and `(slotIndex, slotCount)` with zero DOM queries.
 */
export function resolveCompanionLaunchOrigin(
  width: number,
  height: number,
  slotIndex: number,
  slotCount: number,
  out: CompanionLaunchOrigin = ORIGIN_SCRATCH,
): CompanionLaunchOrigin {
  const safeCount = Math.max(1, Math.min(3, Math.floor(slotCount)));
  const safeIndex = Math.max(0, Math.min(safeCount - 1, Math.floor(slotIndex)));
  const pitch = Math.min(
    COMPANION_VFX_TUNING.maxSlotPitchPx,
    width * COMPANION_VFX_TUNING.slotPitchWidthFrac,
  );
  out.x = width * 0.5 + (safeIndex - (safeCount - 1) * 0.5) * pitch;
  out.y = height * COMPANION_VFX_TUNING.launchYFrac;
  return out;
}

export function createCompanionCastPool(): CompanionCastPool {
  const slots: CompanionCastSlot[] = new Array<CompanionCastSlot>(MAX_COMPANION_CASTS);
  for (let i = 0; i < MAX_COMPANION_CASTS; i++) {
    slots[i] = {
      active: false,
      role: 'attack',
      level: 1,
      slotIndex: 0,
      slotCount: 1,
      elapsedSec: 0,
      durationSec: COMPANION_VFX_TUNING.attackDurationSec,
      startX: 0,
      startY: 0,
      targetX: 0,
      targetY: 0,
      impactSpawned: false,
    };
  }
  return {
    slots,
    overwriteCursor: 0,
  };
}

export function resetCompanionCastPool(pool: CompanionCastPool): void {
  for (let i = 0; i < pool.slots.length; i++) {
    pool.slots[i].active = false;
    pool.slots[i].elapsedSec = 0;
    pool.slots[i].impactSpawned = false;
  }
  pool.overwriteCursor = 0;
}

export interface SpawnCompanionCastParams {
  role: CompanionCastRole;
  level: number;
  slotIndex: number;
  slotCount: number;
  viewportW: number;
  viewportH: number;
  targetX?: number;
  targetY?: number;
  reducedMotion: boolean;
}

/**
 * Allocates or recycles one slot from the fixed 6-cast ring buffer in-place
 * (zero heap allocations).
 */
export function spawnCompanionCast(
  pool: CompanionCastPool,
  params: SpawnCompanionCastParams,
): CompanionCastSlot {
  let chosen: CompanionCastSlot | null = null;
  for (let i = 0; i < pool.slots.length; i++) {
    if (!pool.slots[i].active) {
      chosen = pool.slots[i];
      break;
    }
  }
  if (!chosen) {
    chosen = pool.slots[pool.overwriteCursor % pool.slots.length];
    pool.overwriteCursor = (pool.overwriteCursor + 1) % pool.slots.length;
  }

  const origin = resolveCompanionLaunchOrigin(
    params.viewportW,
    params.viewportH,
    params.slotIndex,
    params.slotCount,
  );
  const level = clampLevel(params.level);
  const durationSec =
    params.role === 'attack'
      ? params.reducedMotion
        ? COMPANION_VFX_TUNING.attackReducedDurationSec
        : COMPANION_VFX_TUNING.attackDurationSec
      : params.role === 'defend'
        ? params.reducedMotion
          ? COMPANION_VFX_TUNING.defendReducedDurationSec
          : COMPANION_VFX_TUNING.defendDurationSec
        : params.reducedMotion
          ? COMPANION_VFX_TUNING.healReducedDurationSec
          : COMPANION_VFX_TUNING.healDurationSec;

  chosen.active = true;
  chosen.role = params.role;
  chosen.level = level;
  chosen.slotIndex = Math.max(0, Math.min(2, Math.floor(params.slotIndex)));
  chosen.slotCount = Math.max(1, Math.min(3, Math.floor(params.slotCount)));
  chosen.elapsedSec = 0;
  chosen.durationSec = durationSec;
  chosen.startX = origin.x;
  chosen.startY = origin.y;
  chosen.targetX = params.targetX ?? params.viewportW * 0.5;
  chosen.targetY = params.targetY ?? params.viewportH * 0.46;
  chosen.impactSpawned = params.role !== 'attack';

  return chosen;
}

/**
 * Advances all active companion casts in-place, firing Attack impact sparks
 * into `particles` exactly once when each bolt reaches `t >= 0.66`.
 */
export function advanceCompanionCasts(
  pool: CompanionCastPool,
  dt: number,
  particles: HitParticlePool | null,
  viewportW: number,
  viewportH: number,
  reducedMotion: boolean,
): void {
  if (dt <= 0) return;
  const laneSpan = Math.max(1, Math.min(viewportW, viewportH * 0.72));
  const safeH = Math.max(1, viewportH);

  for (let i = 0; i < pool.slots.length; i++) {
    const slot = pool.slots[i];
    if (!slot.active) continue;

    slot.elapsedSec += dt;
    if (
      slot.role === 'attack' &&
      !slot.impactSpawned &&
      (reducedMotion ||
        slot.elapsedSec / Math.max(0.01, slot.durationSec) >=
          COMPANION_VFX_TUNING.attackImpactSplitRatio)
    ) {
      slot.impactSpawned = true;
      if (particles && !reducedMotion) {
        const xNorm = 0.5 + (slot.targetX - viewportW * 0.5) / laneSpan;
        const yNorm = Math.max(0.15, Math.min(0.85, slot.targetY / safeH));
        spawnCompanionAttackImpactSparks(particles, xNorm, yNorm, slot.level);
      }
    }

    if (slot.elapsedSec >= slot.durationSec) {
      slot.active = false;
      slot.elapsedSec = 0;
    }
  }
}

function sampleQuadraticBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  u: number,
  out: { x: number; y: number },
): void {
  const inv = 1 - u;
  out.x = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
  out.y = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - ry);
  ctx.lineTo(x + rx, y);
  ctx.lineTo(x, y + ry);
  ctx.lineTo(x - rx, y);
  ctx.closePath();
}

function drawPlusRune(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  arm: number,
  thick: number,
): void {
  const halfT = thick * 0.5;
  ctx.beginPath();
  ctx.moveTo(x - halfT, y - arm);
  ctx.lineTo(x + halfT, y - arm);
  ctx.lineTo(x + halfT, y - halfT);
  ctx.lineTo(x + arm, y - halfT);
  ctx.lineTo(x + arm, y + halfT);
  ctx.lineTo(x + halfT, y + halfT);
  ctx.lineTo(x + halfT, y + arm);
  ctx.lineTo(x - halfT, y + arm);
  ctx.lineTo(x - halfT, y + halfT);
  ctx.lineTo(x - arm, y + halfT);
  ctx.lineTo(x - arm, y - halfT);
  ctx.lineTo(x - halfT, y - halfT);
  ctx.closePath();
}

/**
 * Renders all active companion battlefield casts strictly BEFORE `drawTelegraphOverlay`
 * (zero shadow-blur, zero `createLinearGradient` / `createRadialGradient`, zero allocations).
 */
export function drawCompanionCasts(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pool: CompanionCastPool,
  reducedMotion: boolean,
): void {
  const refScale = getRefScale(height);

  for (let i = 0; i < pool.slots.length; i++) {
    const slot = pool.slots[i];
    if (!slot.active || slot.durationSec <= 0) continue;

    const progress = Math.min(1, Math.max(0, slot.elapsedSec / slot.durationSec));
    if (slot.role === 'attack') {
      drawAttackCompanionCast(ctx, slot, progress, refScale, reducedMotion);
    } else if (slot.role === 'defend') {
      drawDefendCompanionCast(ctx, width, height, slot, progress, refScale, reducedMotion);
    } else {
      drawHealCompanionCast(ctx, width, height, slot, progress, refScale, reducedMotion);
    }
  }
}

function drawAttackCompanionCast(
  ctx: CanvasRenderingContext2D,
  slot: CompanionCastSlot,
  progress: number,
  refScale: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'miter';

  if (reducedMotion) {
    // Calm stationary cradle launch glint + crimson-gold enemy torso impact diamond
    const alpha = Math.max(0, 1 - progress);
    ctx.globalAlpha = alpha;
    const lr = (5.5 + slot.level * 1.1) * refScale;
    drawDiamond(ctx, slot.startX, slot.startY, lr, lr * 1.25);
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(2, 2.8 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#fb7185';
    ctx.fill();

    const tr = (8.5 + slot.level * 1.8) * refScale;
    drawDiamond(ctx, slot.targetX, slot.targetY, tr, tr);
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(2.2, 3.2 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#fb7185';
    ctx.fill();
    drawDiamond(ctx, slot.targetX, slot.targetY, tr * 0.48, tr * 0.48);
    ctx.fillStyle = '#ffe793';
    ctx.fill();
    ctx.restore();
    return;
  }

  const split = COMPANION_VFX_TUNING.attackImpactSplitRatio;
  // Launch cradle flash during initial 90ms
  if (progress < 0.32) {
    const launchFade = 1 - progress / 0.32;
    const lr = (5 + launchFade * 4.5) * refScale;
    ctx.globalAlpha = launchFade * 0.9;
    drawDiamond(ctx, slot.startX, slot.startY, lr, lr * 0.68);
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(1.8, 2.6 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#ffe793';
    ctx.fill();
  }

  // Arcing crimson-gold lance flight (twin mirrored converging bolts at ★★★ Lv.3 MAX)
  if (progress < split + 0.08) {
    const flightT = Math.min(1, progress / split);
    const boltCount = slot.level >= 3 ? 2 : 1;
    const baseSideDir =
      slot.slotIndex === 0 ? -1 : slot.slotIndex === 2 ? 1 : -0.65;

    for (let b = 0; b < boltCount; b++) {
      const arcDir = boltCount === 2 ? (b === 0 ? -1 : 1) : baseSideDir;
      const bowPx = (boltCount === 2 ? 54 : 36) * refScale * arcDir;
      const ctrlX = (slot.startX + slot.targetX) * 0.5 + bowPx;
      const ctrlY = slot.startY + (slot.targetY - slot.startY) * 0.44;

      const tailU = Math.max(0, flightT - (slot.level >= 2 ? 0.26 : 0.21));
      sampleQuadraticBezier(
        slot.startX,
        slot.startY,
        ctrlX,
        ctrlY,
        slot.targetX,
        slot.targetY,
        tailU,
        CURVE_PT_A,
      );
      sampleQuadraticBezier(
        slot.startX,
        slot.startY,
        ctrlX,
        ctrlY,
        slot.targetX,
        slot.targetY,
        flightT,
        CURVE_PT_B,
      );

      const headAlpha = progress > split ? Math.max(0, 1 - (progress - split) / 0.08) : 1;
      ctx.globalAlpha = headAlpha;

      // Tapered geometric wake
      ctx.beginPath();
      ctx.moveTo(CURVE_PT_A.x, CURVE_PT_A.y);
      ctx.lineTo(CURVE_PT_B.x, CURVE_PT_B.y);
      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = (slot.level >= 2 ? 6.4 : 5.2) * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = (slot.level >= 2 ? 3.5 : 2.6) * refScale;
      ctx.stroke();

      if (slot.level >= 2) {
        ctx.strokeStyle = '#ffe793';
        ctx.lineWidth = 1.4 * refScale;
        ctx.stroke();
      }

      // Oriented geometric lance head
      const dx = CURVE_PT_B.x - CURVE_PT_A.x;
      const dy = CURVE_PT_B.y - CURVE_PT_A.y;
      const angle = Math.atan2(dy || -1, dx || 0);
      const headLen = (slot.level >= 2 ? 12.5 : 10.5) * refScale;
      const headHalfW = (slot.level >= 2 ? 4.8 : 3.9) * refScale;

      ctx.save();
      ctx.translate(CURVE_PT_B.x, CURVE_PT_B.y);
      ctx.rotate(angle);

      ctx.beginPath();
      ctx.moveTo(headLen * 0.62, 0);
      ctx.lineTo(-headLen * 0.38, -headHalfW);
      ctx.lineTo(-headLen * 0.16, 0);
      ctx.lineTo(-headLen * 0.38, headHalfW);
      ctx.closePath();

      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = Math.max(1.8, 2.5 * refScale);
      ctx.stroke();
      ctx.fillStyle = '#fb7185';
      ctx.fill();

      // Hot tip & Lv.2+ gold collar
      ctx.beginPath();
      ctx.moveTo(headLen * 0.56, 0);
      ctx.lineTo(-headLen * 0.1, -headHalfW * 0.48);
      ctx.lineTo(-headLen * 0.1, headHalfW * 0.48);
      ctx.closePath();
      ctx.fillStyle = slot.level >= 2 ? '#ffe793' : '#fff1f2';
      ctx.fill();
      ctx.restore();
    }
  }

  // Impact obsidian-framed crimson-gold X-star burst (t >= 0.66)
  if (progress >= split) {
    const impT = Math.min(1, (progress - split) / Math.max(0.01, 1 - split));
    const impAlpha = Math.max(0, 1 - impT);
    const armLen = (11 + slot.level * 3.2 + impT * 9) * refScale;
    ctx.globalAlpha = impAlpha;

    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? '#08050e' : '#fb7185';
      ctx.lineWidth = (pass === 0 ? 5.2 : 2.6) * refScale;
      ctx.beginPath();
      ctx.moveTo(slot.targetX - armLen, slot.targetY - armLen * 0.78);
      ctx.lineTo(slot.targetX + armLen, slot.targetY + armLen * 0.78);
      ctx.moveTo(slot.targetX + armLen, slot.targetY - armLen * 0.78);
      ctx.lineTo(slot.targetX - armLen, slot.targetY + armLen * 0.78);
      ctx.stroke();
    }

    drawDiamond(ctx, slot.targetX, slot.targetY, 5.2 * refScale, 5.2 * refScale);
    ctx.fillStyle = '#ffe793';
    ctx.fill();
  }

  ctx.restore();
}

function drawDefendCompanionCast(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  slot: CompanionCastSlot,
  progress: number,
  refScale: number,
  reducedMotion: boolean,
): void {
  const minSafeY = height * COMPANION_VFX_TUNING.defendMinYFrac;
  const ease = reducedMotion ? 0.45 : 1 - Math.pow(1 - progress, 3);
  const fade = progress < 0.22 ? progress / 0.22 : Math.max(0, 1 - (progress - 0.22) / 0.78);
  if (fade <= 0.01) return;

  const cx = Math.max(54 * refScale, Math.min(width - 54 * refScale, slot.startX));
  const rawApexY = slot.startY - (20 + ease * 38) * refScale;
  const apexY = Math.max(minSafeY + 6 * refScale, rawApexY);
  const halfSpan = (38 + (slot.level - 1) * 12 + (reducedMotion ? 6 : ease * 16)) * refScale;
  const shoulderY = Math.max(minSafeY + 14 * refScale, apexY + 11 * refScale);
  const footY = Math.max(minSafeY + 28 * refScale, shoulderY + 16 * refScale);

  ctx.save();
  ctx.globalAlpha = fade * 0.94;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'miter';

  // Primary 5-vertex hexagonal electric-cyan ward arch (#08050e keylined)
  ctx.beginPath();
  ctx.moveTo(cx - halfSpan, footY);
  ctx.lineTo(cx - halfSpan * 0.72, shoulderY);
  ctx.lineTo(cx, apexY);
  ctx.lineTo(cx + halfSpan * 0.72, shoulderY);
  ctx.lineTo(cx + halfSpan, footY);

  ctx.strokeStyle = '#08050e';
  ctx.lineWidth = Math.max(3.6, 5.4 * refScale);
  ctx.stroke();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(2, 2.8 * refScale);
  ctx.stroke();

  // ★★★ Lv.3 MAX inner concentric gold ward arch
  if (slot.level >= 3) {
    const innerSpan = halfSpan * 0.78;
    const innerApexY = Math.max(minSafeY + 13 * refScale, apexY + 7 * refScale);
    const innerShoulderY = Math.max(minSafeY + 20 * refScale, shoulderY + 6 * refScale);
    const innerFootY = Math.max(minSafeY + 31 * refScale, footY + 3 * refScale);

    ctx.beginPath();
    ctx.moveTo(cx - innerSpan, innerFootY);
    ctx.lineTo(cx - innerSpan * 0.72, innerShoulderY);
    ctx.lineTo(cx, innerApexY);
    ctx.lineTo(cx + innerSpan * 0.72, innerShoulderY);
    ctx.lineTo(cx + innerSpan, innerFootY);

    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(2.4, 3.6 * refScale);
    ctx.stroke();
    ctx.strokeStyle = '#ffe793';
    ctx.lineWidth = Math.max(1.2, 1.7 * refScale);
    ctx.stroke();
  }

  // ★★ Lv.2+ gold side-chevron ticks on left & right ward shoulders
  if (slot.level >= 2) {
    const tickSpan = 6.5 * refScale;
    for (let side = -1; side <= 1; side += 2) {
      const sx = cx + side * halfSpan * 0.74;
      ctx.beginPath();
      ctx.moveTo(sx - side * tickSpan * 0.3, shoulderY - tickSpan * 0.55);
      ctx.lineTo(sx + side * tickSpan * 0.65, shoulderY);
      ctx.lineTo(sx - side * tickSpan * 0.3, shoulderY + tickSpan * 0.55);
      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = Math.max(2.2, 3.2 * refScale);
      ctx.stroke();
      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = Math.max(1.2, 1.6 * refScale);
      ctx.stroke();
    }
  }

  // Apex shield chevron / ★★★ diamond crest (clamped >= minSafeY)
  const crestR = (slot.level >= 3 ? 6.2 : 4.6) * refScale;
  const crestY = Math.max(minSafeY + crestR + 2, apexY);
  drawDiamond(ctx, cx, crestY, crestR, crestR);
  ctx.strokeStyle = '#08050e';
  ctx.lineWidth = Math.max(1.8, 2.5 * refScale);
  ctx.stroke();
  ctx.fillStyle = slot.level >= 3 ? '#ffe793' : '#e0f2fe';
  ctx.fill();

  ctx.restore();
}

function drawHealCompanionCast(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  slot: CompanionCastSlot,
  progress: number,
  refScale: number,
  reducedMotion: boolean,
): void {
  const minSafeY = height * COMPANION_VFX_TUNING.healMinYFrac;
  const cx = Math.max(46 * refScale, Math.min(width - 46 * refScale, slot.startX));
  const rimY = Math.max(minSafeY + 24 * refScale, Math.min(height - 10, slot.startY + 3 * refScale));

  ctx.save();

  // 1. Subtle 240ms emerald-gold console rim-gleam bar hugging the bottom cradle edge
  if (progress < 0.62) {
    const rimAlpha = (1 - progress / 0.62) * 0.85;
    const rimHalfW = (34 + (slot.level - 1) * 14) * refScale;
    const rimH = Math.max(2.5, 3.4 * refScale);
    ctx.globalAlpha = rimAlpha;
    ctx.fillStyle = '#08050e';
    ctx.fillRect(cx - rimHalfW - 1.5, rimY - 1.5, rimHalfW * 2 + 3, rimH + 3);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(cx - rimHalfW, rimY, rimHalfW * 2, rimH);
    ctx.fillStyle = slot.level >= 2 ? '#ffe793' : '#a7f3d0';
    ctx.fillRect(cx - rimHalfW * 0.52, rimY + 0.5, rimHalfW * 1.04, Math.max(1, rimH * 0.45));
  }

  if (reducedMotion) {
    // Calm static emerald-gold cross emblems along the bottom cradle rim (zero float drift)
    const fade = Math.max(0, 1 - progress);
    ctx.globalAlpha = fade * 0.92;
    const emblemCount = slot.level >= 3 ? 3 : 2;
    const baseEmblemY = Math.max(minSafeY + 12 * refScale, slot.startY - 18 * refScale);
    for (let e = 0; e < emblemCount; e++) {
      const offset = (e - (emblemCount - 1) * 0.5) * 24 * refScale;
      const arm = (e === 1 && emblemCount === 3 ? 5.8 : 4.8) * refScale;
      drawPlusRune(ctx, cx + offset, baseEmblemY, arm, arm * 0.66);
      ctx.strokeStyle = '#08050e';
      ctx.lineWidth = Math.max(1.8, 2.4 * refScale);
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.fill();
      ctx.fillStyle = '#ffe793';
      ctx.fillRect(cx + offset - 1.2 * refScale, baseEmblemY - 1.2 * refScale, 2.4 * refScale, 2.4 * refScale);
    }
    ctx.restore();
    return;
  }

  // 2. Launch blossom (upgraded to golden-emerald crown cross bloom at ★★★ Lv.3 MAX)
  if (progress < 0.48) {
    const bloomT = progress / 0.48;
    const bloomAlpha = (1 - bloomT) * 0.9;
    const bloomY = Math.max(minSafeY + 14 * refScale, slot.startY - 6 * refScale);
    const bloomR = (6 + bloomT * (slot.level >= 3 ? 11 : 7)) * refScale;
    ctx.globalAlpha = bloomAlpha;
    if (slot.level >= 3) {
      drawPlusRune(ctx, cx, bloomY, bloomR, bloomR * 0.52);
    } else {
      drawDiamond(ctx, cx, bloomY, bloomR, bloomR * 0.72);
    }
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(1.8, 2.6 * refScale);
    ctx.stroke();
    ctx.fillStyle = slot.level >= 3 ? '#ffe793' : '#34d399';
    ctx.fill();
  }

  // 3. 4-6 geometric obsidian-keylined emerald plus/diamond rune motes rising in lower foreground
  const moteCount = slot.level >= 3 ? 6 : slot.level === 2 ? 5 : 4;
  const maxRisePx = Math.max(16 * refScale, slot.startY - (minSafeY + 10 * refScale));
  const targetRisePx = Math.min(maxRisePx, (68 + slot.level * 10) * refScale);

  for (let m = 0; m < moteCount; m++) {
    const delay = HEAL_MOTE_PHASE_OFFSETS[m];
    if (progress <= delay) continue;
    const localT = Math.min(1, (progress - delay) / Math.max(0.1, 1 - delay));
    const easeOut = 1 - Math.pow(1 - localT, 2.4);
    const moteAlpha = localT < 0.2 ? localT / 0.2 : Math.max(0, 1 - (localT - 0.2) / 0.8);
    if (moteAlpha <= 0.02) continue;

    const lateralSpread = HEAL_MOTE_X_OFFSETS[m] * (26 + easeOut * 16) * refScale;
    const mx = Math.max(14, Math.min(width - 14, cx + lateralSpread));
    const my = Math.max(minSafeY + 8 * refScale, slot.startY - 6 * refScale - easeOut * targetRisePx);
    const arm = (m % 2 === 0 ? 5.0 : 4.2) * refScale;

    ctx.globalAlpha = moteAlpha * 0.95;
    if (slot.level >= 2 && m % 2 === 1) {
      drawDiamond(ctx, mx, my, arm, arm * 1.15);
    } else {
      drawPlusRune(ctx, mx, my, arm, arm * 0.68);
    }
    ctx.strokeStyle = '#08050e';
    ctx.lineWidth = Math.max(1.8, 2.4 * refScale);
    ctx.stroke();
    ctx.fillStyle = '#34d399';
    ctx.fill();

    // Bright gold center gleam
    const core = Math.max(1.4, 2.1 * refScale);
    ctx.fillStyle = '#ffe793';
    ctx.fillRect(mx - core * 0.5, my - core * 0.5, core, core);
  }

  ctx.restore();
}
