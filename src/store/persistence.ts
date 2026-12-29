import {
  BIOME_UNLOCK_ORDER,
  GRID_SIZE,
  MAX_RUN_HISTORY,
  META_PROFILE_VERSION,
  VALID_FEAT_IDS,
  createDefaultMetaProfile,
  type BiomeId,
  type CompanionSystemState,
  type DailyChallengeConfig,
  type DailyHistoryEntry,
  type FeatId,
  type GridState,
  type HeroClassId,
  type ItemInstance,
  type MetaProfile,
  type Rarity,
  type RoadChoice,
  type Rotation,
  type RunHistoryEntry,
  type RunMode,
  type RunSummaryStats,
  type UiThemeId,
} from '../engine';

export const META_STORAGE_KEY = 'mergeblade_meta_v1' as const;
export const RUN_STORAGE_KEY = 'mergeblade_run_v1' as const;
export const SETTINGS_STORAGE_KEY = 'mergeblade_settings_v1' as const;
export const RUN_SNAPSHOT_VERSION = 1 as const;
export const SETTINGS_VERSION = 1 as const;
export const SAVE_EXPORT_VERSION = 1 as const;

export type KeybindAction = 'attack' | 'defend' | 'special' | 'ultimate' | 'backpack';

export type KeybindMap = Record<KeybindAction, string>;

export interface UserSettings {
  version: number;
  reducedMotion: boolean;
  highContrastTelegraphs: boolean;
  hapticsEnabled: boolean;
  sfxVolume: number;
  muted: boolean;
  bgmVolume: number;
  bgmMuted: boolean;
  uiTheme: UiThemeId;
  keybinds: KeybindMap;
}

export interface SaveExportBundle {
  version: number;
  exportedAtIso: string;
  meta: MetaProfile;
  settings: UserSettings;
}

export const DEFAULT_KEYBINDS: Readonly<KeybindMap> = {
  attack: 'Space',
  defend: 'Shift',
  special: 'e',
  ultimate: 'q',
  backpack: 'b',
};

const DISALLOWED_KEYBIND_TOKENS = new Set([
  'Escape',
  'Tab',
  'Meta',
  'OS',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Unidentified',
]);

const NAMED_KEYBIND_ALIASES: Readonly<Record<string, string>> = {
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  shift: 'Shift',
  shiftleft: 'Shift',
  shiftright: 'Shift',
  control: 'Control',
  controlleft: 'Control',
  controlright: 'Control',
  ctrl: 'Control',
  alt: 'Alt',
  altleft: 'Alt',
  altright: 'Alt',
  enter: 'Enter',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
};

export function normalizeKeybindToken(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (raw === ' ') return 'Space';
  const trimmed = raw.trim();
  if (!trimmed || DISALLOWED_KEYBIND_TOKENS.has(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (NAMED_KEYBIND_ALIASES[lower]) {
    return NAMED_KEYBIND_ALIASES[lower];
  }
  if (trimmed.length === 1 && /^[\x21-\x7e]$/.test(trimmed)) {
    return lower;
  }
  return null;
}

export function matchesKeybind(
  event: { key: string; code?: string },
  boundToken: string,
): boolean {
  if (!boundToken) return false;
  if (boundToken === 'Space') {
    return event.code === 'Space' || event.key === ' ';
  }
  if (boundToken === 'Shift') {
    return event.key === 'Shift' || event.code === 'ShiftLeft' || event.code === 'ShiftRight';
  }
  if (boundToken === 'Control') {
    return event.key === 'Control' || event.code === 'ControlLeft' || event.code === 'ControlRight';
  }
  if (boundToken === 'Alt') {
    return event.key === 'Alt' || event.code === 'AltLeft' || event.code === 'AltRight';
  }
  if (boundToken.length === 1) {
    return event.key.toLowerCase() === boundToken.toLowerCase();
  }
  return event.key === boundToken || event.code === boundToken;
}

export function formatKeybindLabel(token: string): string {
  switch (token) {
    case 'Space':
      return 'SPACE';
    case 'Shift':
      return 'SHIFT';
    case 'Control':
      return 'CTRL';
    case 'Alt':
      return 'ALT';
    case 'Enter':
      return 'ENTER';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    default:
      return token.length === 1 ? token.toUpperCase() : token.toUpperCase().slice(0, 6);
  }
}

export function createDefaultUserSettings(): UserSettings {
  return {
    version: SETTINGS_VERSION,
    reducedMotion: false,
    highContrastTelegraphs: false,
    hapticsEnabled: true,
    sfxVolume: 0.7,
    muted: false,
    bgmVolume: 0.45,
    bgmMuted: false,
    uiTheme: 'twilight_slate',
    keybinds: { ...DEFAULT_KEYBINDS },
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedRunSnapshot {
  version: number;
  biomeId: BiomeId;
  selectedClassId?: HeroClassId;
  ascensionLevel: number;
  waveNumber: number;
  grid: GridState;
  lootTray: ItemInstance[];
  trayRotations: Record<string, Rotation>;
  companions: CompanionSystemState;
  scrap: number;
  pendingCompanionBoxes: number;
  wavesWithoutMergeTwin?: number;
  roadChoices?: RoadChoice[];
  selectedRoadChoice?: RoadChoice | null;
  roadChoiceLocked?: boolean;
  tinkerDiscountActive?: boolean;
  dailyConfig?: DailyChallengeConfig | null;
  isEndlessMode?: boolean;
  runStats: RunSummaryStats;
  nextIdSeq: number;
  savedAtIso: string;
}

const VALID_BIOME_IDS = new Set<BiomeId>([
  'twilight_road',
  'blighted_mire',
  'ashen_wastes',
  'frostspire_keep',
  'iron_citadel',
]);
const VALID_CLASS_IDS = new Set<HeroClassId>(['vanguard', 'skirmisher', 'runesmith']);
const VALID_RUN_MODES = new Set<RunMode>(['standard', 'daily', 'endless']);
const VALID_RARITIES = new Set<Rarity>(['common', 'uncommon', 'rare', 'epic', 'legendary']);
const VALID_UI_THEMES = new Set<UiThemeId>(['twilight_slate', 'gilded_forge', 'obsidian_citadel']);

function parseRunHistoryEntries(raw: unknown): RunHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: RunHistoryEntry[] = [];
  for (const item of raw) {
    if (!isObjectRecord(item)) continue;
    const biomeId =
      typeof item.biomeId === 'string' && VALID_BIOME_IDS.has(item.biomeId as BiomeId)
        ? (item.biomeId as BiomeId)
        : 'twilight_road';
    const classId =
      typeof item.classId === 'string' && VALID_CLASS_IDS.has(item.classId as HeroClassId)
        ? (item.classId as HeroClassId)
        : 'vanguard';
    const mode =
      typeof item.mode === 'string' && VALID_RUN_MODES.has(item.mode as RunMode)
        ? (item.mode as RunMode)
        : 'standard';
    const highestRarity =
      typeof item.highestRarity === 'string' && VALID_RARITIES.has(item.highestRarity as Rarity)
        ? (item.highestRarity as Rarity)
        : 'common';
    entries.push({
      id: typeof item.id === 'string' && item.id ? item.id : `run_${entries.length + 1}`,
      dateIso:
        typeof item.dateIso === 'string' && item.dateIso
          ? item.dateIso
          : new Date(0).toISOString(),
      mode,
      biomeId,
      classId,
      ascensionLevel: toNonNegInt(item.ascensionLevel, 0),
      waveReached: Math.max(1, toNonNegInt(item.waveReached, 1)),
      victory: Boolean(item.victory),
      perfectParries: toNonNegInt(item.perfectParries, 0),
      perfectDodges: toNonNegInt(item.perfectDodges, 0),
      highestRarity,
    });
    if (entries.length >= MAX_RUN_HISTORY) break;
  }
  return entries;
}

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
  const unlockedBiomeSet = new Set<BiomeId>(['twilight_road', ...rawUnlocked]);
  // Backwards-compatible cascade: saves that already unlocked deeper biomes (e.g., Ashen Wastes or Iron Citadel)
  // automatically unlock earlier biomes in the expanded 5-biome sequence.
  let maxUnlockedIdx = 0;
  for (let i = 0; i < BIOME_UNLOCK_ORDER.length; i++) {
    if (unlockedBiomeSet.has(BIOME_UNLOCK_ORDER[i])) {
      maxUnlockedIdx = i;
    }
  }
  for (let i = 0; i <= maxUnlockedIdx; i++) {
    unlockedBiomeSet.add(BIOME_UNLOCK_ORDER[i]);
  }

  const rawUnlockedClasses = Array.isArray(raw.unlockedClassIds)
    ? raw.unlockedClassIds.filter(
        (id): id is HeroClassId => typeof id === 'string' && VALID_CLASS_IDS.has(id as HeroClassId),
      )
    : [];
  const unlockedClassSet = new Set<HeroClassId>(['vanguard', 'skirmisher', ...rawUnlockedClasses]);
  const rawClearedClasses = Array.isArray(raw.clearedClassIds)
    ? raw.clearedClassIds.filter(
        (id): id is HeroClassId => typeof id === 'string' && VALID_CLASS_IDS.has(id as HeroClassId),
      )
    : [];

  const rawHighest = isObjectRecord(raw.highestAscensionByBiome)
    ? raw.highestAscensionByBiome
    : {};
  const twilightCleared = Math.max(-1, toIntOrFallback(rawHighest.twilight_road, -1)) >= 0;
  if (twilightCleared) {
    unlockedClassSet.add('runesmith');
  }
  const rawUpgrades = isObjectRecord(raw.campUpgrades) ? raw.campUpgrades : {};
  const rawLifetime = isObjectRecord(raw.lifetimeStats) ? raw.lifetimeStats : {};

  return {
    version: META_PROFILE_VERSION,
    ascensionKeys: toNonNegInt(raw.ascensionKeys, defaults.ascensionKeys),
    unlockedBiomeIds: BIOME_UNLOCK_ORDER.filter((id) => unlockedBiomeSet.has(id)),
    unlockedClassIds: Array.from(unlockedClassSet),
    clearedClassIds: Array.from(new Set(rawClearedClasses)),
    highestAscensionByBiome: {
      twilight_road: Math.max(-1, toIntOrFallback(rawHighest.twilight_road, -1)),
      blighted_mire: Math.max(-1, toIntOrFallback(rawHighest.blighted_mire, -1)),
      ashen_wastes: Math.max(-1, toIntOrFallback(rawHighest.ashen_wastes, -1)),
      frostspire_keep: Math.max(-1, toIntOrFallback(rawHighest.frostspire_keep, -1)),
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
      highestEndlessWave: toNonNegInt(rawLifetime.highestEndlessWave, 0),
    },
    dailyHistory: isObjectRecord(raw.dailyHistory)
      ? (raw.dailyHistory as Record<string, DailyHistoryEntry>)
      : {},
    discoveredItemIds: Array.isArray(raw.discoveredItemIds)
      ? Array.from(
          new Set(
            raw.discoveredItemIds.filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            ),
          ),
        )
      : [],
    discoveredEnemyIds: Array.isArray(raw.discoveredEnemyIds)
      ? Array.from(
          new Set(
            raw.discoveredEnemyIds.filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            ),
          ),
        )
      : [],
    runHistory: parseRunHistoryEntries(raw.runHistory),
    unlockedFeatIds: Array.isArray(raw.unlockedFeatIds)
      ? Array.from(
          new Set(
            raw.unlockedFeatIds.filter(
              (id): id is FeatId => typeof id === 'string' && VALID_FEAT_IDS.has(id as FeatId),
            ),
          ),
        )
      : [],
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

  const selectedClassId: HeroClassId =
    typeof raw.selectedClassId === 'string' && VALID_CLASS_IDS.has(raw.selectedClassId as HeroClassId)
      ? (raw.selectedClassId as HeroClassId)
      : 'vanguard';

  return {
    version: RUN_SNAPSHOT_VERSION,
    biomeId: raw.biomeId as BiomeId,
    selectedClassId,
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
    wavesWithoutMergeTwin: toNonNegInt(raw.wavesWithoutMergeTwin, 0),
    roadChoices: Array.isArray(raw.roadChoices) ? (raw.roadChoices as RoadChoice[]) : [],
    selectedRoadChoice: isObjectRecord(raw.selectedRoadChoice)
      ? (raw.selectedRoadChoice as unknown as RoadChoice)
      : null,
    roadChoiceLocked: Boolean(raw.roadChoiceLocked),
    tinkerDiscountActive: Boolean(raw.tinkerDiscountActive),
    dailyConfig: isObjectRecord(raw.dailyConfig)
      ? (raw.dailyConfig as unknown as DailyChallengeConfig)
      : null,
    isEndlessMode: Boolean(raw.isEndlessMode),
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

function clampUnitNumber(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

export function parseUserSettings(raw: unknown): UserSettings | null {
  if (!isObjectRecord(raw) || raw.version !== SETTINGS_VERSION) {
    return null;
  }

  const defaults = createDefaultUserSettings();
  const rawKeybinds = isObjectRecord(raw.keybinds) ? raw.keybinds : {};
  const resolveBind = (action: KeybindAction): string => {
    const candidate = rawKeybinds[action];
    if (typeof candidate === 'string') {
      const normalized = normalizeKeybindToken(candidate);
      if (normalized) return normalized;
    }
    return DEFAULT_KEYBINDS[action];
  };

  return {
    version: SETTINGS_VERSION,
    reducedMotion:
      typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : defaults.reducedMotion,
    highContrastTelegraphs:
      typeof raw.highContrastTelegraphs === 'boolean'
        ? raw.highContrastTelegraphs
        : defaults.highContrastTelegraphs,
    hapticsEnabled:
      typeof raw.hapticsEnabled === 'boolean' ? raw.hapticsEnabled : defaults.hapticsEnabled,
    sfxVolume: clampUnitNumber(raw.sfxVolume, defaults.sfxVolume),
    muted: typeof raw.muted === 'boolean' ? raw.muted : defaults.muted,
    bgmVolume: clampUnitNumber(raw.bgmVolume, defaults.bgmVolume),
    bgmMuted: typeof raw.bgmMuted === 'boolean' ? raw.bgmMuted : defaults.bgmMuted,
    uiTheme:
      typeof raw.uiTheme === 'string' && VALID_UI_THEMES.has(raw.uiTheme as UiThemeId)
        ? (raw.uiTheme as UiThemeId)
        : defaults.uiTheme,
    keybinds: {
      attack: resolveBind('attack'),
      defend: resolveBind('defend'),
      special: resolveBind('special'),
      ultimate: resolveBind('ultimate'),
      backpack: resolveBind('backpack'),
    },
  };
}

export function loadUserSettings(storage?: StorageLike | null): UserSettings {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return createDefaultUserSettings();
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return createDefaultUserSettings();
    return parseUserSettings(JSON.parse(raw)) ?? createDefaultUserSettings();
  } catch {
    return createDefaultUserSettings();
  }
}

export function saveUserSettings(
  settings: UserSettings,
  storage?: StorageLike | null,
): boolean {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function exportSaveBundle(meta: MetaProfile, settings: UserSettings): string {
  const bundle: SaveExportBundle = {
    version: SAVE_EXPORT_VERSION,
    exportedAtIso: new Date().toISOString(),
    meta,
    settings,
  };
  return JSON.stringify(bundle, null, 2);
}

export type SaveImportResult =
  | { ok: true; meta: MetaProfile; settings: UserSettings }
  | { ok: false; error: string };

export function parseSaveExportBundle(jsonText: string): SaveImportResult {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { ok: false, error: 'Save data is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' };
  }

  if (!isObjectRecord(parsed)) {
    return { ok: false, error: 'Save payload must be a JSON object.' };
  }
  if (parsed.version !== SAVE_EXPORT_VERSION) {
    return {
      ok: false,
      error: `Unsupported save version (expected v${SAVE_EXPORT_VERSION}).`,
    };
  }

  const meta = parseMetaProfile(parsed.meta);
  if (!meta) {
    return { ok: false, error: 'Invalid or corrupted meta progression data.' };
  }

  const settings =
    parsed.settings !== undefined
      ? parseUserSettings(parsed.settings)
      : createDefaultUserSettings();
  if (!settings) {
    return { ok: false, error: 'Invalid or corrupted user settings data.' };
  }

  return { ok: true, meta, settings };
}
