import { beforeEach, describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  GRID_SIZE,
  createEmptyGrid,
  createItemInstance,
  getOccupiedCellCount,
  placeItem,
} from '../../engine';
import { MAX_LOOT_TRAY_SIZE, createInitialGameState, useGameStore } from '../gameStore';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('useGameStore (Headless Zustand Bridge)', () => {
  beforeEach(() => {
    useGameStore.setState(createInitialGameState());
  });

  it('initializes with 2 pre-placed starter items, open bag, and 1 starter companion', () => {
    const state = useGameStore.getState();
    expect(Object.keys(state.grid.items)).toHaveLength(2);
    expect(state.isBagOpen).toBe(true);
    expect(state.lootTray).toHaveLength(0);
    expect(state.companions.companions).toHaveLength(1);
  });

  it('spawns random gear and relics into lootTray up to MAX_LOOT_TRAY_SIZE', () => {
    const { spawnRandomGear, spawnRandomRelic } = useGameStore.getState();

    const gear = spawnRandomGear(createSequenceRng([0.0, 0.1]));
    expect(gear).not.toBeNull();
    expect(['weapon', 'armor']).toContain(gear!.category);
    expect(gear!.rarity).toBe('common');

    const relic = spawnRandomRelic(createSequenceRng([0.99, 0.9]));
    expect(relic).not.toBeNull();
    expect(relic!.category).toBe('relic');
    expect(relic!.rarity).toBe('uncommon');

    expect(useGameStore.getState().lootTray).toHaveLength(2);

    // Fill remaining tray slots up to 6
    for (let i = 0; i < MAX_LOOT_TRAY_SIZE - 2; i++) {
      expect(useGameStore.getState().spawnRandomGear(createSequenceRng([0.2, 0.1]))).not.toBeNull();
    }
    expect(useGameStore.getState().lootTray).toHaveLength(MAX_LOOT_TRAY_SIZE);

    // 7th spawn rejected with toast feedback
    expect(useGameStore.getState().spawnRandomRelic(createSequenceRng([0.1, 0.1]))).toBeNull();
    expect(useGameStore.getState().toastMessage).toContain('full');
  });

  it('places items from tray onto grid via placeFromTray and rejects overlapping slots', () => {
    const spawned = useGameStore.getState().spawnRandomGear(createSequenceRng([0.0, 0.0]))!;
    expect(useGameStore.getState().lootTray).toHaveLength(1);

    // (0, 0) is occupied by starter_sword_1 -> should fail cleanly
    const blocked = useGameStore.getState().placeFromTray(spawned.instanceId, 0, 0, 0);
    expect(blocked).toBe(false);
    expect(useGameStore.getState().lootTray).toHaveLength(1);

    // (0, 5) is open -> succeeds and removes from tray
    const placed = useGameStore.getState().placeFromTray(spawned.instanceId, 0, 5, 90);
    expect(placed).toBe(true);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(useGameStore.getState().grid.items[spawned.instanceId]).toMatchObject({
      row: 0,
      col: 5,
      rotation: 90,
    });
  });

  it('merges a compatible tray item directly onto a placed grid item via mergeFromTray', () => {
    // Place a rare war_cleaver on the grid and put a rare woodcutter_axe in the tray
    useGameStore.getState().clearGrid();
    const targetAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'grid_axe_1');
    const trayAxe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'tray_axe_1');
    const seededGrid = placeItem(createEmptyGrid(), targetAxe, 3, 2, 90);

    useGameStore.setState({
      grid: seededGrid,
      lootTray: [trayAxe],
      trayRotations: { tray_axe_1: 0 },
    });

    // Rare + Rare -> Epic with deterministic bonus affix roll (+Bonus Damage)
    const ok = useGameStore
      .getState()
      .mergeFromTray('tray_axe_1', 'grid_axe_1', createSequenceRng([0.4, 0.5]));
    expect(ok).toBe(true);

    const after = useGameStore.getState();
    expect(after.lootTray).toHaveLength(0);
    expect(after.grid.items.grid_axe_1).toBeUndefined();

    const mergedItems = Object.values(after.grid.items);
    expect(mergedItems).toHaveLength(1);
    expect(mergedItems[0].rarity).toBe('epic');
    expect(mergedItems[0].row).toBe(3);
    expect(mergedItems[0].col).toBe(2);
    expect(mergedItems[0].rotation).toBe(90);
    expect(mergedItems[0].bonusAffixes).toHaveLength(1);
    expect(after.toastMessage).toContain('Epic');
    expect(after.toastMessage).toContain('Bonus Damage');
  });

  it('merges two placed grid items via mergeGridItems and surfaces rarity + bonus affix in toast', () => {
    useGameStore.getState().clearGrid();
    const epicA = createItemInstance(ITEMS_BY_ID.iron_sword, 'epic', 'epic_a');
    const epicB = createItemInstance(ITEMS_BY_ID.knight_broadsword, 'epic', 'epic_b');

    let grid = placeItem(createEmptyGrid(), epicA, 0, 0, 0);
    grid = placeItem(grid, epicB, 4, 4, 90);
    useGameStore.setState({ grid });

    const ok = useGameStore
      .getState()
      .mergeGridItems('epic_a', 'epic_b', createSequenceRng([0.0, 1.0]));
    expect(ok).toBe(true);

    const after = useGameStore.getState();
    expect(after.grid.cells[0][0]).toBeNull();
    expect(after.grid.cells[1][0]).toBeNull();
    const merged = Object.values(after.grid.items)[0];
    expect(merged.rarity).toBe('legendary');
    expect(merged.rotation).toBe(90);
    expect(merged.bonusAffixes[0].type).toBe('critChance');
    expect(after.toastMessage).toContain('Legendary');
    expect(after.toastMessage).toContain('Crit Chance');
  });

  it('rotates selected grid items in place (rejecting when blocked) and rotates tray preview orientation', () => {
    // 1. Starter sword at (0, 0) rot 0 can rotate to 90° -> occupies (0, 0) & (0, 1)
    useGameStore.getState().selectItem({ source: 'grid', instanceId: 'starter_sword_1' });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().grid.items.starter_sword_1.rotation).toBe(90);

    // Block (1, 0) so rotating back to 180° (vertical) is blocked
    const blocker = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'blocker_1');
    useGameStore.setState({
      grid: placeItem(useGameStore.getState().grid, blocker, 1, 0, 0),
    });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(false);
    expect(useGameStore.getState().grid.items.starter_sword_1.rotation).toBe(90);
    expect(useGameStore.getState().toastMessage).toContain('blocked');

    // 2. Tray item rotation stores preferred drag orientation
    const trayItem = useGameStore.getState().spawnRandomRelic(createSequenceRng([0.5, 0.1]))!;
    useGameStore.getState().selectItem({ source: 'tray', instanceId: trayItem.instanceId });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().trayRotations[trayItem.instanceId]).toBe(90);
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().trayRotations[trayItem.instanceId]).toBe(180);
  });

  it('auto-fits tray items with autoFitAllTray and reports Bag Full when remaining items cannot fit', () => {
    useGameStore.getState().clearGrid();
    useGameStore.getState().spawnRandomGear(createSequenceRng([0.0, 0.0]));
    useGameStore.getState().spawnRandomRelic(createSequenceRng([0.6, 0.0]));
    useGameStore.getState().spawnRandomRelic(createSequenceRng([0.9, 0.0]));

    const fitted = useGameStore.getState().autoFitAllTray();
    expect(fitted).toBe(3);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(Object.keys(useGameStore.getState().grid.items)).toHaveLength(3);

    // Fill the entire 7x7 grid and test Bag Full feedback
    let fullGrid = createEmptyGrid();
    let idx = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        fullGrid = placeItem(
          fullGrid,
          createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `fill_${idx++}`),
          r,
          c,
          0,
        );
      }
    }
    const extraSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'extra_sword');
    useGameStore.setState({ grid: fullGrid, lootTray: [extraSword] });

    expect(getOccupiedCellCount(useGameStore.getState().grid)).toBe(49);
    expect(useGameStore.getState().autoFitAllTray()).toBe(0);
    expect(useGameStore.getState().lootTray).toHaveLength(1);
    expect(useGameStore.getState().toastMessage).toContain('Bag Full');
  });

  it('recruits gacha companions via openCompanionBox and updates toastMessage', () => {
    const beforeCount = useGameStore.getState().companions.companions.length;
    const recruited = useGameStore
      .getState()
      .openCompanionBox(createSequenceRng([0.99, 0.5]));

    expect(recruited.rarity).toBe('legendary');
    expect(useGameStore.getState().companions.companions).toHaveLength(beforeCount + 1);
    expect(useGameStore.getState().toastMessage).toContain(recruited.name);
    expect(useGameStore.getState().toastMessage).toContain(recruited.type.toUpperCase());
    expect(useGameStore.getState().toastMessage).toContain('Legendary');
  });

  it('supports discardItem and clearGrid cleanly', () => {
    const spawned = useGameStore.getState().spawnRandomGear(createSequenceRng([0.1, 0.1]))!;
    useGameStore.getState().selectItem({ source: 'tray', instanceId: spawned.instanceId });
    useGameStore.getState().discardItem('tray', spawned.instanceId);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(useGameStore.getState().selectedItem).toBeNull();

    useGameStore.getState().clearGrid();
    expect(Object.keys(useGameStore.getState().grid.items)).toHaveLength(0);
    expect(getOccupiedCellCount(useGameStore.getState().grid)).toBe(0);
  });
});
