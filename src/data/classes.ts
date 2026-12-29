import type { HeroClassDefinition, HeroClassId } from '../engine/types';

export const DEFAULT_HERO_CLASS_ID: HeroClassId = 'vanguard';

export const HERO_CLASSES: readonly HeroClassDefinition[] = [
  {
    id: 'vanguard',
    name: 'Vanguard',
    role: 'Parry Bruiser',
    description: 'Steadfast front-liner built to hold the road with forgiving parries and heavy armor.',
    accentColor: '#38bdf8',
    starterWeaponId: 'iron_sword',
    starterRelicId: 'bastion_idol',
    starterCompanionId: 'ember_fox',
    passive: {
      name: 'Iron Guard',
      description: '+10% Max HP and +50ms Perfect Defend window (0.33s base, respects 150ms bonus cap).',
      maxHpMultiplier: 1.1,
      blockWindowBonusSec: 0.05,
      critChanceBonus: 0,
      perfectDodgeSpecialChargeBonusRatio: 0,
      startingScrapBonus: 0,
      salvageScrapMultiplier: 1.0,
    },
    ultimate: {
      name: 'Bastion Knockdown',
      description: 'Smash enemy poise, interrupt attacks, and stun.',
    },
  },
  {
    id: 'skirmisher',
    name: 'Skirmisher',
    role: 'High-Tempo Duelist',
    description: 'Agile duelist who weaves rapid dagger crits and supercharges Specials off Perfect Defends.',
    accentColor: '#a855f7',
    starterWeaponId: 'rogue_dagger',
    starterRelicId: 'storm_sigil',
    starterCompanionId: 'thunder_hawk',
    passive: {
      name: 'Shadowstep',
      description: '+8% base Crit Chance and +20% Special charge gained on Perfect Defend.',
      maxHpMultiplier: 1.0,
      blockWindowBonusSec: 0,
      critChanceBonus: 0.08,
      perfectDodgeSpecialChargeBonusRatio: 0.2,
      startingScrapBonus: 0,
      salvageScrapMultiplier: 1.0,
    },
    ultimate: {
      name: 'Shadow Flurry',
      description: '5 rapid strikes; every hit applies a stack of Bleed.',
    },
  },
  {
    id: 'runesmith',
    name: 'Runesmith',
    role: 'Forge Specialist',
    description: 'Armored artificer who smashes shields with a warhammer and fuels the Scrap Forge.',
    accentColor: '#f59e0b',
    starterWeaponId: 'iron_warhammer',
    starterRelicId: 'ember_stone',
    starterCompanionId: 'moss_sprite',
    unlockRequiresBiomeId: 'twilight_road',
    unlockKeyCost: 1,
    passive: {
      name: 'Master Crafter',
      description: 'Starts with +25 bonus Scrap and gains +15% Scrap from salvaging items.',
      maxHpMultiplier: 1.0,
      blockWindowBonusSec: 0,
      critChanceBonus: 0,
      perfectDodgeSpecialChargeBonusRatio: 0,
      startingScrapBonus: 25,
      salvageScrapMultiplier: 1.15,
    },
    ultimate: {
      name: 'Lightning Strike',
      description: 'Bolt that boosts damage taken (+25%) and slows enemy attack cadence.',
    },
  },
] as const;

export const HERO_CLASSES_BY_ID: Readonly<Record<HeroClassId, HeroClassDefinition>> = {
  vanguard: HERO_CLASSES[0],
  skirmisher: HERO_CLASSES[1],
  runesmith: HERO_CLASSES[2],
} as const;
