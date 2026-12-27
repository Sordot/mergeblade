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
    normalShakePx: 0.8,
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
    normalShakePx: 1.1,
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
    normalShakePx: 0.9,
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
    normalShakePx: 1.2,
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
  telegraphRingEaseExponent: 1.22,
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
  maxDesktopPx: 5.5,
  maxPortraitPx: 3.5,
  portraitBreakpointPx: 768,
  expDecayRate: 3.4,
  normalDurationSec: 0.12,
  impactDurationSec: 0.14,
  majorDurationSec: 0.16,
  critPunishBasePx: 2.1,
  specialBasePx: 2.8,
  ultimateBasePx: 4.0,
  normalBlockPx: 1.4,
  perfectParryPx: 2.8,
  enemyDefeatedPx: 3.2,
  bossDefeatedPx: 3.5,
  shockDischargePx: 1.8,
  armorCrackedPx: 3.0,
  counterShatteredPx: 3.0,
  playerHitPx: 3.4,
  counterReflectedPx: 3.8,
  waveOutroPx: 3.5,
  guardCrushPx: 4.8,
  bossEnragedPx: 5.2,
} as const;

export const TIMING_TUNING = {
  maxVfxDt: 0.1,
  outroSlowMoSec: 0.42,
  outroSlowMoScale: 0.45,
  enemyFlashHitSec: 0.11,
  enemyFlashCompanionSec: 0.08,
  enemyHitAnimSec: 0.09,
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
  attackLungeY: -4.8,
  attackZoomScale: 0.03,
  dodgeSwayX: -12,
  dodgeSwayY: 2.2,
  dodgeTiltRad: -0.016,
  blockRecoilY: 4.1,
  blockShrinkScale: 0.012,
} as const;

export const TELEGRAPH_TUNING = {
  /** Compact target sweet-spot inner radius (~13–17px at standard 1x scale; ~53% smaller than Slice 4.5). */
  targetRadius: 15,
  /** Compact outer ring contraction span (starts at ~32–40px total radius, snapping into targetRadius). */
  outerExpandRadius: 21,
  sweetSpotBlockSec: 0.23,
  sweetSpotBlockMaxSec: 0.38,
  sweetSpotDodgeSec: 0.26,
  sweetSpotDodgeMaxSec: 0.31,
  windowOpenFlashDurationSec: 0.07,
  highContrastScaleMult: 1.18,
  highContrastStrokeMult: 1.35,
  feintShudderAmp: 2.6,
  colors: {
    blockRing: '#38bdf8',
    blockAccent: '#fde047',
    dodgeRing: '#f43f5e',
    dodgeAccent: '#fda4af',
    feintRing: '#f59e0b',
    feintAccent: '#fef08a',
  },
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
  ambientPoolCount: 26,
  ambientReducedCount: 8,
  maxBurstParticles: 64,
  hitGravityYNorm: 0.55,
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
