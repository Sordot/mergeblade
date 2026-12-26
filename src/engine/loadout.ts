import { getOrthogonallyAdjacentItems } from './grid';
import { getRarityIndex } from './merge';
import type {
  GridState,
  PlacedItem,
  PlayerCombatStats,
  Rarity,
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

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function toWeaponVisualArchetype(archetype: string): WeaponVisualArchetype {
  if (archetype === 'sword' || archetype === 'axe' || archetype === 'dagger') {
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
export function computePlayerLoadout(grid: GridState): PlayerCombatStats {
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

  for (const item of items) {
    const efficiency =
      item.category === 'relic' && item.shape.length === 1
        ? (relicEfficiencyById.get(item.instanceId) ?? 1.0)
        : 1.0;

    if (item.category === 'weapon') {
      weapons.push(item);
    } else if (item.category === 'relic') {
      bonusDamage += (item.stats.damage ?? 0) * efficiency;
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
    }
  }

  // Apply weapon synergy percentage bonus (scales off weaponDamageBonus when weapons are equipped)
  if (synergyWeaponDamagePct > 0 && weaponDamageBonus > 0) {
    bonusDamage += weaponDamageBonus * synergyWeaponDamagePct;
  }

  // Apply armor & HP synergy percentage bonus
  const effectiveArmor = Math.round(totalArmor * (1 + synergyArmorHpPct));
  const effectiveItemMaxHp = Math.round(itemMaxHp * (1 + synergyArmorHpPct));

  const roundedBonusDamage = Math.round(bonusDamage);
  const totalAttackDamage = attackDamage + roundedBonusDamage;

  const maxHp = BASE_PLAYER_MAX_HP + effectiveItemMaxHp + effectiveArmor * ARMOR_HP_PER_POINT;
  const armorMitigation =
    effectiveArmor > 0
      ? round3(Math.min(MAX_ARMOR_MITIGATION_RATIO, effectiveArmor / (effectiveArmor + 60)))
      : 0;

  const clampedCritChance = round3(Math.min(MAX_PLAYER_CRIT_CHANCE, Math.max(0, critChance)));
  const clampedBlockBonus = round3(
    Math.min(MAX_BLOCK_WINDOW_BONUS_SEC, Math.max(0, blockWindowBonusSec)),
  );
  const clampedDodgeBonus = round3(
    Math.min(MAX_DODGE_WINDOW_BONUS_SEC, Math.max(0, dodgeWindowBonusSec)),
  );
  const clampedPunishBonus = round3(
    Math.min(MAX_PUNISH_DAMAGE_BONUS, Math.max(0, punishDamageBonus)),
  );
  const punishDamageMultiplier = round3(BASE_PUNISH_DAMAGE_MULTIPLIER + clampedPunishBonus);
  const defendWindowSec = round3(BASE_DEFEND_WINDOW_SEC + clampedBlockBonus);

  const weaponArchetype: WeaponVisualArchetype = primaryWeapon
    ? toWeaponVisualArchetype(primaryWeapon.archetype)
    : 'unarmed';
  const weaponRarity: Rarity | null = primaryWeapon ? primaryWeapon.rarity : null;

  const speedFactor = weaponArchetype === 'axe' ? 0.9 : weaponArchetype === 'dagger' ? 1.15 : 1.0;
  const effectiveSpeed = Math.max(0.75, Math.min(1.8, maxAttackSpeed * speedFactor));
  const attackCooldownSec = round3(
    Math.max(MIN_ATTACK_COOLDOWN_SEC, BASE_ATTACK_COOLDOWN_SEC / effectiveSpeed),
  );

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
    attackCooldownSec,
    weaponArchetype,
    weaponRarity,
    activeSynergies,
  };
}
