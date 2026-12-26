import { getOccupiedCells, rotateShapeByDegrees } from './shapes';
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

  const orientedShape = rotateShapeByDegrees(item.shape, rotation);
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
  const orientedShape = rotateShapeByDegrees(existing.shape, targetRotation);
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
  const orientedShape = rotateShapeByDegrees(existing.shape, targetRotation);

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
    const cells = rotateShapeByDegrees(shape, rotation);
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

  const occupied = getOccupiedCells(source.shape, source.row, source.col, source.rotation);
  const seenIds = new Set<string>();
  const neighbors: PlacedItem[] = [];
  const deltas: readonly [number, number][] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (const [r, c] of occupied) {
    for (const [dr, dc] of deltas) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= grid.size || nc < 0 || nc >= grid.size) continue;
      const occupantId = grid.cells[nr][nc];
      if (!occupantId || occupantId === instanceId || seenIds.has(occupantId)) continue;
      const neighbor = grid.items[occupantId];
      if (neighbor) {
        seenIds.add(occupantId);
        neighbors.push(neighbor);
      }
    }
  }

  neighbors.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return neighbors;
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
