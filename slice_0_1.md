# Slice 0.1 — Project Scaffold & Headless 7x7 Grid/Merge Engine & Companion System

## Objective
Scaffold a clean Vite + React + TypeScript + Vitest project and build a 100% headless, pure TypeScript engine for a 7x7 polyomino backpack grid, rarity-based merging, and a basic gacha-style companion system.

> **Strict Scope Boundary:** Do NOT build React UI components, CSS layouts, or HTML5 Canvas rendering in this slice. Leave `src/App.tsx` as a minimal placeholder. All logic must live in `src/engine/` with zero DOM or React imports.

---

## 1. Project Scaffold
Initialize a Vite React-TS project with:
- **TypeScript** (strict mode enabled)
- **Vitest** (`npm test` runs the suite headless)
- **Folder Structure:**

```text
src/
├── engine/
│   ├── types.ts          # Core data models & constants
│   ├── shapes.ts         # Polyomino shape definitions & 90° rotation math
│   ├── grid.ts           # 7x7 grid state, collision, placement, auto-place
│   ├── merge.ts          # Type + rarity matching, tier-up, Epic+ bonus rolls
│   ├── companion.ts      # Gacha-style companion system, auto-action triggers
│   ├── index.ts          # Barrel export
│   └── __tests__/
│       ├── grid.test.ts
│       ├── merge.test.ts
│       └── companion.test.ts
├── data/
│   └── items.ts          # Starter catalog of weapons, armor, relics, and companions
└── App.tsx               # Minimal placeholder
```

---

## 2. Core Design Rules to Implement

### Grid & Polyomino Shapes (`types.ts`, `shapes.ts`, `grid.ts`)
- **Grid Size:** Fixed `7x7` matrix (`GRID_SIZE = 7`), indexed `[row][col]` (`0` to `6`).
- **Shape Representation:** Define shapes as relative `[row, col]` coordinate offsets from an origin `(0, 0)`:
  - `1x2` vertical: `[[0, 0], [1, 0]]`
  - `L-shape`: `[[0, 0], [1, 0], [1, 1]]`
  - `T-shape`: `[[0, 0], [0, 1], [0, 2], [1, 1]]`
- **Rotation:** Implement `rotateShape(cells, times)` for 90° clockwise rotations, normalized so the minimum `row` and `col` are always `0`.
- **Uniform Gear vs. Puzzle Relics:**
  - Weapons and Armor use uniform `1x2` footprints so merging is always predictable.
  - Relics use varied polyomino shapes (`1x1`, `L`, `T`, `hook`) to create spatial puzzle tension.

### Grid Operations (Pure Functions)
- `createEmptyGrid()`: Returns a fresh `7x7` grid state with an `items` map (`Record<string, PlacedItem>`) and a `cells` 2D occupancy matrix (`(string | null)[][]`).
- `canPlaceItem(grid, shape, row, col, ignoreItemId?)`: Returns `boolean`. Checks bounds and ensures no overlap with other items.
- `placeItem(grid, item, row, col, rotation)`: Returns a new `GridState`.
- `removeItem(grid, instanceId)`: Removes the item and clears occupied cells.
- `moveItem(grid, instanceId, toRow, toCol, newRotation?)`: Validates and moves an existing item.
- `findFirstFit(grid, shape)`: Scans top-left to bottom-right checking 0° and 90° rotations and returns the first valid placement `{ row, col, rotation }` or `null`.

### Rarity & Merge Rules (`merge.ts`, `data/items.ts`)
- **Rarities:** `common` -> `uncommon` -> `rare` -> `epic` -> `legendary`.
- **Match Criteria:** Two items merge if:
  1. They have different `instanceId`s.
  2. They share the same `category` (`weapon` | `armor` | `relic`) and `archetype` (e.g., `sword`, `axe`, `chestplate`, `flame_relic`). *Note: exact item name does not need to match.*
  3. They share the same `rarity`, and that rarity is below `legendary`.
- **Merge Execution (`mergeItems`):**
  - Removes both `source` and `target` from the grid.
  - Spawns a single new item of the same `category` and `archetype` at `rarity + 1` in the target's exact `{ row, col, rotation }`.
  - Scales base stats upward by a rarity multiplier (e.g., `1.0x`, `1.35x`, `1.8x`, `2.4x`, `3.2x`).
  - **Epic+ Bonus Roll:** If the resulting item is `epic` or `legendary`, roll 1 bonus affix (e.g., `+critChance`, `+bonusDamage`, `+blockWindow`) using an injectable `rng: () => number` so tests are deterministic.

### Companion & Auto-Action System (`companion.ts`)
- **Companion Data Model:**
  - `Companion`: `{ id, instanceId, name, type, rarity, level, cooldownSec, power }`
  - `CompanionType`: `'attack' | 'defend' | 'heal'`
- **Logic:**
  - Tracks combat elapsed time or event ticks.
  - `attack` companion: Fires every `cooldownSec`, applying flat damage or scaling `power` to the enemy.
  - `defend` companion: Fires on interval or telegraph trigger, granting temporary damage absorption or block window extension.
  - `heal` companion: Fires every `cooldownSec`, restoring HP based on `power` and companion `level`.

---

## 3. Required Unit Tests (`Vitest`)
Write thorough tests in `src/engine/__tests__/` covering:
1. **Shapes & Rotation:** 90°/180°/270°/360° rotations normalize back to `(0, 0)`.
2. **Grid Placement & Bounds:** Rejects out-of-bounds placements and overlapping items; allows moving an item onto cells it already partially occupies.
3. **Auto-Place (`findFirstFit`):** Correctly packs items and returns `null` when full.
4. **Merge Validation:** Allows merging two different-named `rare` `axe`s; rejects `axe` + `sword`; rejects `rare` + `uncommon`; rejects non-matches.
5. **Merge Execution:** Clears source item's cells, upgrades target in-place, scales stats, and deterministically rolls a bonus affix for `epic` or `legendary`.
6. **Companion Triggers:** Validates that `attack`, `defend`, and `heal` companions trigger their respective logic on expected combat intervals or triggers.

---

## 4. Acceptance Criteria
- [ ] `npm test` passes with 0 failures.
- [ ] `npm run build` succeeds with 0 errors.
- [ ] Report a concise summary of created files and test results when finished.