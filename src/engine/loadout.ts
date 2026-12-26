import { HERO_CLASSES_BY_ID } from '../data/classes';
import {
  canMoveItem,
  canPlaceItem,
  canSwapGridItem,
  getOrthogonallyAdjacentItems,
  moveItem,
  placeItem,
  removeItem,
  swapGridItems,
} from './grid';
import { scaleStats } from './items';
import { canMergeItems, getNextRarity, getRarityIndex } from './merge';
import { rotateShapeByDegrees } from './shapes';
import type {
  GridState,
  HeroClassId,
  ItemInstance,
  PlacedItem,
  PlayerCombatStats,
  PlayerStatusProfile,
  Rarity,
  Rotation,
  SetBonusInfo,
  SynergyLink,
  WeaponVisualArchetype,
} from './types';

export const BASE_PLAYER_ATTACK_DAMAGE = 10;
export const BASE_PLAYER_MAX_HP = 100;
export const BASE_PLAYER_CRIT_CHANCE = 0.05;
export const MAX_PLAYER_CRIT_CHANCE = 0.75;
export const BASE_DEFEND_WINDOW_SEC = 0.38;

/** Strict hard defensive timing caps (Slice 0.7). */
export const MAX_BLOCK_WINDOW_BONUS_SEC = 0.15;
export const MAX_DODGE_WINDOW_BONUS_SEC = 0.05;

export const BASE_PUNISH_DAMAGE_MULTIPLIER = 1.5;
export const MAX_PUNISH_DAMAGE_BONUS = 0.6;

export const BASE_ATTACK_COOLDOWN_SEC = 0.35;
export const WARHAMMER_ATTACK_COOLDOWN_SEC = 0.46;
export const BUCKLE_PUNISH_BONUS = 0.15;
export const MIN_ATTACK_COOLDOWN_SEC = 0.2;
export const MAX_ARMOR_MITIGATION_RATIO = 0.6;
export const ARMOR_HP_PER_POINT = 2;

/** Weapon stacking weights: 100% primary, 25% first off-hand, 10% 3rd+ weapons. */
export const FIRST_OFFHAND_WEAPON_WEIGHT = 0.25;
export const EXTRA_OFFHAND_WEAPON_WEIGHT = 0.1;

export const FLAME_RELIC_WEAPON_DMG_RATIO = 0.1;
export const FROST_RELIC_PUNISH_PER_NEIGHBOR = 0.15;
export const STORM_RELIC_CRIT_PER_WEAPON = 0.06;
export const ARMOR_SYNERGY_BONUS_RATIO = 0.15;
export const BLOOD_RELIC_WEAPON_DMG_RATIO = 0.12;
export const MAX_SYNERGY_WEAPON_DMG_PCT = 0.8;
export const MAX_SYNERGY_ARMOR_HP_PCT = 0.75;

export const MAX_STATUS_PROC_CHANCE = 0.85;
export const BASE_BURN_TICK_INTERVAL_SEC = 0.5;
export const BASE_BURN_TICK_DAMAGE = 3;
export const BASE_BLEED_DAMAGE_PER_STACK = 6;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function toWeaponVisualArchetype(archetype: string): WeaponVisualArchetype {
  if (
    archetype === 'sword' ||
    archetype === 'axe' ||
    archetype === 'dagger' ||
    archetype === 'warhammer'
  ) {
    return archetype;
  }
  return 'sword';
}

function selectPrimaryWeapon(weapons: PlacedItem[]): PlacedItem | null {
  if (weapons.length === 0) return null;

  let best = weapons[0];
  let bestRarityIdx = getRarityIndex(best.rarity);
  let bestDamage = best.stats.damage ?? 0;

  for (let i = 1; i < weapons.length; i++) {
    const candidate = weapons[i];
    const rarityIdx = getRarityIndex(candidate.rarity);
    const damage = candidate.stats.damage ?? 0;

    if (
      rarityIdx > bestRarityIdx ||
      (rarityIdx === bestRarityIdx && damage > bestDamage)
    ) {
      best = candidate;
      bestRarityIdx = rarityIdx;
      bestDamage = damage;
    }
  }

  return best;
}

/**
 * Diminishing return multiplier for 1x1 relics beyond 2 copies:
 * - Copies 1-2: 100%
 * - Copies 3-4: 50%
 * - Copies 5+:  25%
 */
function getOneByOneRelicEfficiency(copyIndex: number): number {
  if (copyIndex < 2) return 1.0;
  if (copyIndex < 4) return 0.5;
  return 0.25;
}

/**
 * Pure aggregator converting placed items in a 7x7 `GridState` into
 * derived `PlayerCombatStats`, including orthogonal adjacency synergies,
 * 1x1 diminishing returns, tiered weapon stacking, and hard defensive caps.
 */
export function computePlayerLoadout(
  grid: GridState,
  classId?: HeroClassId,
): PlayerCombatStats {
  const classPassive = classId ? HERO_CLASSES_BY_ID[classId]?.passive ?? null : null;
  const items = Object.values(grid.items).sort((a, b) =>
    a.instanceId.localeCompare(b.instanceId),
  );

  // Assign deterministic copy index for 1x1 relics (best rarity/damage copies keep full efficiency)
  const oneByOneRelics = items
    .filter((item) => item.category === 'relic' && item.shape.length === 1)
    .sort((a, b) => {
      const rDiff = getRarityIndex(b.rarity) - getRarityIndex(a.rarity);
      if (rDiff !== 0) return rDiff;
      const dDiff = (b.stats.damage ?? 0) - (a.stats.damage ?? 0);
      if (dDiff !== 0) return dDiff;
      return a.instanceId.localeCompare(b.instanceId);
    });

  const relicEfficiencyById = new Map<string, number>();
  oneByOneRelics.forEach((relic, index) => {
    relicEfficiencyById.set(relic.instanceId, getOneByOneRelicEfficiency(index));
  });

  const weapons: PlacedItem[] = [];
  let bonusDamage = 0;
  let itemMaxHp = 0;
  let totalArmor = 0;
  let critChance = BASE_PLAYER_CRIT_CHANCE;
  let blockWindowBonusSec = 0;
  let dodgeWindowBonusSec = 0;
  let punishDamageBonus = 0;
  let maxAttackSpeed = 1.0;

  let burnChance = 0;
  let burnTickDamage = 0;
  let chillChance = 0;
  let bleedChance = 0;
  let bleedDamagePerStack = 0;
  let shockChance = 0;

  for (const item of items) {
    const efficiency =
      item.category === 'relic' && item.shape.length === 1
        ? (relicEfficiencyById.get(item.instanceId) ?? 1.0)
        : 1.0;
    const rarityTier = Math.max(0, getRarityIndex(item.rarity));

    if (item.category === 'weapon') {
      weapons.push(item);
    } else if (item.category === 'armor') {
      // Duelist Buckler grants +15% Punish damage
      if (item.archetype === 'buckler') {
        punishDamageBonus += BUCKLE_PUNISH_BONUS;
      }
    } else if (item.category === 'relic') {
      bonusDamage += (item.stats.damage ?? 0) * efficiency;

      // Elemental & polyomino relic status identities
      switch (item.archetype) {
        case 'flame_relic':
          burnChance += 0.38 * efficiency;
          burnTickDamage = Math.max(burnTickDamage, BASE_BURN_TICK_DAMAGE + rarityTier);
          break;
        case 'frost_relic':
          chillChance += 0.42 + rarityTier * 0.05;
          break;
        case 'blood_relic':
          bleedChance += 0.75 + rarityTier * 0.08;
          bleedDamagePerStack = Math.max(
            bleedDamagePerStack,
            BASE_BLEED_DAMAGE_PER_STACK + rarityTier * 2,
          );
          break;
        case 'storm_relic':
          shockChance += 0.42 + rarityTier * 0.05;
          break;
        case 'chrono_prism':
          chillChance += 0.28 + rarityTier * 0.04;
          shockChance += 0.28 + rarityTier * 0.04;
          break;
      }
    }

    itemMaxHp += (item.stats.maxHp ?? 0) * efficiency;
    totalArmor += (item.stats.armor ?? 0) * efficiency;
    critChance += (item.stats.critChance ?? 0) * efficiency;
    blockWindowBonusSec += (item.stats.blockWindow ?? 0) * efficiency;
    dodgeWindowBonusSec += (item.stats.dodgeWindow ?? 0) * efficiency;

    if (item.stats.attackSpeed !== undefined && item.stats.attackSpeed > maxAttackSpeed) {
      maxAttackSpeed = item.stats.attackSpeed;
    }

    for (const affix of item.bonusAffixes) {
      switch (affix.type) {
        case 'critChance':
          critChance += affix.value;
          break;
        case 'bonusDamage':
          bonusDamage += affix.value;
          break;
        case 'blockWindow':
          blockWindowBonusSec += affix.value;
          break;
        case 'dodgeWindow':
          dodgeWindowBonusSec += affix.value;
          break;
        case 'burnChance':
          burnChance += affix.value;
          burnTickDamage = Math.max(burnTickDamage, BASE_BURN_TICK_DAMAGE);
          break;
        case 'chillChance':
          chillChance += affix.value;
          break;
        case 'bleedChance':
          bleedChance += affix.value;
          bleedDamagePerStack = Math.max(bleedDamagePerStack, BASE_BLEED_DAMAGE_PER_STACK);
          break;
        case 'shockChance':
          shockChance += affix.value;
          break;
      }
    }
  }

  // Tiered weapon stacking: 100% primary, 25% first off-hand, 10% 3rd+
  const primaryWeapon = selectPrimaryWeapon(weapons);
  let weaponDamageBonus = 0;

  if (weapons.length > 0) {
    const sortedDamages = weapons
      .map((w) => w.stats.damage ?? 0)
      .sort((a, b) => b - a);

    const primaryDamage = sortedDamages[0];
    let offhandDamage = 0;
    for (let i = 1; i < sortedDamages.length; i++) {
      const weight = i === 1 ? FIRST_OFFHAND_WEAPON_WEIGHT : EXTRA_OFFHAND_WEAPON_WEIGHT;
      offhandDamage += Math.floor(sortedDamages[i] * weight);
    }
    weaponDamageBonus = Math.round(primaryDamage + offhandDamage);
  }

  const attackDamage = BASE_PLAYER_ATTACK_DAMAGE + weaponDamageBonus;

  // Evaluate orthogonal adjacency synergies for all placed relics
  const activeSynergies: SynergyLink[] = [];
  let synergyWeaponDamagePct = 0;
  let synergyArmorHpPct = 0;

  for (const item of items) {
    if (item.category !== 'relic') continue;

    const efficiency = relicEfficiencyById.get(item.instanceId) ?? 1.0;
    const neighbors = getOrthogonallyAdjacentItems(grid, item.instanceId);
    if (neighbors.length === 0) continue;

    switch (item.archetype) {
      case 'flame_relic': {
        // 1x1 gap filler activator: +10% weapon bonus damage if adjacent to any Weapon
        const adjacentWeapons = neighbors.filter((n) => n.category === 'weapon');
        if (adjacentWeapons.length > 0) {
          synergyWeaponDamagePct += FLAME_RELIC_WEAPON_DMG_RATIO * efficiency;
          const pctLabel = Math.round(FLAME_RELIC_WEAPON_DMG_RATIO * efficiency * 100);
          for (const weapon of adjacentWeapons) {
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: weapon.instanceId,
              label: `+${pctLabel}% Weapon DMG`,
            });
          }
        }
        break;
      }

      case 'frost_relic': {
        // L-shape Frost Hook: +0.15x Punish Multiplier per adjacent Weapon or Armor
        for (const neighbor of neighbors) {
          if (neighbor.category === 'weapon' || neighbor.category === 'armor') {
            punishDamageBonus += FROST_RELIC_PUNISH_PER_NEIGHBOR;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+0.15x Punish DMG',
            });
          }
        }
        break;
      }

      case 'storm_relic': {
        // T-shape Storm Sigil: +6% Crit Chance per adjacent Weapon
        for (const neighbor of neighbors) {
          if (neighbor.category === 'weapon') {
            critChance += STORM_RELIC_CRIT_PER_WEAPON;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+6% Crit Chance',
            });
          }
        }
        break;
      }

      case 'bastion_relic': {
        // L-shape Bastion Idol: +15% Armor & Max HP per adjacent Armor piece
        for (const neighbor of neighbors) {
          if (neighbor.category === 'armor') {
            synergyArmorHpPct += ARMOR_SYNERGY_BONUS_RATIO;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+15% Armor & HP',
            });
          }
        }
        break;
      }

      case 'blood_relic': {
        // Hook-shape Reaper Hook: +12% Weapon DMG per adjacent Weapon, +15% Armor & HP per adjacent Armor
        for (const neighbor of neighbors) {
          if (neighbor.category === 'weapon') {
            synergyWeaponDamagePct += BLOOD_RELIC_WEAPON_DMG_RATIO;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+12% Weapon DMG',
            });
          } else if (neighbor.category === 'armor') {
            synergyArmorHpPct += ARMOR_SYNERGY_BONUS_RATIO;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+15% Armor & HP',
            });
          }
        }
        break;
      }

      case 'chrono_prism': {
        // Z-shape Chrono Prism: +0.15x Punish DMG & +4% Crit per adjacent Weapon or Armor
        for (const neighbor of neighbors) {
          if (neighbor.category === 'weapon' || neighbor.category === 'armor') {
            punishDamageBonus += FROST_RELIC_PUNISH_PER_NEIGHBOR;
            critChance += 0.04;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+0.15x Punish & +4% Crit',
            });
          }
        }
        break;
      }

      case 'titan_core': {
        // 2x2 Titan Core: +12% Weapon DMG per adjacent Weapon, +15% Armor & HP per adjacent Armor
        for (const neighbor of neighbors) {
          if (neighbor.category === 'weapon') {
            synergyWeaponDamagePct += BLOOD_RELIC_WEAPON_DMG_RATIO;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+12% Weapon DMG',
            });
          } else if (neighbor.category === 'armor') {
            synergyArmorHpPct += ARMOR_SYNERGY_BONUS_RATIO;
            activeSynergies.push({
              sourceId: item.instanceId,
              targetId: neighbor.instanceId,
              label: '+15% Armor & HP',
            });
          }
        }
        break;
      }
    }
  }

  // Evaluate 2-Piece Archetype Set Bonuses (Slice 1.8)
  const activeSetBonuses: SetBonusInfo[] = [];
  let burnTickIntervalSec = BASE_BURN_TICK_INTERVAL_SEC;
  let setMaxHpMultiplier = 1.0;

  const flameCount = items.filter((i) => i.archetype === 'flame_relic').length;
  const frostCount = items.filter(
    (i) => i.archetype === 'frost_relic' || i.archetype === 'chrono_prism',
  ).length;
  const stormCount = items.filter(
    (i) => i.archetype === 'storm_relic' || i.archetype === 'chrono_prism',
  ).length;
  const bloodCount = items.filter((i) => i.archetype === 'blood_relic').length;
  const bastionCount = items.filter(
    (i) =>
      i.category === 'armor' ||
      i.archetype === 'bastion_relic' ||
      i.archetype === 'titan_core',
  ).length;
  const vanguardCount = weapons.length;

  if (flameCount >= 2) {
    burnTickIntervalSec = round3(BASE_BURN_TICK_INTERVAL_SEC * 0.8);
    activeSetBonuses.push({
      id: 'set_flame_2',
      name: '2× Flame',
      family: 'flame',
      count: flameCount,
      description: 'Burn ticks 20% faster (0.40s)',
    });
  }

  if (frostCount >= 2) {
    punishDamageBonus += 0.15;
    activeSetBonuses.push({
      id: 'set_frost_2',
      name: '2× Frost',
      family: 'frost',
      count: frostCount,
      description: '+0.15x Punish Multiplier',
    });
  }

  if (stormCount >= 2) {
    critChance += 0.08;
    shockChance += 0.1;
    activeSetBonuses.push({
      id: 'set_storm_2',
      name: '2× Storm',
      family: 'storm',
      count: stormCount,
      description: '+8% Crit & +10% Shock',
    });
  }

  if (bloodCount >= 2) {
    bleedDamagePerStack = Math.max(BASE_BLEED_DAMAGE_PER_STACK, bleedDamagePerStack) + 3;
    critChance += 0.06;
    activeSetBonuses.push({
      id: 'set_blood_2',
      name: '2× Blood',
      family: 'blood',
      count: bloodCount,
      description: '+3 Bleed DMG & +6% Crit',
    });
  }

  if (bastionCount >= 2) {
    setMaxHpMultiplier = 1.1;
    activeSetBonuses.push({
      id: 'set_bastion_2',
      name: '2× Bastion',
      family: 'bastion',
      count: bastionCount,
      description: '+10% Max HP',
    });
  }

  if (vanguardCount >= 2) {
    synergyWeaponDamagePct += 0.08;
    activeSetBonuses.push({
      id: 'set_vanguard_2',
      name: '2× Vanguard',
      family: 'vanguard',
      count: vanguardCount,
      description: '+8% Weapon ATK',
    });
  }

  // Apply capped weapon synergy percentage bonus (scales off weaponDamageBonus when weapons are equipped)
  const clampedWeaponSynergyPct = Math.min(MAX_SYNERGY_WEAPON_DMG_PCT, synergyWeaponDamagePct);
  if (clampedWeaponSynergyPct > 0 && weaponDamageBonus > 0) {
    bonusDamage += weaponDamageBonus * clampedWeaponSynergyPct;
  }

  // Apply capped armor & HP synergy percentage bonus
  const clampedArmorSynergyPct = Math.min(MAX_SYNERGY_ARMOR_HP_PCT, synergyArmorHpPct);
  const effectiveArmor = Math.round(totalArmor * (1 + clampedArmorSynergyPct));
  const effectiveItemMaxHp = Math.round(itemMaxHp * (1 + clampedArmorSynergyPct));

  const roundedBonusDamage = Math.round(bonusDamage);
  const totalAttackDamage = attackDamage + roundedBonusDamage;

  const baseMaxHp = BASE_PLAYER_MAX_HP + effectiveItemMaxHp + effectiveArmor * ARMOR_HP_PER_POINT;
  const classHpMult = classPassive ? classPassive.maxHpMultiplier : 1.0;
  const maxHp = Math.round(baseMaxHp * setMaxHpMultiplier * classHpMult);
  const armorMitigation =
    effectiveArmor > 0
      ? round3(Math.min(MAX_ARMOR_MITIGATION_RATIO, effectiveArmor / (effectiveArmor + 60)))
      : 0;

  const classCritBonus = classPassive ? classPassive.critChanceBonus : 0;
  const classBlockBonus = classPassive ? classPassive.blockWindowBonusSec : 0;
  const clampedCritChance = round3(
    Math.min(MAX_PLAYER_CRIT_CHANCE, Math.max(0, critChance + classCritBonus)),
  );
  const clampedBlockBonus = round3(
    Math.min(MAX_BLOCK_WINDOW_BONUS_SEC, Math.max(0, blockWindowBonusSec + classBlockBonus)),
  );
  const clampedDodgeBonus = round3(
    Math.min(MAX_DODGE_WINDOW_BONUS_SEC, Math.max(0, dodgeWindowBonusSec)),
  );
  const clampedPunishBonus = round3(
    Math.min(MAX_PUNISH_DAMAGE_BONUS, Math.max(0, punishDamageBonus)),
  );
  const punishDamageMultiplier = round3(BASE_PUNISH_DAMAGE_MULTIPLIER + clampedPunishBonus);
  const defendWindowSec = round3(BASE_DEFEND_WINDOW_SEC + clampedBlockBonus);
  const perfectDodgeSpecialChargeBonusRatio = classPassive
    ? classPassive.perfectDodgeSpecialChargeBonusRatio
    : 0;

  const weaponArchetype: WeaponVisualArchetype = primaryWeapon
    ? toWeaponVisualArchetype(primaryWeapon.archetype)
    : 'unarmed';
  const weaponRarity: Rarity | null = primaryWeapon ? primaryWeapon.rarity : null;

  const baseCooldown =
    weaponArchetype === 'warhammer' ? WARHAMMER_ATTACK_COOLDOWN_SEC : BASE_ATTACK_COOLDOWN_SEC;
  const speedFactor = weaponArchetype === 'axe' ? 0.9 : weaponArchetype === 'dagger' ? 1.15 : 1.0;
  const effectiveSpeed = Math.max(0.75, Math.min(1.8, maxAttackSpeed * speedFactor));
  const attackCooldownSec = round3(
    Math.max(MIN_ATTACK_COOLDOWN_SEC, baseCooldown / effectiveSpeed),
  );

  const statusProfile: PlayerStatusProfile = {
    burnChance: round3(Math.min(MAX_STATUS_PROC_CHANCE, Math.max(0, burnChance))),
    burnTickDamage: burnChance > 0 ? Math.max(BASE_BURN_TICK_DAMAGE, burnTickDamage) : 0,
    burnTickIntervalSec,
    chillChance: round3(Math.min(MAX_STATUS_PROC_CHANCE, Math.max(0, chillChance))),
    bleedChance: round3(Math.min(1, Math.max(0, bleedChance))),
    bleedDamagePerStack:
      bleedChance > 0 ? Math.max(BASE_BLEED_DAMAGE_PER_STACK, bleedDamagePerStack) : 0,
    shockChance: round3(Math.min(MAX_STATUS_PROC_CHANCE, Math.max(0, shockChance))),
  };

  return {
    attackDamage,
    bonusDamage: roundedBonusDamage,
    totalAttackDamage,
    maxHp,
    totalArmor: effectiveArmor,
    armorMitigation,
    critChance: clampedCritChance,
    blockWindowBonusSec: clampedBlockBonus,
    dodgeWindowBonusSec: clampedDodgeBonus,
    punishDamageMultiplier,
    defendWindowSec,
    perfectDodgeSpecialChargeBonusRatio,
    heroClassId: classId,
    attackCooldownSec,
    weaponArchetype,
    weaponRarity,
    activeSynergies,
    activeSetBonuses,
    statusProfile,
  };
}

/**
 * Pure pre-drop synergy preview: computes all `SynergyLink`s involving `draggedItem`
 * that WOULD activate if dropped at `(targetRow, targetCol, rotation)` — supporting
 * tray placements, grid moves (ignoring self), and valid single-target swaps.
 */
export function previewPlacementSynergies(
  grid: GridState,
  draggedItem: ItemInstance,
  targetRow: number,
  targetCol: number,
  rotation: Rotation = 0,
): SynergyLink[] {
  let hypotheticalGrid: GridState;

  if (grid.items[draggedItem.instanceId]) {
    if (canMoveItem(grid, draggedItem.instanceId, targetRow, targetCol, rotation)) {
      hypotheticalGrid = moveItem(grid, draggedItem.instanceId, targetRow, targetCol, rotation);
    } else if (canSwapGridItem(grid, draggedItem.instanceId, targetRow, targetCol, rotation)) {
      hypotheticalGrid = swapGridItems(
        grid,
        draggedItem.instanceId,
        targetRow,
        targetCol,
        rotation,
      ).grid;
    } else {
      return [];
    }
  } else {
    const oriented = rotateShapeByDegrees(draggedItem.shape, rotation);
    if (!canPlaceItem(grid, oriented, targetRow, targetCol)) {
      return [];
    }
    hypotheticalGrid = placeItem(grid, draggedItem, targetRow, targetCol, rotation);
  }

  const derived = computePlayerLoadout(hypotheticalGrid);
  return derived.activeSynergies.filter(
    (link) =>
      link.sourceId === draggedItem.instanceId || link.targetId === draggedItem.instanceId,
  );
}

export type LoadoutPreviewAction =
  | {
      kind: 'place';
      item: ItemInstance;
      row: number;
      col: number;
      rotation: Rotation;
    }
  | {
      kind: 'swap';
      itemId: string;
      row: number;
      col: number;
      rotation: Rotation;
    }
  | {
      kind: 'merge';
      sourceItem: ItemInstance;
      targetId: string;
    };

export interface LoadoutStatDelta {
  before: PlayerCombatStats;
  after: PlayerCombatStats;
  attackDamage: number;
  maxHp: number;
  critChance: number;
  armorMitigation: number;
  totalArmor: number;
  punishDamageMultiplier: number;
  synergyCount: number;
}

/**
 * Pure, immutable stat-delta preview for a hovered placement, grid move, 1-for-1 swap,
 * or merge target. Never mutates `grid`; returns `null` when the candidate action is invalid.
 */
export function previewLoadoutDelta(
  grid: GridState,
  candidateAction: LoadoutPreviewAction,
  heroClassId?: HeroClassId,
): LoadoutStatDelta | null {
  let hypotheticalGrid: GridState | null = null;

  switch (candidateAction.kind) {
    case 'place': {
      const { item, row, col, rotation } = candidateAction;
      if (grid.items[item.instanceId]) {
        if (!canMoveItem(grid, item.instanceId, row, col, rotation)) {
          return null;
        }
        hypotheticalGrid = moveItem(grid, item.instanceId, row, col, rotation);
      } else {
        const oriented = rotateShapeByDegrees(item.shape, rotation);
        if (!canPlaceItem(grid, oriented, row, col)) {
          return null;
        }
        hypotheticalGrid = placeItem(grid, item, row, col, rotation);
      }
      break;
    }

    case 'swap': {
      const { itemId, row, col, rotation } = candidateAction;
      if (!canSwapGridItem(grid, itemId, row, col, rotation)) {
        return null;
      }
      hypotheticalGrid = swapGridItems(grid, itemId, row, col, rotation).grid;
      break;
    }

    case 'merge': {
      const { sourceItem, targetId } = candidateAction;
      const target = grid.items[targetId];
      if (!target || !canMergeItems(sourceItem, target)) {
        return null;
      }
      const nextRarity = getNextRarity(target.rarity);
      if (!nextRarity) {
        return null;
      }
      let stripped = removeItem(grid, targetId);
      if (stripped.items[sourceItem.instanceId]) {
        stripped = removeItem(stripped, sourceItem.instanceId);
      }
      const previewMergedItem: ItemInstance = {
        instanceId: `${target.instanceId}_preview_${nextRarity}`,
        definitionId: target.definitionId,
        name: target.name,
        category: target.category,
        archetype: target.archetype,
        rarity: nextRarity,
        shape: target.shape,
        baseStats: { ...target.baseStats },
        stats: scaleStats(target.baseStats, nextRarity),
        bonusAffixes: target.bonusAffixes.map((affix) => ({ ...affix })),
      };
      hypotheticalGrid = placeItem(
        stripped,
        previewMergedItem,
        target.row,
        target.col,
        target.rotation,
      );
      break;
    }
  }

  if (!hypotheticalGrid) return null;

  const before = computePlayerLoadout(grid, heroClassId);
  const after = computePlayerLoadout(hypotheticalGrid, heroClassId);

  return {
    before,
    after,
    attackDamage: after.totalAttackDamage - before.totalAttackDamage,
    maxHp: after.maxHp - before.maxHp,
    critChance: round3(after.critChance - before.critChance),
    armorMitigation: round3(after.armorMitigation - before.armorMitigation),
    totalArmor: after.totalArmor - before.totalArmor,
    punishDamageMultiplier: round3(after.punishDamageMultiplier - before.punishDamageMultiplier),
    synergyCount: after.activeSynergies.length - before.activeSynergies.length,
  };
}
