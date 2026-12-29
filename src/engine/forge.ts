import { HERO_CLASSES_BY_ID } from '../data/classes';
import {
  STARTER_ARMOR,
  STARTER_COMPANIONS,
  STARTER_RELICS,
  STARTER_WEAPONS,
} from '../data/items';
import { rollGachaCompanion } from './companion';
import { createItemInstance } from './items';
import { BONUS_AFFIX_POOL, canMergeItems, isEpicOrHigher, rollBonusAffix } from './merge';
import {
  getWaveNaturalRarityCeilingIndex,
  pickWeightedFromEntries,
  resolveDefinitionForItem,
  rollWaveRewardRarity,
} from './rewards';
import {
  RARITY_ORDER,
  type BonusAffix,
  type Companion,
  type GridState,
  type HeroClassId,
  type ItemCategory,
  type ItemDefinition,
  type ItemInstance,
  type PlacedItem,
  type Rarity,
  type RngFn,
} from './types';

export const SALVAGE_VALUES: Readonly<Record<Rarity, number>> = {
  common: 10,
  uncommon: 25,
  rare: 60,
  epic: 140,
  legendary: 320,
} as const;

export const FORGE_ITEM_BASE_COST = 35;
export const REROLL_AFFIX_BASE_COST = 45;
export const BUY_COMPANION_BOX_BASE_COST = 80;
export const FORGE_TWIN_CHANCE = 0.55 as const;
export const FORGE_GRID_AFFINITY_WEIGHT = 1.8 as const;

export interface ForgeCostOptions {
  /** Fractional discount in [0, 0.5], e.g. 0.1 for -10%, 0.2 for -20%. */
  discountRatio?: number;
  instanceId?: string;
  /** Optional current 7x7 grid for 55% Smart Scrap Forge merge-twin affinity & 1.8x category bias. */
  grid?: GridState;
  /** Optional unplaced Loot Tray items (deprioritizes grid items that already have an unmerged tray twin). */
  lootTray?: readonly ItemInstance[];
}

export type ForgeItemResult =
  | {
      ok: true;
      scrap: number;
      cost: number;
      item: ItemInstance;
    }
  | {
      ok: false;
      scrap: number;
      cost: number;
      reason: 'insufficient_scrap';
    };

export type RerollAffixResult =
  | {
      ok: true;
      scrap: number;
      cost: number;
      grid: GridState;
      updatedItem: PlacedItem;
      previousAffix: BonusAffix | null;
      newAffix: BonusAffix;
    }
  | {
      ok: false;
      scrap: number;
      cost: number;
      grid: GridState;
      reason: 'insufficient_scrap' | 'item_not_found' | 'invalid_rarity';
    };

export type BuyCompanionBoxResult =
  | {
      ok: true;
      scrap: number;
      cost: number;
      companion: Companion;
    }
  | {
      ok: false;
      scrap: number;
      cost: number;
      reason: 'insufficient_scrap';
    };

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

/**
 * Applies an optional Camp Upgrade discount ratio to a base Scrap Forge cost.
 */
export function getDiscountedForgeCost(baseCost: number, discountRatio: number = 0): number {
  const clampedDiscount = Math.min(0.5, Math.max(0, discountRatio));
  return Math.max(1, Math.round(baseCost * (1 - clampedDiscount)));
}

/**
 * Returns the Scrap value gained when salvaging an item of a given rarity,
 * optionally applying Hero Class salvage multipliers (e.g., Runesmith +15%).
 */
export function getSalvageValue(
  item: Pick<ItemInstance, 'rarity'>,
  classId?: HeroClassId,
): number {
  const base = SALVAGE_VALUES[item.rarity];
  const mult = classId ? HERO_CLASSES_BY_ID[classId]?.passive.salvageScrapMultiplier ?? 1 : 1;
  return Math.round(base * mult);
}

function getPoolForCategory(category: ItemCategory): readonly ItemDefinition[] {
  switch (category) {
    case 'weapon':
      return STARTER_WEAPONS;
    case 'armor':
      return STARTER_ARMOR;
    case 'relic':
      return STARTER_RELICS;
  }
}

/**
 * Purely crafts a targeted item (`weapon`, `armor`, or `relic`) using wave-appropriate
 * rarity odds for `35` Scrap (minus any Camp discount).
 * When `options.grid` is provided and holds non-Legendary items of `category`:
 * - With `55%` probability (`FORGE_TWIN_CHANCE`), crafts an exact `(definitionId, rarity)`
 *   mergeable twin (preferring items at or below the wave's natural forge tier ceiling; if
 *   none qualify on rarity, matches `definitionId` at the forged rarity to feed chain merges).
 * - Otherwise rolls from the category pool with a `1.8x` weight bias toward grid `definitionId`s.
 */
export function forgeTargetedItem(
  scrap: number,
  category: ItemCategory,
  waveNumber: number,
  rng: RngFn = Math.random,
  options: ForgeCostOptions = {},
): ForgeItemResult {
  const cost = getDiscountedForgeCost(FORGE_ITEM_BASE_COST, options.discountRatio);
  if (scrap < cost) {
    return {
      ok: false,
      scrap,
      cost,
      reason: 'insufficient_scrap',
    };
  }

  const safeWave = Math.max(1, Math.floor(waveNumber));
  const pool = getPoolForCategory(category);
  const categoryGridItems = options.grid
    ? Object.values(options.grid.items)
        .filter((item) => item.category === category && item.rarity !== 'legendary')
        .sort(
          (a, b) =>
            a.row - b.row ||
            a.col - b.col ||
            (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0),
        )
    : [];

  let definition: ItemDefinition;
  let rarity: Rarity;

  if (categoryGridItems.length === 0) {
    definition = pickFromPool(pool, rng);
    rarity = rollWaveRewardRarity(safeWave, rng);
  } else {
    const tray = options.lootTray ?? [];
    const withoutTrayTwins =
      tray.length > 0
        ? categoryGridItems.filter(
            (placed) => !tray.some((trayItem) => canMergeItems(placed, trayItem)),
          )
        : categoryGridItems;
    const eligible = withoutTrayTwins.length > 0 ? withoutTrayTwins : categoryGridItems;

    if (clampUnit(rng()) < FORGE_TWIN_CHANCE) {
      const maxForgeRarityIdx = Math.min(
        RARITY_ORDER.indexOf('epic'),
        getWaveNaturalRarityCeilingIndex(safeWave),
      );
      const withinWaveCeiling = eligible.filter(
        (item) => RARITY_ORDER.indexOf(item.rarity) <= maxForgeRarityIdx,
      );
      if (withinWaveCeiling.length > 0) {
        const chosen = pickFromPool(withinWaveCeiling, rng);
        definition = resolveDefinitionForItem(chosen);
        rarity = chosen.rarity;
      } else {
        const chosen = pickFromPool(eligible, rng);
        definition = resolveDefinitionForItem(chosen);
        rarity = rollWaveRewardRarity(safeWave, rng);
      }
    } else {
      const categoryGridDefIds = new Set(categoryGridItems.map((item) => item.definitionId));
      const hasAffinityInPool = pool.some((def) => categoryGridDefIds.has(def.id));
      definition = hasAffinityInPool
        ? pickWeightedFromEntries(
            pool,
            (def) => (categoryGridDefIds.has(def.id) ? FORGE_GRID_AFFINITY_WEIGHT : 1.0),
            rng,
          )
        : pickFromPool(pool, rng);
      rarity = rollWaveRewardRarity(safeWave, rng);
    }
  }

  const bonusAffixes: BonusAffix[] = isEpicOrHigher(rarity) ? [rollBonusAffix(rarity, rng)] : [];
  const instanceId = options.instanceId ?? `forged_${category}_w${waveNumber}_${definition.id}`;
  const item = createItemInstance(definition, rarity, instanceId, bonusAffixes);

  return {
    ok: true,
    scrap: scrap - cost,
    cost,
    item,
  };
}

export const craftForgeItem = forgeTargetedItem;

/**
 * Purely rerolls the latest bonus affix on an `epic` or `legendary` placed grid item
 * for `45` Scrap (minus any Camp discount), guaranteeing a different affix when
 * alternatives exist without mutating the input `GridState`.
 */
export function rerollBonusAffix(
  scrap: number,
  grid: GridState,
  instanceId: string,
  rng: RngFn = Math.random,
  options: ForgeCostOptions = {},
): RerollAffixResult {
  const cost = getDiscountedForgeCost(REROLL_AFFIX_BASE_COST, options.discountRatio);
  const target = grid.items[instanceId];

  if (!target) {
    return { ok: false, scrap, cost, grid, reason: 'item_not_found' };
  }

  if (!isEpicOrHigher(target.rarity)) {
    return { ok: false, scrap, cost, grid, reason: 'invalid_rarity' };
  }

  if (scrap < cost) {
    return { ok: false, scrap, cost, grid, reason: 'insufficient_scrap' };
  }

  const previousAffix =
    target.bonusAffixes.length > 0
      ? target.bonusAffixes[target.bonusAffixes.length - 1]
      : null;

  // Deterministic different-affix guarantee when alternatives exist in BONUS_AFFIX_POOL
  let newAffix = rollBonusAffix(target.rarity, rng);
  if (previousAffix && BONUS_AFFIX_POOL.length > 1) {
    let attempts = 0;
    while (
      attempts < 6 &&
      newAffix.type === previousAffix.type &&
      newAffix.value === previousAffix.value
    ) {
      newAffix = rollBonusAffix(target.rarity, rng);
      attempts += 1;
    }

    // Hard fallback if rng returned identical rolls repeatedly: step deterministically to next pool type
    if (newAffix.type === previousAffix.type && newAffix.value === previousAffix.value) {
      const currentIdx = BONUS_AFFIX_POOL.findIndex((entry) => entry.type === previousAffix.type);
      const nextTemplate = BONUS_AFFIX_POOL[(currentIdx + 1) % BONUS_AFFIX_POOL.length];
      const [min, max] =
        target.rarity === 'legendary' ? nextTemplate.legendaryRange : nextTemplate.epicRange;
      const mid =
        nextTemplate.precision <= 0
          ? Math.round((min + max) / 2)
          : Math.round(((min + max) / 2) * 10 ** nextTemplate.precision) /
            10 ** nextTemplate.precision;
      newAffix = {
        type: nextTemplate.type,
        value: mid,
        label: nextTemplate.label,
      };
    }
  }

  const nextAffixes: BonusAffix[] =
    target.bonusAffixes.length > 0
      ? [...target.bonusAffixes.slice(0, -1).map((a) => ({ ...a })), newAffix]
      : [newAffix];

  const updatedItem: PlacedItem = {
    ...target,
    baseStats: { ...target.baseStats },
    stats: { ...target.stats },
    bonusAffixes: nextAffixes,
  };

  const nextGrid: GridState = {
    size: grid.size,
    cells: grid.cells.map((row) => [...row]),
    items: {
      ...grid.items,
      [instanceId]: updatedItem,
    },
  };

  return {
    ok: true,
    scrap: scrap - cost,
    cost,
    grid: nextGrid,
    updatedItem,
    previousAffix,
    newAffix,
  };
}

/**
 * Purely purchases a Companion Box for `80` Scrap (minus any Camp discount)
 * and rolls a deterministic gacha Companion.
 */
export function buyCompanionBox(
  scrap: number,
  rng: RngFn = Math.random,
  options: ForgeCostOptions = {},
): BuyCompanionBoxResult {
  const cost = getDiscountedForgeCost(BUY_COMPANION_BOX_BASE_COST, options.discountRatio);
  if (scrap < cost) {
    return {
      ok: false,
      scrap,
      cost,
      reason: 'insufficient_scrap',
    };
  }

  const companion = rollGachaCompanion(STARTER_COMPANIONS, rng, options.instanceId);
  return {
    ok: true,
    scrap: scrap - cost,
    cost,
    companion,
  };
}
