import type {
  AscensionModifiers,
  BiomeId,
  CampBonuses,
  CampUpgradeDefinition,
  CampUpgradeId,
  DailyHistoryEntry,
  MetaProfile,
  RunSummaryStats,
} from './types';

export const META_PROFILE_VERSION = 1 as const;
export const BASE_MAX_COMPANIONS = 3 as const;

const BIOME_UNLOCK_ORDER: readonly BiomeId[] = [
  'twilight_road',
  'ashen_wastes',
  'iron_citadel',
] as const;

export const CAMP_UPGRADE_DEFINITIONS: readonly CampUpgradeDefinition[] = [
  {
    id: 'starting_scrap',
    name: 'Salvage Cache',
    description: 'Begin every road run with bonus Scrap ready for the Scrap Forge.',
    maxLevel: 3,
    costsByLevel: [1, 2, 3],
    effectLabels: ['+20 Starting Scrap', '+40 Starting Scrap', '+65 Starting Scrap'],
  },
  {
    id: 'extra_loot_choice',
    name: 'Quartermaster Spoils',
    description: 'Drop extra items on even waves and Road Boss victories.',
    maxLevel: 2,
    costsByLevel: [1, 2],
    effectLabels: ['+1 Bonus Drop (Even/Boss)', '+2 Bonus Drops (Even/Boss)'],
  },
  {
    id: 'companion_capacity',
    name: 'Beastmaster Whistle',
    description: 'Expand your active companion roster cap beyond the starter 3 slots.',
    maxLevel: 2,
    costsByLevel: [1, 2],
    effectLabels: ['Max 4 Companions', 'Max 5 Companions'],
  },
  {
    id: 'forge_discount',
    name: 'Master Anvil',
    description: 'Permanently discount all Scrap Forge crafting, rerolls, and boxes.',
    maxLevel: 2,
    costsByLevel: [1, 2],
    effectLabels: ['-10% Forge Costs', '-20% Forge Costs'],
  },
] as const;

export const CAMP_UPGRADES_BY_ID: Readonly<Record<CampUpgradeId, CampUpgradeDefinition>> = {
  starting_scrap: CAMP_UPGRADE_DEFINITIONS[0],
  extra_loot_choice: CAMP_UPGRADE_DEFINITIONS[1],
  companion_capacity: CAMP_UPGRADE_DEFINITIONS[2],
  forge_discount: CAMP_UPGRADE_DEFINITIONS[3],
};

export function createDefaultMetaProfile(): MetaProfile {
  return {
    version: META_PROFILE_VERSION,
    ascensionKeys: 0,
    unlockedBiomeIds: ['twilight_road'],
    highestAscensionByBiome: {
      twilight_road: -1,
      ashen_wastes: -1,
      iron_citadel: -1,
    },
    campUpgrades: {
      starting_scrap: 0,
      extra_loot_choice: 0,
      companion_capacity: 0,
      forge_discount: 0,
    },
    hasSeenTutorial: false,
    lifetimeStats: {
      runsCompleted: 0,
      totalKills: 0,
      perfectParries: 0,
      perfectDodges: 0,
      legendariesForged: 0,
      highestEndlessWave: 0,
    },
    dailyHistory: {},
  };
}

export function getCampUpgradeCost(id: CampUpgradeId, currentLevel: number): number | null {
  const def = CAMP_UPGRADES_BY_ID[id];
  if (!def) return null;
  const safeLevel = Math.max(0, Math.floor(currentLevel));
  if (safeLevel >= def.maxLevel) return null;
  return def.costsByLevel[safeLevel] ?? null;
}

export type PurchaseCampUpgradeResult =
  | {
      ok: true;
      profile: MetaProfile;
      upgradeId: CampUpgradeId;
      newLevel: number;
      cost: number;
    }
  | {
      ok: false;
      profile: MetaProfile;
      upgradeId: CampUpgradeId;
      reason: 'max_level' | 'insufficient_keys';
      cost: number | null;
    };

export function purchaseCampUpgrade(
  profile: MetaProfile,
  id: CampUpgradeId,
): PurchaseCampUpgradeResult {
  const currentLevel = profile.campUpgrades[id] ?? 0;
  const cost = getCampUpgradeCost(id, currentLevel);
  if (cost === null) {
    return {
      ok: false,
      profile,
      upgradeId: id,
      reason: 'max_level',
      cost: null,
    };
  }
  if (profile.ascensionKeys < cost) {
    return {
      ok: false,
      profile,
      upgradeId: id,
      reason: 'insufficient_keys',
      cost,
    };
  }

  const nextLevel = currentLevel + 1;
  return {
    ok: true,
    upgradeId: id,
    newLevel: nextLevel,
    cost,
    profile: {
      ...profile,
      ascensionKeys: profile.ascensionKeys - cost,
      unlockedBiomeIds: [...profile.unlockedBiomeIds],
      highestAscensionByBiome: { ...profile.highestAscensionByBiome },
      campUpgrades: {
        ...profile.campUpgrades,
        [id]: nextLevel,
      },
      lifetimeStats: { ...profile.lifetimeStats },
      dailyHistory: { ...profile.dailyHistory },
    },
  };
}

const STARTING_SCRAP_BY_LEVEL: readonly number[] = [0, 20, 40, 65];
const FORGE_DISCOUNT_BY_LEVEL: readonly number[] = [0, 0.1, 0.2];

export function getCampBonuses(profile: MetaProfile): CampBonuses {
  const scrapLv = Math.max(0, Math.min(3, Math.floor(profile.campUpgrades.starting_scrap ?? 0)));
  const lootLv = Math.max(0, Math.min(2, Math.floor(profile.campUpgrades.extra_loot_choice ?? 0)));
  const compLv = Math.max(0, Math.min(2, Math.floor(profile.campUpgrades.companion_capacity ?? 0)));
  const discLv = Math.max(0, Math.min(2, Math.floor(profile.campUpgrades.forge_discount ?? 0)));

  return {
    startingScrap: STARTING_SCRAP_BY_LEVEL[scrapLv] ?? 0,
    extraLootChoice: lootLv,
    maxCompanions: BASE_MAX_COMPANIONS + compLv,
    forgeDiscountRatio: FORGE_DISCOUNT_BY_LEVEL[discLv] ?? 0,
  };
}

/**
 * Pure Ascension difficulty & reward scaling:
 * - Level 0: Standard baseline (1.0x HP, 1.0x ATK, 0% rarity boost, 1.0x Scrap).
 * - Level 1+: +15% enemy HP and +10% enemy ATK per level, while rare/epic drop
 *   odds (+8% per level, capped at +40%) and Scrap rewards (+15% per level) scale up.
 */
export function getAscensionModifiers(level: number): AscensionModifiers {
  const safeLevel = Math.max(0, Math.floor(level));
  return {
    level: safeLevel,
    enemyHpMultiplier: Math.round((1 + safeLevel * 0.15) * 1000) / 1000,
    enemyDamageMultiplier: Math.round((1 + safeLevel * 0.1) * 1000) / 1000,
    rarityBoost: Math.min(0.4, Math.round(safeLevel * 0.08 * 1000) / 1000),
    scrapRewardMultiplier: Math.round((1 + safeLevel * 0.15) * 1000) / 1000,
  };
}

/**
 * Maximum selectable Ascension Level for a given biome:
 * - Unlocked biome not yet cleared: 0
 * - Cleared at Ascension N: unlocks up to N + 1
 */
export function getMaxUnlockedAscension(profile: MetaProfile, biomeId: BiomeId): number {
  const cleared = profile.highestAscensionByBiome[biomeId] ?? -1;
  return Math.max(0, cleared + 1);
}

/**
 * Updates permanent MetaProfile after defeating a Biome's Wave 5 Road Boss:
 * - Grants `keysEarned` Ascension Keys (default 1)
 * - Unlocks the next Biome Road in sequence
 * - Advances `highestAscensionByBiome[biomeId]`
 * - Accumulates lifetime run statistics
 */
export function recordRunVictory(
  profile: MetaProfile,
  biomeId: BiomeId,
  ascensionLevel: number,
  summary: RunSummaryStats,
): MetaProfile {
  const safeAscension = Math.max(0, Math.floor(ascensionLevel));
  const unlockedSet = new Set<BiomeId>(profile.unlockedBiomeIds);
  unlockedSet.add(biomeId);

  const biomeIdx = BIOME_UNLOCK_ORDER.indexOf(biomeId);
  if (biomeIdx >= 0 && biomeIdx + 1 < BIOME_UNLOCK_ORDER.length) {
    unlockedSet.add(BIOME_UNLOCK_ORDER[biomeIdx + 1]);
  }

  const prevHighest = profile.highestAscensionByBiome[biomeId] ?? -1;
  const keysAwarded = Math.max(1, summary.ascensionKeysEarned);

  return {
    ...profile,
    ascensionKeys: profile.ascensionKeys + keysAwarded,
    unlockedBiomeIds: BIOME_UNLOCK_ORDER.filter((id) => unlockedSet.has(id)),
    highestAscensionByBiome: {
      ...profile.highestAscensionByBiome,
      [biomeId]: Math.max(prevHighest, safeAscension),
    },
    campUpgrades: { ...profile.campUpgrades },
    lifetimeStats: {
      runsCompleted: profile.lifetimeStats.runsCompleted + 1,
      totalKills: profile.lifetimeStats.totalKills + summary.enemiesDefeated,
      perfectParries: profile.lifetimeStats.perfectParries + summary.perfectParries,
      perfectDodges: profile.lifetimeStats.perfectDodges + summary.perfectDodges,
      legendariesForged: profile.lifetimeStats.legendariesForged + summary.legendariesForged,
      highestEndlessWave: Math.max(
        profile.lifetimeStats.highestEndlessWave,
        summary.wavesCleared > 5 ? summary.wavesCleared : 0,
      ),
    },
    dailyHistory: { ...profile.dailyHistory },
  };
}

/**
 * Records partial combat statistics into `lifetimeStats` when ending/abandoning an
 * unfinished run without granting a Boss victory or Ascension Key.
 */
export function recordPartialRunStats(
  profile: MetaProfile,
  summary: RunSummaryStats,
  reachedWave: number = 0,
): MetaProfile {
  return {
    ...profile,
    unlockedBiomeIds: [...profile.unlockedBiomeIds],
    highestAscensionByBiome: { ...profile.highestAscensionByBiome },
    campUpgrades: { ...profile.campUpgrades },
    lifetimeStats: {
      runsCompleted: profile.lifetimeStats.runsCompleted,
      totalKills: profile.lifetimeStats.totalKills + summary.enemiesDefeated,
      perfectParries: profile.lifetimeStats.perfectParries + summary.perfectParries,
      perfectDodges: profile.lifetimeStats.perfectDodges + summary.perfectDodges,
      legendariesForged: profile.lifetimeStats.legendariesForged + summary.legendariesForged,
      highestEndlessWave: Math.max(
        profile.lifetimeStats.highestEndlessWave,
        reachedWave >= 6 ? reachedWave : 0,
      ),
    },
    dailyHistory: { ...profile.dailyHistory },
  };
}

/**
 * Records a Daily Road attempt/clear in `profile.dailyHistory`, preserving the best
 * clear status and wave progress for that dateKey.
 */
export function recordDailyHistoryEntry(
  profile: MetaProfile,
  entry: DailyHistoryEntry,
): MetaProfile {
  const existing = profile.dailyHistory[entry.dateKey];
  const merged: DailyHistoryEntry = existing
    ? {
        ...entry,
        cleared: existing.cleared || entry.cleared,
        wavesCleared: Math.max(existing.wavesCleared, entry.wavesCleared),
        perfectParries: Math.max(existing.perfectParries, entry.perfectParries),
        perfectDodges: Math.max(existing.perfectDodges, entry.perfectDodges),
      }
    : entry;

  return {
    ...profile,
    unlockedBiomeIds: [...profile.unlockedBiomeIds],
    highestAscensionByBiome: { ...profile.highestAscensionByBiome },
    campUpgrades: { ...profile.campUpgrades },
    lifetimeStats: { ...profile.lifetimeStats },
    dailyHistory: {
      ...profile.dailyHistory,
      [entry.dateKey]: merged,
    },
  };
}
