import {
  RARITY_MULTIPLIERS,
  type BonusAffix,
  type ItemDefinition,
  type ItemInstance,
  type ItemStats,
  type Rarity,
} from './types';

function roundToPrecision(value: number, precision: number): number {
  if (precision <= 0) {
    return Math.round(value);
  }
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

/**
 * Scales an item's `baseStats` by the multiplier for `rarity`.
 * Whole-number stats (`damage`, `armor`, `maxHp`) round to integers;
 * fractional stats (`critChance`, `blockWindow`, `dodgeWindow`, `attackSpeed`) round to 3 decimal places.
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
  if (baseStats.dodgeWindow !== undefined) {
    scaled.dodgeWindow = roundToPrecision(baseStats.dodgeWindow * multiplier, 3);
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
    ...(definition.attackCooldownSec !== undefined
      ? { attackCooldownSec: definition.attackCooldownSec }
      : {}),
    ...(definition.attackCommitSec !== undefined
      ? { attackCommitSec: definition.attackCommitSec }
      : {}),
    ...(definition.staggerSec !== undefined ? { staggerSec: definition.staggerSec } : {}),
    ...(definition.chargeGainMultiplier !== undefined
      ? { chargeGainMultiplier: definition.chargeGainMultiplier }
      : {}),
    bonusAffixes: bonusAffixes.map((affix) => ({ ...affix })),
  };
}
