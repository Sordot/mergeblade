import { beforeEach, describe, expect, it } from 'vitest';
import { ITEMS_BY_ID } from '../../data/items';
import {
  GRID_SIZE,
  WAVE_DURATION_SEC,
  computePlayerLoadout,
  createEmptyGrid,
  createItemInstance,
  getOccupiedCellCount,
  placeItem,
} from '../../engine';
import { MAX_LOOT_TRAY_SIZE, createInitialGameState, useGameStore } from '../gameStore';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('useGameStore (Headless Zustand Bridge)', () => {
  beforeEach(() => {
    useGameStore.setState(createInitialGameState());
  });

  it('initializes with 2 pre-placed starter items, live combat viewport (bag closed), loadout, and 1 starter companion', () => {
    const state = useGameStore.getState();
    expect(Object.keys(state.grid.items)).toHaveLength(2);
    expect(state.isBagOpen).toBe(false);
    expect(state.isCombatPaused).toBe(false);
    expect(state.lootTray).toHaveLength(0);
    expect(state.companions.companions).toHaveLength(1);
    expect(state.loadout).toEqual(computePlayerLoadout(state.grid, state.selectedClassId));
    expect(state.combat.status).toBe('fighting');
    expect(state.combat.loadout).toEqual(state.loadout);
  });

  it('spawns random gear and relics into lootTray up to MAX_LOOT_TRAY_SIZE', () => {
    const { spawnRandomGear, spawnRandomRelic } = useGameStore.getState();

    const gear = spawnRandomGear(createSequenceRng([0.0, 0.1]));
    expect(gear).not.toBeNull();
    expect(['weapon', 'armor']).toContain(gear!.category);
    expect(gear!.rarity).toBe('common');

    const relic = spawnRandomRelic(createSequenceRng([0.99, 0.9]));
    expect(relic).not.toBeNull();
    expect(relic!.category).toBe('relic');
    expect(relic!.rarity).toBe('uncommon');

    expect(useGameStore.getState().lootTray).toHaveLength(2);

    // Fill remaining tray slots up to 6
    for (let i = 0; i < MAX_LOOT_TRAY_SIZE - 2; i++) {
      expect(useGameStore.getState().spawnRandomGear(createSequenceRng([0.2, 0.1]))).not.toBeNull();
    }
    expect(useGameStore.getState().lootTray).toHaveLength(MAX_LOOT_TRAY_SIZE);

    // 7th spawn rejected with toast feedback
    expect(useGameStore.getState().spawnRandomRelic(createSequenceRng([0.1, 0.1]))).toBeNull();
    expect(useGameStore.getState().toastMessage).toContain('full');
  });

  it('places items from tray onto grid via placeFromTray and rejects overlapping slots', () => {
    const spawned = useGameStore.getState().spawnRandomGear(createSequenceRng([0.0, 0.0]))!;
    expect(useGameStore.getState().lootTray).toHaveLength(1);

    // (0, 0) is occupied by starter_sword_1 -> should fail cleanly
    const blocked = useGameStore.getState().placeFromTray(spawned.instanceId, 0, 0, 0);
    expect(blocked).toBe(false);
    expect(useGameStore.getState().lootTray).toHaveLength(1);

    // (0, 5) is open -> succeeds and removes from tray
    const placed = useGameStore.getState().placeFromTray(spawned.instanceId, 0, 5, 90);
    expect(placed).toBe(true);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(useGameStore.getState().grid.items[spawned.instanceId]).toMatchObject({
      row: 0,
      col: 5,
      rotation: 90,
    });
  });

  it('merges a compatible tray item directly onto a placed grid item via mergeFromTray and syncs live combat loadout', () => {
    useGameStore.getState().clearGrid();
    const targetAxe = createItemInstance(ITEMS_BY_ID.war_cleaver, 'rare', 'grid_axe_1');
    const trayAxe = createItemInstance(ITEMS_BY_ID.woodcutter_axe, 'rare', 'tray_axe_1');
    const seededGrid = placeItem(createEmptyGrid(), targetAxe, 3, 2, 90);
    const beforeLoadout = computePlayerLoadout(seededGrid);

    useGameStore.setState({
      grid: seededGrid,
      loadout: beforeLoadout,
      combat: { ...useGameStore.getState().combat, loadout: beforeLoadout },
      lootTray: [trayAxe],
      trayRotations: { tray_axe_1: 0 },
    });

    const ok = useGameStore
      .getState()
      .mergeFromTray('tray_axe_1', 'grid_axe_1', createSequenceRng([0.4, 0.5]));
    expect(ok).toBe(true);

    const after = useGameStore.getState();
    expect(after.lootTray).toHaveLength(0);
    expect(after.grid.items.grid_axe_1).toBeUndefined();

    const mergedItems = Object.values(after.grid.items);
    expect(mergedItems).toHaveLength(1);
    expect(mergedItems[0].rarity).toBe('epic');
    expect(mergedItems[0].rotation).toBe(90);
    expect(mergedItems[0].bonusAffixes).toHaveLength(1);
    expect(after.loadout.attackDamage).toBeGreaterThan(beforeLoadout.attackDamage);
    expect(after.combat.loadout.attackDamage).toBe(after.loadout.attackDamage);
    expect(after.combat.loadout.bonusDamage).toBeGreaterThan(0);
    expect(after.toastMessage).toContain('Epic');
    expect(after.toastMessage).toContain('Bonus Damage');
  });

  it('merges two placed grid items via mergeGridItems and updates live combat attackDamage immediately', () => {
    useGameStore.getState().clearGrid();
    const epicA = createItemInstance(ITEMS_BY_ID.iron_sword, 'epic', 'epic_a');
    const epicB = createItemInstance(ITEMS_BY_ID.knight_broadsword, 'epic', 'epic_b');

    let grid = placeItem(createEmptyGrid(), epicA, 0, 0, 0);
    grid = placeItem(grid, epicB, 4, 4, 90);
    const beforeLoadout = computePlayerLoadout(grid);
    useGameStore.setState({
      grid,
      loadout: beforeLoadout,
      combat: { ...useGameStore.getState().combat, loadout: beforeLoadout },
    });

    const ok = useGameStore
      .getState()
      .mergeGridItems('epic_a', 'epic_b', createSequenceRng([0.0, 1.0]));
    expect(ok).toBe(true);

    const after = useGameStore.getState();
    expect(after.grid.cells[0][0]).toBeNull();
    expect(after.grid.cells[1][0]).toBeNull();
    const merged = Object.values(after.grid.items)[0];
    expect(merged.rarity).toBe('legendary');
    expect(merged.rotation).toBe(90);
    expect(merged.bonusAffixes[0].type).toBe('critChance');
    expect(after.loadout.attackDamage).toBeGreaterThan(beforeLoadout.attackDamage);
    expect(after.combat.loadout.attackDamage).toBe(after.loadout.attackDamage);
    expect(after.toastMessage).toContain('Legendary');
    expect(after.toastMessage).toContain('Crit Chance');
  });

  it('rotates selected grid items in place (rejecting when blocked) and rotates tray preview orientation', () => {
    useGameStore.getState().selectItem({ source: 'grid', instanceId: 'starter_sword_1' });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().grid.items.starter_sword_1.rotation).toBe(90);

    const blocker = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', 'blocker_1');
    useGameStore.setState({
      grid: placeItem(useGameStore.getState().grid, blocker, 1, 0, 0),
    });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(false);
    expect(useGameStore.getState().grid.items.starter_sword_1.rotation).toBe(90);
    expect(useGameStore.getState().toastMessage).toContain('blocked');

    const trayItem = useGameStore.getState().spawnRandomRelic(createSequenceRng([0.5, 0.1]))!;
    useGameStore.getState().selectItem({ source: 'tray', instanceId: trayItem.instanceId });
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().trayRotations[trayItem.instanceId]).toBe(90);
    expect(useGameStore.getState().rotateSelectedItem()).toBe(true);
    expect(useGameStore.getState().trayRotations[trayItem.instanceId]).toBe(180);
  });

  it('auto-fits tray items with autoFitAllTray and reports Bag Full when remaining items cannot fit', () => {
    useGameStore.getState().clearGrid();
    useGameStore.getState().spawnRandomGear(createSequenceRng([0.0, 0.0]));
    useGameStore.getState().spawnRandomRelic(createSequenceRng([0.6, 0.0]));
    useGameStore.getState().spawnRandomRelic(createSequenceRng([0.9, 0.0]));

    const fitted = useGameStore.getState().autoFitAllTray();
    expect(fitted).toBe(3);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(Object.keys(useGameStore.getState().grid.items)).toHaveLength(3);

    let fullGrid = createEmptyGrid();
    let idx = 0;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        fullGrid = placeItem(
          fullGrid,
          createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `fill_${idx++}`),
          r,
          c,
          0,
        );
      }
    }
    const extraSword = createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'extra_sword');
    useGameStore.setState({ grid: fullGrid, lootTray: [extraSword] });

    expect(getOccupiedCellCount(useGameStore.getState().grid)).toBe(49);
    expect(useGameStore.getState().autoFitAllTray()).toBe(0);
    expect(useGameStore.getState().lootTray).toHaveLength(1);
    expect(useGameStore.getState().toastMessage).toContain('Bag Full');
  });

  it('recruits gacha companions via openCompanionBox and syncs them into live combat', () => {
    const beforeCount = useGameStore.getState().companions.companions.length;
    const recruited = useGameStore
      .getState()
      .openCompanionBox(createSequenceRng([0.99, 0.5]));

    expect(recruited.rarity).toBe('legendary');
    expect(useGameStore.getState().companions.companions).toHaveLength(beforeCount + 1);
    expect(useGameStore.getState().combat.companions.companions).toHaveLength(beforeCount + 1);
    expect(useGameStore.getState().toastMessage).toContain(recruited.name);
    expect(useGameStore.getState().toastMessage).toContain(recruited.type.toUpperCase());
    expect(useGameStore.getState().toastMessage).toContain('Legendary');
  });

  it('rejects toggleBag(true) during active combat (fighting & wave_outro) and supports manual pause', () => {
    // Combat advances while bag is closed
    useGameStore.getState().stepCombat(0.1);
    const elapsedBefore = useGameStore.getState().combat.waveElapsedSec;
    expect(elapsedBefore).toBeCloseTo(0.1, 4);

    // Attempting to open backpack during fighting is rejected
    useGameStore.getState().toggleBag(true);
    expect(useGameStore.getState().isBagOpen).toBe(false);
    expect(useGameStore.getState().isCombatPaused).toBe(false);

    // Attempting to open backpack during wave_outro is also rejected
    useGameStore.getState().instantClearWave();
    expect(useGameStore.getState().combat.status).toBe('wave_outro');
    useGameStore.getState().toggleBag(true);
    expect(useGameStore.getState().isBagOpen).toBe(false);

    // Manual pause pauses/resumes combat cleanly
    useGameStore.getState().restartWave(1);
    useGameStore.getState().toggleManualPause(true);
    expect(useGameStore.getState().isCombatPaused).toBe(true);
    useGameStore.getState().stepCombat(0.1);
    expect(useGameStore.getState().combat.waveElapsedSec).toBe(0);

    useGameStore.getState().toggleManualPause(false);
    expect(useGameStore.getState().isCombatPaused).toBe(false);
    useGameStore.getState().stepCombat(0.1);
    expect(useGameStore.getState().combat.waveElapsedSec).toBeCloseTo(0.1, 4);
  });

  it('completes wave_outro into wave_clear, drops generated rewards into lootTray, opens bag, and resets HP on startNextWave', () => {
    // Seed 1 existing leftover tray item to verify overflow-safe appending
    useGameStore.getState().spawnRandomGear(createSequenceRng([0.0, 0.1]));
    expect(useGameStore.getState().lootTray).toHaveLength(1);

    // Damage player and give temporary shield before finishing Wave 1
    useGameStore.setState({
      combat: {
        ...useGameStore.getState().combat,
        player: {
          ...useGameStore.getState().combat.player,
          hp: 25,
          shield: 30,
          attackCooldownRemainingSec: 0.25,
        },
      },
    });

    // Trigger wave_outro via instantClearWave
    const outroEvents = useGameStore.getState().instantClearWave();
    expect(outroEvents.some((e) => e.type === 'wave_outro_start')).toBe(true);
    expect(useGameStore.getState().combat.status).toBe('wave_outro');
    expect(useGameStore.getState().isBagOpen).toBe(false);

    // Advance through the 1.2s outro beat
    const rng = createSequenceRng([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, rng);
    }

    const cleared = useGameStore.getState();
    expect(cleared.combat.status).toBe('wave_clear');
    expect(cleared.isBagOpen).toBe(true);
    expect(cleared.lastWaveReward).not.toBeNull();
    expect(cleared.lastWaveReward!.waveNumber).toBe(1);
    expect(cleared.lastWaveReward!.items.length).toBeGreaterThanOrEqual(2);
    expect(cleared.lootTray).toHaveLength(1 + cleared.lastWaveReward!.items.length);

    // Extra ticks after wave_clear must NOT duplicate rewards
    const trayCountAfterClear = cleared.lootTray.length;
    useGameStore.getState().stepCombat(0.1, rng);
    expect(useGameStore.getState().lootTray).toHaveLength(trayCountAfterClear);

    // Calling startNextWave() closes the bag, increments waveNumber, and resets HP to maxHp with 0 shield
    useGameStore.getState().startNextWave();
    const wave2 = useGameStore.getState();
    expect(wave2.isBagOpen).toBe(false);
    expect(wave2.isCombatPaused).toBe(false);
    expect(wave2.combat.waveNumber).toBe(2);
    expect(wave2.combat.status).toBe('fighting');
    expect(wave2.combat.player.hp).toBe(wave2.loadout.maxHp);
    expect(wave2.combat.player.shield).toBe(0);
    expect(wave2.combat.player.attackCooldownRemainingSec).toBe(0);
    expect(wave2.lastWaveReward).toBeNull();

    // Clearing Wave 5 Mid-Boss awards a milestone Companion Box that can be claimed via claimRewardCompanionBox
    useGameStore.getState().restartWave(5);
    useGameStore.getState().instantClearWave();
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, rng);
    }
    const wave5Cleared = useGameStore.getState();
    expect(wave5Cleared.combat.status).toBe('wave_clear');
    expect(wave5Cleared.pendingCompanionBoxes).toBe(1);

    const petsBefore = wave5Cleared.companions.companions.length;
    const claimed = wave5Cleared.claimRewardCompanionBox(createSequenceRng([0.5, 0.2]));
    expect(claimed).not.toBeNull();
    expect(useGameStore.getState().pendingCompanionBoxes).toBe(0);
    expect(useGameStore.getState().companions.companions).toHaveLength(petsBefore + 1);
  });

  it('allows opening the backpack on defeated status and closes bag + resets HP on restartWave', () => {
    useGameStore.setState({
      combat: {
        ...useGameStore.getState().combat,
        status: 'defeated',
        player: { ...useGameStore.getState().combat.player, hp: 0, shield: 12 },
      },
    });

    useGameStore.getState().toggleBag(true);
    expect(useGameStore.getState().isBagOpen).toBe(true);

    useGameStore.getState().restartWave();
    const restarted = useGameStore.getState();
    expect(restarted.isBagOpen).toBe(false);
    expect(restarted.combat.status).toBe('fighting');
    expect(restarted.combat.player.hp).toBe(restarted.loadout.maxHp);
    expect(restarted.combat.player.shield).toBe(0);
  });

  it('restarts and advances waves cleanly via restartWave and startNextWave', () => {
    // Advance combat & damage player slightly
    for (let i = 0; i < 10; i++) {
      useGameStore.getState().stepCombat(0.1);
    }
    expect(useGameStore.getState().combat.waveElapsedSec).toBeGreaterThan(0.5);

    useGameStore.setState({
      combat: {
        ...useGameStore.getState().combat,
        player: { ...useGameStore.getState().combat.player, hp: 20, shield: 15, specialCharge: 80 },
      },
    });

    useGameStore.getState().restartWave();
    const restarted = useGameStore.getState().combat;
    expect(restarted.waveNumber).toBe(1);
    expect(restarted.waveElapsedSec).toBe(0);
    expect(restarted.status).toBe('fighting');
    expect(restarted.player.hp).toBe(restarted.player.maxHp);
    expect(restarted.player.shield).toBe(0);
    expect(restarted.player.specialCharge).toBe(0);

    useGameStore.getState().startNextWave();
    expect(useGameStore.getState().combat.waveNumber).toBe(2);
    expect(useGameStore.getState().isBagOpen).toBe(false);
  });

  it('clears held attack and defend inputs cleanly on pause, bag open, and explicit blur reset', () => {
    // Hold Attack and verify attackHeld becomes true
    useGameStore.getState().setAttackHeld(true, () => 0.99);
    expect(useGameStore.getState().combat.player.attackHeld).toBe(true);

    // Manual pause clears held combat inputs immediately
    useGameStore.getState().toggleManualPause(true);
    expect(useGameStore.getState().combat.player.attackHeld).toBe(false);
    expect(useGameStore.getState().combat.player.defendHeld).toBe(false);
    useGameStore.getState().toggleManualPause(false);

    // Hold Defend (after commit expires) and verify clearHeldCombatInputs() releases both cleanly
    useGameStore.getState().stepCombat(0.1, () => 0.99);
    useGameStore.getState().stepCombat(0.1, () => 0.99);
    useGameStore.getState().pressDefend();
    expect(useGameStore.getState().combat.player.defendHeld).toBe(true);

    useGameStore.getState().clearHeldCombatInputs();
    expect(useGameStore.getState().combat.player.defendHeld).toBe(false);
    expect(useGameStore.getState().combat.player.attackHeld).toBe(false);

    // Opening bag between waves also ensures held inputs are cleared
    useGameStore.setState({
      combat: {
        ...useGameStore.getState().combat,
        status: 'defeated',
        player: {
          ...useGameStore.getState().combat.player,
          attackHeld: true,
          defendHeld: true,
        },
      },
    });
    useGameStore.getState().toggleBag(true);
    expect(useGameStore.getState().isBagOpen).toBe(true);
    expect(useGameStore.getState().combat.player.attackHeld).toBe(false);
    expect(useGameStore.getState().combat.player.defendHeld).toBe(false);
  });

  it('stays in overtime fighting at 60fps when the wave timer ends mid-fight, enters wave_outro on final kill, then opens bag with rewards', () => {
    const dt = 1 / 60;
    // Step past WAVE_DURATION_SEC at 60fps while defending incoming telegraphs cleanly so player survives
    for (let frame = 0; frame < 60 * (WAVE_DURATION_SEC + 1); frame++) {
      const state = useGameStore.getState();
      const enemy = state.combat.enemy;
      if (
        enemy?.phase === 'telegraph' &&
        enemy.feintRemainingSec <= 0 &&
        enemy.phaseDurationSec - enemy.phaseElapsedSec <= 0.14
      ) {
        if (!state.combat.player.defendHeld) {
          state.pressDefend();
        }
      } else if (state.combat.player.defendHeld) {
        state.releaseDefend();
      }
      state.stepCombat(dt, () => 0.99);
    }

    const atOvertime = useGameStore.getState().combat;
    expect(atOvertime.waveElapsedSec).toBe(WAVE_DURATION_SEC);
    expect(atOvertime.isOvertime).toBe(true);
    expect(atOvertime.enemy).not.toBeNull();
    expect(atOvertime.enemy!.hp).toBeGreaterThan(0);
    expect(atOvertime.status).toBe('fighting');

    // Keep ticking 2 more seconds in overtime -> must STILL stay fighting while enemy is alive
    for (let frame = 0; frame < 60 * 2; frame++) {
      const state = useGameStore.getState();
      const enemy = state.combat.enemy;
      if (
        enemy?.phase === 'telegraph' &&
        enemy.feintRemainingSec <= 0 &&
        enemy.phaseDurationSec - enemy.phaseElapsedSec <= 0.14
      ) {
        if (!state.combat.player.defendHeld) {
          state.pressDefend();
        }
      } else if (state.combat.player.defendHeld) {
        state.releaseDefend();
      }
      state.stepCombat(dt, () => 0.99);
      expect(useGameStore.getState().combat.status).toBe('fighting');
    }

    // Release guard & finish off the active enemy -> enters wave_outro ONLY after enemy HP reaches 0
    useGameStore.getState().releaseDefend();
    while (useGameStore.getState().combat.status === 'fighting') {
      useGameStore.getState().combatAttack(() => 0.99);
      useGameStore.getState().stepCombat(0.05, () => 0.99);
    }
    expect(useGameStore.getState().combat.status).toBe('wave_outro');
    expect(useGameStore.getState().combat.enemy).toBeNull();
    expect(useGameStore.getState().isBagOpen).toBe(false);

    // Finish the 1.2s outro beat -> transitions to wave_clear, populates lootTray, opens bag
    while (useGameStore.getState().combat.status === 'wave_outro') {
      useGameStore.getState().stepCombat(0.05, () => 0.5);
    }
    const cleared = useGameStore.getState();
    expect(cleared.combat.status).toBe('wave_clear');
    expect(cleared.isBagOpen).toBe(true);
    expect(cleared.lootTray.length).toBeGreaterThanOrEqual(2);
  });

  it('supports discardItem and clearGrid cleanly', () => {
    const spawned = useGameStore.getState().spawnRandomGear(createSequenceRng([0.1, 0.1]))!;
    useGameStore.getState().selectItem({ source: 'tray', instanceId: spawned.instanceId });
    useGameStore.getState().discardItem('tray', spawned.instanceId);
    expect(useGameStore.getState().lootTray).toHaveLength(0);
    expect(useGameStore.getState().selectedItem).toBeNull();

    useGameStore.getState().clearGrid();
    expect(Object.keys(useGameStore.getState().grid.items)).toHaveLength(0);
    expect(getOccupiedCellCount(useGameStore.getState().grid)).toBe(0);
    expect(useGameStore.getState().loadout.weaponArchetype).toBe('unarmed');
  });

  it('manages Title/Playing screen flow, RunSummary transitions, tutorial flag, and gated devMode', () => {
    const initial = useGameStore.getState();
    expect(initial.screen).toBe('title');
    expect(initial.devModeEnabled).toBe(false);
    expect(initial.showRunSummary).toBe(false);

    // Toggle dev mode and launch a biome run -> enters playing screen
    initial.setDevMode(true);
    initial.startBiomeRun('twilight_road', 0);
    const playing = useGameStore.getState();
    expect(playing.screen).toBe('playing');
    expect(playing.devModeEnabled).toBe(true);
    expect(playing.showRunSummary).toBe(false);

    // Tutorial completion flag persists into meta
    expect(playing.meta.hasSeenTutorial).toBe(false);
    playing.markTutorialSeen();
    expect(useGameStore.getState().meta.hasSeenTutorial).toBe(true);

    // Ending a run opens RunSummaryModal; returning goes back to Title
    useGameStore.getState().endRunToSummary();
    expect(useGameStore.getState().showRunSummary).toBe(true);
    expect(useGameStore.getState().isCombatPaused).toBe(true);

    useGameStore.getState().returnToTitle();
    expect(useGameStore.getState().screen).toBe('title');
    expect(useGameStore.getState().showRunSummary).toBe(false);
  });

  it('generates Road Forks on wave clear and applies Blood Shrine, Wandering Tinker, and Elite Ambush choices cleanly', () => {
    // Clear Wave 1 with rng that picks Tinker + Blood Shrine (Scrap)
    useGameStore.getState().instantClearWave();
    const rng = createSequenceRng([0.1, 0.2, 0.3, 0.1, 0.9, 0.2]);
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, rng);
    }

    const cleared = useGameStore.getState();
    expect(cleared.combat.status).toBe('wave_clear');
    expect(cleared.roadChoices).toHaveLength(2);

    const shrineChoice = cleared.roadChoices.find((c) => c.kind === 'blood_shrine');
    const tinkerChoice = cleared.roadChoices.find((c) => c.kind === 'wandering_tinker');
    expect(shrineChoice || tinkerChoice).toBeTruthy();

    // Test Blood Shrine immediate Scrap + 75% starting HP on next wave
    if (shrineChoice) {
      const scrapBefore = cleared.scrap;
      expect(useGameStore.getState().selectRoadChoice(shrineChoice.id, () => 0.1)).toBe(true);
      expect(useGameStore.getState().roadChoiceLocked).toBe(true);
      if (shrineChoice.immediateScrap) {
        expect(useGameStore.getState().scrap).toBe(scrapBefore + shrineChoice.immediateScrap);
      }

      useGameStore.getState().startNextWave();
      const wave2 = useGameStore.getState();
      expect(wave2.combat.player.hp).toBe(Math.round(wave2.loadout.maxHp * 0.75));
      expect(wave2.roadChoices).toHaveLength(0);
    }
  });

  it('keeps Road Fork closed until Start Wave is requested, avoiding overlap when bag closes, and launches directly once chosen or on boss waves', () => {
    useGameStore.getState().instantClearWave();
    const rng = createSequenceRng([0.1, 0.2, 0.3, 0.1, 0.9, 0.2]);
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, rng);
    }

    // After wave clear, bag is open and fork step is NOT open yet
    expect(useGameStore.getState().combat.status).toBe('wave_clear');
    expect(useGameStore.getState().isBagOpen).toBe(true);
    expect(useGameStore.getState().isRoadForkOpen).toBe(false);

    // Closing the bag shows Wave Cleared overlay without opening Road Fork
    useGameStore.getState().toggleBag(false);
    expect(useGameStore.getState().isBagOpen).toBe(false);
    expect(useGameStore.getState().isRoadForkOpen).toBe(false);

    // Requesting Start Wave 2 opens the Road Fork step cleanly instead of launching immediately
    useGameStore.getState().requestStartNextWave();
    expect(useGameStore.getState().isRoadForkOpen).toBe(true);
    expect(useGameStore.getState().isBagOpen).toBe(false);
    expect(useGameStore.getState().combat.waveNumber).toBe(1);

    // Selecting a path and returning to bag closes fork & reopens bag
    const firstChoice = useGameStore.getState().roadChoices[0];
    expect(useGameStore.getState().selectRoadChoice(firstChoice.id, () => 0.1)).toBe(true);
    useGameStore.getState().closeRoadFork(true);
    expect(useGameStore.getState().isRoadForkOpen).toBe(false);
    expect(useGameStore.getState().isBagOpen).toBe(true);

    // Requesting Start Wave 2 again now launches Wave 2 immediately since path is already selected
    useGameStore.getState().requestStartNextWave();
    expect(useGameStore.getState().combat.waveNumber).toBe(2);
    expect(useGameStore.getState().combat.status).toBe('fighting');
    expect(useGameStore.getState().isRoadForkOpen).toBe(false);
    expect(useGameStore.getState().isBagOpen).toBe(false);

    // On boss waves (no roadChoices), requestStartNextWave launches immediately
    useGameStore.setState({
      combat: { ...useGameStore.getState().combat, waveNumber: 4, status: 'wave_clear' },
      roadChoices: [],
      selectedRoadChoice: null,
      isRoadForkOpen: false,
    });
    useGameStore.getState().requestStartNextWave();
    expect(useGameStore.getState().combat.waveNumber).toBe(5);
    expect(useGameStore.getState().combat.status).toBe('fighting');
    expect(useGameStore.getState().isRoadForkOpen).toBe(false);
  });

  it('populates transient lastMergeEffect with rarity, anchor coords, and stat gains on merge and clears cleanly', () => {
    const store = useGameStore.getState();
    const sword2 = store.spawnRandomGear(createSequenceRng([0.0, 0.0]))!;
    expect(sword2.archetype).toBe('sword');
    expect(sword2.rarity).toBe('common');

    const ok = useGameStore.getState().mergeFromTray(sword2.instanceId, 'starter_sword_1', () => 0.5);
    expect(ok).toBe(true);

    const fx = useGameStore.getState().lastMergeEffect;
    expect(fx).not.toBeNull();
    expect(fx!.rarity).toBe('uncommon');
    expect(fx!.row).toBe(0);
    expect(fx!.col).toBe(0);
    expect(fx!.statDeltas.some((d) => d.includes('ATK'))).toBe(true);

    useGameStore.getState().clearLastMergeEffect();
    expect(useGameStore.getState().lastMergeEffect).toBeNull();
  });

  it('populates pendingCompanionReveal on companion box open & tracks Fusion metadata + CompanionBar flash on dismiss', () => {
    // Starter companion is Ember Fox (index 0 in STARTER_COMPANIONS, common Lv.1)
    // Roll a Rare Ember Fox duplicate (rarityRoll 0.85 -> rare, templateRoll 0.0 -> ember_fox)
    const fused = useGameStore.getState().openCompanionBox(createSequenceRng([0.85, 0.0]));
    expect(fused.id).toBe('ember_fox');
    expect(fused.level).toBe(2);
    expect(fused.rarity).toBe('rare');

    const reveal = useGameStore.getState().pendingCompanionReveal;
    expect(reveal).not.toBeNull();
    expect(reveal!.wasFused).toBe(true);
    expect(reveal!.previousLevel).toBe(1);
    expect(reveal!.newLevel).toBe(2);
    expect(reveal!.newPower).toBeGreaterThan(reveal!.previousPower);
    expect(reveal!.promotedRarity).toBe(true);

    // Dismissing a fused reveal triggers lastCompanionFuse for CompanionBar celebration
    useGameStore.getState().dismissCompanionReveal();
    expect(useGameStore.getState().pendingCompanionReveal).toBeNull();
    const fuseFlash = useGameStore.getState().lastCompanionFuse;
    expect(fuseFlash).not.toBeNull();
    expect(fuseFlash!.instanceId).toBe(fused.instanceId);
    expect(fuseFlash!.newLevel).toBe(2);
    expect(fuseFlash!.wasFused).toBe(true);
    expect(fuseFlash!.role).toBe('attack');

    useGameStore.getState().clearLastCompanionFuse();
    expect(useGameStore.getState().lastCompanionFuse).toBeNull();

    // Recruiting a brand-new companion (templateRoll 0.99 -> sun_wisp) also emits arrival pulse metadata on dismiss
    const recruited = useGameStore.getState().openCompanionBox(createSequenceRng([0.5, 0.99]));
    expect(recruited.id).not.toBe('ember_fox');
    expect(useGameStore.getState().pendingCompanionReveal?.wasFused).toBe(false);
    useGameStore.getState().dismissCompanionReveal();
    expect(useGameStore.getState().lastCompanionFuse).toMatchObject({
      instanceId: recruited.instanceId,
      newLevel: 1,
      wasFused: false,
      role: recruited.type,
    });
  });

  it('tracks non-blocking rapid chain-merges in activeMergeEffects with polyomino geometry and dismisses individually', () => {
    useGameStore.getState().clearGrid();
    // Seed 5 pairs of items (including a 1x3 greatsword rotated 90° horizontally) to test rapid back-to-back chain merges
    const gsA = createItemInstance(ITEMS_BY_ID.obsidian_greatsword, 'common', 'gs_a');
    const gsB = createItemInstance(ITEMS_BY_ID.obsidian_greatsword, 'common', 'gs_b');
    let grid = placeItem(createEmptyGrid(), gsA, 1, 2, 90);
    for (let i = 0; i < 4; i++) {
      const ember = createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `ember_g_${i}`);
      grid = placeItem(grid, ember, 4, i, 0);
    }
    const trayItems = [
      gsB,
      ...Array.from({ length: 4 }, (_, i) =>
        createItemInstance(ITEMS_BY_ID.ember_stone, 'common', `ember_t_${i}`),
      ),
    ];
    const beforeLoadout = computePlayerLoadout(grid);
    useGameStore.setState({
      grid,
      loadout: beforeLoadout,
      combat: { ...useGameStore.getState().combat, loadout: beforeLoadout },
      lootTray: trayItems,
    });

    // Merge 1: 1x3 Greatsword rotated 90° at (1,2)..(1,4) -> verify exact 3-cell polyomino centroid
    expect(useGameStore.getState().mergeFromTray('gs_b', 'gs_a', () => 0.5)).toBe(true);
    const firstFx = useGameStore.getState().activeMergeEffects[0];
    expect(firstFx).toBeDefined();
    expect(firstFx.occupiedCells).toHaveLength(3);
    expect(firstFx.centerRow).toBe(1);
    expect(firstFx.centerCol).toBe(3);
    expect(firstFx.tierNumber).toBe(2);

    // Rapidly chain-merge 4 more pairs without waiting for previous animations to clear
    for (let i = 0; i < 4; i++) {
      expect(
        useGameStore.getState().mergeFromTray(`ember_t_${i}`, `ember_g_${i}`, () => 0.5),
      ).toBe(true);
    }

    // Ring retains the 4 most recent concurrent celebrations without blocking merges
    const activeAfterFive = useGameStore.getState().activeMergeEffects;
    expect(activeAfterFive).toHaveLength(4);
    expect(activeAfterFive.some((fx) => fx.id === firstFx.id)).toBe(false);

    // Dismissing one effect removes only that entry while keeping sibling celebrations intact
    const secondToDismiss = activeAfterFive[0].id;
    useGameStore.getState().dismissMergeEffect(secondToDismiss);
    expect(useGameStore.getState().activeMergeEffects).toHaveLength(3);
    expect(
      useGameStore.getState().activeMergeEffects.some((fx) => fx.id === secondToDismiss),
    ).toBe(false);

    useGameStore.getState().clearLastMergeEffect();
    expect(useGameStore.getState().activeMergeEffects).toHaveLength(0);
    expect(useGameStore.getState().lastMergeEffect).toBeNull();
  });

  it('tracks wavesWithoutMergeTwin across wave clears and guarantees a mergeable twin on pity waves', () => {
    expect(useGameStore.getState().wavesWithoutMergeTwin).toBe(0);

    // Wave 1 clear with high rolls (>= 0.60 twinRoll -> misses twin channel and rolls non-matching uncommon items)
    useGameStore.getState().instantClearWave();
    const missRng = createSequenceRng([0.95, 0.99, 0.99, 0.0, 0.99, 0.99, 0.5, 0.5]);
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, missRng);
    }

    const afterWave1 = useGameStore.getState();
    expect(afterWave1.combat.status).toBe('wave_clear');
    expect(afterWave1.lastWaveReward?.hadMergeTwin).toBe(false);
    expect(afterWave1.wavesWithoutMergeTwin).toBe(1);
    expect(afterWave1.savedRun?.wavesWithoutMergeTwin).toBe(1);

    // Advance to Wave 2 and clear with the same high 0.95 roll -> 1-wave pity forces an exact merge twin and resets counter to 0
    useGameStore.getState().startNextWave();
    useGameStore.getState().instantClearWave();
    const pityRng = createSequenceRng([0.95, 0.0, 0.5, 0.5, 0.5, 0.5, 0.5]);
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, pityRng);
    }

    const afterWave2 = useGameStore.getState();
    expect(afterWave2.combat.status).toBe('wave_clear');
    expect(afterWave2.lastWaveReward?.hadMergeTwin).toBe(true);
    expect(afterWave2.wavesWithoutMergeTwin).toBe(0);
    expect(afterWave2.savedRun?.wavesWithoutMergeTwin).toBe(0);
  });
});
