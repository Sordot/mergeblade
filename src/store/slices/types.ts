import type { StoreApi } from 'zustand';
import { bgm } from '../../audio/bgm';
import { setHapticsEnabled } from '../../audio/haptics';
import { sfx } from '../../audio/sfx';
import { getBiomeWaveEnemies } from '../../data/biomes';
import { DEFAULT_HERO_CLASS_ID, HERO_CLASSES_BY_ID } from '../../data/classes';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../../data/items';
import {
  applyDailyMutatorToEnemies,
  applyDailyMutatorToLoadout,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  createSeededRng,
  evaluateFeats,
  getCampBonuses,
  placeItem,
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
  type ItemInstance,
  type LoadoutStatDelta,
  type MetaProfile,
  type PlayerCombatStats,
  type Rarity,
  type RoadChoice,
  type RngFn,
  type Rotation,
  type RunSummaryStats,
  type WaveRewardBundle,
} from '../../engine';
import {
  RUN_SNAPSHOT_VERSION,
  loadMetaProfile,
  loadSavedRun,
  loadUserSettings,
  saveActiveRun,
  saveMetaProfile,
  type KeybindAction,
  type SavedRunSnapshot,
  type UserSettings,
} from '../persistence';

export const MAX_LOOT_TRAY_SIZE = 12 as const;

export interface SelectedItem {
  source: 'grid' | 'tray';
  instanceId: string;
}

export const MAX_ACTIVE_MERGE_EFFECTS = 4 as const;

export interface MergeEffectEvent {
  id: string;
  itemInstanceId: string;
  itemName: string;
  row: number;
  col: number;
  centerRow: number;
  centerCol: number;
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
  occupiedCells: readonly [number, number][];
  rarity: Rarity;
  tierNumber: number;
  statDeltas: string[];
  bonusAffixLabel: string | null;
  timestamp: number;
}

export interface PlacedSettleEvent {
  id: string;
  instanceIds: string[];
  timestamp: number;
}

export interface RotateSpinEvent {
  instanceId: string;
  source: 'grid' | 'tray';
  seq: number;
}

export interface InvalidShakeEvent {
  instanceId: string;
  source: 'grid' | 'tray';
  seq: number;
}

export interface CompanionRevealEvent {
  id: string;
  companion: Companion;
  wasFused: boolean;
  previousLevel: number;
  newLevel: number;
  previousPower: number;
  newPower: number;
  previousRarity: Rarity;
  promotedRarity: boolean;
}

export interface CompanionFuseFlash {
  instanceId: string;
  newLevel: number;
  wasFused: boolean;
  role: Companion['type'];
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

export function emitCombatEvents(events: readonly CombatEvent[]): void {
  if (events.length === 0) return;
  for (const listener of combatEventListeners) {
    listener(events);
  }
}

export type RunStats = RunSummaryStats;
export type PlayerStatDelta = LoadoutStatDelta;

export const RARITY_RANK: Readonly<Record<Rarity, number>> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

export function createInitialRunStats(): RunStats {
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

export function maxRarity(a: Rarity, b: Rarity): Rarity {
  return RARITY_RANK[b] > RARITY_RANK[a] ? b : a;
}

export function capitalize(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

export function formatAffixSummary(affix: BonusAffix): string {
  switch (affix.type) {
    case 'bonusDamage':
      return `+${affix.value} Bonus Damage`;
    case 'critChance':
      return `+${Math.round(affix.value * 1000) / 10}% Crit Chance`;
    case 'blockWindow':
    case 'dodgeWindow':
      return `+${Math.round(affix.value * 1000)}ms Defend Window`;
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

export type DailyRngStream = 'combat' | 'rewards' | 'roads' | 'forge' | 'companion' | 'merge';

const activeDailyRngStreams = new Map<string, RngFn>();

export function resetDailyRngStreams(): void {
  activeDailyRngStreams.clear();
}

export function resolveRunRng(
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
  previewLoadoutDelta: LoadoutStatDelta | null;
  isMobileStatsOpen: boolean;
  isBagOpen: boolean;
  isRoadForkOpen: boolean;
  isManualPaused: boolean;
  isCombatPaused: boolean;
  lastWaveReward: WaveRewardBundle | null;
  pendingChestReveal: WaveRewardBundle | null;
  pendingCompanionReveal: CompanionRevealEvent | null;
  lastCompanionFuse: CompanionFuseFlash | null;
  rewardedWaveNumber: number | null;
  pendingCompanionBoxes: number;
  wavesWithoutMergeTwin: number;
  roadChoices: RoadChoice[];
  selectedRoadChoice: RoadChoice | null;
  activeWaveRoadChoice: RoadChoice | null;
  roadChoiceLocked: boolean;
  tinkerDiscountActive: boolean;
  lastMergeEffect: MergeEffectEvent | null;
  activeMergeEffects: MergeEffectEvent[];
  lastPlacedEffect: PlacedSettleEvent | null;
  lastRotatedEffect: RotateSpinEvent | null;
  lastInvalidShake: InvalidShakeEvent | null;
  toastMessage: string | null;
  nextIdSeq: number;
}

export interface MetaSliceActions {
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
  importSaveData: (jsonText: string) => { ok: boolean; error?: string };
  resetAllProgress: () => void;
  markTutorialSeen: () => void;
  resetStore: () => void;
}

export interface UiSliceActions {
  returnToTitle: () => void;
  setDevMode: (enabled: boolean) => void;
  openSettings: (open?: boolean) => void;
  updateSettings: (patch: Partial<Omit<UserSettings, 'version' | 'keybinds'>>) => void;
  setKeybind: (action: KeybindAction, rawKey: string) => boolean;
  resetKeybinds: () => void;
  setToastMessage: (message: string) => void;
  toggleBag: (open?: boolean) => void;
  requestStartNextWave: () => void;
  closeRoadFork: (openBag?: boolean) => void;
  toggleManualPause: (paused?: boolean) => void;
  toggleMobileStats: (open?: boolean) => void;
  setPreviewLoadoutDelta: (delta: LoadoutStatDelta | null) => void;
  selectItem: (selection: SelectedItem | null) => void;
  triggerInvalidShake: (source: 'grid' | 'tray', instanceId: string) => void;
  clearLastMergeEffect: () => void;
  dismissMergeEffect: (effectId: string) => void;
  clearLastPlacedEffect: () => void;
  dismissCompanionReveal: () => void;
  clearLastCompanionFuse: () => void;
  clearToast: () => void;
  collectChestRewards: () => void;
}

export interface BackpackSliceActions {
  selectRoadChoice: (choiceId: string, rng?: RngFn) => boolean;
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
  devEquipWeapon: (weaponId: string) => boolean;
  clearGrid: () => void;
}

export interface CombatSliceActions {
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
}

export type GameActions = MetaSliceActions &
  UiSliceActions &
  BackpackSliceActions &
  CombatSliceActions;

export type GameStore = GameState & GameActions;

export type StoreSet = StoreApi<GameStore>['setState'];
export type StoreGet = StoreApi<GameStore>['getState'];

export type DeriveAndSyncCombatFn = (
  grid: GridState,
  companions: CompanionSystemState,
  combat: CombatState,
  dailyMutator?: DailyMutator | null,
  classId?: HeroClassId,
) => Pick<GameState, 'grid' | 'loadout' | 'companions' | 'combat'>;

export function buildRunSnapshotFromState(state: GameState): SavedRunSnapshot {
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
    wavesWithoutMergeTwin: state.wavesWithoutMergeTwin,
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

export function applyFeatCheck(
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

export function persistBetweenWavesIfClear(get: StoreGet, set: StoreSet): void {
  const latest = get();
  if (latest.combat.status !== 'wave_clear') return;
  const snapshot = buildRunSnapshotFromState(latest);
  saveActiveRun(snapshot);
  set({ savedRun: snapshot });
}

export function applyRuntimeSettings(settings: UserSettings): void {
  sfx.applySettings({ volume: settings.sfxVolume, muted: settings.muted });
  bgm.applySettings({
    volume: settings.bgmVolume,
    muted: settings.bgmMuted,
    masterMuted: settings.muted,
  });
  setHapticsEnabled(settings.hapticsEnabled);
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

export function createInitialGameState(
  biomeId: BiomeId = 'twilight_road',
  ascensionLevel: number = 0,
  metaOverride?: MetaProfile,
  dailyConfig: DailyChallengeConfig | null = null,
  classId: HeroClassId = DEFAULT_HERO_CLASS_ID,
): GameState {
  const meta = metaOverride ?? loadMetaProfile();
  const settings = loadUserSettings();
  applyRuntimeSettings(settings);
  const savedRun = loadSavedRun();
  const campBonuses = getCampBonuses(meta);
  const safeAscension = Math.max(0, Math.floor(ascensionLevel));
  const resolvedClassId: HeroClassId = HERO_CLASSES_BY_ID[classId]
    ? classId
    : DEFAULT_HERO_CLASS_ID;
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
    previewLoadoutDelta: null,
    isMobileStatsOpen: false,
    isBagOpen: false,
    isRoadForkOpen: false,
    isManualPaused: false,
    isCombatPaused: false,
    lastWaveReward: null,
    pendingChestReveal: null,
    pendingCompanionReveal: null,
    lastCompanionFuse: null,
    rewardedWaveNumber: null,
    pendingCompanionBoxes: 0,
    wavesWithoutMergeTwin: 0,
    roadChoices: [],
    selectedRoadChoice: null,
    activeWaveRoadChoice: null,
    roadChoiceLocked: false,
    tinkerDiscountActive: false,
    lastMergeEffect: null,
    activeMergeEffects: [],
    lastPlacedEffect: null,
    lastRotatedEffect: null,
    lastInvalidShake: null,
    toastMessage: null,
    nextIdSeq: 1,
  };
}
