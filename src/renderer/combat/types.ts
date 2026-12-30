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
  | 'basic_right'
  | 'hero_center'
  | 'ability_crest'
  | 'dot_left'
  | 'companion_right'
  | 'player_vitality';

export type FloatingTextTier =
  | 'basic'
  | 'crit'
  | 'punish'
  | 'punish_crit'
  | 'ability'
  | 'dot'
  | 'companion'
  | 'vitality_heal'
  | 'vitality_shield'
  | 'vitality_hit'
  | 'callout';

export type FloatingTextPipKind =
  | 'none'
  | 'crit_diamond'
  | 'burn_diamond'
  | 'bleed_caret'
  | 'shock_zig'
  | 'companion_chev'
  | 'heal_plus'
  | 'shield_hex';

/**
 * Pre-allocated zero-allocation slot inside the 28-entry Floating Combat Text ring buffer.
 */
export interface FloatingText {
  active: boolean;
  text: string;
  kicker: string;
  lane: FloatingTextLane;
  tier: FloatingTextTier;
  pip: FloatingTextPipKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  color: string;
  rimColor: string;
  fontPx: number;
  strokePx: number;
  popPeakScale: number;
  popDurationSec: number;
  fadeTailSec: number;
  elapsed: number;
  duration: number;
  coalesceKey: string;
  coalescePrefix: string;
  coalesceSuffix: string;
  numericValue: number;
  hasNumericValue: boolean;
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
  slots: FloatingText[];
  overwriteCursor: number;
  activeCount: number;
  verdictBanner: VerdictBanner | null;
  basicLaneCursor: number;
  heroLaneCursor: number;
  dotLaneCursor: number;
  companionLaneCursor: number;
}

export type HitStopTier = 0 | 1 | 2 | 3;

/**
 * Zero-allocation renderer-side visual micro hit-stop state.
 * Never alters `stepCombat` / `tickCombat` or `drawTelegraphOverlay` convergence.
 */
export interface HitStopState {
  remainingSec: number;
  cooldownSec: number;
  releaseSnapSec: number;
  intensity: number;
  activeTier: HitStopTier;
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

/**
 * Reusable zero-allocation state for Road Boss Intro beats, Phase 2 Enrage arena
 * transformation, and On-Road Champion arrival accents.
 */
export interface BossDramaState {
  seenEnemyInstanceId: string | null;
  bossIntroActive: boolean;
  bossIntroElapsedSec: number;
  bossIntroName: string;
  bossIntroKicker: 'ROAD BOSS' | 'ENDLESS BOSS';
  prevEnraged: boolean;
  enrageArenaActive: boolean;
  enrageBurstActive: boolean;
  enrageBurstElapsedSec: number;
  enrageCrestActive: boolean;
  enrageCrestElapsedSec: number;
  enrageEmberAccumSec: number;
  enrageEmberSideParity: boolean;
  championArrivalActive: boolean;
  championArrivalElapsedSec: number;
}

export interface ScreenFlashState {
  color: string;
  style: 'vignette' | 'edge';
  elapsed: number;
  duration: number;
  maxAlpha: number;
}

export type EnemyKoTier = 'standard' | 'champion' | 'boss';

/**
 * Pre-allocated zero-allocation snapshot for the integer horizontal strip-slice
 * obsidian-dissolve KO effect (~320ms standard, ~420ms champion/boss).
 */
export interface KoDissolveState {
  active: boolean;
  archetype: EnemyArchetype;
  tier: EnemyKoTier;
  frameIndex: number;
  x: number;
  y: number;
  size: number;
  footY: number;
  scale: number;
  sliceCount: 8 | 10;
  elapsedSec: number;
  durationSec: number;
}

/**
 * Pre-allocated zero-allocation state for mid-wave road-scroll surge (~340ms)
 * and next-enemy depth stride-in (~240ms).
 */
export interface RoadAdvanceState {
  surgeActive: boolean;
  surgeElapsedSec: number;
  extraScrollDistance: number;
  strideActive: boolean;
  strideElapsedSec: number;
  seenWaveNumber: number;
  seenEnemyKey: string | null;
  hadEnemyInWave: boolean;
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

export type CompanionCastRole = 'attack' | 'defend' | 'heal';
export type CompanionCastLevel = 1 | 2 | 3;

/**
 * Pre-allocated reusable slot in the 6-entry companion battlefield cast ring buffer.
 */
export interface CompanionCastSlot {
  active: boolean;
  role: CompanionCastRole;
  level: CompanionCastLevel;
  slotIndex: number;
  slotCount: number;
  elapsedSec: number;
  durationSec: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  impactSpawned: boolean;
}

export interface CompanionCastPool {
  slots: CompanionCastSlot[];
  overwriteCursor: number;
}
