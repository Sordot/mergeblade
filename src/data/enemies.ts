import type { EnemyDefinition } from '../engine/types';

/**
 * Starter enemy archetypes covering blockable, dodgeable, and mixed telegraph patterns.
 */
export const STARTER_ENEMIES: readonly EnemyDefinition[] = [
  {
    id: 'road_bandit',
    name: 'Road Bandit',
    archetype: 'bandit',
    maxHp: 75,
    attackDamage: 14,
    approachSpeed: 0.44,
    idleSec: 0.8,
    telegraphSec: 0.88,
    recoverSec: 0.65,
    attackPattern: ['block'],
  },
  {
    id: 'dire_boar',
    name: 'Dire Boar',
    archetype: 'boar',
    maxHp: 58,
    attackDamage: 17,
    approachSpeed: 0.58,
    idleSec: 0.7,
    telegraphSec: 0.8,
    recoverSec: 0.55,
    attackPattern: ['dodge'],
  },
  {
    id: 'iron_brute',
    name: 'Iron Brute',
    archetype: 'brute',
    maxHp: 115,
    attackDamage: 22,
    approachSpeed: 0.34,
    idleSec: 0.9,
    telegraphSec: 0.95,
    recoverSec: 0.75,
    attackPattern: ['block', 'dodge'],
  },
] as const;

export const ENEMIES_BY_ID: Readonly<Record<string, EnemyDefinition>> = Object.fromEntries(
  STARTER_ENEMIES.map((enemy) => [enemy.id, enemy]),
);

/**
 * Builds a wave-scaled enemy queue cycling through Bandit -> Boar -> Brute.
 */
export function getWaveEnemyDefinitions(waveNumber: number = 1): EnemyDefinition[] {
  const safeWave = Math.max(1, Math.floor(waveNumber));
  const hpScale = 1 + (safeWave - 1) * 0.18;
  const dmgScale = 1 + (safeWave - 1) * 0.12;

  return STARTER_ENEMIES.map((enemy) => ({
    ...enemy,
    maxHp: Math.round(enemy.maxHp * hpScale),
    attackDamage: Math.round(enemy.attackDamage * dmgScale),
  }));
}
