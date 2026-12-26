import { create } from 'zustand';
import { vibrateDefendSuccess, vibrateLight } from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { BIOMES_BY_ID, getBiomeWaveEnemies } from '../data/biomes';
import {
  COMPANIONS_BY_ID,
  ITEMS_BY_ID,
  STARTER_ARMOR,
  STARTER_COMPANIONS,
  STARTER_RELICS,
  STARTER_WEAPONS,
} from '../data/items';
import {
  addCompanionToSystem,
  buyCompanionBox,
  canMergeItems,
  canMoveItem,
  canPlaceItem,
  clearPlayerHeldInputs,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  findFirstFit,
  forceWaveOutro,
  forgeTargetedItem,
  generateWaveRewards,
  getAscensionModifiers,
  getCampBonuses,
  getSalvageValue,
  mergeItemIntoGridTarget,
  mergeItems,
  moveItem,
  placeItem,
  pressPlayerDefend,
  purchaseCampUpgrade,
  recordPartialRunStats,
  recordRunVictory,
  releasePlayerDefend,
  removeItem,
  rerollBonusAffix,
  rollGachaCompanion,
  rotateShapeByDegrees,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  startNextWave as createNextWaveCombatState,
  syncCombatCompanions,
  syncCombatLoadout,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type BiomeId,
  type BonusAffix,
  type CampUpgradeId,
  type CombatEvent,
  type CombatState,
  type Companion,
  type CompanionSystemState,
  type GridState,
  type ItemCategory,
  type ItemDefinition,
  type ItemInstance,
  type MetaProfile,
  type PlayerCombatStats,
  type Rarity,
  type RngFn,
  type Rotation,
  type RunSummaryStats,
  type WaveRewardBundle,
} from '../engine';
import {
  RUN_SNAPSHOT_VERSION,
  clearSavedRun,
  loadMetaProfile,
  loadSavedRun,
  saveActiveRun,
  saveMetaProfile,
  type SavedRunSnapshot,
} from './persistence';

export const MAX_LOOT_TRAY_SIZE = 12 as const;

export interface SelectedItem {
  source: 'grid' | 'tray';
  instanceId: string;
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

export interface GameState {
  screen: AppScreen;
  showRunSummary: boolean;
  devModeEnabled: boolean;
  meta: MetaProfile;
  savedRun: SavedRunSnapshot | null;
  biomeId: BiomeId;
  ascensionLevel: number;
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
  toastMessage: string | null;
  nextIdSeq: number;
}

export interface GameActions {
  startBiomeRun: (biomeId: BiomeId, ascensionLevel?: number) => void;
  resumeSavedRun: () => boolean;
  buyCampUpgrade: (upgradeId: CampUpgradeId) => boolean;
  abandonRun: () => void;
  endRunToSummary: () => void;
  returnToTitle: () => void;
  setDevMode: (enabled: boolean) => void;
  markTutorialSeen: () => void;
  toggleBag: (open?: boolean) => void;
  toggleManualPause: (paused?: boolean) => void;
  selectItem: (selection: SelectedItem | null) => void;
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
  }
}

function buildMergeToast(name: string, rarity: Rarity, rolledAffix: BonusAffix | null): string {
  const base = `Merged into ${capitalize(rarity)} ${name}!`;
  return rolledAffix ? `${base} Bonus: ${formatAffixSummary(rolledAffix)}` : base;
}

function buildInitialGrid(): GridState {
  let grid = createEmptyGrid();
  const starterSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'starter_sword_1');
  const starterRelic = createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'starter_relic_1');

  grid = placeItem(grid, starterSword, 0, 0, 0);
  grid = placeItem(grid, starterRelic, 1, 2, 0);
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
): Pick<GameState, 'grid' | 'loadout' | 'companions' | 'combat'> {
  const nextLoadout = computePlayerLoadout(grid);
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
    ascensionLevel: state.ascensionLevel,
    waveNumber: state.combat.waveNumber,
    grid: state.grid,
    lootTray: state.lootTray,
    trayRotations: state.trayRotations,
    companions: state.companions,
    scrap: state.scrap,
    pendingCompanionBoxes: state.pendingCompanionBoxes,
    runStats: state.runStats,
    nextIdSeq: state.nextIdSeq,
    savedAtIso: new Date().toISOString(),
  };
}

function persistBetweenWavesIfClear(get: () => GameStore, set: (partial: Partial<GameState>) => void): void {
  const latest = get();
  if (latest.combat.status !== 'wave_clear') return;
  const snapshot = buildRunSnapshotFromState(latest);
  saveActiveRun(snapshot);
  set({ savedRun: snapshot });
}

export function createInitialGameState(
  biomeId: BiomeId = 'twilight_road',
  ascensionLevel: number = 0,
  metaOverride?: MetaProfile,
): GameState {
  const meta = metaOverride ?? loadMetaProfile();
  const savedRun = loadSavedRun();
  const campBonuses = getCampBonuses(meta);
  const safeAscension = Math.max(0, Math.floor(ascensionLevel));
  const grid = buildInitialGrid();
  const loadout = computePlayerLoadout(grid);
  const starterCompanion = createCompanionFromTemplate(
    COMPANIONS_BY_ID.ember_fox,
    'common',
    'starter_comp_1',
    1,
  );
  const companions = createCompanionSystem([starterCompanion]);
  const combat = createCombatState(
    loadout,
    companions,
    1,
    getBiomeWaveEnemies(biomeId, 1, safeAscension),
  );

  return {
    screen: 'title',
    showRunSummary: false,
    devModeEnabled: resolveInitialDevMode(),
    meta,
    savedRun,
    biomeId,
    ascensionLevel: safeAscension,
    runStats: createInitialRunStats(),
    grid,
    loadout,
    combat,
    lootTray: [],
    trayRotations: {},
    companions,
    scrap: campBonuses.startingScrap,
    selectedItem: null,
    isBagOpen: false,
    isManualPaused: false,
    isCombatPaused: false,
    lastWaveReward: null,
    pendingChestReveal: null,
    rewardedWaveNumber: null,
    pendingCompanionBoxes: 0,
    toastMessage: null,
    nextIdSeq: 1,
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...createInitialGameState(),

  startBiomeRun: (biomeId, ascensionLevel = 0) => {
    const state = get();
    const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
    clearSavedRun();
    const fresh = createInitialGameState(biome.id, ascensionLevel, state.meta);
    set({
      ...fresh,
      screen: 'playing',
      showRunSummary: false,
      devModeEnabled: state.devModeEnabled,
      savedRun: null,
      toastMessage: `Entered ${biome.name}${ascensionLevel > 0 ? ` (Ascension ${ascensionLevel})` : ''}!`,
    });
  },

  resumeSavedRun: () => {
    const state = get();
    const snapshot = state.savedRun ?? loadSavedRun();
    if (!snapshot) return false;

    const loadout = computePlayerLoadout(snapshot.grid);
    const waveEnemies = getBiomeWaveEnemies(
      snapshot.biomeId,
      snapshot.waveNumber,
      snapshot.ascensionLevel,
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
    set({
      screen: 'playing',
      showRunSummary: false,
      biomeId: snapshot.biomeId,
      ascensionLevel: snapshot.ascensionLevel,
      runStats: snapshot.runStats,
      grid: snapshot.grid,
      loadout,
      combat: betweenWavesCombat,
      lootTray: snapshot.lootTray,
      trayRotations: snapshot.trayRotations,
      companions: snapshot.companions,
      scrap: snapshot.scrap,
      pendingCompanionBoxes: snapshot.pendingCompanionBoxes,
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
    const nextMeta = recordPartialRunStats(state.meta, state.runStats);
    saveMetaProfile(nextMeta);
    clearSavedRun();
    set({
      meta: nextMeta,
      savedRun: null,
      showRunSummary: true,
      isBagOpen: false,
      isCombatPaused: true,
      combat: clearPlayerHeldInputs(state.combat),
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

  markTutorialSeen: () => {
    const state = get();
    if (state.meta.hasSeenTutorial) return;
    const nextMeta: MetaProfile = { ...state.meta, hasSeenTutorial: true };
    saveMetaProfile(nextMeta);
    set({ meta: nextMeta });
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
        isCombatPaused: nextBagOpen || state.isManualPaused,
        combat: nextBagOpen ? clearPlayerHeldInputs(state.combat) : state.combat,
      };
    }),

  toggleManualPause: (paused) =>
    set((state) => {
      const nextManualPaused = paused !== undefined ? paused : !state.isManualPaused;
      const nextPaused = state.isBagOpen || nextManualPaused;
      return {
        isManualPaused: nextManualPaused,
        isCombatPaused: nextPaused,
        combat: nextPaused ? clearPlayerHeldInputs(state.combat) : state.combat,
      };
    }),

  selectItem: (selection) => set({ selectedItem: selection }),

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
    const nextCompanions = addCompanionToSystem(state.companions, rolled);

    set({
      ...deriveAndSyncCombat(state.grid, nextCompanions, state.combat),
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Recruited ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
    });
    return rolled;
  },

  claimRewardCompanionBox: (rng = Math.random) => {
    const state = get();
    if (state.pendingCompanionBoxes <= 0) {
      return null;
    }
    const maxPets = getCampBonuses(state.meta).maxCompanions;
    if (state.companions.companions.length >= maxPets) {
      set({
        toastMessage: `Companion roster full (${maxPets}/${maxPets}) — upgrade Beastmaster Whistle at Camp!`,
      });
      return null;
    }

    const instanceId = `comp_${state.nextIdSeq}`;
    const rolled = rollGachaCompanion(STARTER_COMPANIONS, rng, instanceId);
    const nextCompanions = addCompanionToSystem(state.companions, rolled);

    set({
      ...deriveAndSyncCombat(state.grid, nextCompanions, state.combat),
      pendingCompanionBoxes: state.pendingCompanionBoxes - 1,
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Companion Box Opened: ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
    });
    sfx.playChestPop();
    vibrateDefendSuccess();
    persistBetweenWavesIfClear(get, set);
    return rolled;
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

    set({
      ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
    });
    sfx.playGridSnap();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  mergeFromTray: (trayInstanceId, targetGridInstanceId, rng = Math.random) => {
    const state = get();
    const trayItem = state.lootTray.find((entry) => entry.instanceId === trayInstanceId);
    const targetItem = state.grid.items[targetGridInstanceId];
    if (!trayItem || !targetItem || !canMergeItems(trayItem, targetItem)) {
      return false;
    }

    const mergedId = `merged_${state.nextIdSeq}`;
    const result = mergeItemIntoGridTarget(state.grid, trayItem, targetGridInstanceId, {
      rng,
      newInstanceId: mergedId,
    });

    const nextTray = state.lootTray.filter((entry) => entry.instanceId !== trayInstanceId);
    const nextTrayRotations = { ...state.trayRotations };
    delete nextTrayRotations[trayInstanceId];

    set({
      ...deriveAndSyncCombat(result.grid, state.companions, state.combat),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      runStats: {
        ...state.runStats,
        highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
        legendariesForged:
          state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
      },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: buildMergeToast(
        result.mergedItem.name,
        result.mergedItem.rarity,
        result.rolledAffix,
      ),
    });
    sfx.playMergeChime(result.mergedItem.rarity);
    vibrateDefendSuccess();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  moveGridItem: (instanceId, toRow, toCol, newRotation) => {
    const state = get();
    if (!canMoveItem(state.grid, instanceId, toRow, toCol, newRotation)) {
      return false;
    }

    const nextGrid = moveItem(state.grid, instanceId, toRow, toCol, newRotation);
    set(deriveAndSyncCombat(nextGrid, state.companions, state.combat));
    sfx.playGridSnap();
    vibrateLight();
    persistBetweenWavesIfClear(get, set);
    return true;
  },

  mergeGridItems: (sourceId, targetId, rng = Math.random) => {
    const state = get();
    const source = state.grid.items[sourceId];
    const target = state.grid.items[targetId];
    if (!source || !target || !canMergeItems(source, target)) {
      return false;
    }

    const mergedId = `merged_${state.nextIdSeq}`;
    const result = mergeItems(state.grid, sourceId, targetId, {
      rng,
      newInstanceId: mergedId,
    });

    set({
      ...deriveAndSyncCombat(result.grid, state.companions, state.combat),
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      runStats: {
        ...state.runStats,
        highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
        legendariesForged:
          state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
      },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: buildMergeToast(
        result.mergedItem.name,
        result.mergedItem.rarity,
        result.rolledAffix,
      ),
    });
    sfx.playMergeChime(result.mergedItem.rarity);
    vibrateDefendSuccess();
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

    for (const item of state.lootTray) {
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
    const clearSelection =
      state.selectedItem?.source === source && state.selectedItem.instanceId === instanceId
        ? null
        : state.selectedItem;

    if (source === 'grid') {
      const existing = state.grid.items[instanceId];
      if (!existing) return 0;
      const gain = Math.round(getSalvageValue(existing) * ascScrapMult);
      const nextGrid = removeItem(state.grid, instanceId);
      set({
        ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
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
    const gain = Math.round(getSalvageValue(trayItem) * ascScrapMult);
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

  forgeItem: (category, rng = Math.random) => {
    const state = get();
    const discountRatio = getCampBonuses(state.meta).forgeDiscountRatio;
    const res = forgeTargetedItem(state.scrap, category, state.combat.waveNumber, rng, {
      instanceId: `forged_${category}_${state.nextIdSeq}`,
      discountRatio,
    });

    if (!res.ok) {
      set({ toastMessage: `Need ${res.cost} Scrap to forge ${category}.` });
      return null;
    }

    set({
      scrap: res.scrap,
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

  rerollGridItemAffix: (instanceId, rng = Math.random) => {
    const state = get();
    const discountRatio = getCampBonuses(state.meta).forgeDiscountRatio;
    const res = rerollBonusAffix(state.scrap, state.grid, instanceId, rng, {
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

  purchaseCompanionBox: (rng = Math.random) => {
    const state = get();
    const bonuses = getCampBonuses(state.meta);
    if (state.companions.companions.length >= bonuses.maxCompanions) {
      set({
        toastMessage: `Companion roster full (${bonuses.maxCompanions}/${bonuses.maxCompanions}) — upgrade Beastmaster Whistle at Camp!`,
      });
      return null;
    }

    const res = buyCompanionBox(state.scrap, rng, {
      instanceId: `comp_${state.nextIdSeq}`,
      discountRatio: bonuses.forgeDiscountRatio,
    });
    if (!res.ok) {
      set({ toastMessage: `Need ${res.cost} Scrap to buy Companion Box.` });
      return null;
    }

    const nextCompanions = addCompanionToSystem(state.companions, res.companion);
    set({
      ...deriveAndSyncCombat(state.grid, nextCompanions, state.combat),
      scrap: res.scrap,
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Forged Companion Box: ${res.companion.name} (${capitalize(res.companion.rarity)}) (-${res.cost} Scrap)`,
    });
    sfx.playChestPop();
    vibrateDefendSuccess();
    persistBetweenWavesIfClear(get, set);
    return res.companion;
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

  stepCombat: (dt, rng = Math.random) => {
    const state = get();
    const canStepStatus =
      state.combat.status === 'fighting' || state.combat.status === 'wave_outro';
    if (state.isCombatPaused || !canStepStatus) {
      return [];
    }

    const prevStatus = state.combat.status;
    const res = tickCombat(state.combat, dt, rng);
    const updatedStats = accumulateCombatEvents(state.runStats, res.events);

    if (
      prevStatus !== 'run_victory' &&
      res.state.status === 'run_victory' &&
      state.rewardedWaveNumber !== res.state.waveNumber
    ) {
      const campBonuses = getCampBonuses(state.meta);
      const ascMods = getAscensionModifiers(state.ascensionLevel);
      const bossReward = generateWaveRewards(res.state.waveNumber, rng, {
        idPrefix: `boss_w${res.state.waveNumber}_r${state.nextIdSeq}`,
        bonusItemCount: campBonuses.extraLootChoice,
        guaranteedMinRarity: state.ascensionLevel > 0 ? 'epic' : 'rare',
        rarityBoost: ascMods.rarityBoost,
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
      const nextMeta = recordRunVictory(
        state.meta,
        state.biomeId,
        state.ascensionLevel,
        finalRunStats,
      );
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
        toastMessage: `Boss Defeated! +1 Ascension Key & ${bossReward.items.length} Boss Drops!`,
      });
    } else if (
      prevStatus !== 'wave_clear' &&
      res.state.status === 'wave_clear' &&
      state.rewardedWaveNumber !== res.state.waveNumber
    ) {
      const campBonuses = getCampBonuses(state.meta);
      const ascMods = getAscensionModifiers(state.ascensionLevel);
      const isEvenWave = res.state.waveNumber % 2 === 0;
      const rewardBundle = generateWaveRewards(res.state.waveNumber, rng, {
        idPrefix: `w${res.state.waveNumber}_r${state.nextIdSeq}`,
        bonusItemCount: isEvenWave ? campBonuses.extraLootChoice : 0,
        rarityBoost: ascMods.rarityBoost,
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

      const nextRunStats: RunStats = {
        ...updatedStats,
        wavesCleared: updatedStats.wavesCleared + 1,
        highestRarity: bestRarity,
      };
      const nextPendingBoxes = state.pendingCompanionBoxes + rewardBundle.companionBoxCount;
      const nextSeq = state.nextIdSeq + rewardBundle.items.length;

      const snapshot: SavedRunSnapshot = {
        version: RUN_SNAPSHOT_VERSION,
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        waveNumber: res.state.waveNumber,
        grid: state.grid,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        companions: state.companions,
        scrap: state.scrap,
        pendingCompanionBoxes: nextPendingBoxes,
        runStats: nextRunStats,
        nextIdSeq: nextSeq,
        savedAtIso: new Date().toISOString(),
      };
      saveActiveRun(snapshot);

      set({
        savedRun: snapshot,
        combat: res.state,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        lastWaveReward: rewardBundle,
        pendingChestReveal: rewardBundle,
        rewardedWaveNumber: res.state.waveNumber,
        pendingCompanionBoxes: nextPendingBoxes,
        runStats: nextRunStats,
        isBagOpen: true,
        isCombatPaused: true,
        nextIdSeq: nextSeq,
        toastMessage: `Wave ${res.state.waveNumber} Cleared! +${rewardBundle.items.length} Items Dropped${boxSuffix}`,
      });
    } else {
      set({
        combat: res.state,
        runStats: updatedStats,
      });
    }

    emitCombatEvents(res.events);
    return res.events;
  },

  combatAttack: (rng = Math.random) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerAttack(state.combat, rng);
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

  setAttackHeld: (held, rng = Math.random) => {
    const state = get();
    if (held && state.isCombatPaused) return [];
    const res = setPlayerAttackHeld(state.combat, held, rng);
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

  combatSpecial: (rng = Math.random) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerSpecial(state.combat, rng);
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  combatUltimate: (rng = Math.random) => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerUltimate(state.combat, rng);
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
  },

  restartWave: (waveNumber) => {
    const state = get();
    const targetWave = waveNumber ?? state.combat.waveNumber;
    const nextCombat = createCombatState(
      state.loadout,
      state.companions,
      targetWave,
      getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
    );
    set({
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
    const nextCombat = createNextWaveCombatState(
      state.combat,
      state.loadout,
      state.companions,
      getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
    );
    set({
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      lastWaveReward: null,
      pendingChestReveal: null,
      rewardedWaveNumber: null,
      toastMessage: targetWave >= 5 ? `BOSS FIGHT — Wave ${targetWave}!` : `Advancing to Wave ${targetWave}!`,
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
    set({
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      toastMessage: `Spawned ${nextCombat.enemy?.name ?? 'Enemy'}!`,
    });
  },

  resetStore: () => set(createInitialGameState()),
}));
