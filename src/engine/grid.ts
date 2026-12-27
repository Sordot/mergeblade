import { getRotatedShapeCached } from './shapes';
import {
  GRID_SIZE,
  type GridState,
  type ItemInstance,
  type PlacedItem,
  type PlacementCandidate,
  type Rotation,
  type ShapeCells,
} from './types';

function cloneCells(cells: (string | null)[][]): (string | null)[][] {
  return cells.map((row) => [...row]);
}

/**
 * Returns a fresh `7x7` (or custom-sized) empty grid state with an `items` map
 * and a 2D occupancy matrix initialized to `null`.
 */
export function createEmptyGrid(size: number = GRID_SIZE): GridState {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError(`Grid size must be a positive integer, received: ${size}`);
  }

  const cells: (string | null)[][] = Array.from({ length: size }, () =>
    Array<string | null>(size).fill(null),
  );

  return {
    size,
    items: {},
    cells,
  };
}

/**
 * Checks whether `shape` (already oriented in `[row, col]` offsets) can be placed
 * at `(row, col)` without going out of bounds or overlapping another item.
 * Optionally ignores occupancy belonging to `ignoreItemId` (useful when moving).
 */
export function canPlaceItem(
  grid: GridState,
  shape: ShapeCells,
  row: number,
  col: number,
  ignoreItemId?: string,
): boolean {
  if (shape.length === 0) {
    return false;
  }

  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return false;
  }

  for (const [dr, dc] of shape) {
    const r = row + dr;
    const c = col + dc;

    if (r < 0 || r >= grid.size || c < 0 || c >= grid.size) {
      return false;
    }

    const occupant = grid.cells[r][c];
    if (occupant !== null && occupant !== ignoreItemId) {
      return false;
    }
  }

  return true;
}

/**
 * Purely places `item` onto `grid` at `(row, col)` with the given `rotation`
 * (`0 | 90 | 180 | 270`), returning a new `GridState`.
 * Throws if `item.instanceId` is already present or placement is invalid.
 */
export function placeItem(
  grid: GridState,
  item: ItemInstance,
  row: number,
  col: number,
  rotation: Rotation = 0,
): GridState {
  if (grid.items[item.instanceId]) {
    throw new Error(`Item "${item.instanceId}" is already placed on the grid.`);
  }

  const orientedShape = getRotatedShapeCached(item.shape, rotation);
  if (!canPlaceItem(grid, orientedShape, row, col)) {
    throw new Error(
      `Cannot place item "${item.instanceId}" at (${row}, ${col}) with rotation ${rotation}°.`,
    );
  }

  const nextCells = cloneCells(grid.cells);
  for (const [dr, dc] of orientedShape) {
    nextCells[row + dr][col + dc] = item.instanceId;
  }

  const placedItem: PlacedItem = {
    ...item,
    row,
    col,
    rotation,
  };

  return {
    size: grid.size,
    items: {
      ...grid.items,
      [item.instanceId]: placedItem,
    },
    cells: nextCells,
  };
}

/**
 * Purely removes an item by `instanceId` from the grid and clears all cells it occupied.
 * Returns the original `grid` if `instanceId` is not present.
 */
export function removeItem(grid: GridState, instanceId: string): GridState {
  if (!grid.items[instanceId]) {
    return grid;
  }

  const nextCells = cloneCells(grid.cells);
  for (let r = 0; r < grid.size; r++) {
    for (let c = 0; c < grid.size; c++) {
      if (nextCells[r][c] === instanceId) {
        nextCells[r][c] = null;
      }
    }
  }

  const nextItems: Record<string, PlacedItem> = { ...grid.items };
  delete nextItems[instanceId];

  return {
    size: grid.size,
    items: nextItems,
    cells: nextCells,
  };
}

/**
 * Checks whether an existing placed item can be moved to `(toRow, toCol)`
 * with an optional `newRotation`, ignoring its own current occupied cells.
 */
export function canMoveItem(
  grid: GridState,
  instanceId: string,
  toRow: number,
  toCol: number,
  newRotation?: Rotation,
): boolean {
  const existing = grid.items[instanceId];
  if (!existing) {
    return false;
  }

  const targetRotation = newRotation ?? existing.rotation;
  const orientedShape = getRotatedShapeCached(existing.shape, targetRotation);
  return canPlaceItem(grid, orientedShape, toRow, toCol, instanceId);
}

/**
 * Purely validates and moves an existing item to `(toRow, toCol)` and optional `newRotation`.
 * Permits moving an item onto cells it already partially or wholly occupies.
 */
export function moveItem(
  grid: GridState,
  instanceId: string,
  toRow: number,
  toCol: number,
  newRotation?: Rotation,
): GridState {
  const existing = grid.items[instanceId];
  if (!existing) {
    throw new Error(`Cannot move unknown item "${instanceId}".`);
  }

  const targetRotation = newRotation ?? existing.rotation;
  const orientedShape = getRotatedShapeCached(existing.shape, targetRotation);

  if (!canPlaceItem(grid, orientedShape, toRow, toCol, instanceId)) {
    throw new Error(
      `Cannot move item "${instanceId}" to (${toRow}, ${toCol}) with rotation ${targetRotation}°.`,
    );
  }

  const nextCells = cloneCells(grid.cells);
  for (let r = 0; r < grid.size; r++) {
    for (let c = 0; c < grid.size; c++) {
      if (nextCells[r][c] === instanceId) {
        nextCells[r][c] = null;
      }
    }
  }

  for (const [dr, dc] of orientedShape) {
    nextCells[toRow + dr][toCol + dc] = instanceId;
  }

  const movedItem: PlacedItem = {
    ...existing,
    row: toRow,
    col: toCol,
    rotation: targetRotation,
  };

  return {
    size: grid.size,
    items: {
      ...grid.items,
      [instanceId]: movedItem,
    },
    cells: nextCells,
  };
}

/**
 * Scans top-left to bottom-right across all four 90° clockwise rotations
 * (`0°`, `90°`, `180°`, `270°` by default), deduplicating symmetric orientations
 * so asymmetric polyominoes (`L`, `T`, `hook`) never miss an open rotated slot.
 * Returns the first valid `{ row, col, rotation }` placement, or `null` if none fits.
 */
export function findFirstFit(
  grid: GridState,
  shape: ShapeCells,
  rotations: readonly Rotation[] = [0, 90, 180, 270],
): PlacementCandidate | null {
  if (shape.length === 0 || rotations.length === 0) {
    return null;
  }

  const seenFingerprints = new Set<string>();
  const orientedCandidates: Array<{ rotation: Rotation; cells: ShapeCells }> = [];

  for (const rotation of rotations) {
    const cells = getRotatedShapeCached(shape, rotation);
    const fingerprint = cells.map(([r, c]) => `${r},${c}`).join(';');
    if (seenFingerprints.has(fingerprint)) {
      continue;
    }
    seenFingerprints.add(fingerprint);
    orientedCandidates.push({ rotation, cells });
  }

  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      for (const candidate of orientedCandidates) {
        if (canPlaceItem(grid, candidate.cells, row, col)) {
          return { row, col, rotation: candidate.rotation };
        }
      }
    }
  }

  return null;
}

/**
 * Returns the placed item occupying `(row, col)`, or `null` if empty or out of bounds.
 */
export function getItemAtCell(grid: GridState, row: number, col: number): PlacedItem | null {
  if (row < 0 || row >= grid.size || col < 0 || col >= grid.size) {
    return null;
  }

  const id = grid.cells[row][col];
  return id ? (grid.items[id] ?? null) : null;
}

/**
 * Returns all unique placed items sharing at least one cardinal orthogonal edge
 * `(r±1, c)` or `(r, c±1)` with any cell occupied by `instanceId`.
 */
export function getOrthogonallyAdjacentItems(
  grid: GridState,
  instanceId: string,
): PlacedItem[] {
  const source = grid.items[instanceId];
  if (!source) {
    return [];
  }

  const oriented = getRotatedShapeCached(source.shape, source.rotation);
  const seenIds = new Set<string>();
  const neighbors: PlacedItem[] = [];
  const size = grid.size;
  const cells = grid.cells;
  const items = grid.items;
  const baseRow = source.row;
  const baseCol = source.col;

  for (let i = 0; i < oriented.length; i++) {
    const r = baseRow + oriented[i][0];
    const c = baseCol + oriented[i][1];

    if (r > 0) {
      const id = cells[r - 1][c];
      if (id && id !== instanceId && !seenIds.has(id)) {
        const n = items[id];
        if (n) {
          seenIds.add(id);
          neighbors.push(n);
        }
      }
    }
    if (r + 1 < size) {
      const id = cells[r + 1][c];
      if (id && id !== instanceId && !seenIds.has(id)) {
        const n = items[id];
        if (n) {
          seenIds.add(id);
          neighbors.push(n);
        }
      }
    }
    if (c > 0) {
      const id = cells[r][c - 1];
      if (id && id !== instanceId && !seenIds.has(id)) {
        const n = items[id];
        if (n) {
          seenIds.add(id);
          neighbors.push(n);
        }
      }
    }
    if (c + 1 < size) {
      const id = cells[r][c + 1];
      if (id && id !== instanceId && !seenIds.has(id)) {
        const n = items[id];
        if (n) {
          seenIds.add(id);
          neighbors.push(n);
        }
      }
    }
  }

  if (neighbors.length > 1) {
    neighbors.sort((a, b) =>
      a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0,
    );
  }
  return neighbors;
}

export interface SwapPlan {
  displacedId: string;
  displacedPlacement: PlacementCandidate;
}

export interface SwapGridResult {
  grid: GridState;
  displacedId: string;
  displacedPlacement: PlacementCandidate;
}

/**
 * Checks whether moving `sourceId` onto `(toRow, toCol, newRotation)` overlaps
 * **exactly one** other grid item that can be relocated cleanly into `sourceId`'s
 * previous origin or via `findFirstFit`. Returns the resolved `SwapPlan` or `null`.
 */
export function getSwapPlan(
  grid: GridState,
  sourceId: string,
  toRow: number,
  toCol: number,
  newRotation?: Rotation,
): SwapPlan | null {
  const source = grid.items[sourceId];
  if (!source) return null;
  if (!Number.isInteger(toRow) || !Number.isInteger(toCol)) return null;

  const targetRotation = newRotation ?? source.rotation;
  const oriented = getRotatedShapeCached(source.shape, targetRotation);
  if (oriented.length === 0) return null;

  let displacedId: string | null = null;
  for (let i = 0; i < oriented.length; i++) {
    const r = toRow + oriented[i][0];
    const c = toCol + oriented[i][1];
    if (r < 0 || r >= grid.size || c < 0 || c >= grid.size) {
      return null;
    }
    const occ = grid.cells[r][c];
    if (occ !== null && occ !== sourceId) {
      if (displacedId === null) {
        displacedId = occ;
      } else if (displacedId !== occ) {
        return null;
      }
    }
  }

  if (displacedId === null) {
    return null;
  }

  const displaced = grid.items[displacedId];
  if (!displaced) return null;

  const withoutBoth = removeItem(removeItem(grid, sourceId), displacedId);
  if (!canPlaceItem(withoutBoth, oriented, toRow, toCol)) {
    return null;
  }
  const withSourcePlaced = placeItem(withoutBoth, source, toRow, toCol, targetRotation);

  // Prefer placing the displaced item directly into the source's vacated origin
  const rotationOrder: Rotation[] = [
    displaced.rotation,
    ...([0, 90, 180, 270] as Rotation[]).filter((rot) => rot !== displaced.rotation),
  ];
  for (const rot of rotationOrder) {
    const dispOriented = getRotatedShapeCached(displaced.shape, rot);
    if (canPlaceItem(withSourcePlaced, dispOriented, source.row, source.col)) {
      return {
        displacedId,
        displacedPlacement: { row: source.row, col: source.col, rotation: rot },
      };
    }
  }

  // Fallback to first valid open fit anywhere on the grid
  const fallbackFit = findFirstFit(withSourcePlaced, displaced.shape, rotationOrder);
  if (!fallbackFit) {
    return null;
  }

  return {
    displacedId,
    displacedPlacement: fallbackFit,
  };
}

/**
 * Returns true if dragging `sourceId` onto `(toRow, toCol, newRotation)` can perform
 * a valid single-target swap with one overlapped item.
 */
export function canSwapGridItem(
  grid: GridState,
  sourceId: string,
  toRow: number,
  toCol: number,
  newRotation?: Rotation,
): boolean {
  return getSwapPlan(grid, sourceId, toRow, toCol, newRotation) !== null;
}

/**
 * Purely swaps `sourceId` onto `(toRow, toCol, newRotation)` while relocating the
 * single overlapped item to the vacated origin or first valid slot.
 * Throws cleanly without mutating `grid` if no valid single-target swap exists.
 */
export function swapGridItems(
  grid: GridState,
  sourceId: string,
  toRow: number,
  toCol: number,
  newRotation?: Rotation,
): SwapGridResult {
  const plan = getSwapPlan(grid, sourceId, toRow, toCol, newRotation);
  if (!plan) {
    throw new Error(
      `Cannot swap item "${sourceId}" onto (${toRow}, ${toCol}) with rotation ${newRotation ?? 'current'}.`,
    );
  }

  const source = grid.items[sourceId];
  const displaced = grid.items[plan.displacedId];
  const targetRotation = newRotation ?? source.rotation;

  const withoutBoth = removeItem(removeItem(grid, sourceId), plan.displacedId);
  const withSource = placeItem(withoutBoth, source, toRow, toCol, targetRotation);
  const finalGrid = placeItem(
    withSource,
    displaced,
    plan.displacedPlacement.row,
    plan.displacedPlacement.col,
    plan.displacedPlacement.rotation,
  );

  return {
    grid: finalGrid,
    displacedId: plan.displacedId,
    displacedPlacement: plan.displacedPlacement,
  };
}

/**
 * Counts the total number of occupied cells on the grid.
 */
export function getOccupiedCellCount(grid: GridState): number {
  let count = 0;
  for (let r = 0; r < grid.size; r++) {
    for (let c = 0; c < grid.size; c++) {
      if (grid.cells[r][c] !== null) {
        count++;
      }
    }
  }
  return count;
}
