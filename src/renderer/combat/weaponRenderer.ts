import { spriteAtlas } from '../../assets/sprites';
import type { Rarity, WeaponVisualArchetype } from '../../engine';
import { getRefScale, GUARD_CLASH_TUNING, RARITY_GLOW, WEAPON_FEEL_PROFILES } from './constants';
import type { ForegroundGuardState, WeaponAnimState } from './types';

export type WeaponTrailStyle =
  | 'twin_crosscut'
  | 'diagonal_crescent'
  | 'hook_chop'
  | 'overhead_crush'
  | 'wide_cleave'
  | 'arcane_bolt'
  | 'gauntlet_jab';

export type WeaponIdleMode =
  | 'figure8'
  | 'breath'
  | 'chopper'
  | 'heft'
  | 'heavy'
  | 'levitate'
  | 'stance';

export type WeaponGuardStyle =
  | 'twin_parry'
  | 'cross_guard'
  | 'haft_brace'
  | 'arcane_ward'
  | 'gauntlet_wall';

export interface WeaponGuardPoseSpec {
  style: WeaponGuardStyle;
  /** Horizontal offset (scaled px) relative to viewport center when guarding. */
  centerOffsetX: number;
  /** Vertical offset (scaled px) relative to weapon `baseY` when guarding. */
  offsetY: number;
  /** Defensive hold angle in radians. */
  angle: number;
  /** Slight crisp alternating tilt applied on back-to-back 2-hit combo Defends. */
  comboAltAngleDelta: number;
  /** Local weapon X of foreground clash contact point. */
  contactLocalX: number;
  /** Local weapon Y of foreground clash contact point. */
  contactLocalY: number;
}

export interface WeaponViewmodelProfile {
  archetype: WeaponVisualArchetype;
  trailStyle: WeaponTrailStyle;
  idleMode: WeaponIdleMode;
  idleFreqMult: number;
  idleAmpX: number;
  idleAmpY: number;
  marchAmpScale: number;
  baseRestAngle: number;
  /** Fraction [0..1] of swing duration spent in wind-up anticipation. */
  windupEndT: number;
  /** Fraction [0..1] of swing duration where strike reaches impact apex. */
  apexEndT: number;
  windupOffsetX: number;
  windupOffsetY: number;
  windupAngleDelta: number;
  strikeReachX: number;
  strikeReachY: number;
  strikeAngleDelta: number;
  /** Local Y (near guard/collar) where metallic blade/head sheen sweep begins. */
  spineStartY: number;
  /** Local Y (near blade tip/crown) where metallic sheen sweep ends. */
  spineEndY: number;
  /** Half-width (local px) of specular glint band across the blade/head. */
  spineHalfWidthPx: number;
  /** Local X offset of the primary edge/spine for sparkles & overdrive highlight. */
  spineOffsetX: number;
  /** Archetype-matched first-person foreground defensive guard stance. */
  guardPose: WeaponGuardPoseSpec;
}

export const WEAPON_VIEWMODEL_PROFILES: Readonly<
  Record<WeaponVisualArchetype, WeaponViewmodelProfile>
> = {
  dagger: {
    archetype: 'dagger',
    trailStyle: 'twin_crosscut',
    idleMode: 'figure8',
    idleFreqMult: 1.48,
    idleAmpX: 2.6,
    idleAmpY: 1.7,
    marchAmpScale: 2.2,
    baseRestAngle: -0.15,
    windupEndT: 0.14,
    apexEndT: 0.42,
    windupOffsetX: 14,
    windupOffsetY: 5,
    windupAngleDelta: 0.22,
    strikeReachX: 84,
    strikeReachY: 42,
    strikeAngleDelta: 1.06,
    spineStartY: -8,
    spineEndY: -86,
    spineHalfWidthPx: 6,
    spineOffsetX: 1,
    guardPose: {
      style: 'twin_parry',
      centerOffsetX: 16,
      offsetY: -26,
      angle: -0.82,
      comboAltAngleDelta: 0.18,
      contactLocalX: 0,
      contactLocalY: -54,
    },
  },
  sword: {
    archetype: 'sword',
    trailStyle: 'diagonal_crescent',
    idleMode: 'breath',
    idleFreqMult: 1.0,
    idleAmpX: 2.0,
    idleAmpY: 2.6,
    marchAmpScale: 3.1,
    baseRestAngle: -0.22,
    windupEndT: 0.2,
    apexEndT: 0.48,
    windupOffsetX: 22,
    windupOffsetY: -10,
    windupAngleDelta: 0.28,
    strikeReachX: 98,
    strikeReachY: 52,
    strikeAngleDelta: 1.38,
    spineStartY: -10,
    spineEndY: -116,
    spineHalfWidthPx: 7.5,
    spineOffsetX: 0,
    guardPose: {
      style: 'cross_guard',
      centerOffsetX: 34,
      offsetY: -22,
      angle: -1.16,
      comboAltAngleDelta: 0.14,
      contactLocalX: 0,
      contactLocalY: -66,
    },
  },
  axe: {
    archetype: 'axe',
    trailStyle: 'hook_chop',
    idleMode: 'chopper',
    idleFreqMult: 0.88,
    idleAmpX: 2.8,
    idleAmpY: 3.1,
    marchAmpScale: 3.0,
    baseRestAngle: -0.28,
    windupEndT: 0.24,
    apexEndT: 0.5,
    windupOffsetX: 25,
    windupOffsetY: -28,
    windupAngleDelta: 0.4,
    strikeReachX: 92,
    strikeReachY: 62,
    strikeAngleDelta: 1.56,
    spineStartY: -72,
    spineEndY: -120,
    spineHalfWidthPx: 14,
    spineOffsetX: -12,
    guardPose: {
      style: 'haft_brace',
      centerOffsetX: 46,
      offsetY: -28,
      angle: -1.34,
      comboAltAngleDelta: 0.13,
      contactLocalX: -6,
      contactLocalY: -80,
    },
  },
  warhammer: {
    archetype: 'warhammer',
    trailStyle: 'overhead_crush',
    idleMode: 'heft',
    idleFreqMult: 0.74,
    idleAmpX: 1.4,
    idleAmpY: 3.5,
    marchAmpScale: 2.7,
    baseRestAngle: -0.12,
    windupEndT: 0.28,
    apexEndT: 0.52,
    windupOffsetX: 10,
    windupOffsetY: -46,
    windupAngleDelta: 0.34,
    strikeReachX: 68,
    strikeReachY: 36,
    strikeAngleDelta: 1.72,
    spineStartY: -88,
    spineEndY: -122,
    spineHalfWidthPx: 18,
    spineOffsetX: 0,
    guardPose: {
      style: 'haft_brace',
      centerOffsetX: 54,
      offsetY: -34,
      angle: -1.48,
      comboAltAngleDelta: 0.11,
      contactLocalX: 0,
      contactLocalY: -84,
    },
  },
  greatsword: {
    archetype: 'greatsword',
    trailStyle: 'wide_cleave',
    idleMode: 'heavy',
    idleFreqMult: 0.64,
    idleAmpX: 3.3,
    idleAmpY: 4.1,
    marchAmpScale: 2.5,
    baseRestAngle: -0.34,
    windupEndT: 0.3,
    apexEndT: 0.56,
    windupOffsetX: 38,
    windupOffsetY: -14,
    windupAngleDelta: 0.48,
    strikeReachX: 118,
    strikeReachY: 56,
    strikeAngleDelta: 1.68,
    spineStartY: -12,
    spineEndY: -138,
    spineHalfWidthPx: 11,
    spineOffsetX: 0,
    guardPose: {
      style: 'cross_guard',
      centerOffsetX: 44,
      offsetY: -16,
      angle: -1.04,
      comboAltAngleDelta: 0.12,
      contactLocalX: 0,
      contactLocalY: -76,
    },
  },
  arcane_staff: {
    archetype: 'arcane_staff',
    trailStyle: 'arcane_bolt',
    idleMode: 'levitate',
    idleFreqMult: 0.82,
    idleAmpX: 1.3,
    idleAmpY: 4.5,
    marchAmpScale: 1.9,
    baseRestAngle: -0.1,
    windupEndT: 0.25,
    apexEndT: 0.52,
    windupOffsetX: 8,
    windupOffsetY: -30,
    windupAngleDelta: 0.16,
    strikeReachX: 54,
    strikeReachY: 46,
    strikeAngleDelta: 0.52,
    spineStartY: -94,
    spineEndY: -138,
    spineHalfWidthPx: 12,
    spineOffsetX: 0,
    guardPose: {
      style: 'arcane_ward',
      centerOffsetX: 8,
      offsetY: -14,
      angle: -0.18,
      comboAltAngleDelta: 0.1,
      contactLocalX: 0,
      contactLocalY: -116,
    },
  },
  unarmed: {
    archetype: 'unarmed',
    trailStyle: 'gauntlet_jab',
    idleMode: 'stance',
    idleFreqMult: 1.05,
    idleAmpX: 1.8,
    idleAmpY: 2.1,
    marchAmpScale: 2.8,
    baseRestAngle: -0.18,
    windupEndT: 0.18,
    apexEndT: 0.45,
    windupOffsetX: 14,
    windupOffsetY: 6,
    windupAngleDelta: 0.18,
    strikeReachX: 76,
    strikeReachY: 44,
    strikeAngleDelta: 0.92,
    spineStartY: -16,
    spineEndY: -48,
    spineHalfWidthPx: 10,
    spineOffsetX: 0,
    guardPose: {
      style: 'gauntlet_wall',
      centerOffsetX: 22,
      offsetY: -32,
      angle: -1.28,
      comboAltAngleDelta: 0.12,
      contactLocalX: 0,
      contactLocalY: -34,
    },
  },
};

/**
 * Maps all 8 weapon item `definitionId`s in `src/data/items.ts` to their visual archetype.
 */
export const WEAPON_DEFINITION_ARCHETYPE_MAP: Readonly<Record<string, WeaponVisualArchetype>> = {
  rogue_dagger: 'dagger',
  iron_sword: 'sword',
  knight_broadsword: 'sword',
  woodcutter_axe: 'axe',
  war_cleaver: 'axe',
  iron_warhammer: 'warhammer',
  arcane_staff: 'arcane_staff',
  obsidian_greatsword: 'greatsword',
};

const PLAYABLE_WEAPON_ARCHETYPES: ReadonlySet<string> = new Set<WeaponVisualArchetype>([
  'dagger',
  'sword',
  'axe',
  'warhammer',
  'greatsword',
  'arcane_staff',
]);

// Precomputed deterministic polygon shard vectors for Guard Shatter (zero per-frame heap allocation)
const SHATTER_SHARD_SPECS: ReadonlyArray<{
  dirX: number;
  dirY: number;
  rotStart: number;
  rotSpin: number;
  size: number;
  color: string;
}> = [
  { dirX: -1.0, dirY: -0.22, rotStart: -0.5, rotSpin: -1.9, size: 13, color: '#ef4444' },
  { dirX: -0.45, dirY: 0.58, rotStart: 0.4, rotSpin: -1.4, size: 11, color: '#a855f7' },
  { dirX: 0.08, dirY: 0.85, rotStart: 1.1, rotSpin: 1.2, size: 12, color: '#fb7185' },
  { dirX: 0.56, dirY: 0.48, rotStart: -0.9, rotSpin: 1.7, size: 11, color: '#ef4444' },
  { dirX: 1.0, dirY: -0.18, rotStart: 0.7, rotSpin: 2.1, size: 13, color: '#c084fc' },
];

export function resolveWeaponViewmodelProfile(weaponIdOrArchetype: string): {
  profile: WeaponViewmodelProfile;
  isFallback: boolean;
} {
  if (PLAYABLE_WEAPON_ARCHETYPES.has(weaponIdOrArchetype)) {
    const key = weaponIdOrArchetype as WeaponVisualArchetype;
    return { profile: WEAPON_VIEWMODEL_PROFILES[key], isFallback: false };
  }
  const mapped = WEAPON_DEFINITION_ARCHETYPE_MAP[weaponIdOrArchetype];
  if (mapped) {
    return { profile: WEAPON_VIEWMODEL_PROFILES[mapped], isFallback: false };
  }
  return { profile: WEAPON_VIEWMODEL_PROFILES.unarmed, isFallback: true };
}

export interface RaritySheenProfile {
  rarity: Rarity;
  tier: 0 | 1 | 2 | 3 | 4;
  enabled: boolean;
  /** Seconds between periodic blade specular sweeps (`0` when disabled on `common`). */
  intervalSec: number;
  sweepDurationSec: number;
  glintColor: string;
  secondaryColor: string;
  slashRibbonColor: string;
  slashEdgeColor: string;
  sparkleCount: 0 | 1 | 2;
  emitsTipMote: boolean;
  obsidianFramedGoldCore: boolean;
  hitBurstBonus: number;
}

export const RARITY_SHEEN_PROFILES: Readonly<Record<Rarity, RaritySheenProfile>> = {
  common: {
    rarity: 'common',
    tier: 0,
    enabled: false,
    intervalSec: 0,
    sweepDurationSec: 0,
    glintColor: '#cbd5e1',
    secondaryColor: '#94a3b8',
    slashRibbonColor: '#cbd5e1',
    slashEdgeColor: '#f8fafc',
    sparkleCount: 0,
    emitsTipMote: false,
    obsidianFramedGoldCore: false,
    hitBurstBonus: 0,
  },
  uncommon: {
    rarity: 'uncommon',
    tier: 1,
    enabled: true,
    intervalSec: 3.2,
    sweepDurationSec: 0.4,
    glintColor: '#4ade80',
    secondaryColor: '#34d399',
    slashRibbonColor: '#6ee7b7',
    slashEdgeColor: '#f0fdf4',
    sparkleCount: 1,
    emitsTipMote: false,
    obsidianFramedGoldCore: false,
    hitBurstBonus: 0,
  },
  rare: {
    rarity: 'rare',
    tier: 2,
    enabled: true,
    intervalSec: 2.4,
    sweepDurationSec: 0.44,
    glintColor: '#60a5fa',
    secondaryColor: '#38bdf8',
    slashRibbonColor: '#60a5fa',
    slashEdgeColor: '#eff6ff',
    sparkleCount: 1,
    emitsTipMote: false,
    obsidianFramedGoldCore: false,
    hitBurstBonus: 1,
  },
  epic: {
    rarity: 'epic',
    tier: 3,
    enabled: true,
    intervalSec: 1.8,
    sweepDurationSec: 0.46,
    glintColor: '#c084fc',
    secondaryColor: '#e879f9',
    slashRibbonColor: '#c084fc',
    slashEdgeColor: '#faf5ff',
    sparkleCount: 1,
    emitsTipMote: true,
    obsidianFramedGoldCore: false,
    hitBurstBonus: 2,
  },
  legendary: {
    rarity: 'legendary',
    tier: 4,
    enabled: true,
    intervalSec: 1.3,
    sweepDurationSec: 0.5,
    glintColor: '#ffe793',
    secondaryColor: '#f5c84c',
    slashRibbonColor: '#f5c84c',
    slashEdgeColor: '#fffbeb',
    sparkleCount: 2,
    emitsTipMote: true,
    obsidianFramedGoldCore: true,
    hitBurstBonus: 4,
  },
};

export function resolveRaritySheenProfile(rarity: Rarity | null): RaritySheenProfile {
  return RARITY_SHEEN_PROFILES[rarity ?? 'common'];
}

export function createForegroundGuardState(): ForegroundGuardState {
  return {
    active: false,
    raiseElapsedSec: 0,
    decayRatio: 0,
    inWhiffDip: false,
    comboParity: 0,
    sinceLastDefendSec: 99,
    comboReSnapRemainingSec: 0,
    clashKind: 'none',
    clashElapsedSec: 0,
    clashDurationSec: 0,
    clashHeavy: false,
    clashStreak: 0,
  };
}

export function resetForegroundGuardState(state: ForegroundGuardState): void {
  state.active = false;
  state.raiseElapsedSec = 0;
  state.decayRatio = 0;
  state.inWhiffDip = false;
  state.comboParity = 0;
  state.sinceLastDefendSec = 99;
  state.comboReSnapRemainingSec = 0;
  state.clashKind = 'none';
  state.clashElapsedSec = 0;
  state.clashDurationSec = 0;
  state.clashHeavy = false;
  state.clashStreak = 0;
}

export interface DrawWeaponParams {
  archetype: WeaponVisualArchetype;
  rarity: Rarity | null;
  isDefendActive: boolean;
  isMarching: boolean;
  bobClock: number;
  /** Real-time elapsed clock (s) for steady rarity sheen intervals regardless of march speed. */
  sheenClockSec?: number;
  weaponAnim: WeaponAnimState;
  weaponAnimPunish: boolean;
  /** True whenever player's live 1.5x Punish window is open or current swing was a Punish hit. */
  isPunishWindowActive?: boolean;
  /** Monotonic swing counter driving alternating dagger twin cross-cuts (`swingCount & 1`). */
  swingCount?: number;
  isCrit?: boolean;
  didHit?: boolean;
  reducedMotion?: boolean;
  /** Screen-space enemy strike target X (defaults to viewport center). */
  enemyTargetX?: number;
  /** Screen-space enemy strike target Y (defaults to upper-mid combat corridor). */
  enemyTargetY?: number;
  /** Optional read-only foreground guard & clash state machine snapshot. */
  guardState?: Readonly<ForegroundGuardState>;
  /** Current read-only `combat.player.defenseStreak` for 3x/5x+ empowered slash & impact accents. */
  defenseStreak?: number;
}

export interface ComputedWeaponPose {
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
  angle: number;
  refScale: number;
  phase:
    | 'idle'
    | 'windup'
    | 'strike'
    | 'recover'
    | 'guard'
    | 'dodge'
    | 'clash_perfect'
    | 'clash_early'
    | 'clash_shatter';
  swingProgress: number;
  /** Normalized 0..1 guard raise interpolation factor (1 = fully raised). */
  guardBlend: number;
  /** Screen-space foreground clash contact point, strictly clamped to `y >= h * 0.58`. */
  guardContactX: number;
  guardContactY: number;
}

function computeIdleMotion(
  profile: WeaponViewmodelProfile,
  bobClock: number,
  isMarching: boolean,
  refScale: number,
  reducedMotion: boolean,
): { bobX: number; bobY: number; idleAngleDelta: number } {
  if (reducedMotion) {
    return { bobX: 0, bobY: 0, idleAngleDelta: 0 };
  }

  const c = bobClock * profile.idleFreqMult;
  const marchScale = isMarching ? profile.marchAmpScale : 1;
  const ampX = profile.idleAmpX * marchScale * refScale;
  const ampY = profile.idleAmpY * marchScale * refScale;

  switch (profile.idleMode) {
    case 'figure8':
      return {
        bobX: Math.sin(c) * ampX,
        bobY: Math.sin(c * 2) * ampY * 0.65,
        idleAngleDelta: Math.cos(c) * 0.025,
      };
    case 'levitate':
      return {
        bobX: Math.sin(c * 0.5) * ampX,
        bobY: Math.sin(c) * ampY - 2.5 * refScale,
        idleAngleDelta: Math.sin(c * 0.5) * 0.018,
      };
    case 'heavy':
      return {
        bobX: Math.cos(c) * ampX * 0.85,
        bobY: (0.5 + 0.5 * Math.sin(c)) * ampY + 3 * refScale,
        idleAngleDelta: -0.025 * Math.sin(c),
      };
    case 'heft':
      return {
        bobX: Math.cos(c) * ampX * 0.7,
        bobY: Math.abs(Math.sin(c)) * ampY,
        idleAngleDelta: Math.sin(c) * 0.02,
      };
    case 'chopper':
      return {
        bobX: Math.cos(c) * ampX,
        bobY: Math.abs(Math.sin(c)) * ampY,
        idleAngleDelta: -0.03 * Math.cos(c),
      };
    case 'breath':
    case 'stance':
    default:
      return {
        bobX: Math.cos(c) * ampX,
        bobY: Math.abs(Math.sin(c)) * ampY,
        idleAngleDelta: Math.sin(c) * 0.016,
      };
  }
}

/**
 * Computes the lower-foreground clash contact point from weapon pose, strictly clamped
 * to `y >= h * GUARD_CLASH_TUNING.lowerBandMinYFrac` (`0.58`) so Hit-1 clashes never
 * encroach on Hit-2's incoming strike-apex telegraph reticle.
 */
export function resolveClampedGuardContact(
  w: number,
  h: number,
  baseX: number,
  baseY: number,
  offsetX: number,
  offsetY: number,
  angle: number,
  refScale: number,
  profile: WeaponViewmodelProfile,
): { x: number; y: number } {
  const lx = profile.guardPose.contactLocalX * refScale;
  const ly = profile.guardPose.contactLocalY * refScale;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const rawX = baseX + offsetX + lx * cosA - ly * sinA;
  const rawY = baseY + offsetY + lx * sinA + ly * cosA;
  const minY = h * GUARD_CLASH_TUNING.lowerBandMinYFrac;
  const maxY = h * 0.92;
  const padX = Math.min(w * 0.12, 42 * refScale);
  return {
    x: Math.max(padX, Math.min(w - padX, rawX)),
    y: Math.max(minY, Math.min(maxY, rawY)),
  };
}

export function computeWeaponPose(
  w: number,
  h: number,
  params: DrawWeaponParams,
): ComputedWeaponPose {
  const { archetype, isDefendActive, isMarching, bobClock, weaponAnim, guardState } = params;
  const reducedMotion = Boolean(params.reducedMotion);
  const { profile } = resolveWeaponViewmodelProfile(archetype);
  const cx = w * 0.5;
  const refScale = getRefScale(h);
  const isMobilePortrait = w < 768;
  const baseX = isMobilePortrait
    ? cx + Math.min(w * 0.18, h * 0.22)
    : cx + Math.min(w * 0.26, h * 0.26);
  const baseY = isMobilePortrait ? h * 0.76 : h * 0.87;

  const { bobX, bobY, idleAngleDelta } = computeIdleMotion(
    profile,
    bobClock,
    isMarching,
    refScale,
    reducedMotion,
  );

  let offsetX = bobX;
  let offsetY = bobY;
  let angle = profile.baseRestAngle + idleAngleDelta;
  let phase: ComputedWeaponPose['phase'] = 'idle';
  let guardBlend = 0;

  const t =
    weaponAnim.duration > 0 ? Math.min(1, Math.max(0, weaponAnim.elapsed / weaponAnim.duration)) : 0;

  const isAttackAnim =
    weaponAnim.kind === 'basic' ||
    weaponAnim.kind === 'special' ||
    weaponAnim.kind === 'ultimate';

  const clashActive =
    Boolean(guardState) &&
    guardState!.clashKind !== 'none' &&
    guardState!.clashDurationSec > 0 &&
    guardState!.clashElapsedSec < guardState!.clashDurationSec;

  const guardRaised = Boolean(guardState?.active || isDefendActive || weaponAnim.kind === 'block');
  const guardSpec = profile.guardPose;
  const guardTargetX = cx - baseX + guardSpec.centerOffsetX * refScale;
  const guardTargetY = guardSpec.offsetY * refScale;
  const comboParitySign = guardState?.comboParity === 1 ? 1 : -1;
  const comboTilt =
    guardState && guardState.sinceLastDefendSec <= GUARD_CLASH_TUNING.comboReSnapWindowSec
      ? guardSpec.comboAltAngleDelta * comboParitySign
      : 0;
  const guardTargetAngle = guardSpec.angle + comboTilt;

  if (isAttackAnim) {
    const reachMult =
      weaponAnim.kind === 'ultimate' ? 1.38 : weaponAnim.kind === 'special' ? 1.18 : 1.0;
    const paritySign = archetype === 'dagger' && ((params.swingCount ?? 0) & 1) === 1 ? -1 : 1;

    if (t < profile.windupEndT) {
      phase = 'windup';
      const u = profile.windupEndT > 0 ? t / profile.windupEndT : 1;
      const ease = u * (2 - u);
      offsetX += profile.windupOffsetX * paritySign * ease * refScale;
      offsetY += profile.windupOffsetY * ease * refScale;
      angle = profile.baseRestAngle + profile.windupAngleDelta * paritySign * ease;
    } else if (t <= profile.apexEndT) {
      phase = 'strike';
      const span = Math.max(0.01, profile.apexEndT - profile.windupEndT);
      const u = (t - profile.windupEndT) / span;
      const snap = 1 - Math.pow(1 - u, 2.4);
      const startX = profile.windupOffsetX * paritySign * refScale;
      const startY = profile.windupOffsetY * refScale;
      const targetX = -profile.strikeReachX * reachMult * refScale;
      const targetY =
        profile.trailStyle === 'overhead_crush'
          ? profile.strikeReachY * 0.55 * reachMult * refScale
          : -profile.strikeReachY * reachMult * refScale;
      offsetX += startX + (targetX - startX) * snap;
      offsetY += startY + (targetY - startY) * snap;
      const startAng = profile.baseRestAngle + profile.windupAngleDelta * paritySign;
      const endAng =
        archetype === 'dagger' && paritySign < 0
          ? profile.baseRestAngle - profile.strikeAngleDelta * 0.58 * reachMult
          : profile.baseRestAngle - profile.strikeAngleDelta * reachMult;
      angle = startAng + (endAng - startAng) * snap;
    } else {
      phase = 'recover';
      const span = Math.max(0.01, 1 - profile.apexEndT);
      const u = (t - profile.apexEndT) / span;
      const settle = 1 - Math.pow(1 - u, 2.1);
      const keep = 1 - settle;
      const apexX = -profile.strikeReachX * reachMult * refScale;
      const apexY =
        profile.trailStyle === 'overhead_crush'
          ? profile.strikeReachY * 0.55 * reachMult * refScale
          : -profile.strikeReachY * reachMult * refScale;
      offsetX = bobX * settle + apexX * keep;
      offsetY = bobY * settle + apexY * keep;
      const apexAng =
        archetype === 'dagger' && paritySign < 0
          ? profile.baseRestAngle - profile.strikeAngleDelta * 0.58 * reachMult
          : profile.baseRestAngle - profile.strikeAngleDelta * reachMult;
      angle = (profile.baseRestAngle + idleAngleDelta) * settle + apexAng * keep;
    }
  } else if (clashActive && guardState) {
    // Active foreground clash reaction (Perfect kick, Early Block brace recoil, Guard Shatter drop)
    const clashT = Math.min(1, guardState.clashElapsedSec / guardState.clashDurationSec);
    guardBlend = 1;

    if (guardState.clashKind === 'perfect') {
      phase = 'clash_perfect';
      if (reducedMotion) {
        offsetX = guardTargetX;
        offsetY = guardTargetY;
        angle = guardTargetAngle;
      } else {
        // Brisk ~95ms upward-outward counter-ready deflection kick, then settles toward ready
        const kickU = Math.min(
          1,
          guardState.clashElapsedSec / GUARD_CLASH_TUNING.perfectKickDurationSec,
        );
        const kick = Math.sin(kickU * Math.PI);
        const returnBlend = Math.max(0, (clashT - 0.55) / 0.45);
        offsetX =
          guardTargetX * (1 - returnBlend * 0.55) + kick * 22 * comboParitySign * refScale;
        offsetY = guardTargetY * (1 - returnBlend * 0.45) - kick * 24 * refScale;
        angle =
          guardTargetAngle * (1 - returnBlend * 0.45) +
          profile.baseRestAngle * (returnBlend * 0.45) +
          kick * 0.42;
      }
    } else if (guardState.clashKind === 'early_block') {
      phase = 'clash_early';
      if (reducedMotion) {
        offsetX = guardTargetX;
        offsetY = guardTargetY;
        angle = guardTargetAngle;
      } else {
        // Grounded backward/downward brace pushback (+40% deeper on heavyImpact / Boss signature)
        const strain = guardState.clashHeavy ? GUARD_CLASH_TUNING.earlyBlockHeavyStrainMult : 1.0;
        const recoil = Math.sin(clashT * Math.PI) * (1 - clashT * 0.25);
        const joltX = Math.sin(clashT * Math.PI * 3) * (1 - clashT) * 2.0 * refScale;
        offsetX = guardTargetX + recoil * 10 * strain * refScale + joltX;
        offsetY = guardTargetY + recoil * 22 * strain * refScale;
        angle = guardTargetAngle - recoil * 0.14 * strain;
      }
    } else {
      phase = 'clash_shatter';
      guardBlend = 0.55;
      if (reducedMotion) {
        offsetX = bobX;
        offsetY = 18 * refScale;
        angle = profile.baseRestAngle + 0.26;
      } else {
        // Brief ~180ms staggered weapon drop from fractured ward
        const drop = Math.sin(Math.min(1, clashT * 1.15) * Math.PI);
        offsetX = bobX + drop * 18 * refScale;
        offsetY = bobY + drop * 34 * refScale;
        angle = profile.baseRestAngle + drop * 0.46;
      }
    }
  } else if (guardRaised) {
    phase = 'guard';
    const raiseSec = guardState?.raiseElapsedSec ?? GUARD_CLASH_TUNING.raiseSnapSec;
    const rawU = Math.min(1, Math.max(0, raiseSec / GUARD_CLASH_TUNING.raiseSnapSec));
    const ease = reducedMotion ? 1 : 1 - Math.pow(1 - rawU, 3);
    guardBlend = ease;

    // Anti-turtle stance fatigue dip during final ~0.12s before 0.50s expiry
    const decay = guardState?.decayRatio ?? 0;
    const decayDipY = decay * (reducedMotion ? 8 : 14) * refScale;
    const decayAngleRelax = decay * 0.16;

    // Instant 2-hit combo re-snap elastic lateral brace
    let reSnapX = 0;
    let reSnapY = 0;
    if (
      !reducedMotion &&
      guardState &&
      guardState.comboReSnapRemainingSec > 0
    ) {
      const springU =
        1 - guardState.comboReSnapRemainingSec / GUARD_CLASH_TUNING.comboReSnapDurationSec;
      const spring = Math.sin(Math.max(0, Math.min(1, springU)) * Math.PI);
      reSnapX = spring * 9 * comboParitySign * refScale;
      reSnapY = -spring * 6 * refScale;
    }

    offsetX = bobX * (1 - ease) + (guardTargetX + reSnapX) * ease;
    offsetY = bobY * (1 - ease) + (guardTargetY + decayDipY + reSnapY) * ease;
    angle =
      (profile.baseRestAngle + idleAngleDelta) * (1 - ease) +
      (guardTargetAngle + decayAngleRelax) * ease;
  } else if (weaponAnim.kind === 'dodge') {
    phase = 'dodge';
    const weave = reducedMotion ? 0.5 : Math.sin(t * Math.PI);
    offsetX += weave * 46 * refScale;
    offsetY += weave * 18 * refScale;
    angle = 0.25 * weave;
  } else if (guardState?.inWhiffDip) {
    // Subtle tired dip during 0.26s post-whiff / expired-guard recovery
    offsetY += (reducedMotion ? 8 : 12) * refScale;
    angle += 0.12;
  }

  const contact = resolveClampedGuardContact(
    w,
    h,
    baseX,
    baseY,
    offsetX,
    offsetY,
    angle,
    refScale,
    profile,
  );

  return {
    baseX,
    baseY,
    offsetX,
    offsetY,
    angle,
    refScale,
    phase,
    swingProgress: t,
    guardBlend,
    guardContactX: contact.x,
    guardContactY: contact.y,
  };
}

/**
 * Draws a crisp 4-point pixel/vector diamond star with zero shadow-blur and zero allocations.
 */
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

function drawArcaneStaffGuardWard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pose: ComputedWeaponPose,
  guardState: Readonly<ForegroundGuardState> | undefined,
  reducedMotion: boolean,
): void {
  const refScale = pose.refScale;
  const cx = pose.guardContactX;
  const minY = h * GUARD_CLASH_TUNING.lowerBandMinYFrac;
  const arcR = 44 * refScale;
  // Clamp ward center so even the top apex of the geometric rune arc stays at y >= h * 0.58
  const cy = Math.max(minY + arcR + 4 * refScale, pose.guardContactY + 18 * refScale);
  const decay = guardState?.decayRatio ?? 0;
  const alpha = pose.guardBlend * (1 - decay * 0.45);
  if (alpha <= 0.04) return;

  const isCool = decay > 0.15;
  const outerTint = isCool ? '#94a3b8' : '#f5c84c';
  const innerTint = isCool ? '#cbd5e1' : '#c084fc';

  ctx.save();
  ctx.lineCap = 'round';
  const startA = Math.PI * 1.16;
  const endA = Math.PI * 1.84;

  // Crisp #08050e obsidian outer keyline arc
  ctx.strokeStyle = '#08050e';
  ctx.globalAlpha = alpha * 0.84;
  ctx.lineWidth = 7.2 * refScale;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startA, endA);
  ctx.stroke();

  // Shining-gold (or muted slate on decay) geometric rune ward arc
  ctx.strokeStyle = outerTint;
  ctx.globalAlpha = alpha * 0.92;
  ctx.lineWidth = 3.2 * refScale;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startA + 0.04, endA - 0.04);
  ctx.stroke();

  // Inner arcane violet filament
  ctx.strokeStyle = innerTint;
  ctx.globalAlpha = alpha * 0.72;
  ctx.lineWidth = 1.6 * refScale;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR - 6 * refScale, startA + 0.12, endA - 0.12);
  ctx.stroke();

  // Three compact geometric ward diamonds along the arc (top + shoulders)
  const diamondR = (reducedMotion ? 4.2 : 4.6) * refScale;
  for (let i = 0; i < 3; i++) {
    const a = startA + ((endA - startA) * i) / 2;
    const dx = Math.max(12, Math.min(w - 12, cx + Math.cos(a) * arcR));
    const dy = Math.max(minY, cy + Math.sin(a) * arcR);
    ctx.fillStyle = '#08050e';
    ctx.globalAlpha = alpha * 0.86;
    drawFourPointStar(ctx, dx, dy, diamondR + 1.8 * refScale, 2.2 * refScale);
    ctx.fill();

    ctx.fillStyle = i === 1 ? '#ffe793' : innerTint;
    ctx.globalAlpha = alpha * 0.95;
    drawFourPointStar(ctx, dx, dy, diamondR, 1.7 * refScale);
    ctx.fill();
  }

  ctx.restore();
}

function drawForegroundClashOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pose: ComputedWeaponPose,
  guardState: Readonly<ForegroundGuardState> | undefined,
  reducedMotion: boolean,
): void {
  if (!guardState || guardState.clashKind === 'none' || guardState.clashDurationSec <= 0) {
    return;
  }
  const clashT = guardState.clashElapsedSec / guardState.clashDurationSec;
  if (clashT < 0 || clashT >= 1) return;

  const refScale = pose.refScale;
  const minY = h * GUARD_CLASH_TUNING.lowerBandMinYFrac;
  const cx = pose.guardContactX;
  const cy = Math.max(minY + 8 * refScale, pose.guardContactY);
  const fade = Math.max(0, 1 - clashT);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (guardState.clashKind === 'perfect') {
    // 1. Perfect Defend — Radiant Obsidian-and-Gold Diagonal Blade Deflection Cross-Star (~150ms)
    const parity = guardState.comboParity === 1 ? 1 : -1;
    const starExpand = reducedMotion ? 1.0 : 0.72 + clashT * 0.52;
    const majorR = 34 * starExpand * refScale;
    const minorR = 14 * starExpand * refScale;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.52 * parity);

    // Obsidian keyline framing behind diagonal rays
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = fade * 0.88;
    ctx.lineWidth = 8.5 * refScale;
    ctx.beginPath();
    ctx.moveTo(-majorR, 0);
    ctx.lineTo(majorR, 0);
    ctx.moveTo(0, -minorR);
    ctx.lineTo(0, minorR);
    ctx.stroke();

    // Shining-gold outer deflection rays
    ctx.strokeStyle = '#ffe793';
    ctx.globalAlpha = fade * 0.96;
    ctx.lineWidth = 4.2 * refScale;
    ctx.beginPath();
    ctx.moveTo(-majorR, 0);
    ctx.lineTo(majorR, 0);
    ctx.moveTo(0, -minorR);
    ctx.lineTo(0, minorR);
    ctx.stroke();

    // Pure white 4-point hot clash core
    const coreR = (15 + (reducedMotion ? 0 : (1 - clashT) * 7)) * refScale;
    ctx.fillStyle = '#08050e';
    ctx.globalAlpha = fade * 0.82;
    drawFourPointStar(ctx, 0, 0, coreR + 2.4 * refScale, 4.2 * refScale);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = fade;
    drawFourPointStar(ctx, 0, 0, coreR, 2.8 * refScale);
    ctx.fill();
    ctx.restore();

    // Streak >= 3: crisp lower-left & lower-right corner gold rim-glints (zero full-screen whiteout)
    if (guardState.clashStreak >= GUARD_CLASH_TUNING.streakBoostThreshold) {
      const cornerLen = Math.min(w * 0.14, 52 * refScale);
      const inset = 8 * refScale;
      const bottomY = h - inset;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.72;
      ctx.lineWidth = 6 * refScale;
      ctx.beginPath();
      ctx.moveTo(inset, bottomY - cornerLen);
      ctx.lineTo(inset, bottomY);
      ctx.lineTo(inset + cornerLen, bottomY);
      ctx.moveTo(w - inset, bottomY - cornerLen);
      ctx.lineTo(w - inset, bottomY);
      ctx.lineTo(w - inset - cornerLen, bottomY);
      ctx.stroke();

      ctx.strokeStyle = '#ffe793';
      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = 2.6 * refScale;
      ctx.stroke();
    }
  } else if (guardState.clashKind === 'early_block') {
    // 2. Early Block — Compact Muted Steel-Slate Impact Chevrons (+ Heavy Strain Edge)
    const spread = (reducedMotion ? 16 : 12 + clashT * 24) * refScale;
    const chevH = 11 * refScale;
    const chevW = 9 * refScale;
    const mainColor = guardState.clashHeavy ? '#fb7185' : '#cbd5e1';
    const rimColor = guardState.clashHeavy ? '#f59e0b' : '#94a3b8';

    // Pair of horizontal impact chevrons (<  >) radiating sideways along weapon flat
    for (let side = -1; side <= 1; side += 2) {
      const tipX = cx + side * (spread + chevW);
      const baseX = cx + side * spread;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.86;
      ctx.lineWidth = 5.6 * refScale;
      ctx.beginPath();
      ctx.moveTo(baseX, Math.max(minY, cy - chevH));
      ctx.lineTo(tipX, cy);
      ctx.lineTo(baseX, cy + chevH);
      ctx.stroke();

      ctx.strokeStyle = mainColor;
      ctx.globalAlpha = fade * 0.94;
      ctx.lineWidth = 2.6 * refScale;
      ctx.stroke();
    }

    // Flat brace contact bar (amber-crimson tension flare on heavyImpact / Boss signature)
    const barHalf = (guardState.clashHeavy ? 28 : 20) * refScale;
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = fade * 0.82;
    ctx.lineWidth = 5.2 * refScale;
    ctx.beginPath();
    ctx.moveTo(cx - barHalf, cy);
    ctx.lineTo(cx + barHalf, cy);
    ctx.stroke();

    ctx.strokeStyle = rimColor;
    ctx.globalAlpha = fade * 0.92;
    ctx.lineWidth = 2.2 * refScale;
    ctx.stroke();
  } else if (guardState.clashKind === 'guard_shatter') {
    // 3. Guard Shatter — Fractured Obsidian-Crimson Geometric Ward Shards (~170ms)
    if (reducedMotion) {
      // Static lower-foreground crimson-obsidian fracture rim flash (zero flying shards)
      const halfSpan = 34 * refScale;
      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.88;
      ctx.lineWidth = 6.5 * refScale;
      ctx.beginPath();
      ctx.moveTo(cx - halfSpan, cy + 6 * refScale);
      ctx.lineTo(cx - 10 * refScale, Math.max(minY, cy - 8 * refScale));
      ctx.lineTo(cx + 8 * refScale, cy + 5 * refScale);
      ctx.lineTo(cx + halfSpan, Math.max(minY, cy - 6 * refScale));
      ctx.stroke();

      ctx.strokeStyle = '#ef4444';
      ctx.globalAlpha = fade * 0.95;
      ctx.lineWidth = 2.8 * refScale;
      ctx.stroke();
    } else {
      const travel = (10 + clashT * 48) * refScale;
      for (let i = 0; i < SHATTER_SHARD_SPECS.length; i++) {
        const shard = SHATTER_SHARD_SPECS[i];
        const sx = cx + shard.dirX * travel;
        const sy = Math.max(minY + 4 * refScale, cy + shard.dirY * travel);
        const rot = shard.rotStart + shard.rotSpin * clashT;
        const sz = shard.size * (1 - clashT * 0.28) * refScale;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.85);
        ctx.lineTo(sz * 0.7, sz * 0.15);
        ctx.lineTo(-sz * 0.18, sz * 0.75);
        ctx.lineTo(-sz * 0.65, -sz * 0.1);
        ctx.closePath();

        ctx.fillStyle = shard.color;
        ctx.globalAlpha = fade * 0.92;
        ctx.fill();
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = fade * 0.95;
        ctx.lineWidth = 2.2 * refScale;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

function drawWeaponAttackTrail(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  profile: WeaponViewmodelProfile,
  sheen: RaritySheenProfile,
  pose: ComputedWeaponPose,
  params: DrawWeaponParams,
): void {
  const { weaponAnim } = params;
  if (
    weaponAnim.kind !== 'basic' &&
    weaponAnim.kind !== 'special' &&
    weaponAnim.kind !== 'ultimate'
  ) {
    return;
  }

  const t = pose.swingProgress;
  // Suppress trails during initial wind-up so visual slash snaps cleanly on the strike beat
  const activeStart = profile.windupEndT * 0.72;
  if (t < activeStart) return;

  const trailT = Math.min(1, (t - activeStart) / Math.max(0.05, 1 - activeStart));
  const reducedMotion = Boolean(params.reducedMotion);
  const punishActive = Boolean(params.isPunishWindowActive || params.weaponAnimPunish);
  const streak = params.defenseStreak ?? 0;
  const streakTier = streak >= 5 ? 2 : streak >= 3 ? 1 : 0;
  const slashAlpha = (1 - trailT) * (reducedMotion ? 0.72 : 0.92);
  if (slashAlpha <= 0.02) return;

  const cx = w * 0.5;
  const refScale = pose.refScale;
  const targetX = params.enemyTargetX ?? cx;
  const targetY = params.enemyTargetY ?? h * 0.5;
  const feelProfile = WEAPON_FEEL_PROFILES[profile.archetype];

  const primaryRibbonColor = punishActive
    ? '#fde047'
    : weaponAnim.kind === 'ultimate'
      ? '#fde047'
      : weaponAnim.kind === 'special'
        ? '#60a5fa'
        : sheen.slashRibbonColor;
  const coreEdgeColor =
    punishActive || streakTier >= 1 || sheen.obsidianFramedGoldCore
      ? '#ffe793'
      : sheen.slashEdgeColor;
  const drawPeakSpeedArc = streakTier >= 2 && (punishActive || Boolean(params.isCrit));

  const baseW =
    (weaponAnim.kind === 'ultimate'
      ? Math.max(12, feelProfile.slashArcWidth * 1.25)
      : punishActive
        ? Math.max(9, feelProfile.slashArcWidth * 1.14)
        : feelProfile.slashArcWidth) * refScale;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (profile.trailStyle) {
    case 'twin_crosscut': {
      // Rapid alternating left-to-right / right-to-left twin cross-cut slashes
      const parity = ((params.swingCount ?? 0) & 1) === 0 ? 1 : -1;
      const spanX = Math.min(w * 0.22, h * 0.17) * 1.05;
      const spanY = spanX * 0.52;
      const x0 = targetX + spanX * parity;
      const y0 = targetY - spanY;
      const x1 = targetX - spanX * parity;
      const y1 = targetY + spanY;

      const echoAlpha = slashAlpha * (reducedMotion ? 0.28 : 0.46);
      if (echoAlpha > 0.03) {
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = echoAlpha * 0.7;
        ctx.lineWidth = baseW * 1.35;
        ctx.beginPath();
        ctx.moveTo(targetX - spanX * 0.72 * parity, targetY - spanY * 0.68);
        ctx.lineTo(targetX + spanX * 0.72 * parity, targetY + spanY * 0.68);
        ctx.stroke();

        ctx.strokeStyle = primaryRibbonColor;
        ctx.globalAlpha = echoAlpha;
        ctx.lineWidth = Math.max(1.8, baseW * 0.62);
        ctx.beginPath();
        ctx.moveTo(targetX - spanX * 0.72 * parity, targetY - spanY * 0.68);
        ctx.lineTo(targetX + spanX * 0.72 * parity, targetY + spanY * 0.68);
        ctx.stroke();
      }

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.78;
      ctx.lineWidth = baseW * 1.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(targetX, targetY - 8 * refScale, x1, y1);
      ctx.stroke();

      ctx.strokeStyle = primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.94;
      ctx.lineWidth = baseW;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(targetX, targetY - 8 * refScale, x1, y1);
      ctx.stroke();

      ctx.strokeStyle = coreEdgeColor;
      ctx.globalAlpha = slashAlpha * 0.95;
      ctx.lineWidth = Math.max(1.6, baseW * 0.38);
      ctx.beginPath();
      ctx.moveTo(x0 - 6 * parity * refScale, y0 + 3 * refScale);
      ctx.quadraticCurveTo(targetX, targetY - 8 * refScale, x1, y1);
      ctx.stroke();

      if (drawPeakSpeedArc) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.lineWidth = 1.5 * refScale;
        ctx.beginPath();
        ctx.moveTo(x0 - 3 * parity * refScale, y0 - 2 * refScale);
        ctx.quadraticCurveTo(targetX, targetY - 11 * refScale, x1, y1 - 2 * refScale);
        ctx.stroke();
      }
      break;
    }

    case 'diagonal_crescent':
    case 'gauntlet_jab': {
      const arcR =
        Math.min(w * 0.28, h * 0.19) * (profile.trailStyle === 'gauntlet_jab' ? 0.8 : 1.0);
      const halfSpan = Math.PI * 0.42 * feelProfile.slashArcSpan;
      const centerAngle = Math.PI * 1.34;
      const startAngle = centerAngle - halfSpan + trailT * 0.14 * Math.PI;
      const endAngle = centerAngle + halfSpan - (1 - trailT) * 0.16 * Math.PI;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.72;
      ctx.lineWidth = baseW * 1.85;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 8 * refScale, arcR, startAngle, endAngle);
      ctx.stroke();

      ctx.strokeStyle = primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.9;
      ctx.lineWidth = baseW;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 8 * refScale, arcR, startAngle + 0.05, endAngle);
      ctx.stroke();

      ctx.strokeStyle = coreEdgeColor;
      ctx.globalAlpha = slashAlpha * 0.92;
      ctx.lineWidth = Math.max(1.7, baseW * 0.36);
      ctx.beginPath();
      ctx.arc(
        targetX,
        targetY + 8 * refScale,
        arcR + baseW * 0.2,
        startAngle + 0.12,
        endAngle,
      );
      ctx.stroke();

      if (drawPeakSpeedArc) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.lineWidth = 1.5 * refScale;
        ctx.beginPath();
        ctx.arc(
          targetX,
          targetY + 8 * refScale,
          arcR - baseW * 0.22,
          startAngle + 0.16,
          endAngle,
        );
        ctx.stroke();
      }
      break;
    }

    case 'hook_chop': {
      const arcR = Math.min(w * 0.26, h * 0.195);
      const startAngle = Math.PI * 1.04 + trailT * 0.1 * Math.PI;
      const endAngle = Math.PI * 1.66 - (1 - trailT) * 0.12 * Math.PI;
      const pivotX = targetX - 10 * refScale;
      const pivotY = targetY + 18 * refScale;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.8;
      ctx.lineWidth = baseW * 1.9;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, arcR, startAngle, endAngle);
      ctx.stroke();

      ctx.strokeStyle = primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.92;
      ctx.lineWidth = baseW * 1.08;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, arcR, startAngle + 0.05, endAngle);
      ctx.stroke();

      ctx.strokeStyle = coreEdgeColor;
      ctx.globalAlpha = slashAlpha * 0.94;
      ctx.lineWidth = Math.max(2, baseW * 0.38);
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, arcR + baseW * 0.24, startAngle + 0.12, endAngle);
      ctx.stroke();

      if (drawPeakSpeedArc) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.lineWidth = 1.5 * refScale;
        ctx.beginPath();
        ctx.arc(pivotX, pivotY, arcR - baseW * 0.24, startAngle + 0.14, endAngle);
        ctx.stroke();
      }

      const biteAngle = endAngle - 0.06;
      const bx = pivotX + Math.cos(biteAngle) * arcR;
      const by = pivotY + Math.sin(biteAngle) * arcR;
      const notchR = (10 + (1 - trailT) * 6) * refScale;
      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.85;
      ctx.beginPath();
      ctx.moveTo(bx + notchR, by - notchR * 0.4);
      ctx.lineTo(bx - notchR * 0.55, by + notchR * 0.15);
      ctx.lineTo(bx + notchR * 0.2, by + notchR);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = coreEdgeColor;
      ctx.lineWidth = Math.max(1.8, 2.4 * refScale);
      ctx.stroke();
      break;
    }

    case 'overhead_crush': {
      const topY = Math.max(h * 0.22, targetY - 128 * refScale);
      const impactY = targetY + 36 * refScale;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.82;
      ctx.lineWidth = baseW * 1.95;
      ctx.beginPath();
      ctx.moveTo(targetX + 8 * refScale, topY);
      ctx.lineTo(targetX, impactY);
      ctx.stroke();

      ctx.strokeStyle = primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.88;
      ctx.lineWidth = baseW * 1.05;
      ctx.beginPath();
      ctx.moveTo(targetX + 8 * refScale, topY);
      ctx.lineTo(targetX, impactY);
      ctx.stroke();

      ctx.strokeStyle = coreEdgeColor;
      ctx.globalAlpha = slashAlpha * 0.94;
      ctx.lineWidth = Math.max(2.2, baseW * 0.4);
      ctx.beginPath();
      ctx.moveTo(targetX + 8 * refScale, topY + 12 * refScale);
      ctx.lineTo(targetX, impactY);
      ctx.stroke();

      if (drawPeakSpeedArc) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.lineWidth = 1.5 * refScale;
        ctx.beginPath();
        ctx.moveTo(targetX + 4 * refScale, topY + 8 * refScale);
        ctx.lineTo(targetX, impactY);
        ctx.stroke();
      }

      const ringR = (22 + trailT * 62) * refScale;
      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.8;
      ctx.lineWidth = Math.max(3.6, (7.5 - trailT * 3.8) * refScale);
      ctx.beginPath();
      ctx.ellipse(targetX, impactY + 10 * refScale, ringR, ringR * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = punishActive ? '#ffe793' : primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.9;
      ctx.lineWidth = Math.max(1.8, (4.4 - trailT * 2.4) * refScale);
      ctx.beginPath();
      ctx.ellipse(targetX, impactY + 10 * refScale, ringR, ringR * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'wide_cleave': {
      const arcR = Math.min(w * 0.33, h * 0.225);
      const halfSpan = Math.PI * 0.47 * feelProfile.slashArcSpan;
      const centerAngle = Math.PI * 1.38;
      const startAngle = centerAngle - halfSpan + trailT * 0.1 * Math.PI;
      const endAngle = centerAngle + halfSpan - (1 - trailT) * 0.12 * Math.PI;

      if (!reducedMotion && trailT < 0.48) {
        const smearAlpha = (1 - trailT / 0.48) * 0.56;
        ctx.strokeStyle = '#1e1333';
        ctx.globalAlpha = smearAlpha;
        ctx.lineWidth = baseW * 2.35;
        ctx.beginPath();
        ctx.arc(
          targetX + 6 * refScale,
          targetY + 14 * refScale,
          arcR * 0.95,
          startAngle - 0.14,
          endAngle - 0.18,
        );
        ctx.stroke();
      }

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = slashAlpha * 0.86;
      ctx.lineWidth = baseW * 2.05;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 10 * refScale, arcR, startAngle, endAngle);
      ctx.stroke();

      ctx.strokeStyle =
        sheen.tier === 0 && !punishActive && weaponAnim.kind === 'basic'
          ? '#f5c84c'
          : primaryRibbonColor;
      ctx.globalAlpha = slashAlpha * 0.94;
      ctx.lineWidth = baseW * 1.15;
      ctx.beginPath();
      ctx.arc(targetX, targetY + 10 * refScale, arcR, startAngle + 0.05, endAngle);
      ctx.stroke();

      ctx.strokeStyle = coreEdgeColor;
      ctx.globalAlpha = slashAlpha * 0.95;
      ctx.lineWidth = Math.max(2.2, baseW * 0.4);
      ctx.beginPath();
      ctx.arc(
        targetX,
        targetY + 10 * refScale,
        arcR + baseW * 0.26,
        startAngle + 0.11,
        endAngle,
      );
      ctx.stroke();

      if (drawPeakSpeedArc) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.lineWidth = 1.5 * refScale;
        ctx.beginPath();
        ctx.arc(
          targetX,
          targetY + 10 * refScale,
          arcR - baseW * 0.28,
          startAngle + 0.14,
          endAngle,
        );
        ctx.stroke();
      }
      break;
    }

    case 'arcane_bolt': {
      const crownLocalY = -130 * refScale;
      const sinA = Math.sin(pose.angle);
      const cosA = Math.cos(pose.angle);
      const staffTipX = pose.baseX + pose.offsetX - sinA * crownLocalY;
      const staffTipY = pose.baseY + pose.offsetY + cosA * crownLocalY;

      const crownFlashR = (13 - trailT * 6) * refScale;
      if (crownFlashR > 2) {
        ctx.fillStyle = '#08050e';
        ctx.globalAlpha = slashAlpha * 0.85;
        drawFourPointStar(ctx, staffTipX, staffTipY, crownFlashR + 2.5 * refScale, 4.2 * refScale);
        ctx.fill();

        ctx.fillStyle = punishActive ? '#ffe793' : '#d8b4fe';
        ctx.globalAlpha = slashAlpha * 0.96;
        drawFourPointStar(ctx, staffTipX, staffTipY, crownFlashR, 3 * refScale);
        ctx.fill();
      }

      const flightSpan = 0.46;
      const flightU = Math.min(1, trailT / flightSpan);
      const boltX = staffTipX + (targetX - staffTipX) * flightU;
      const boltY = staffTipY + (targetY - staffTipY) * flightU;
      const dx = targetX - staffTipX;
      const dy = targetY - staffTipY;
      const boltAngle = Math.atan2(dy, dx);

      if (trailT < 0.72) {
        const tailU = Math.max(0, flightU - 0.34);
        const tailX = staffTipX + dx * tailU;
        const tailY = staffTipY + dy * tailU;

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = slashAlpha * 0.82;
        ctx.lineWidth = 7.5 * refScale;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(boltX, boltY);
        ctx.stroke();

        ctx.strokeStyle = punishActive ? '#f5c84c' : primaryRibbonColor;
        ctx.globalAlpha = slashAlpha * 0.94;
        ctx.lineWidth = 3.8 * refScale;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(boltX, boltY);
        ctx.stroke();

        if (drawPeakSpeedArc) {
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = slashAlpha * 0.98;
          ctx.lineWidth = 1.5 * refScale;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(boltX, boltY);
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(boltX, boltY);
        ctx.rotate(boltAngle);
        const headL = 13 * refScale;
        const headW = 6.5 * refScale;
        ctx.fillStyle = '#08050e';
        ctx.globalAlpha = slashAlpha * 0.9;
        ctx.beginPath();
        ctx.moveTo(headL + 2 * refScale, 0);
        ctx.lineTo(0, -(headW + 2 * refScale));
        ctx.lineTo(-headL * 0.75, 0);
        ctx.lineTo(0, headW + 2 * refScale);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = coreEdgeColor;
        ctx.globalAlpha = slashAlpha * 0.98;
        ctx.beginPath();
        ctx.moveTo(headL, 0);
        ctx.lineTo(0, -headW);
        ctx.lineTo(-headL * 0.58, 0);
        ctx.lineTo(0, headW);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (flightU >= 0.85) {
        const burstU = Math.min(1, (trailT - 0.38) / 0.62);
        const burstR = (14 + burstU * 34) * refScale;
        const burstAlpha = Math.max(0, 1 - burstU) * (reducedMotion ? 0.72 : 0.92);

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = burstAlpha * 0.85;
        ctx.lineWidth = 5 * refScale;
        ctx.beginPath();
        ctx.moveTo(targetX, targetY - burstR);
        ctx.lineTo(targetX + burstR, targetY);
        ctx.lineTo(targetX, targetY + burstR);
        ctx.lineTo(targetX - burstR, targetY);
        ctx.closePath();
        ctx.stroke();

        ctx.strokeStyle = punishActive ? '#ffe793' : '#d8b4fe';
        ctx.globalAlpha = burstAlpha * 0.95;
        ctx.lineWidth = 2.4 * refScale;
        ctx.stroke();
      }
      break;
    }
  }

  if ((params.isCrit || (streakTier >= 2 && punishActive)) && params.didHit && trailT < 0.55) {
    const critAlpha = (1 - trailT / 0.55) * (reducedMotion ? 0.75 : 0.96);
    const flareR = (18 + (streakTier >= 2 ? 4 : 0) + trailT * 12) * refScale;
    ctx.fillStyle = '#08050e';
    ctx.globalAlpha = critAlpha * 0.86;
    drawFourPointStar(ctx, targetX, targetY, flareR + 2.5 * refScale, 4.4 * refScale);
    ctx.fill();

    ctx.fillStyle = streakTier >= 2 ? '#fffbeb' : '#ffe793';
    ctx.globalAlpha = critAlpha;
    drawFourPointStar(ctx, targetX, targetY, flareR, 2.8 * refScale);
    ctx.fill();
  }

  ctx.restore();
}

function drawRaritySheenAndOverdrive(
  ctx: CanvasRenderingContext2D,
  profile: WeaponViewmodelProfile,
  sheen: RaritySheenProfile,
  pose: ComputedWeaponPose,
  params: DrawWeaponParams,
): void {
  const reducedMotion = Boolean(params.reducedMotion);
  const punishActive = Boolean(params.isPunishWindowActive || params.weaponAnimPunish);
  const clockSec = params.sheenClockSec ?? params.bobClock / 1.8;
  const spineX = profile.spineOffsetX;
  const y0 = profile.spineStartY;
  const y1 = profile.spineEndY;
  const halfW = profile.spineHalfWidthPx;
  const guardState = params.guardState;

  // 0. Guard Stance Rim Read: cooled muted slate tint during anti-turtle expiry decay or whiff dip,
  // or crisp heavy-strain crimson-amber edge during Early Block heavy impact
  if (guardState) {
    if (pose.phase === 'clash_early' && guardState.clashHeavy) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#fb7185';
      ctx.globalAlpha = 0.82;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(spineX, y0);
      ctx.lineTo(spineX, y1);
      ctx.stroke();
      ctx.restore();
    } else if (
      (pose.phase === 'guard' && guardState.decayRatio > 0.05) ||
      (pose.phase === 'idle' && guardState.inWhiffDip)
    ) {
      const coolAlpha = pose.phase === 'guard' ? 0.32 + guardState.decayRatio * 0.42 : 0.42;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#64748b';
      ctx.globalAlpha = coolAlpha;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(spineX, y0);
      ctx.lineTo(spineX, y1);
      ctx.stroke();
      ctx.restore();
    } else if (pose.phase === 'guard' && pose.guardBlend > 0.65) {
      // Subtle ready steel-gold edge gleam on fresh raised guard
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#e2e8f0';
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(spineX, y0 - 6);
      ctx.lineTo(spineX, y1 + 4);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 1. Active Punish Window Overdrive: bright white-gold blade-edge gleam while 1.5x Punish is live
  if (punishActive) {
    const pulseAlpha = reducedMotion ? 0.78 : 0.74 + 0.22 * Math.sin(clockSec * 11);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#f5c84c';
    ctx.globalAlpha = pulseAlpha * 0.72;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(spineX, y0);
    ctx.lineTo(spineX, y1);
    ctx.stroke();

    ctx.strokeStyle = '#fffbeb';
    ctx.globalAlpha = pulseAlpha * 0.95;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(spineX, y0 - 4);
    ctx.lineTo(spineX, y1);
    ctx.stroke();

    ctx.fillStyle = '#ffe793';
    ctx.globalAlpha = pulseAlpha;
    drawFourPointStar(ctx, spineX, y1 - 2, 7.5, 2.4);
    ctx.fill();
    ctx.restore();
  }

  if (!sheen.enabled || reducedMotion || sheen.intervalSec <= 0) {
    return;
  }

  // 2. Periodic metallic specular glint sweep along the blade/head spine
  const cycleSec = ((clockSec % sheen.intervalSec) + sheen.intervalSec) % sheen.intervalSec;
  if (cycleSec <= sheen.sweepDurationSec) {
    const u = cycleSec / sheen.sweepDurationSec;
    const env = Math.sin(u * Math.PI);
    const sheenY = y0 + (y1 - y0) * u;

    ctx.save();
    ctx.lineCap = 'round';

    ctx.strokeStyle = sheen.glintColor;
    ctx.globalAlpha = env * 0.78;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(spineX - halfW, sheenY + 5);
    ctx.lineTo(spineX + halfW, sheenY - 5);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = env * 0.92;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(spineX - halfW * 0.72, sheenY + 3.6);
    ctx.lineTo(spineX + halfW * 0.72, sheenY - 3.6);
    ctx.stroke();

    if (u > 0.52) {
      const starEnv = Math.sin(((u - 0.52) / 0.48) * Math.PI);
      const starR = (5.5 + sheen.tier * 0.9) * starEnv;
      if (starR > 1.2) {
        ctx.fillStyle = '#08050e';
        ctx.globalAlpha = starEnv * 0.72;
        drawFourPointStar(ctx, spineX, y1 + 4, starR + 1.6, 2.4);
        ctx.fill();

        ctx.fillStyle = sheen.tier >= 4 ? '#fffbeb' : sheen.glintColor;
        ctx.globalAlpha = starEnv * 0.96;
        drawFourPointStar(ctx, spineX, y1 + 4, starR, 1.8);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 3. Legendary twin shining-gold blade-star sparkles
  if (sheen.sparkleCount >= 2) {
    ctx.save();
    const s1 = Math.max(0, Math.sin(clockSec * 3.4));
    const s2 = Math.max(0, Math.sin(clockSec * 3.4 + 2.2));
    if (s1 > 0.15) {
      const r1 = 5.4 * s1;
      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = s1 * 0.75;
      drawFourPointStar(ctx, spineX - halfW * 0.35, y1 + 10, r1 + 1.4, 2.1);
      ctx.fill();
      ctx.fillStyle = '#ffe793';
      ctx.globalAlpha = s1 * 0.95;
      drawFourPointStar(ctx, spineX - halfW * 0.35, y1 + 10, r1, 1.6);
      ctx.fill();
    }
    if (s2 > 0.15) {
      const midY = y0 + (y1 - y0) * 0.52;
      const r2 = 4.6 * s2;
      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = s2 * 0.75;
      drawFourPointStar(ctx, spineX + halfW * 0.4, midY, r2 + 1.4, 1.9);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      ctx.globalAlpha = s2 * 0.92;
      drawFourPointStar(ctx, spineX + halfW * 0.4, midY, r2, 1.4);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawProceduralFallbackWeapon(
  ctx: CanvasRenderingContext2D,
  archetype: WeaponVisualArchetype,
  glowColor: string,
): void {
  switch (archetype) {
    case 'sword': {
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(-5, -108);
      ctx.lineTo(0, -124);
      ctx.lineTo(5, -108);
      ctx.lineTo(7, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = glowColor;
      ctx.fillRect(-2, -102, 4, 88);

      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-22, -4, 44, 8);
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-5, 4, 10, 26);
      break;
    }

    case 'axe': {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-5, -108, 10, 134);

      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(-6, -72);
      ctx.quadraticCurveTo(-44, -92, -32, -124);
      ctx.lineTo(-6, -110);
      ctx.lineTo(6, -110);
      ctx.lineTo(32, -124);
      ctx.quadraticCurveTo(44, -92, 6, -72);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 3;
      ctx.stroke();
      break;
    }

    case 'dagger': {
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(-12, -52, 2, -88);
      ctx.quadraticCurveTo(10, -48, 6, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = glowColor;
      ctx.fillRect(-14, -3, 28, 6);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-4, 3, 8, 22);
      break;
    }

    case 'warhammer': {
      ctx.fillStyle = '#5c3a24';
      ctx.fillRect(-6, -104, 12, 130);

      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.roundRect(-34, -124, 68, 30, 5);
      ctx.fill();
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-8, -126, 16, 34);
      break;
    }

    case 'greatsword': {
      ctx.fillStyle = '#24163b';
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(-11, -126);
      ctx.lineTo(0, -148);
      ctx.lineTo(11, -126);
      ctx.lineTo(13, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-3, -124, 6, 114);
      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-32, -5, 64, 10);
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-6, 5, 12, 34);
      break;
    }

    case 'arcane_staff': {
      ctx.fillStyle = '#24163b';
      ctx.fillRect(-5, -110, 10, 140);
      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-16, -116, 32, 8);
      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, -130, 18, Math.PI * 0.15, Math.PI * 0.85, true);
      ctx.stroke();
      ctx.fillStyle = '#a855f7';
      ctx.beginPath();
      ctx.arc(0, -132, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe793';
      ctx.beginPath();
      ctx.arc(-3, -135, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'unarmed': {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(-22, -52, 44, 52, 12);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      for (let i = -12; i <= 12; i += 8) {
        ctx.beginPath();
        ctx.arc(i, -42, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
}

export function drawWeaponViewmodel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  params: DrawWeaponParams,
): void {
  const { archetype, rarity } = params;
  const { profile } = resolveWeaponViewmodelProfile(archetype);
  const sheen = resolveRaritySheenProfile(rarity);
  const pose = computeWeaponPose(w, h, params);
  const punishActive = Boolean(params.isPunishWindowActive || params.weaponAnimPunish);
  const reducedMotion = Boolean(params.reducedMotion);

  // 1. Weapon-matched slash arc, cleave smear, crush shock-ring, or arcane rune-bolt
  drawWeaponAttackTrail(ctx, w, h, profile, sheen, pose, params);

  const glowColor = rarity ? RARITY_GLOW[rarity] : '#94a3b8';

  // 2. Dagger crossed twin-parry secondary ghost blade when actively guarding
  if (
    profile.guardPose.style === 'twin_parry' &&
    pose.guardBlend > 0.35 &&
    (pose.phase === 'guard' || pose.phase === 'clash_perfect' || pose.phase === 'clash_early')
  ) {
    ctx.save();
    ctx.translate(pose.baseX + pose.offsetX - 38 * pose.refScale, pose.baseY + pose.offsetY + 6 * pose.refScale);
    ctx.rotate(-pose.angle * 0.72);
    ctx.scale(-pose.refScale * 0.88, pose.refScale * 0.88);
    ctx.globalAlpha = 0.78 * pose.guardBlend;
    const daggerSprite = spriteAtlas.getWeaponSprite('dagger');
    if (daggerSprite) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(daggerSprite.image, -74, -124, 148, 148);
    } else {
      drawProceduralFallbackWeapon(ctx, 'dagger', glowColor);
    }
    ctx.restore();
  }

  // 3. First-person foreground weapon sprite / procedural fallback + rarity sheen & Punish edge
  ctx.save();
  ctx.translate(pose.baseX + pose.offsetX, pose.baseY + pose.offsetY);
  ctx.rotate(pose.angle);
  ctx.scale(pose.refScale, pose.refScale);

  // Subtle translucent rarity / Punish backing aura (zero shadow-blur)
  if ((rarity && rarity !== 'common') || punishActive) {
    ctx.save();
    ctx.globalAlpha = punishActive ? 0.26 : 0.16 + sheen.tier * 0.025;
    ctx.fillStyle = punishActive ? '#f5c84c' : glowColor;
    ctx.beginPath();
    ctx.ellipse(0, -58, 19 + sheen.tier * 1.2, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const weaponSprite = spriteAtlas.getWeaponSprite(archetype);
  if (weaponSprite) {
    const drawSize =
      archetype === 'unarmed'
        ? 116
        : archetype === 'greatsword' || archetype === 'arcane_staff'
          ? 166
          : 148;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      weaponSprite.image,
      -drawSize * 0.5,
      -drawSize + 24,
      drawSize,
      drawSize,
    );
  } else {
    drawProceduralFallbackWeapon(ctx, archetype, glowColor);
  }

  // Draw rarity specular sheen sweep, guard stance rim, Legendary sparkles & Punish overdrive ON TOP
  drawRaritySheenAndOverdrive(ctx, profile, sheen, pose, params);

  ctx.restore();

  // 4. Arcane Staff geometric obsidian-gold rune ward arc (strictly lower canvas, y >= h * 0.58)
  if (
    profile.guardPose.style === 'arcane_ward' &&
    pose.guardBlend > 0.25 &&
    (pose.phase === 'guard' || pose.phase === 'clash_perfect' || pose.phase === 'clash_early')
  ) {
    drawArcaneStaffGuardWard(ctx, w, h, pose, params.guardState, reducedMotion);
  }

  // 5. Lower-foreground clash payoff (Perfect Defend cross-star, Early Block steel chevrons, or Ward Shatter)
  drawForegroundClashOverlay(ctx, w, h, pose, params.guardState, reducedMotion);
}
