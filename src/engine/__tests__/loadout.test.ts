import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  BASE_DEFEND_WINDOW_SEC,
  BASE_PLAYER_ATTACK_DAMAGE,
  BASE_PLAYER_CRIT_CHANCE,
  BASE_PLAYER_MAX_HP,
  MAX_PLAYER_CRIT_CHANCE,
  computePlayerLoadout,
  createEmptyGrid,
  createItemInstance,
  mergeItems,
  placeItem,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('computePlayerLoadout', () => {
  it('returns bare-handed baseline stats on an empty 7x7 grid', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());

    expect(loadout.attackDamage).toBe(BASE_PLAYER_ATTACK_DAMAGE);
    expect(loadout.bonusDamage).toBe(0);
    expect(loadout.totalAttackDamage).toBe(BASE_PLAYER_ATTACK_DAMAGE);
    expect(loadout.maxHp).toBe(BASE_PLAYER_MAX_HP);
    expect(loadout.totalArmor).toBe(0);
    expect(loadout.armorMitigation).toBe(0);
    expect(loadout.critChance).toBe(BASE_PLAYER_CRIT_CHANCE);
    expect(loadout.blockWindowBonusSec).toBe(0);
    expect(loadout.defendWindowSec).toBe(BASE_DEFEND_WINDOW_SEC);
    expect(loadout.weaponArchetype).toBe('unarmed');
    expect(loadout.weaponRarity).toBeNull();
  });

  it('aggregates weapon damage, selects highest-rarity weapon archetype, and scales armor HP & mitigation', () => {
    let grid = createEmptyGrid();
    const commonSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const rareAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_1'); // dmg 25
    const chestplate = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'uncommon', 'chest_1');
    const buckler = createItemInstance(ITEMS_BY_ID.oak_buckler, 'common', 'buckler_1');

    grid = placeItem(grid, commonSword, 0, 0, 0);
    grid = placeItem(grid, rareAxe, 0, 1, 0);
    grid = placeItem(grid, chestplate, 0, 2, 0);
    grid = placeItem(grid, buckler, 0, 3, 0);

    const loadout = computePlayerLoadout(grid);

    // Primary weapon = rare axe (25) + 20% offhand sword (10 * 0.2 = 2) + base (10) = 37
    expect(loadout.attackDamage).toBe(37);
    expect(loadout.weaponArchetype).toBe('axe');
    expect(loadout.weaponRarity).toBe('rare');

    // Armor aggregates maxHp + armor*2 and positive damage mitigation
    const expectedArmor = chestplate.stats.armor! + buckler.stats.armor!;
    expect(loadout.totalArmor).toBe(expectedArmor);
    expect(loadout.maxHp).toBe(
      BASE_PLAYER_MAX_HP + chestplate.stats.maxHp! + expectedArmor * 2,
    );
    expect(loadout.armorMitigation).toBeGreaterThan(0);
    expect(loadout.armorMitigation).toBeLessThanOrEqual(0.6);

    // Buckler blockWindow extends defend timing window
    expect(loadout.blockWindowBonusSec).toBeCloseTo(buckler.stats.blockWindow!, 3);
    expect(loadout.defendWindowSec).toBeCloseTo(
      BASE_DEFEND_WINDOW_SEC + buckler.stats.blockWindow!,
      3,
    );
  });

  it('stacks relic passives and Epic+ bonus affixes while capping critChance cleanly', () => {
    let grid = createEmptyGrid();
    const emberStone = createItemInstance(ITEMS_BY_ID.ember_stone, 'rare', 'relic_1', [
      { type: 'bonusDamage', value: 12, label: '+Bonus Damage' },
      { type: 'blockWindow', value: 0.14, label: '+Block Window' },
    ]);
    const epicDagger = createItemInstance(ITEMS_BY_ID.rogue_dagger, 'legendary', 'dag_1', [
      { type: 'critChance', value: 0.45, label: '+Crit Chance' },
      { type: 'critChance', value: 0.45, label: '+Crit Chance' },
    ]);

    grid = placeItem(grid, emberStone, 0, 0, 0);
    grid = placeItem(grid, epicDagger, 0, 1, 0);

    const loadout = computePlayerLoadout(grid);

    // Relic damage + bonusDamage affix
    expect(loadout.bonusDamage).toBe(emberStone.stats.damage! + 12);
    expect(loadout.totalAttackDamage).toBe(loadout.attackDamage + loadout.bonusDamage);
    // Block window affix stacked
    expect(loadout.blockWindowBonusSec).toBeCloseTo(0.14, 3);
    // Massive crit chance capped cleanly at MAX_PLAYER_CRIT_CHANCE (0.75)
    expect(loadout.critChance).toBe(MAX_PLAYER_CRIT_CHANCE);
  });

  it('shows an immediate stat jump after merging items on the grid (including Epic bonus affix)', () => {
    let grid = createEmptyGrid();
    const axeA = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_a');
    const axeB = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_b');

    grid = placeItem(grid, axeA, 0, 0, 0);
    grid = placeItem(grid, axeB, 0, 1, 0);

    const before = computePlayerLoadout(grid);
    // Roll +Bonus Damage (+7) on Rare -> Epic merge
    const merged = mergeItems(grid, 'axe_a', 'axe_b', {
      rng: createSequenceRng([0.4, 0.5]),
      newInstanceId: 'axe_epic',
    });
    const after = computePlayerLoadout(merged.grid);

    expect(after.weaponRarity).toBe('epic');
    expect(after.attackDamage).toBeGreaterThan(before.attackDamage);
    expect(after.bonusDamage).toBe(7);
    expect(after.totalAttackDamage).toBeGreaterThan(before.totalAttackDamage);
  });
});
