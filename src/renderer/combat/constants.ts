import type { BiomePalette, Rarity, WeaponVisualArchetype } from '../../engine';
import type { EnemyScreenAnchor, FloatingTextTier } from './types';

export interface WeaponFeelProfile {
  /** Hitstop freeze duration (ms) on normal non-crit hits. */
  hitstopMs: number;
  /** Hitstop freeze duration (ms) on Crit / Punish hits. */
  critHitstopMs: number;
  /** Base screen shake magnitude (px) on normal non-crit hits (0 = rock-steady). */
  normalShakePx: number;
  cameraLungeScale: number;
  cameraShakeScale: number;
  slashArcWidth: number;
  slashArcSpan: number;
  swingDurationSec: number;
  slashStyle: 'flick' | 'slash' | 'cleave' | 'crush' | 'arcane';
}

export const WEAPON_FEEL_PROFILES: Readonly<Record<WeaponVisualArchetype, WeaponFeelProfile>> = {
  dagger: {
    hitstopMs: 0,
    critHitstopMs: 14,
    normalShakePx: 0,
    cameraLungeScale: 0.65,
    cameraShakeScale: 0.85,
    slashArcWidth: 4.6,
    slashArcSpan: 0.68,
    swingDurationSec: 0.22,
    slashStyle: 'flick',
  },
  sword: {
    hitstopMs: 12,
    critHitstopMs: 22,
    normalShakePx: 0,
    cameraLungeScale: 1.0,
    cameraShakeScale: 1.0,
    slashArcWidth: 6.5,
    slashArcSpan: 1.0,
    swingDurationSec: 0.28,
    slashStyle: 'slash',
  },
  axe: {
    hitstopMs: 22,
    critHitstopMs: 34,
    normalShakePx: 0,
    cameraLungeScale: 1.18,
    cameraShakeScale: 1.15,
    slashArcWidth: 8.6,
    slashArcSpan: 1.15,
    swingDurationSec: 0.34,
    slashStyle: 'cleave',
  },
  warhammer: {
    hitstopMs: 34,
    critHitstopMs: 48,
    normalShakePx: 0,
    cameraLungeScale: 1.32,
    cameraShakeScale: 1.32,
    slashArcWidth: 10.5,
    slashArcSpan: 0.9,
    swingDurationSec: 0.4,
    slashStyle: 'crush',
  },
  arcane_staff: {
    hitstopMs: 26,
    critHitstopMs: 40,
    normalShakePx: 0,
    cameraLungeScale: 1.15,
    cameraShakeScale: 1.18,
    slashArcWidth: 9.0,
    slashArcSpan: 1.12,
    swingDurationSec: 0.42,
    slashStyle: 'arcane',
  },
  greatsword: {
    hitstopMs: 42,
    critHitstopMs: 56,
    normalShakePx: 0,
    cameraLungeScale: 1.4,
    cameraShakeScale: 1.42,
    slashArcWidth: 12.0,
    slashArcSpan: 1.26,
    swingDurationSec: 0.46,
    slashStyle: 'cleave',
  },
  unarmed: {
    hitstopMs: 0,
    critHitstopMs: 14,
    normalShakePx: 0,
    cameraLungeScale: 0.8,
    cameraShakeScale: 0.85,
    slashArcWidth: 5.4,
    slashArcSpan: 0.78,
    swingDurationSec: 0.26,
    slashStyle: 'flick',
  },
} as const;

export interface FeelRuntimeConfig {
  hitstopScale: number;
  cameraMotionScale: number;
  cameraShakeScale: number;
  enemyRecoilScale: number;
  telegraphRingEaseExponent: number;
  telegraphRingScale: number;
  feintShudderScale: number;
  windowOpenFlashOpacity: number;
  showApexDebug: boolean;
}

export const DEFAULT_FEEL_CONFIG: Readonly<FeelRuntimeConfig> = {
  hitstopScale: 1.0,
  cameraMotionScale: 1.0,
  cameraShakeScale: 1.0,
  enemyRecoilScale: 1.0,
  telegraphRingEaseExponent: 1.0,
  telegraphRingScale: 1.0,
  feintShudderScale: 1.0,
  windowOpenFlashOpacity: 0.85,
  showApexDebug: false,
} as const;

const liveFeelConfig: FeelRuntimeConfig = { ...DEFAULT_FEEL_CONFIG };

function clampFeelNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.round(Math.min(max, Math.max(min, val)) * 100) / 100;
}

export function getFeelConfig(): Readonly<FeelRuntimeConfig> {
  return liveFeelConfig;
}

export function updateFeelOverrides(partial: Partial<FeelRuntimeConfig>): FeelRuntimeConfig {
  if (partial.hitstopScale !== undefined) {
    liveFeelConfig.hitstopScale = clampFeelNumber(partial.hitstopScale, 0, 2);
  }
  if (partial.cameraMotionScale !== undefined) {
    liveFeelConfig.cameraMotionScale = clampFeelNumber(partial.cameraMotionScale, 0, 2);
  }
  if (partial.cameraShakeScale !== undefined) {
    liveFeelConfig.cameraShakeScale = clampFeelNumber(partial.cameraShakeScale, 0, 2);
  }
  if (partial.enemyRecoilScale !== undefined) {
    liveFeelConfig.enemyRecoilScale = clampFeelNumber(partial.enemyRecoilScale, 0, 1.5);
  }
  if (partial.telegraphRingEaseExponent !== undefined) {
    liveFeelConfig.telegraphRingEaseExponent = clampFeelNumber(
      partial.telegraphRingEaseExponent,
      0.8,
      1.8,
    );
  }
  if (partial.telegraphRingScale !== undefined) {
    liveFeelConfig.telegraphRingScale = clampFeelNumber(partial.telegraphRingScale, 0.6, 1.4);
  }
  if (partial.feintShudderScale !== undefined) {
    liveFeelConfig.feintShudderScale = clampFeelNumber(partial.feintShudderScale, 0, 2);
  }
  if (partial.windowOpenFlashOpacity !== undefined) {
    liveFeelConfig.windowOpenFlashOpacity = clampFeelNumber(partial.windowOpenFlashOpacity, 0, 1);
  }
  if (partial.showApexDebug !== undefined) {
    liveFeelConfig.showApexDebug = Boolean(partial.showApexDebug);
  }
  return { ...liveFeelConfig };
}

export function resetFeelOverrides(): FeelRuntimeConfig {
  Object.assign(liveFeelConfig, DEFAULT_FEEL_CONFIG);
  return { ...liveFeelConfig };
}

export const DEFAULT_BIOME_PALETTE: BiomePalette = {
  skyTop: '#070b16',
  skyMid: '#111c36',
  skyBottom: '#26314c',
  mountainColor: '#0d1527',
  groundTop: '#131926',
  groundBottom: '#080b12',
  roadColor: '#252d3f',
  roadEdgeColor: 'rgba(148, 163, 184, 0.34)',
  laneColor: 'rgba(226, 232, 240, 0.22)',
  accentColor: '#fbbf24',
};

export const RARITY_GLOW: Record<Rarity, string> = {
  common: '#cbd5e1',
  uncommon: '#34d399',
  rare: '#60a5fa',
  epic: '#c084fc',
  legendary: '#fbbf24',
};

export const VIEWPORT_REF_HEIGHT = 640;
export const REF_SCALE_MIN = 0.75;
export const REF_SCALE_MAX = 1.45;
export const MAX_BACKING_DPR = 2;

export const ROAD_PERSPECTIVE = {
  horizonYFrac: 0.36,
  meleeFootYFrac: 0.69,
  parallaxFactor: 0.35,
  silhouetteCount: 6,
  segmentCount: 7,
} as const;

/** Minimum interval (s) between standard hitstops so rapid bursts never chain freezes. */
export const HITSTOP_COOLDOWN_SEC = 0.22;

export const HITSTOP_TUNING = {
  ultimate: 0.048,
  special: 0.036,
  punish: 0.022,
  crit: 0.022,
  perfectParry: 0.045,
  perfectDodge: 0.032,
  guardCrush: 0.055,
  comboDefended: 0.036,
  counterReflected: 0.042,
  counterShattered: 0.044,
  enemyDefeated: 0.042,
  bossDefeated: 0.056,
  shockDischarge: 0.022,
  waveOutro: 0.065,
  armorCracked: 0.038,
  bossEnraged: 0.055,
} as const;

export const SHAKE_TUNING = {
  maxDesktopPx: 2.6,
  maxPortraitPx: 1.8,
  portraitBreakpointPx: 768,
  expDecayRate: 3.6,
  normalDurationSec: 0.08,
  impactDurationSec: 0.09,
  majorDurationSec: 0.115,
  critPunishBasePx: 0.85,
  specialBasePx: 1.05,
  ultimateBasePx: 1.75,
  normalBlockPx: 0.55,
  perfectParryPx: 1.25,
  enemyDefeatedPx: 1.35,
  bossDefeatedPx: 1.5,
  shockDischargePx: 0.75,
  armorCrackedPx: 1.2,
  counterShatteredPx: 1.2,
  playerHitPx: 1.4,
  counterReflectedPx: 1.6,
  waveOutroPx: 1.5,
  guardCrushPx: 2.2,
  bossSignatureImpactPx: 2.4,
  bossEnragedPx: 2.5,
} as const;

export const TIMING_TUNING = {
  maxVfxDt: 0.1,
  outroSlowMoSec: 0.42,
  outroSlowMoScale: 0.45,
  enemyFlashHitSec: 0.11,
  enemyFlashCompanionSec: 0.08,
  enemyHitAnimSec: 0.085,
  enemyRecoilDurationSec: 0.085,
  enemyStrikeAnimSec: 0.16,
  enemyStrikeFollowSplitSec: 0.075,
  enemySignatureStrikeAnimSec: 0.2,
  enemySignatureStrikeFollowSplitSec: 0.1,
  bossSignatureVfxDurationSec: 0.28,
  enemyWeaponStaggerAnimSec: 0.18,
  enemyBreakStaggerAnimSec: 0.26,
  enemyGhostHoldSec: 0.16,
  enemyGhostDrainRate: 0.85,
  bobSpeedMarching: 7.2,
  bobSpeedIdle: 1.8,
  dyingEnemyDurationSec: 0.36,
  waveOutroTotalSec: 1.2,
} as const;

export const CAMERA_TUNING = {
  shakeFreqX: 68,
  shakeFreqY: 53,
  shakeYRatio: 0.75,
  reducedMotionShakeScale: 0.25,
  attackStrengthBasic: 0.42,
  attackStrengthSpecial: 0.75,
  attackStrengthUltimate: 1.0,
  attackLungeY: -3.3,
  attackZoomScale: 0.02,
  dodgeSwayX: -8.2,
  dodgeSwayY: 1.5,
  dodgeTiltRad: -0.011,
  blockRecoilY: 2.8,
  blockShrinkScale: 0.008,
} as const;

export const TELEGRAPH_TUNING = {
  /** Minimalist static finish-line Target Ring radius (12px at 1.0x scale). */
  targetRadius: 12,
  /** Closing Timing Ring start offset (12 + 26 = 38px outer start converging onto 12px). */
  outerExpandRadius: 26,
  /** Unified Perfect Defend timing window (0.28s base, 0.43s hard cap). */
  sweetSpotDefendSec: 0.28,
  sweetSpotDefendMaxSec: 0.43,
  /** One-shot binary window-open snap pulse (1.16x over 55ms, disabled under reducedMotion). */
  windowOpenSnapDurationSec: 0.055,
  windowOpenSnapScale: 1.16,
  /** Ghosted outer echo ring offset & twin-pip pulse cadence for Hit 1 of 2-hit combos. */
  comboEchoOffsetPx: 4.8,
  comboPulseCadenceSec: 0.18,
  highContrastScaleMult: 1.15,
  /** Subtle feint tension tremor cap (<= 1.0px). */
  feintShudderAmp: 0.65,
} as const;

export const FLOATING_TEXT_TUNING = {
  maxActiveDamageNumbers: 5,
  tickCoalesceWindowSec: 0.18,
  minLaneSeparationYNorm: 24 / VIEWPORT_REF_HEIGHT, // >= 24px vertical separation at 640px ref height
  fadeStartProgress: 0.65,
  fadeTailSpan: 0.35,
  popInDurationSec: 0.085,
  verdictYFrac: 0.74,
  verdictPeakProtectSec: 0.18,
  outlineColor: '#08050e',
  shadowOffsetPx: 2,
  tierFontPx: {
    major: 25,
    crit: 23,
    standard: 18,
    micro: 13.5,
  } as Record<FloatingTextTier, number>,
  tierStrokePx: {
    major: 5.5,
    crit: 5.2,
    standard: 4.8,
    micro: 4.5,
  } as Record<FloatingTextTier, number>,
} as const;

export const PARTICLE_TUNING = {
  /** Dampened ambient biome weather pool (~58% fewer particles than legacy 26). */
  ambientPoolCount: 11,
  /** Extra-calm cap for visually busy biomes (Frostspire Keep snow / Ashen Wastes embers). */
  ambientDenseBiomeCount: 9,
  /** Disabled under reducedMotion for zero background visual noise. */
  ambientReducedCount: 0,
  ambientAlphaMin: 0.16,
  ambientAlphaMax: 0.34,
  ambientSizeMinPx: 1.0,
  ambientSizeMaxPx: 2.5,
  /** Attenuates ambient particles drifting across the central enemy/telegraph silhouette band. */
  ambientCenterCorridorAttenuation: 0.35,
  maxBurstParticles: 64,
  hitGravityYNorm: 0.55,
} as const;

export const GUARD_CLASH_TUNING = {
  /** Snappy easeOutCubic guard raise duration (~65ms). */
  raiseSnapSec: 0.065,
  /** Mirrors engine anti-turtle stance cap (read-only visual timing reference). */
  maxStanceSec: 0.5,
  /** Final ~0.12s before 0.50s stance expiry visually dips & cools the raised guard. */
  decayLeadSec: 0.12,
  /** Back-to-back Defend within 0.85s triggers alternating 2-hit combo re-snap. */
  comboReSnapWindowSec: 0.85,
  /** Crisp elastic re-brace spring duration on 2-hit combo re-snap. */
  comboReSnapDurationSec: 0.11,
  /** Perfect Defend obsidian-gold cross-star clash flash duration (~150ms). */
  perfectClashDurationSec: 0.15,
  /** Perfect Defend upward counter-ready deflection kick duration (~95ms). */
  perfectKickDurationSec: 0.095,
  /** Early Block heavy steel brace recoil duration (~130ms). */
  earlyBlockDurationSec: 0.13,
  /** Heavy / Boss signature Early Block recoil depth multiplier (+40%). */
  earlyBlockHeavyStrainMult: 1.4,
  /** Guard Shatter fractured obsidian-crimson ward flash duration (~170ms). */
  guardShatterDurationSec: 0.17,
  /** Guard Shatter staggered weapon drop duration (~180ms). */
  guardShatterDropDurationSec: 0.18,
  /** Combo-safe reticle clearance floor: foreground clash VFX stays strictly at y >= h * 0.58. */
  lowerBandMinYFrac: 0.58,
  /** Streak threshold that boosts Perfect Defend sparks (+4) & bottom-corner gold rim-glints. */
  streakBoostThreshold: 3,
} as const;

export const STREAK_MOMENTUM_TUNING = {
  tier1MinStreak: 3,
  tier2MinStreak: 5,
  /** Smooth desaturation + fade-out duration when dropping from `>= 3` to `0`. */
  breakFadeDurationSec: 0.28,
  /** Maximum outer viewport margin occupied by corner framing (keeps central >= 76% clear). */
  maxOuterEdgeFrac: 0.12,
  /** Subtle low-alpha stepped outer edge bar ceilings (zero per-frame gradients). */
  tier1EdgeAlpha: 0.085,
  tier2EdgeAlpha: 0.145,
  /** Ultra-sparse rising gold dust mote cadence at Tier 2 (`<= 2/sec`, disabled under reducedMotion). */
  edgeMoteIntervalSec: 0.56,
  /** Smoothed visual intensity ramp rate (1/s). */
  intensityRampRate: 5.5,
} as const;

/**
 * Computes a viewport-height-based reference scale (capped cleanly for large displays)
 * so enemy size, road perspective, telegraph rings, and weapon rig preserve strict
 * gameplay parity across phones, tablets, and widescreen desktop monitors.
 */
export function getRefScale(h: number): number {
  return Math.min(REF_SCALE_MAX, Math.max(REF_SCALE_MIN, h / VIEWPORT_REF_HEIGHT));
}

export function getEnemyScreenAnchor(
  w: number,
  h: number,
  distance: number,
): EnemyScreenAnchor {
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;
  const meleeFootY = h * ROAD_PERSPECTIVE.meleeFootYFrac;
  const progress = 1 - Math.min(1, Math.max(0, distance));
  const persp = Math.pow(progress, 1.45);
  const footY = horizonY + 14 + (meleeFootY - (horizonY + 14)) * persp;
  const scale = (0.26 + persp * 0.74) * getRefScale(h);
  return { x: w * 0.5, footY, scale };
}
