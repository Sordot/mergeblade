import { describe, expect, it } from 'vitest';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../../data/classes';
import { ENEMIES_BY_ID, getWaveEnemyDefinitions } from '../../data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../../data/items';
import {
  MAX_BLOCK_WINDOW_BONUS_SEC,
  MAX_PLAYER_CRIT_CHANCE,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createDefaultMetaProfile,
  createEmptyGrid,
  createItemInstance,
  getSalvageValue,
  isHeroClassUnlocked,
  placeItem,
  pressPlayerDefend,
  recordRunVictory,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  tickCombat,
  unlockHeroClassWithKey,
} from '../index';

describe('Playable Hero Classes (Slice 2.5)', () => {
  it('defines 3 valid classes whose starter gear and companions all exist in the catalog', () => {
    expect(HERO_CLASSES).toHaveLength(3);
    for (const heroClass of HERO_CLASSES) {
      expect(ITEMS_BY_ID[heroClass.starterWeaponId]).toBeDefined();
      expect(ITEMS_BY_ID[heroClass.starterRelicId]).toBeDefined();
      expect(COMPANIONS_BY_ID[heroClass.starterCompanionId]).toBeDefined();
    }
    expect(HERO_CLASSES_BY_ID.vanguard.starterWeaponId).toBe('iron_sword');
    expect(HERO_CLASSES_BY_ID.vanguard.starterRelicId).toBe('bastion_idol');
    expect(HERO_CLASSES_BY_ID.vanguard.starterCompanionId).toBe('ember_fox');
  });

  it('applies Vanguard Iron Guard (+10% Max HP, +0.05s Perfect Defend window) while strictly obeying the 0.15s hard cap', () => {
    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'w1'),
      0,
      0,
      0,
    );
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'r1'),
      1,
      2,
      0,
    );

    const baseline = computePlayerLoadout(grid);
    const vanguard = computePlayerLoadout(grid, 'vanguard');

    expect(vanguard.maxHp).toBe(Math.round(baseline.maxHp * 1.1));
    expect(vanguard.blockWindowBonusSec).toBeCloseTo(baseline.blockWindowBonusSec + 0.05, 3);

    // Hard cap compliance when stacked with huge blockWindow affixes
    let stacked = createEmptyGrid();
    for (let i = 0; i < 6; i++) {
      stacked = placeItem(
        stacked,
        createItemInstance(ITEMS_BY_ID.ember_stone, 'legendary', `blk_${i}`, [
          { type: 'blockWindow', value: 0.1, label: '+Block Window' },
        ]),
        0,
        i,
        0,
      );
    }
    const cappedVanguard = computePlayerLoadout(stacked, 'vanguard');
    expect(cappedVanguard.blockWindowBonusSec).toBe(MAX_BLOCK_WINDOW_BONUS_SEC);
    expect(cappedVanguard.blockWindowBonusSec).toBeLessThanOrEqual(0.15);
  });

  it('applies Skirmisher Shadowstep (+8% Crit capped at 0.75, +20% Special charge on Perfect Defend)', () => {
    const empty = createEmptyGrid();
    const baseline = computePlayerLoadout(empty);
    const skirmisher = computePlayerLoadout(empty, 'skirmisher');

    expect(skirmisher.critChance).toBeCloseTo(baseline.critChance + 0.08, 3);
    expect(skirmisher.perfectDodgeSpecialChargeBonusRatio).toBeCloseTo(0.2, 3);

    // Crit cap check
    let critGrid = createEmptyGrid();
    for (let i = 0; i < 6; i++) {
      critGrid = placeItem(
        critGrid,
        createItemInstance(ITEMS_BY_ID.ember_stone, 'legendary', `crt_${i}`, [
          { type: 'critChance', value: 0.25, label: '+Crit Chance' },
        ]),
        0,
        i,
        0,
      );
    }
    expect(computePlayerLoadout(critGrid, 'skirmisher').critChance).toBe(MAX_PLAYER_CRIT_CHANCE);

    // Live combat verification: Perfect Defend grants 38 Special charge for Skirmisher (Math.round(32 * 1.2)) vs 32 baseline
    const boar = ENEMIES_BY_ID.dire_boar;
    const runPerfectDefend = (loadout: ReturnType<typeof computePlayerLoadout>) => {
      let state = createCombatState(loadout, createCompanionSystem([]), 1, [boar]);
      state = spawnCombatEnemy(state, boar, 0);
      let guard = 0;
      while (state.enemy?.phase !== 'telegraph' && guard < 30) {
        state = tickCombat(state, 0.05, () => 0.1).state;
        guard += 1;
      }
      expect(state.enemy?.phase).toBe('telegraph');
      expect(state.enemy?.currentDefenseType).toBe('timed_defend');
      // Advance inside the 0.28s Perfect Defend window (~0.12s before impact)
      while (
        state.enemy?.phase === 'telegraph' &&
        state.enemy.phaseDurationSec - state.enemy.phaseElapsedSec > 0.13
      ) {
        const rem = state.enemy.phaseDurationSec - state.enemy.phaseElapsedSec;
        const step = Math.min(0.05, Math.max(0.01, rem - 0.12));
        state = tickCombat(state, step, () => 0.1).state;
      }
      state = pressPlayerDefend(state).state;
      const step1 = tickCombat(state, 0.08, () => 0.1);
      const step2 = tickCombat(step1.state, 0.08, () => 0.1);
      const allEvents = [...step1.events, ...step2.events];
      expect(allEvents.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
      return step2.state.player.specialCharge;
    };

    const baseSpecial = runPerfectDefend(baseline);
    const skirmSpecial = runPerfectDefend(skirmisher);
    expect(baseSpecial).toBe(32);
    expect(skirmSpecial).toBe(Math.round(32 * 1.2));
  });

  it('applies Runesmith Master Crafter (+25 starting Scrap, +15% Salvage) and unlocks via Twilight Road clear or 1 Key', () => {
    const runesmith = HERO_CLASSES_BY_ID.runesmith;
    expect(runesmith.passive.startingScrapBonus).toBe(25);

    const rareItem = createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 's1');
    expect(getSalvageValue(rareItem)).toBe(60);
    expect(getSalvageValue(rareItem, 'vanguard')).toBe(60);
    expect(getSalvageValue(rareItem, 'runesmith')).toBe(Math.round(60 * 1.15));

    // Unlock rules: locked initially -> unlocks via 1 Ascension Key OR Twilight Road clear
    const freshMeta = createDefaultMetaProfile();
    expect(isHeroClassUnlocked(freshMeta, 'vanguard')).toBe(true);
    expect(isHeroClassUnlocked(freshMeta, 'skirmisher')).toBe(true);
    expect(isHeroClassUnlocked(freshMeta, 'runesmith')).toBe(false);

    // Insufficient keys rejected
    const failed = unlockHeroClassWithKey(freshMeta, 'runesmith');
    expect(failed.ok).toBe(false);

    // Spending 1 Ascension Key unlocks Runesmith
    const withKey = { ...freshMeta, ascensionKeys: 1 };
    const unlockedByKey = unlockHeroClassWithKey(withKey, 'runesmith');
    expect(unlockedByKey.ok).toBe(true);
    if (unlockedByKey.ok) {
      expect(unlockedByKey.profile.ascensionKeys).toBe(0);
      expect(isHeroClassUnlocked(unlockedByKey.profile, 'runesmith')).toBe(true);
    }

    // Clearing Twilight Road also unlocks Runesmith & records cleared class
    const cleared = recordRunVictory(
      freshMeta,
      'twilight_road',
      0,
      {
        wavesCleared: 5,
        enemiesDefeated: 25,
        perfectParries: 8,
        perfectDodges: 7,
        guardCrushes: 0,
        highestRarity: 'epic',
        ascensionKeysEarned: 1,
        legendariesForged: 0,
      },
      'skirmisher',
    );
    expect(isHeroClassUnlocked(cleared, 'runesmith')).toBe(true);
    expect(cleared.clearedClassIds).toContain('skirmisher');
  });

  it('kills pure Greedy Mash on Wave 1 across all 3 Hero Classes (Slice 3.0 lethality gate)', () => {
    for (const heroClass of HERO_CLASSES) {
      let grid = createEmptyGrid();
      grid = placeItem(
        grid,
        createItemInstance(ITEMS_BY_ID[heroClass.starterWeaponId], 'common', 'sw'),
        0,
        0,
        0,
      );
      grid = placeItem(
        grid,
        createItemInstance(ITEMS_BY_ID[heroClass.starterRelicId], 'common', 'sr'),
        heroClass.id === 'vanguard' ? 1 : 0,
        heroClass.id === 'vanguard' ? 2 : 1,
        0,
      );
      const loadout = computePlayerLoadout(grid, heroClass.id);
      const companions = createCompanionSystem([
        createCompanionFromTemplate(
          COMPANIONS_BY_ID[heroClass.starterCompanionId],
          'common',
          'sc',
          1,
        ),
      ]);

      let seed = 42069;
      const rng = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));
      state = setPlayerAttackHeld(state, true, rng).state;

      for (let frame = 0; frame < 60 * 35; frame++) {
        if (state.status !== 'fighting' && state.status !== 'wave_outro') break;
        state = tickCombat(state, 1 / 60, rng).state;
      }
      expect(state.status).toBe('defeated');
    }
  });
});
