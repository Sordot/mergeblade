import {
  GRID_SIZE,
  META_PROFILE_VERSION,
  createDefaultMetaProfile,
  type BiomeId,
  type CompanionSystemState,
  type GridState,
  type ItemInstance,
  type MetaProfile,
  type Rotation,
  type RunSummaryStats,
} from '../engine';

export const META_STORAGE_KEY = 'mergeblade_meta_v1' as const;
export const RUN_STORAGE_KEY = 'mergeblade_run_v1' as const;
export const RUN_SNAPSHOT_VERSION = 1 as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedRunSnapshot {
  version: number;
  biomeId: BiomeId;
  ascensionLevel: number;
  waveNumber: number;
  grid: GridState;
  lootTray: ItemInstance[];
  trayRotations: Record<string, Rotation>;
  companions: CompanionSystemState;
  scrap: number;
  pendingCompanionBoxes: number;
  runStats: RunSummaryStats;
  nextIdSeq: number;
  savedAtIso: string;
}

const VALID_BIOME_IDS = new Set<BiomeId>(['twilight_road', 'ashen_wastes', 'iron_citadel']);

function resolveDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  return window.localStorage;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNonNegInt(value: unknown, fallback: number = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

function toIntOrFallback(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

/**
 * Validates and normalizes parsed JSON into a safe `MetaProfile`.
 * Returns `null` if version mismatches or top-level structure is invalid.
 */
export function parseMetaProfile(raw: unknown): MetaProfile | null {
  if (!isObjectRecord(raw) || raw.version !== META_PROFILE_VERSION) {
    return null;
  }

  const defaults = createDefaultMetaProfile();
  const rawUnlocked = Array.isArray(raw.unlockedBiomeIds)
    ? raw.unlockedBiomeIds.filter(
        (id): id is BiomeId => typeof id === 'string' && VALID_BIOME_IDS.has(id as BiomeId),
      )
    : [];
  if (!rawUnlocked.includes('twilight_road')) {
    rawUnlocked.unshift('twilight_road');
  }

  const rawHighest = isObjectRecord(raw.highestAscensionByBiome)
    ? raw.highestAscensionByBiome
    : {};
  const rawUpgrades = isObjectRecord(raw.campUpgrades) ? raw.campUpgrades : {};
  const rawLifetime = isObjectRecord(raw.lifetimeStats) ? raw.lifetimeStats : {};

  return {
    version: META_PROFILE_VERSION,
    ascensionKeys: toNonNegInt(raw.ascensionKeys, defaults.ascensionKeys),
    unlockedBiomeIds: Array.from(new Set(rawUnlocked)),
    highestAscensionByBiome: {
      twilight_road: Math.max(-1, toIntOrFallback(rawHighest.twilight_road, -1)),
      ashen_wastes: Math.max(-1, toIntOrFallback(rawHighest.ashen_wastes, -1)),
      iron_citadel: Math.max(-1, toIntOrFallback(rawHighest.iron_citadel, -1)),
    },
    campUpgrades: {
      starting_scrap: Math.min(3, toNonNegInt(rawUpgrades.starting_scrap, 0)),
      extra_loot_choice: Math.min(2, toNonNegInt(rawUpgrades.extra_loot_choice, 0)),
      companion_capacity: Math.min(2, toNonNegInt(rawUpgrades.companion_capacity, 0)),
      forge_discount: Math.min(2, toNonNegInt(rawUpgrades.forge_discount, 0)),
    },
    hasSeenTutorial: Boolean(raw.hasSeenTutorial),
    lifetimeStats: {
      runsCompleted: toNonNegInt(rawLifetime.runsCompleted, 0),
      totalKills: toNonNegInt(rawLifetime.totalKills, 0),
      perfectParries: toNonNegInt(rawLifetime.perfectParries, 0),
      perfectDodges: toNonNegInt(rawLifetime.perfectDodges, 0),
      legendariesForged: toNonNegInt(rawLifetime.legendariesForged, 0),
    },
  };
}

export function loadMetaProfile(storage?: StorageLike | null): MetaProfile {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return createDefaultMetaProfile();
  try {
    const raw = store.getItem(META_STORAGE_KEY);
    if (!raw) return createDefaultMetaProfile();
    const parsed = parseMetaProfile(JSON.parse(raw));
    return parsed ?? createDefaultMetaProfile();
  } catch {
    return createDefaultMetaProfile();
  }
}

export function saveMetaProfile(profile: MetaProfile, storage?: StorageLike | null): boolean {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(META_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

function isValidGridSnapshot(value: unknown): value is GridState {
  if (!isObjectRecord(value)) return false;
  if (value.size !== GRID_SIZE) return false;
  if (!Array.isArray(value.cells) || value.cells.length !== GRID_SIZE) return false;
  if (!isObjectRecord(value.items)) return false;
  return value.cells.every((row) => Array.isArray(row) && row.length === GRID_SIZE);
}

export function parseSavedRunSnapshot(raw: unknown): SavedRunSnapshot | null {
  if (!isObjectRecord(raw) || raw.version !== RUN_SNAPSHOT_VERSION) {
    return null;
  }

  if (typeof raw.biomeId !== 'string' || !VALID_BIOME_IDS.has(raw.biomeId as BiomeId)) {
    return null;
  }
  if (!isValidGridSnapshot(raw.grid)) {
    return null;
  }
  if (!Array.isArray(raw.lootTray)) {
    return null;
  }
  if (!isObjectRecord(raw.companions) || !Array.isArray(raw.companions.companions)) {
    return null;
  }

  const rawStats = isObjectRecord(raw.runStats) ? raw.runStats : {};
  const validRarities = new Set(['common', 'uncommon', 'rare', 'epic', 'legendary']);
  const highestRarity =
    typeof rawStats.highestRarity === 'string' && validRarities.has(rawStats.highestRarity)
      ? (rawStats.highestRarity as RunSummaryStats['highestRarity'])
      : 'common';

  return {
    version: RUN_SNAPSHOT_VERSION,
    biomeId: raw.biomeId as BiomeId,
    ascensionLevel: toNonNegInt(raw.ascensionLevel, 0),
    waveNumber: Math.max(1, toNonNegInt(raw.waveNumber, 1)),
    grid: raw.grid,
    lootTray: raw.lootTray as ItemInstance[],
    trayRotations: isObjectRecord(raw.trayRotations)
      ? (raw.trayRotations as Record<string, Rotation>)
      : {},
    companions: raw.companions as unknown as CompanionSystemState,
    scrap: toNonNegInt(raw.scrap, 0),
    pendingCompanionBoxes: toNonNegInt(raw.pendingCompanionBoxes, 0),
    runStats: {
      wavesCleared: toNonNegInt(rawStats.wavesCleared, 0),
      enemiesDefeated: toNonNegInt(rawStats.enemiesDefeated, 0),
      perfectParries: toNonNegInt(rawStats.perfectParries, 0),
      perfectDodges: toNonNegInt(rawStats.perfectDodges, 0),
      guardCrushes: toNonNegInt(rawStats.guardCrushes, 0),
      highestRarity,
      ascensionKeysEarned: toNonNegInt(rawStats.ascensionKeysEarned, 0),
      legendariesForged: toNonNegInt(rawStats.legendariesForged, 0),
    },
    nextIdSeq: Math.max(1, toNonNegInt(raw.nextIdSeq, 1)),
    savedAtIso: typeof raw.savedAtIso === 'string' ? raw.savedAtIso : new Date().toISOString(),
  };
}

export function loadSavedRun(storage?: StorageLike | null): SavedRunSnapshot | null {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(RUN_STORAGE_KEY);
    if (!raw) return null;
    return parseSavedRunSnapshot(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveActiveRun(
  snapshot: SavedRunSnapshot,
  storage?: StorageLike | null,
): boolean {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(RUN_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearSavedRun(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.removeItem(RUN_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
