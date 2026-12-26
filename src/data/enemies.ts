import type { EnemyDefinition } from '../engine/types';

/**
 * Core Wave 1 starter archetypes (preserved intact for deterministic Wave 1 probe pacing).
 */
export const STARTER_ENEMIES: readonly EnemyDefinition[] = [
  {
    id: 'road_bandit',
    name: 'Road Bandit',
    archetype: 'bandit',
    maxHp: 195,
    attackDamage: 8,
    approachDurationSec: 0.8,
    firstIdleSec: 0.25,
    betweenMoveIdleSec: 0.3,
    openerMoveId: 'quick_slash',
    moves: [
      {
        id: 'quick_slash',
        name: 'Quick Slash',
        defenseType: 'block_only',
        telegraphSec: 0.68,
        damageMultiplier: 0.85,
        recoverySec: 0.45,
        weight: 3,
      },
      {
        id: 'lunging_stab',
        name: 'Lunging Stab',
        defenseType: 'dodge_only',
        telegraphSec: 0.78,
        damageMultiplier: 1.05,
        recoverySec: 0.55,
        weight: 2,
      },
      {
        id: 'overhead_cleave',
        name: 'Overhead Cleave',
        defenseType: 'block_only',
        telegraphSec: 0.95,
        damageMultiplier: 1.35,
        recoverySec: 0.65,
        weight: 2,
      },
    ],
  },
  {
    id: 'dire_boar',
    name: 'Dire Boar',
    archetype: 'boar',
    maxHp: 170,
    attackDamage: 9,
    approachDurationSec: 0.65,
    firstIdleSec: 0.1,
    betweenMoveIdleSec: 0.25,
    openerMoveId: 'gore_charge',
    moves: [
      {
        id: 'gore_charge',
        name: 'Gore Charge',
        defenseType: 'dodge_only',
        telegraphSec: 0.65,
        damageMultiplier: 1.15,
        recoverySec: 0.5,
        weight: 3,
      },
      {
        id: 'tusk_thrash',
        name: 'Tusk Thrash',
        defenseType: 'block_only',
        telegraphSec: 0.75,
        damageMultiplier: 0.9,
        recoverySec: 0.45,
        weight: 2,
      },
      {
        id: 'raging_lunge',
        name: 'Raging Lunge',
        defenseType: 'dodge_only',
        telegraphSec: 0.82,
        damageMultiplier: 1.3,
        recoverySec: 0.6,
        weight: 2,
      },
    ],
  },
  {
    id: 'iron_brute',
    name: 'Iron Brute',
    archetype: 'brute',
    maxHp: 260,
    attackDamage: 11,
    approachDurationSec: 0.92,
    firstIdleSec: 0.3,
    betweenMoveIdleSec: 0.35,
    openerMoveId: 'shield_bash',
    moves: [
      {
        id: 'shield_bash',
        name: 'Shield Bash',
        defenseType: 'block_only',
        telegraphSec: 0.8,
        damageMultiplier: 1.0,
        recoverySec: 0.55,
        weight: 2,
      },
      {
        id: 'delayed_crush',
        name: 'Delayed Crush',
        defenseType: 'block_only',
        telegraphSec: 1.05,
        damageMultiplier: 1.55,
        recoverySec: 0.75,
        feintPauseSec: 0.22,
        feintAtProgress: 0.55,
        weight: 2,
      },
      {
        id: 'unstoppable_sweep',
        name: 'Unstoppable Sweep',
        defenseType: 'dodge_only',
        telegraphSec: 0.88,
        damageMultiplier: 1.25,
        recoverySec: 0.65,
        weight: 2,
      },
    ],
  },
] as const;

/**
 * Advanced biome archetypes introduced in Slice 1.1:
 * - Shieldbearer: starts armored (-40% normal Attack dmg until cracked by Perfect Parry / Special / Ultimate).
 * - Shadow Stalker: rapid approach, mixes dodge_only lunges with a feinted block_only backstab.
 */
export const ADVANCED_ENEMIES: readonly EnemyDefinition[] = [
  {
    id: 'shieldbearer',
    name: 'Iron Shieldbearer',
    archetype: 'shieldbearer',
    maxHp: 235,
    attackDamage: 10,
    approachDurationSec: 0.86,
    firstIdleSec: 0.22,
    betweenMoveIdleSec: 0.32,
    openerMoveId: 'bulwark_bash',
    isArmored: true,
    moves: [
      {
        id: 'bulwark_bash',
        name: 'Bulwark Bash',
        defenseType: 'block_only',
        telegraphSec: 0.78,
        damageMultiplier: 1.0,
        recoverySec: 0.55,
        weight: 3,
      },
      {
        id: 'shield_ram',
        name: 'Shield Ram',
        defenseType: 'dodge_only',
        telegraphSec: 0.82,
        damageMultiplier: 1.2,
        recoverySec: 0.6,
        weight: 2,
      },
      {
        id: 'fortress_slam',
        name: 'Fortress Slam',
        defenseType: 'block_only',
        telegraphSec: 0.96,
        damageMultiplier: 1.4,
        recoverySec: 0.7,
        feintPauseSec: 0.2,
        feintAtProgress: 0.52,
        weight: 2,
      },
    ],
  },
  {
    id: 'shadow_stalker',
    name: 'Shadow Stalker',
    archetype: 'stalker',
    maxHp: 175,
    attackDamage: 11,
    approachDurationSec: 0.58,
    firstIdleSec: 0.14,
    betweenMoveIdleSec: 0.24,
    openerMoveId: 'phantom_lunge',
    moves: [
      {
        id: 'phantom_lunge',
        name: 'Phantom Lunge',
        defenseType: 'dodge_only',
        telegraphSec: 0.68,
        damageMultiplier: 1.1,
        recoverySec: 0.45,
        weight: 3,
      },
      {
        id: 'feint_backstab',
        name: 'Feint Backstab',
        defenseType: 'block_only',
        telegraphSec: 0.84,
        damageMultiplier: 1.35,
        recoverySec: 0.55,
        feintPauseSec: 0.22,
        feintAtProgress: 0.58,
        weight: 3,
      },
      {
        id: 'shadow_flurry',
        name: 'Shadow Flurry',
        defenseType: 'dodge_only',
        telegraphSec: 0.74,
        damageMultiplier: 1.2,
        recoverySec: 0.5,
        weight: 2,
      },
    ],
  },
] as const;

/**
 * Wave 5 Road Bosses — single climactic encounter with Phase 2 Enrage at 50% HP.
 */
export const BOSS_ENEMIES: readonly EnemyDefinition[] = [
  {
    id: 'iron_warlord',
    name: 'Iron Warlord',
    archetype: 'warlord_boss',
    maxHp: 9400,
    attackDamage: 22,
    approachDurationSec: 0.95,
    firstIdleSec: 0.35,
    betweenMoveIdleSec: 0.35,
    openerMoveId: 'warlord_slam',
    isBoss: true,
    moves: [
      {
        id: 'warlord_slam',
        name: 'Warlord Slam',
        defenseType: 'block_only',
        telegraphSec: 0.84,
        damageMultiplier: 1.05,
        recoverySec: 0.55,
        weight: 3,
      },
      {
        id: 'warlord_delayed_crush',
        name: 'Delayed Crush',
        defenseType: 'block_only',
        telegraphSec: 1.02,
        damageMultiplier: 1.5,
        recoverySec: 0.72,
        feintPauseSec: 0.24,
        feintAtProgress: 0.55,
        weight: 2,
      },
      {
        id: 'earthshaker_wave',
        name: 'Earthshaker Wave',
        defenseType: 'dodge_only',
        telegraphSec: 0.86,
        damageMultiplier: 1.3,
        recoverySec: 0.6,
        weight: 2,
      },
      {
        id: 'warlord_cataclysm',
        name: 'Warlord Cataclysm',
        defenseType: 'dodge_only',
        telegraphSec: 0.82,
        damageMultiplier: 1.65,
        recoverySec: 0.65,
        weight: 3,
        enragedOnly: true,
      },
    ],
  },
  {
    id: 'cinder_behemoth',
    name: 'Cinder Behemoth',
    archetype: 'behemoth_boss',
    maxHp: 10200,
    attackDamage: 28,
    approachDurationSec: 0.82,
    firstIdleSec: 0.24,
    betweenMoveIdleSec: 0.3,
    openerMoveId: 'molten_charge',
    isBoss: true,
    moves: [
      {
        id: 'molten_charge',
        name: 'Molten Charge',
        defenseType: 'dodge_only',
        telegraphSec: 0.74,
        damageMultiplier: 1.2,
        recoverySec: 0.52,
        weight: 3,
      },
      {
        id: 'cinder_sweep',
        name: 'Cinder Sweep',
        defenseType: 'block_only',
        telegraphSec: 0.8,
        damageMultiplier: 1.15,
        recoverySec: 0.55,
        weight: 3,
      },
      {
        id: 'slag_eruption',
        name: 'Slag Eruption',
        defenseType: 'block_only',
        telegraphSec: 0.96,
        damageMultiplier: 1.45,
        recoverySec: 0.68,
        feintPauseSec: 0.22,
        feintAtProgress: 0.52,
        weight: 2,
      },
      {
        id: 'inferno_stampede',
        name: 'Inferno Stampede',
        defenseType: 'dodge_only',
        telegraphSec: 0.72,
        damageMultiplier: 1.7,
        recoverySec: 0.62,
        weight: 3,
        enragedOnly: true,
      },
    ],
  },
  {
    id: 'obsidian_warden',
    name: 'Obsidian Warden',
    archetype: 'warden_boss',
    maxHp: 12200,
    attackDamage: 34,
    approachDurationSec: 0.9,
    firstIdleSec: 0.28,
    betweenMoveIdleSec: 0.32,
    openerMoveId: 'citadel_breaker',
    isArmored: true,
    isBoss: true,
    moves: [
      {
        id: 'citadel_breaker',
        name: 'Citadel Breaker',
        defenseType: 'block_only',
        telegraphSec: 0.94,
        damageMultiplier: 1.3,
        recoverySec: 0.6,
        feintPauseSec: 0.22,
        feintAtProgress: 0.54,
        weight: 3,
      },
      {
        id: 'obsidian_cleave',
        name: 'Obsidian Cleave',
        defenseType: 'dodge_only',
        telegraphSec: 0.8,
        damageMultiplier: 1.35,
        recoverySec: 0.58,
        weight: 3,
      },
      {
        id: 'warden_feint_combo',
        name: 'Warden Feint Strike',
        defenseType: 'block_only',
        telegraphSec: 0.88,
        damageMultiplier: 1.45,
        recoverySec: 0.62,
        feintPauseSec: 0.24,
        feintAtProgress: 0.6,
        weight: 2,
      },
      {
        id: 'abyssal_judgment',
        name: 'Abyssal Judgment',
        defenseType: 'dodge_only',
        telegraphSec: 0.78,
        damageMultiplier: 1.75,
        recoverySec: 0.65,
        weight: 3,
        enragedOnly: true,
      },
    ],
  },
] as const;

export const ALL_ENEMIES: readonly EnemyDefinition[] = [
  ...STARTER_ENEMIES,
  ...ADVANCED_ENEMIES,
  ...BOSS_ENEMIES,
] as const;

export const ENEMIES_BY_ID: Readonly<Record<string, EnemyDefinition>> = Object.fromEntries(
  ALL_ENEMIES.map((enemy) => [enemy.id, enemy]),
);

/**
 * Builds a wave-scaled enemy queue cycling through Bandit -> Boar -> Brute
 * (kept backwards-compatible for Wave 1 probe & unit tests).
 */
export function getWaveEnemyDefinitions(waveNumber: number = 1): EnemyDefinition[] {
  const safeWave = Math.max(1, Math.floor(waveNumber));
  const hpScale = 1 + (safeWave - 1) * 0.18;
  const dmgScale = 1 + (safeWave - 1) * 0.12;

  return STARTER_ENEMIES.map((enemy) => ({
    ...enemy,
    maxHp: Math.round(enemy.maxHp * hpScale),
    attackDamage: Math.round(enemy.attackDamage * dmgScale),
    moves: enemy.moves.map((move) => ({ ...move })),
  }));
}
