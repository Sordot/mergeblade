import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  BUY_COMPANION_BOX_BASE_COST,
  FORGE_ITEM_BASE_COST,
  REROLL_AFFIX_BASE_COST,
  SALVAGE_VALUES,
  buyCompanionBox,
  createEmptyGrid,
  createItemInstance,
  forgeTargetedItem,
  getDiscountedForgeCost,
  getSalvageValue,
  placeItem,
  rerollBonusAffix,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let idx = 0;
  return () => {
    const v = values[idx % values.length];
    idx += 1;
    return v;
  };
}

describe('Pure Scrap & Forge Engine (Slice 1.0)', () => {
  it('returns exact salvage values across all five rarities', () => {
    for (const [rarity, expected] of Object.entries(SALVAGE_VALUES) as Array<
      [keyof typeof SALVAGE_VALUES, number]
    >) {
      const item = createItemInstance(ITEMS_BY_ID.iron_sword, rarity, `swd_${rarity}`);
      expect(getSalvageValue(item)).toBe(expected);
    }
    expect(SALVAGE_VALUES.common).toBe(10);
    expect(SALVAGE_VALUES.uncommon).toBe(25);
    expect(SALVAGE_VALUES.rare).toBe(60);
    expect(SALVAGE_VALUES.epic).toBe(140);
    expect(SALVAGE_VALUES.legendary).toBe(320);
  });

  it('crafts targeted weapon, armor, and relic items deterministically and rejects insufficient scrap', () => {
    const rejected = forgeTargetedItem(FORGE_ITEM_BASE_COST - 1, 'weapon', 1, () => 0.2);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe('insufficient_scrap');
      expect(rejected.scrap).toBe(FORGE_ITEM_BASE_COST - 1);
    }

    const wRes = forgeTargetedItem(100, 'weapon', 3, createSequenceRng([0.0, 0.95]));
    expect(wRes.ok).toBe(true);
    if (wRes.ok) {
      expect(wRes.item.category).toBe('weapon');
      expect(wRes.item.rarity).toBe('rare');
      expect(wRes.scrap).toBe(100 - FORGE_ITEM_BASE_COST);
    }

    const aRes = forgeTargetedItem(100, 'armor', 1, createSequenceRng([0.5, 0.1]));
    expect(aRes.ok).toBe(true);
    if (aRes.ok) {
      expect(aRes.item.category).toBe('armor');
      expect(aRes.item.rarity).toBe('common');
    }

    const rRes = forgeTargetedItem(100, 'relic', 5, createSequenceRng([0.3, 0.98, 0.4, 0.5]));
    expect(rRes.ok).toBe(true);
    if (rRes.ok) {
      expect(rRes.item.category).toBe('relic');
      expect(rRes.item.rarity).toBe('epic');
      expect(rRes.item.bonusAffixes).toHaveLength(1);
    }
  });

  it('rerolls Epic and Legendary bonus affixes immutably with a different-affix guarantee', () => {
    let grid = createEmptyGrid();
    const rareSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'rare_swd');
    const epicAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'epic', 'epic_axe', [
      { type: 'critChance', value: 0.05, label: '+Crit Chance' },
    ]);
    grid = placeItem(grid, rareSword, 0, 0, 0);
    grid = placeItem(grid, epicAxe, 0, 1, 0);

    const beforeSnapshot = structuredClone(grid);

    // Rejects rare item
    const rareReject = rerollBonusAffix(100, grid, 'rare_swd', () => 0.5);
    expect(rareReject.ok).toBe(false);
    if (!rareReject.ok) expect(rareReject.reason).toBe('invalid_rarity');

    // Rejects insufficient scrap
    const poorReject = rerollBonusAffix(REROLL_AFFIX_BASE_COST - 1, grid, 'epic_axe', () => 0.5);
    expect(poorReject.ok).toBe(false);
    if (!poorReject.ok) expect(poorReject.reason).toBe('insufficient_scrap');

    // Even with a constant 0.0 rng that would keep rolling critChance 0.05, guarantees a different affix
    const rerolled = rerollBonusAffix(100, grid, 'epic_axe', () => 0.0);
    expect(rerolled.ok).toBe(true);
    if (rerolled.ok) {
      expect(rerolled.scrap).toBe(100 - REROLL_AFFIX_BASE_COST);
      expect(rerolled.newAffix).not.toEqual({
        type: 'critChance',
        value: 0.05,
        label: '+Crit Chance',
      });
      expect(rerolled.updatedItem.bonusAffixes).toEqual([rerolled.newAffix]);
    }

    // Input grid remains strictly immutable
    expect(grid).toEqual(beforeSnapshot);
  });

  it('purchases Companion Boxes for 80 Scrap (with optional Camp discount) and rejects insufficient scrap', () => {
    const poor = buyCompanionBox(BUY_COMPANION_BOX_BASE_COST - 1, () => 0.5);
    expect(poor.ok).toBe(false);
    if (!poor.ok) expect(poor.reason).toBe('insufficient_scrap');

    const bought = buyCompanionBox(120, createSequenceRng([0.99, 0.2]), {
      instanceId: 'forged_pet_1',
    });
    expect(bought.ok).toBe(true);
    if (bought.ok) {
      expect(bought.scrap).toBe(120 - BUY_COMPANION_BOX_BASE_COST);
      expect(bought.companion.instanceId).toBe('forged_pet_1');
      expect(bought.companion.rarity).toBe('legendary');
    }

    const discounted = buyCompanionBox(70, createSequenceRng([0.1, 0.1]), {
      discountRatio: 0.2,
    });
    expect(discounted.ok).toBe(true);
    if (discounted.ok) {
      expect(discounted.cost).toBe(getDiscountedForgeCost(BUY_COMPANION_BOX_BASE_COST, 0.2));
      expect(discounted.scrap).toBe(70 - discounted.cost);
    }
  });
});
