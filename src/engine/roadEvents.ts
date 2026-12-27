import { STARTER_RELICS } from '../data/items';
import { createItemInstance } from './items';
import type {
  BiomeId,
  CombatState,
  EnemyDefinition,
  ItemInstance,
  RoadChoice,
  RngFn,
} from './types';

export const ELITE_AMBUSH_HP_MULTIPLIER = 1.2 as const;
export const ELITE_AMBUSH_DAMAGE_MULTIPLIER = 1.1 as const;
export const ELITE_AMBUSH_BONUS_SCRAP = 25 as const;
export const BLOOD_SHRINE_START_HP_RATIO = 0.75 as const;
export const BLOOD_SHRINE_IMMEDIATE_SCRAP = 45 as const;
export const WANDERING_TINKER_DISCOUNT_RATIO = 0.5 as const;

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function createStandardRoadChoice(nextWaveNumber: number = 2): RoadChoice {
  return {
    id: `w${nextWaveNumber}_standard`,
    kind: 'standard',
    title: 'Standard Road',
    subtitle: 'Steady footing with balanced enemy resistance.',
    riskLabel: 'Standard Scaling',
    rewardLabel: 'Standard Chest',
    enemyHpMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    startHpRatio: 1.0,
    bonusClearItems: 0,
    bonusClearScrap: 0,
  };
}

export function createEliteAmbushChoice(nextWaveNumber: number): RoadChoice {
  const minRarity: 'uncommon' | 'rare' = nextWaveNumber >= 4 ? 'rare' : 'uncommon';
  return {
    id: `w${nextWaveNumber}_elite`,
    kind: 'elite_ambush',
    title: 'Elite Ambush',
    subtitle: 'Heavier foes wait ahead, guarding high-tier spoils.',
    riskLabel: '+20% Enemy HP • +10% ATK',
    rewardLabel: `+1 ${minRarity === 'rare' ? 'Rare+' : 'Uncommon+'} Drop & +${ELITE_AMBUSH_BONUS_SCRAP} Scrap`,
    enemyHpMultiplier: ELITE_AMBUSH_HP_MULTIPLIER,
    enemyDamageMultiplier: ELITE_AMBUSH_DAMAGE_MULTIPLIER,
    startHpRatio: 1.0,
    bonusClearItems: 1,
    bonusClearMinRarity: minRarity,
    bonusClearScrap: ELITE_AMBUSH_BONUS_SCRAP,
  };
}

export function createBloodShrineChoice(
  nextWaveNumber: number,
  grantRareRelic: boolean,
): RoadChoice {
  return {
    id: `w${nextWaveNumber}_blood_shrine`,
    kind: 'blood_shrine',
    title: 'Blood Shrine',
    subtitle: 'Offer a quarter of your vitality before marching.',
    riskLabel: 'Start Next Wave at 75% HP',
    rewardLabel: grantRareRelic
      ? 'Immediate Rare Relic'
      : `Immediate +${BLOOD_SHRINE_IMMEDIATE_SCRAP} Scrap`,
    enemyHpMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    startHpRatio: BLOOD_SHRINE_START_HP_RATIO,
    bonusClearItems: 0,
    bonusClearScrap: 0,
    ...(grantRareRelic
      ? { immediateRareRelic: true }
      : { immediateScrap: BLOOD_SHRINE_IMMEDIATE_SCRAP }),
  };
}

export function createWanderingTinkerChoice(nextWaveNumber: number): RoadChoice {
  return {
    id: `w${nextWaveNumber}_tinker`,
    kind: 'wandering_tinker',
    title: 'Wandering Tinker',
    subtitle: 'A roadside smith offers one half-price craft this camp.',
    riskLabel: 'Standard Scaling',
    rewardLabel: '1× 50% Off Forge or Box',
    enemyHpMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    startHpRatio: 1.0,
    bonusClearItems: 0,
    bonusClearScrap: 0,
    forgeSingleUseDiscountRatio: WANDERING_TINKER_DISCOUNT_RATIO,
  };
}

/**
 * Deterministically generates 2 distinct road choices before non-milestone waves
 * (Waves 2, 3, 4, 6, 7, 8, 9 and Endless non-multiples-of-5: 11, 12, 13, 14, 16...).
 * Returns `[]` for Wave 1, Wave 5 Mid-Boss, Wave 10 Road Boss, and Endless Boss waves (15, 20...).
 */
export function generateRoadChoices(
  nextWaveNumber: number,
  biomeId: BiomeId,
  rng: RngFn = Math.random,
): RoadChoice[] {
  const safeWave = Math.floor(nextWaveNumber);
  if (safeWave < 2 || safeWave % 5 === 0) {
    return [];
  }

  // Slot 1: Safe / Utility path (Standard Road or Wandering Tinker)
  const tinkerOdds = biomeId === 'iron_citadel' ? 0.5 : safeWave >= 3 ? 0.45 : 0.3;
  const firstChoice =
    clampUnit(rng()) < tinkerOdds
      ? createWanderingTinkerChoice(safeWave)
      : createStandardRoadChoice(safeWave);

  // Slot 2: High-Stakes path (Elite Ambush or Blood Shrine)
  const eliteOdds = biomeId === 'ashen_wastes' ? 0.55 : 0.5;
  const secondChoice =
    clampUnit(rng()) < eliteOdds
      ? createEliteAmbushChoice(safeWave)
      : createBloodShrineChoice(safeWave, clampUnit(rng()) >= 0.5);

  return [firstChoice, secondChoice];
}

/**
 * Generates the guaranteed Rare Relic granted by a Blood Shrine pact.
 */
export function rollBloodShrineRelic(
  rng: RngFn = Math.random,
  instanceId: string = 'shrine_relic_1',
): ItemInstance {
  const roll = clampUnit(rng());
  const index = Math.min(STARTER_RELICS.length - 1, Math.floor(roll * STARTER_RELICS.length));
  return createItemInstance(STARTER_RELICS[index], 'rare', instanceId);
}

/**
 * Applies road-choice enemy HP & ATK modifiers immutably to a wave's enemy roster.
 */
export function applyRoadChoiceToEnemies(
  enemies: readonly EnemyDefinition[],
  choice: RoadChoice | null,
): EnemyDefinition[] {
  if (!choice || (choice.enemyHpMultiplier === 1 && choice.enemyDamageMultiplier === 1)) {
    return enemies.map((enemy) => ({
      ...enemy,
      moves: enemy.moves.map((m) => ({ ...m })),
    }));
  }

  return enemies.map((enemy) => ({
    ...enemy,
    maxHp: Math.max(1, Math.round(enemy.maxHp * choice.enemyHpMultiplier)),
    attackDamage: Math.max(1, Math.round(enemy.attackDamage * choice.enemyDamageMultiplier)),
    moves: enemy.moves.map((m) => ({ ...m })),
  }));
}

/**
 * Applies starting-HP road modifiers (e.g. Blood Shrine 75% HP start) cleanly onto
 * a newly constructed `CombatState`.
 */
export function applyRoadChoiceToCombatState(
  combat: CombatState,
  choice: RoadChoice | null,
): CombatState {
  if (!choice || choice.startHpRatio >= 1) {
    return combat;
  }

  const clampedRatio = Math.max(0.1, Math.min(1, choice.startHpRatio));
  const adjustedHp = Math.max(1, Math.round(combat.player.maxHp * clampedRatio));
  return {
    ...combat,
    player: {
      ...combat.player,
      hp: adjustedHp,
    },
  };
}
