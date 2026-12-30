import type { BiomeId, BiomePalette, Rarity, WeaponVisualArchetype } from '../../engine';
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
  surfaceCourseCount: 12,
  timberCourseCount: 14,
  centerSafeCorridorFrac: 0.56,
  horizonFogTopSpanFrac: 0.22,
} as const;

export type RoadSurfaceStyle =
  | 'obsidian_flagstones'
  | 'timber_causeway'
  | 'volcanic_basalt'
  | 'frosted_flagstones'
  | 'citadel_plates';

export interface BiomeRoadProfile {
  readonly biomeId: BiomeId;
  readonly surfaceStyle: RoadSurfaceStyle;
  /** Three stepped ground-plane bands below horizonY (zero createLinearGradient). */
  readonly vergeGroundBands: readonly [string, string, string];
  /** Alternating perspective course base colors (kept intentionally deep/dark). */
  readonly courseColors: readonly [string, string];
  /** Low-luminance, low-noise central combat corridor color (< 0.025 relative luminance). */
  readonly centerCorridorColor: string;
  readonly centerCorridorAlpha: number;
  /** Recessed mortar, plank gap, basalt fracture, or plate grid seam color. */
  readonly seamColor: string;
  /** Restrained top-edge bevel highlight on outer course slabs/planks. */
  readonly bevelHighlightColor: string;
  /** Primary shoulder curb block / stringer / basalt ridge / snow base / steel trim color. */
  readonly curbBaseColor: string;
  /** Outer curb accent (silver-lavender rim / moss tuft / magma vein / frost ridge / gold inlay). */
  readonly curbHighlightColor: string;
  /** Secondary curb detail (dark-moss pip / iron bolt / deep ember / snow shadow / bronze-gold rail). */
  readonly curbSecondaryColor: string;
  /** Stepped top-of-road atmospheric fog bands blending cleanly into each 320x160 biome vista. */
  readonly horizonFogBands: readonly [string, string, string];
}

export const BIOME_ROAD_PROFILES: Readonly<Record<BiomeId, BiomeRoadProfile>> = {
  twilight_road: {
    biomeId: 'twilight_road',
    surfaceStyle: 'obsidian_flagstones',
    vergeGroundBands: ['#131926', '#0e131e', '#080b12'],
    courseColors: ['#1b162c', '#161224'],
    centerCorridorColor: '#0d0917',
    centerCorridorAlpha: 0.52,
    seamColor: '#08050e',
    bevelHighlightColor: '#2d2246',
    curbBaseColor: '#231c38',
    curbHighlightColor: '#7c72a0',
    curbSecondaryColor: '#233a2e',
    horizonFogBands: ['#242e49', '#1b2238', '#15192c'],
  },
  blighted_mire: {
    biomeId: 'blighted_mire',
    surfaceStyle: 'timber_causeway',
    vergeGroundBands: ['#12241d', '#0c1914', '#07110d'],
    courseColors: ['#1e1b16', '#181512'],
    centerCorridorColor: '#0c0d0b',
    centerCorridorAlpha: 0.5,
    seamColor: '#070b0a',
    bevelHighlightColor: '#2b261e',
    curbBaseColor: '#14120f',
    curbHighlightColor: '#354f3c',
    curbSecondaryColor: '#64748b',
    horizonFogBands: ['#1a3d31', '#132d24', '#0e211b'],
  },
  ashen_wastes: {
    biomeId: 'ashen_wastes',
    surfaceStyle: 'volcanic_basalt',
    vergeGroundBands: ['#1e110d', '#150c09', '#0d0706'],
    courseColors: ['#161015', '#1f151b'],
    centerCorridorColor: '#0c080b',
    centerCorridorAlpha: 0.58,
    seamColor: '#08050e',
    bevelHighlightColor: '#2c1e26',
    curbBaseColor: '#120b0f',
    curbHighlightColor: '#ea580c',
    curbSecondaryColor: '#b45309',
    horizonFogBands: ['#4c1a10', '#2e120d', '#1c0c0b'],
  },
  frostspire_keep: {
    biomeId: 'frostspire_keep',
    surfaceStyle: 'frosted_flagstones',
    vergeGroundBands: ['#13273d', '#0d1c2d', '#08121f'],
    courseColors: ['#131829', '#1b233a'],
    centerCorridorColor: '#0b0f1c',
    centerCorridorAlpha: 0.52,
    seamColor: '#080c17',
    bevelHighlightColor: '#283654',
    curbBaseColor: '#94a3b8',
    curbHighlightColor: '#cbd5e1',
    curbSecondaryColor: '#475569',
    horizonFogBands: ['#204468', '#17314d', '#112338'],
  },
  iron_citadel: {
    biomeId: 'iron_citadel',
    surfaceStyle: 'citadel_plates',
    vergeGroundBands: ['#151324', '#0e0c1a', '#080710'],
    courseColors: ['#120c1d', '#1c142c'],
    centerCorridorColor: '#0d0816',
    centerCorridorAlpha: 0.56,
    seamColor: '#08050e',
    bevelHighlightColor: '#2c2044',
    curbBaseColor: '#1b152a',
    curbHighlightColor: '#ca8a04',
    curbSecondaryColor: '#a16207',
    horizonFogBands: ['#2c204c', '#1e1636', '#150f26'],
  },
} as const;

/** Anti-chatter cooldown (s) after a visual micro hit-stop ends (allows strictly higher-tier override). */
export const HITSTOP_COOLDOWN_SEC = 0.12;

export const HITSTOP_TUNING = {
  /** Tier 0 (0ms): Basic swings, elemental DOT ticks, companion bolts, and Flurry ticks 0-3 never freeze. */
  tier0BasicSec: 0,
  /** Tier 1 (30ms): Standard Crit or 1.5x Punish counter. */
  tier1CritOrPunishSec: 0.03,
  /** Tier 2 (42ms): Weapon Special, Punish+Crit combo, or 5th Flurry finisher. */
  tier2SpecialOrFinisherSec: 0.042,
  /** Tier 3 (55ms): Vanguard Knockdown, Runesmith Lightning Strike, Champion/Boss KO, or Boss Phase 2 Enrage. */
  tier3UltimateOrBossSec: 0.055,
  /** Anti-chatter cooldown (120ms) blocking lower/equal-tier triggers while permitting strictly higher overrides. */
  antiChatterCooldownSec: 0.12,
  /** Crisp 70ms damped directional recoil release snap (1.5-2.5px) on freeze exit. */
  releaseSnapDurationSec: 0.07,
  releaseSnapMinPx: 1.5,
  releaseSnapMaxPx: 2.5,
  // Named aliases matching tiered durations
  ultimate: 0.055,
  special: 0.042,
  punish: 0.03,
  crit: 0.03,
  punishCrit: 0.042,
  flurryFinisher: 0.042,
  perfectParry: 0.042,
  guardCrush: 0.055,
  comboDefended: 0.042,
  counterReflected: 0.042,
  counterShattered: 0.042,
  enemyDefeated: 0,
  championDefeated: 0.055,
  bossDefeated: 0.055,
  shockDischarge: 0,
  waveOutro: 0.055,
  armorCracked: 0.042,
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
  /** Pre-allocated ring buffer capacity (0 per-hit allocations; recycles oldest slot cleanly on overflow). */
  maxSlots: 28,
  /** Coalesce window (s) for rapid same-lane DOT/sustain/player-hit micro-ticks. */
  tickCoalesceWindowSec: 0.18,
  /** Anti-overlap scan window (s), vertical/horizontal collision thresholds, and nudge step (px). */
  antiOverlapWindowSec: 0.15,
  antiOverlapMinDyPx: 20,
  antiOverlapMinDxPx: 34,
  antiOverlapNudgeYPx: 18,
  antiOverlapJitterXPx: 10,
  /** Hard minimum font size floor (px) across all floating text tiers and kickers. */
  minFontPx: 12,
  /** Reduced-motion steady upward drift velocity (px/s). */
  reducedMotionDriftVyPx: -26,
  /** Deterministic 5-hit Skirmisher Shadow Flurry horizontal fan offsets around enemy center (px). */
  flurryFanOffsetsPx: [-56, -28, 0, 28, 56] as readonly number[],
  fadeStartProgress: 0.65,
  fadeTailSpan: 0.35,
  popInDurationSec: 0.11,
  verdictYFrac: 0.74,
  verdictPeakProtectSec: 0.18,
  outlineColor: '#08050e',
  shadowOffsetPx: 2,
  tierFontPx: {
    basic: 15,
    crit: 20,
    punish: 20,
    punish_crit: 23,
    ability: 22,
    dot: 12.5,
    companion: 13.5,
    vitality_heal: 14,
    vitality_shield: 13.5,
    vitality_hit: 16,
    callout: 16,
  } as Record<FloatingTextTier, number>,
  tierStrokePx: {
    basic: 3.6,
    crit: 4.2,
    punish: 4.2,
    punish_crit: 4.5,
    ability: 4.4,
    dot: 3.5,
    companion: 3.5,
    vitality_heal: 3.6,
    vitality_shield: 3.6,
    vitality_hit: 4.0,
    callout: 4.0,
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

export const BOSS_DRAMA_TUNING = {
  /** Total duration of the Wave 10 / Endless Road Boss intro beat (~0.95s). */
  bossIntroDurationSec: 0.95,
  /** Initial weighty arrival settle & dust ring duration (~360ms). */
  bossIntroSettleDurationSec: 0.36,
  /** Boss title crest visible window (auto-yields immediately on telegraph). */
  bossIntroTitleStartSec: 0.08,
  bossIntroTitleEndSec: 0.9,
  bossIntroTitleFadeInSec: 0.14,
  bossIntroTitleFadeOutSec: 0.18,
  /** Maximum upper sky/horizon dim opacity during Boss arrival. */
  bossIntroHorizonMaxAlpha: 0.28,
  /** One-shot Phase 2 Enrage shockwave duration (~560ms). */
  enrageBurstDurationSec: 0.56,
  /** Phase 2 Enrage callout crest duration (~750ms, auto-yields on telegraph). */
  enrageCrestDurationSec: 0.75,
  /** Restrained persistent crimson-obsidian sky/horizon tint alpha ceiling. */
  enrageSkyMaxAlpha: 0.14,
  /** Sparse outer-margin crimson-gold ember cadence (<= 3/sec, disabled under reducedMotion). */
  enrageEmberIntervalSec: 0.36,
  /** Brief Champion arrival gold dust ring flare (~320ms). */
  championArrivalDurationSec: 0.32,
} as const;

export const ELEMENTAL_KO_TUNING = {
  /** Standard mob integer strip-slice KO dissolve duration (~320ms). */
  koStandardDurationSec: 0.32,
  /** Champion & Road Boss integer strip-slice KO dissolve duration (~420ms). */
  koEliteDurationSec: 0.42,
  /** Stationary opacity fade duration under reducedMotion (~220ms). */
  koReducedDurationSec: 0.22,
  /** Initial high-contrast white-gold death snap window (0..70ms). */
  koSnapFlashSec: 0.07,
  /** Integer horizontal slice counts for 64x64 sprite frames. */
  koStandardSlices: 8 as const,
  koEliteSlices: 10 as const,
  /** Mid-wave road-scroll surge duration (~340ms) and peak multiplier delta (1.0x -> 2.4x -> 1.0x). */
  roadSurgeDurationSec: 0.34,
  roadSurgePeakExtraMult: 1.4,
  /** Base forward scroll velocity factor integrated during the 340ms surge. */
  roadSurgeBaseRate: 0.85,
  /** Peak window (s) during which subtle outer-10% edge speed-lines appear (~180ms). */
  roadSpeedLineWindowSec: 0.18,
  roadSpeedLineMaxAlpha: 0.16,
  roadOuterMarginFrac: 0.1,
  /** Next-enemy perspective depth stride-in (~240ms from 0.76x -> 1.0x scale). */
  enemyStrideDurationSec: 0.24,
  enemyStrideReducedFadeSec: 0.15,
  enemyStrideStartScale: 0.76,
  enemyStrideDepthLiftPx: 22,
} as const;

export const COMPANION_VFX_TUNING = {
  maxCasts: 6,
  launchYFrac: 0.89,
  maxSlotPitchPx: 96,
  slotPitchWidthFrac: 0.14,
  attackDurationSec: 0.3,
  attackImpactSplitRatio: 0.66,
  attackReducedDurationSec: 0.22,
  defendDurationSec: 0.36,
  defendReducedDurationSec: 0.24,
  defendMinYFrac: 0.64,
  healDurationSec: 0.42,
  healReducedDurationSec: 0.26,
  healMinYFrac: 0.66,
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
