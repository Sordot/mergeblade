import { SHAPES } from '../engine/shapes';
import type { CompanionTemplate, ItemDefinition } from '../engine/types';

/**
 * Starter weapons — all use the uniform `1x2` footprint for predictable merging.
 */
export const STARTER_WEAPONS: readonly ItemDefinition[] = [
  {
    id: 'iron_sword',
    name: 'Iron Sword',
    category: 'weapon',
    archetype: 'sword',
    shape: SHAPES['1x2'],
    baseStats: { damage: 10, critChance: 0.05 },
    description: 'A balanced steel blade with reliable edge.',
  },
  {
    id: 'knight_broadsword',
    name: 'Knight Broadsword',
    category: 'weapon',
    archetype: 'sword',
    shape: SHAPES['1x2'],
    baseStats: { damage: 11, critChance: 0.04 },
    description: 'Heavy-hilted sword favored by vanguard fighters.',
  },
  {
    id: 'woodcutter_axe',
    name: 'Woodcutter Axe',
    category: 'weapon',
    archetype: 'axe',
    shape: SHAPES['1x2'],
    baseStats: { damage: 13, critChance: 0.03 },
    description: 'Broad-headed axe built for raw chopping power.',
  },
  {
    id: 'war_cleaver',
    name: 'War Cleaver',
    category: 'weapon',
    archetype: 'axe',
    shape: SHAPES['1x2'],
    baseStats: { damage: 14, critChance: 0.02 },
    description: 'Notched battle axe that punishes staggered foes.',
  },
  {
    id: 'rogue_dagger',
    name: 'Rogue Dagger',
    category: 'weapon',
    archetype: 'dagger',
    shape: SHAPES['1x2'],
    baseStats: { damage: 7, critChance: 0.12, attackSpeed: 1.2 },
    description: 'Quick twin-edged blade with high critical chance.',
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
    baseStats: { armor: 8, maxHp: 20 },
    description: 'Supple boiled leather offering light protection.',
  },
  {
    id: 'iron_chestplate',
    name: 'Iron Chestplate',
    category: 'armor',
    archetype: 'chestplate',
    shape: SHAPES['1x2'],
    baseStats: { armor: 10, maxHp: 25 },
    description: 'Riveted iron cuirass built to turn heavy blows.',
  },
  {
    id: 'oak_buckler',
    name: 'Oak Buckler',
    category: 'armor',
    archetype: 'shield',
    shape: SHAPES['1x2'],
    baseStats: { armor: 6, blockWindow: 0.08 },
    description: 'Iron-rimmed wooden buckler that widens block timing.',
  },
] as const;

/**
 * Starter relics — use varied polyomino shapes (`1x1`, `L`, `T`, `hook`)
 * to create spatial puzzle tension on the 7x7 grid.
 */
export const STARTER_RELICS: readonly ItemDefinition[] = [
  {
    id: 'ember_stone',
    name: 'Ember Stone',
    category: 'relic',
    archetype: 'flame_relic',
    shape: SHAPES['1x1'],
    baseStats: { damage: 4, critChance: 0.04 },
    description: 'Compact smoldering gem that slips into tight gaps.',
  },
  {
    id: 'cinder_shard',
    name: 'Cinder Shard',
    category: 'relic',
    archetype: 'flame_relic',
    shape: SHAPES['1x1'],
    baseStats: { damage: 5, critChance: 0.03 },
    description: 'Jagged ember fragment radiating dry heat.',
  },
  {
    id: 'bastion_idol',
    name: 'Bastion Idol',
    category: 'relic',
    archetype: 'bastion_relic',
    shape: SHAPES.L,
    baseStats: { armor: 7, maxHp: 15, blockWindow: 0.06 },
    description: 'L-shaped stone ward carved for resolute defenders.',
  },
  {
    id: 'storm_sigil',
    name: 'Storm Sigil',
    category: 'relic',
    archetype: 'storm_relic',
    shape: SHAPES.T,
    baseStats: { damage: 9, critChance: 0.08, attackSpeed: 1.1 },
    description: 'T-shaped conducting crest crackling with static.',
  },
  {
    id: 'reaper_hook',
    name: 'Reaper Hook',
    category: 'relic',
    archetype: 'blood_relic',
    shape: SHAPES.hook,
    baseStats: { damage: 11, critChance: 0.09 },
    description: 'Hooked obsidian talisman demanding clever pack placement.',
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
