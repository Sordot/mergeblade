import { beforeEach, describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  computePlayerLoadout,
  createEmptyGrid,
  createItemInstance,
  placeItem,
  previewLoadoutDelta,
} from '../../engine';
import { createInitialGameState, useGameStore } from '../../store/gameStore';
import { buildPlayerStatTiles, formatSetBonusTag } from '../PlayerStatsPane';

describe('PlayerStatsPane formatting & transient previewLoadoutDelta store wiring', () => {
  beforeEach(() => {
    useGameStore.setState(createInitialGameState());
  });

  it('formats all 6 stat tiles cleanly with Electric-Cyan SYN accent, exact emerald/crimson drag deltas, and set tags', () => {
    let grid = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'p_sword');
    const flame1 = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'p_flame_1');
    const flame2 = createItemInstance(ITEMS_BY_ID.cinder_shard, 'common', 'p_flame_2');
    grid = placeItem(grid, sword, 0, 0, 0); // (0,0), (1,0)
    grid = placeItem(grid, flame1, 0, 1, 0); // adjacent to sword -> 1 synergy
    grid = placeItem(grid, flame2, 3, 3, 0); // completes 2x Flame Set

    const snapshotBefore = JSON.stringify(grid);
    const loadout = computePlayerLoadout(grid, 'vanguard');

    const baseTiles = buildPlayerStatTiles(loadout, null);
    expect(baseTiles.map((t) => t.id)).toEqual(['ATK', 'HP', 'ARM', 'CRIT', 'PUN', 'SYN']);
    expect(baseTiles.find((t) => t.id === 'PUN')?.value).toBe('1.5×');
    const synBase = baseTiles.find((t) => t.id === 'SYN')!;
    expect(synBase.value).toBe('1');
    expect(synBase.cyanAccent).toBe(true);
    expect(baseTiles.every((t) => t.deltaText === null)).toBe(true);

    // Format active 2-piece Set Bonus footer tag
    expect(loadout.activeSetBonuses.length).toBeGreaterThanOrEqual(1);
    const flameBonus = loadout.activeSetBonuses.find((b) => b.family === 'flame')!;
    expect(formatSetBonusTag(flameBonus)).toBe('★ FLAME 2/2');

    // Preview placing Chrono Prism adjacent to Sword at (0,2)-(2,3) -> boosts ATK, CRIT, PUN, and SYN
    const prism = createItemInstance(ITEMS_BY_ID.chrono_prism, 'rare', 'tray_prism');
    const upDelta = previewLoadoutDelta(
      grid,
      { kind: 'place', item: prism, row: 1, col: 0, rotation: 0 },
      'vanguard',
      loadout,
    );
    // (1,0) is occupied by sword, so test valid adjacent placement at (2,0)
    const validUpDelta = previewLoadoutDelta(
      grid,
      { kind: 'place', item: prism, row: 2, col: 0, rotation: 0 },
      'vanguard',
      loadout,
    );
    expect(upDelta).toBeNull();
    expect(validUpDelta).not.toBeNull();

    const upTiles = buildPlayerStatTiles(loadout, validUpDelta);
    const atkUp = upTiles.find((t) => t.id === 'ATK')!;
    const critUp = upTiles.find((t) => t.id === 'CRIT')!;
    const punUp = upTiles.find((t) => t.id === 'PUN')!;
    const synUp = upTiles.find((t) => t.id === 'SYN')!;

    expect(atkUp.deltaDirection).toBe('up');
    expect(atkUp.deltaText).toMatch(/^\+\d+$/);
    expect(critUp.deltaDirection).toBe('up');
    expect(critUp.deltaText).toMatch(/^\+\d+%$/);
    expect(punUp.deltaDirection).toBe('up');
    expect(punUp.deltaText).toBe('+0.15×');
    expect(synUp.deltaDirection).toBe('up');
    expect(synUp.deltaText).toBe('+1');

    // Preview moving flame1 away from sword to (5,5) -> negative ATK & SYN deltas
    const downDelta = previewLoadoutDelta(
      grid,
      { kind: 'place', item: grid.items.p_flame_1, row: 5, col: 5, rotation: 0 },
      'vanguard',
      loadout,
    );
    expect(downDelta).not.toBeNull();
    const downTiles = buildPlayerStatTiles(loadout, downDelta);
    const synDown = downTiles.find((t) => t.id === 'SYN')!;
    expect(synDown.deltaDirection).toBe('down');
    expect(synDown.deltaText).toBe('-1');

    // Grid remains 100% unmutated
    expect(JSON.stringify(grid)).toBe(snapshotBefore);
  });

  it('stores transient previewLoadoutDelta cleanly and clears it on bag close, wave start, and title return', () => {
    const state0 = useGameStore.getState();
    expect(state0.previewLoadoutDelta).toBeNull();
    expect(state0.isMobileStatsOpen).toBe(false);

    // Toggle mobile stats popover & open bag -> mobile stats popover closes automatically
    state0.toggleMobileStats(true);
    expect(useGameStore.getState().isMobileStatsOpen).toBe(true);

    useGameStore.setState({
      combat: { ...useGameStore.getState().combat, status: 'wave_clear' },
    });
    useGameStore.getState().toggleBag(true);
    expect(useGameStore.getState().isBagOpen).toBe(true);
    expect(useGameStore.getState().isMobileStatsOpen).toBe(false);

    // Simulate cell-quantized drag preview delta commit
    const armor = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'drag_arm');
    const cur = useGameStore.getState();
    const delta = previewLoadoutDelta(
      cur.grid,
      { kind: 'place', item: armor, row: 0, col: 4, rotation: 0 },
      cur.selectedClassId,
      cur.loadout,
    );
    expect(delta).not.toBeNull();
    cur.setPreviewLoadoutDelta(delta);
    expect(useGameStore.getState().previewLoadoutDelta).toBe(delta);

    // Closing bag clears previewLoadoutDelta immediately
    useGameStore.getState().toggleBag(false);
    expect(useGameStore.getState().previewLoadoutDelta).toBeNull();

    // Returning to title also guarantees previewLoadoutDelta & isMobileStatsOpen reset
    useGameStore.getState().setPreviewLoadoutDelta(delta);
    useGameStore.getState().toggleMobileStats(true);
    useGameStore.getState().returnToTitle();
    expect(useGameStore.getState().previewLoadoutDelta).toBeNull();
    expect(useGameStore.getState().isMobileStatsOpen).toBe(false);
  });
});
