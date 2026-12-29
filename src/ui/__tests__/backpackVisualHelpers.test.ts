import { describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import { createEmptyGrid, createItemInstance, placeItem } from '../../engine';
import {
  buildTooltipPrimaryStats,
  computeHoveredItemBoardInsights,
  findHoveredSynergyBeam,
  formatConciseSynergyRule,
  formatSynergyBeamDetail,
  getItemSetTags,
  summarizeSynergyBeamLabel,
} from '../backpackVisualHelpers';

describe('backpackVisualHelpers (Tooltip & 7x7 Grid Hover Insights)', () => {
  it('identifies mergeTwinIds, synergyPartnerIds, and valid synergyTargetCells across 1x1, 1x2, 1x3, 2x2, and L shapes without mutating grid', () => {
    const gridSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'grid_sword');
    const gridArmor = createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'grid_armor');

    // Place 1x2 Sword vertically at (2, 2)-(3, 2) and 1x2 Armor horizontally at (5, 4)-(5, 5)
    let grid = placeItem(createEmptyGrid(), gridSword, 2, 2, 0);
    grid = placeItem(grid, gridArmor, 5, 4, 90);
    const snapshotBefore = JSON.stringify(grid);

    // 1. Hover 1x2 Sword twin in Loot Tray -> matches grid_sword as mergeTwin, zero synergy partners on weapon-only board
    const traySwordTwin = createItemInstance(ITEMS_BY_ID.knight_broadsword, 'common', 'tray_sword');
    const swordInsights = computeHoveredItemBoardInsights(grid, traySwordTwin, 'tray');
    expect(swordInsights.activeFocusItemId).toBeNull();
    expect([...swordInsights.mergeTwinIds]).toEqual(['grid_sword']);
    expect(swordInsights.synergyPartnerIds.size).toBe(0);
    expect(swordInsights.synergyTargetCells.size).toBe(0);

    // 2. Hover 1x1 Flame Relic (ember_stone) -> synergizes ONLY with Weapon (grid_sword), highlights all 6 orthogonal neighbor cells around (2,2)-(3,2)
    const trayEmber1x1 = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'tray_ember');
    const emberInsights = computeHoveredItemBoardInsights(grid, trayEmber1x1, 'tray');
    expect([...emberInsights.synergyPartnerIds]).toEqual(['grid_sword']);
    expect(emberInsights.mergeTwinIds.size).toBe(0);
    expect(emberInsights.synergyTargetCells).toEqual(
      new Set(['1,2', '4,2', '2,1', '2,3', '3,1', '3,3']),
    );

    // 3. Hover L-shape Bastion Relic (bastion_idol) -> synergizes ONLY with Armor (grid_armor at (5,4)-(5,5))
    const trayBastionL = createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'tray_bastion');
    const bastionInsights = computeHoveredItemBoardInsights(grid, trayBastionL, 'tray');
    expect([...bastionInsights.synergyPartnerIds]).toEqual(['grid_armor']);
    expect(bastionInsights.synergyTargetCells.has('4,4')).toBe(true);
    expect(bastionInsights.synergyTargetCells.has('4,5')).toBe(true);
    expect(bastionInsights.synergyTargetCells.has('5,3')).toBe(true);
    expect(bastionInsights.synergyTargetCells.has('5,6')).toBe(true);

    // 4. Hover 1x3 Greatsword when an L-shape Frost Relic is on the grid
    const gridFrostL = createItemInstance(ITEMS_BY_ID.frost_hook, 'uncommon', 'grid_frost');
    const gridWithFrost = placeItem(grid, gridFrostL, 0, 0, 0);
    const trayGreatsword1x3 = createItemInstance(
      ITEMS_BY_ID.obsidian_greatsword,
      'rare',
      'tray_gs',
    );
    const gsInsights = computeHoveredItemBoardInsights(gridWithFrost, trayGreatsword1x3, 'tray');
    expect([...gsInsights.synergyPartnerIds]).toEqual(['grid_frost']);
    expect(gsInsights.synergyTargetCells.size).toBeGreaterThan(0);

    // 5. Verify 2x2 Titan Core respects fit geometry: trap a single 1x1 hole at (0, 1) surrounded by blockers
    let tightGrid = createEmptyGrid();
    tightGrid = placeItem(
      tightGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'corner_sword'),
      0,
      0,
      0, // occupies (0,0) and (1,0)
    );
    // Block (0,2)-(1,2) and (1,1) so (0,1) is an isolated 1x1 pocket, while (2,0) below the sword has wide open 2x2 space
    tightGrid = placeItem(
      tightGrid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'common', 'blocker_right'),
      0,
      2,
      0, // occupies (0,2) and (1,2) — note: Titan Core also synergizes with armor! Use another weapon as blocker so only sword/weapons tested around (0,1)
    );
    // Replace with weapon blockers so synergy partners are strictly weapons
    let pocketGrid = createEmptyGrid();
    pocketGrid = placeItem(
      pocketGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'w_left'),
      0,
      0,
      0, // (0,0), (1,0)
    );
    pocketGrid = placeItem(
      pocketGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'w_right'),
      0,
      2,
      0, // (0,2), (1,2)
    );
    pocketGrid = placeItem(
      pocketGrid,
      createItemInstance(ITEMS_BY_ID.rogue_dagger, 'common', 'w_mid'),
      1,
      1,
      0, // (1,1), (2,1)
    );
    // Cell (0,1) is now an isolated 1x1 empty pocket surrounded by weapons!
    // 1x1 Flame Relic CAN fit in (0,1):
    const pocket1x1 = computeHoveredItemBoardInsights(pocketGrid, trayEmber1x1, 'tray');
    expect(pocket1x1.synergyTargetCells.has('0,1')).toBe(true);

    // 2x2 Titan Core CANNOT fit in the 1x1 pocket (0,1), but CAN fit in open space e.g. (2,0)/(3,0) or (0,3)/(1,3):
    const trayTitan2x2 = createItemInstance(ITEMS_BY_ID.titan_core, 'epic', 'tray_titan');
    const pocket2x2 = computeHoveredItemBoardInsights(pocketGrid, trayTitan2x2, 'tray');
    expect(pocket2x2.synergyPartnerIds.size).toBe(3);
    expect(pocket2x2.synergyTargetCells.has('0,1')).toBe(false);
    expect(pocket2x2.synergyTargetCells.has('0,3')).toBe(true);
    expect(pocket2x2.synergyTargetCells.has('1,3')).toBe(true);

    // Grid immutability check
    expect(JSON.stringify(grid)).toBe(snapshotBefore);
  });

  it('returns empty sets cleanly for non-compatible items, legendary non-mergeables, or null hover', () => {
    let grid = createEmptyGrid();
    const legSwordGrid = createItemInstance(ITEMS_BY_ID.iron_sword, 'legendary', 'leg_1');
    const bastionGrid = createItemInstance(ITEMS_BY_ID.bastion_idol, 'rare', 'bastion_1');
    grid = placeItem(grid, legSwordGrid, 0, 0, 0);
    grid = placeItem(grid, bastionGrid, 0, 3, 0);

    // Legendary sword in tray cannot merge with legendary sword on grid, nor synergize with Armor-only Bastion Idol
    const legSwordTray = createItemInstance(ITEMS_BY_ID.iron_sword, 'legendary', 'leg_2');
    const res = computeHoveredItemBoardInsights(grid, legSwordTray, 'tray');
    expect(res.mergeTwinIds.size).toBe(0);
    expect(res.synergyPartnerIds.size).toBe(0);
    expect(res.synergyTargetCells.size).toBe(0);

    // Null focus returns empty sets
    const emptyRes = computeHoveredItemBoardInsights(grid, null, null);
    expect(emptyRes.activeFocusItemId).toBeNull();
    expect(emptyRes.mergeTwinIds.size).toBe(0);
    expect(emptyRes.synergyPartnerIds.size).toBe(0);
    expect(emptyRes.synergyTargetCells.size).toBe(0);
  });

  it('formats weapon/relic tooltip stats, live 2-piece set progress, and concise beam chips', () => {
    const staff = createItemInstance(ITEMS_BY_ID.arcane_staff, 'epic', 'staff_1');
    const staffStats = buildTooltipPrimaryStats(staff);
    expect(staffStats.map((s) => s.label)).toEqual(['DMG', 'SPD', 'DPS', 'STAGGER', 'CHARGE']);
    expect(formatConciseSynergyRule(staff)).toContain('+5% Elemental Proc');

    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'f1'),
      0,
      0,
      0,
    );
    const secondFlame = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'f2');
    const tagsBefore = getItemSetTags(secondFlame, grid);
    expect(tagsBefore).toEqual([
      { label: 'FLAME SET', currentCount: 1, targetCount: 2, isComplete: false },
    ]);

    grid = placeItem(grid, secondFlame, 0, 1, 0);
    const tagsAfter = getItemSetTags(secondFlame, grid);
    expect(tagsAfter).toEqual([
      { label: 'FLAME SET', currentCount: 2, targetCount: 2, isComplete: true },
    ]);

    expect(formatSynergyBeamDetail('+9% Weapon DMG')).toBe('+9% Weapon DMG');
    expect(formatSynergyBeamDetail('+4.5% Weapon DMG')).toBe('+4.5% Weapon DMG');
    expect(formatSynergyBeamDetail('+15% Armor & HP')).toBe('+15% Armor & Max HP');
    expect(formatSynergyBeamDetail('+0.15x Punish & +4% Crit')).toBe('+0.15× Punish • +4% Crit');
    expect(formatSynergyBeamDetail('+5% Elemental Trigger')).toBe('+5% Elem. Proc');
    expect(summarizeSynergyBeamLabel('+0.15x Punish DMG')).toBe('+0.15× Punish DMG');

    // Beam hover hit-test selects the hovered beam shaft/midpoint without stealing item-center hovers
    const beams = [
      { key: 'prism::sword_left', x1: 250, y1: 150, x2: 50, y2: 100 },
      { key: 'prism::sword_right', x1: 250, y1: 150, x2: 350, y2: 100 },
    ];
    expect(findHoveredSynergyBeam(150, 125, beams)?.key).toBe('prism::sword_left');
    expect(findHoveredSynergyBeam(300, 125, beams)?.key).toBe('prism::sword_right');
    // Hovering right on Item A's center (50, 100) stays reserved for the item tooltip (null beam)
    expect(findHoveredSynergyBeam(50, 100, beams)).toBeNull();
    expect(findHoveredSynergyBeam(500, 500, beams)).toBeNull();
  });
});
