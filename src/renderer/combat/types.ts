import type { BiomeId, EnemyArchetype } from '../../engine';

export interface CanvasRenderOptions {
  biomeId?: BiomeId;
  reducedMotion?: boolean;
  highContrastTelegraphs?: boolean;
}

export interface AmbientParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  phase: number;
}

export type FloatingTextLane =
  | 'damage_right'
  | 'tick_left'
  | 'sustain_left'
  | 'player_hit_right';

export type FloatingTextTier = 'major' | 'crit' | 'standard' | 'micro';

export interface FloatingText {
  text: string;
  lane: FloatingTextLane;
  tier: FloatingTextTier;
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  gravityYNorm: number;
  color: string;
  elapsed: number;
  duration: number;
  coalesceKey?: string;
  coalescePrefix?: string;
  coalesceSuffix?: string;
  numericValue?: number;
}

export interface VerdictBanner {
  text: string;
  color: string;
  borderColor: string;
  bgColor: string;
  priority: 1 | 2 | 3;
  elapsed: number;
  duration: number;
}

export interface FloatingTextState {
  floatingTexts: FloatingText[];
  verdictBanner: VerdictBanner | null;
  damageRightSlot: number;
}

export interface HitParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  color: string;
  elapsed: number;
  duration: number;
}

export type WeaponAnimKind = 'idle' | 'basic' | 'special' | 'ultimate' | 'block' | 'dodge';

export interface WeaponAnimState {
  kind: WeaponAnimKind;
  elapsed: number;
  duration: number;
}

export type ForegroundClashKind = 'none' | 'perfect' | 'early_block' | 'guard_shatter';

/**
 * Mutable zero-allocation foreground guard & clash state driven by `CombatCanvasRenderer`
 * from read-only combat events & player defend runtime timers.
 */
export interface ForegroundGuardState {
  /** True while defensive guard stance is actively raised. */
  active: boolean;
  /** Elapsed time (s) since current guard raise began (drives 65ms easeOutCubic snap). */
  raiseElapsedSec: number;
  /** Normalized 0..1 stance fatigue ratio ramping over final ~0.12s before 0.50s expiry. */
  decayRatio: number;
  /** True while player is in post-whiff / expired-guard recovery dip. */
  inWhiffDip: boolean;
  /** Alternating guard tilt parity (0 | 1) flipped on back-to-back 2-hit combo Defends. */
  comboParity: 0 | 1;
  /** Elapsed seconds since the previous successful Defend (0.85s combo re-snap window). */
  sinceLastDefendSec: number;
  /** Remaining duration (s) of the crisp 2-hit combo elastic re-snap spring. */
  comboReSnapRemainingSec: number;
  /** Active foreground clash payoff kind. */
  clashKind: ForegroundClashKind;
  /** Elapsed time (s) in the active foreground clash payoff. */
  clashElapsedSec: number;
  /** Total duration (s) of the active foreground clash payoff. */
  clashDurationSec: number;
  /** True when the active clash absorbed a heavyImpact or Boss signature strike. */
  clashHeavy: boolean;
  /** Player `defenseStreak` snapshot at the clash moment (enhances sparks/rim at >= 3). */
  clashStreak: number;
}

export type StreakMomentumTier = 0 | 1 | 2;

/**
 * Mutable zero-allocation state for Defense Streak momentum framing (`3x STREAK` & `5x+ UNTOUCHABLE`)
 * and smooth `280ms` cool-down extinguishment when a `>= 3` streak breaks.
 */
export interface StreakMomentumState {
  prevStreak: number;
  activeTier: StreakMomentumTier;
  peakTier: StreakMomentumTier;
  visualIntensity: number;
  breakFadeRemainingSec: number;
  edgeMoteAccumSec: number;
}

export interface ScreenFlashState {
  color: string;
  style: 'vignette' | 'edge';
  elapsed: number;
  duration: number;
  maxAlpha: number;
}

export interface DyingEnemyVfx {
  archetype: EnemyArchetype;
  isBoss: boolean;
  elapsed: number;
  duration: number;
}

export interface CameraMotionOffset {
  tx: number;
  ty: number;
  scale: number;
  rot: number;
}

export interface EnemyScreenAnchor {
  x: number;
  footY: number;
  scale: number;
}

export interface EnemyGhostHpState {
  enemyId: string | null;
  ghostHpRatio: number;
  lastHpRatio: number;
  holdSec: number;
}

/**
 * Reusable zero-allocation struct populated by `drawEnemy` each frame with the
 * exact screen-space sprite bounding box and overhead HP/status HUD bottom edge.
 */
export interface RenderedEnemyBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  scale: number;
  hudBottomY: number;
  hpBarTopY: number;
  valid: boolean;
}

/**
 * Reusable zero-allocation state for Boss `'signature'` smash/spell impact VFX overlays.
 */
export interface BossSignatureVfxState {
  active: boolean;
  archetype: EnemyArchetype;
  elapsed: number;
  duration: number;
}
