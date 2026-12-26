import { placeItem, removeItem } from './grid';
import { scaleStats } from './items';
import {
  RARITY_ORDER,
  type BonusAffix,
  type BonusAffixType,
  type GridState,
  type ItemInstance,
  type MergeOptions,
  type MergeResult,
  type PlacedItem,
  type Rarity,
  type RngFn,
} from './types';

export { createItemInstance, scaleStats } from './items';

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

export const STATUS_AFFIX_POOL: readonly BonusAffixTemplate[] = [
  {
    type: 'burnChance',
    label: '+Burn Chance',
    epicRange: [0.15, 0.25],
    legendaryRange: [0.25, 0.4],
    precision: 3,
  },
  {
    type: 'chillChance',
    label: '+Chill Chance',
    epicRange: [0.15, 0.25],
    legendaryRange: [0.25, 0.4],
    precision: 3,
  },
  {
    type: 'bleedChance',
    label: '+Bleed Chance',
    epicRange: [0.2, 0.35],
    legendaryRange: [0.35, 0.5],
    precision: 3,
  },
  {
    type: 'shockChance',
    label: '+Shock Chance',
    epicRange: [0.15, 0.25],
    legendaryRange: [0.25, 0.4],
    precision: 3,
  },
] as const;

const ARCHETYPE_TO_STATUS_AFFIX: Readonly<Record<string, BonusAffixTemplate>> = {
  flame_relic: STATUS_AFFIX_POOL[0],
  frost_relic: STATUS_AFFIX_POOL[1],
  blood_relic: STATUS_AFFIX_POOL[2],
  storm_relic: STATUS_AFFIX_POOL[3],
};
function roundToPrecision(value: number, precision: number): number {
  if (precision <= 0) {
    return Math.round(value);
  }
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

/**
 * Rolls an elemental status affix (matching `archetype` if elemental, or random from `STATUS_AFFIX_POOL`).
 */
export function rollStatusAffix(
  rarity: 'epic' | 'legendary',
  rng: RngFn = Math.random,
  archetype?: string,
): BonusAffix {
  const mapped = archetype ? ARCHETYPE_TO_STATUS_AFFIX[archetype] : undefined;
  const template =
    mapped ??
    STATUS_AFFIX_POOL[
      Math.min(STATUS_AFFIX_POOL.length - 1, Math.floor(clampUnit(rng()) * STATUS_AFFIX_POOL.length))
    ];
  const valueRoll = clampUnit(rng());
  const [min, max] = rarity === 'legendary' ? template.legendaryRange : template.epicRange;
  return {
    type: template.type,
    value: roundToPrecision(min + (max - min) * valueRoll, template.precision),
    label: template.label,
  };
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
  const rolledAffix = isEpicOrHigher(nextRarity)
    ? ARCHETYPE_TO_STATUS_AFFIX[target.archetype]
      ? rollStatusAffix(nextRarity, rng, target.archetype)
      : rollBonusAffix(nextRarity, rng)
    : null;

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
    ...(target.attackCooldownSec !== undefined
      ? { attackCooldownSec: target.attackCooldownSec }
      : {}),
    ...(target.attackCommitSec !== undefined
      ? { attackCommitSec: target.attackCommitSec }
      : {}),
    ...(target.staggerSec !== undefined ? { staggerSec: target.staggerSec } : {}),
    ...(target.chargeGainMultiplier !== undefined
      ? { chargeGainMultiplier: target.chargeGainMultiplier }
      : {}),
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
