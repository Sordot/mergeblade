import { create } from 'zustand';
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
  type BonusAffix,
  type Companion,
  type CompanionSystemState,
  type GridState,
  type ItemDefinition,
  type ItemInstance,
  type Rarity,
  type RngFn,
  type Rotation,
} from '../engine';

export const MAX_LOOT_TRAY_SIZE = 6 as const;

export interface SelectedItem {
  source: 'grid' | 'tray';
  instanceId: string;
}

export interface GameState {
  grid: GridState;
  lootTray: ItemInstance[];
  trayRotations: Record<string, Rotation>;
  companions: CompanionSystemState;
  selectedItem: SelectedItem | null;
  isBagOpen: boolean;
  toastMessage: string | null;
  nextIdSeq: number;
}

export interface GameActions {
  toggleBag: (open?: boolean) => void;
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

export function createInitialGameState(): GameState {
  const starterCompanion = createCompanionFromTemplate(
    COMPANIONS_BY_ID.ember_fox,
    'common',
    'starter_comp_1',
    1,
  );

  return {
    grid: buildInitialGrid(),
    lootTray: [],
    trayRotations: {},
    companions: createCompanionSystem([starterCompanion]),
    selectedItem: null,
    isBagOpen: true,
    toastMessage: null,
    nextIdSeq: 1,
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...createInitialGameState(),

  toggleBag: (open) =>
    set((state) => ({
      isBagOpen: open !== undefined ? open : !state.isBagOpen,
    })),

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

    set({
      companions: nextCompanions,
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
      grid: nextGrid,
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
      grid: result.grid,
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
    set({ grid: nextGrid });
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
      grid: result.grid,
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
      set({ grid: nextGrid });
      return true;
    }

    // Selected item is in the loot tray: rotate its stored drag/preview orientation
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
      grid: nextGrid,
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
      grid: workingGrid,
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
      set({
        grid: removeItem(state.grid, instanceId),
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

  clearGrid: () =>
    set({
      grid: createEmptyGrid(),
      lootTray: [],
      trayRotations: {},
      selectedItem: null,
      toastMessage: 'Backpack and loot tray cleared.',
    }),

  resetStore: () => set(createInitialGameState()),
}));
