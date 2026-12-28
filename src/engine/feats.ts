import {
  ENDLESS_WALKER_TARGET_WAVE,
  type BiomeId,
  type FeatDefinition,
  type FeatId,
  type MetaProfile,
  type RunSummaryStats,
  type UiThemeDefinition,
  type UiThemeId,
} from './types';

export const MASTERY_FEATS: readonly FeatDefinition[] = [
  {
    id: 'first_blood',
    name: 'First Blood',
    description: 'Clear Twilight Road (Ascension 0+).',
    icon: '⚔️',
  },
  {
    id: 'untouchable',
    name: 'Untouchable',
    description: 'Land 10+ Perfect Defends in a single run.',
    icon: '🛡️',
  },
  {
    id: 'ghost_step',
    name: 'Blade Dancer',
    description: 'Land 20+ Perfect Defends in a single run.',
    icon: '💨',
  },
  {
    id: 'master_forger',
    name: 'Master Forger',
    description: 'Merge or craft a Legendary item.',
    icon: '🔨',
  },
  {
    id: 'synergy_architect',
    name: 'Synergy Architect',
    description: 'Activate 6+ simultaneous adjacency synergies in your backpack.',
    icon: '⚡',
  },
  {
    id: 'citadel_conqueror',
    name: 'Citadel Conqueror',
    description: 'Clear Iron Citadel at Ascension 2 or higher.',
    icon: '🏰',
  },
  {
    id: 'endless_walker',
    name: 'Endless Walker',
    description: `Reach Wave ${ENDLESS_WALKER_TARGET_WAVE} in Endless Road.`,
    icon: '∞',
  },
  {
    id: 'class_master',
    name: 'Class Master',
    description: 'Clear a 10-wave run with all 3 Hero Classes.',
    icon: '👑',
  },
] as const;

export const MASTERY_FEATS_BY_ID: Readonly<Record<FeatId, FeatDefinition>> = Object.fromEntries(
  MASTERY_FEATS.map((feat) => [feat.id, feat]),
) as Record<FeatId, FeatDefinition>;

export const VALID_FEAT_IDS: ReadonlySet<FeatId> = new Set(MASTERY_FEATS.map((f) => f.id));

export const UI_THEMES: readonly UiThemeDefinition[] = [
  {
    id: 'twilight_slate',
    name: 'Obsidian & Gold',
    description: 'Purplish-black obsidian stone fractured with shining gold veins.',
    requiredFeats: 0,
  },
  {
    id: 'gilded_forge',
    name: 'Gilded Forge',
    description: 'Warm molten-gold veins and ember-lit obsidian furnace trim.',
    requiredFeats: 2,
  },
  {
    id: 'obsidian_citadel',
    name: 'Abyssal Crown',
    description: 'Deep royal-violet obsidian stone with luminous crimson-gold veins.',
    requiredFeats: 5,
  },
] as const;

export const UI_THEMES_BY_ID: Readonly<Record<UiThemeId, UiThemeDefinition>> = {
  twilight_slate: UI_THEMES[0],
  gilded_forge: UI_THEMES[1],
  obsidian_citadel: UI_THEMES[2],
} as const;

export interface FeatEvaluationContext {
  biomeId?: BiomeId;
  ascensionLevel?: number;
  victory?: boolean;
  waveReached?: number;
  runStats?: RunSummaryStats;
  activeSynergyCount?: number;
  hasLegendaryItem?: boolean;
}

export interface FeatEvaluationResult {
  profile: MetaProfile;
  newlyUnlocked: FeatDefinition[];
}

function isFeatEarned(
  featId: FeatId,
  profile: MetaProfile,
  ctx: FeatEvaluationContext,
): boolean {
  switch (featId) {
    case 'first_blood':
      return (
        (profile.highestAscensionByBiome.twilight_road ?? -1) >= 0 ||
        (ctx.biomeId === 'twilight_road' && Boolean(ctx.victory))
      );
    case 'untouchable':
      return (ctx.runStats?.perfectParries ?? 0) >= 10;
    case 'ghost_step':
      return (
        (ctx.runStats?.perfectParries ?? 0) >= 20 ||
        (ctx.runStats?.perfectDodges ?? 0) >= 10
      );
    case 'master_forger':
      return (
        profile.lifetimeStats.legendariesForged > 0 ||
        (ctx.runStats?.legendariesForged ?? 0) > 0 ||
        ctx.runStats?.highestRarity === 'legendary' ||
        Boolean(ctx.hasLegendaryItem)
      );
    case 'synergy_architect':
      return (ctx.activeSynergyCount ?? 0) >= 6;
    case 'citadel_conqueror':
      return (
        (profile.highestAscensionByBiome.iron_citadel ?? -1) >= 2 ||
        (ctx.biomeId === 'iron_citadel' &&
          (ctx.ascensionLevel ?? 0) >= 2 &&
          Boolean(ctx.victory))
      );
    case 'endless_walker':
      return (
        profile.lifetimeStats.highestEndlessWave >= ENDLESS_WALKER_TARGET_WAVE ||
        (ctx.waveReached ?? 0) >= ENDLESS_WALKER_TARGET_WAVE
      );
    case 'class_master':
      return (
        profile.clearedClassIds.includes('vanguard') &&
        profile.clearedClassIds.includes('skirmisher') &&
        profile.clearedClassIds.includes('runesmith')
      );
  }
}

/**
 * Pure, idempotent Mastery Feat evaluator. Checks all 8 feats against the current
 * `MetaProfile` and optional run context, unlocking any newly earned feats without
 * duplicating existing ones. Returns the original `profile` reference if unchanged.
 */
export function evaluateFeats(
  profile: MetaProfile,
  context: FeatEvaluationContext = {},
): FeatEvaluationResult {
  const existing = new Set<FeatId>(profile.unlockedFeatIds);
  const newlyUnlocked: FeatDefinition[] = [];

  for (const feat of MASTERY_FEATS) {
    if (existing.has(feat.id)) continue;
    if (isFeatEarned(feat.id, profile, context)) {
      existing.add(feat.id);
      newlyUnlocked.push(feat);
    }
  }

  if (newlyUnlocked.length === 0) {
    return { profile, newlyUnlocked: [] };
  }

  const orderedFeats = MASTERY_FEATS.map((f) => f.id).filter((id) => existing.has(id));
  return {
    newlyUnlocked,
    profile: {
      ...profile,
      unlockedBiomeIds: [...profile.unlockedBiomeIds],
      unlockedClassIds: [...profile.unlockedClassIds],
      clearedClassIds: [...profile.clearedClassIds],
      highestAscensionByBiome: { ...profile.highestAscensionByBiome },
      campUpgrades: { ...profile.campUpgrades },
      lifetimeStats: { ...profile.lifetimeStats },
      dailyHistory: { ...profile.dailyHistory },
      discoveredItemIds: [...profile.discoveredItemIds],
      discoveredEnemyIds: [...profile.discoveredEnemyIds],
      runHistory: [...profile.runHistory],
      unlockedFeatIds: orderedFeats,
    },
  };
}

export function isUiThemeUnlocked(profile: MetaProfile, themeId: UiThemeId): boolean {
  const def = UI_THEMES_BY_ID[themeId];
  if (!def) return false;
  return profile.unlockedFeatIds.length >= def.requiredFeats;
}

export function getUnlockedUiThemes(profile: MetaProfile): UiThemeDefinition[] {
  const featCount = profile.unlockedFeatIds.length;
  return UI_THEMES.filter((theme) => featCount >= theme.requiredFeats);
}
