import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  BASE_DEFEND_WINDOW_SEC,
  BASE_PLAYER_ATTACK_DAMAGE,
  BASE_PLAYER_CRIT_CHANCE,
  BASE_PLAYER_MAX_HP,
  BASE_PUNISH_DAMAGE_MULTIPLIER,
  BLOOD_RELIC_WEAPON_DMG_RATIO,
  FIRST_OFFHAND_WEAPON_WEIGHT,
  FLAME_RELIC_WEAPON_DMG_RATIO,
  FROST_RELIC_PUNISH_PER_NEIGHBOR,
  MAX_BLOCK_WINDOW_BONUS_SEC,
  MAX_DODGE_WINDOW_BONUS_SEC,
  MAX_PLAYER_CRIT_CHANCE,
  STORM_RELIC_CRIT_PER_WEAPON,
  VANGUARD_SET_WEAPON_DMG_RATIO,
  canItemsSynergize,
  computePlayerLoadout,
  createEmptyGrid,
  createItemInstance,
  getItemSynergyInfo,
  mergeItems,
  moveItem,
  placeItem,
  previewLoadoutDelta,
  previewPlacementSynergies,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

function computeEffectiveDps(loadout: ReturnType<typeof computePlayerLoadout>): number {
  const avgCritMult = 1 + loadout.critChance * 0.75;
  return (loadout.totalAttackDamage * avgCritMult) / loadout.attackCooldownSec;
}

describe('computePlayerLoadout (Spatial Economy, Synergies & Caps)', () => {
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
    expect(loadout.dodgeWindowBonusSec).toBe(0);
    expect(loadout.punishDamageMultiplier).toBe(BASE_PUNISH_DAMAGE_MULTIPLIER);
    expect(loadout.defendWindowSec).toBe(BASE_DEFEND_WINDOW_SEC);
    expect(loadout.weaponArchetype).toBe('unarmed');
    expect(loadout.weaponRarity).toBeNull();
    expect(loadout.activeSynergies).toHaveLength(0);
  });

  it('aggregates tiered weapon stacking (100% / 25% / 10%), selects highest-rarity weapon, and scales armor HP & mitigation', () => {
    let grid = createEmptyGrid();
    const commonSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1'); // dmg 10
    const rareAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_1'); // dmg 25
    const thirdDagger = createItemInstance(ITEMS_BY_ID.rogue_dagger, 'common', 'dag_1'); // dmg 7
    const chestplate = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'uncommon', 'chest_1');
    const buckler = createItemInstance(ITEMS_BY_ID.oak_buckler, 'common', 'buckler_1');

    grid = placeItem(grid, commonSword, 0, 0, 0);
    grid = placeItem(grid, rareAxe, 0, 1, 0);
    grid = placeItem(grid, thirdDagger, 0, 2, 0);
    grid = placeItem(grid, chestplate, 0, 3, 0);
    grid = placeItem(grid, buckler, 0, 4, 0);

    const loadout = computePlayerLoadout(grid);

    const expectedWeaponBonus =
      rareAxe.stats.damage! +
      Math.floor(commonSword.stats.damage! * FIRST_OFFHAND_WEAPON_WEIGHT) +
      Math.floor(thirdDagger.stats.damage! * 0.1);
    expect(loadout.attackDamage).toBe(BASE_PLAYER_ATTACK_DAMAGE + expectedWeaponBonus);
    expect(loadout.weaponArchetype).toBe('axe');
    expect(loadout.weaponRarity).toBe('rare');

    const expectedArmor = chestplate.stats.armor! + buckler.stats.armor!;
    expect(loadout.totalArmor).toBe(expectedArmor);
    const expectedBaseMaxHp =
      BASE_PLAYER_MAX_HP +
      chestplate.stats.maxHp! +
      buckler.stats.maxHp! +
      expectedArmor * 2;
    // 2 armor pieces trigger 2x Bastion (+10% Max HP)
    expect(loadout.activeSetBonuses.some((s) => s.id === 'set_bastion_2')).toBe(true);
    expect(loadout.maxHp).toBe(Math.round(expectedBaseMaxHp * 1.1));
    expect(loadout.armorMitigation).toBeGreaterThan(0);
    expect(loadout.armorMitigation).toBeLessThanOrEqual(0.6);
    expect(loadout.blockWindowBonusSec).toBeCloseTo(buckler.stats.blockWindow!, 3);
  });

  it('activates T-relic adjacency synergy next to a Weapon and removes it when moved 1 cell away', () => {
    let grid = createEmptyGrid();
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const storm = createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'storm_1');

    // Storm Sigil T-shape at (0, 2) occupies (0,2),(0,3),(0,4),(1,3).
    // Placing Sword (1x2) at (0, 1) occupies (0,1),(1,1) -> orthogonally adjacent at (0,1)-(0,2)!
    grid = placeItem(grid, storm, 0, 2, 0);
    grid = placeItem(grid, sword, 0, 1, 0);

    const adjacentLoadout = computePlayerLoadout(grid);
    expect(adjacentLoadout.activeSynergies.length).toBeGreaterThan(0);
    expect(
      adjacentLoadout.activeSynergies.some(
        (link) => link.sourceId === 'storm_1' && link.targetId === 'sword_1',
      ),
    ).toBe(true);

    // Move Sword 1 column left to (0, 0) -> no longer orthogonally adjacent to Storm Sigil
    const separatedGrid = moveItem(grid, 'sword_1', 0, 0, 0);
    const separatedLoadout = computePlayerLoadout(separatedGrid);
    expect(separatedLoadout.activeSynergies).toHaveLength(0);
    expect(adjacentLoadout.critChance).toBeCloseTo(
      separatedLoadout.critChance + STORM_RELIC_CRIT_PER_WEAPON,
      3,
    );
  });

  it('beats equal-rarity 1x1 Ember Stone spam with a well-packed mixed polyomino synergy build', () => {
    // Grid A: 1 common Sword + 12 common 1x1 Ember Stones stuffed across the grid (14 cells total)
    let spamGrid = createEmptyGrid();
    spamGrid = placeItem(
      spamGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'spam_swd'),
      0,
      0,
      0,
    );
    let stoneIdx = 0;
    for (let r = 0; r < 3 && stoneIdx < 12; r++) {
      for (let c = 1; c < 6 && stoneIdx < 12; c++) {
        spamGrid = placeItem(
          spamGrid,
          createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `spam_ember_${stoneIdx++}`),
          r,
          c,
          0,
        );
      }
    }
    const spamLoadout = computePlayerLoadout(spamGrid);

    // Grid B: Same rarity (common), compact 14-cell mixed build:
    // Sword (2) + Offhand Axe (2) + Iron Chestplate (2) + Storm Sigil T (4) + Reaper Hook (4) = 14 cells!
    let mixedGrid = createEmptyGrid();
    // T-shape at (0, 1): (0,1),(0,2),(0,3),(1,2)
    mixedGrid = placeItem(
      mixedGrid,
      createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'mix_storm'),
      0,
      1,
      0,
    );
    // Sword nestled right against T's left notch at (0, 0): (0,0),(1,0)
    mixedGrid = placeItem(
      mixedGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'mix_swd'),
      0,
      0,
      0,
    );
    // Axe nestled right against T's right notch at (0, 4): (0,4),(1,4)
    mixedGrid = placeItem(
      mixedGrid,
      createItemInstance(ITEMS_BY_ID.war_cleaver, 'common', 'mix_axe'),
      0,
      4,
      0,
    );
    // Reaper Hook at (2, 0): (2,0),(2,1),(3,1),(4,1) — touches Sword at (1,0)-(2,0)
    mixedGrid = placeItem(
      mixedGrid,
      createItemInstance(ITEMS_BY_ID.reaper_hook, 'common', 'mix_hook'),
      2,
      0,
      0,
    );
    // Iron Chestplate at (2, 2): (2,2),(3,2) — touches Reaper Hook at (2,1)-(2,2) & (3,1)-(3,2)
    mixedGrid = placeItem(
      mixedGrid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'mix_armor'),
      2,
      2,
      0,
    );

    const mixedLoadout = computePlayerLoadout(mixedGrid);

    // Mixed polyomino synergy build strictly outperforms 1x1 spam on DPS, Max HP, Armor, AND synergies
    expect(mixedLoadout.activeSynergies.length).toBeGreaterThanOrEqual(4);
    expect(computeEffectiveDps(mixedLoadout)).toBeGreaterThan(computeEffectiveDps(spamLoadout));
    expect(mixedLoadout.totalAttackDamage).toBeGreaterThan(spamLoadout.totalAttackDamage);
    expect(mixedLoadout.maxHp).toBeGreaterThan(spamLoadout.maxHp);
    expect(mixedLoadout.totalArmor).toBeGreaterThan(spamLoadout.totalArmor);
  });

  it('strictly enforces hard caps on blockWindowBonusSec (<= 0.15s), dodgeWindowBonusSec (<= 0.05s), and critChance (<= 0.75)', () => {
    let grid = createEmptyGrid();
    // Stack 12 items packed with huge blockWindow, dodgeWindow, and critChance affixes
    for (let i = 0; i < 12; i++) {
      const r = Math.floor(i / 6);
      const c = i % 6;
      const item = createItemInstance(ITEMS_BY_ID.ember_stone, 'legendary', `cap_item_${i}`, [
        { type: 'blockWindow', value: 0.18, label: '+Block Window' },
        { type: 'dodgeWindow', value: 0.12, label: '+Dodge Window' },
        { type: 'critChance', value: 0.25, label: '+Crit Chance' },
      ]);
      grid = placeItem(grid, item, r, c, 0);
    }

    const loadout = computePlayerLoadout(grid);
    expect(loadout.blockWindowBonusSec).toBe(MAX_BLOCK_WINDOW_BONUS_SEC);
    expect(loadout.blockWindowBonusSec).toBeLessThanOrEqual(0.15);
    expect(loadout.dodgeWindowBonusSec).toBe(0);
    expect(loadout.dodgeWindowBonusSec).toBeLessThanOrEqual(MAX_DODGE_WINDOW_BONUS_SEC);
    expect(loadout.critChance).toBe(MAX_PLAYER_CRIT_CHANCE);

    // Verify legacy dodgeWindow affixes fold into unified blockWindowBonusSec
    let legacyDodgeGrid = createEmptyGrid();
    legacyDodgeGrid = placeItem(
      legacyDodgeGrid,
      createItemInstance(ITEMS_BY_ID.ember_stone, 'epic', 'legacy_ddg', [
        { type: 'dodgeWindow', value: 0.04, label: '+Dodge Window' },
      ]),
      0,
      0,
      0,
    );
    expect(computePlayerLoadout(legacyDodgeGrid).blockWindowBonusSec).toBeCloseTo(0.04, 3);
  });

  it('scales punishDamageMultiplier with Frost Hook adjacent to Weapon and Armor and caps cleanly', () => {
    let grid = createEmptyGrid();
    // Frost Hook L-shape at (0, 1): (0,1),(1,1),(1,2)
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.frost_hook, 'common', 'frost_1'),
      0,
      1,
      0,
    );
    const soloFrost = computePlayerLoadout(grid);
    expect(soloFrost.punishDamageMultiplier).toBe(BASE_PUNISH_DAMAGE_MULTIPLIER);

    // Place Sword at (0, 0) adjacent to (0,1) and Chestplate at (0, 2) adjacent to (0,1)/(1,2)
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'),
      0,
      0,
      0,
    );
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'arm_1'),
      0,
      3,
      0,
    );
    // Move armor to (1, 3) so it touches (1, 2) orthogonally
    grid = moveItem(grid, 'arm_1', 1, 3, 0);

    const boosted = computePlayerLoadout(grid);
    expect(boosted.punishDamageMultiplier).toBeCloseTo(
      BASE_PUNISH_DAMAGE_MULTIPLIER + 2 * FROST_RELIC_PUNISH_PER_NEIGHBOR,
      3,
    );
  });

  it('shows a strict ATK jump after merging two matching weapons on the grid (including Epic bonus affix)', () => {
    let grid = createEmptyGrid();
    const axeA = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'axe_a');
    const axeB = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'axe_b');

    grid = placeItem(grid, axeA, 0, 0, 0);
    grid = placeItem(grid, axeB, 0, 1, 0);

    const before = computePlayerLoadout(grid);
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

  it('derives Burn, Chill, Bleed, and Shock status chances from elemental relics and Epic/Legendary affixes', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'flm_1'), 0, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.frost_hook, 'rare', 'frs_1'), 0, 1, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'stm_1'), 2, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.reaper_hook, 'epic', 'bld_1', [
      { type: 'burnChance', value: 0.2, label: '+Burn Chance' },
    ]), 3, 3, 0);

    const loadout = computePlayerLoadout(grid);
    expect(loadout.statusProfile.burnChance).toBeGreaterThan(0.5);
    expect(loadout.statusProfile.burnTickDamage).toBeGreaterThanOrEqual(3);
    expect(loadout.statusProfile.chillChance).toBeGreaterThan(0.4);
    expect(loadout.statusProfile.bleedChance).toBeGreaterThan(0.75);
    expect(loadout.statusProfile.shockChance).toBeGreaterThan(0.4);
  });

  it('activates 2-Piece Set Bonuses (2x Flame faster Burn, 2x Bastion +10% HP) and supports Warhammer, Buckler, Chrono Prism & Titan Core', () => {
    // 2x Flame speeds Burn tick interval by 20% (0.5s -> 0.4s)
    let flameGrid = createEmptyGrid();
    flameGrid = placeItem(flameGrid, createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'f1'), 0, 0, 0);
    flameGrid = placeItem(flameGrid, createItemInstance(ITEMS_BY_ID.cinder_shard, 'common', 'f2'), 0, 1, 0);
    const flameLoadout = computePlayerLoadout(flameGrid);
    expect(flameLoadout.activeSetBonuses.some((s) => s.id === 'set_flame_2')).toBe(true);
    expect(flameLoadout.statusProfile.burnTickIntervalSec).toBeCloseTo(0.4, 3);

    // 2x Bastion (+10% Max HP) + Duelist Buckler (+0.06s Parry window & +15% Punish) + Iron Warhammer (0.80s swing)
    let tankGrid = createEmptyGrid();
    tankGrid = placeItem(tankGrid, createItemInstance(ITEMS_BY_ID.iron_warhammer, 'common', 'ham'), 0, 0, 0);
    tankGrid = placeItem(tankGrid, createItemInstance(ITEMS_BY_ID.parry_buckler, 'common', 'bck'), 0, 1, 0);
    const singleBastion = computePlayerLoadout(tankGrid);
    expect(singleBastion.weaponArchetype).toBe('warhammer');
    expect(singleBastion.attackCooldownSec).toBeCloseTo(0.8, 3);
    expect(singleBastion.punishDamageMultiplier).toBeCloseTo(1.65, 3);
    expect(singleBastion.activeSetBonuses.some((s) => s.id === 'set_bastion_2')).toBe(false);

    // Add 2x2 Titan Core -> triggers 2x Bastion (+10% Max HP) and adjacent Weapon & Armor synergies
    tankGrid = placeItem(tankGrid, createItemInstance(ITEMS_BY_ID.titan_core, 'common', 'titan'), 0, 2, 0);
    // Add Z-shape Chrono Prism adjacent below
    tankGrid = placeItem(tankGrid, createItemInstance(ITEMS_BY_ID.chrono_prism, 'common', 'chrono'), 2, 0, 0);
    const fullLoadout = computePlayerLoadout(tankGrid);
    expect(fullLoadout.activeSetBonuses.some((s) => s.id === 'set_bastion_2')).toBe(true);
    expect(fullLoadout.maxHp).toBeGreaterThan(singleBastion.maxHp);
    expect(fullLoadout.statusProfile.chillChance).toBeGreaterThan(0);
    expect(fullLoadout.statusProfile.shockChance).toBeGreaterThan(0);
    expect(fullLoadout.blockWindowBonusSec).toBeLessThanOrEqual(MAX_BLOCK_WINDOW_BONUS_SEC);
  });

  it('previews prospective synergy links before dropping from tray, moving on grid, or swapping', () => {
    let grid = createEmptyGrid();
    const storm = createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'storm_1');
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    // Place Storm Sigil T at (0, 2): occupies (0,2),(0,3),(0,4),(1,3)
    grid = placeItem(grid, storm, 0, 2, 0);

    // Tray preview: Sword at (0, 1) touches Storm Sigil -> 1 synergy link
    const trayLinks = previewPlacementSynergies(grid, sword, 0, 1, 0);
    expect(trayLinks).toHaveLength(1);
    expect(trayLinks[0]).toMatchObject({ sourceId: 'storm_1', targetId: 'sword_1' });

    // Tray preview far away at (4, 4) -> 0 links
    expect(previewPlacementSynergies(grid, sword, 4, 4, 0)).toHaveLength(0);

    // Moving an already-placed item ignores self-overlap and previews new neighbors accurately
    const withSwordFar = placeItem(grid, sword, 4, 4, 0);
    const moveLinks = previewPlacementSynergies(withSwordFar, withSwordFar.items.sword_1, 0, 1, 0);
    expect(moveLinks).toHaveLength(1);
    expect(moveLinks[0].sourceId).toBe('storm_1');
  });

  it('computes exact immutable stat deltas via previewLoadoutDelta for placement, swap, and merge', () => {
    let grid = createEmptyGrid();
    const storm = createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'storm_1');
    const swordA = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_a');
    const swordB = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_b');
    const chest = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'chest_1');

    // Storm Sigil T at (0, 2): (0,2),(0,3),(0,4),(1,3); Chestplate far away at (4, 0)
    grid = placeItem(grid, storm, 0, 2, 0);
    grid = placeItem(grid, chest, 4, 0, 0);
    const snapshotBefore = JSON.stringify(grid);

    // 1. Placement from tray next to Storm Sigil -> increases ATK, Crit (+6% synergy), and synergyCount
    const placeDelta = previewLoadoutDelta(
      grid,
      { kind: 'place', item: swordA, row: 0, col: 1, rotation: 0 },
      'vanguard',
    );
    expect(placeDelta).not.toBeNull();
    expect(placeDelta!.attackDamage).toBeGreaterThan(0);
    expect(placeDelta!.critChance).toBeCloseTo(
      (swordA.stats.critChance ?? 0) + STORM_RELIC_CRIT_PER_WEAPON,
      3,
    );
    expect(placeDelta!.synergyCount).toBe(1);
    // Strict immutability check
    expect(JSON.stringify(grid)).toBe(snapshotBefore);

    // Invalid out-of-bounds placement returns null cleanly
    expect(
      previewLoadoutDelta(grid, { kind: 'place', item: swordA, row: 6, col: 6, rotation: 0 }),
    ).toBeNull();

    // 2. Swap preview: place swordA far away at (4, 5), swap chestplate into swordA's slot or swordA into chestplate's slot
    // Better yet: place chest at (0, 1) next to storm (no synergy), swordA at (4, 0); swapping swordA -> (0, 1) activates Storm synergy!
    let swapGrid = createEmptyGrid();
    swapGrid = placeItem(swapGrid, storm, 0, 2, 0);
    swapGrid = placeItem(swapGrid, chest, 0, 1, 0);
    swapGrid = placeItem(swapGrid, swordA, 4, 0, 0);
    const swapSnapshot = JSON.stringify(swapGrid);

    const swapDelta = previewLoadoutDelta(swapGrid, {
      kind: 'swap',
      itemId: 'sword_a',
      row: 0,
      col: 1,
      rotation: 0,
    });
    expect(swapDelta).not.toBeNull();
    expect(swapDelta!.synergyCount).toBe(1);
    expect(swapDelta!.critChance).toBeCloseTo(STORM_RELIC_CRIT_PER_WEAPON, 3);
    expect(JSON.stringify(swapGrid)).toBe(swapSnapshot);

    // 3. Merge preview (tray swordB into placed swordA -> common -> uncommon ATK jump)
    const mergeSnapshot = JSON.stringify(swapGrid);
    const mergeDelta = previewLoadoutDelta(swapGrid, {
      kind: 'merge',
      sourceItem: swordB,
      targetId: 'sword_a',
    });
    expect(mergeDelta).not.toBeNull();
    expect(mergeDelta!.attackDamage).toBeGreaterThan(0);
    expect(mergeDelta!.after.weaponRarity).toBe('uncommon');
    expect(JSON.stringify(swapGrid)).toBe(mergeSnapshot);
  });

  it('explains synergies bidirectionally via getItemSynergyInfo and checks exact pair compatibility', () => {
    let grid = createEmptyGrid();
    const storm = createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'storm_1');
    const bastion = createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'bastion_1');
    const sword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sword_1');
    const armor = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'armor_1');

    // Exact compatibility rules
    expect(canItemsSynergize(storm, sword)).toBe(true);
    expect(canItemsSynergize(storm, armor)).toBe(false);
    expect(canItemsSynergize(bastion, armor)).toBe(true);
    expect(canItemsSynergize(bastion, sword)).toBe(false);

    // Unplaced item still provides clear ruleBadge & ruleDescription
    const unplacedStorm = getItemSynergyInfo(storm);
    expect(unplacedStorm.ruleBadge).toContain('Weapon');
    expect(unplacedStorm.ruleDescription).toContain('+6% Crit');
    expect(unplacedStorm.activeConnections).toHaveLength(0);

    // Placed adjacent -> BOTH Storm Sigil ('grants') and Iron Sword ('receives') report the active link
    grid = placeItem(grid, storm, 0, 2, 0);
    grid = placeItem(grid, sword, 0, 1, 0);
    const loadout = computePlayerLoadout(grid);

    const relicInfo = getItemSynergyInfo(grid.items.storm_1, grid, loadout);
    expect(relicInfo.activeConnections).toHaveLength(1);
    expect(relicInfo.activeConnections[0]).toMatchObject({
      partnerId: 'sword_1',
      partnerName: 'Iron Sword',
      direction: 'grants',
    });

    const weaponInfo = getItemSynergyInfo(grid.items.sword_1, grid, loadout);
    expect(weaponInfo.ruleBadge).toContain('Relic');
    expect(weaponInfo.activeConnections).toHaveLength(1);
    expect(weaponInfo.activeConnections[0]).toMatchObject({
      partnerId: 'storm_1',
      partnerName: 'Storm Sigil',
      direction: 'receives',
    });
  });

  it('derives exact per-weapon tempo, commitment, base ATK, stagger, and charge multiplier for all 6 weapons + unarmed and Runic Staff elemental synergy', () => {
    const empty = computePlayerLoadout(createEmptyGrid());
    expect(empty.primaryWeaponArchetype).toBe('unarmed');
    expect(empty.attackCooldownSec).toBe(0.56);
    expect(empty.attackCommitSec).toBe(0.2);
    expect(empty.staggerSec).toBe(0);
    expect(empty.chargeGainMultiplier).toBe(1.0);

    const cases = [
      { id: 'rogue_dagger', arch: 'dagger', cd: 0.42, commit: 0.15, baseAtk: 14, stagger: 0, charge: 1.0 },
      { id: 'iron_sword', arch: 'sword', cd: 0.56, commit: 0.2, baseAtk: 19, stagger: 0, charge: 1.0 },
      { id: 'woodcutter_axe', arch: 'axe', cd: 0.68, commit: 0.24, baseAtk: 24, stagger: 0.1, charge: 1.0 },
      { id: 'iron_warhammer', arch: 'warhammer', cd: 0.8, commit: 0.28, baseAtk: 31, stagger: 0.18, charge: 1.0 },
      { id: 'arcane_staff', arch: 'arcane_staff', cd: 0.85, commit: 0.29, baseAtk: 32, stagger: 0.2, charge: 1.3 },
      { id: 'obsidian_greatsword', arch: 'greatsword', cd: 0.92, commit: 0.32, baseAtk: 37, stagger: 0.25, charge: 1.0 },
    ] as const;

    // Verify Slice 4.7 -10% item damage curve across weapons, flat-damage relics & weapon-damage synergies
    expect(ITEMS_BY_ID.storm_sigil.baseStats.damage).toBe(7);
    expect(ITEMS_BY_ID.reaper_hook.baseStats.damage).toBe(9);
    expect(ITEMS_BY_ID.chrono_prism.baseStats.damage).toBe(7);
    expect(ITEMS_BY_ID.titan_core.baseStats.damage).toBe(6);
    expect(FLAME_RELIC_WEAPON_DMG_RATIO).toBeCloseTo(0.09, 4);
    expect(BLOOD_RELIC_WEAPON_DMG_RATIO).toBeCloseTo(0.108, 4);
    expect(VANGUARD_SET_WEAPON_DMG_RATIO).toBeCloseTo(0.072, 4);

    for (const c of cases) {
      const grid = placeItem(
        createEmptyGrid(),
        createItemInstance(ITEMS_BY_ID[c.id], 'common', `w_${c.id}`),
        0,
        0,
        0,
      );
      const loadout = computePlayerLoadout(grid);
      expect(loadout.primaryWeaponArchetype).toBe(c.arch);
      expect(loadout.attackCooldownSec).toBeCloseTo(c.cd, 3);
      expect(loadout.attackCommitSec).toBeCloseTo(c.commit, 3);
      expect(loadout.attackDamage).toBe(BASE_PLAYER_ATTACK_DAMAGE + c.baseAtk);
      expect(loadout.staggerSec).toBeCloseTo(c.stagger, 3);
      expect(loadout.chargeGainMultiplier).toBeCloseTo(c.charge, 3);
    }

    // Runic Staff adjacent to Flame Relic grants +5% bonus Burn trigger chance
    let staffGrid = createEmptyGrid();
    staffGrid = placeItem(
      staffGrid,
      createItemInstance(ITEMS_BY_ID.arcane_staff, 'common', 'stf_1'),
      0,
      0,
      0,
    );
    staffGrid = placeItem(
      staffGrid,
      createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'flm_1'),
      0,
      1,
      0,
    );
    const adjLoadout = computePlayerLoadout(staffGrid);
    const farGrid = moveItem(staffGrid, 'flm_1', 5, 5, 0);
    const farLoadout = computePlayerLoadout(farGrid);

    expect(adjLoadout.statusProfile.burnChance).toBeCloseTo(
      farLoadout.statusProfile.burnChance + 0.05,
      3,
    );
    expect(
      adjLoadout.activeSynergies.some(
        (link) => link.sourceId === 'stf_1' && link.targetId === 'flm_1',
      ),
    ).toBe(true);
  });
});
