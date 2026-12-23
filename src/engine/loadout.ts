import { getRarityIndex } from './merge';
import type {
  GridState,
  PlacedItem,
  PlayerCombatStats,
  Rarity,
  WeaponVisualArchetype,
} from './types';

export const BASE_PLAYER_ATTACK_DAMAGE = 10;
export const BASE_PLAYER_MAX_HP = 100;
export const BASE_PLAYER_CRIT_CHANCE = 0.05;
export const MAX_PLAYER_CRIT_CHANCE = 0.75;
export const BASE_DEFEND_WINDOW_SEC = 0.38;
export const MAX_BLOCK_WINDOW_BONUS_SEC = 0.6;
export const BASE_ATTACK_COOLDOWN_SEC = 0.35;
export const MIN_ATTACK_COOLDOWN_SEC = 0.2;
export const MAX_ARMOR_MITIGATION_RATIO = 0.6;
export const ARMOR_HP_PER_POINT = 2;
export const OFFHAND_WEAPON_WEIGHT = 0.2;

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
 * Pure aggregator converting the placed items in a 7x7 `GridState` into
 * derived `PlayerCombatStats`.
 *
 * Weapon damage uses primary weapon (100%) + off-hand weapons (20% synergy)
 * above a bare-handed baseline (`10`), ensuring both adding gear and merging
 * two matching weapons on the grid always produce an immediate stat upgrade.
 */
export function computePlayerLoadout(grid: GridState): PlayerCombatStats {
  const items = Object.values(grid.items);

  const weapons: PlacedItem[] = [];
  let bonusDamage = 0;
  let itemMaxHp = 0;
  let totalArmor = 0;
  let critChance = BASE_PLAYER_CRIT_CHANCE;
  let blockWindowBonusSec = 0;
  let maxAttackSpeed = 1.0;

  for (const item of items) {
    if (item.category === 'weapon') {
      weapons.push(item);
    } else if (item.category === 'relic') {
      bonusDamage += item.stats.damage ?? 0;
    }

    itemMaxHp += item.stats.maxHp ?? 0;
    totalArmor += item.stats.armor ?? 0;
    critChance += item.stats.critChance ?? 0;
    blockWindowBonusSec += item.stats.blockWindow ?? 0;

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
      }
    }
  }

  const primaryWeapon = selectPrimaryWeapon(weapons);
  let weaponDamageBonus = 0;

  if (weapons.length > 0) {
    const sortedDamages = weapons
      .map((w) => w.stats.damage ?? 0)
      .sort((a, b) => b - a);

    const primaryDamage = sortedDamages[0];
    let offhandDamage = 0;
    for (let i = 1; i < sortedDamages.length; i++) {
      offhandDamage += sortedDamages[i] * OFFHAND_WEAPON_WEIGHT;
    }
    weaponDamageBonus = Math.round(primaryDamage + offhandDamage);
  }

  const attackDamage = BASE_PLAYER_ATTACK_DAMAGE + weaponDamageBonus;
  const roundedBonusDamage = Math.round(bonusDamage);
  const totalAttackDamage = attackDamage + roundedBonusDamage;

  const maxHp = BASE_PLAYER_MAX_HP + itemMaxHp + totalArmor * ARMOR_HP_PER_POINT;
  const armorMitigation =
    totalArmor > 0
      ? round3(Math.min(MAX_ARMOR_MITIGATION_RATIO, totalArmor / (totalArmor + 60)))
      : 0;

  const clampedCritChance = round3(Math.min(MAX_PLAYER_CRIT_CHANCE, Math.max(0, critChance)));
  const clampedBlockBonus = round3(
    Math.min(MAX_BLOCK_WINDOW_BONUS_SEC, Math.max(0, blockWindowBonusSec)),
  );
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
    totalArmor,
    armorMitigation,
    critChance: clampedCritChance,
    blockWindowBonusSec: clampedBlockBonus,
    defendWindowSec,
    attackCooldownSec,
    weaponArchetype,
    weaponRarity,
  };
}
