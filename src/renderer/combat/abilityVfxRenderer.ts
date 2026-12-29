import type { ActiveEnemy, HeroClassId, WeaponVisualArchetype } from '../../engine';
import { getEnemyScreenAnchor, getRefScale } from './constants';
import type { RenderedEnemyBounds } from './types';

export interface FlurrySlashSlot {
  active: boolean;
  hitIndex: number;
  crit: boolean;
  elapsedSec: number;
  durationSec: number;
}

/**
 * Reusable zero-allocation state for Class Ultimates & Weapon Specials.
 */
export interface AbilityVfxState {
  ultimateKind: 'none' | HeroClassId;
  ultimateElapsedSec: number;
  ultimateDurationSec: number;
  specialArchetype: WeaponVisualArchetype | null;
  specialCrit: boolean;
  specialElapsedSec: number;
  specialDurationSec: number;
  readonly flurrySlashes: FlurrySlashSlot[];
  bleedDripAccumSec: number;
  knockdownSquashRemainingSec: number;
}

// Alternating slash angles (radians): -38°, +42°, -18°, +28°, and 0° wide horizontal finisher
const FLURRY_SLASH_ANGLES: readonly number[] = [-0.663, 0.733, -0.314, 0.489, 0.0];

// Precomputed deterministic jagged lightning spine X-offsets (zero per-frame array allocations)
const LIGHTNING_SPINE_OFFSETS: readonly number[] = [
  0, -0.052, 0.044, -0.068, 0.054, -0.036, 0.022, 0,
];

const FRACTURE_ANGLES: readonly number[] = [-2.55, -1.95, -1.18, -0.58];

export function createAbilityVfxState(): AbilityVfxState {
  const flurrySlashes: FlurrySlashSlot[] = new Array<FlurrySlashSlot>(5);
  for (let i = 0; i < 5; i++) {
    flurrySlashes[i] = {
      active: false,
      hitIndex: i,
      crit: false,
      elapsedSec: 0,
      durationSec: 0.16,
    };
  }
  return {
    ultimateKind: 'none',
    ultimateElapsedSec: 0,
    ultimateDurationSec: 0.5,
    specialArchetype: null,
    specialCrit: false,
    specialElapsedSec: 0,
    specialDurationSec: 0.3,
    flurrySlashes,
    bleedDripAccumSec: 0,
    knockdownSquashRemainingSec: 0,
  };
}

export function resetAbilityVfxState(state: AbilityVfxState): void {
  state.ultimateKind = 'none';
  state.ultimateElapsedSec = 0;
  state.specialArchetype = null;
  state.specialCrit = false;
  state.specialElapsedSec = 0;
  state.bleedDripAccumSec = 0;
  state.knockdownSquashRemainingSec = 0;
  for (let i = 0; i < state.flurrySlashes.length; i++) {
    state.flurrySlashes[i].active = false;
    state.flurrySlashes[i].elapsedSec = 0;
  }
}

export function triggerUltimateCastVfx(state: AbilityVfxState, heroClassId: HeroClassId): void {
  state.ultimateKind = heroClassId;
  state.ultimateElapsedSec = 0;
  state.ultimateDurationSec =
    heroClassId === 'vanguard' ? 0.52 : heroClassId === 'skirmisher' ? 0.54 : 0.46;
  if (heroClassId === 'vanguard') {
    state.knockdownSquashRemainingSec = 0.22;
  }
}

export function triggerFlurrySlashVfx(
  state: AbilityVfxState,
  hitIndex: number,
  crit: boolean,
): void {
  const slotIdx = Math.max(0, Math.min(state.flurrySlashes.length - 1, hitIndex % 5));
  const slot = state.flurrySlashes[slotIdx];
  slot.active = true;
  slot.hitIndex = hitIndex;
  slot.crit = crit;
  slot.elapsedSec = 0;
  slot.durationSec = hitIndex >= 4 ? 0.21 : 0.16;
}

export function triggerWeaponSpecialVfx(
  state: AbilityVfxState,
  archetype: WeaponVisualArchetype,
  crit: boolean,
): void {
  state.specialArchetype = archetype;
  state.specialCrit = crit;
  state.specialElapsedSec = 0;
  state.specialDurationSec =
    archetype === 'dagger'
      ? 0.26
      : archetype === 'warhammer' || archetype === 'greatsword'
        ? 0.34
        : 0.3;
}

/**
 * Advances active Special, Ultimate, Flurry slash, and Bleed drip timers in-place.
 * Returns `true` when an active Bleed flank drip particle should be spawned.
 */
export function updateAbilityVfxState(
  state: AbilityVfxState,
  vfxDt: number,
  hasBleedingEnemy: boolean,
  reducedMotion: boolean,
): boolean {
  if (state.ultimateKind !== 'none') {
    state.ultimateElapsedSec += vfxDt;
    if (state.ultimateElapsedSec >= state.ultimateDurationSec) {
      state.ultimateKind = 'none';
      state.ultimateElapsedSec = 0;
    }
  }

  if (state.specialArchetype !== null) {
    state.specialElapsedSec += vfxDt;
    if (state.specialElapsedSec >= state.specialDurationSec) {
      state.specialArchetype = null;
      state.specialElapsedSec = 0;
    }
  }

  if (state.knockdownSquashRemainingSec > 0) {
    state.knockdownSquashRemainingSec = Math.max(0, state.knockdownSquashRemainingSec - vfxDt);
  }

  for (let i = 0; i < state.flurrySlashes.length; i++) {
    const slash = state.flurrySlashes[i];
    if (slash.active) {
      slash.elapsedSec += vfxDt;
      if (slash.elapsedSec >= slash.durationSec) {
        slash.active = false;
      }
    }
  }

  if (!reducedMotion && hasBleedingEnemy) {
    state.bleedDripAccumSec += vfxDt;
    if (state.bleedDripAccumSec >= 0.42) {
      state.bleedDripAccumSec = 0;
      return true;
    }
  } else {
    state.bleedDripAccumSec = 0;
  }

  return false;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - outerR);
  ctx.lineTo(x + innerR, y - innerR);
  ctx.lineTo(x + outerR, y);
  ctx.lineTo(x + innerR, y + innerR);
  ctx.lineTo(x, y + outerR);
  ctx.lineTo(x - innerR, y + innerR);
  ctx.lineTo(x - outerR, y);
  ctx.lineTo(x - innerR, y - innerR);
  ctx.closePath();
}

function drawOctagonSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draws persistent Ultimate enemy status visuals (Vanguard orbiting 3-star Stun halo &
 * Runesmith crackling cyan-gold Sunder perimeter arcs) with zero shadow-blur or allocations.
 * Invoked strictly BEFORE `drawTelegraphOverlay`.
 */
export function drawEnemyUltimateDebuffVisuals(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  enemy: ActiveEnemy,
  enemyBounds: Readonly<RenderedEnemyBounds>,
  clockSec: number,
  reducedMotion: boolean,
): void {
  if (enemy.hp <= 0) return;

  const anchor = getEnemyScreenAnchor(w, h, enemy.distance);
  const scale = anchor.scale;
  const ex = enemyBounds.valid ? enemyBounds.centerX : anchor.x;
  const footY = anchor.footY;

  // 1. Vanguard Stun Halo: 3 crisp #08050e-outlined shining-gold 4-point stun stars above enemy head
  if (enemy.stunRemainingSec > 0) {
    const crownY = enemyBounds.valid
      ? Math.max(enemyBounds.hudBottomY + 12 * scale, enemyBounds.y + 10 * scale)
      : footY - 134 * scale;
    const rx = 26 * scale;
    const ry = 6.5 * scale;
    const baseSpin = reducedMotion ? 0.35 : clockSec * 4.4;

    ctx.save();
    // Subtle flattened golden orbit track
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 3.2 * scale;
    ctx.beginPath();
    ctx.ellipse(ex, crownY, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#f5c84c';
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.3 * scale;
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const ang = baseSpin + (i * Math.PI * 2) / 3;
      const sx = ex + Math.cos(ang) * rx;
      const sy = crownY + Math.sin(ang) * ry;
      const depthScale = reducedMotion ? 1.0 : 0.85 + 0.22 * (0.5 + 0.5 * Math.sin(ang));
      const starR = 6.4 * depthScale * scale;

      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = 0.92;
      drawFourPointStar(ctx, sx, sy, starR + 1.8 * scale, 2.5 * scale);
      ctx.fill();

      ctx.fillStyle = i === 0 ? '#fffbeb' : '#ffe793';
      ctx.globalAlpha = 0.98;
      drawFourPointStar(ctx, sx, sy, starR, 1.8 * scale);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Runesmith Sunder / Slow Crackle: 2–3 short cyan-gold perimeter arcs around lower silhouette
  if (enemy.sunderRemainingSec > 0) {
    const bodyMidY = footY - 46 * scale;
    const halfSpanX = (enemy.isBoss ? 54 : 42) * scale;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (reducedMotion) {
      // Calm static gold-cyan corner chevrons flanking lower silhouette
      for (let side = -1; side <= 1; side += 2) {
        const bx = ex + side * halfSpanX;
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = 0.86;
        ctx.lineWidth = 4.6 * scale;
        ctx.beginPath();
        ctx.moveTo(bx - side * 7 * scale, bodyMidY - 12 * scale);
        ctx.lineTo(bx, bodyMidY);
        ctx.lineTo(bx - side * 7 * scale, bodyMidY + 12 * scale);
        ctx.stroke();

        ctx.strokeStyle = side < 0 ? '#38bdf8' : '#ffe793';
        ctx.globalAlpha = 0.94;
        ctx.lineWidth = 2.1 * scale;
        ctx.stroke();
      }
    } else {
      const stepPhase = Math.floor(clockSec * 9);
      for (let arcIdx = 0; arcIdx < 3; arcIdx++) {
        // Intermittent crackle cadence so arcs snap crisply like live electricity
        if ((stepPhase + arcIdx) % 4 === 0) continue;
        const side = arcIdx === 0 ? -1 : arcIdx === 1 ? 1 : ((stepPhase & 1) === 0 ? -0.55 : 0.55);
        const ax = ex + side * halfSpanX;
        const ay = footY - (22 + arcIdx * 20) * scale;
        const jag = ((stepPhase + arcIdx * 3) % 2 === 0 ? 1 : -1) * 7 * scale;

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 4.8 * scale;
        ctx.beginPath();
        ctx.moveTo(ax - 5 * scale, ay - 11 * scale);
        ctx.lineTo(ax + jag, ay - 3 * scale);
        ctx.lineTo(ax - jag * 0.7, ay + 5 * scale);
        ctx.lineTo(ax + 4 * scale, ay + 12 * scale);
        ctx.stroke();

        ctx.strokeStyle = arcIdx % 2 === 0 ? '#38bdf8' : '#ffe793';
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 2.1 * scale;
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}

function drawWeaponSpecialOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  archetype: WeaponVisualArchetype,
  t: number,
  targetX: number,
  targetY: number,
  footY: number,
  refScale: number,
  reducedMotion: boolean,
): void {
  const fade = Math.max(0, 1 - t);
  if (fade <= 0.02) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (archetype) {
    case 'dagger': {
      // Rapid twin X-pattern emerald & gold cross-rend flash across target
      const spanX = Math.min(w * 0.24, 92 * refScale) * (reducedMotion ? 1 : 0.82 + t * 0.3);
      const spanY = spanX * 0.62;

      for (let diag = -1; diag <= 1; diag += 2) {
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = fade * 0.88;
        ctx.lineWidth = 10.5 * refScale;
        ctx.beginPath();
        ctx.moveTo(targetX - spanX * diag, targetY - spanY);
        ctx.lineTo(targetX + spanX * diag, targetY + spanY);
        ctx.stroke();

        ctx.strokeStyle = diag < 0 ? '#34d399' : '#f5c84c';
        ctx.globalAlpha = fade * 0.95;
        ctx.lineWidth = 4.8 * refScale;
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = fade * 0.96;
        ctx.lineWidth = 1.9 * refScale;
        ctx.stroke();
      }
      break;
    }

    case 'sword':
    case 'unarmed': {
      // Wide empowered horizontal-diagonal gold-edged crescent wave + forward star glint
      const arcR = Math.min(w * 0.32, 118 * refScale) * (reducedMotion ? 1 : 0.88 + t * 0.22);
      const startA = Math.PI * 1.06;
      const endA = Math.PI * 1.72;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.86;
      ctx.lineWidth = 14 * refScale;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 12 * refScale, arcR, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = '#f5c84c';
      ctx.globalAlpha = fade * 0.94;
      ctx.lineWidth = 7.5 * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#fffbeb';
      ctx.globalAlpha = fade * 0.98;
      ctx.lineWidth = 2.6 * refScale;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 12 * refScale, arcR + 2.5 * refScale, startA + 0.08, endA - 0.04);
      ctx.stroke();

      const starR = (18 + (1 - t) * 8) * refScale;
      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = fade * 0.85;
      drawFourPointStar(ctx, targetX, targetY, starR + 2.5 * refScale, 4.5 * refScale);
      ctx.fill();
      ctx.fillStyle = '#ffe793';
      ctx.globalAlpha = fade;
      drawFourPointStar(ctx, targetX, targetY, starR, 3 * refScale);
      ctx.fill();
      break;
    }

    case 'greatsword': {
      // Massive sweeping obsidian-and-molten-gold cleave arc with dark afterimage smear
      const arcR = Math.min(w * 0.38, 142 * refScale);
      const startA = Math.PI * 0.98;
      const endA = Math.PI * 1.84;

      if (!reducedMotion) {
        ctx.strokeStyle = '#1e1333';
        ctx.globalAlpha = fade * 0.65;
        ctx.lineWidth = 24 * refScale;
        ctx.beginPath();
        ctx.arc(targetX, targetY + 16 * refScale, arcR * 0.94, startA - 0.08, endA - 0.1);
        ctx.stroke();
      }

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = 18 * refScale;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 10 * refScale, arcR, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = '#f5c84c';
      ctx.globalAlpha = fade * 0.96;
      ctx.lineWidth = 9.5 * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#fffbeb';
      ctx.globalAlpha = fade;
      ctx.lineWidth = 3.2 * refScale;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 10 * refScale, arcR + 3.5 * refScale, startA + 0.06, endA - 0.04);
      ctx.stroke();
      break;
    }

    case 'axe': {
      // Heavy hooking downward-diagonal rend with double-edge crimson-gold bite
      const arcR = Math.min(w * 0.29, 108 * refScale);
      const startA = Math.PI * 1.02;
      const endA = Math.PI * 1.68;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.88;
      ctx.lineWidth = 16 * refScale;
      ctx.beginPath();
      ctx.arc(targetX - 8 * refScale, targetY + 16 * refScale, arcR, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = '#fb7185';
      ctx.globalAlpha = fade * 0.94;
      ctx.lineWidth = 8.5 * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#ffe793';
      ctx.globalAlpha = fade * 0.98;
      ctx.lineWidth = 3 * refScale;
      ctx.beginPath();
      ctx.arc(
        targetX - 8 * refScale,
        targetY + 16 * refScale,
        arcR - 4 * refScale,
        startA + 0.08,
        endA,
      );
      ctx.stroke();
      break;
    }

    case 'warhammer': {
      // Crushing vertical slam pillar + tight ground shock-ring + 4 gold ground fracture lines
      const topY = Math.max(h * 0.18, targetY - 135 * refScale);

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.88;
      ctx.lineWidth = 20 * refScale;
      ctx.beginPath();
      ctx.moveTo(targetX, topY);
      ctx.lineTo(targetX, footY);
      ctx.stroke();

      ctx.strokeStyle = '#f5c84c';
      ctx.globalAlpha = fade * 0.92;
      ctx.lineWidth = 10 * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#fffbeb';
      ctx.globalAlpha = fade * 0.98;
      ctx.lineWidth = 3.2 * refScale;
      ctx.stroke();

      const ringRx = (28 + (reducedMotion ? 32 : t * 76)) * refScale;
      const ringRy = ringRx * 0.3;
      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.86;
      ctx.lineWidth = 7 * refScale;
      ctx.beginPath();
      ctx.ellipse(targetX, footY + 4 * refScale, ringRx, ringRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffe793';
      ctx.globalAlpha = fade * 0.96;
      ctx.lineWidth = 3 * refScale;
      ctx.stroke();

      // 4 radiating gold ground fracture lines
      const fracLen = (24 + t * 38) * refScale;
      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = 2.4 * refScale;
      ctx.beginPath();
      for (let i = 0; i < FRACTURE_ANGLES.length; i++) {
        const a = FRACTURE_ANGLES[i];
        ctx.moveTo(targetX + Math.cos(a) * 14 * refScale, footY + 4 * refScale - Math.sin(a) * 5 * refScale);
        ctx.lineTo(
          targetX + Math.cos(a) * (14 * refScale + fracLen),
          footY + 4 * refScale - Math.sin(a) * (5 * refScale + fracLen * 0.32),
        );
      }
      ctx.stroke();
      break;
    }

    case 'arcane_staff': {
      // Tri-bolt converging geometric arcane rune barrage snapping into a diamond burst
      const convergeU = Math.min(1, t / 0.45);
      for (let b = -1; b <= 1; b++) {
        const originX = targetX + b * 86 * refScale;
        const originY = Math.min(h * 0.78, targetY + 115 * refScale);
        const headX = originX + (targetX - originX) * convergeU;
        const headY = originY + (targetY - originY) * convergeU;
        const tailU = Math.max(0, convergeU - 0.38);
        const tailX = originX + (targetX - originX) * tailU;
        const tailY = originY + (targetY - originY) * tailU;

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = fade * 0.85;
        ctx.lineWidth = 7.5 * refScale;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        ctx.strokeStyle = b === 0 ? '#ffe793' : '#c084fc';
        ctx.globalAlpha = fade * 0.95;
        ctx.lineWidth = 3.6 * refScale;
        ctx.stroke();
      }

      const burstR = (16 + t * 44) * refScale;
      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.88;
      ctx.lineWidth = 6 * refScale;
      drawFourPointStar(ctx, targetX, targetY, burstR, burstR * 0.38);
      ctx.stroke();

      ctx.strokeStyle = '#ffe793';
      ctx.globalAlpha = fade * 0.96;
      ctx.lineWidth = 2.6 * refScale;
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

/**
 * Draws active Class Ultimate & Weapon Special canvas choreography strictly BEFORE
 * `drawTelegraphOverlay` with zero shadow-blur and zero per-frame allocations.
 */
export function drawAbilityVfxOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: Readonly<AbilityVfxState>,
  enemy: ActiveEnemy | null,
  enemyBounds: Readonly<RenderedEnemyBounds>,
  reducedMotion: boolean,
): void {
  const refScale = getRefScale(h);
  const anchor = getEnemyScreenAnchor(w, h, enemy ? enemy.distance : 0);
  const targetX = enemyBounds.valid ? enemyBounds.centerX : w * 0.5;
  const targetY = enemyBounds.valid
    ? enemyBounds.y + enemyBounds.height * 0.48
    : h * 0.48;
  const footY = anchor.footY;

  // 1. Bespoke Weapon Special overlay (~260ms–340ms)
  if (state.specialArchetype !== null && state.specialDurationSec > 0) {
    const specT = Math.min(1, state.specialElapsedSec / state.specialDurationSec);
    drawWeaponSpecialOverlay(
      ctx,
      w,
      h,
      state.specialArchetype,
      specT,
      targetX,
      targetY,
      footY,
      refScale,
      reducedMotion,
    );
  }

  // 2. Signature Class Ultimate cast sequences
  if (state.ultimateKind !== 'none' && state.ultimateDurationSec > 0) {
    const ultT = Math.min(1, state.ultimateElapsedSec / state.ultimateDurationSec);
    const fade = Math.max(0, 1 - ultT);

    if (state.ultimateKind === 'vanguard') {
      // Vanguard — Bastion Knockdown: downward obsidian-gold crest smash + 2 road-perspective shockwave rings
      ctx.save();
      ctx.lineCap = 'round';

      if (ultT < 0.34) {
        const slamU = ultT / 0.34;
        const crestTopY = Math.max(h * 0.14, targetY - (140 - slamU * 45) * refScale);
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = (1 - slamU * 0.3) * 0.9;
        ctx.lineWidth = 26 * refScale;
        ctx.beginPath();
        ctx.moveTo(targetX, crestTopY);
        ctx.lineTo(targetX, footY);
        ctx.stroke();

        ctx.strokeStyle = '#f5c84c';
        ctx.lineWidth = 14 * refScale;
        ctx.stroke();

        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 4.5 * refScale;
        ctx.stroke();
      }

      // Ground impact flash + 2 expanding perspective shockwave rings
      for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
        const ringDelay = ringIdx * 0.12;
        if (ultT < ringDelay) continue;
        const ringU = Math.min(1, (ultT - ringDelay) / (1 - ringDelay));
        const ringFade = Math.max(0, 1 - ringU);
        const rx = (30 + (reducedMotion ? 52 + ringIdx * 26 : ringU * (128 - ringIdx * 24))) * refScale;
        const ry = rx * 0.28;

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = ringFade * 0.88;
        ctx.lineWidth = (9 - ringIdx * 2) * refScale;
        ctx.beginPath();
        ctx.ellipse(targetX, footY + 5 * refScale, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ringIdx === 0 ? '#ffe793' : '#f5c84c';
        ctx.globalAlpha = ringFade * 0.96;
        ctx.lineWidth = (4.2 - ringIdx) * refScale;
        ctx.stroke();
      }

      // Ground impact starburst
      if (ultT < 0.42) {
        const burstFade = 1 - ultT / 0.42;
        const starR = (26 + ultT * 24) * refScale;
        ctx.fillStyle = '#08050e';
        ctx.globalAlpha = burstFade * 0.86;
        drawFourPointStar(ctx, targetX, footY, starR + 3 * refScale, 6 * refScale);
        ctx.fill();
        ctx.fillStyle = '#fffbeb';
        ctx.globalAlpha = burstFade;
        drawFourPointStar(ctx, targetX, footY, starR, 4 * refScale);
        ctx.fill();
      }

      ctx.restore();
    } else if (state.ultimateKind === 'skirmisher') {
      // Skirmisher — Shadow Flurry: low-alpha outer-corner obsidian-violet shadow-veil (alpha <= 0.15, zero center occlusion)
      const veilAlpha = Math.sin(ultT * Math.PI) * 0.15;
      if (veilAlpha > 0.008) {
        const bandW = Math.min(w * 0.09, 36 * refScale);
        const bandH = Math.min(h * 0.06, 28 * refScale);
        ctx.save();
        ctx.fillStyle = '#2e1065';
        ctx.globalAlpha = veilAlpha;
        ctx.fillRect(0, 0, bandW * 0.6, h);
        ctx.fillRect(w - bandW * 0.6, 0, bandW * 0.6, h);
        ctx.fillRect(0, 0, w, bandH * 0.6);
        ctx.fillRect(0, h - bandH * 0.6, w, bandH * 0.6);

        ctx.fillStyle = '#7e22ce';
        ctx.globalAlpha = veilAlpha * 0.48;
        ctx.fillRect(bandW * 0.6, 0, bandW * 0.4, h);
        ctx.fillRect(w - bandW, 0, bandW * 0.4, h);
        ctx.restore();
      }
    } else if (state.ultimateKind === 'runesmith') {
      // Runesmith — Gilded Lightning Strike: sky octagonal rune seal + deterministic jagged lightning bolt
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const skySealY = Math.max(24 * refScale, h * 0.12);
      const sealRx = (42 + (reducedMotion ? 0 : ultT * 10)) * refScale;
      const sealRy = sealRx * 0.34;

      // Sky octagonal rune seal
      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.88;
      ctx.lineWidth = 6.5 * refScale;
      drawOctagonSeal(ctx, targetX, skySealY, sealRx, sealRy);
      ctx.stroke();

      ctx.strokeStyle = '#f5c84c';
      ctx.globalAlpha = fade * 0.96;
      ctx.lineWidth = 2.8 * refScale;
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.globalAlpha = fade * 0.85;
      ctx.lineWidth = 1.6 * refScale;
      drawOctagonSeal(ctx, targetX, skySealY, sealRx * 0.66, sealRy * 0.66);
      ctx.stroke();

      // Jagged sky-to-core lightning bolt (starts at ~8% progress, zero per-frame allocations)
      if (ultT >= 0.06 && ultT <= 0.88) {
        const boltFade = Math.max(0, 1 - (ultT - 0.06) / 0.82);
        const spanW = Math.min(w * 0.45, 220 * refScale);
        const segCount = LIGHTNING_SPINE_OFFSETS.length - 1;

        const traceMainBolt = () => {
          ctx.beginPath();
          for (let i = 0; i <= segCount; i++) {
            const frac = i / segCount;
            const px = targetX + LIGHTNING_SPINE_OFFSETS[i] * spanW;
            const py = skySealY + (targetY - skySealY) * frac;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          // 2 crisp forked side-branches
          const b1x = targetX + LIGHTNING_SPINE_OFFSETS[2] * spanW;
          const b1y = skySealY + (targetY - skySealY) * (2 / segCount);
          ctx.moveTo(b1x, b1y);
          ctx.lineTo(b1x - 28 * refScale, b1y + 34 * refScale);

          const b2x = targetX + LIGHTNING_SPINE_OFFSETS[4] * spanW;
          const b2y = skySealY + (targetY - skySealY) * (4 / segCount);
          ctx.moveTo(b2x, b2y);
          ctx.lineTo(b2x + 32 * refScale, b2y + 36 * refScale);
        };

        // Thick #08050e outer keyline
        traceMainBolt();
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = boltFade * 0.92;
        ctx.lineWidth = 11.5 * refScale;
        ctx.stroke();

        // Electric-cyan outer sheath
        traceMainBolt();
        ctx.strokeStyle = '#38bdf8';
        ctx.globalAlpha = boltFade * 0.95;
        ctx.lineWidth = 6 * refScale;
        ctx.stroke();

        // Blazing pure-white / gold core
        traceMainBolt();
        ctx.strokeStyle = '#fffbeb';
        ctx.globalAlpha = boltFade;
        ctx.lineWidth = 2.4 * refScale;
        ctx.stroke();

        // Impact cyan-gold ground star-ring
        const ringRx = (26 + (reducedMotion ? 34 : ultT * 84)) * refScale;
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = boltFade * 0.85;
        ctx.lineWidth = 6.5 * refScale;
        ctx.beginPath();
        ctx.ellipse(targetX, footY + 4 * refScale, ringRx, ringRx * 0.28, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#38bdf8';
        ctx.globalAlpha = boltFade * 0.95;
        ctx.lineWidth = 2.8 * refScale;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  // 3. Synced Skirmisher 5-Hit Shadow Flurry crimson-and-violet cross-slashes
  for (let i = 0; i < state.flurrySlashes.length; i++) {
    const slash = state.flurrySlashes[i];
    if (!slash.active || slash.durationSec <= 0) continue;

    const st = Math.min(1, slash.elapsedSec / slash.durationSec);
    const sFade = Math.max(0, 1 - st);
    const isFinisher = slash.hitIndex >= 4;
    const angle = FLURRY_SLASH_ANGLES[slash.hitIndex % FLURRY_SLASH_ANGLES.length];
    const halfLen =
      Math.min(w * 0.28, (isFinisher ? 112 : 84) * refScale) *
      (reducedMotion ? 1 : 0.85 + st * 0.25);
    const bowY = (isFinisher ? -14 : (slash.hitIndex % 2 === 0 ? -10 : 10)) * refScale;
    const offsetY = ((slash.hitIndex % 3) - 1) * 14 * refScale;

    ctx.save();
    ctx.translate(targetX, targetY + offsetY);
    ctx.rotate(angle);
    ctx.lineCap = 'round';

    // #08050e obsidian backing cut
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = sFade * 0.9;
    ctx.lineWidth = (isFinisher ? 14 : 10) * refScale;
    ctx.beginPath();
    ctx.moveTo(-halfLen, 0);
    ctx.quadraticCurveTo(0, bowY, halfLen, 0);
    ctx.stroke();

    // Crimson-and-violet primary slash ribbon
    ctx.strokeStyle = isFinisher || slash.crit ? '#fb7185' : i % 2 === 0 ? '#e11d48' : '#c084fc';
    ctx.globalAlpha = sFade * 0.96;
    ctx.lineWidth = (isFinisher ? 7.2 : 4.8) * refScale;
    ctx.stroke();

    // Razor white-gold needle core
    ctx.strokeStyle = isFinisher ? '#ffe793' : '#fff1f2';
    ctx.globalAlpha = sFade;
    ctx.lineWidth = (isFinisher ? 2.6 : 1.8) * refScale;
    ctx.stroke();

    ctx.restore();
  }
}
