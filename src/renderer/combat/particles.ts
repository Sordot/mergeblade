import type { BiomeId, BiomePalette } from '../../engine';
import { getRefScale, PARTICLE_TUNING } from './constants';
import type {
  AmbientParticle,
  CompanionCastLevel,
  CompanionCastRole,
  EnemyKoTier,
  HitParticle,
} from './types';

export const MAX_BURST_PARTICLES = PARTICLE_TUNING.maxBurstParticles;

export interface HitParticlePool {
  items: HitParticle[];
  activeCount: number;
  overwriteCursor: number;
}

export function createHitParticlePool(capacity: number = MAX_BURST_PARTICLES): HitParticlePool {
  const items: HitParticle[] = new Array<HitParticle>(capacity);
  for (let i = 0; i < capacity; i++) {
    items[i] = {
      xNorm: 0,
      yNorm: 0,
      vxNorm: 0,
      vyNorm: 0,
      size: 2,
      color: '#ffffff',
      elapsed: 0,
      duration: 0.4,
    };
  }
  return { items, activeCount: 0, overwriteCursor: 0 };
}

export function resetHitParticlePool(pool: HitParticlePool): void {
  pool.activeCount = 0;
  pool.overwriteCursor = 0;
}

export function createAmbientParticlePool(): AmbientParticle[] {
  return Array.from({ length: PARTICLE_TUNING.ambientPoolCount }, (_, i) => {
    const seed = (i * 9301 + 49297) % 233280;
    const r1 = seed / 233280;
    const r2 = ((seed * 7 + 131) % 233280) / 233280;
    // Bias ambient spawns gently toward left/right sky & roadside margins to keep enemy corridor clean
    const marginBand = i % 5;
    const xNorm =
      marginBand < 2
        ? 0.04 + r1 * 0.25
        : marginBand < 4
          ? 0.71 + r1 * 0.25
          : 0.32 + r1 * 0.36;
    return {
      xNorm,
      yNorm: 0.12 + r2 * 0.74,
      vxNorm: (r1 - 0.5) * 0.032,
      vyNorm: -0.017 - r2 * 0.034,
      size: 1.05 + (i % 3) * 0.45,
      phase: i * 0.89,
    };
  });
}

export function updateAmbientParticles(
  pool: readonly AmbientParticle[],
  vfxDt: number,
): void {
  // Advance ambient biome weather particle pool in-place (zero GC pressure)
  for (let i = 0; i < pool.length; i++) {
    const ap = pool[i];
    ap.xNorm += ap.vxNorm * vfxDt;
    ap.yNorm += ap.vyNorm * vfxDt;
    ap.phase += vfxDt * 2.1;
    if (ap.yNorm < 0.08) {
      ap.yNorm = 0.88;
      ap.xNorm = (ap.xNorm + 0.37) % 1;
    } else if (ap.yNorm > 0.92) {
      ap.yNorm = 0.12;
    }
    if (ap.xNorm < 0) ap.xNorm += 1;
    if (ap.xNorm > 1) ap.xNorm -= 1;
  }
}

export function drawBiomeWeather(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pool: readonly AmbientParticle[],
  biomeId: BiomeId,
  palette: BiomePalette,
  reducedMotion: boolean,
): void {
  // Disable ambient weather completely under reducedMotion
  if (reducedMotion || PARTICLE_TUNING.ambientPoolCount <= 0) {
    return;
  }

  const refScale = getRefScale(h);
  const denseBiome = biomeId === 'frostspire_keep' || biomeId === 'ashen_wastes';
  const count = Math.min(
    pool.length,
    denseBiome ? PARTICLE_TUNING.ambientDenseBiomeCount : PARTICLE_TUNING.ambientPoolCount,
  );
  const alphaMin = PARTICLE_TUNING.ambientAlphaMin;
  const alphaSpan = PARTICLE_TUNING.ambientAlphaMax - alphaMin;
  const centerX = w * 0.5;
  const corridorHalfW = Math.min(w * 0.28, h * 0.24);
  const corridorTopY = h * 0.2;
  const corridorBottomY = h * 0.72;

  ctx.save();
  for (let i = 0; i < count; i++) {
    const p = pool[i];
    const sway = Math.sin(p.phase) * (biomeId === 'twilight_road' ? 9 : 4.5) * refScale;
    const px = p.xNorm * w + sway;
    const py = p.yNorm * h;
    const baseAlpha = alphaMin + alphaSpan * (0.5 + 0.5 * Math.sin(p.phase * 1.1));

    // Soften alpha (0.35x) whenever an ambient mote drifts through the central enemy/reticle corridor
    const inCenterCorridor =
      Math.abs(px - centerX) < corridorHalfW && py >= corridorTopY && py <= corridorBottomY;
    ctx.globalAlpha = inCenterCorridor
      ? baseAlpha * PARTICLE_TUNING.ambientCenterCorridorAttenuation
      : baseAlpha;

    const clampedSize = Math.max(
      PARTICLE_TUNING.ambientSizeMinPx,
      Math.min(PARTICLE_TUNING.ambientSizeMaxPx, p.size * refScale),
    );

    if (biomeId === 'blighted_mire') {
      ctx.fillStyle = i % 3 === 0 ? '#a78bfa' : '#34d399';
      ctx.beginPath();
      ctx.arc(px + Math.cos(p.phase) * 3.5 * refScale, py, clampedSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (biomeId === 'ashen_wastes') {
      // Muted volcanic ash & warm embers (no bright yellow sparkles competing with telegraph snaps)
      ctx.fillStyle = i % 2 === 0 ? '#ea580c' : '#b45309';
      ctx.fillRect(px, py, clampedSize, clampedSize);
    } else if (biomeId === 'frostspire_keep') {
      ctx.fillStyle = i % 2 === 0 ? '#bae6fd' : '#93c5fd';
      ctx.fillRect(px, py, clampedSize, clampedSize);
    } else if (biomeId === 'iron_citadel') {
      ctx.fillStyle = i % 2 === 0 ? '#a78bfa' : '#94a3b8';
      ctx.fillRect(px, py, clampedSize * 0.85, clampedSize);
    } else {
      ctx.fillStyle = i % 3 === 0 ? '#93c5fd' : palette.accentColor;
      ctx.beginPath();
      ctx.arc(px, py, clampedSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function spawnBurstParticles(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  color: string,
  count: number,
): void {
  const capacity = pool.items.length;
  if (capacity === 0 || count <= 0) return;

  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      // Constant-time ring overwrite when burst cap (64) is reached (zero allocations)
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const speed = 0.12 + Math.random() * 0.24;
    slot.xNorm = xNorm;
    slot.yNorm = yNorm;
    slot.vxNorm = Math.cos(angle) * speed;
    slot.vyNorm = Math.sin(angle) * speed - 0.08;
    slot.size = 2.2 + Math.random() * 2.8;
    slot.color = color;
    slot.elapsed = 0;
    slot.duration = 0.34 + Math.random() * 0.22;
  }
}

/**
 * Writes a single subtle upward-drifting arcane/gold mote from an Epic or Legendary
 * foreground weapon tip into the existing fixed `HitParticlePool` (zero heap allocation).
 */
export function spawnWeaponTipMote(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  color: string,
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  let slot: HitParticle;
  if (pool.activeCount < capacity) {
    slot = pool.items[pool.activeCount];
    pool.activeCount += 1;
  } else {
    slot = pool.items[pool.overwriteCursor % capacity];
    pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
  }

  slot.xNorm = xNorm + (Math.random() - 0.5) * 0.018;
  slot.yNorm = yNorm;
  slot.vxNorm = (Math.random() - 0.5) * 0.024;
  slot.vyNorm = -0.09 - Math.random() * 0.05;
  slot.size = 1.7 + Math.random() * 1.1;
  slot.color = color;
  slot.elapsed = 0;
  slot.duration = 0.42 + Math.random() * 0.16;
}

/**
 * Emits directional lower-foreground sparks into the fixed `HitParticlePool` (zero allocations)
 * for Perfect Defend diagonal deflections, Early Block flat steel brace sparks, or Guard Shatter bursts.
 * All spawn origins are strictly clamped to `yNorm >= 0.62` to preserve upper enemy reticle clearance.
 */
export function spawnForegroundClashSparks(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  style: 'perfect' | 'early_block' | 'guard_shatter',
  count: number,
  options?: { heavy?: boolean; paritySign?: number },
): void {
  const capacity = pool.items.length;
  if (capacity === 0 || count <= 0) return;

  const clampedY = Math.max(0.62, Math.min(0.92, yNorm));
  const parity = options?.paritySign ?? 1;
  const heavy = Boolean(options?.heavy);

  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }

    const frac = count > 1 ? i / (count - 1) : 0.5;
    if (style === 'perfect') {
      // Crisp diagonal fan spraying off the deflected blade edge (lower-to-sideways arc)
      const baseAngle = parity >= 0 ? -Math.PI * 0.22 : -Math.PI * 0.78;
      const spread = (frac - 0.5) * 1.45 + (Math.random() - 0.5) * 0.2;
      const speed = 0.2 + Math.random() * 0.26;
      slot.xNorm = xNorm + (Math.random() - 0.5) * 0.03;
      slot.yNorm = clampedY;
      slot.vxNorm = Math.cos(baseAngle + spread) * speed;
      slot.vyNorm = Math.min(0.18, Math.sin(baseAngle + spread) * speed * 0.68);
      slot.size = i % 3 === 0 ? 3.2 : 2.1 + Math.random() * 1.2;
      slot.color = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffe793' : '#f5c84c';
      slot.elapsed = 0;
      slot.duration = 0.22 + Math.random() * 0.14;
    } else if (style === 'early_block') {
      // Short muted steel-slate sparks spraying flatly sideways along the braced weapon flat
      const side = i % 2 === 0 ? 1 : -1;
      const speed = 0.14 + Math.random() * 0.16;
      slot.xNorm = xNorm + side * (0.015 + Math.random() * 0.02);
      slot.yNorm = clampedY + (Math.random() - 0.5) * 0.02;
      slot.vxNorm = side * speed;
      slot.vyNorm = 0.02 + Math.random() * 0.09;
      slot.size = 1.9 + Math.random() * 1.1;
      slot.color =
        heavy && i % 3 === 0 ? '#fb7185' : i % 2 === 0 ? '#e2e8f0' : '#94a3b8';
      slot.elapsed = 0;
      slot.duration = 0.18 + Math.random() * 0.1;
    } else {
      // Fractured crimson-obsidian shatter sparks bursting outward and downward
      const angle = Math.PI * 0.1 + frac * Math.PI * 0.8 + (Math.random() - 0.5) * 0.25;
      const speed = 0.18 + Math.random() * 0.22;
      slot.xNorm = xNorm + (Math.random() - 0.5) * 0.03;
      slot.yNorm = clampedY;
      slot.vxNorm = Math.cos(angle) * speed * (i % 2 === 0 ? 1 : -1);
      slot.vyNorm = -0.04 + Math.sin(angle) * speed * 0.45;
      slot.size = 2.4 + Math.random() * 1.5;
      slot.color = i % 3 === 0 ? '#a855f7' : i % 2 === 0 ? '#fb7185' : '#ef4444';
      slot.elapsed = 0;
      slot.duration = 0.24 + Math.random() * 0.12;
    }
  }
}

/**
 * Emits a single ultra-sparse rising gold dust mote strictly inside the outer left/right
 * 10% screen margins during `5x+ UNTOUCHABLE` streaks (reusing the fixed `HitParticlePool`).
 */
export function spawnStreakEdgeMote(
  pool: HitParticlePool,
  side: 'left' | 'right',
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  let slot: HitParticle;
  if (pool.activeCount < capacity) {
    slot = pool.items[pool.activeCount];
    pool.activeCount += 1;
  } else {
    slot = pool.items[pool.overwriteCursor % capacity];
    pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
  }

  const marginOffset = 0.025 + Math.random() * 0.055;
  slot.xNorm = side === 'left' ? marginOffset : 1 - marginOffset;
  slot.yNorm = 0.68 + Math.random() * 0.22;
  slot.vxNorm = (side === 'left' ? 1 : -1) * (0.004 + Math.random() * 0.006);
  slot.vyNorm = -0.07 - Math.random() * 0.04;
  slot.size = 1.5;
  slot.color = Math.random() > 0.4 ? '#ffe793' : '#f5c84c';
  slot.elapsed = 0;
  slot.duration = 0.9 + Math.random() * 0.35;
}

/**
 * Spawns dark-crimson Bleed slash droplets bursting outward or dripping from an
 * afflicted enemy's flanks into the fixed `HitParticlePool` (zero heap allocation).
 */
export function spawnBleedDroplets(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  count: number,
  dripOnly: boolean = false,
): void {
  const capacity = pool.items.length;
  if (capacity === 0 || count <= 0) return;

  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }

    if (dripOnly) {
      const side = i % 2 === 0 ? -1 : 1;
      slot.xNorm = xNorm + side * (0.04 + Math.random() * 0.035);
      slot.yNorm = yNorm + (Math.random() - 0.5) * 0.05;
      slot.vxNorm = side * 0.015;
      slot.vyNorm = 0.06 + Math.random() * 0.06;
      slot.size = 2.1 + Math.random() * 0.9;
      slot.color = i % 2 === 0 ? '#e11d48' : '#fb7185';
      slot.elapsed = 0;
      slot.duration = 0.36 + Math.random() * 0.14;
    } else {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 0.16 + Math.random() * 0.22;
      slot.xNorm = xNorm;
      slot.yNorm = yNorm;
      slot.vxNorm = Math.cos(angle) * speed;
      slot.vyNorm = Math.sin(angle) * speed - 0.05;
      slot.size = 2.3 + Math.random() * 1.4;
      slot.color = i % 3 === 0 ? '#fda4af' : i % 2 === 0 ? '#e11d48' : '#9f1239';
      slot.elapsed = 0;
      slot.duration = 0.3 + Math.random() * 0.16;
    }
  }
}

/**
 * Emits a single sparse rising crimson-gold Phase 2 Boss Enrage ember strictly inside
 * the outer left/right `12%` viewport margins into the fixed `HitParticlePool`.
 */
export function spawnEnrageMarginEmber(
  pool: HitParticlePool,
  side: 'left' | 'right',
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  let slot: HitParticle;
  if (pool.activeCount < capacity) {
    slot = pool.items[pool.activeCount];
    pool.activeCount += 1;
  } else {
    slot = pool.items[pool.overwriteCursor % capacity];
    pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
  }

  const marginOffset = 0.02 + Math.random() * 0.085;
  slot.xNorm = side === 'left' ? marginOffset : 1 - marginOffset;
  slot.yNorm = 0.65 + Math.random() * 0.25;
  slot.vxNorm = (side === 'left' ? 1 : -1) * (0.005 + Math.random() * 0.008);
  slot.vyNorm = -0.085 - Math.random() * 0.05;
  slot.size = 1.5 + Math.random() * 0.5;
  slot.color = Math.random() > 0.42 ? '#fb7185' : '#f5c84c';
  slot.elapsed = 0;
  slot.duration = 0.85 + Math.random() * 0.3;
}

export function updateHitParticles(pool: HitParticlePool, vfxDt: number): void {
  const items = pool.items;
  let i = 0;
  while (i < pool.activeCount) {
    const p = items[i];
    p.elapsed += vfxDt;
    if (p.elapsed >= p.duration) {
      // O(1) swap-remove compaction (zero .filter() / .splice() GC churn)
      pool.activeCount -= 1;
      if (i < pool.activeCount) {
        const last = items[pool.activeCount];
        items[pool.activeCount] = p;
        items[i] = last;
      }
    } else {
      p.xNorm += p.vxNorm * vfxDt;
      p.yNorm += p.vyNorm * vfxDt;
      p.vyNorm += PARTICLE_TUNING.hitGravityYNorm * vfxDt;
      i += 1;
    }
  }
}

export function drawHitParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pool: HitParticlePool,
): void {
  if (pool.activeCount === 0) return;
  const cx = w * 0.5;
  const laneSpan = Math.min(w, h * 0.72);
  const refScale = getRefScale(h);
  const items = pool.items;

  ctx.save();
  for (let i = 0; i < pool.activeCount; i++) {
    const p = items[i];
    const alpha = Math.max(0, 1 - p.elapsed / p.duration);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(cx + (p.xNorm - 0.5) * laneSpan, p.yNorm * h, p.size * refScale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Spawns pixelated obsidian-ash chips (`#08050e` / `#4b3570`) and shining gold embers
 * (`#ffe793` / `#f5c84c`) into the fixed `HitParticlePool` on enemy KO (`13` standard,
 * `20` champion/boss; minimal `4`-mote calm puff under `reducedMotion`).
 */
export function spawnKoObsidianScatter(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  tier: EnemyKoTier,
  reducedMotion: boolean,
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  const count = reducedMotion ? 4 : tier === 'standard' ? 13 : 20;
  const speedScale = reducedMotion ? 0.35 : tier === 'boss' ? 1.22 : tier === 'champion' ? 1.1 : 1;

  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }

    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.32;
    const speed = (0.11 + Math.random() * 0.21) * speedScale;
    const bandOffsetY = ((i % 5) - 2) * 0.028;

    slot.xNorm = xNorm + (Math.random() - 0.5) * 0.06;
    slot.yNorm = yNorm + bandOffsetY;
    slot.vxNorm = Math.cos(angle) * speed;
    slot.vyNorm = Math.sin(angle) * speed - (0.09 + Math.random() * 0.07) * speedScale;
    slot.size =
      (i % 3 === 0 ? 2.8 : 2.1) * (tier === 'boss' ? 1.18 : 1) + Math.random() * 0.8;
    slot.color =
      i % 4 === 0
        ? '#ffe793'
        : i % 4 === 1
          ? '#08050e'
          : i % 4 === 2
            ? '#4b3570'
            : '#f5c84c';
    slot.elapsed = 0;
    slot.duration = reducedMotion
      ? 0.2 + Math.random() * 0.06
      : (tier === 'standard' ? 0.32 : 0.42) + Math.random() * 0.14;
  }
}

/**
 * Emits `6` (`★`), `8` (`★★`), or `10` (`★★★`) crimson-gold sparks into the fixed
 * `HitParticlePool` at the exact moment an Attack companion lance strikes the enemy.
 */
export function spawnCompanionAttackImpactSparks(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  level: CompanionCastLevel,
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  const count = level >= 3 ? 10 : level === 2 ? 8 : 6;
  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }

    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.26;
    const speed = 0.14 + Math.random() * 0.18;
    slot.xNorm = xNorm;
    slot.yNorm = yNorm;
    slot.vxNorm = Math.cos(angle) * speed;
    slot.vyNorm = Math.sin(angle) * speed - 0.06;
    slot.size = 1.9 + (level >= 2 ? 0.4 : 0) + Math.random() * 0.8;
    slot.color = i % 3 === 0 ? '#ffe793' : i % 2 === 0 ? '#fb7185' : '#fff1f2';
    slot.elapsed = 0;
    slot.duration = 0.24 + Math.random() * 0.12;
  }
}

/**
 * Emits `5` (`★`), `6` (`★★`), or `8` (`★★★`) lower-foreground upward-glinting cyan
 * shield motes (`'defend'`) or emerald-gold restorative sparkles (`'heal'`) strictly
 * inside the lower third (`yNorm >= 0.72`).
 */
export function spawnCompanionCradleParticles(
  pool: HitParticlePool,
  xNorm: number,
  yNorm: number,
  role: Exclude<CompanionCastRole, 'attack'>,
  level: CompanionCastLevel,
): void {
  const capacity = pool.items.length;
  if (capacity === 0) return;

  const count = level >= 3 ? 8 : level === 2 ? 6 : 5;
  const clampedBaseY = Math.max(0.76, Math.min(0.92, yNorm));
  for (let i = 0; i < count; i++) {
    let slot: HitParticle;
    if (pool.activeCount < capacity) {
      slot = pool.items[pool.activeCount];
      pool.activeCount += 1;
    } else {
      slot = pool.items[pool.overwriteCursor % capacity];
      pool.overwriteCursor = (pool.overwriteCursor + 1) % capacity;
    }

    const spread = ((i / Math.max(1, count - 1)) - 0.5) * 0.18;
    slot.xNorm = xNorm + spread + (Math.random() - 0.5) * 0.02;
    slot.yNorm = clampedBaseY - Math.random() * 0.03;
    slot.vxNorm = spread * 0.35;
    slot.vyNorm = -(0.16 + Math.random() * 0.08);
    slot.size = 1.8 + (level >= 3 ? 0.45 : 0) + Math.random() * 0.6;
    slot.color =
      role === 'defend'
        ? i % 3 === 0
          ? '#ffe793'
          : i % 2 === 0
            ? '#38bdf8'
            : '#e0f2fe'
        : i % 3 === 0
          ? '#ffe793'
          : i % 2 === 0
            ? '#34d399'
            : '#a7f3d0';
    slot.elapsed = 0;
    slot.duration = 0.28 + Math.random() * 0.1;
  }
}
