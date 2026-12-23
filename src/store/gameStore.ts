import { create } from 'zustand';
import { getWaveEnemyDefinitions } from '../data/enemies';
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
  canMergeItems,
  canMoveItem,
  canPlaceItem,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  findFirstFit,
  mergeItemIntoGridTarget,
  mergeItems,
  moveItem,
  placeItem,
  removeItem,
  rollGachaCompanion,
  rotateShapeByDegrees,
  spawnCombatEnemy,
  syncCombatCompanions,
  syncCombatLoadout,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerDefend,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type BonusAffix,
  type CombatEvent,
  type CombatState,
  type Companion,
  type CompanionSystemState,
  type GridState,
  type ItemDefinition,
  type ItemInstance,
  type PlayerCombatStats,
  type Rarity,
  type RngFn,
  type Rotation,
} from '../engine';

export const MAX_LOOT_TRAY_SIZE = 6 as const;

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

export interface GameState {
  grid: GridState;
  loadout: PlayerCombatStats;
  combat: CombatState;
  lootTray: ItemInstance[];
  trayRotations: Record<string, Rotation>;
  companions: CompanionSystemState;
  selectedItem: SelectedItem | null;
  isBagOpen: boolean;
  isManualPaused: boolean;
  isCombatPaused: boolean;
  toastMessage: string | null;
  nextIdSeq: number;
}

export interface GameActions {
  toggleBag: (open?: boolean) => void;
  toggleManualPause: (paused?: boolean) => void;
  selectItem: (selection: SelectedItem | null) => void;
  clearToast: () => void;
  spawnRandomGear: (rng?: RngFn) => ItemInstance | null;
  spawnRandomRelic: (rng?: RngFn) => ItemInstance | null;
  openCompanionBox: (rng?: RngFn) => Companion;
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
  combatDefend: () => CombatEvent[];
  combatSpecial: (rng?: RngFn) => CombatEvent[];
  combatUltimate: (rng?: RngFn) => CombatEvent[];
  restartWave: (waveNumber?: number) => void;
  nextWave: () => void;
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

function syncGridDerivedState(
  state: GameState,
  nextGrid: GridState,
): Pick<GameState, 'grid' | 'loadout' | 'combat'> {
  const nextLoadout = computePlayerLoadout(nextGrid);
  const nextCombat = syncCombatLoadout(state.combat, nextLoadout);
  return {
    grid: nextGrid,
    loadout: nextLoadout,
    combat: nextCombat,
  };
}

export function createInitialGameState(): GameState {
  const grid = buildInitialGrid();
  const loadout = computePlayerLoadout(grid);
  const starterCompanion = createCompanionFromTemplate(
    COMPANIONS_BY_ID.ember_fox,
    'common',
    'starter_comp_1',
    1,
  );
  const companions = createCompanionSystem([starterCompanion]);
  const combat = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

  return {
    grid,
    loadout,
    combat,
    lootTray: [],
    trayRotations: {},
    companions,
    selectedItem: null,
    isBagOpen: false,
    isManualPaused: false,
    isCombatPaused: false,
    toastMessage: null,
    nextIdSeq: 1,
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...createInitialGameState(),

  toggleBag: (open) =>
    set((state) => {
      const nextBagOpen = open !== undefined ? open : !state.isBagOpen;
      return {
        isBagOpen: nextBagOpen,
        isCombatPaused: nextBagOpen || state.isManualPaused,
      };
    }),

  toggleManualPause: (paused) =>
    set((state) => {
      const nextManualPaused = paused !== undefined ? paused : !state.isManualPaused;
      return {
        isManualPaused: nextManualPaused,
        isCombatPaused: state.isBagOpen || nextManualPaused,
      };
    }),

  selectItem: (selection) => set({ selectedItem: selection }),

  clearToast: () => set({ toastMessage: null }),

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
    const nextCombat = syncCombatCompanions(state.combat, nextCompanions);

    set({
      companions: nextCompanions,
      combat: nextCombat,
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: `Recruited ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
    });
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
      ...syncGridDerivedState(state, nextGrid),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
    });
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
      ...syncGridDerivedState(state, result.grid),
      lootTray: nextTray,
      trayRotations: nextTrayRotations,
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: buildMergeToast(
        result.mergedItem.name,
        result.mergedItem.rarity,
        result.rolledAffix,
      ),
    });
    return true;
  },

  moveGridItem: (instanceId, toRow, toCol, newRotation) => {
    const state = get();
    if (!canMoveItem(state.grid, instanceId, toRow, toCol, newRotation)) {
      return false;
    }

    const nextGrid = moveItem(state.grid, instanceId, toRow, toCol, newRotation);
    set(syncGridDerivedState(state, nextGrid));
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
      ...syncGridDerivedState(state, result.grid),
      selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
      nextIdSeq: state.nextIdSeq + 1,
      toastMessage: buildMergeToast(
        result.mergedItem.name,
        result.mergedItem.rarity,
        result.rolledAffix,
      ),
    });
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
      set(syncGridDerivedState(state, nextGrid));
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
      ...syncGridDerivedState(state, nextGrid),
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
      ...syncGridDerivedState(state, workingGrid),
      lootTray: remainingTray,
      trayRotations: nextTrayRotations,
      selectedItem: nextSelection,
      toastMessage,
    });
    return placedCount;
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
        ...syncGridDerivedState(state, nextGrid),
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
      ...syncGridDerivedState(state, emptyGrid),
      lootTray: [],
      trayRotations: {},
      selectedItem: null,
      toastMessage: 'Backpack and loot tray cleared.',
    });
  },

  stepCombat: (dt, rng = Math.random) => {
    const state = get();
    if (state.isCombatPaused || state.combat.status !== 'fighting') {
      return [];
    }

    const res = tickCombat(state.combat, dt, rng);
    set({ combat: res.state });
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

  combatDefend: () => {
    const state = get();
    if (state.isCombatPaused) return [];
    const res = triggerPlayerDefend(state.combat);
    if (res.state !== state.combat) {
      set({ combat: res.state });
    }
    emitCombatEvents(res.events);
    return res.events;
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
      getWaveEnemyDefinitions(targetWave),
    );
    set({
      combat: nextCombat,
      isManualPaused: false,
      isCombatPaused: state.isBagOpen,
      toastMessage: `Wave ${targetWave} started!`,
    });
  },

  nextWave: () => {
    const state = get();
    const targetWave = state.combat.waveNumber + 1;
    const nextCombat = createCombatState(
      state.loadout,
      state.companions,
      targetWave,
      getWaveEnemyDefinitions(targetWave),
    );
    set({
      combat: nextCombat,
      isBagOpen: false,
      isManualPaused: false,
      isCombatPaused: false,
      toastMessage: `Advancing to Wave ${targetWave}!`,
    });
  },

  spawnTestEnemy: () => {
    const state = get();
    const nextCombat = spawnCombatEnemy(state.combat, undefined, 0.35);
    set({
      combat: nextCombat,
      toastMessage: `Spawned ${nextCombat.enemy?.name ?? 'Enemy'}!`,
    });
  },

  resetStore: () => set(createInitialGameState()),
}));
