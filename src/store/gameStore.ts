import { create } from 'zustand';
import {
  setHapticsEnabled,
  vibrateDefendSuccess,
  vibrateLight,
  vibrateMergeSuccess,
} from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { BIOMES_BY_ID, getBiomeWaveEnemies } from '../data/biomes';
import { DEFAULT_HERO_CLASS_ID, HERO_CLASSES_BY_ID } from '../data/classes';
import {
  COMPANIONS_BY_ID,
  ITEMS_BY_ID,
  STARTER_ARMOR,
  STARTER_COMPANIONS,
  STARTER_RELICS,
  STARTER_WEAPONS,
} from '../data/items';
import {
  MAX_COMPANION_LEVEL,
  WANDERING_TINKER_DISCOUNT_RATIO,
  addOrFuseCompanion,
  applyDailyMutatorToEnemies,
  applyDailyMutatorToLoadout,
  applyRoadChoiceToCombatState,
  applyRoadChoiceToEnemies,
  buyCompanionBox,
  canMergeItems,
  canMoveItem,
  canPlaceItem,
  canSwapGridItem,
  clearPlayerHeldInputs,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createDefaultMetaProfile,
  createEmptyGrid,
  createItemInstance,
  createSeededRng,
  createStandardRoadChoice,
  evaluateFeats,
  findFirstFit,
  forceWaveOutro,
  forgeTargetedItem,
  formatDateKey,
  generateRoadChoices,
  generateWaveRewards,
  getAscensionModifiers,
  getCampBonuses,
  getDailyChallengeConfig,
  getSalvageValue,
  isHeroClassUnlocked,
  mergeItemIntoGridTarget,
  mergeItems,
  moveItem,
  placeItem,
  pressPlayerDefend,
  purchaseCampUpgrade,
  recordDailyHistoryEntry,
  recordDiscoveredEnemy,
  recordDiscoveredItems,
  recordPartialRunStats,
  recordRunHistoryEntry,
  recordRunVictory,
  releasePlayerDefend,
  removeItem,
  rerollBonusAffix,
  rollBloodShrineRelic,
  rollGachaCompanion,
  rotateShapeByDegrees,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  startNextWave as createNextWaveCombatState,
  swapGridItems,
  syncCombatCompanions,
  syncCombatLoadout,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  unlockHeroClassWithKey,
  type BiomeId,
  type BonusAffix,
  type CampUpgradeId,
  type CombatEvent,
  type CombatState,
  type Companion,
  type CompanionSystemState,
  type DailyChallengeConfig,
  type DailyMutator,
  type FeatEvaluationContext,
  type GridState,
  type HeroClassId,
  type ItemCategory,
  type ItemDefinition,
  type ItemInstance,
  type MetaProfile,
  type PlayerCombatStats,
  type Rarity,
  type RoadChoice,
  type RngFn,
  type Rotation,
  type RunHistoryEntry,
  type RunSummaryStats,
  type WaveRewardBundle,
} from '../engine';
import {
  DEFAULT_KEYBINDS,
  RUN_SNAPSHOT_VERSION,
  clearSavedRun,
  loadMetaProfile,
  loadSavedRun,
  loadUserSettings,
  normalizeKeybindToken,
  parseSaveExportBundle,
  saveActiveRun,
  saveMetaProfile,
  saveUserSettings,
  type KeybindAction,
  type SavedRunSnapshot,
  type UserSettings,
} from './persistence';

export const MAX_LOOT_TRAY_SIZE = 12 as const;

export interface SelectedItem {
  source: 'grid' | 'tray';
  instanceId: string;
}

export interface MergeEffectEvent {
  id: string;
  itemInstanceId: string;
  row: number;
  col: number;
  rarity: Rarity;
  statDeltas: string[];
  bonusAffixLabel: string | null;
  timestamp: number;
}

export type CombatEventListener = (events: readonly CombatEvent[]) => void;

const combatEventListeners = new Set<CombatEventListener>();

/**
 * Lightweight imperative pub/sub for transient Canvas VFX events so visual
 * juice reacts synchronously without putting ephemeral particles/shakes in Zustand.
 */
export function subscribeCombatEvents(listener: CombatEventListener): () => void {
  combatEventListeners.add(listener);
  return () => {
    combatEventListeners.delete(listener);
  };
}

function emitCombatEvents(events: readonly CombatEvent[]): void {
  if (events.length === 0) return;
  for (const listener of combatEventListeners) {
    listener(events);
  }
}

export type RunStats = RunSummaryStats;

const RARITY_RANK: Readonly<Record<Rarity, number>> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

function createInitialRunStats(): RunStats {
  return {
    wavesCleared: 0,
    enemiesDefeated: 0,
    perfectParries: 0,
    perfectDodges: 0,
    guardCrushes: 0,
    highestRarity: 'common',
    ascensionKeysEarned: 0,
    legendariesForged: 0,
  };
}

function maxRarity(a: Rarity, b: Rarity): Rarity {
  return RARITY_RANK[b] > RARITY_RANK[a] ? b : a;
}

function accumulateCombatEvents(stats: RunStats, events: readonly CombatEvent[]): RunStats {
  if (events.length === 0) return stats;
  let next: RunStats | null = null;
  for (const event of events) {
    if (event.type === 'player_blocked' && event.perfect) {
      next = next ?? { ...stats };
      next.perfectParries += 1;
    } else if (event.type === 'player_dodged' && event.perfect) {
      next = next ?? { ...stats };
      next.perfectDodges += 1;
    } else if (event.type === 'guard_crushed') {
      next = next ?? { ...stats };
      next.guardCrushes += 1;
    } else if (event.type === 'enemy_defeated') {
      next = next ?? { ...stats };
      next.enemiesDefeated += 1;
    }
  }
  return next ?? stats;
}

export type AppScreen = 'title' | 'playing';

function resolveInitialDevMode(): boolean {
  if (typeof window === 'undefined' || typeof window.location === 'undefined') {
    return false;
  }
  try {
    return new URLSearchParams(window.location.search).get('dev') === '1';
  } catch {
    return false;
  }
}

type DailyRngStream = 'combat' | 'rewards' | 'roads' | 'forge' | 'companion' | 'merge';

const activeDailyRngStreams = new Map<string, RngFn>();

function resetDailyRngStreams(): void {
  activeDailyRngStreams.clear();
}

function resolveRunRng(
  state: Pick<GameState, 'isDailyRun' | 'dailyConfig' | 'combat'>,
  stream: DailyRngStream,
  explicitRng?: RngFn,
): RngFn {
  if (explicitRng) return explicitRng;
  if (!state.isDailyRun || !state.dailyConfig) return Math.random;
  const key = `${state.dailyConfig.seed}:w${state.combat.waveNumber}:${stream}`;
  let fn = activeDailyRngStreams.get(key);
  if (!fn) {
    fn = createSeededRng(key);
    activeDailyRngStreams.set(key, fn);
  }
  return fn;
}

export interface GameState {
  screen: AppScreen;
  showRunSummary: boolean;
  isSettingsOpen: boolean;
  devModeEnabled: boolean;
  meta: MetaProfile;
  settings: UserSettings;
  savedRun: SavedRunSnapshot | null;
  biomeId: BiomeId;
  selectedClassId: HeroClassId;
  ascensionLevel: number;
  isDailyRun: boolean;
  isEndlessMode: boolean;
  dailyConfig: DailyChallengeConfig | null;
  runStats: RunStats;
  grid: GridState;
  loadout: PlayerCombatStats;
  combat: CombatState;
  lootTray: ItemInstance[];
  trayRotations: Record<string, Rotation>;
  companions: CompanionSystemState;
  scrap: number;
  selectedItem: SelectedItem | null;
  isBagOpen: boolean;
  isManualPaused: boolean;
  isCombatPaused: boolean;
  lastWaveReward: WaveRewardBundle | null;
  pendingChestReveal: WaveRewardBundle | null;
  rewardedWaveNumber: number | null;
  pendingCompanionBoxes: number;
  roadChoices: RoadChoice[];
  selectedRoadChoice: RoadChoice | null;
  activeWaveRoadChoice: RoadChoice | null;
  roadChoiceLocked: boolean;
  tinkerDiscountActive: boolean;
  lastMergeEffect: MergeEffectEvent | null;
  toastMessage: string | null;
  nextIdSeq: number;
}

export interface GameActions {
  startBiomeRun: (
    biomeId: BiomeId,
    ascensionLevel?: number,
    classId?: HeroClassId,
  ) => void;
  startDailyRun: (dateKey?: string, classId?: HeroClassId) => void;
  setSelectedClass: (classId: HeroClassId) => boolean;
  unlockHeroClass: (classId: HeroClassId) => boolean;
  enterEndlessMode: () => void;
  resumeSavedRun: () => boolean;
  buyCampUpgrade: (upgradeId: CampUpgradeId) => boolean;
  abandonRun: () => void;
  endRunToSummary: () => void;
  returnToTitle: () => void;
  setDevMode: (enabled: boolean) => void;
  openSettings: (open?: boolean) => void;
  updateSettings: (patch: Partial<Omit<UserSettings, 'version' | 'keybinds'>>) => void;
  setKeybind: (action: KeybindAction, rawKey: string) => boolean;
  resetKeybinds: () => void;
  importSaveData: (jsonText: string) => { ok: boolean; error?: string };
  resetAllProgress: () => void;
  setToastMessage: (message: string) => void;
  markTutorialSeen: () => void;
  selectRoadChoice: (choiceId: string, rng?: RngFn) => boolean;
  toggleBag: (open?: boolean) => void;
  toggleManualPause: (paused?: boolean) => void;
  selectItem: (selection: SelectedItem | null) => void;
  clearLastMergeEffect: () => void;
  clearToast: () => void;
  collectChestRewards: () => void;
  spawnRandomGear: (rng?: RngFn) => ItemInstance | null;
  spawnRandomRelic: (rng?: RngFn) => ItemInstance | null;
  openCompanionBox: (rng?: RngFn) => Companion;
  claimRewardCompanionBox: (rng?: RngFn) => Companion | null;
  salvageItem: (source: 'grid' | 'tray', instanceId: string) => number;
  forgeItem: (category: ItemCategory, rng?: RngFn) => ItemInstance | null;
  rerollGridItemAffix: (instanceId: string, rng?: RngFn) => boolean;
  purchaseCompanionBox: (rng?: RngFn) => Companion | null;
  placeFromTray: (instanceId: string, row: number, col: number, rotation?: Rotation) => boolean;
  mergeFromTray: (
    trayInstanceId: string,
    targetGridInstanceId: string,
    rng?: RngFn,
  ) => boolean;
  moveGridItem: (
    instanceId: string,
    toRow: number,
    toCol: number,
    newRotation?: Rotation,
  ) => boolean;
  swapGridItem: (
    sourceId: string,
    toRow: number,
    toCol: number,
    newRotation?: Rotation,
  ) => boolean;
  mergeGridItems: (sourceId: string, targetId: string, rng?: RngFn) => boolean;
  rotateSelectedItem: () => boolean;
  autoFitTrayItem: (instanceId: string) => boolean;
  autoFitAllTray: () => number;
  discardItem: (source: 'grid' | 'tray', instanceId: string) => void;
  clearGrid: () => void;
  stepCombat: (dt: number, rng?: RngFn) => CombatEvent[];
  combatAttack: (rng?: RngFn) => CombatEvent[];
  pressDefend: () => CombatEvent[];
  releaseDefend: () => CombatEvent[];
  setAttackHeld: (held: boolean, rng?: RngFn) => CombatEvent[];
  clearHeldCombatInputs: () => void;
  combatSpecial: (rng?: RngFn) => CombatEvent[];
  combatUltimate: (rng?: RngFn) => CombatEvent[];
  restartWave: (waveNumber?: number) => void;
  startNextWave: () => void;
  nextWave: () => void;
  instantClearWave: () => CombatEvent[];
  spawnTestEnemy: () => void;
  resetStore: () => void;
}

export type GameStore = GameState & GameActions;

const GEAR_POOL: readonly ItemDefinition[] = [...STARTER_WEAPONS, ...STARTER_ARMOR];

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function pickFromPool<T>(pool: readonly T[], rng: RngFn): T {
  const roll = clampUnit(rng());
  const index = Math.min(pool.length - 1, Math.floor(roll * pool.length));
  return pool[index];
}

function nextClockwiseRotation(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation;
}

function capitalize(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

function formatAffixSummary(affix: BonusAffix): string {
  switch (affix.type) {
    case 'bonusDamage':
      return `+${affix.value} Bonus Damage`;
    case 'critChance':
      return `+${Math.round(affix.value * 1000) / 10}% Crit Chance`;
    case 'blockWindow':
      return `+${Math.round(affix.value * 1000)}ms Block Window`;
    case 'dodgeWindow':
      return `+${Math.round(affix.value * 1000)}ms Dodge Window`;
    case 'burnChance':
      return `+${Math.round(affix.value * 100)}% Burn Chance`;
    case 'chillChance':
      return `+${Math.round(affix.value * 100)}% Chill Chance`;
    case 'bleedChance':
      return `+${Math.round(affix.value * 100)}% Bleed Chance`;
    case 'shockChance':
      return `+${Math.round(affix.value * 100)}% Shock Chance`;
  }
}

function buildMergeToast(name: string, rarity: Rarity, rolledAffix: BonusAffix | null): string {
  const base = `Merged into ${capitalize(rarity)} ${name}!`;
  return rolledAffix ? `${base} Bonus: ${formatAffixSummary(rolledAffix)}` : base;
}

function buildMergeStatDeltas(
  before: PlayerCombatStats,
  after: PlayerCombatStats,
  mergedItemStats: ItemInstance['stats'],
): string[] {
  const deltas: string[] = [];
  const atkDiff = after.totalAttackDamage - before.totalAttackDamage;
  const hpDiff = after.maxHp - before.maxHp;
  const armDiff = after.totalArmor - before.totalArmor;
  const critDiffPct = Math.round((after.critChance - before.critChance) * 100);
  if (atkDiff > 0) deltas.push(`+${atkDiff} ATK`);
  if (hpDiff > 0) deltas.push(`+${hpDiff} HP`);
  if (armDiff > 0 && deltas.length < 2) deltas.push(`+${armDiff} ARM`);
  if (critDiffPct > 0 && deltas.length < 2) deltas.push(`+${critDiffPct}% CRIT`);
  if (deltas.length === 0) {
    if (mergedItemStats.damage) deltas.push(`${mergedItemStats.damage} ATK`);
    else if (mergedItemStats.maxHp) deltas.push(`${mergedItemStats.maxHp} HP`);
  }
  return deltas.slice(0, 2);
}

function buildInitialGridForClass(classId: HeroClassId): GridState {
  let grid = createEmptyGrid();
  const classDef = HERO_CLASSES_BY_ID[classId] ?? HERO_CLASSES_BY_ID.vanguard;
  const starterWeaponDef = ITEMS_BY_ID[classDef.starterWeaponId] ?? ITEMS_BY_ID.iron_sword;
  const starterRelicDef = ITEMS_BY_ID[classDef.starterRelicId] ?? ITEMS_BY_ID.bastion_idol;

  const starterWeapon = createItemInstance(starterWeaponDef, 'common', 'starter_sword_1');
  const starterRelic = createItemInstance(starterRelicDef, 'common', 'starter_relic_1');

  grid = placeItem(grid, starterWeapon, 0, 0, 0);
  // Keep Vanguard's exact historical placement (1, 2); place Skirmisher & Runesmith relics adjacent at (0, 1)
  const relicRow = classId === 'vanguard' ? 1 : 0;
  const relicCol = classId === 'vanguard' ? 2 : 1;
  grid = placeItem(grid, starterRelic, relicRow, relicCol, 0);
  return grid;
}

/**
 * Single source of truth synchronizing derived loadout stats and companion roster
 * into live `combat` state so store fields and combat snapshots never drift.
 */
function deriveAndSyncCombat(
  grid: GridState,
  companions: CompanionSystemState,
  combat: CombatState,
  dailyMutator?: DailyMutator | null,
  classId?: HeroClassId,
): Pick<GameState, 'grid' | 'loadout' | 'companions' | 'combat'> {
  const resolvedClassId = classId ?? combat.loadout.heroClassId;
  const baseLoadout = computePlayerLoadout(grid, resolvedClassId);
  const nextLoadout = applyDailyMutatorToLoadout(baseLoadout, dailyMutator);
  const syncedLoadoutCombat = syncCombatLoadout(combat, nextLoadout);
  const nextCombat = syncCombatCompanions(syncedLoadoutCombat, companions);
  return {
    grid,
    loadout: nextLoadout,
    companions,
    combat: nextCombat,
  };
}

function buildRunSnapshotFromState(state: GameState): SavedRunSnapshot {
  return {
    version: RUN_SNAPSHOT_VERSION,
    biomeId: state.biomeId,
    selectedClassId: state.selectedClassId,
    ascensionLevel: state.ascensionLevel,
    waveNumber: state.combat.waveNumber,
    grid: state.grid,
    lootTray: state.lootTray,
    trayRotations: state.trayRotations,
    companions: state.companions,
    scrap: state.scrap,
    pendingCompanionBoxes: state.pendingCompanionBoxes,
    roadChoices: state.roadChoices,
    selectedRoadChoice: state.selectedRoadChoice,
    roadChoiceLocked: state.roadChoiceLocked,
    tinkerDiscountActive: state.tinkerDiscountActive,
    dailyConfig: state.dailyConfig,
    isEndlessMode: state.isEndlessMode,
    runStats: state.runStats,
    nextIdSeq: state.nextIdSeq,
    savedAtIso: new Date().toISOString(),
  };
}

function formatFeatUnlockToast(
  baseToast: string | null,
  newlyUnlocked: readonly { name: string }[],
): string | null {
  if (newlyUnlocked.length === 0) return baseToast;
  const names = newlyUnlocked.map((f) => f.name).join(', ');
  return `🏆 Feat Unlocked: ${names}!`;
}

function applyFeatCheck(
  meta: MetaProfile,
  context: FeatEvaluationContext,
): { meta: MetaProfile; featToast: string | null } {
  const res = evaluateFeats(meta, context);
  if (res.newlyUnlocked.length > 0) {
    saveMetaProfile(res.profile);
    sfx.playMergeChime('legendary');
    return {
      meta: res.profile,
      featToast: formatFeatUnlockToast(null, res.newlyUnlocked),
    };
  }
  return { meta, featToast: null };
}

function persistBetweenWavesIfClear(get: () => GameStore, set: (partial: Partial<GameState>) => void): void {
  const latest = get();
  if (latest.combat.status !== 'wave_clear') return;
  const snapshot = buildRunSnapshotFromState(latest);
  saveActiveRun(snapshot);
  set({ savedRun: snapshot });
}

function applyRuntimeSettings(settings: UserSettings): void {
  sfx.applySettings({ volume: settings.sfxVolume, muted: settings.muted });
  setHapticsEnabled(settings.hapticsEnabled);
}

export function createInitialGameState(
  biomeId: BiomeId = 'twilight_road',
  ascensionLevel: number = 0,
  metaOverride?: MetaProfile,
  dailyConfig: DailyChallengeConfig | null = null,
  classId: HeroClassId = DEFAULT_HERO_CLASS_ID,
): GameState {
  const meta = metaOverride ?? loadMetaProfile();
  const settings = loadUserSettings();
  setHapticsEnabled(settings.hapticsEnabled);
  const savedRun = loadSavedRun();
  const campBonuses = getCampBonuses(meta);
  const safeAscension = Math.max(0, Math.floor(ascensionLevel));
  const resolvedClassId: HeroClassId = HERO_CLASSES_BY_ID[classId] ? classId : DEFAULT_HERO_CLASS_ID;
  const classDef = HERO_CLASSES_BY_ID[resolvedClassId];
  const grid = buildInitialGridForClass(resolvedClassId);
  const loadout = applyDailyMutatorToLoadout(
    computePlayerLoadout(grid, resolvedClassId),
    dailyConfig?.mutator,
  );
  const starterCompTemplate =
    COMPANIONS_BY_ID[classDef.starterCompanionId] ?? COMPANIONS_BY_ID.ember_fox;
  const starterCompanion = createCompanionFromTemplate(
    starterCompTemplate,
    'common',
    'starter_comp_1',
    1,
  );
  const companions = createCompanionSystem([starterCompanion]);
  const waveEnemies = applyDailyMutatorToEnemies(
    getBiomeWaveEnemies(biomeId, 1, safeAscension),
    dailyConfig?.mutator,
  );
  const combat = createCombatState(loadout, companions, 1, waveEnemies);

  return {
    screen: 'title',
    showRunSummary: false,
    isSettingsOpen: false,
    devModeEnabled: resolveInitialDevMode(),
    meta,
    settings,
    savedRun,
    biomeId,
    selectedClassId: resolvedClassId,
    ascensionLevel: safeAscension,
    isDailyRun: dailyConfig !== null,
    isEndlessMode: false,
    dailyConfig,
    runStats: createInitialRunStats(),
    grid,
    loadout,
    combat,
    lootTray: [],
    trayRotations: {},
    companions,
    scrap: campBonuses.startingScrap + classDef.passive.startingScrapBonus,
    selectedItem: null,
    isBagOpen: false,
    isManualPaused: false,
    isCombatPaused: false,
    lastWaveReward: null,
    pendingChestReveal: null,
    rewardedWaveNumber: null,
    pendingCompanionBoxes: 0,
    roadChoices: [],
    selectedRoadChoice: null,
    activeWaveRoadChoice: null,
    roadChoiceLocked: false,
    tinkerDiscountActive: false,
    lastMergeEffect: null,
    toastMessage: null,
    nextIdSeq: 1,
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...createInitialGameState(),

  startBiomeRun: (biomeId, ascensionLevel = 0, classId) => {
    const state = get();
    const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
    const desiredClass = classId ?? state.selectedClassId;
    const activeClass: HeroClassId = isHeroClassUnlocked(state.meta, desiredClass)
      ? desiredClass
      : DEFAULT_HERO_CLASS_ID;
    const classDef = HERO_CLASSES_BY_ID[activeClass];
    resetDailyRngStreams();
    clearSavedRun();
    const fresh = createInitialGameState(biome.id, ascensionLevel, state.meta, null, activeClass);
    let nextMeta = recordDiscoveredItems(
      state.meta,
      Object.values(fresh.grid.items).map((item) => item.definitionId),
    );
    if (fresh.combat.enemy?.definitionId) {
      nextMeta = recordDiscoveredEnemy(nextMeta, fresh.combat.enemy.definitionId);
    }
    if (nextMeta !== state.meta) {
      saveMetaProfile(nextMeta);
    }
    set({
      ...fresh,
      meta: nextMeta,
      screen: 'playing',
      showRunSummary: false,
      isSettingsOpen: false,
      settings: state.settings,
      devModeEnabled: state.devModeEnabled,
      savedRun: null,
      toastMessage: `${classDef.name} entered ${biome.name}${ascensionLevel > 0 ? ` (Ascension ${ascensionLevel})` : ''}!`,
    });
  },

  startDailyRun: (dateKey, classId) => {
    const state = get();
    const resolvedDateKey = dateKey ?? formatDateKey();
    const config = getDailyChallengeConfig(resolvedDateKey);
    const biome = BIOMES_BY_ID[config.biomeId] ?? BIOMES_BY_ID.twilight_road;
    const desiredClass = classId ?? state.selectedClassId;
    const activeClass: HeroClassId = isHeroClassUnlocked(state.meta, desiredClass)
      ? desiredClass
      : DEFAULT_HERO_CLASS_ID;
    resetDailyRngStreams();
    clearSavedRun();
    const fresh = createInitialGameState(
      config.biomeId,
      config.ascensionLevel,
      state.meta,
      config,
      activeClass,
    );
    let nextMeta = recordDiscoveredItems(
      state.meta,
      Object.values(fresh.grid.items).map((item) => item.definitionId),
    );
    if (fresh.combat.enemy?.definitionId) {
      nextMeta = recordDiscoveredEnemy(nextMeta, fresh.combat.enemy.definitionId);
    }
    if (nextMeta !== state.meta) {
      saveMetaProfile(nextMeta);
    }
    set({
      ...fresh,
      meta: nextMeta,
      screen: 'playing',
      showRunSummary: false,
      isSettingsOpen: false,
      settings: state.settings,
      devModeEnabled: state.devModeEnabled,
      savedRun: null,
      toastMessage: `Daily Road ${config.dateKey}: ${biome.name} (A${config.ascensionLevel}) • ${config.mutator.name}!`,
    });
  },

  setSelectedClass: (classId) => {
    const state = get();
    if (!isHeroClassUnlocked(state.meta, classId)) {
      return false;
    }
    set({ selectedClassId: classId });
    return true;
  },

  unlockHeroClass: (classId) => {
    const state = get();
    const res = unlockHeroClassWithKey(state.meta, classId);
    if (!res.ok) {
      if (res.reason === 'insufficient_keys') {
        set({
          toastMessage: `Need ${res.cost} Ascension Key (or clear Twilight Road) to unlock Runesmith.`,
        });
      }
      return false;
    }
    saveMetaProfile(res.profile);
    set({
      meta: res.profile,
      selectedClassId: classId,
      toastMessage: `Unlocked ${HERO_CLASSES_BY_ID[classId].name}!`,
    });
    sfx.playMergeChime('epic');
    vibrateDefendSuccess();
    return true;
  },

  enterEndlessMode: () => {
    const state = get();
    if (state.combat.status !== 'run_victory') return;
    const roadRng = resolveRunRng(state, 'roads');
    const nextRoadChoices = generateRoadChoices(state.combat.waveNumber + 1, state.biomeId, roadRng);
    const endlessBetweenWaves: CombatState = {
      ...state.combat,
      status: 'wave_clear',
    };
    const nextStatePartial: Partial<GameState> = {
      isEndlessMode: true,
      showRunSummary: false,
      combat: endlessBetweenWaves,
      roadChoices: nextRoadChoices,
      selectedRoadChoice: null,
      roadChoiceLocked: false,
      tinkerDiscountActive: false,
      isBagOpen: true,
      isCombatPaused: true,
      toastMessage: 'Entered Endless Ascension! Organize your Boss loot before Wave 6.',
    };
    set(nextStatePartial);
    persistBetweenWavesIfClear(get, set);
  },

  resumeSavedRun: () => {
    const state = get();
    const snapshot = state.savedRun ?? loadSavedRun();
    if (!snapshot) return false;

    const resumedDailyConfig = snapshot.dailyConfig ?? null;
    const resumedClassId: HeroClassId = snapshot.selectedClassId ?? DEFAULT_HERO_CLASS_ID;
    const loadout = applyDailyMutatorToLoadout(
      computePlayerLoadout(snapshot.grid, resumedClassId),
      resumedDailyConfig?.mutator,
    );
    const waveEnemies = applyDailyMutatorToEnemies(
      getBiomeWaveEnemies(snapshot.biomeId, snapshot.waveNumber, snapshot.ascensionLevel),
      resumedDailyConfig?.mutator,
    );
    const baseCombat = createCombatState(
      loadout,
      snapshot.companions,
      snapshot.waveNumber,
      waveEnemies,
    );
    const betweenWavesCombat: CombatState = {
      ...baseCombat,
      status: 'wave_clear',
      enemy: null,
      waveElapsedSec: baseCombat.waveDurationSec,
      enemiesDefeated: snapshot.runStats.enemiesDefeated,
    };

    const biome = BIOMES_BY_ID[snapshot.biomeId] ?? BIOMES_BY_ID.twilight_road;
    resetDailyRngStreams();
    set({
      screen: 'playing',
      showRunSummary: false,
      biomeId: snapshot.biomeId,
      selectedClassId: resumedClassId,
      ascensionLevel: snapshot.ascensionLevel,
      isDailyRun: resumedDailyConfig !== null,
      isEndlessMode: Boolean(snapshot.isEndlessMode) || snapshot.waveNumber >= 6,
      dailyConfig: resumedDailyConfig,
      runStats: snapshot.runStats,
      grid: snapshot.grid,
      loadout,
      combat: betweenWavesCombat,
      lootTray: snapshot.lootTray,
      trayRotations: snapshot.trayRotations,
      companions: snapshot.companions,
      scrap: snapshot.scrap,
      pendingCompanionBoxes: snapshot.pendingCompanionBoxes,
      roadChoices: snapshot.roadChoices ?? [],
      selectedRoadChoice: snapshot.selectedRoadChoice ?? null,
      activeWaveRoadChoice: null,
      roadChoiceLocked: Boolean(snapshot.roadChoiceLocked),
      tinkerDiscountActive: Boolean(snapshot.tinkerDiscountActive),
      rewardedWaveNumber: snapshot.waveNumber,
      lastWaveReward: null,
      pendingChestReveal: null,
      selectedItem: null,
      isBagOpen: true,
      isManualPaused: false,
      isCombatPaused: true,
      nextIdSeq: snapshot.nextIdSeq,
      savedRun: snapshot,
      toastMessage: `Resumed ${biome.name} (Wave ${snapshot.waveNumber} cleared)!`,
    });
    return true;
  },

  buyCampUpgrade: (upgradeId) => {
    const state = get();
    const res = purchaseCampUpgrade(state.meta, upgradeId);
    if (!res.ok) {
      set({
        toastMessage:
          res.reason === 'max_level'
            ? 'Camp upgrade is already at max level.'
            : `Need ${res.cost} Ascension Key${res.cost === 1 ? '' : 's'} for this upgrade.`,
      });
      return false;
    }

    saveMetaProfile(res.profile);
    set({
      meta: res.profile,
      toastMessage: `Upgraded Camp (${upgradeId.replace(/_/g, ' ')}) to Lv.${res.newLevel}!`,
    });
    sfx.playMergeChime('epic');
    vibrateDefendSuccess();
    return true;
  },

  abandonRun: () => {
    const state = get();
    const nextMeta = recordPartialRunStats(state.meta, state.runStats);
    saveMetaProfile(nextMeta);
    clearSavedRun();
    set({
      meta: nextMeta,
      savedRun: null,
      isBagOpen: false,
      isCombatPaused: true,
    });
  },

  endRunToSummary: () => {
    const state = get();
    let nextMeta = recordPartialRunStats(state.meta, state.runStats, state.combat.waveNumber);
    const historyEntry: RunHistoryEntry = {
      id: `run_${Date.now()}_${state.combat.waveNumber}`,
      dateIso: new Date().toISOString(),
      mode: state.isDailyRun ? 'daily' : state.isEndlessMode ? 'endless' : 'standard',
      biomeId: state.biomeId,
      classId: state.selectedClassId,
      ascensionLevel: state.ascensionLevel,
      waveReached: state.combat.waveNumber,
      victory: false,
      perfectParries: state.runStats.perfectParries,
      perfectDodges: state.runStats.perfectDodges,
      highestRarity: state.runStats.highestRarity,
    };
    nextMeta = recordRunHistoryEntry(nextMeta, historyEntry);
    if (state.isDailyRun && state.dailyConfig) {
      nextMeta = recordDailyHistoryEntry(nextMeta, {
        dateKey: state.dailyConfig.dateKey,
        biomeId: state.dailyConfig.biomeId,
        ascensionLevel: state.dailyConfig.ascensionLevel,
        mutatorId: state.dailyConfig.mutator.id,
        cleared: false,
        wavesCleared: state.runStats.wavesCleared,
        perfectParries: state.runStats.perfectParries,
        perfectDodges: state.runStats.perfectDodges,
        highestRarity: state.runStats.highestRarity,
      });
    }
    const featRes = applyFeatCheck(nextMeta, {
      biomeId: state.biomeId,
      ascensionLevel: state.ascensionLevel,
      victory: false,
      waveReached: state.combat.waveNumber,
      runStats: state.runStats,
      activeSynergyCount: state.loadout.activeSynergies.length,
    });
    nextMeta = featRes.meta;
    saveMetaProfile(nextMeta);
    clearSavedRun();
    set({
      meta: nextMeta,
      savedRun: null,
      showRunSummary: true,
      isBagOpen: false,
      isCombatPaused: true,
      combat: clearPlayerHeldInputs(state.combat),
      ...(featRes.featToast ? { toastMessage: featRes.featToast } : {}),
    });
  },

  returnToTitle: () => {
    const state = get();
    set({
      screen: 'title',
      showRunSummary: false,
      isBagOpen: false,
      isCombatPaused: true,
      pendingChestReveal: null,
      combat: clearPlayerHeldInputs(state.combat),
    });
  },

  setDevMode: (enabled) => set({ devModeEnabled: Boolean(enabled) }),

  openSettings: (open) =>
    set((state) => {
      const nextOpen = open !== undefined ? open : !state.isSettingsOpen;
      return {
        isSettingsOpen: nextOpen,
        isCombatPaused: nextOpen || state.isBagOpen || state.isManualPaused,
        combat: nextOpen ? clearPlayerHeldInputs(state.combat) : state.combat,
      };
    }),

  updateSettings: (patch) =>
    set((state) => {
      const nextSettings: UserSettings = {
        ...state.settings,
        ...patch,
        version: state.settings.version,
        keybinds: state.settings.keybinds,
      };
      saveUserSettings(nextSettings);
      applyRuntimeSettings(nextSettings);
      return { settings: nextSettings };
    }),

  setKeybind: (action, rawKey) => {
    const normalized = normalizeKeybindToken(rawKey);
    if (!normalized) return false;
    const state = get();
    const nextKeybinds = { ...state.settings.keybinds };
    const previousKeyForAction = nextKeybinds[action];

    // Swap gracefully if another action already uses this key so no key is duplicated
    for (const key of Object.keys(nextKeybinds) as KeybindAction[]) {
      if (key !== action && nextKeybinds[key] === normalized) {
        nextKeybinds[key] = previousKeyForAction;
      }
    }
    nextKeybinds[action] = normalized;

    const nextSettings: UserSettings = {
      ...state.settings,
      keybinds: nextKeybinds,
    };
    saveUserSettings(nextSettings);
    set({ settings: nextSettings });
    return true;
  },

  resetKeybinds: () =>
    set((state) => {
      const nextSettings: UserSettings = {
        ...state.settings,
        keybinds: { ...DEFAULT_KEYBINDS },
      };
      saveUserSettings(nextSettings);
      return {
        settings: nextSettings,
        toastMessage: 'Keybinds reset to defaults.',
      };
    }),

  importSaveData: (jsonText) => {
    const parsed = parseSaveExportBundle(jsonText);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    saveMetaProfile(parsed.meta);
    saveUserSettings(parsed.settings);
    applyRuntimeSettings(parsed.settings);
    set({
      meta: parsed.meta,
      settings: parsed.settings,
      toastMessage: 'Save data imported successfully!',
    });
    return { ok: true };
  },

  resetAllProgress: () => {
    const state = get();
    const freshMeta = createDefaultMetaProfile();
    saveMetaProfile(freshMeta);
    clearSavedRun();
    resetDailyRngStreams();
    const fresh = createInitialGameState('twilight_road', 0, freshMeta, null);
    set({
      ...fresh,
      screen: 'title',
      isSettingsOpen: false,
      settings: state.settings,
      devModeEnabled: state.devModeEnabled,
      savedRun: null,
      toastMessage: 'All progress has been reset.',
    });
  },

  setToastMessage: (message) => set({ toastMessage: message }),

  markTutorialSeen: () => {
    const state = get();
    if (state.meta.hasSeenTutorial) return;
    const nextMeta: MetaProfile = { ...state.meta, hasSeenTutorial: true };
    saveMetaProfile(nextMeta);
    set({ meta: nextMeta });
  },

  selectRoadChoice: (choiceId, rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'roads', rng);
    if (state.combat.status !== 'wave_clear') return false;
    const choice = state.roadChoices.find((entry) => entry.id === choiceId);
    if (!choice) return false;
    if (state.roadChoiceLocked && state.selectedRoadChoice?.id !== choice.id) {
      return false;
    }
    if (state.selectedRoadChoice?.id === choice.id) {
      return true;
    }

    if (choice.kind === 'blood_shrine') {
      if (choice.immediateRareRelic) {
        const relic = rollBloodShrineRelic(effectiveRng, `shrine_relic_${state.nextIdSeq}`);
        const nextMeta = recordDiscoveredItems(state.meta, [relic.definitionId]);
        if (nextMeta !== state.meta) saveMetaProfile(nextMeta);
        set({
          meta: nextMeta,
          selectedRoadChoice: choice,
          roadChoiceLocked: true,
          lootTray: [...state.lootTray, relic],
          trayRotations: { ...state.trayRotations, [relic.instanceId]: 0 },
          runStats: {
            ...state.runStats,
            highestRarity: maxRarity(state.runStats.highestRarity, relic.rarity),
          },
          nextIdSeq: state.nextIdSeq + 1,
          toastMessage: `Blood Shrine Pact: Rare ${relic.name} dropped! (Next wave starts at 75% HP)`,
        });
      } else {
        const bonusScrap = choice.immediateScrap ?? 45;
        set({
          selectedRoadChoice: choice,
          roadChoiceLocked: true,
          scrap: state.scrap + bonusScrap,
          toastMessage: `Blood Shrine Pact: +${bonusScrap} Scrap! (Next wave starts at 75% HP)`,
        });
      }
      sfx.playChestPop();
      vibrateDefendSuccess();
      persistBetweenWavesIfClear(get, set);
      return true;
    }

    if (choice.kind === 'wandering_tinker') {
      set({
        selectedRoadChoice: choice,
        roadChoiceLocked: true,
        tinkerDiscountActive: true,
        toastMessage: 'Wandering Tinker: 50% off your next Forge craft or Companion Box!',
      });
      sfx.playSalvageClink();
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return true;
    }

    set({
      selectedRoadChoice: choice,
      toastMessage:
        choice.kind === 'elite_ambush'
          ? 'Road Chosen: Elite Ambush (+20% HP / +10% ATK for bonus spoils!)'
          : 'Road Chosen: Standard Road.',
    });
    sfx.playGridSnap();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  toggleBag: (open) =>
    set((state) => {
      const nextBagOpen = open !== undefined ? open : !state.isBagOpen;
      const inActiveCombat =
        state.combat.status === 'fighting' || state.combat.status === 'wave_outro';

      // Between-waves-only backpack rule: reject opening the bag during active combat
      if (nextBagOpen && inActiveCombat) {
        return state;
      }

      return {
        isBagOpen: nextBagOpen,
        isCombatPaused: nextBagOpen || state.isManualPaused || state.isSettingsOpen,
        combat: nextBagOpen ? clearPlayerHeldInputs(state.combat) : state.combat,
      };
    }),

  toggleManualPause: (paused) =>
    set((state) => {
      const nextManualPaused = paused !== undefined ? paused : !state.isManualPaused;
      const nextPaused = state.isBagOpen || nextManualPaused || state.isSettingsOpen;
      return {
        isManualPaused: nextManualPaused,
        isCombatPaused: nextPaused,
        combat: nextPaused ? clearPlayerHeldInputs(state.combat) : state.combat,
      };
    }),

  selectItem: (selection) => set({ selectedItem: selection }),

  clearLastMergeEffect: () => set({ lastMergeEffect: null }),

  clearToast: () => set({ toastMessage: null }),

  collectChestRewards: () =>
    set((state) => ({
      pendingChestReveal: null,
      isBagOpen: state.combat.status === 'wave_clear' ? true : state.isBagOpen,
    })),

  spawnRandomGear: (rng = Math.random) => {
    const state = get();
    if (state.lootTray.length >= MAX_LOOT_TRAY_SIZE) {
      set({
        toastMessage: `Loot tray full (${MAX_LOOT_TRAY_SIZE}/${MAX_LOOT_TRAY_SIZE}) — place or discard an item first.`,
      });
      return null;
    }

    const definition = pickFromPool(GEAR_POOL, rng);
    const rarity: Rarity = clampUnit(rng()) < 0.65 ? 'common' : 'uncommon';
    const instanceId = `gear_${state.nextIdSeq}`;
    const item = createItemInstance(definition, rarity, instanceId);

    set({
      lootTray: [...state.lootTray, item],
      trayRotations: { ...state.trayRotations, [instanceId]: 0 },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Found ${capitalize(rarity)} ${item.name}`,
    });
    return item;
  },

  spawnRandomRelic: (rng = Math.random) => {
    const state = get();
    if (state.lootTray.length >= MAX_LOOT_TRAY_SIZE) {
      set({
        toastMessage: `Loot tray full (${MAX_LOOT_TRAY_SIZE}/${MAX_LOOT_TRAY_SIZE}) — place or discard an item first.`,
      });
      return null;
    }

    const definition = pickFromPool(STARTER_RELICS, rng);
    const rarity: Rarity = clampUnit(rng()) < 0.65 ? 'common' : 'uncommon';
    const instanceId = `relic_${state.nextIdSeq}`;
    const item = createItemInstance(definition, rarity, instanceId);

    set({
      lootTray: [...state.lootTray, item],
      trayRotations: { ...state.trayRotations, [instanceId]: 0 },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Found ${capitalize(rarity)} ${item.name} Relic`,
    });
    return item;
  },

  openCompanionBox: (rng = Math.random) => {
    const state = get();
    const instanceId = `comp_${state.nextIdSeq}`;
    const rolled = rollGachaCompanion(STARTER_COMPANIONS, rng, instanceId);
    const fusion = addOrFuseCompanion(state.companions, rolled);

    set({
      ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: fusion.fused
        ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (${capitalize(fusion.companion.rarity)})`
        : `Recruited ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
    });
    if (fusion.fused) {
      sfx.playMergeChime(fusion.companion.rarity);
      vibrateDefendSuccess();
    }
    return fusion.companion;
  },

  claimRewardCompanionBox: (rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'companion', rng);
    if (state.pendingCompanionBoxes <= 0) {
      return null;
    }

    const instanceId = `comp_${state.nextIdSeq}`;
    const rolled = rollGachaCompanion(STARTER_COMPANIONS, effectiveRng, instanceId);
    const canFuse = state.companions.companions.some(
      (entry) => entry.companion.id === rolled.id && entry.companion.level < MAX_COMPANION_LEVEL,
    );
    const maxPets = getCampBonuses(state.meta).maxCompanions;
    if (!canFuse && state.companions.companions.length >= maxPets) {
      set({
        toastMessage: `Companion roster full (${maxPets}/${maxPets}) — upgrade Beastmaster Whistle at Camp!`,
      });
      return null;
    }

    const fusion = addOrFuseCompanion(state.companions, rolled);
    set({
      ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
      pendingCompanionBoxes: state.pendingCompanionBoxes - 1,
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: fusion.fused
        ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (${capitalize(fusion.companion.rarity)})`
        : `Companion Box Opened: ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
    });
    if (fusion.fused) {
      sfx.playMergeChime(fusion.companion.rarity);
    } else {
      sfx.playChestPop();
    }
    vibrateDefendSuccess();
    persistBetweenWavesIfClear(get, set);
    return fusion.companion;
  },

  placeFromTray: (instanceId, row, col, rotation) => {
    const state = get();
    const item = state.lootTray.find((entry) => entry.instanceId === instanceId);
    if (!item) {
      return false;
    }

    const targetRotation = rotation ?? state.trayRotations[instanceId] ?? 0;
    const orientedShape = rotateShapeByDegrees(item.shape, targetRotation);
    if (!canPlaceItem(state.grid, orientedShape, row, col)) {
      return false;
    }

    const nextGrid = placeItem(state.grid, item, row, col, targetRotation);
    const nextTray = state.lootTray.filter((entry) => entry.instanceId !== instanceId);
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[instanceId];

    const nextSelection: SelectedItem | null =
      state.selectedItem?.source === 'tray' && state.selectedItem.instanceId === instanceId
        ? { source: 'grid', instanceId }
        : state.selectedItem;

    const synced = deriveAndSyncCombat(
      nextGrid,
      state.companions,
      state.combat,
      state.dailyConfig?.mutator,
      state.selectedClassId,
    );
    const featCheck = applyFeatCheck(state.meta, {
      activeSynergyCount: synced.loadout.activeSynergies.length,
    });

    set({
      ...synced,
      ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
      ...(featCheck.featToast ? { toastMessage: featCheck.featToast } : {}),
    });
    sfx.playGridSnap();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  mergeFromTray: (trayInstanceId, targetGridInstanceId, rng = Math.random) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'merge', rng);
    const trayItem = state.lootTray.find((entry) => entry.instanceId === trayInstanceId);
    const targetItem = state.grid.items[targetGridInstanceId];
    if (!trayItem || !targetItem || !canMergeItems(trayItem, targetItem)) {
      return false;
    }

    const mergedId = `merged_${state.nextIdSeq}`;
    const result = mergeItemIntoGridTarget(state.grid, trayItem, targetGridInstanceId, {
      rng: effectiveRng,
      newInstanceId: mergedId,
    });

    const nextTray = state.lootTray.filter((entry) => entry.instanceId !== trayInstanceId);
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[trayInstanceId];

    const synced = deriveAndSyncCombat(
      result.grid,
      state.companions,
      state.combat,
      state.dailyConfig?.mutator,
      state.selectedClassId,
    );
    const featCheck = applyFeatCheck(state.meta, {
      activeSynergyCount: synced.loadout.activeSynergies.length,
      hasLegendaryItem: result.mergedItem.rarity === 'legendary',
    });

    const oriented = rotateShapeByDegrees(result.mergedItem.shape, result.mergedItem.rotation);
    const [anchorDr, anchorDc] = oriented[0] ?? [0, 0];
    const mergeEffect: MergeEffectEvent = {
      id: `mfx_${state.nextIdSeq}_${Date.now()}`,
      itemInstanceId: result.mergedItem.instanceId,
      row: result.mergedItem.row + anchorDr,
      col: result.mergedItem.col + anchorDc,
      rarity: result.mergedItem.rarity,
      statDeltas: buildMergeStatDeltas(state.loadout, synced.loadout, result.mergedItem.stats),
      bonusAffixLabel: result.rolledAffix ? formatAffixSummary(result.rolledAffix) : null,
      timestamp: Date.now(),
    };

    set({
      ...synced,
      ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      lastMergeEffect: mergeEffect,
      runStats: {
        ...state.runStats,
        highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
        legendariesForged:
          state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
      },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: featCheck.featToast
        ? `${buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix)} • ${featCheck.featToast}`
        : buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix),
    });
    sfx.playMergeChime(result.mergedItem.rarity);
    vibrateMergeSuccess();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  moveGridItem: (instanceId, toRow, toCol, newRotation) => {
    const state = get();
    if (!canMoveItem(state.grid, instanceId, toRow, toCol, newRotation)) {
      return false;
    }

    const nextGrid = moveItem(state.grid, instanceId, toRow, toCol, newRotation);
    const synced = deriveAndSyncCombat(
      nextGrid,
      state.companions,
      state.combat,
      state.dailyConfig?.mutator,
      state.selectedClassId,
    );
    const featCheck = applyFeatCheck(state.meta, {
      activeSynergyCount: synced.loadout.activeSynergies.length,
    });
    set({
      ...synced,
      ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
      ...(featCheck.featToast ? { toastMessage: featCheck.featToast } : {}),
    });
    sfx.playGridSnap();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  swapGridItem: (sourceId, toRow, toCol, newRotation) => {
    const state = get();
    if (!canSwapGridItem(state.grid, sourceId, toRow, toCol, newRotation)) {
      return false;
    }

    const sourceName = state.grid.items[sourceId]?.name ?? 'Item';
    const result = swapGridItems(state.grid, sourceId, toRow, toCol, newRotation);
    const displacedName = state.grid.items[result.displacedId]?.name ?? 'Item';

    const synced = deriveAndSyncCombat(
      result.grid,
      state.companions,
      state.combat,
      state.dailyConfig?.mutator,
      state.selectedClassId,
    );
    const featCheck = applyFeatCheck(state.meta, {
      activeSynergyCount: synced.loadout.activeSynergies.length,
    });

    set({
      ...synced,
      ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
      toastMessage: featCheck.featToast ?? `Swapped ${sourceName} ⇄ ${displacedName}`,
    });
    sfx.playGridSnap();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  mergeGridItems: (sourceId, targetId, rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'merge', rng);
    const source = state.grid.items[sourceId];
    const target = state.grid.items[targetId];
    if (!source || !target || !canMergeItems(source, target)) {
      return false;
    }

    const mergedId = `merged_${state.nextIdSeq}`;
    const result = mergeItems(state.grid, sourceId, targetId, {
      rng: effectiveRng,
      newInstanceId: mergedId,
    });

    const synced = deriveAndSyncCombat(
      result.grid,
      state.companions,
      state.combat,
      state.dailyConfig?.mutator,
      state.selectedClassId,
    );
    const featCheck = applyFeatCheck(state.meta, {
      activeSynergyCount: synced.loadout.activeSynergies.length,
      hasLegendaryItem: result.mergedItem.rarity === 'legendary',
    });

    const oriented = rotateShapeByDegrees(result.mergedItem.shape, result.mergedItem.rotation);
    const [anchorDr, anchorDc] = oriented[0] ?? [0, 0];
    const mergeEffect: MergeEffectEvent = {
      id: `mfx_${state.nextIdSeq}_${Date.now()}`,
      itemInstanceId: result.mergedItem.instanceId,
      row: result.mergedItem.row + anchorDr,
      col: result.mergedItem.col + anchorDc,
      rarity: result.mergedItem.rarity,
      statDeltas: buildMergeStatDeltas(state.loadout, synced.loadout, result.mergedItem.stats),
      bonusAffixLabel: result.rolledAffix ? formatAffixSummary(result.rolledAffix) : null,
      timestamp: Date.now(),
    };

    set({
      ...synced,
      ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      lastMergeEffect: mergeEffect,
      runStats: {
        ...state.runStats,
        highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
        legendariesForged:
          state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
      },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: featCheck.featToast
        ? `${buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix)} • ${featCheck.featToast}`
        : buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix),
    });
    sfx.playMergeChime(result.mergedItem.rarity);
    vibrateMergeSuccess();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  rotateSelectedItem: () => {
    const state = get();
    if (!state.selectedItem) {
      return false;
    }

    if (state.selectedItem.source === 'grid') {
      const item = state.grid.items[state.selectedItem.instanceId];
      if (!item) {
        return false;
      }

      const nextRotation = nextClockwiseRotation(item.rotation);
      if (!canMoveItem(state.grid, item.instanceId, item.row, item.col, nextRotation)) {
        set({
          toastMessage: `Cannot rotate ${item.name} in place — space blocked.`,
        });
        return false;
      }

      const nextGrid = moveItem(state.grid, item.instanceId, item.row, item.col, nextRotation);
      set(deriveAndSyncCombat(nextGrid, state.companions, state.combat));
      return true;
    }

    const trayItem = state.lootTray.find(
      (entry) => entry.instanceId === state.selectedItem?.instanceId,
    );
    if (!trayItem) {
      return false;
    }

    const currentRotation = state.trayRotations[trayItem.instanceId] ?? 0;
    const nextRotation = nextClockwiseRotation(currentRotation);
    set({
      trayRotations: {
        ...state.trayRotations,
        [trayItem.instanceId]: nextRotation,
      },
    });
    return true;
  },

  autoFitTrayItem: (instanceId) => {
    const state = get();
    const item = state.lootTray.find((entry) => entry.instanceId === instanceId);
    if (!item) {
      return false;
    }

    const fit = findFirstFit(state.grid, item.shape);
    if (!fit) {
      set({ toastMessage: `Bag Full — no space fits ${item.name}.` });
      return false;
    }

    const nextGrid = placeItem(state.grid, item, fit.row, fit.col, fit.rotation);
    const nextTray = state.lootTray.filter((entry) => entry.instanceId !== instanceId);
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[instanceId];

    const nextSelection: SelectedItem | null =
      state.selectedItem?.source === 'tray' && state.selectedItem.instanceId === instanceId
        ? { source: 'grid', instanceId }
        : state.selectedItem;

    set({
      ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
      toastMessage: `Auto-fitted ${item.name} into backpack.`,
    });
    return true;
  },

  autoFitAllTray: () => {
    const state = get();
    if (state.lootTray.length === 0) {
      set({ toastMessage: 'Loot tray is empty.' });
      return 0;
    }

    let workingGrid = state.grid;
    const remainingTray: ItemInstance[] = [];
    const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
    const placedIds = new Set<string>();
    let placedCount = 0;

    // Smart auto-pack: place larger / awkward polyomino shapes before 1x1 gap fillers
    const orderedTray = [...state.lootTray].sort((a, b) => b.shape.length - a.shape.length);

    for (const item of orderedTray) {
      const fit = findFirstFit(workingGrid, item.shape);
      if (fit) {
        workingGrid = placeItem(workingGrid, item, fit.row, fit.col, fit.rotation);
        delete nextTrayRotations[item.instanceId];
        placedIds.add(item.instanceId);
        placedCount += 1;
      } else {
        remainingTray.push(item);
      }
    }

    let nextSelection = state.selectedItem;
    if (nextSelection?.source === 'tray' && placedIds.has(nextSelection.instanceId)) {
      nextSelection = { source: 'grid', instanceId: nextSelection.instanceId };
    }

    let toastMessage: string;
    if (placedCount === 0) {
      toastMessage = 'Bag Full — could not fit any tray items.';
    } else if (remainingTray.length > 0) {
      toastMessage = `Bag Full — fitted ${placedCount}, ${remainingTray.length} left in tray.`;
    } else {
      toastMessage = `Auto-fitted ${placedCount} item${placedCount === 1 ? '' : 's'} into backpack.`;
    }

    set({
      ...deriveAndSyncCombat(workingGrid, state.companions, state.combat),
      lootTray: remainingTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
      toastMessage,
    });
    return placedCount;
  },

  salvageItem: (source, instanceId) => {
    const state = get();
    const ascScrapMult = getAscensionModifiers(state.ascensionLevel).scrapRewardMultiplier;
    const biomeScrapMult = BIOMES_BY_ID[state.biomeId]?.lootBias.scrapMultiplier ?? 1;
    const totalScrapMult = ascScrapMult * biomeScrapMult;
    const clearSelection =
      state.selectedItem?.source === source && state.selectedItem.instanceId === instanceId
        ? null
        : state.selectedItem;

    if (source === 'grid') {
      const existing = state.grid.items[instanceId];
      if (!existing) return 0;
      const gain = Math.round(getSalvageValue(existing, state.selectedClassId) * totalScrapMult);
      const nextGrid = removeItem(state.grid, instanceId);
      set({
        ...deriveAndSyncCombat(
          nextGrid,
          state.companions,
          state.combat,
          state.dailyConfig?.mutator,
          state.selectedClassId,
        ),
        scrap: state.scrap + gain,
        selectedItem: clearSelection,
        toastMessage: `Salvaged ${existing.name} (+${gain} Scrap)`,
      });
      sfx.playSalvageClink();
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return gain;
    }

    const trayItem = state.lootTray.find((entry) => entry.instanceId === instanceId);
    if (!trayItem) return 0;
    const gain = Math.round(getSalvageValue(trayItem, state.selectedClassId) * totalScrapMult);
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[instanceId];

    set({
      lootTray: state.lootTray.filter((entry) => entry.instanceId !== instanceId),
      trayRotations: nextTrayRotations,
      scrap: state.scrap + gain,
      selectedItem: clearSelection,
      toastMessage: `Salvaged ${trayItem.name} (+${gain} Scrap)`,
    });
    sfx.playSalvageClink();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return gain;
  },

  forgeItem: (category, rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'forge', rng);
    const campDiscount = getCampBonuses(state.meta).forgeDiscountRatio;
    const discountRatio = state.tinkerDiscountActive
      ? 1 - (1 - campDiscount) * (1 - WANDERING_TINKER_DISCOUNT_RATIO)
      : campDiscount;
    const res = forgeTargetedItem(state.scrap, category, state.combat.waveNumber, effectiveRng, {
      instanceId: `forged_${category}_${state.nextIdSeq}`,
      discountRatio,
    });

    if (!res.ok) {
      set({ toastMessage: `Need ${res.cost} Scrap to forge ${category}.` });
      return null;
    }

    const nextMeta = recordDiscoveredItems(state.meta, [res.item.definitionId]);
    if (nextMeta !== state.meta) saveMetaProfile(nextMeta);
    set({
      meta: nextMeta,
      scrap: res.scrap,
      tinkerDiscountActive: false,
      lootTray: [...state.lootTray, res.item],
      trayRotations: { ...state.trayRotations, [res.item.instanceId]: 0 },
      runStats: {
        ...state.runStats,
        highestRarity: maxRarity(state.runStats.highestRarity, res.item.rarity),
      },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Forged ${capitalize(res.item.rarity)} ${res.item.name} (-${res.cost} Scrap)`,
    });
    sfx.playMergeChime(res.item.rarity);
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return res.item;
  },

  rerollGridItemAffix: (instanceId, rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'forge', rng);
    const discountRatio = getCampBonuses(state.meta).forgeDiscountRatio;
    const res = rerollBonusAffix(state.scrap, state.grid, instanceId, effectiveRng, {
      discountRatio,
    });
    if (!res.ok) {
      const msg =
        res.reason === 'insufficient_scrap'
          ? `Need ${res.cost} Scrap to reroll affix.`
          : 'Only Epic or Legendary grid items can reroll affixes.';
      set({ toastMessage: msg });
      return false;
    }

    set({
      ...deriveAndSyncCombat(res.grid, state.companions, state.combat),
      scrap: res.scrap,
      toastMessage: `Rerolled ${res.updatedItem.name}: ${formatAffixSummary(res.newAffix)} (-${res.cost} Scrap)`,
    });
    sfx.playMergeChime(res.updatedItem.rarity);
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  purchaseCompanionBox: (rng) => {
    const state = get();
    const effectiveRng = resolveRunRng(state, 'companion', rng);
    const bonuses = getCampBonuses(state.meta);
    const effectiveDiscount = state.tinkerDiscountActive
      ? 1 - (1 - bonuses.forgeDiscountRatio) * (1 - WANDERING_TINKER_DISCOUNT_RATIO)
      : bonuses.forgeDiscountRatio;

    const res = buyCompanionBox(state.scrap, effectiveRng, {
      instanceId: `comp_${state.nextIdSeq}`,
      discountRatio: effectiveDiscount,
    });
    if (!res.ok) {
      set({ toastMessage: `Need ${res.cost} Scrap to buy Companion Box.` });
      return null;
    }

    const canFuse = state.companions.companions.some(
      (entry) =>
        entry.companion.id === res.companion.id && entry.companion.level < MAX_COMPANION_LEVEL,
    );
    if (!canFuse && state.companions.companions.length >= bonuses.maxCompanions) {
      set({
        toastMessage: `Companion roster full (${bonuses.maxCompanions}/${bonuses.maxCompanions}) — upgrade Beastmaster Whistle at Camp!`,
      });
      return null;
    }

    const fusion = addOrFuseCompanion(state.companions, res.companion);
    set({
      ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
      scrap: res.scrap,
      tinkerDiscountActive: false,
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: fusion.fused
        ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (-${res.cost} Scrap)`
        : `Forged Companion Box: ${res.companion.name} (${capitalize(res.companion.rarity)}) (-${res.cost} Scrap)`,
    });
    if (fusion.fused) {
      sfx.playMergeChime(fusion.companion.rarity);
    } else {
      sfx.playChestPop();
    }
    vibrateDefendSuccess();
    persistBetweenWavesIfClear(get, set);
    return fusion.companion;
  },

  discardItem: (source, instanceId) => {
    const state = get();
    const clearSelection =
      state.selectedItem?.source === source && state.selectedItem.instanceId === instanceId
        ? null
        : state.selectedItem;

    if (source === 'grid') {
      const existing = state.grid.items[instanceId];
      if (!existing) return;
      const nextGrid = removeItem(state.grid, instanceId);
      set({
        ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
        selectedItem: clearSelection,
        toastMessage: `Discarded ${existing.name}.`,
      });
      return;
    }

    const trayItem = state.lootTray.find((entry) => entry.instanceId === instanceId);
    if (!trayItem) return;
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[instanceId];

    set({
      lootTray: state.lootTray.filter((entry) => entry.instanceId !== instanceId),
      trayRotations: nextTrayRotations,
      selectedItem: clearSelection,
      toastMessage: `Discarded ${trayItem.name}.`,
    });
  },

  clearGrid: () => {
    const state = get();
    const emptyGrid = createEmptyGrid();
    set({
      ...deriveAndSyncCombat(emptyGrid, state.companions, state.combat),
      lootTray: [],
      trayRotations: {},
      selectedItem: null,
      toastMessage: 'Backpack and loot tray cleared.',
    });
  },

  stepCombat: (dt, rng) => {
    const state = get();
    const canStepStatus =
      state.combat.status === 'fighting' || state.combat.status === 'wave_outro';
    if (state.isCombatPaused || !canStepStatus) {
      return [];
    }

    const combatRng = resolveRunRng(state, 'combat', rng);
    const prevStatus = state.combat.status;
    const res = tickCombat(state.combat, dt, combatRng);
    const updatedStats = accumulateCombatEvents(state.runStats, res.events);

    if (
      prevStatus !== 'run_victory' &&
      res.state.status === 'run_victory' &&
      state.rewardedWaveNumber !== res.state.waveNumber
    ) {
      const rewardRng = resolveRunRng(state, 'rewards', rng);
      const campBonuses = getCampBonuses(state.meta);
      const ascMods = getAscensionModifiers(state.ascensionLevel);
      const bossReward = generateWaveRewards(res.state.waveNumber, rewardRng, {
        idPrefix: `boss_w${res.state.waveNumber}_r${state.nextIdSeq}`,
        bonusItemCount: campBonuses.extraLootChoice,
        bonusRelicCount: state.dailyConfig?.mutator.bonusRelicsPerWave ?? 0,
        guaranteedMinRarity: state.ascensionLevel > 0 ? 'epic' : 'rare',
        rarityBoost: ascMods.rarityBoost,
        lootBias: BIOMES_BY_ID[state.biomeId]?.lootBias,
      });
      const nextTray = [...state.lootTray, ...bossReward.items];
      const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
      let bestRarity = updatedStats.highestRarity;
      for (const item of bossReward.items) {
        nextTrayRotations[item.instanceId] = 0;
        bestRarity = maxRarity(bestRarity, item.rarity);
      }

      const finalRunStats: RunStats = {
        ...updatedStats,
        wavesCleared: updatedStats.wavesCleared + 1,
        highestRarity: bestRarity,
        ascensionKeysEarned: updatedStats.ascensionKeysEarned + 1,
      };
      let nextMeta = recordRunVictory(
        state.meta,
        state.biomeId,
        state.ascensionLevel,
        finalRunStats,
        state.selectedClassId,
      );
      nextMeta = recordDiscoveredItems(
        nextMeta,
        bossReward.items.map((item) => item.definitionId),
      );
      nextMeta = recordRunHistoryEntry(nextMeta, {
        id: `run_${Date.now()}_w${res.state.waveNumber}`,
        dateIso: new Date().toISOString(),
        mode: state.isDailyRun ? 'daily' : state.isEndlessMode ? 'endless' : 'standard',
        biomeId: state.biomeId,
        classId: state.selectedClassId,
        ascensionLevel: state.ascensionLevel,
        waveReached: res.state.waveNumber,
        victory: true,
        perfectParries: finalRunStats.perfectParries,
        perfectDodges: finalRunStats.perfectDodges,
        highestRarity: finalRunStats.highestRarity,
      });
      if (state.isDailyRun && state.dailyConfig) {
        nextMeta = recordDailyHistoryEntry(nextMeta, {
          dateKey: state.dailyConfig.dateKey,
          biomeId: state.dailyConfig.biomeId,
          ascensionLevel: state.dailyConfig.ascensionLevel,
          mutatorId: state.dailyConfig.mutator.id,
          cleared: true,
          wavesCleared: finalRunStats.wavesCleared,
          perfectParries: finalRunStats.perfectParries,
          perfectDodges: finalRunStats.perfectDodges,
          highestRarity: finalRunStats.highestRarity,
        });
      }
      const victoryFeatCheck = applyFeatCheck(nextMeta, {
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        victory: true,
        waveReached: res.state.waveNumber,
        runStats: finalRunStats,
        activeSynergyCount: state.loadout.activeSynergies.length,
      });
      nextMeta = victoryFeatCheck.meta;
      saveMetaProfile(nextMeta);
      clearSavedRun();

      set({
        meta: nextMeta,
        savedRun: null,
        showRunSummary: true,
        combat: res.state,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        lastWaveReward: bossReward,
        pendingChestReveal: null,
        rewardedWaveNumber: res.state.waveNumber,
        pendingCompanionBoxes: state.pendingCompanionBoxes + bossReward.companionBoxCount,
        runStats: finalRunStats,
        isBagOpen: false,
        isCombatPaused: true,
        nextIdSeq: state.nextIdSeq + bossReward.items.length,
        toastMessage:
          victoryFeatCheck.featToast ??
          `Boss Defeated! +1 Ascension Key & ${bossReward.items.length} Boss Drops!`,
      });
    } else if (
      prevStatus !== 'wave_clear' &&
      res.state.status === 'wave_clear' &&
      state.rewardedWaveNumber !== res.state.waveNumber
    ) {
      const rewardRng = resolveRunRng(state, 'rewards', rng);
      const roadRng = resolveRunRng(state, 'roads', rng);
      const campBonuses = getCampBonuses(state.meta);
      const ascMods = getAscensionModifiers(state.ascensionLevel);
      const activeRoad = state.activeWaveRoadChoice;
      const isEvenWave = res.state.waveNumber % 2 === 0;
      const isEndlessBossClear = res.state.waveNumber >= 10 && res.state.waveNumber % 5 === 0;
      const roadBonusItems = activeRoad?.bonusClearItems ?? 0;
      const roadBonusScrap = (activeRoad?.bonusClearScrap ?? 0) + (isEndlessBossClear ? 40 : 0);
      const rewardBundle = generateWaveRewards(res.state.waveNumber, rewardRng, {
        idPrefix: `w${res.state.waveNumber}_r${state.nextIdSeq}`,
        bonusItemCount:
          (isEvenWave ? campBonuses.extraLootChoice : 0) +
          roadBonusItems +
          (isEndlessBossClear ? 1 : 0),
        bonusRelicCount: state.dailyConfig?.mutator.bonusRelicsPerWave ?? 0,
        guaranteedMinRarity: isEndlessBossClear
          ? 'epic'
          : activeRoad?.bonusClearMinRarity,
        rarityBoost: ascMods.rarityBoost,
        lootBias: BIOMES_BY_ID[state.biomeId]?.lootBias,
      });
      const nextTray = [...state.lootTray, ...rewardBundle.items];
      const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
      let bestRarity = updatedStats.highestRarity;
      for (const item of rewardBundle.items) {
        nextTrayRotations[item.instanceId] = 0;
        bestRarity = maxRarity(bestRarity, item.rarity);
      }

      const boxSuffix =
        rewardBundle.companionBoxCount > 0
          ? ` + ${rewardBundle.companionBoxCount} Companion Box!`
          : '';
      const scrapSuffix = roadBonusScrap > 0 ? ` +${roadBonusScrap} Scrap` : '';

      const nextRunStats: RunStats = {
        ...updatedStats,
        wavesCleared: updatedStats.wavesCleared + 1,
        highestRarity: bestRarity,
      };
      const nextPendingBoxes = state.pendingCompanionBoxes + rewardBundle.companionBoxCount;
      const nextSeq = state.nextIdSeq + rewardBundle.items.length;
      const nextScrap = state.scrap + roadBonusScrap;
      const nextRoadChoices = generateRoadChoices(res.state.waveNumber + 1, state.biomeId, roadRng);

      let nextMeta = recordDiscoveredItems(
        state.meta,
        rewardBundle.items.map((item) => item.definitionId),
      );
      if (res.state.waveNumber >= 6 && res.state.waveNumber > nextMeta.lifetimeStats.highestEndlessWave) {
        nextMeta = {
          ...nextMeta,
          lifetimeStats: {
            ...nextMeta.lifetimeStats,
            highestEndlessWave: res.state.waveNumber,
          },
        };
      }
      const waveFeatCheck = applyFeatCheck(nextMeta, {
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        waveReached: res.state.waveNumber,
        runStats: nextRunStats,
        activeSynergyCount: state.loadout.activeSynergies.length,
      });
      nextMeta = waveFeatCheck.meta;
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }

      const snapshot: SavedRunSnapshot = {
        version: RUN_SNAPSHOT_VERSION,
        biomeId: state.biomeId,
        selectedClassId: state.selectedClassId,
        ascensionLevel: state.ascensionLevel,
        waveNumber: res.state.waveNumber,
        grid: state.grid,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        companions: state.companions,
        scrap: nextScrap,
        pendingCompanionBoxes: nextPendingBoxes,
        roadChoices: nextRoadChoices,
        selectedRoadChoice: null,
        roadChoiceLocked: false,
        tinkerDiscountActive: false,
        dailyConfig: state.dailyConfig,
        isEndlessMode: state.isEndlessMode || res.state.waveNumber >= 6,
        runStats: nextRunStats,
        nextIdSeq: nextSeq,
        savedAtIso: new Date().toISOString(),
      };
      saveActiveRun(snapshot);

      set({
        meta: nextMeta,
        savedRun: snapshot,
        combat: res.state,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        scrap: nextScrap,
        lastWaveReward: rewardBundle,
        pendingChestReveal: rewardBundle,
        rewardedWaveNumber: res.state.waveNumber,
        pendingCompanionBoxes: nextPendingBoxes,
        roadChoices: nextRoadChoices,
        selectedRoadChoice: null,
        activeWaveRoadChoice: null,
        roadChoiceLocked: false,
        tinkerDiscountActive: false,
        runStats: nextRunStats,
        isBagOpen: true,
        isCombatPaused: true,
        nextIdSeq: nextSeq,
        toastMessage:
          waveFeatCheck.featToast ??
          `Wave ${res.state.waveNumber} Cleared! +${rewardBundle.items.length} Items Dropped${scrapSuffix}${boxSuffix}`,
      });
    } else {
      let nextMeta = state.meta;
      if (res.state.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, res.state.enemy.definitionId);
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }
      }
      set({
        ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
        combat: res.state,
        runStats: updatedStats,
      });
    }

    emitCombatEvents(res.events);
    return res.events;
  },

  combatAttack: (rng) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerAttack(state.combat, resolveRunRng(state, 'combat', rng));
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  pressDefend: () => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = pressPlayerDefend(state.combat);
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  releaseDefend: () => {
    const state = get();
    const res = releasePlayerDefend(state.combat);
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  setAttackHeld: (held, rng) => {
    const state = get();
    if (held && state.isCombatPaused) return [];
    const res = setPlayerAttackHeld(state.combat, held, resolveRunRng(state, 'combat', rng));
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  clearHeldCombatInputs: () => {
    const state = get();
    const cleared = clearPlayerHeldInputs(state.combat);
    if (cleared !== state.combat) {
      set({ combat: cleared });
    }
  },

  combatSpecial: (rng) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerSpecial(state.combat, resolveRunRng(state, 'combat', rng));
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  combatUltimate: (rng) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerUltimate(state.combat, resolveRunRng(state, 'combat', rng));
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  restartWave: (waveNumber) => {
    const state = get();
    const targetWave = waveNumber ?? state.combat.waveNumber;
    const enemies = applyDailyMutatorToEnemies(
      getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
      state.dailyConfig?.mutator,
    );
    const nextCombat = createCombatState(state.loadout, state.companions, targetWave, enemies);
    let nextMeta = state.meta;
    if (nextCombat.enemy?.definitionId) {
      nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }
    }

    set({
      ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      lastWaveReward: null,
      pendingChestReveal: null,
      rewardedWaveNumber: null,
      toastMessage: `Wave ${targetWave} started!`,
    });
  },

  startNextWave: () => {
    const state = get();
    const targetWave = state.combat.waveNumber + 1;
    const chosenRoad = state.selectedRoadChoice ?? createStandardRoadChoice(targetWave);
    const baseEnemies = applyDailyMutatorToEnemies(
      getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
      state.dailyConfig?.mutator,
    );
    const roadScaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
    const rawNextCombat = createNextWaveCombatState(
      state.combat,
      state.loadout,
      state.companions,
      roadScaledEnemies,
    );
    const nextCombat = applyRoadChoiceToCombatState(rawNextCombat, chosenRoad);

    const isNextBoss = targetWave % 5 === 0;
    const roadLabel = isNextBoss
      ? `BOSS FIGHT — Wave ${targetWave}!`
      : chosenRoad.kind === 'elite_ambush'
        ? `Wave ${targetWave} — Elite Ambush!`
        : chosenRoad.kind === 'blood_shrine'
          ? `Wave ${targetWave} — Blood Pact (75% HP)!`
          : `Advancing to Wave ${targetWave}!`;

    let nextMeta = state.meta;
    if (nextCombat.enemy?.definitionId) {
      nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }
    }

    set({
      ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      lastWaveReward: null,
      pendingChestReveal: null,
      rewardedWaveNumber: null,
      roadChoices: [],
      selectedRoadChoice: null,
      activeWaveRoadChoice: isNextBoss ? null : chosenRoad,
      roadChoiceLocked: false,
      tinkerDiscountActive: false,
      toastMessage: roadLabel,
    });
  },

  nextWave: () => {
    get().startNextWave();
  },

  instantClearWave: () => {
    const state = get();
    if (state.combat.status !== 'fighting') {
      return [];
    }

    const res = forceWaveOutro(state.combat);
    set({
      combat: res.state,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
    });
    emitCombatEvents(res.events);
    return res.events;
  },

  spawnTestEnemy: () => {
    const state = get();
    const nextCombat = spawnCombatEnemy(state.combat, undefined, 0.35);
    let nextMeta = state.meta;
    if (nextCombat.enemy?.definitionId) {
      nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }
    }

    set({
      ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      toastMessage: `Spawned ${nextCombat.enemy?.name ?? 'Enemy'}!`,
    });
  },

  resetStore: () => set(createInitialGameState()),
}));
