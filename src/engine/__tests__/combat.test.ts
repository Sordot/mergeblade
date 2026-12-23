import { describe, expect, it } from 'vitest';
import { ENEMIES_BY_ID, getWaveEnemyDefinitions } from '../../data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../../data/items';
import {
  MAX_COMBAT_DT_SEC,
  WAVE_DURATION_SEC,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  placeItem,
  spawnCombatEnemy,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerDefend,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type CombatEvent,
  type CombatState,
} from '../index';

function advanceCombat(
  initial: CombatState,
  totalSec: number,
  stepSec: number = 0.05,
  rng: () => number = () => 0.99,
): { state: CombatState; events: CombatEvent[] } {
  let state = initial;
  const events: CombatEvent[] = [];
  const steps = Math.round(totalSec / stepSec);

  for (let i = 0; i < steps; i++) {
    const res = tickCombat(state, stepSec, rng);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

function advanceUntilPhase(
  initial: CombatState,
  targetPhase: 'idle' | 'telegraph' | 'recover',
  maxSteps: number = 200,
): { state: CombatState; events: CombatEvent[] } {
  let state = initial;
  const events: CombatEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    if (state.enemy?.phase === targetPhase) {
      return { state, events };
    }
    const res = tickCombat(state, 0.05, () => 0.99);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

describe('Pure Combat Simulation Engine', () => {
  it('approaches enemies from distance 1.0 to 0.0 and transitions cleanly into idle -> telegraph', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const initial = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);

    expect(initial.enemy?.distance).toBe(1);
    expect(initial.enemy?.phase).toBe('approaching');
    expect(initial.roadScrollDistance).toBe(0);

    // Advance until enemy reaches melee range (idle)
    const atMelee = advanceUntilPhase(initial, 'idle');
    expect(atMelee.state.enemy?.distance).toBe(0);
    expect(atMelee.state.enemy?.phase).toBe('idle');
    expect(atMelee.state.roadScrollDistance).toBeGreaterThan(0.95);

    const scrollAtMelee = atMelee.state.roadScrollDistance;

    // Advance until enemy begins telegraph
    const atTelegraph = advanceUntilPhase(atMelee.state, 'telegraph');
    expect(atTelegraph.state.enemy?.phase).toBe('telegraph');
    expect(atTelegraph.state.enemy?.currentDefenseType).toBe('block');
    // Road scrolling pauses during melee engagement
    expect(atTelegraph.state.roadScrollDistance).toBe(scrollAtMelee);
    expect(atTelegraph.events.some((e) => e.type === 'enemy_telegraph_start')).toBe(true);
  });

  it('resolves unified single-button Defend as Block vs blockable and Dodge vs dodgeable (including mixed Brute)', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());

    // 1. Road Bandit (blockable) -> Perfect Block deals counter damage & takes 0 HP
    let banditState = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);
    banditState = advanceUntilPhase(banditState, 'telegraph').state;

    // Wait until 0.10s before strike impact, then press Defend -> Perfect Block!
    const waitBeforeDefend = banditState.enemy!.phaseDurationSec - 0.1;
    banditState = advanceCombat(banditState, waitBeforeDefend, 0.02).state;
    banditState = triggerPlayerDefend(banditState).state;
    const blockRes = advanceCombat(banditState, 0.16, 0.02);

    const blockEvent = blockRes.events.find((e) => e.type === 'player_blocked');
    expect(blockEvent).toBeDefined();
    if (blockEvent?.type === 'player_blocked') {
      expect(blockEvent.perfect).toBe(true);
      expect(blockEvent.damageTaken).toBe(0);
      expect(blockEvent.counterDamage).toBeGreaterThan(0);
    }
    expect(blockRes.state.player.hp).toBe(loadout.maxHp);
    expect(blockRes.state.player.specialCharge).toBeGreaterThan(0);

    // 2. Dire Boar (dodgeable) -> single Defend button resolves as Dodge with 0 damage
    let boarState = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.dire_boar,
    ]);
    boarState = advanceUntilPhase(boarState, 'telegraph').state;
    expect(boarState.enemy?.currentDefenseType).toBe('dodge');

    // Press Defend ~0.25s before impact -> normal Dodge (still 0 damage)
    boarState = advanceCombat(boarState, boarState.enemy!.phaseDurationSec - 0.25, 0.05).state;
    boarState = triggerPlayerDefend(boarState).state;
    const dodgeRes = advanceCombat(boarState, 0.3, 0.05);

    const dodgeEvent = dodgeRes.events.find((e) => e.type === 'player_dodged');
    expect(dodgeEvent).toBeDefined();
    if (dodgeEvent?.type === 'player_dodged') {
      expect(dodgeEvent.perfect).toBe(false);
      expect(dodgeEvent.evadedDamage).toBe(ENEMIES_BY_ID.dire_boar.attackDamage);
    }
    expect(dodgeRes.state.player.hp).toBe(loadout.maxHp);

    // 3. Iron Brute (mixed) alternates block -> dodge across consecutive attacks
    let bruteState = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.iron_brute,
    ]);
    bruteState = advanceUntilPhase(bruteState, 'telegraph').state;
    expect(bruteState.enemy?.currentDefenseType).toBe('block');

    // Let first attack finish, then reach second telegraph
    bruteState = advanceUntilPhase(bruteState, 'recover').state;
    bruteState = advanceUntilPhase(bruteState, 'telegraph').state;
    expect(bruteState.enemy?.currentDefenseType).toBe('dodge');
  });

  it('applies missed Defend damage to shield before HP and respects armorMitigation', () => {
    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'armor_1'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(grid);
    expect(loadout.armorMitigation).toBeGreaterThan(0);

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.iron_brute,
    ]);
    // Give player 10 shield before taking an unblocked 22-damage hit
    state = {
      ...state,
      player: { ...state.player, shield: 10 },
    };

    state = advanceUntilPhase(state, 'telegraph').state;
    const afterStrike = advanceUntilPhase(state, 'recover');
    const hitEvent = afterStrike.events.find((e) => e.type === 'player_hit');

    expect(hitEvent).toBeDefined();
    if (hitEvent?.type === 'player_hit') {
      const expectedMitigated = Math.max(
        1,
        Math.round(ENEMIES_BY_ID.iron_brute.attackDamage * (1 - loadout.armorMitigation)),
      );
      expect(hitEvent.mitigatedDamage).toBe(expectedMitigated);
      expect(hitEvent.shieldAbsorbed).toBe(Math.min(10, expectedMitigated));
      expect(hitEvent.hpDamage).toBe(expectedMitigated - hitEvent.shieldAbsorbed);
      expect(afterStrike.state.player.shield).toBe(10 - hitEvent.shieldAbsorbed);
      expect(afterStrike.state.player.hp).toBe(loadout.maxHp - hitEvent.hpDamage);
    }
  });

  it('builds Special & Ultimate charge via attacks and executes heavy strikes with stagger and shield', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [
      { ...ENEMIES_BY_ID.iron_brute, maxHp: 500 },
    ]);
    state = spawnCombatEnemy(state, { ...ENEMIES_BY_ID.iron_brute, maxHp: 500 }, 0);

    // Special/Ultimate rejected before reaching 100 charge
    expect(triggerPlayerSpecial(state).events).toHaveLength(0);
    expect(triggerPlayerUltimate(state).events).toHaveLength(0);

    // Perform attacks with cooldown advances until Special reaches 100
    for (let i = 0; i < 6; i++) {
      const atk = triggerPlayerAttack(state, () => 0.99); // non-crit
      expect(atk.events.some((e) => e.type === 'player_attack' && e.hit)).toBe(true);
      state = advanceCombat(atk.state, 0.4, 0.05).state;
    }

    expect(state.player.specialCharge).toBe(100);
    // Wait for enemy telegraph so we can verify Special interrupts & staggers it
    state = advanceUntilPhase(state, 'telegraph').state;
    const hpBeforeSpecial = state.enemy!.hp;

    const specialRes = triggerPlayerSpecial(state, () => 0.99);
    expect(specialRes.state.player.specialCharge).toBe(0);
    expect(specialRes.state.enemy?.phase).toBe('staggered');
    expect(specialRes.state.enemy!.hp).toBeLessThan(hpBeforeSpecial);
    expect(
      specialRes.events.some((e) => e.type === 'player_attack' && e.kind === 'special'),
    ).toBe(true);

    // Charge Ultimate to 100 and trigger it
    const chargedState: CombatState = {
      ...specialRes.state,
      player: { ...specialRes.state.player, ultimateCharge: 100 },
    };
    const shieldBeforeUlt = chargedState.player.shield;
    const ultRes = triggerPlayerUltimate(chargedState, () => 0.99);

    expect(ultRes.state.player.ultimateCharge).toBe(0);
    expect(ultRes.state.player.shield).toBeGreaterThan(shieldBeforeUlt);
    expect(ultRes.state.enemy?.phase).toBe('staggered');
    expect(
      ultRes.events.some((e) => e.type === 'player_attack' && e.kind === 'ultimate'),
    ).toBe(true);
  });

  it('triggers attack, telegraph-reactive defend, and heal companions live inside tickCombat', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const party = createCompanionSystem([
      createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'pet_atk', 1), // 2.0s
      createCompanionFromTemplate(COMPANIONS_BY_ID.aegis_golem, 'common', 'pet_def', 1), // telegraph
      createCompanionFromTemplate(COMPANIONS_BY_ID.moss_sprite, 'common', 'pet_heal', 1), // 3.0s
    ]);

    let state = createCombatState(loadout, party, 1, [ENEMIES_BY_ID.iron_brute]);
    // Lower player HP so heal restoration is observable
    state = {
      ...state,
      player: { ...state.player, hp: 50 },
    };

    const sim = advanceCombat(state, 5.0, 0.05);
    const companionActions = sim.events
      .filter((e): e is Extract<CombatEvent, { type: 'companion_action' }> => e.type === 'companion_action')
      .map((e) => e.action);

    expect(companionActions.some((a) => a.type === 'attack' && a.damage === 2)).toBe(true);
    expect(
      companionActions.some(
        (a) =>
          a.type === 'defend' &&
          a.reason === 'telegraph' &&
          a.shieldAmount === 3 &&
          a.blockWindowBonusSec >= 0.04 &&
          a.blockWindowBonusSec <= 0.08,
      ),
    ).toBe(true);
    expect(companionActions.some((a) => a.type === 'heal' && a.healAmount === 2)).toBe(true);

    // Enemy took 20%-rebalanced companion chip damage (2 ticks x 2 = 4 dmg)
    expect(sim.state.enemy!.hp).toBe(ENEMIES_BY_ID.iron_brute.maxHp - 4);
    // Player started at 50 HP, took an unblocked 22-dmg Brute strike softened by 3 shield + 2 heal -> 33 HP (vs 28 without pets)
    expect(sim.state.player.hp).toBe(33);
  });

  it('allows triggerPlayerDefend cleanly even while attackCooldownRemainingSec > 0', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    let state = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);
    state = advanceUntilPhase(state, 'telegraph').state;
    // Advance close to strike impact
    state = advanceCombat(state, state.enemy!.phaseDurationSec - 0.12, 0.02).state;

    // Attack right before enemy strike -> puts player on attack cooldown
    const afterAttack = triggerPlayerAttack(state, () => 0.99);
    expect(afterAttack.state.player.attackCooldownRemainingSec).toBeGreaterThan(0);

    // Immediately press Defend while still on attack recovery cooldown -> must succeed!
    const afterDefend = triggerPlayerDefend(afterAttack.state);
    expect(afterDefend.state.player.defendActiveRemainingSec).toBeGreaterThan(0);

    // Strike lands -> cleanly resolves as a Block instead of eating the input
    const resolved = advanceCombat(afterDefend.state, 0.16, 0.02);
    expect(resolved.events.some((e) => e.type === 'player_blocked')).toBe(true);
    expect(resolved.events.some((e) => e.type === 'player_hit')).toBe(false);
  });

  it('clamps huge dt lag spikes to MAX_COMBAT_DT_SEC so telegraphs and waves cannot be skipped', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const initial = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);

    // Single massive 60-second background tab spike advances by at most 0.1s
    const spiked = tickCombat(initial, 60);
    expect(spiked.state.waveElapsedSec).toBe(MAX_COMBAT_DT_SEC);
    expect(spiked.state.status).toBe('fighting');
    expect(spiked.state.isOvertime).toBe(false);
    expect(spiked.state.enemy?.phase).toBe('approaching');
  });

  it('enters Finish-the-Fight overtime at 25s while an enemy is alive, halts spawns, and clears only on final kill', () => {
    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'legendary', 'tank_chest'),
      0,
      0,
      0,
    );
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'big_axe'),
      0,
      1,
      0,
    );
    const loadout = computePlayerLoadout(grid);

    // Start near 25s with an alive Iron Brute in melee
    let state = createCombatState(loadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1));
    state = spawnCombatEnemy(state, ENEMIES_BY_ID.iron_brute, 0);
    state = {
      ...state,
      waveElapsedSec: WAVE_DURATION_SEC - 0.15,
    };

    // Crossing 25.0s with an alive enemy enters overtime and stays in 'fighting'
    const overtimeRes = advanceCombat(state, 0.3, 0.05);
    expect(overtimeRes.state.waveElapsedSec).toBe(WAVE_DURATION_SEC);
    expect(overtimeRes.state.isOvertime).toBe(true);
    expect(overtimeRes.state.status).toBe('fighting');
    expect(overtimeRes.events.some((e) => e.type === 'wave_clear')).toBe(false);

    const activeEnemyId = overtimeRes.state.enemy!.instanceId;
    const spawnSeqAtOvertime = overtimeRes.state.enemySpawnSeq;

    // Kill the final active enemy -> clears wave immediately with NO further enemy spawned
    let fightState: CombatState = {
      ...overtimeRes.state,
      enemy: { ...overtimeRes.state.enemy!, hp: 10 },
    };
    const killRes = triggerPlayerAttack(fightState, () => 0.99);
    expect(killRes.events.some((e) => e.type === 'enemy_defeated' && e.enemyInstanceId === activeEnemyId)).toBe(true);
    expect(killRes.events.some((e) => e.type === 'wave_clear')).toBe(true);
    expect(killRes.state.status).toBe('wave_clear');
    expect(killRes.state.enemy).toBeNull();
    expect(killRes.state.enemySpawnSeq).toBe(spawnSeqAtOvertime);
  });

  it('clears wave immediately at 25s when no active enemy exists and transitions to defeated at 0 HP', () => {
    const baseLoadout = computePlayerLoadout(createEmptyGrid());

    // 1. No active enemy when crossing 25.0s -> immediate wave_clear (no phantom spawn)
    const emptyRoadState: CombatState = {
      ...createCombatState(baseLoadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1)),
      waveElapsedSec: WAVE_DURATION_SEC - 0.05,
      enemy: null,
      isOvertime: false,
    };
    const instantClear = tickCombat(emptyRoadState, 0.1);
    expect(instantClear.state.waveElapsedSec).toBe(WAVE_DURATION_SEC);
    expect(instantClear.state.status).toBe('wave_clear');
    expect(instantClear.events.some((e) => e.type === 'wave_clear')).toBe(true);

    // 2. Fragile player taking lethal unblocked strike -> defeated
    let lowHpState = createCombatState(baseLoadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.iron_brute,
    ]);
    lowHpState = {
      ...lowHpState,
      player: { ...lowHpState.player, hp: 5 },
    };

    const lethal = advanceCombat(lowHpState, 6.0, 0.05);
    expect(lethal.state.status).toBe('defeated');
    expect(lethal.state.player.hp).toBe(0);
    expect(lethal.events.some((e) => e.type === 'player_defeated')).toBe(true);
  });
});
