import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID, STARTER_ARMOR, STARTER_RELICS, STARTER_WEAPONS } from '../../data/items';
import {
  GRID_SIZE,
  SHAPES,
  canMoveItem,
  canPlaceItem,
  canSwapGridItem,
  createEmptyGrid,
  createItemInstance,
  findFirstFit,
  getItemAtCell,
  getOccupiedCellCount,
  getOrthogonallyAdjacentItems,
  getShapeDimensions,
  getSwapPlan,
  mergeItems,
  moveItem,
  normalizeShape,
  placeItem,
  removeItem,
  rotateShape,
  rotateShapeByDegrees,
  swapGridItems,
} from '../index';

describe('Shapes & Rotation', () => {
  it('defines 1x2 footprints for one-handed weapons/armor, 1x3 for two-handed weapons, and varied polyominoes for relics', () => {
    for (const weapon of STARTER_WEAPONS) {
      if (weapon.archetype === 'greatsword' || weapon.archetype === 'arcane_staff') {
        expect(weapon.shape).toEqual(SHAPES['1x3']);
      } else {
        expect(weapon.shape).toEqual(SHAPES['1x2']);
      }
    }
    for (const armor of STARTER_ARMOR) {
      expect(armor.shape).toEqual(SHAPES['1x2']);
    }

    const relicShapes = STARTER_RELICS.map((r) => r.shape);
    expect(relicShapes).toContainEqual(SHAPES['1x1']);
    expect(relicShapes).toContainEqual(SHAPES.L);
    expect(relicShapes).toContainEqual(SHAPES.T);
    expect(relicShapes).toContainEqual(SHAPES.hook);
  });

  it('normalizes 1x3 two-handed weapon rotations and supports placement, findFirstFit, swap & merge', () => {
    expect(SHAPES['1x3']).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(rotateShape(SHAPES['1x3'], 1)).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    expect(rotateShape(SHAPES['1x3'], 2)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(rotateShape(SHAPES['1x3'], 3)).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    expect(getShapeDimensions(SHAPES['1x3'])).toEqual({ rows: 3, cols: 1 });
    expect(getShapeDimensions(rotateShapeByDegrees(SHAPES['1x3'], 90))).toEqual({
      rows: 1,
      cols: 3,
    });

    let grid = createEmptyGrid();
    const gs1 = createItemInstance(ITEMS_BY_ID.obsidian_greatsword, 'common', 'gs_1');
    const gs2 = createItemInstance(ITEMS_BY_ID.obsidian_greatsword, 'common', 'gs_2');
    const staff = createItemInstance(ITEMS_BY_ID.arcane_staff, 'common', 'stf_1');

    const fit1 = findFirstFit(grid, gs1.shape);
    expect(fit1).toEqual({ row: 0, col: 0, rotation: 0 });
    grid = placeItem(grid, gs1, 0, 0, 0);
    grid = placeItem(grid, gs2, 0, 1, 0);
    grid = placeItem(grid, staff, 3, 0, 90);
    expect(getOccupiedCellCount(grid)).toBe(9);

    // Swap horizontal staff onto vertical gs2 column cleanly
    expect(canSwapGridItem(grid, 'stf_1', 0, 2, 0)).toBe(false);
    expect(canSwapGridItem(grid, 'stf_1', 0, 1, 0)).toBe(true);
    const swapped = swapGridItems(grid, 'stf_1', 0, 1, 0);
    expect(swapped.displacedId).toBe('gs_2');

    // Merge two 1x3 Greatswords -> preserves 1x3 footprint and tempo stats
    const merged = mergeItems(grid, 'gs_1', 'gs_2', { newInstanceId: 'gs_unc' });
    expect(merged.mergedItem.rarity).toBe('uncommon');
    expect(merged.mergedItem.shape).toEqual(SHAPES['1x3']);
    expect(merged.mergedItem.attackCooldownSec).toBe(0.62);
    expect(merged.mergedItem.staggerSec).toBe(0.22);
  });

  it('normalizes 90°, 180°, 270°, and 360° clockwise rotations back to (0, 0) origin', () => {
    // 1x2 vertical -> horizontal -> vertical -> horizontal -> original
    expect(rotateShape(SHAPES['1x2'], 1)).toEqual([
      [0, 0],
      [0, 1],
    ]);
    expect(rotateShape(SHAPES['1x2'], 2)).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(rotateShape(SHAPES['1x2'], 3)).toEqual([
      [0, 0],
      [0, 1],
    ]);
    expect(rotateShape(SHAPES['1x2'], 4)).toEqual(normalizeShape(SHAPES['1x2']));

    // L-shape clockwise cycle
    expect(rotateShape(SHAPES.L, 1)).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
    ]);
    expect(rotateShape(SHAPES.L, 2)).toEqual([
      [0, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(rotateShape(SHAPES.L, 3)).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
    expect(rotateShape(SHAPES.L, 4)).toEqual(normalizeShape(SHAPES.L));

    // T-shape clockwise cycle
    expect(rotateShape(SHAPES.T, 1)).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 1],
    ]);
    expect(rotateShape(SHAPES.T, 2)).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
      [1, 2],
    ]);
    expect(rotateShape(SHAPES.T, 3)).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 0],
    ]);
    expect(rotateShape(SHAPES.T, 4)).toEqual(normalizeShape(SHAPES.T));

    // Hook shape full cycle & minimum origin invariant
    for (const turns of [0, 1, 2, 3, 4, -1, 5]) {
      const rotated = rotateShape(SHAPES.hook, turns);
      const minRow = Math.min(...rotated.map(([r]) => r));
      const minCol = Math.min(...rotated.map(([, c]) => c));
      expect(minRow).toBe(0);
      expect(minCol).toBe(0);
      expect(rotated).toHaveLength(SHAPES.hook.length);
    }
    expect(rotateShape(SHAPES.hook, 4)).toEqual(normalizeShape(SHAPES.hook));
  });

  it('supports degree-based rotation helper and computes accurate dimensions', () => {
    expect(rotateShapeByDegrees(SHAPES.T, 90)).toEqual(rotateShape(SHAPES.T, 1));
    expect(rotateShapeByDegrees(SHAPES.T, 180)).toEqual(rotateShape(SHAPES.T, 2));
    expect(rotateShapeByDegrees(SHAPES.T, 270)).toEqual(rotateShape(SHAPES.T, 3));

    expect(getShapeDimensions(SHAPES['1x2'])).toEqual({ rows: 2, cols: 1 });
    expect(getShapeDimensions(rotateShape(SHAPES['1x2'], 1))).toEqual({ rows: 1, cols: 2 });
    expect(getShapeDimensions(SHAPES.T)).toEqual({ rows: 2, cols: 3 });
  });
});

describe('7x7 Grid Operations & Bounds', () => {
  it('creates an empty 7x7 grid with zero items and null cells', () => {
    const grid = createEmptyGrid();
    expect(grid.size).toBe(GRID_SIZE);
    expect(grid.cells).toHaveLength(7);
    for (const row of grid.cells) {
      expect(row).toHaveLength(7);
      expect(row.every((cell) => cell === null)).toBe(true);
    }
    expect(Object.keys(grid.items)).toHaveLength(0);
    expect(getOccupiedCellCount(grid)).toBe(0);
  });

  it('places and removes items immutably while rejecting out-of-bounds and overlapping placements', () => {
    const empty = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const axe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'common', 'axe_1');

    // Out of bounds checks for 1x2 vertical shape
    expect(canPlaceItem(empty, sword.shape, -1, 0)).toBe(false);
    expect(canPlaceItem(empty, sword.shape, 0, -1)).toBe(false);
    expect(canPlaceItem(empty, sword.shape, 6, 0)).toBe(false); // needs rows 6 and 7
    expect(canPlaceItem(empty, sword.shape, 0, 7)).toBe(false);
    expect(() => placeItem(empty, sword, 6, 0, 0)).toThrow();

    // Horizontal 1x2 at row 6, col 5 fits (occupies (6,5) and (6,6))
    const horizontalShape = rotateShapeByDegrees(sword.shape, 90);
    expect(canPlaceItem(empty, horizontalShape, 6, 5)).toBe(true);
    expect(canPlaceItem(empty, horizontalShape, 6, 6)).toBe(false);

    // Place sword at (0, 0) vertically
    const withSword = placeItem(empty, sword, 0, 0, 0);
    expect(empty.cells[0][0]).toBeNull(); // Original grid untouched
    expect(withSword.cells[0][0]).toBe('sword_1');
    expect(withSword.cells[1][0]).toBe('sword_1');
    expect(getItemAtCell(withSword, 1, 0)?.instanceId).toBe('sword_1');

    // Overlapping placement rejected
    expect(canPlaceItem(withSword, axe.shape, 0, 0)).toBe(false);
    expect(canPlaceItem(withSword, axe.shape, 1, 0)).toBe(false);
    expect(() => placeItem(withSword, axe, 1, 0, 0)).toThrow();

    // Non-overlapping placement succeeds
    const withBoth = placeItem(withSword, axe, 0, 1, 0);
    expect(getOccupiedCellCount(withBoth)).toBe(4);

    // Removing clears cells and item record
    const afterRemove = removeItem(withBoth, 'sword_1');
    expect(afterRemove.items.sword_1).toBeUndefined();
    expect(afterRemove.cells[0][0]).toBeNull();
    expect(afterRemove.cells[1][0]).toBeNull();
    expect(afterRemove.cells[0][1]).toBe('axe_1');
    expect(getOccupiedCellCount(afterRemove)).toBe(2);
  });

  it('allows moving an item onto cells it already partially occupies and rotating in place', () => {
    let grid = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const blocker = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'gem_1');

    // Occupies (1, 1) and (2, 1)
    grid = placeItem(grid, sword, 1, 1, 0);
    // Blocker at (1, 3)
    grid = placeItem(grid, blocker, 1, 3, 0);

    // Shift down by 1 cell: new footprint (2, 1) and (3, 1) partially overlaps old (2, 1)
    expect(canPlaceItem(grid, sword.shape, 2, 1)).toBe(false); // without ignoreItemId
    expect(canPlaceItem(grid, sword.shape, 2, 1, 'sword_1')).toBe(true); // with ignoreItemId
    expect(canMoveItem(grid, 'sword_1', 2, 1)).toBe(true);

    const movedDown = moveItem(grid, 'sword_1', 2, 1);
    expect(movedDown.cells[1][1]).toBeNull();
    expect(movedDown.cells[2][1]).toBe('sword_1');
    expect(movedDown.cells[3][1]).toBe('sword_1');
    expect(movedDown.items.sword_1.row).toBe(2);
    expect(movedDown.items.sword_1.col).toBe(1);

    // Rotate 90° clockwise in place at (1, 1) -> occupies (1, 1) and (1, 2)
    const rotated = moveItem(grid, 'sword_1', 1, 1, 90);
    expect(rotated.cells[1][1]).toBe('sword_1');
    expect(rotated.cells[1][2]).toBe('sword_1');
    expect(rotated.cells[2][1]).toBeNull();
    expect(rotated.items.sword_1.rotation).toBe(90);

    // Moving onto blocker cell (1, 3) is rejected
    expect(canMoveItem(grid, 'sword_1', 1, 2, 90)).toBe(false);
    expect(() => moveItem(grid, 'sword_1', 1, 2, 90)).toThrow();
  });

  it('keeps GridState strictly unmutated when placeItem or moveItem rejects an operation', () => {
    let grid = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const axe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'common', 'axe_1');
    grid = placeItem(grid, sword, 1, 1, 0);
    grid = placeItem(grid, axe, 1, 2, 0);

    const beforeSnapshot = structuredClone(grid);

    // Rejected placeItem calls: out of bounds, overlap, duplicate instanceId
    expect(() => placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'oob'), 6, 0, 0)).toThrow();
    expect(() => placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'ovlp'), 1, 1, 0)).toThrow();
    expect(() => placeItem(grid, sword, 4, 4, 0)).toThrow();

    // Rejected moveItem calls: overlap with neighbor, out of bounds, unknown instanceId
    expect(() => moveItem(grid, 'sword_1', 1, 2, 0)).toThrow();
    expect(() => moveItem(grid, 'sword_1', 6, 1, 0)).toThrow();
    expect(() => moveItem(grid, 'non_existent', 0, 0, 0)).toThrow();

    expect(grid).toEqual(beforeSnapshot);
    expect(grid.cells).toEqual(beforeSnapshot.cells);
    expect(grid.items).toEqual(beforeSnapshot.items);
  });

  it('finds unique orthogonally adjacent neighbors while ignoring diagonal-only items', () => {
    let grid = createEmptyGrid();
    // Center 1x1 at (2, 2)
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'center'), 2, 2, 0);
    // Orthogonal neighbor to the left: 1x2 sword at (1, 1) -> occupies (1,1),(2,1)
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'ortho_left'), 1, 1, 0);
    // Orthogonal neighbor below: 1x2 chestplate at (3, 2) -> occupies (3,2),(4,2)
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'ortho_down'), 3, 2, 0);
    // Diagonal-only item at (1, 3) -> NOT orthogonally adjacent to (2, 2)
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'diag_only'), 1, 3, 0);

    const neighbors = getOrthogonallyAdjacentItems(grid, 'center');
    expect(neighbors.map((n) => n.instanceId)).toEqual(['ortho_down', 'ortho_left']);
    expect(getOrthogonallyAdjacentItems(grid, 'missing_id')).toEqual([]);
  });
});

describe('Auto-Place (findFirstFit)', () => {
  it('packs 1x2 items across the 7x7 grid using 0° and 90° rotations and returns null when full', () => {
    let grid = createEmptyGrid();

    // A 7x7 grid has 49 cells, so at most 24 1x2 items can fit (48 cells), leaving 1 cell empty.
    // Rows 0-5 pack 21 vertical items (0°), and row 6 packs 3 horizontal items (90°).
    let verticalCount = 0;
    let horizontalCount = 0;

    for (let i = 0; i < 24; i++) {
      const fit = findFirstFit(grid, SHAPES['1x2']);
      expect(fit).not.toBeNull();
      if (!fit) break;

      if (fit.rotation === 0) verticalCount++;
      if (fit.rotation === 90) horizontalCount++;

      const item = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', `sword_${i}`);
      grid = placeItem(grid, item, fit.row, fit.col, fit.rotation);
    }

    expect(verticalCount).toBe(21);
    expect(horizontalCount).toBe(3);
    expect(getOccupiedCellCount(grid)).toBe(48);

    // 25th 1x2 item cannot fit
    expect(findFirstFit(grid, SHAPES['1x2'])).toBeNull();

    // A 1x1 relic still fits in the final remaining cell (6, 6)
    const relicFit = findFirstFit(grid, SHAPES['1x1']);
    expect(relicFit).toEqual({ row: 6, col: 6, rotation: 0 });

    const finalGrid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'last_gem'),
      relicFit!.row,
      relicFit!.col,
      relicFit!.rotation,
    );
    expect(getOccupiedCellCount(finalGrid)).toBe(49);
    expect(findFirstFit(finalGrid, SHAPES['1x1'])).toBeNull();
  });

  it('finds rotated 90° fit when 0° is blocked in top-left space', () => {
    let grid = createEmptyGrid();
    // Block row 1 across all columns so no 1x2 vertical fits in row 0
    for (let col = 0; col < GRID_SIZE; col++) {
      grid = placeItem(
        grid,
        createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `wall_${col}`),
        1,
        col,
        0,
      );
    }

    const fit = findFirstFit(grid, SHAPES['1x2']);
    expect(fit).toEqual({ row: 0, col: 0, rotation: 90 });
  });

  it('finds 180° and 270° rotated slots for asymmetric relics (L, T, hook)', () => {
    // Helper that fills every cell of a 7x7 grid EXCEPT the carved-out pocket coordinates
    function createGridWithPocket(openCells: Array<[number, number]>) {
      const openSet = new Set(openCells.map(([r, c]) => `${r},${c}`));
      let g = createEmptyGrid();
      let idx = 0;
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if (!openSet.has(`${r},${c}`)) {
            g = placeItem(
              g,
              createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `fill_${idx++}`),
              r,
              c,
              0,
            );
          }
        }
      }
      return g;
    }

    // L-shape at 180° is [[0,0],[0,1],[1,1]] placed at (2, 3) -> (2,3), (2,4), (3,4)
    const lPocketGrid = createGridWithPocket([
      [2, 3],
      [2, 4],
      [3, 4],
    ]);
    expect(findFirstFit(lPocketGrid, SHAPES.L)).toEqual({ row: 2, col: 3, rotation: 180 });

    // T-shape at 270° is [[0,0],[1,0],[1,1],[2,0]] placed at (3, 4) -> (3,4), (4,4), (4,5), (5,4)
    const tPocketGrid = createGridWithPocket([
      [3, 4],
      [4, 4],
      [4, 5],
      [5, 4],
    ]);
    expect(findFirstFit(tPocketGrid, SHAPES.T)).toEqual({ row: 3, col: 4, rotation: 270 });

    // Hook at 270° is [[0,0],[1,0],[1,1],[1,2]] placed at (5, 4) -> (5,4), (6,4), (6,5), (6,6)
    const hookPocketGrid = createGridWithPocket([
      [5, 4],
      [6, 4],
      [6, 5],
      [6, 6],
    ]);
    expect(findFirstFit(hookPocketGrid, SHAPES.hook)).toEqual({ row: 5, col: 4, rotation: 270 });
  });

  it('normalizes 4 rotations and finds fits for Z-shape and 2x2 polyominoes', () => {
    // Z-shape 0° -> [[0,0],[0,1],[1,1],[1,2]], 90° -> [[0,1],[1,0],[1,1],[2,0]]
    expect(rotateShape(SHAPES.Z, 0)).toEqual([
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
    ]);
    expect(rotateShape(SHAPES.Z, 1)).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 0],
    ]);
    expect(rotateShape(SHAPES.Z, 4)).toEqual(rotateShape(SHAPES.Z, 0));

    // 2x2 is rotationally invariant across all 4 quarter-turns
    for (let t = 0; t < 4; t++) {
      expect(rotateShape(SHAPES['2x2'], t)).toEqual([
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ]);
    }

    // Carve a vertical Z pocket (90° rotation) at (1, 2) -> (1,3),(2,2),(2,3),(3,2)
    const zOpen = new Set(['1,3', '2,2', '2,3', '3,2']);
    let zGrid = createEmptyGrid();
    let idx = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!zOpen.has(`${r},${c}`)) {
          zGrid = placeItem(
            zGrid,
            createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `zf_${idx++}`),
            r,
            c,
            0,
          );
        }
      }
    }
    expect(findFirstFit(zGrid, SHAPES.Z)).toEqual({ row: 1, col: 2, rotation: 90 });

    // Carve a 2x2 pocket at (4, 5) -> (4,5),(4,6),(5,5),(5,6)
    const sqOpen = new Set(['4,5', '4,6', '5,5', '5,6']);
    let sqGrid = createEmptyGrid();
    idx = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!sqOpen.has(`${r},${c}`)) {
          sqGrid = placeItem(
            sqGrid,
            createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `sf_${idx++}`),
            r,
            c,
            0,
          );
        }
      }
    }
    expect(findFirstFit(sqGrid, SHAPES['2x2'])).toEqual({ row: 4, col: 5, rotation: 0 });
  });
});

describe('Single-Target Grid Swap (Slice 2.6)', () => {
  it('swaps two occupied items cleanly into each other’s slots and relocates larger shapes via fallback fit', () => {
    let grid = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1');
    const axe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'common', 'axe_1');
    grid = placeItem(grid, sword, 0, 0, 0);
    grid = placeItem(grid, axe, 0, 2, 0);

    expect(canSwapGridItem(grid, 'swd_1', 0, 2, 0)).toBe(true);
    const swapped = swapGridItems(grid, 'swd_1', 0, 2, 0);
    expect(swapped.displacedId).toBe('axe_1');
    expect(swapped.grid.items.swd_1).toMatchObject({ row: 0, col: 2, rotation: 0 });
    expect(swapped.grid.items.axe_1).toMatchObject({ row: 0, col: 0, rotation: 0 });
    // Original grid remains immutable
    expect(grid.items.swd_1.col).toBe(0);
    expect(grid.items.axe_1.col).toBe(2);

    // Dragging a 1x1 stone onto a 2x2 Titan Core relocates Titan Core cleanly via findFirstFit
    let mixed = createEmptyGrid();
    mixed = placeItem(mixed, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'gem_1'), 0, 0, 0);
    mixed = placeItem(mixed, createItemInstance(ITEMS_BY_ID.titan_core, 'rare', 'titan_1'), 2, 2, 0);
    expect(canSwapGridItem(mixed, 'gem_1', 2, 2, 0)).toBe(true);
    const mixedSwap = swapGridItems(mixed, 'gem_1', 2, 2, 0);
    expect(mixedSwap.grid.items.gem_1).toMatchObject({ row: 2, col: 2 });
    expect(mixedSwap.grid.items.titan_1).toBeDefined();
    expect(getOccupiedCellCount(mixedSwap.grid)).toBe(5);
  });

  it('rejects swaps overlapping 0 or 2+ items or full grids without mutating GridState', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'), 0, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'g1'), 2, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'g2'), 3, 0, 0);

    const snapshot = structuredClone(grid);
    // Overlaps 2 items (g1 and g2) -> rejected
    expect(getSwapPlan(grid, 'swd_1', 2, 0, 0)).toBeNull();
    expect(canSwapGridItem(grid, 'swd_1', 2, 0, 0)).toBe(false);
    expect(() => swapGridItems(grid, 'swd_1', 2, 0, 0)).toThrow();
    // Overlaps 0 items (empty target) -> rejected (use moveItem instead)
    expect(canSwapGridItem(grid, 'swd_1', 5, 5, 0)).toBe(false);
    expect(grid).toEqual(snapshot);
  });
});
