import { HERO_CLASSES_BY_ID } from '../data/classes';
import {
  canMoveItem,
  canPlaceItem,
  getSwapPlan,
  moveItem,
  placeItem,
  removeItem,
  swapGridItems,
} from './grid';
import { scaleStats } from './items';
import { canMergeItems, getNextRarity, getRarityIndex } from './merge';
import { getRotatedShapeCached } from './shapes';
import type {
  GridState,
  HeroClassId,
  ItemCategory,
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
export const BASE_DEFEND_WINDOW_SEC = 0.28;

/** Strict hard defensive timing caps (Slice 0.7). */
export const MAX_BLOCK_WINDOW_BONUS_SEC = 0.15;
export const MAX_DODGE_WINDOW_BONUS_SEC = 0.05;

export const BASE_PUNISH_DAMAGE_MULTIPLIER = 1.5;
export const MAX_PUNISH_DAMAGE_BONUS = 0.6;

export const BASE_ATTACK_COOLDOWN_SEC = 0.56;
export const BASE_ATTACK_COMMIT_SEC = 0.2;
export const WARHAMMER_ATTACK_COOLDOWN_SEC = 0.8;
export const BUCKLE_PUNISH_BONUS = 0.15;
export const MIN_ATTACK_COOLDOWN_SEC = 0.28;
export const MAX_ARMOR_MITIGATION_RATIO = 0.6;
export const ARMOR_HP_PER_POINT = 2;

export interface WeaponTempoProfile {
  attackCooldownSec: number;
  attackCommitSec: number;
  staggerSec: number;
  chargeGainMultiplier: number;
  speedLabel: string;
}

export const WEAPON_TEMPO_DEFAULTS: Readonly<Record<WeaponVisualArchetype, WeaponTempoProfile>> = {
  dagger: {
    attackCooldownSec: 0.42,
    attackCommitSec: 0.15,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Fast',
  },
  sword: {
    attackCooldownSec: 0.56,
    attackCommitSec: 0.2,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Balanced',
  },
  axe: {
    attackCooldownSec: 0.68,
    attackCommitSec: 0.24,
    staggerSec: 0.1,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Medium-Heavy',
  },
  warhammer: {
    attackCooldownSec: 0.8,
    attackCommitSec: 0.28,
    staggerSec: 0.18,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Heavy',
  },
  arcane_staff: {
    attackCooldownSec: 0.85,
    attackCommitSec: 0.29,
    staggerSec: 0.2,
    chargeGainMultiplier: 1.3,
    speedLabel: 'Heavy',
  },
  greatsword: {
    attackCooldownSec: 0.92,
    attackCommitSec: 0.32,
    staggerSec: 0.25,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Very Heavy',
  },
  unarmed: {
    attackCooldownSec: 0.56,
    attackCommitSec: 0.2,
    staggerSec: 0,
    chargeGainMultiplier: 1.0,
    speedLabel: 'Balanced',
  },
} as const;

export const ARCANE_STAFF_ELEMENTAL_BONUS = 0.05;
const ELEMENTAL_RELIC_ARCHETYPES = new Set([
  'flame_relic',
  'frost_relic',
  'storm_relic',
  'blood_relic',
  'chrono_prism',
]);

/** Weapon stacking weights: 100% primary, 25% first off-hand, 10% 3rd+ weapons. */
export const FIRST_OFFHAND_WEAPON_WEIGHT = 0.25;
export const EXTRA_OFFHAND_WEAPON_WEIGHT = 0.1;

export const FLAME_RELIC_WEAPON_DMG_RATIO = 0.09;
export const FROST_RELIC_PUNISH_PER_NEIGHBOR = 0.15;
export const STORM_RELIC_CRIT_PER_WEAPON = 0.06;
export const ARMOR_SYNERGY_BONUS_RATIO = 0.15;
export const BLOOD_RELIC_WEAPON_DMG_RATIO = 0.108;
export const VANGUARD_SET_WEAPON_DMG_RATIO = 0.072;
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
    archetype === 'warhammer' ||
    archetype === 'greatsword' ||
    archetype === 'arcane_staff'
  ) {
    return archetype;
  }
  return 'sword';
}

export function getWeaponTempoProfile(item: {
  archetype: string;
  attackCooldownSec?: number;
  attackCommitSec?: number;
  staggerSec?: number;
  chargeGainMultiplier?: number;
}): WeaponTempoProfile {
  const visual = toWeaponVisualArchetype(item.archetype);
  const fallback = WEAPON_TEMPO_DEFAULTS[visual];
  const attackCooldownSec = item.attackCooldownSec ?? fallback.attackCooldownSec;
  const speedLabel =
    attackCooldownSec <= 0.45
      ? 'Fast'
      : attackCooldownSec <= 0.6
        ? 'Balanced'
        : attackCooldownSec <= 0.72
          ? 'Medium-Heavy'
          : attackCooldownSec <= 0.86
            ? 'Heavy'
            : 'Very Heavy';
  return {
    attackCooldownSec,
    attackCommitSec: item.attackCommitSec ?? fallback.attackCommitSec,
    staggerSec: item.staggerSec ?? fallback.staggerSec,
    chargeGainMultiplier: item.chargeGainMultiplier ?? fallback.chargeGainMultiplier,
    speedLabel,
  };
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

const SCRATCH_GRID_DIM = 7;
const SCRATCH_CELL_CAP = SCRATCH_GRID_DIM * SCRATCH_GRID_DIM;
const scratchAdjMatrix = new Uint8Array(SCRATCH_CELL_CAP * SCRATCH_CELL_CAP);
const scratchEfficiencies = new Float64Array(SCRATCH_CELL_CAP);

function compareInstanceId(a: { instanceId: string }, b: { instanceId: string }): number {
  return a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0;
}

function findItemIndex(sortedItems: readonly PlacedItem[], id: string): number {
  // Binary search on sorted `instanceId`s: O(log n) with zero hash-map allocations
  let lo = 0;
  let hi = sortedItems.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const midId = sortedItems[mid].instanceId;
    if (midId === id) return mid;
    if (midId < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Builds a symmetric `n*n` orthogonal adjacency matrix in a single O(cells) pass
 * over `grid.cells`, only resolving item indices on actual inter-item boundary edges
 * via O(log n) binary search (zero Map/Object/TypedArray allocations on `<= 7x7` grids).
 */
function buildAdjacencyMatrix(
  grid: GridState,
  sortedItems: readonly PlacedItem[],
): Uint8Array {
  const n = sortedItems.length;
  const adjLen = n * n;
  const adj = adjLen <= scratchAdjMatrix.length ? scratchAdjMatrix : new Uint8Array(adjLen);
  adj.fill(0, 0, adjLen);
  if (n <= 1) return adj;

  const size = grid.size;
  const cells = grid.cells;

  for (let r = 0; r < size; r++) {
    const row = cells[r];
    const nextRow = r + 1 < size ? cells[r + 1] : null;
    for (let c = 0; c < size; c++) {
      const idA = row[c];
      if (idA === null) continue;

      let idxA = -2;

      if (c + 1 < size) {
        const idRight = row[c + 1];
        if (idRight !== null && idRight !== idA) {
          idxA = findItemIndex(sortedItems, idA);
          const idxB = findItemIndex(sortedItems, idRight);
          if (idxA >= 0 && idxB >= 0) {
            adj[idxA * n + idxB] = 1;
            adj[idxB * n + idxA] = 1;
          }
        }
      }

      if (nextRow !== null) {
        const idDown = nextRow[c];
        if (idDown !== null && idDown !== idA) {
          if (idxA === -2) idxA = findItemIndex(sortedItems, idA);
          const idxB = findItemIndex(sortedItems, idDown);
          if (idxA >= 0 && idxB >= 0) {
            adj[idxA * n + idxB] = 1;
            adj[idxB * n + idxA] = 1;
          }
        }
      }
    }
  }

  return adj;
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
  const items = Object.values(grid.items);
  const itemCount = items.length;
  if (itemCount > 1) {
    items.sort(compareInstanceId);
  }

  // Assign deterministic copy index for 1x1 relics (best rarity/damage copies keep full efficiency)
  const oneByOneIndices: number[] = [];
  for (let i = 0; i < itemCount; i++) {
    const item = items[i];
    if (item.category === 'relic' && item.shape.length === 1) {
      oneByOneIndices.push(i);
    }
  }
  const efficiencies =
    itemCount <= scratchEfficiencies.length ? scratchEfficiencies : new Float64Array(itemCount);
  efficiencies.fill(1.0, 0, itemCount);
  if (oneByOneIndices.length > 2) {
    oneByOneIndices.sort((ia, ib) => {
      const a = items[ia];
      const b = items[ib];
      const rDiff = getRarityIndex(b.rarity) - getRarityIndex(a.rarity);
      if (rDiff !== 0) return rDiff;
      const dDiff = (b.stats.damage ?? 0) - (a.stats.damage ?? 0);
      if (dDiff !== 0) return dDiff;
      return ia - ib;
    });
    for (let k = 0; k < oneByOneIndices.length; k++) {
      efficiencies[oneByOneIndices[k]] = getOneByOneRelicEfficiency(k);
    }
  }

  const weapons: PlacedItem[] = [];
  const weaponIndices: number[] = [];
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

  let flameCount = 0;
  let frostCount = 0;
  let stormCount = 0;
  let bloodCount = 0;
  let bastionCount = 0;
  let hasRelicOrArcaneStaff = false;

  for (let i = 0; i < itemCount; i++) {
    const item = items[i];
    const efficiency = efficiencies[i];
    const rarityTier = Math.max(0, getRarityIndex(item.rarity));

    if (item.category === 'weapon') {
      weapons.push(item);
      weaponIndices.push(i);
      if (item.archetype === 'arcane_staff') {
        hasRelicOrArcaneStaff = true;
      }
    } else if (item.category === 'armor') {
      bastionCount += 1;
      if (item.archetype === 'buckler') {
        punishDamageBonus += BUCKLE_PUNISH_BONUS;
      }
    } else if (item.category === 'relic') {
      hasRelicOrArcaneStaff = true;
      bonusDamage += (item.stats.damage ?? 0) * efficiency;

      switch (item.archetype) {
        case 'flame_relic':
          flameCount += 1;
          burnChance += 0.38 * efficiency;
          burnTickDamage = Math.max(burnTickDamage, BASE_BURN_TICK_DAMAGE + rarityTier);
          break;
        case 'frost_relic':
          frostCount += 1;
          chillChance += 0.42 + rarityTier * 0.05;
          break;
        case 'blood_relic':
          bloodCount += 1;
          bleedChance += 0.75 + rarityTier * 0.08;
          bleedDamagePerStack = Math.max(
            bleedDamagePerStack,
            BASE_BLEED_DAMAGE_PER_STACK + rarityTier * 2,
          );
          break;
        case 'storm_relic':
          stormCount += 1;
          shockChance += 0.42 + rarityTier * 0.05;
          break;
        case 'chrono_prism':
          frostCount += 1;
          stormCount += 1;
          chillChance += 0.28 + rarityTier * 0.04;
          shockChance += 0.28 + rarityTier * 0.04;
          break;
        case 'bastion_relic':
        case 'titan_core':
          bastionCount += 1;
          break;
      }
    }

    itemMaxHp += (item.stats.maxHp ?? 0) * efficiency;
    totalArmor += (item.stats.armor ?? 0) * efficiency;
    critChance += (item.stats.critChance ?? 0) * efficiency;
    blockWindowBonusSec += (item.stats.blockWindow ?? 0) * efficiency;
    // Fold any legacy dodgeWindow stats into unified Perfect Defend timing
    blockWindowBonusSec += (item.stats.dodgeWindow ?? 0) * efficiency;

    if (item.stats.attackSpeed !== undefined && item.stats.attackSpeed > maxAttackSpeed) {
      maxAttackSpeed = item.stats.attackSpeed;
    }

    const affixes = item.bonusAffixes;
    for (let a = 0; a < affixes.length; a++) {
      const affix = affixes[a];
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
          blockWindowBonusSec += affix.value;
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

  if (weapons.length === 1) {
    weaponDamageBonus = Math.round(weapons[0].stats.damage ?? 0);
  } else if (weapons.length > 1) {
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

  // Evaluate orthogonal adjacency synergies using single-pass flat adjacency matrix
  const activeSynergies: SynergyLink[] = [];
  let synergyWeaponDamagePct = 0;
  let synergyArmorHpPct = 0;

  if (hasRelicOrArcaneStaff && itemCount > 1) {
    const adj = buildAdjacencyMatrix(grid, items);

    for (let i = 0; i < itemCount; i++) {
      const item = items[i];
      if (item.category !== 'relic') continue;

      const efficiency = efficiencies[i];
      const rowOff = i * itemCount;

      switch (item.archetype) {
        case 'flame_relic': {
          let anyWeapon = false;
          const pctLabel = Math.round(FLAME_RELIC_WEAPON_DMG_RATIO * efficiency * 1000) / 10;
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
            if (neighbor.category === 'weapon') {
              anyWeapon = true;
              activeSynergies.push({
                sourceId: item.instanceId,
                targetId: neighbor.instanceId,
                label: `+${pctLabel}% Weapon DMG`,
              });
            }
          }
          if (anyWeapon) {
            synergyWeaponDamagePct += FLAME_RELIC_WEAPON_DMG_RATIO * efficiency;
          }
          break;
        }

        case 'frost_relic': {
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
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
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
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
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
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
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
            if (neighbor.category === 'weapon') {
              synergyWeaponDamagePct += BLOOD_RELIC_WEAPON_DMG_RATIO;
              activeSynergies.push({
                sourceId: item.instanceId,
                targetId: neighbor.instanceId,
                label: '+10.8% Weapon DMG',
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
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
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
          for (let j = 0; j < itemCount; j++) {
            if (!adj[rowOff + j]) continue;
            const neighbor = items[j];
            if (neighbor.category === 'weapon') {
              synergyWeaponDamagePct += BLOOD_RELIC_WEAPON_DMG_RATIO;
              activeSynergies.push({
                sourceId: item.instanceId,
                targetId: neighbor.instanceId,
                label: '+10.8% Weapon DMG',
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

    // Runic Staff weapon-side elemental adjacency synergy
    for (let wi = 0; wi < weaponIndices.length; wi++) {
      const i = weaponIndices[wi];
      const weapon = items[i];
      if (weapon.archetype !== 'arcane_staff') continue;
      const rowOff = i * itemCount;
      for (let j = 0; j < itemCount; j++) {
        if (!adj[rowOff + j]) continue;
        const neighbor = items[j];
        if (neighbor.category !== 'relic' || !ELEMENTAL_RELIC_ARCHETYPES.has(neighbor.archetype)) {
          continue;
        }
        switch (neighbor.archetype) {
          case 'flame_relic':
            burnChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            break;
          case 'frost_relic':
            chillChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            break;
          case 'storm_relic':
            shockChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            break;
          case 'blood_relic':
            bleedChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            break;
          case 'chrono_prism':
            chillChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            shockChance += ARCANE_STAFF_ELEMENTAL_BONUS;
            break;
        }
        activeSynergies.push({
          sourceId: weapon.instanceId,
          targetId: neighbor.instanceId,
          label: '+5% Elemental Trigger',
        });
      }
    }
  }

  // Evaluate 2-Piece Archetype Set Bonuses (Slice 1.8)
  const activeSetBonuses: SetBonusInfo[] = [];
  let burnTickIntervalSec = BASE_BURN_TICK_INTERVAL_SEC;
  let setMaxHpMultiplier = 1.0;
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
    synergyWeaponDamagePct += VANGUARD_SET_WEAPON_DMG_RATIO;
    activeSetBonuses.push({
      id: 'set_vanguard_2',
      name: '2× Vanguard',
      family: 'vanguard',
      count: vanguardCount,
      description: '+7.2% Weapon ATK',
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

  const tempo = primaryWeapon
    ? getWeaponTempoProfile(primaryWeapon)
    : WEAPON_TEMPO_DEFAULTS.unarmed;
  const relicAttackSpeed = Math.max(0.75, Math.min(1.8, maxAttackSpeed));
  const attackCooldownSec = round3(
    Math.max(MIN_ATTACK_COOLDOWN_SEC, tempo.attackCooldownSec / relicAttackSpeed),
  );
  const attackCommitSec = round3(
    Math.min(attackCooldownSec, tempo.attackCommitSec),
  );
  const staggerSec = round3(Math.max(0, tempo.staggerSec));
  const chargeGainMultiplier = round3(Math.max(0.5, tempo.chargeGainMultiplier));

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
    attackCommitSec,
    staggerSec,
    chargeGainMultiplier,
    weaponArchetype,
    primaryWeaponArchetype: weaponArchetype,
    primaryWeaponId: primaryWeapon ? primaryWeapon.definitionId : 'unarmed',
    weaponRarity,
    activeSynergies,
    activeSetBonuses,
    statusProfile,
  };
}

function getSynergyLabelBetween(
  source: ItemInstance,
  target: ItemInstance,
  flameEfficiency: number,
): string | null {
  if (source.category === 'relic') {
    switch (source.archetype) {
      case 'flame_relic':
        return target.category === 'weapon'
          ? `+${Math.round(FLAME_RELIC_WEAPON_DMG_RATIO * flameEfficiency * 1000) / 10}% Weapon DMG`
          : null;
      case 'frost_relic':
        return target.category === 'weapon' || target.category === 'armor'
          ? '+0.15x Punish DMG'
          : null;
      case 'storm_relic':
        return target.category === 'weapon' ? '+6% Crit Chance' : null;
      case 'bastion_relic':
        return target.category === 'armor' ? '+15% Armor & HP' : null;
      case 'blood_relic':
      case 'titan_core':
        if (target.category === 'weapon') return '+10.8% Weapon DMG';
        if (target.category === 'armor') return '+15% Armor & HP';
        return null;
      case 'chrono_prism':
        return target.category === 'weapon' || target.category === 'armor'
          ? '+0.15x Punish & +4% Crit'
          : null;
      default:
        return null;
    }
  }
  if (
    source.category === 'weapon' &&
    source.archetype === 'arcane_staff' &&
    target.category === 'relic' &&
    ELEMENTAL_RELIC_ARCHETYPES.has(target.archetype)
  ) {
    return '+5% Elemental Trigger';
  }
  return null;
}

function getOneByOneEfficiencyInGrid(
  grid: GridState,
  candidateItem: ItemInstance,
  targetId: string,
): number {
  const oneByOnes: ItemInstance[] = [];
  let hasCandidate = false;
  for (const key in grid.items) {
    const it = grid.items[key];
    if (it.instanceId === candidateItem.instanceId) {
      hasCandidate = true;
    }
    if (it.category === 'relic' && it.shape.length === 1) {
      oneByOnes.push(it);
    }
  }
  if (!hasCandidate && candidateItem.category === 'relic' && candidateItem.shape.length === 1) {
    oneByOnes.push(candidateItem);
  }
  if (oneByOnes.length <= 2) return 1.0;

  oneByOnes.sort((a, b) => {
    const rDiff = getRarityIndex(b.rarity) - getRarityIndex(a.rarity);
    if (rDiff !== 0) return rDiff;
    const dDiff = (b.stats.damage ?? 0) - (a.stats.damage ?? 0);
    if (dDiff !== 0) return dDiff;
    return compareInstanceId(a, b);
  });
  const idx = oneByOnes.findIndex((it) => it.instanceId === targetId);
  return idx >= 0 ? getOneByOneRelicEfficiency(idx) : 1.0;
}

/**
 * Pure pre-drop synergy preview: computes all `SynergyLink`s involving `draggedItem`
 * directly against `grid.cells` without deep-cloning `grid.items` — supporting tray
 * placements, grid moves (ignoring self), and valid single-target swaps.
 */
export function previewPlacementSynergies(
  grid: GridState,
  draggedItem: ItemInstance,
  targetRow: number,
  targetCol: number,
  rotation: Rotation = 0,
): SynergyLink[] {
  const isOnGrid = Boolean(grid.items[draggedItem.instanceId]);
  const oriented = getRotatedShapeCached(draggedItem.shape, rotation);
  const canDirectlyPlace = canPlaceItem(
    grid,
    oriented,
    targetRow,
    targetCol,
    isOnGrid ? draggedItem.instanceId : undefined,
  );

  if (!canDirectlyPlace) {
    if (!isOnGrid) return [];
    const swapPlan = getSwapPlan(grid, draggedItem.instanceId, targetRow, targetCol, rotation);
    if (!swapPlan) return [];
    const swappedGrid = swapGridItems(
      grid,
      draggedItem.instanceId,
      targetRow,
      targetCol,
      rotation,
    ).grid;
    const derived = computePlayerLoadout(swappedGrid);
    return derived.activeSynergies.filter(
      (link) =>
        link.sourceId === draggedItem.instanceId || link.targetId === draggedItem.instanceId,
    );
  }

  // Zero-clone fast path: scan orthogonal neighbor cells of the candidate footprint directly
  const size = grid.size;
  const cells = grid.cells;
  const items = grid.items;
  const draggedId = draggedItem.instanceId;
  const seenNeighbors: PlacedItem[] = [];
  const seenIds: Record<string, boolean> = Object.create(null);

  for (let i = 0; i < oriented.length; i++) {
    const r = targetRow + oriented[i][0];
    const c = targetCol + oriented[i][1];
    if (r > 0) {
      const id = cells[r - 1][c];
      if (id && id !== draggedId && !seenIds[id]) {
        const n = items[id];
        if (n) {
          seenIds[id] = true;
          seenNeighbors.push(n);
        }
      }
    }
    if (r + 1 < size) {
      const id = cells[r + 1][c];
      if (id && id !== draggedId && !seenIds[id]) {
        const n = items[id];
        if (n) {
          seenIds[id] = true;
          seenNeighbors.push(n);
        }
      }
    }
    if (c > 0) {
      const id = cells[r][c - 1];
      if (id && id !== draggedId && !seenIds[id]) {
        const n = items[id];
        if (n) {
          seenIds[id] = true;
          seenNeighbors.push(n);
        }
      }
    }
    if (c + 1 < size) {
      const id = cells[r][c + 1];
      if (id && id !== draggedId && !seenIds[id]) {
        const n = items[id];
        if (n) {
          seenIds[id] = true;
          seenNeighbors.push(n);
        }
      }
    }
  }

  if (seenNeighbors.length === 0) return [];
  if (seenNeighbors.length > 1) {
    seenNeighbors.sort(compareInstanceId);
  }

  const links: SynergyLink[] = [];
  const draggedFlameEff =
    draggedItem.archetype === 'flame_relic' && draggedItem.shape.length === 1
      ? getOneByOneEfficiencyInGrid(grid, draggedItem, draggedId)
      : 1.0;

  for (let i = 0; i < seenNeighbors.length; i++) {
    const neighbor = seenNeighbors[i];
    const outgoingLabel = getSynergyLabelBetween(draggedItem, neighbor, draggedFlameEff);
    if (outgoingLabel) {
      links.push({
        sourceId: draggedId,
        targetId: neighbor.instanceId,
        label: outgoingLabel,
      });
    }
    const neighborFlameEff =
      neighbor.archetype === 'flame_relic' && neighbor.shape.length === 1
        ? getOneByOneEfficiencyInGrid(grid, draggedItem, neighbor.instanceId)
        : 1.0;
    const incomingLabel = getSynergyLabelBetween(neighbor, draggedItem, neighborFlameEff);
    if (incomingLabel) {
      links.push({
        sourceId: neighbor.instanceId,
        targetId: draggedId,
        label: incomingLabel,
      });
    }
  }

  return links;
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
  cachedBefore?: PlayerCombatStats,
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
        const oriented = getRotatedShapeCached(item.shape, rotation);
        if (!canPlaceItem(grid, oriented, row, col)) {
          return null;
        }
        hypotheticalGrid = placeItem(grid, item, row, col, rotation);
      }
      break;
    }

    case 'swap': {
      const { itemId, row, col, rotation } = candidateAction;
      const plan = getSwapPlan(grid, itemId, row, col, rotation);
      if (!plan) {
        return null;
      }
      const source = grid.items[itemId];
      const displaced = grid.items[plan.displacedId];
      const targetRotation = rotation ?? source.rotation;
      const withoutBoth = removeItem(removeItem(grid, itemId), plan.displacedId);
      const withSource = placeItem(withoutBoth, source, row, col, targetRotation);
      hypotheticalGrid = placeItem(
        withSource,
        displaced,
        plan.displacedPlacement.row,
        plan.displacedPlacement.col,
        plan.displacedPlacement.rotation,
      );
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
        ...(target.attackCooldownSec !== undefined
          ? { attackCooldownSec: target.attackCooldownSec }
          : {}),
        ...(target.attackCommitSec !== undefined
          ? { attackCommitSec: target.attackCommitSec }
          : {}),
        ...(target.staggerSec !== undefined ? { staggerSec: target.staggerSec } : {}),
        ...(target.chargeGainMultiplier !== undefined
          ? { chargeGainMultiplier: target.chargeGainMultiplier }
          : {}),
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

  const before = cachedBefore ?? computePlayerLoadout(grid, heroClassId);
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

export interface ItemSynergyConnection {
  partnerId: string;
  partnerName: string;
  partnerCategory: ItemCategory;
  label: string;
  direction: 'grants' | 'receives';
}

export interface ItemSynergyInfo {
  ruleBadge: string;
  ruleDescription: string;
  compatibleCategories: readonly ItemCategory[];
  activeConnections: ItemSynergyConnection[];
}

function getRelicCompatibleCategories(archetype: string): readonly ItemCategory[] {
  switch (archetype) {
    case 'flame_relic':
    case 'storm_relic':
      return ['weapon'];
    case 'bastion_relic':
      return ['armor'];
    case 'frost_relic':
    case 'blood_relic':
    case 'chrono_prism':
    case 'titan_core':
      return ['weapon', 'armor'];
    default:
      return [];
  }
}

/**
 * Pure helper returning true when `itemA` and `itemB` can form an orthogonal
 * adjacency synergy link (exact archetype-aware match, not just category).
 */
export function canItemsSynergize(itemA: ItemInstance, itemB: ItemInstance): boolean {
  if (itemA.instanceId === itemB.instanceId) return false;
  if (itemA.category === 'relic' && itemB.category !== 'relic') {
    return getRelicCompatibleCategories(itemA.archetype).includes(itemB.category);
  }
  if (itemB.category === 'relic' && itemA.category !== 'relic') {
    return getRelicCompatibleCategories(itemB.archetype).includes(itemA.category);
  }
  return false;
}

/**
 * Pure bidirectional synergy explainer for any Weapon, Armor, or Relic.
 * Returns a short target tag (`ruleBadge`), plain-English rule explanation shown
 * even before placement (`ruleDescription`), and every active connection when
 * placed on `grid` (both outgoing relic grants and incoming gear buffs).
 */
export function getItemSynergyInfo(
  item: ItemInstance,
  grid?: GridState,
  loadout?: PlayerCombatStats,
): ItemSynergyInfo {
  let ruleBadge = '⚡ Synergy';
  let ruleDescription = 'Place orthogonally adjacent to compatible items to activate bonuses.';
  let compatibleCategories: readonly ItemCategory[] = [];

  if (item.category === 'relic') {
    compatibleCategories = getRelicCompatibleCategories(item.archetype);
    switch (item.archetype) {
      case 'flame_relic':
        ruleBadge = '⚡ Adj. Weapon';
        ruleDescription =
          'Place next to a Weapon for +9% Weapon DMG (diminishes past 2 copies). Applies Burn.';
        break;
      case 'frost_relic':
        ruleBadge = '⚡ Adj. Weapon/Armor';
        ruleDescription =
          'Place next to Weapons or Armor for +0.15x Parry Punish DMG each. Applies Chill.';
        break;
      case 'storm_relic':
        ruleBadge = '⚡ Adj. Weapon';
        ruleDescription =
          'Place next to a Weapon to grant +6% Crit Chance per adjacent Weapon. Applies Shock.';
        break;
      case 'bastion_relic':
        ruleBadge = '⚡ Adj. Armor';
        ruleDescription =
          'Place next to Armor pieces to grant +15% Armor & Max HP per adjacent Armor.';
        break;
      case 'blood_relic':
        ruleBadge = '⚡ Adj. Weapon/Armor';
        ruleDescription =
          'Adjacent Weapons grant +10.8% DMG; adjacent Armor grants +15% Armor & HP. Crits apply Bleed.';
        break;
      case 'chrono_prism':
        ruleBadge = '⚡ Adj. Weapon/Armor';
        ruleDescription =
          'Each adjacent Weapon or Armor grants +0.15x Punish DMG & +4% Crit. Applies Chill & Shock.';
        break;
      case 'titan_core':
        ruleBadge = '⚡ Adj. Weapon/Armor';
        ruleDescription =
          'Adjacent Weapons grant +10.8% DMG; adjacent Armor grants +15% Armor & HP. Counts for 2× Bastion.';
        break;
    }
  } else if (item.category === 'weapon') {
    if (item.archetype === 'arcane_staff') {
      ruleBadge = '⚡ Adj. Elem. Relic';
      ruleDescription =
        'Grants +5% elemental trigger chance per adjacent Flame, Frost, Storm, Blood, or Chrono Relic, and receives Relic bonuses.';
    } else {
      ruleBadge = '⚡ Buffed by Relics';
      ruleDescription =
        'Place adjacent to Flame, Storm, Frost, Blood, Chrono, or Titan Relics to activate neighbor bonuses.';
    }
    compatibleCategories = ['relic'];
  } else if (item.category === 'armor') {
    ruleBadge = '⚡ Buffed by Relics';
    ruleDescription =
      'Place adjacent to Bastion, Frost, Blood, Chrono, or Titan Relics to boost Armor, HP, or Punish.';
    compatibleCategories = ['relic'];
  }

  const activeConnections: ItemSynergyConnection[] = [];
  if (grid && grid.items[item.instanceId]) {
    const resolvedLoadout = loadout ?? computePlayerLoadout(grid);
    for (const link of resolvedLoadout.activeSynergies) {
      if (link.sourceId === item.instanceId) {
        const partner = grid.items[link.targetId];
        if (partner) {
          activeConnections.push({
            partnerId: partner.instanceId,
            partnerName: partner.name,
            partnerCategory: partner.category,
            label: link.label,
            direction: 'grants',
          });
        }
      } else if (link.targetId === item.instanceId) {
        const partner = grid.items[link.sourceId];
        if (partner) {
          activeConnections.push({
            partnerId: partner.instanceId,
            partnerName: partner.name,
            partnerCategory: partner.category,
            label: link.label,
            direction: 'receives',
          });
        }
      }
    }
  }

  return {
    ruleBadge,
    ruleDescription,
    compatibleCategories,
    activeConnections,
  };
}
