import { STARTER_ARMOR, STARTER_RELICS, STARTER_WEAPONS } from '../data/items';
import { createItemInstance } from './items';
import {
  RARITY_ORDER,
  type ItemDefinition,
  type ItemInstance,
  type Rarity,
  type RngFn,
  type WaveRewardBundle,
  type WaveRewardOptions,
  type WaveRewardRarityOdds,
} from './types';

export const COMPANION_BOX_WAVE_INTERVAL = 2;

const GEAR_REWARD_POOL: readonly ItemDefinition[] = [...STARTER_WEAPONS, ...STARTER_ARMOR];

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function roundWeight(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function pickFromPool<T>(pool: readonly T[], rng: RngFn): T {
  const roll = clampUnit(rng());
  const index = Math.min(pool.length - 1, Math.floor(roll * pool.length));
  return pool[index];
}

/**
 * Returns wave-scaled rarity drop probabilities summing to `1.0`.
 * - Wave 1: mostly `common` (80%) with a small `uncommon` chance (20%).
 * - Wave 2: higher `uncommon` odds (35%), no `rare` yet.
 * - Wave 3+: unlocks `rare` drops and scales gently upward each wave.
 * - Wave 5+: unlocks a small `epic` drop chance.
 */
export function getWaveRarityOdds(waveNumber: number): WaveRewardRarityOdds {
  const safeWave = Math.max(1, Math.floor(waveNumber));

  if (safeWave === 1) {
    return { common: 0.8, uncommon: 0.2, rare: 0, epic: 0, legendary: 0 };
  }
  if (safeWave === 2) {
    return { common: 0.65, uncommon: 0.35, rare: 0, epic: 0, legendary: 0 };
  }
  if (safeWave === 3) {
    return { common: 0.5, uncommon: 0.38, rare: 0.12, epic: 0, legendary: 0 };
  }
  if (safeWave === 4) {
    return { common: 0.38, uncommon: 0.42, rare: 0.2, epic: 0, legendary: 0 };
  }

  const extra = Math.min(safeWave - 5, 6);
  const common = roundWeight(Math.max(0.1, 0.28 - extra * 0.03));
  const rare = roundWeight(Math.min(0.35, 0.25 + extra * 0.015));
  const epic = roundWeight(Math.min(0.18, 0.05 + extra * 0.02));
  const legendary = safeWave >= 8 ? roundWeight(Math.min(0.05, (safeWave - 7) * 0.015)) : 0;
  const uncommon = roundWeight(Math.max(0, 1 - common - rare - epic - legendary));

  return { common, uncommon, rare, epic, legendary };
}

/**
 * Rolls a deterministic rarity tier using the wave-scaled probability table.
 */
export function rollWaveRewardRarity(waveNumber: number, rng: RngFn = Math.random): Rarity {
  const odds = getWaveRarityOdds(waveNumber);
  const roll = clampUnit(rng());
  let cumulative = 0;

  for (const rarity of RARITY_ORDER) {
    const weight = odds[rarity];
    if (weight <= 0) continue;
    cumulative += weight;
    if (roll < cumulative) {
      return rarity;
    }
  }

  // Fallback to the highest non-zero rarity tier (handles roll === 1.0 cleanly)
  for (let i = RARITY_ORDER.length - 1; i >= 0; i--) {
    const rarity = RARITY_ORDER[i];
    if (odds[rarity] > 0) {
      return rarity;
    }
  }

  return 'common';
}

/**
 * Pure, deterministic wave-clear loot reward generator.
 * - Produces 2–3 `ItemInstance`s per cleared wave:
 *   - Slot 1: guaranteed gear item (`weapon` or `armor`).
 *   - Slot 2: `relic` (65%) or additional gear piece (35%).
 *   - Slot 3 (bonus drop): 50% gear / 50% relic.
 * - Rarity odds scale gently upward by `waveNumber`.
 * - Awards `companionBoxCount: 1` on every 2nd wave milestone (Wave 2, 4, 6, ...).
 */
function pickBiasedPool(
  slotIndex: number,
  rng: RngFn,
  lootBias?: WaveRewardOptions['lootBias'],
): readonly ItemDefinition[] {
  const hasCategoryBias =
    Boolean(lootBias) &&
    ((lootBias?.weaponWeightBonus ?? 0) > 0 ||
      (lootBias?.armorWeightBonus ?? 0) > 0 ||
      (lootBias?.relicWeightBonus ?? 0) > 0);

  if (!hasCategoryBias) {
    if (slotIndex === 0) return GEAR_REWARD_POOL;
    if (slotIndex === 1) return clampUnit(rng()) < 0.65 ? STARTER_RELICS : GEAR_REWARD_POOL;
    return clampUnit(rng()) < 0.5 ? GEAR_REWARD_POOL : STARTER_RELICS;
  }

  const wBonus = Math.max(0, lootBias?.weaponWeightBonus ?? 0);
  const aBonus = Math.max(0, lootBias?.armorWeightBonus ?? 0);
  const rBonus = Math.max(0, lootBias?.relicWeightBonus ?? 0);

  // Slot 0 still guarantees gear (weapon or armor) biased by biome weights
  if (slotIndex === 0) {
    const weaponW = 0.5 + wBonus;
    const armorW = 0.5 + aBonus;
    return clampUnit(rng()) < weaponW / (weaponW + armorW) ? STARTER_WEAPONS : STARTER_ARMOR;
  }

  const baseWeapon = slotIndex === 1 ? 0.175 : 0.25;
  const baseArmor = slotIndex === 1 ? 0.175 : 0.25;
  const baseRelic = slotIndex === 1 ? 0.65 : 0.5;
  const wW = baseWeapon + wBonus;
  const aW = baseArmor + aBonus;
  const rW = baseRelic + rBonus;
  const total = wW + aW + rW;
  const roll = clampUnit(rng()) * total;

  if (roll < wW) return STARTER_WEAPONS;
  if (roll < wW + aW) return STARTER_ARMOR;
  return STARTER_RELICS;
}

export function generateWaveRewards(
  waveNumber: number,
  rng: RngFn = Math.random,
  options: WaveRewardOptions = {},
): WaveRewardBundle {
  const safeWave = Math.max(1, Math.floor(waveNumber));
  const idPrefix = options.idPrefix ?? `wave_${safeWave}_reward`;
  const effectiveWaveForRarity = safeWave + Math.round((options.rarityBoost ?? 0) * 10);
  const epicBonus = Math.max(0, options.lootBias?.epicRarityBonus ?? 0);

  // 2–3 items per wave, gently increasing 3-item frequency on deeper waves (+ optional bonus items)
  const thirdItemChance = Math.min(0.75, 0.4 + (safeWave - 1) * 0.08);
  const baseCount =
    (clampUnit(rng()) < thirdItemChance ? 3 : 2) + Math.max(0, options.bonusItemCount ?? 0);
  const bonusRelicCount = Math.max(0, options.bonusRelicCount ?? 0);
  const itemCount = baseCount + bonusRelicCount;

  const items: ItemInstance[] = [];

  for (let i = 0; i < itemCount; i++) {
    const pool = i >= baseCount ? STARTER_RELICS : pickBiasedPool(i, rng, options.lootBias);

    const definition = pickFromPool(pool, rng);
    let rarity = rollWaveRewardRarity(effectiveWaveForRarity, rng);
    if (epicBonus > 0 && rarity !== 'legendary' && clampUnit(rng()) < epicBonus) {
      const nextIdx = Math.min(RARITY_ORDER.length - 1, Math.max(3, RARITY_ORDER.indexOf(rarity) + 1));
      rarity = RARITY_ORDER[nextIdx];
    }
    if (i === 0 && options.guaranteedMinRarity) {
      const minIdx = RARITY_ORDER.indexOf(options.guaranteedMinRarity);
      const rolledIdx = RARITY_ORDER.indexOf(rarity);
      if (rolledIdx < minIdx) {
        rarity = options.guaranteedMinRarity;
      }
    }
    const instanceId = `${idPrefix}_${i + 1}`;
    items.push(createItemInstance(definition, rarity, instanceId));
  }

  const companionBoxCount = safeWave % COMPANION_BOX_WAVE_INTERVAL === 0 ? 1 : 0;

  return {
    waveNumber: safeWave,
    items,
    companionBoxCount,
  };
}
