import { SHAPES } from '../engine/shapes';
import type { CompanionTemplate, ItemDefinition } from '../engine/types';

/**
 * Starter weapons — 1x2 one-handed archetypes + 1x3 heavy two-handed weapons,
 * each differentiated by attack cadence, swing commitment, stagger weight & charge gain.
 */
export const STARTER_WEAPONS: readonly ItemDefinition[] = [
  {
    id: 'iron_sword',
    name: 'Iron Sword',
    category: 'weapon',
    archetype: 'sword',
    shape: SHAPES['1x2'],
    baseStats: { damage: 19, critChance: 0.05 },
    attackCooldownSec: 0.56,
    attackCommitSec: 0.2,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    description: 'Balanced 1×2 steel blade (0.56s swing). Reliable tempo and crisp parry recovery.',
  },
  {
    id: 'knight_broadsword',
    name: 'Knight Broadsword',
    category: 'weapon',
    archetype: 'sword',
    shape: SHAPES['1x2'],
    baseStats: { damage: 20, critChance: 0.04 },
    attackCooldownSec: 0.56,
    attackCommitSec: 0.2,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    description: 'Heavy-hilted 1×2 sword favored by vanguard fighters (0.56s swing).',
  },
  {
    id: 'woodcutter_axe',
    name: 'Woodcutter Axe',
    category: 'weapon',
    archetype: 'axe',
    shape: SHAPES['1x2'],
    baseStats: { damage: 24, critChance: 0.03 },
    attackCooldownSec: 0.68,
    attackCommitSec: 0.24,
    staggerSec: 0.1,
    chargeGainMultiplier: 1.0,
    description: 'Chunky 1×2 chopping axe (0.68s swing) with +0.10s recovery stagger.',
  },
  {
    id: 'war_cleaver',
    name: 'War Cleaver',
    category: 'weapon',
    archetype: 'axe',
    shape: SHAPES['1x2'],
    baseStats: { damage: 25, critChance: 0.02 },
    attackCooldownSec: 0.68,
    attackCommitSec: 0.24,
    staggerSec: 0.1,
    chargeGainMultiplier: 1.0,
    description: 'Notched 1×2 battle axe (0.68s swing) built to punish staggered foes.',
  },
  {
    id: 'rogue_dagger',
    name: 'Rogue Dagger',
    category: 'weapon',
    archetype: 'dagger',
    shape: SHAPES['1x2'],
    baseStats: { damage: 14, critChance: 0.12 },
    attackCooldownSec: 0.42,
    attackCommitSec: 0.15,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    description: 'Nimble 1×2 twin-edged blade (0.42s swing, 0.15s commit). Excels at weaving hits & proccing crits/statuses.',
  },
  {
    id: 'iron_warhammer',
    name: 'Iron Warhammer',
    category: 'weapon',
    archetype: 'warhammer',
    shape: SHAPES['1x2'],
    baseStats: { damage: 31, critChance: 0.04 },
    attackCooldownSec: 0.8,
    attackCommitSec: 0.28,
    staggerSec: 0.18,
    chargeGainMultiplier: 1.0,
    description: 'Heavy 1×2 crushing maul (0.80s swing, +0.18s stagger). Cracks enemy armor in 2 hits without a Parry.',
  },
  {
    id: 'arcane_staff',
    name: 'Runic Staff',
    category: 'weapon',
    archetype: 'arcane_staff',
    shape: SHAPES['1x3'],
    baseStats: { damage: 32, critChance: 0.06 },
    attackCooldownSec: 0.85,
    attackCommitSec: 0.29,
    staggerSec: 0.2,
    chargeGainMultiplier: 1.3,
    description: 'Two-handed 1×3 obsidian warstaff (0.85s swing, +0.20s stagger). +30% Special/Ult charge gain & +5% elemental trigger chance per adjacent elemental Relic.',
  },
  {
    id: 'obsidian_greatsword',
    name: 'Obsidian Greatsword',
    category: 'weapon',
    archetype: 'greatsword',
    shape: SHAPES['1x3'],
    baseStats: { damage: 37, critChance: 0.05 },
    attackCooldownSec: 0.92,
    attackCommitSec: 0.32,
    staggerSec: 0.25,
    chargeGainMultiplier: 1.0,
    description: 'Massive 1×3 two-handed obsidian blade (0.92s swing, +0.25s stagger). Devastating single-hit Punish cleave.',
  },
] as const;

/**
 * Starter armor — all use the uniform `1x2` footprint for predictable merging.
 */
export const STARTER_ARMOR: readonly ItemDefinition[] = [
  {
    id: 'leather_vest',
    name: 'Leather Vest',
    category: 'armor',
    archetype: 'chestplate',
    shape: SHAPES['1x2'],
    baseStats: { armor: 8, maxHp: 22, blockWindow: 0.02 },
    description: 'Supple boiled leather offering agile protection and +20ms Perfect Defend timing.',
  },
  {
    id: 'iron_chestplate',
    name: 'Iron Chestplate',
    category: 'armor',
    archetype: 'chestplate',
    shape: SHAPES['1x2'],
    baseStats: { armor: 11, maxHp: 28 },
    description: 'Riveted iron cuirass built to turn heavy blows.',
  },
  {
    id: 'oak_buckler',
    name: 'Oak Buckler',
    category: 'armor',
    archetype: 'shield',
    shape: SHAPES['1x2'],
    baseStats: { armor: 7, maxHp: 12, blockWindow: 0.05 },
    description: 'Iron-rimmed wooden buckler that widens Perfect Defend timing by +50ms.',
  },
  {
    id: 'parry_buckler',
    name: 'Duelist Buckler',
    category: 'armor',
    archetype: 'buckler',
    shape: SHAPES['1x2'],
    baseStats: { armor: 6, maxHp: 10, blockWindow: 0.06 },
    description: 'Agile parry shield granting +60ms Perfect Defend window and +15% Punish damage.',
  },
] as const;

/**
 * Starter relics — stat-value-per-cell scales UP with shape complexity:
 * - 1x1 flame relics: low flat stats, act as gap fillers & weapon adjacency activators (diminishing returns past 2).
 * - L, T, and hook relics: high base density + strong orthogonal adjacency synergies.
 */
export const STARTER_RELICS: readonly ItemDefinition[] = [
  {
    id: 'ember_stone',
    name: 'Ember Stone',
    category: 'relic',
    archetype: 'flame_relic',
    shape: SHAPES['1x1'],
    baseStats: { damage: 2, critChance: 0.01 },
    description: 'Compact ember gem. +9% weapon DMG when adjacent to a Weapon (diminishes past 2 copies).',
  },
  {
    id: 'cinder_shard',
    name: 'Cinder Shard',
    category: 'relic',
    archetype: 'flame_relic',
    shape: SHAPES['1x1'],
    baseStats: { damage: 2, critChance: 0.02 },
    description: 'Jagged cinder filler. +9% weapon DMG when adjacent to a Weapon (diminishes past 2 copies).',
  },
  {
    id: 'frost_hook',
    name: 'Frost Hook',
    category: 'relic',
    archetype: 'frost_relic',
    shape: SHAPES.L,
    baseStats: { armor: 8, maxHp: 24, blockWindow: 0.04 },
    description: 'L-shaped rime ward. +0.15x Punish DMG per adjacent Weapon or Armor (max +0.60x).',
  },
  {
    id: 'bastion_idol',
    name: 'Bastion Idol',
    category: 'relic',
    archetype: 'bastion_relic',
    shape: SHAPES.L,
    baseStats: { armor: 7, maxHp: 18, blockWindow: 0.04 },
    description: 'L-shaped stone ward. +15% Armor & Max HP per adjacent Armor piece.',
  },
  {
    id: 'storm_sigil',
    name: 'Storm Sigil',
    category: 'relic',
    archetype: 'storm_relic',
    shape: SHAPES.T,
    baseStats: { damage: 7, critChance: 0.08, attackSpeed: 1.12, blockWindow: 0.025 },
    description: 'T-shaped conducting crest. +6% Crit Chance per adjacent Weapon.',
  },
  {
    id: 'reaper_hook',
    name: 'Reaper Hook',
    category: 'relic',
    archetype: 'blood_relic',
    shape: SHAPES.hook,
    baseStats: { damage: 9, critChance: 0.1, blockWindow: 0.03 },
    description: 'Hooked obsidian talisman. +10.8% weapon DMG per adjacent Weapon, +15% Armor & HP per adjacent Armor.',
  },
  {
    id: 'chrono_prism',
    name: 'Chrono Prism',
    category: 'relic',
    archetype: 'chrono_prism',
    shape: SHAPES.Z,
    baseStats: { damage: 7, critChance: 0.07, blockWindow: 0.03, attackSpeed: 1.1 },
    description: 'Z-shaped temporal crystal. Applies Chill & Shock; +0.15x Punish & +4% Crit per adjacent Gear.',
  },
  {
    id: 'titan_core',
    name: 'Titan Core',
    category: 'relic',
    archetype: 'titan_core',
    shape: SHAPES['2x2'],
    baseStats: { damage: 6, armor: 11, maxHp: 28, blockWindow: 0.04 },
    description: 'Dense 2x2 relic anchor. +10.8% Weapon DMG per adjacent Weapon, +15% Armor & HP per adjacent Armor.',
  },
] as const;

export const STARTER_ITEMS: readonly ItemDefinition[] = [
  ...STARTER_WEAPONS,
  ...STARTER_ARMOR,
  ...STARTER_RELICS,
] as const;

export const ITEMS_BY_ID: Readonly<Record<string, ItemDefinition>> = Object.fromEntries(
  STARTER_ITEMS.map((item) => [item.id, item]),
);

/**
 * Starter gacha companion templates covering attack, defend, and heal roles.
 * Base power values are balanced at 20% passive-support scale (Slice 0.3b).
 */
export const STARTER_COMPANIONS: readonly CompanionTemplate[] = [
  {
    id: 'ember_fox',
    name: 'Ember Fox',
    type: 'attack',
    cooldownSec: 2.0,
    basePower: 2,
    description: 'Launches a searing spark at the enemy every cooldown cycle.',
  },
  {
    id: 'thunder_hawk',
    name: 'Thunder Hawk',
    type: 'attack',
    cooldownSec: 2.5,
    basePower: 3,
    description: 'Dives with crackling talons for burst strike damage.',
  },
  {
    id: 'aegis_golem',
    name: 'Aegis Golem',
    type: 'defend',
    cooldownSec: 4.0,
    basePower: 3,
    description: 'Raises a stone barrier on interval or incoming enemy telegraph.',
  },
  {
    id: 'crystal_tortoise',
    name: 'Crystal Tortoise',
    type: 'defend',
    cooldownSec: 3.5,
    basePower: 2,
    description: 'Projects a prismatic shell that widens your block window.',
  },
  {
    id: 'moss_sprite',
    name: 'Moss Sprite',
    type: 'heal',
    cooldownSec: 3.0,
    basePower: 2,
    description: 'Mends wounds periodically with forest vitality.',
  },
  {
    id: 'sun_wisp',
    name: 'Sun Wisp',
    type: 'heal',
    cooldownSec: 4.0,
    basePower: 3,
    description: 'Bathes the hero in warm light to restore health.',
  },
] as const;

export const COMPANIONS_BY_ID: Readonly<Record<string, CompanionTemplate>> = Object.fromEntries(
  STARTER_COMPANIONS.map((companion) => [companion.id, companion]),
);
