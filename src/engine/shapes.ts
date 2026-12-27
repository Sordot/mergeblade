import type { CellOffset, Rotation, ShapeCells, ShapeId } from './types';

/**
 * Polyomino shape definitions expressed as relative `[row, col]` offsets
 * normalized with minimum row and column at `(0, 0)`.
 *
 * - Weapons & Armor use uniform `1x2` footprints for predictable merging.
 * - Relics use varied polyomino shapes (`1x1`, `L`, `T`, `hook`) for puzzle tension.
 */
export const SHAPES: Readonly<Record<ShapeId, ShapeCells>> = {
  '1x1': [[0, 0]],
  '1x2': [
    [0, 0],
    [1, 0],
  ],
  '1x3': [
    [0, 0],
    [1, 0],
    [2, 0],
  ],
  L: [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  T: [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 1],
  ],
  hook: [
    [0, 0],
    [0, 1],
    [1, 0],
    [2, 0],
  ],
  Z: [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 2],
  ],
  '2x2': [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ],
} as const;

/**
 * Shifts shape offsets so that the minimum `row` and `col` are always `0`,
 * and sorts offsets deterministically by row then column.
 */
export function normalizeShape(cells: ShapeCells): CellOffset[] {
  if (cells.length === 0) {
    return [];
  }

  let minRow = Infinity;
  let minCol = Infinity;

  for (const [r, c] of cells) {
    if (r < minRow) minRow = r;
    if (c < minCol) minCol = c;
  }

  const normalized: CellOffset[] = cells.map(([r, c]) => [r - minRow, c - minCol]);
  normalized.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  return normalized;
}

/**
 * Rotates a shape 90° clockwise `times` quarter-turns and normalizes the
 * result so the minimum `row` and `col` are always `0`.
 *
 * Matrix coordinates have `+row` downward and `+col` rightward, so a 90°
 * clockwise step maps `(r, c) -> (c, -r)`.
 */
export function rotateShape(cells: ShapeCells, times: number): CellOffset[] {
  if (!Number.isInteger(times)) {
    throw new RangeError(`rotateShape expects an integer turn count, received: ${times}`);
  }

  if (cells.length === 0) {
    return [];
  }

  const turns = ((times % 4) + 4) % 4;
  let rotated: CellOffset[];

  switch (turns) {
    case 0:
      rotated = cells.map(([r, c]) => [r, c]);
      break;
    case 1:
      rotated = cells.map(([r, c]) => [c, -r]);
      break;
    case 2:
      rotated = cells.map(([r, c]) => [-r, -c]);
      break;
    case 3:
      rotated = cells.map(([r, c]) => [-c, r]);
      break;
    default:
      rotated = cells.map(([r, c]) => [r, c]);
      break;
  }

  return normalizeShape(rotated);
}

/**
 * Converts a degree rotation (`0 | 90 | 180 | 270`) into clockwise quarter-turns.
 */
export function rotationToQuarterTurns(rotation: Rotation): 0 | 1 | 2 | 3 {
  switch (rotation) {
    case 0:
      return 0;
    case 90:
      return 1;
    case 180:
      return 2;
    case 270:
      return 3;
  }
}

const rotatedShapeCache = new WeakMap<
  ShapeCells,
  Partial<Record<Rotation, readonly CellOffset[]>>
>();

/**
 * Rotates a shape by a clockwise `Rotation` angle (`0 | 90 | 180 | 270`).
 */
export function rotateShapeByDegrees(cells: ShapeCells, rotation: Rotation): CellOffset[] {
  return rotateShape(cells, rotationToQuarterTurns(rotation));
}

/**
 * Pure cached readonly variant of `rotateShapeByDegrees` keyed by `(cells, rotation)`
 * for hot-path internal engine placement and adjacency queries.
 */
export function getRotatedShapeCached(
  cells: ShapeCells,
  rotation: Rotation,
): readonly CellOffset[] {
  let byRot = rotatedShapeCache.get(cells);
  if (!byRot) {
    byRot = {};
    rotatedShapeCache.set(cells, byRot);
  }
  let cached = byRot[rotation];
  if (!cached) {
    cached = rotateShape(cells, rotationToQuarterTurns(rotation));
    byRot[rotation] = cached;
  }
  return cached;
}

/**
 * Returns the bounding box height (`rows`) and width (`cols`) of a shape.
 */
export function getShapeDimensions(cells: ShapeCells): { rows: number; cols: number } {
  if (cells.length === 0) {
    return { rows: 0, cols: 0 };
  }

  const normalized = normalizeShape(cells);
  let maxRow = 0;
  let maxCol = 0;

  for (const [r, c] of normalized) {
    if (r > maxRow) maxRow = r;
    if (c > maxCol) maxCol = c;
  }

  return { rows: maxRow + 1, cols: maxCol + 1 };
}

/**
 * Computes absolute grid coordinates `[row, col]` occupied by a shape placed at `(row, col)`.
 */
export function getOccupiedCells(
  shape: ShapeCells,
  row: number,
  col: number,
  rotation: Rotation = 0,
): CellOffset[] {
  const oriented = rotateShapeByDegrees(shape, rotation);
  return oriented.map(([dr, dc]) => [row + dr, col + dc]);
}
