import { STARTER_ARMOR, STARTER_RELICS, STARTER_WEAPONS } from '../data/items';
import { createItemInstance } from './items';
import {
  MID_BOSS_WAVE,
  RARITY_ORDER,
  WAVES_PER_BIOME,
  type ItemDefinition,
  type ItemInstance,
  type Rarity,
  type RngFn,
  type WaveRewardBundle,
  type WaveRewardOptions,
  type WaveRewardRarityOdds,
} from './types';

export const COMPANION_BOX_MILESTONE_WAVES: readonly number[] = [5, 8] as const;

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
 * Returns 10-wave re-curved rarity drop probabilities summing to `1.0`.
 * - Waves 1–3: Common & Uncommon focus (duplicate pairs for early merges; tiny Rare tease at W3).
 * - Waves 4–5: Rare rises sharply (Wave 4 & Wave 5 Mid-Boss also guarantee a Rare+ drop).
 * - Waves 6–8: Uncommon/Rare/Epic merge fuel; Legendary teases at Wave 8.
 * - Waves 9–10+: High Rare/Epic odds to finalize endgame merges before the Wave 10 Road Boss.
 */
export function getWaveRarityOdds(waveNumber: number): WaveRewardRarityOdds {
  const safeWave = Math.max(1, Math.floor(waveNumber));

  switch (safeWave) {
    case 1:
      return { common: 0.85, uncommon: 0.15, rare: 0, epic: 0, legendary: 0 };
    case 2:
      return { common: 0.72, uncommon: 0.28, rare: 0, epic: 0, legendary: 0 };
    case 3:
      return { common: 0.58, uncommon: 0.36, rare: 0.06, epic: 0, legendary: 0 };
    case 4:
      return { common: 0.44, uncommon: 0.4, rare: 0.16, epic: 0, legendary: 0 };
    case 5:
      return { common: 0.32, uncommon: 0.4, rare: 0.24, epic: 0.04, legendary: 0 };
    case 6:
      return { common: 0.24, uncommon: 0.38, rare: 0.3, epic: 0.08, legendary: 0 };
    case 7:
      return { common: 0.18, uncommon: 0.34, rare: 0.36, epic: 0.12, legendary: 0 };
    case 8:
      return { common: 0.14, uncommon: 0.3, rare: 0.38, epic: 0.16, legendary: 0.02 };
    case 9:
      return { common: 0.1, uncommon: 0.24, rare: 0.42, epic: 0.21, legendary: 0.03 };
  }

  const extra = Math.min(safeWave - WAVES_PER_BIOME, 10);
  const common = roundWeight(Math.max(0.04, 0.08 - extra * 0.005));
  const rare = roundWeight(Math.max(0.32, 0.42 - extra * 0.008));
  const epic = roundWeight(Math.min(0.36, 0.24 + extra * 0.012));
  const legendary = roundWeight(Math.min(0.14, 0.04 + extra * 0.01));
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

export function isCompanionBoxMilestoneWave(waveNumber: number): boolean {
  const safeWave = Math.max(1, Math.floor(waveNumber));
  if (COMPANION_BOX_MILESTONE_WAVES.includes(safeWave)) return true;
  // Also award Companion Boxes on Wave 10 Road Boss and every 5th Endless Boss (15, 20, 25...)
  return safeWave >= WAVES_PER_BIOME && safeWave % 5 === 0;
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

  const isMidBoss = safeWave === MID_BOSS_WAVE;
  const isBossMilestone = safeWave >= WAVES_PER_BIOME && safeWave % 5 === 0;

  // Tight 2-item standard wave drops across 9 merge windows (+1 on Mid-Boss/Boss + explicit bonuses)
  const milestoneBonus = isMidBoss || isBossMilestone ? 1 : 0;
  const baseCount = 2 + milestoneBonus + Math.max(0, options.bonusItemCount ?? 0);
  const bonusRelicCount = Math.max(0, options.bonusRelicCount ?? 0);
  const itemCount = baseCount + bonusRelicCount;

  // Wave 4 & Wave 5 Mid-Boss guarantee at least a Rare gear drop on slot 0
  const floorRarity: WaveRewardOptions['guaranteedMinRarity'] =
    options.guaranteedMinRarity ?? (safeWave === 4 || isMidBoss ? 'rare' : undefined);

  const items: ItemInstance[] = [];

  for (let i = 0; i < itemCount; i++) {
    const pool = i >= baseCount ? STARTER_RELICS : pickBiasedPool(i, rng, options.lootBias);

    const definition = pickFromPool(pool, rng);
    let rarity = rollWaveRewardRarity(effectiveWaveForRarity, rng);
    if (epicBonus > 0 && rarity !== 'legendary' && clampUnit(rng()) < epicBonus) {
      const nextIdx = Math.min(RARITY_ORDER.length - 1, Math.max(3, RARITY_ORDER.indexOf(rarity) + 1));
      rarity = RARITY_ORDER[nextIdx];
    }
    if (i === 0 && floorRarity) {
      const minIdx = RARITY_ORDER.indexOf(floorRarity);
      const rolledIdx = RARITY_ORDER.indexOf(rarity);
      if (rolledIdx < minIdx) {
        rarity = floorRarity;
      }
    }
    const instanceId = `${idPrefix}_${i + 1}`;
    items.push(createItemInstance(definition, rarity, instanceId));
  }

  const companionBoxCount = isCompanionBoxMilestoneWave(safeWave) ? 1 : 0;
  const baseScrap = 10 + Math.min(safeWave, 20) * 2 + (isMidBoss ? 20 : 0) + (isBossMilestone ? 35 : 0);
  const scrapReward = Math.round(baseScrap * (options.lootBias?.scrapMultiplier ?? 1));

  return {
    waveNumber: safeWave,
    items,
    companionBoxCount,
    scrapReward,
  };
}
