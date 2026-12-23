import { placeItem, removeItem } from './grid';
import {
  RARITY_MULTIPLIERS,
  RARITY_ORDER,
  type BonusAffix,
  type BonusAffixType,
  type GridState,
  type ItemDefinition,
  type ItemInstance,
  type ItemStats,
  type MergeOptions,
  type MergeResult,
  type PlacedItem,
  type Rarity,
  type RngFn,
} from './types';

interface BonusAffixTemplate {
  readonly type: BonusAffixType;
  readonly label: string;
  readonly epicRange: readonly [min: number, max: number];
  readonly legendaryRange: readonly [min: number, max: number];
  readonly precision: number;
}

export const BONUS_AFFIX_POOL: readonly BonusAffixTemplate[] = [
  {
    type: 'critChance',
    label: '+Crit Chance',
    epicRange: [0.05, 0.1],
    legendaryRange: [0.1, 0.18],
    precision: 3,
  },
  {
    type: 'bonusDamage',
    label: '+Bonus Damage',
    epicRange: [4, 10],
    legendaryRange: [10, 20],
    precision: 0,
  },
  {
    type: 'blockWindow',
    label: '+Block Window',
    epicRange: [0.05, 0.12],
    legendaryRange: [0.12, 0.22],
    precision: 3,
  },
] as const;

function roundToPrecision(value: number, precision: number): number {
  if (precision <= 0) {
    return Math.round(value);
  }
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Returns the 0-based tier index of a rarity (`0 = common` .. `4 = legendary`).
 */
export function getRarityIndex(rarity: Rarity): number {
  return RARITY_ORDER.indexOf(rarity);
}

/**
 * Returns the next rarity tier, or `null` if already at `legendary`.
 */
export function getNextRarity(rarity: Rarity): Rarity | null {
  const index = getRarityIndex(rarity);
  if (index < 0 || index >= RARITY_ORDER.length - 1) {
    return null;
  }
  return RARITY_ORDER[index + 1];
}

/**
 * Returns true if `rarity` is `epic` or `legendary` (eligible for bonus affix rolls).
 */
export function isEpicOrHigher(rarity: Rarity): rarity is 'epic' | 'legendary' {
  return rarity === 'epic' || rarity === 'legendary';
}

/**
 * Scales an item's `baseStats` by the multiplier for `rarity`.
 * Whole-number stats (`damage`, `armor`, `maxHp`) round to integers;
 * fractional stats (`critChance`, `blockWindow`, `attackSpeed`) round to 3 decimal places.
 */
export function scaleStats(baseStats: ItemStats, rarity: Rarity): ItemStats {
  const multiplier = RARITY_MULTIPLIERS[rarity];
  const scaled: ItemStats = {};

  if (baseStats.damage !== undefined) {
    scaled.damage = Math.round(baseStats.damage * multiplier);
  }
  if (baseStats.armor !== undefined) {
    scaled.armor = Math.round(baseStats.armor * multiplier);
  }
  if (baseStats.maxHp !== undefined) {
    scaled.maxHp = Math.round(baseStats.maxHp * multiplier);
  }
  if (baseStats.critChance !== undefined) {
    scaled.critChance = roundToPrecision(baseStats.critChance * multiplier, 3);
  }
  if (baseStats.blockWindow !== undefined) {
    scaled.blockWindow = roundToPrecision(baseStats.blockWindow * multiplier, 3);
  }
  if (baseStats.attackSpeed !== undefined) {
    scaled.attackSpeed = roundToPrecision(baseStats.attackSpeed * multiplier, 3);
  }

  return scaled;
}

/**
 * Instantiates a concrete `ItemInstance` from an `ItemDefinition` at the given `rarity`.
 */
export function createItemInstance(
  definition: ItemDefinition,
  rarity: Rarity,
  instanceId: string,
  bonusAffixes: readonly BonusAffix[] = [],
): ItemInstance {
  return {
    instanceId,
    definitionId: definition.id,
    name: definition.name,
    category: definition.category,
    archetype: definition.archetype,
    rarity,
    shape: definition.shape,
    baseStats: { ...definition.baseStats },
    stats: scaleStats(definition.baseStats, rarity),
    bonusAffixes: bonusAffixes.map((affix) => ({ ...affix })),
  };
}

/**
 * Checks whether `source` and `target` satisfy all merge rules:
 * 1. Different `instanceId`s.
 * 2. Same `category` and `archetype` (item names need not match).
 * 3. Same `rarity`, strictly below `legendary`.
 */
export function canMergeItems(source: ItemInstance, target: ItemInstance): boolean {
  if (source.instanceId === target.instanceId) {
    return false;
  }
  if (source.category !== target.category) {
    return false;
  }
  if (source.archetype !== target.archetype) {
    return false;
  }
  if (source.rarity !== target.rarity) {
    return false;
  }
  return getNextRarity(source.rarity) !== null;
}

/**
 * Deterministically rolls 1 bonus affix for an `epic` or `legendary` item
 * using the injected `rng` function (defaults to `Math.random`).
 */
export function rollBonusAffix(
  rarity: 'epic' | 'legendary',
  rng: RngFn = Math.random,
): BonusAffix {
  const pickRoll = clampUnit(rng());
  const index = Math.min(
    BONUS_AFFIX_POOL.length - 1,
    Math.floor(pickRoll * BONUS_AFFIX_POOL.length),
  );
  const template = BONUS_AFFIX_POOL[index];

  const valueRoll = clampUnit(rng());
  const [min, max] = rarity === 'legendary' ? template.legendaryRange : template.epicRange;
  const rawValue = min + (max - min) * valueRoll;
  const value = roundToPrecision(rawValue, template.precision);

  return {
    type: template.type,
    value,
    label: template.label,
  };
}

function generateMergedInstanceId(
  gridAfterRemoval: GridState,
  targetId: string,
  nextRarity: Rarity,
  requestedId?: string,
): string {
  if (requestedId !== undefined) {
    if (gridAfterRemoval.items[requestedId]) {
      throw new Error(`Requested merged instanceId "${requestedId}" already exists on the grid.`);
    }
    return requestedId;
  }

  const base = `${targetId}_${nextRarity}`;
  if (!gridAfterRemoval.items[base]) {
    return base;
  }

  let suffix = 2;
  while (gridAfterRemoval.items[`${base}_${suffix}`]) {
    suffix++;
  }
  return `${base}_${suffix}`;
}

function executeMergeIntoTarget(
  gridWithoutSources: GridState,
  source: ItemInstance,
  target: PlacedItem,
  options: MergeOptions,
): MergeResult {
  const nextRarity = getNextRarity(target.rarity);
  if (!nextRarity) {
    throw new Error(`Merge failed: "${target.instanceId}" is already at maximum rarity.`);
  }

  const rng = options.rng ?? Math.random;
  const rolledAffix = isEpicOrHigher(nextRarity) ? rollBonusAffix(nextRarity, rng) : null;

  const bonusAffixes: BonusAffix[] = target.bonusAffixes.map((affix) => ({ ...affix }));
  if (rolledAffix) {
    bonusAffixes.push(rolledAffix);
  }

  const newInstanceId = generateMergedInstanceId(
    gridWithoutSources,
    target.instanceId,
    nextRarity,
    options.newInstanceId,
  );

  const upgradedItem: ItemInstance = {
    instanceId: newInstanceId,
    definitionId: target.definitionId,
    name: target.name,
    category: target.category,
    archetype: target.archetype,
    rarity: nextRarity,
    shape: target.shape,
    baseStats: { ...target.baseStats },
    stats: scaleStats(target.baseStats, nextRarity),
    bonusAffixes,
  };

  const nextGrid = placeItem(
    gridWithoutSources,
    upgradedItem,
    target.row,
    target.col,
    target.rotation,
  );
  const mergedItem = nextGrid.items[newInstanceId];

  return {
    grid: nextGrid,
    mergedItem,
    rolledAffix,
    consumedIds: [source.instanceId, target.instanceId],
  };
}

/**
 * Purely merges an off-grid `sourceItem` (e.g., from a loot tray) into an existing
 * `targetInstanceId` placed on `grid`, sharing the exact same validation, stat scaling,
 * and Epic+/Legendary bonus affix logic as `mergeItems`.
 */
export function mergeItemIntoGridTarget(
  grid: GridState,
  sourceItem: ItemInstance,
  targetInstanceId: string,
  options: MergeOptions = {},
): MergeResult {
  const target = grid.items[targetInstanceId];
  if (!target) {
    throw new Error(`Merge failed: target item "${targetInstanceId}" not found on grid.`);
  }
  if (grid.items[sourceItem.instanceId]) {
    throw new Error(
      `Merge failed: source item "${sourceItem.instanceId}" is already on the grid; use mergeItems instead.`,
    );
  }
  if (!canMergeItems(sourceItem, target)) {
    throw new Error(
      `Merge failed: "${sourceItem.instanceId}" (${sourceItem.category}/${sourceItem.archetype}/${sourceItem.rarity}) cannot merge with "${targetInstanceId}" (${target.category}/${target.archetype}/${target.rarity}).`,
    );
  }

  const withoutTarget = removeItem(grid, targetInstanceId);
  return executeMergeIntoTarget(withoutTarget, sourceItem, target, options);
}

/**
 * Purely merges `sourceInstanceId` into `targetInstanceId` on `grid`:
 * - Removes both source and target from the grid.
 * - Spawns a single upgraded item of the same `category` and `archetype` at `rarity + 1`
 *   in the target's exact `{ row, col, rotation }`.
 * - Scales stats upward via `RARITY_MULTIPLIERS`.
 * - Rolls 1 deterministic bonus affix if the resulting rarity is `epic` or `legendary`.
 */
export function mergeItems(
  grid: GridState,
  sourceInstanceId: string,
  targetInstanceId: string,
  options: MergeOptions = {},
): MergeResult {
  const source = grid.items[sourceInstanceId];
  const target = grid.items[targetInstanceId];

  if (!source) {
    throw new Error(`Merge failed: source item "${sourceInstanceId}" not found on grid.`);
  }
  if (!target) {
    throw new Error(`Merge failed: target item "${targetInstanceId}" not found on grid.`);
  }
  if (!canMergeItems(source, target)) {
    throw new Error(
      `Merge failed: "${sourceInstanceId}" (${source.category}/${source.archetype}/${source.rarity}) cannot merge with "${targetInstanceId}" (${target.category}/${target.archetype}/${target.rarity}).`,
    );
  }

  const withoutSource = removeItem(grid, sourceInstanceId);
  const withoutBoth = removeItem(withoutSource, targetInstanceId);
  return executeMergeIntoTarget(withoutBoth, source, target, options);
}
