import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  BONUS_AFFIX_POOL,
  RARITY_MULTIPLIERS,
  canMergeItems,
  createEmptyGrid,
  createItemInstance,
  getOccupiedCellCount,
  mergeItemIntoGridTarget,
  mergeItems,
  placeItem,
  rollBonusAffix,
  scaleStats,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('Merge Validation', () => {
  it('allows merging two different-named rare axes of the same category and archetype', () => {
    const axeA = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_a');
    const axeB = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_b');

    expect(axeA.name).not.toBe(axeB.name);
    expect(axeA.archetype).toBe('axe');
    expect(axeB.archetype).toBe('axe');
    expect(canMergeItems(axeA, axeB)).toBe(true);
  });

  it('rejects mismatched archetypes, mismatched categories, mismatched rarities, self-merge, and legendary items', () => {
    const rareAxe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_1');
    const uncommonAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'uncommon', 'axe_2');
    const rareSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'sword_1');
    const rareArmor = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'armor_1');
    const legendaryAxeA = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'legendary', 'leg_a');
    const legendaryAxeB = createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'leg_b');

    // Rejects axe + sword
    expect(canMergeItems(rareAxe, rareSword)).toBe(false);
    // Rejects rare + uncommon
    expect(canMergeItems(rareAxe, uncommonAxe)).toBe(false);
    // Rejects different categories
    expect(canMergeItems(rareAxe, rareArmor)).toBe(false);
    // Rejects merging an item with itself
    expect(canMergeItems(rareAxe, rareAxe)).toBe(false);
    // Rejects merging legendary items (already max rarity)
    expect(canMergeItems(legendaryAxeA, legendaryAxeB)).toBe(false);
  });
});

describe('Merge Execution', () => {
  it('clears source cells, upgrades target in-place, scales stats, and skips bonus roll below epic', () => {
    let grid = createEmptyGrid();
    const sourceSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_src');
    const targetSword = createItemInstance(ITEMS_BY_ID.knight_broadsword, 'common', 'sword_tgt');

    // Place source at (0, 0) vertical and target at (3, 2) rotated 90° horizontal
    grid = placeItem(grid, sourceSword, 0, 0, 0);
    grid = placeItem(grid, targetSword, 3, 2, 90);
    expect(getOccupiedCellCount(grid)).toBe(4);

    const result = mergeItems(grid, 'sword_src', 'sword_tgt', {
      newInstanceId: 'sword_upgraded',
    });

    // Original grid remains immutable
    expect(grid.items.sword_src).toBeDefined();
    expect(grid.items.sword_tgt).toBeDefined();

    // Source and old target are removed
    expect(result.grid.items.sword_src).toBeUndefined();
    expect(result.grid.items.sword_tgt).toBeUndefined();
    expect(result.consumedIds).toEqual(['sword_src', 'sword_tgt']);

    // Source cells (0, 0) and (1, 0) are cleared
    expect(result.grid.cells[0][0]).toBeNull();
    expect(result.grid.cells[1][0]).toBeNull();

    // Merged item sits in target's exact { row, col, rotation } -> (3, 2) and (3, 3)
    expect(result.mergedItem.instanceId).toBe('sword_upgraded');
    expect(result.mergedItem.rarity).toBe('uncommon');
    expect(result.mergedItem.category).toBe('weapon');
    expect(result.mergedItem.archetype).toBe('sword');
    expect(result.mergedItem.row).toBe(3);
    expect(result.mergedItem.col).toBe(2);
    expect(result.mergedItem.rotation).toBe(90);
    expect(result.grid.cells[3][2]).toBe('sword_upgraded');
    expect(result.grid.cells[3][3]).toBe('sword_upgraded');
    expect(getOccupiedCellCount(result.grid)).toBe(2);

    // Stats scaled by uncommon multiplier (1.35x)
    expect(result.mergedItem.stats).toEqual(
      scaleStats(targetSword.baseStats, 'uncommon'),
    );
    expect(result.mergedItem.stats.damage).toBe(
      Math.round(targetSword.baseStats.damage! * RARITY_MULTIPLIERS.uncommon),
    );

    // No bonus affix rolled for uncommon
    expect(result.rolledAffix).toBeNull();
    expect(result.mergedItem.bonusAffixes).toHaveLength(0);
  });

  it('deterministically rolls 1 bonus affix when merging into epic or legendary', () => {
    // Rare + Rare -> Epic
    let grid = createEmptyGrid();
    const axeSource = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_src');
    const axeTarget = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_tgt');

    grid = placeItem(grid, axeSource, 0, 0, 0);
    grid = placeItem(grid, axeTarget, 2, 4, 0);

    // Deterministic RNG: pick index 1 (+Bonus Damage), value roll 0.5 -> midpoint of [4, 10] = 7
    const epicRng = createSequenceRng([0.4, 0.5]);
    const epicMerge = mergeItems(grid, 'axe_src', 'axe_tgt', {
      rng: epicRng,
      newInstanceId: 'axe_epic_1',
    });

    expect(epicMerge.mergedItem.rarity).toBe('epic');
    expect(epicMerge.mergedItem.stats.damage).toBe(
      Math.round(axeTarget.baseStats.damage! * RARITY_MULTIPLIERS.epic),
    );
    expect(epicMerge.rolledAffix).toEqual({
      type: 'bonusDamage',
      value: 7,
      label: '+Bonus Damage',
    });
    expect(epicMerge.mergedItem.bonusAffixes).toEqual([epicMerge.rolledAffix]);

    // Epic + Epic -> Legendary
    const secondEpicAxe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'epic', 'axe_epic_2');
    const gridWithTwoEpics = placeItem(epicMerge.grid, secondEpicAxe, 0, 0, 0);

    // Deterministic RNG: pick index 0 (+Crit Chance), value roll 1.0 -> max of legendary range [0.1, 0.18] = 0.18
    const legendaryRng = createSequenceRng([0.0, 1.0]);
    const legendaryMerge = mergeItems(gridWithTwoEpics, 'axe_epic_2', 'axe_epic_1', {
      rng: legendaryRng,
      newInstanceId: 'axe_legendary_1',
    });

    expect(legendaryMerge.mergedItem.rarity).toBe('legendary');
    expect(legendaryMerge.mergedItem.stats.damage).toBe(
      Math.round(axeTarget.baseStats.damage! * RARITY_MULTIPLIERS.legendary),
    );
    expect(legendaryMerge.rolledAffix).toEqual({
      type: 'critChance',
      value: 0.18,
      label: '+Crit Chance',
    });
    // Preserves target's Epic bonus affix and appends the newly rolled Legendary affix
    expect(legendaryMerge.mergedItem.bonusAffixes).toHaveLength(2);
    expect(legendaryMerge.mergedItem.bonusAffixes[1]).toEqual(legendaryMerge.rolledAffix);
  });

  it('rolls all pool affix types deterministically via rollBonusAffix', () => {
    const first = rollBonusAffix('epic', createSequenceRng([0.0, 0.0]));
    const second = rollBonusAffix('epic', createSequenceRng([0.5, 1.0]));
    const third = rollBonusAffix('legendary', createSequenceRng([0.99, 0.5]));

    expect(first.type).toBe(BONUS_AFFIX_POOL[0].type);
    expect(first.value).toBe(0.05);
    expect(second.type).toBe(BONUS_AFFIX_POOL[1].type);
    expect(second.value).toBe(10);
    expect(third.type).toBe(BONUS_AFFIX_POOL[2].type);
    expect(third.value).toBe(0.17);
  });

  it('throws on invalid merge attempts and leaves GridState strictly unmutated', () => {
    let grid = createEmptyGrid();
    const axe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_1');
    const uncommonAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'uncommon', 'axe_uncommon');
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'sword_1');
    const legAxeA = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'legendary', 'leg_a');
    const legAxeB = createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'leg_b');

    grid = placeItem(grid, axe, 0, 0, 0);
    grid = placeItem(grid, uncommonAxe, 0, 1, 0);
    grid = placeItem(grid, sword, 0, 2, 0);
    grid = placeItem(grid, legAxeA, 3, 0, 0);
    grid = placeItem(grid, legAxeB, 3, 1, 0);

    const beforeSnapshot = structuredClone(grid);

    expect(() => mergeItems(grid, 'axe_1', 'sword_1')).toThrow();
    expect(() => mergeItems(grid, 'axe_1', 'axe_uncommon')).toThrow();
    expect(() => mergeItems(grid, 'axe_1', 'axe_1')).toThrow();
    expect(() => mergeItems(grid, 'leg_a', 'leg_b')).toThrow();
    expect(() => mergeItems(grid, 'missing_id', 'axe_1')).toThrow();
    expect(() =>
      mergeItemIntoGridTarget(
        grid,
        createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'tray_sword'),
        'axe_1',
      ),
    ).toThrow();

    expect(grid).toEqual(beforeSnapshot);
    expect(grid.cells).toEqual(beforeSnapshot.cells);
    expect(grid.items).toEqual(beforeSnapshot.items);
  });

  it('handles cross-orientation merges cleanly with zero orphaned instance IDs in grid.cells', () => {
    // 1. Vertical 1x2 sword (0°) merged onto horizontal 1x2 sword (90°)
    let grid = createEmptyGrid();
    const verticalSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'uncommon', 'sword_vert');
    const horizontalSword = createItemInstance(
      ITEMS_BY_ID.knight_broadsword,
      'uncommon',
      'sword_horiz',
    );

    grid = placeItem(grid, verticalSword, 0, 0, 0); // (0,0), (1,0)
    grid = placeItem(grid, horizontalSword, 4, 3, 90); // (4,3), (4,4)

    const swordMerge = mergeItems(grid, 'sword_vert', 'sword_horiz', {
      newInstanceId: 'sword_rare_merged',
    });

    expect(swordMerge.mergedItem.row).toBe(4);
    expect(swordMerge.mergedItem.col).toBe(3);
    expect(swordMerge.mergedItem.rotation).toBe(90);
    expect(swordMerge.mergedItem.rarity).toBe('rare');

    // Every source cell cleared to null
    expect(swordMerge.grid.cells[0][0]).toBeNull();
    expect(swordMerge.grid.cells[1][0]).toBeNull();

    // Scan entire 7x7 matrix for zero orphaned IDs
    const allCells = swordMerge.grid.cells.flat();
    expect(allCells.filter((c) => c === 'sword_vert')).toHaveLength(0);
    expect(allCells.filter((c) => c === 'sword_horiz')).toHaveLength(0);
    expect(allCells.filter((c) => c === 'sword_rare_merged')).toHaveLength(2);
    expect(allCells.filter((c) => c !== null)).toHaveLength(2);
    expect(swordMerge.grid.cells[4][3]).toBe('sword_rare_merged');
    expect(swordMerge.grid.cells[4][4]).toBe('sword_rare_merged');

    // 2. Asymmetric L-relic cross-orientation merge (270° onto 180°)
    let relicGrid = createEmptyGrid();
    const idolSrc = createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'idol_270');
    const idolTgt = createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'idol_180');
    relicGrid = placeItem(relicGrid, idolSrc, 0, 0, 270); // (0,1), (1,0), (1,1)
    relicGrid = placeItem(relicGrid, idolTgt, 4, 4, 180); // (4,4), (4,5), (5,5)

    const relicMerge = mergeItems(relicGrid, 'idol_270', 'idol_180', {
      newInstanceId: 'idol_uncommon',
    });

    expect(relicMerge.mergedItem.rotation).toBe(180);
    expect(relicMerge.grid.cells[0][1]).toBeNull();
    expect(relicMerge.grid.cells[1][0]).toBeNull();
    expect(relicMerge.grid.cells[1][1]).toBeNull();
    expect(relicMerge.grid.cells[4][4]).toBe('idol_uncommon');
    expect(relicMerge.grid.cells[4][5]).toBe('idol_uncommon');
    expect(relicMerge.grid.cells[5][5]).toBe('idol_uncommon');
    expect(relicMerge.grid.cells.flat().filter((c) => c !== null)).toHaveLength(3);
  });

  it('supports off-grid tray-to-grid merge via mergeItemIntoGridTarget with identical affix rules', () => {
    let grid = createEmptyGrid();
    const targetAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'grid_axe');
    const trayAxe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'tray_axe');
    grid = placeItem(grid, targetAxe, 2, 2, 90);

    const merged = mergeItemIntoGridTarget(grid, trayAxe, 'grid_axe', {
      rng: createSequenceRng([0.0, 0.0]),
      newInstanceId: 'merged_epic_axe',
    });

    expect(merged.mergedItem.rarity).toBe('epic');
    expect(merged.mergedItem.row).toBe(2);
    expect(merged.mergedItem.col).toBe(2);
    expect(merged.mergedItem.rotation).toBe(90);
    expect(merged.rolledAffix).toEqual({
      type: 'critChance',
      value: 0.05,
      label: '+Crit Chance',
    });
    expect(merged.grid.cells[2][2]).toBe('merged_epic_axe');
    expect(merged.grid.cells[2][3]).toBe('merged_epic_axe');
    expect(merged.grid.items.grid_axe).toBeUndefined();
  });
});
