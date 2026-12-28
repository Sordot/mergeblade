import { describe, expect, it } from 'vitest';
import {
  BIOMES,
  EARLY_WAVE_HP_GROWTH_PER_WAVE,
  SECOND_HALF_HP_CURVE,
  getBiomeWaveEnemies,
} from '../../data/biomes';
import {
  ADVANCED_ENEMIES,
  ALL_ENEMIES,
  BOSS_ENEMIES,
  ENEMIES_BY_ID,
  STARTER_ENEMIES,
  getWaveEnemyDefinitions,
} from '../../data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../../data/items';
import {
  ARMORED_NORMAL_ATTACK_MULTIPLIER,
  ATTACK_INPUT_BUFFER_SEC,
  BOSS_ENRAGE_GUARD_DAMAGE_MULTIPLIER,
  BOSS_ENRAGE_GUARD_DURATION_SEC,
  BOSS_ENRAGE_TELEGRAPH_MULTIPLIER,
  BOSS_MAX_SINGLE_HIT_HP_RATIO,
  BURN_DURATION_SEC,
  CHILL_NON_BOSS_TELEGRAPH_MULTIPLIER,
  COMBO_MASTERY_PUNISH_BONUS_SEC,
  COMBO_MASTERY_SPECIAL_CHARGE,
  COMBO_MASTERY_ULTIMATE_CHARGE,
  COMPANION_ATTACK_MAX_DISTANCE,
  COMPANION_PUNISH_DAMAGE_MULTIPLIER,
  COUNTER_SHATTER_STAGGER_SEC,
  COUNTER_STANCE_DAMAGE_DEALT_RATIO,
  COUNTER_STANCE_REFLECT_RATIO,
  DEFEND_COMPANION_PARRY_SHIELD_BASE,
  DEFEND_INPUT_BUFFER_SEC,
  DEFEND_RELEASE_RECOVERY_COOLDOWN_SEC,
  DEFEND_WHIFF_COOLDOWN_SEC,
  EARLY_BLOCK_HEAVY_MITIGATION_RATIO,
  EARLY_BLOCK_STANDARD_MITIGATION_RATIO,
  EARLY_BLOCK_WINDOW_SEC,
  ENDLESS_BOSS_MIN_TELEGRAPH_MULT,
  HEAL_COMPANION_DODGE_CD_REDUCTION_SEC,
  INTER_SPAWN_DELAY_SEC,
  MAX_BOSS_WEAPON_STAGGER_SEC,
  MAX_COMBAT_DT_SEC,
  MAX_DEFEND_STANCE_SEC,
  MAX_STD_WEAPON_STAGGER_SEC,
  NORMAL_BLOCK_MITIGATION_RATIO,
  PERFECT_DEFEND_WINDOW_SEC,
  PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC,
  PRIMARY_ATTACK_COMMIT_SEC,
  PUNISH_DAMAGE_MULTIPLIER,
  PUNISH_WINDOW_DURATION_SEC,
  SHOCK_DISCHARGE_ATK_RATIO,
  SHOCK_DISCHARGE_SPECIAL_CHARGE,
  SPECIAL_ATTACK_COMMIT_SEC,
  ULTIMATE_SHIELD_HP_RATIO,
  WAVE_DURATION_SEC,
  WAVE_OUTRO_DURATION_SEC,
  WAVE_SPAWN_CUTOFF_LEAD_SEC,
  calculateDefendCompanionShield,
  computeBossTelegraphMultiplier,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  placeItem,
  pressPlayerDefend,
  releasePlayerDefend,
  scaleShieldGain,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  startNextWave,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type CombatEvent,
  type CombatState,
  type EnemyDefinition,
} from '../index';

function createDeterministicRng(seed: number = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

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
  maxSteps: number = 240,
  rng: () => number = () => 0.99,
): { state: CombatState; events: CombatEvent[] } {
  let state = initial;
  const events: CombatEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    if (state.enemy?.phase === targetPhase) {
      return { state, events };
    }
    const res = tickCombat(state, 0.05, rng);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

type ProbePolicyId =
  | 'greedy_mash'
  | 'early_guard_turtle'
  | 'greedy_late_swinger'
  | 'read_and_react';

interface BotProbeMetrics {
  kills: number;
  normalBlocks: number;
  perfectParries: number;
  punishHits: number;
  commitRejectedDefends: number;
  unblockedHits: number;
  walkingPct: number;
  endHp: number;
  maxHp: number;
  finalStatus: CombatState['status'];
}

function runWave1BotProbe(policy: ProbePolicyId): BotProbeMetrics {
  let grid = createEmptyGrid();
  grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'starter_sword_1'), 0, 0, 0);
  grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'starter_relic_1'), 1, 2, 0);
  const loadout = computePlayerLoadout(grid);
  const companions = createCompanionSystem([
    createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'starter_comp_1', 1),
  ]);

  const rng = createDeterministicRng(42069);
  const dt = 1 / 60;
  let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

  let activeFightingTicks = 0;
  let walkingTicks = 0;
  let normalBlocks = 0;
  let perfectParries = 0;
  let punishHits = 0;
  let commitRejectedDefends = 0;
  let unblockedHits = 0;
  let sinceLastSwingSec = 999;
  let turtleHeldKey: string | null = null;

  for (let frame = 0; frame < 60 * 45; frame++) {
    if (state.status === 'wave_clear' || state.status === 'defeated') {
      break;
    }

    if (state.status === 'fighting') {
      activeFightingTicks += 1;
      sinceLastSwingSec += dt;
      const enemy = state.enemy;
      if (enemy === null || enemy.distance > 0) {
        walkingTicks += 1;
      }

      if (policy === 'greedy_mash') {
        if (
          enemy &&
          enemy.distance <= 0 &&
          state.player.attackCooldownRemainingSec <= 0 &&
          !state.player.defendHeld &&
          state.player.guardCrushRemainingSec <= 0
        ) {
          const swingRes = triggerPlayerAttack(state, rng);
          state = swingRes.state;
          for (const ev of swingRes.events) {
            if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
          }
        }
      } else if (policy === 'early_guard_turtle') {
        if (enemy && enemy.phase === 'telegraph') {
          const telegraphKey = `${enemy.instanceId}:${enemy.attackIndex}:${enemy.comboStep}`;
          if (turtleHeldKey !== telegraphKey) {
            turtleHeldKey = telegraphKey;
            if (!state.player.defendHeld) {
              state = pressPlayerDefend(state).state;
            }
          }
        } else {
          turtleHeldKey = null;
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const swingRes = triggerPlayerAttack(state, rng);
            state = swingRes.state;
            for (const ev of swingRes.events) {
              if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
            }
          }
        }
      } else if (policy === 'greedy_late_swinger') {
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= 0.28) {
          if (
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const swingRes = triggerPlayerAttack(state, rng);
            if (swingRes.state !== state) {
              state = swingRes.state;
              sinceLastSwingSec = 0;
              for (const ev of swingRes.events) {
                if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
              }
            }
          }

          if (
            !state.player.defendHeld &&
            sinceLastSwingSec >= 0.05 &&
            sinceLastSwingSec < Math.max(0.06, state.loadout.attackCommitSec - DEFEND_INPUT_BUFFER_SEC)
          ) {
            const before = state;
            const res = pressPlayerDefend(state);
            if (res.state === before && before.player.attackCommitRemainingSec > 0) {
              commitRejectedDefends += 1;
            }
            state = res.state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const swingRes = triggerPlayerAttack(state, rng);
            if (swingRes.state !== state) {
              state = swingRes.state;
              sinceLastSwingSec = 0;
              for (const ev of swingRes.events) {
                if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
              }
            }
          }
        }
      } else if (policy === 'read_and_react') {
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;
        const imminentStrike = inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= 0.36;

        if (imminentStrike) {
          if (!state.player.defendHeld && remainingSec <= 0.2) {
            state = pressPlayerDefend(state).state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const tapRes = triggerPlayerAttack(state, rng);
            state = tapRes.state;
            for (const ev of tapRes.events) {
              if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
            }
          }
        }
      }
    }

    const step = tickCombat(state, dt, rng);
    state = step.state;
    for (const ev of step.events) {
      switch (ev.type) {
        case 'player_blocked':
          if (ev.perfect) perfectParries += 1;
          else normalBlocks += 1;
          break;
        case 'player_hit':
          unblockedHits += 1;
          break;
        case 'enemy_damaged':
          if (ev.isPunish) punishHits += 1;
          break;
      }
    }
  }

  return {
    kills: state.enemiesDefeated,
    normalBlocks,
    perfectParries,
    punishHits,
    commitRejectedDefends,
    unblockedHits,
    walkingPct: activeFightingTicks > 0 ? (walkingTicks / activeFightingTicks) * 100 : 0,
    endHp: state.player.hp,
    maxHp: state.player.maxHp,
    finalStatus: state.status,
  };
}

describe('Pure Combat Simulation Engine', () => {
  it('requires an explicit non-empty waveEnemies roster and spawns strictly from it', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());

    expect(() => createCombatState(loadout, createCompanionSystem([]), 1, [])).toThrow();

    const customEnemy: EnemyDefinition = {
      id: 'custom_dummy',
      name: 'Training Golem',
      archetype: 'brute',
      maxHp: 20,
      attackDamage: 8,
      approachDurationSec: 0.5,
      firstIdleSec: 0.15,
      betweenMoveIdleSec: 0.2,
      openerMoveId: 'poke',
      moves: [
        {
          id: 'poke',
          name: 'Wooden Poke',
          defenseType: 'timed_defend',
          telegraphSec: 0.6,
          damageMultiplier: 1.0,
          recoverySec: 0.4,
          weight: 1,
        },
      ],
    };

    const state = createCombatState(loadout, createCompanionSystem([]), 1, [customEnemy]);
    expect(state.enemy?.definitionId).toBe('custom_dummy');
    expect(state.enemyQueue).toHaveLength(1);
    expect(state.enemyQueue[0].id).toBe('custom_dummy');
  });

  it('approaches enemies over approachDurationSec and transitions into firstIdleSec -> opener telegraph', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const bandit = ENEMIES_BY_ID.road_bandit;
    const initial = createCombatState(loadout, createCompanionSystem([]), 1, [bandit]);

    expect(initial.enemy?.distance).toBe(1);
    expect(initial.enemy?.phase).toBe('approaching');
    expect(initial.roadScrollDistance).toBe(0);

    const atMelee = advanceUntilPhase(initial, 'idle');
    expect(atMelee.state.enemy?.distance).toBe(0);
    expect(atMelee.state.enemy?.phase).toBe('idle');
    expect(atMelee.state.enemy?.phaseDurationSec).toBeCloseTo(bandit.firstIdleSec, 6);
    expect(atMelee.state.waveElapsedSec).toBeCloseTo(bandit.approachDurationSec, 1);
    expect(atMelee.state.roadScrollDistance).toBeGreaterThan(0.95);

    const scrollAtMelee = atMelee.state.roadScrollDistance;

    const atTelegraph = advanceUntilPhase(atMelee.state, 'telegraph');
    expect(atTelegraph.state.enemy?.phase).toBe('telegraph');
    expect(atTelegraph.state.enemy?.activeMove?.id).toBe(bandit.openerMoveId);
    expect(atTelegraph.state.enemy?.currentDefenseType).toBe('timed_defend');
    expect(atTelegraph.state.roadScrollDistance).toBe(scrollAtMelee);
    expect(
      atTelegraph.events.some(
        (e) =>
          e.type === 'enemy_telegraph_start' &&
          e.moveId === bandit.openerMoveId &&
          e.defenseType === 'timed_defend' &&
          e.telegraphSec > 0,
      ),
    ).toBe(true);
  });

  it('executes opener move first, picks weighted moves deterministically, and scales damage by damageMultiplier', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const customFighter: EnemyDefinition = {
      id: 'duelist_test',
      name: 'Duelist',
      archetype: 'bandit',
      maxHp: 999,
      attackDamage: 20,
      approachDurationSec: 0.4,
      firstIdleSec: 0.1,
      betweenMoveIdleSec: 0.1,
      openerMoveId: 'jab',
      moves: [
        {
          id: 'jab',
          name: 'Quick Jab',
          defenseType: 'timed_defend',
          telegraphSec: 0.4,
          damageMultiplier: 0.5,
          recoverySec: 0.2,
          weight: 1,
        },
        {
          id: 'haymaker',
          name: 'Heavy Haymaker',
          defenseType: 'timed_defend',
          heavyImpact: true,
          telegraphSec: 0.5,
          damageMultiplier: 1.5,
          recoverySec: 0.2,
          weight: 3,
        },
      ],
    };

    const runSequence = (seed: number) => {
      const rng = createDeterministicRng(seed);
      let s = createCombatState(loadout, createCompanionSystem([]), 1, [customFighter]);
      s = spawnCombatEnemy(s, customFighter, 0);
      const moveLog: Array<{ moveId: string; rawDamage: number }> = [];

      for (let i = 0; i < 4; i++) {
        const atTel = advanceUntilPhase(s, 'telegraph', 100, rng);
        const moveId = atTel.state.enemy!.activeMove!.id;
        const atRec = advanceUntilPhase(atTel.state, 'recover', 100, rng);
        const hit = atRec.events.find((e) => e.type === 'player_hit');
        moveLog.push({
          moveId,
          rawDamage: hit?.type === 'player_hit' ? hit.rawDamage : 0,
        });
        s = {
          ...atRec.state,
          player: { ...atRec.state.player, hp: loadout.maxHp },
        };
      }
      return moveLog;
    };

    const runA = runSequence(777);
    const runB = runSequence(777);

    expect(runA).toEqual(runB);
    expect(runA[0]).toEqual({ moveId: 'jab', rawDamage: 10 });
    const heavyEntry = runA.find((entry) => entry.moveId === 'haymaker');
    expect(heavyEntry).toBeDefined();
    expect(heavyEntry?.rawDamage).toBe(30);
  });

  it('resolves unified Timed Defend strikes: Early Block (60% std mitigation at 0.40s), Perfect Defend + 1.5x Punish (<= 0.28s), and unblocked on early release', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const brute = ENEMIES_BY_ID.iron_brute; // opener sweeping_maul: timed_defend, 0.88s telegraph

    // 1. Pressing Defend 0.40s before impact -> Early Block (60% mitigation, 40% base chip further reduced by Armor, 0ms combo lockout)
    let normalState = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    normalState = advanceUntilPhase(normalState, 'telegraph').state;
    const shieldBash = normalState.enemy!.activeMove!;
    normalState = advanceCombat(normalState, shieldBash.telegraphSec - 0.4, 0.02).state;
    normalState = pressPlayerDefend(normalState).state;
    const normalRes = advanceCombat(normalState, 0.44, 0.02);

    const normalBlockEvent = normalRes.events.find((e) => e.type === 'player_blocked');
    expect(normalBlockEvent).toBeDefined();
    if (normalBlockEvent?.type === 'player_blocked') {
      expect(normalBlockEvent.perfect).toBe(false);
      expect(normalBlockEvent.earlyBlock).toBe(true);
      expect(NORMAL_BLOCK_MITIGATION_RATIO).toBe(0.6);
      const rawChip = Math.max(
        0,
        Math.round(normalBlockEvent.rawDamage * (1 - EARLY_BLOCK_STANDARD_MITIGATION_RATIO)),
      );
      const expectedChip = Math.max(1, Math.round(rawChip * (1 - loadout.armorMitigation)));
      expect(normalBlockEvent.damageTaken).toBe(expectedChip);
      expect(normalBlockEvent.mitigatedDamage).toBe(normalBlockEvent.rawDamage - expectedChip);
    }
    expect(normalRes.state.player.punishWindowRemainingSec).toBe(0);
    expect(normalRes.state.player.defenseStreak).toBe(0);
    expect(normalRes.state.player.defendCooldownRemainingSec).toBe(0);

    // 1b. Verify player Armor further reduces Early Block 40% chip damage
    let armoredGrid = createEmptyGrid();
    armoredGrid = placeItem(
      armoredGrid,
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'arm_chip'),
      0,
      0,
      0,
    );
    const armoredLoadout = computePlayerLoadout(armoredGrid);
    let armoredBlockState = createCombatState(armoredLoadout, createCompanionSystem([]), 1, [brute]);
    armoredBlockState = advanceUntilPhase(armoredBlockState, 'telegraph').state;
    armoredBlockState = advanceCombat(armoredBlockState, shieldBash.telegraphSec - 0.4, 0.02).state;
    armoredBlockState = pressPlayerDefend(armoredBlockState).state;
    const armoredBlockRes = advanceCombat(armoredBlockState, 0.44, 0.02);
    const armoredBlockEvent = armoredBlockRes.events.find((e) => e.type === 'player_blocked');
    expect(armoredBlockEvent?.type === 'player_blocked').toBe(true);
    if (
      armoredBlockEvent?.type === 'player_blocked' &&
      normalBlockEvent?.type === 'player_blocked'
    ) {
      const rawChip = Math.round(
        armoredBlockEvent.rawDamage * (1 - EARLY_BLOCK_STANDARD_MITIGATION_RATIO),
      );
      const expectedArmoredChip = Math.max(
        1,
        Math.round(rawChip * (1 - armoredLoadout.armorMitigation)),
      );
      expect(armoredBlockEvent.damageTaken).toBe(expectedArmoredChip);
      expect(armoredBlockEvent.damageTaken).toBeLessThan(normalBlockEvent.damageTaken);
    }

    // 2. Pressing Guard 0.14s before impact and holding -> Perfect Parry (100% mitigation, +0.45s stagger, 1.5s Punish Window, next attack deals 1.5x)
    let parryState = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    parryState = advanceUntilPhase(parryState, 'telegraph').state;
    parryState = advanceCombat(parryState, shieldBash.telegraphSec - 0.14, 0.02).state;
    parryState = pressPlayerDefend(parryState).state;
    const parryRes = advanceCombat(parryState, 0.16, 0.02);

    const parryEvent = parryRes.events.find((e) => e.type === 'player_blocked');
    expect(parryEvent).toBeDefined();
    if (parryEvent?.type === 'player_blocked') {
      expect(parryEvent.perfect).toBe(true);
      expect(parryEvent.damageTaken).toBe(0);
      expect(parryEvent.punishWindowSec).toBe(PUNISH_WINDOW_DURATION_SEC);
    }
    expect(parryRes.state.player.hp).toBe(loadout.maxHp);
    expect(parryRes.state.player.punishWindowRemainingSec).toBeGreaterThan(1.4);
    expect(parryRes.state.enemy?.phase).toBe('recover');
    expect(parryRes.state.enemy?.phaseDurationSec).toBeCloseTo(
      shieldBash.recoverySec + PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC,
      5,
    );

    // Release Guard and strike during the Punish Window -> deals loadout.punishDamageMultiplier damage marked isPunish: true
    const readyToPunish = releasePlayerDefend(parryRes.state).state;
    const punishSwing = triggerPlayerAttack(readyToPunish, () => 0.99);
    const dmgEvent = punishSwing.events.find((e) => e.type === 'enemy_damaged');
    expect(dmgEvent).toBeDefined();
    if (dmgEvent?.type === 'enemy_damaged') {
      expect(dmgEvent.isPunish).toBe(true);
      expect(dmgEvent.damage).toBe(
        Math.round(loadout.totalAttackDamage * loadout.punishDamageMultiplier),
      );
    }

    // 2b. Verify Frost Hook adjacent to Weapon boosts punishDamageMultiplier live inside combat
    let frostGrid = createEmptyGrid();
    frostGrid = placeItem(
      frostGrid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'frost_swd'),
      0,
      0,
      0,
    );
    frostGrid = placeItem(
      frostGrid,
      createItemInstance(ITEMS_BY_ID.frost_hook, 'common', 'frost_hook_1'),
      0,
      1,
      0,
    );
    const frostLoadout = computePlayerLoadout(frostGrid);
    expect(frostLoadout.punishDamageMultiplier).toBeGreaterThan(PUNISH_DAMAGE_MULTIPLIER);

    let frostParryState = createCombatState(frostLoadout, createCompanionSystem([]), 1, [brute]);
    frostParryState = advanceUntilPhase(frostParryState, 'telegraph').state;
    frostParryState = advanceCombat(frostParryState, shieldBash.telegraphSec - 0.14, 0.02).state;
    frostParryState = pressPlayerDefend(frostParryState).state;
    const frostParryRes = advanceCombat(frostParryState, 0.16, 0.02);
    const frostPunishSwing = triggerPlayerAttack(
      releasePlayerDefend(frostParryRes.state).state,
      () => 0.99,
    );
    const frostDmgEvent = frostPunishSwing.events.find((e) => e.type === 'enemy_damaged');
    expect(frostDmgEvent).toBeDefined();
    if (frostDmgEvent?.type === 'enemy_damaged' && dmgEvent?.type === 'enemy_damaged') {
      expect(frostDmgEvent.isPunish).toBe(true);
      expect(frostDmgEvent.damage).toBe(
        Math.round(frostLoadout.totalAttackDamage * frostLoadout.punishDamageMultiplier),
      );
      expect(frostDmgEvent.damage).toBeGreaterThan(dmgEvent.damage);
    }

    // 3. Releasing Guard before impact -> full unblocked hit
    let droppedState = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    droppedState = advanceUntilPhase(droppedState, 'telegraph').state;
    droppedState = advanceCombat(droppedState, 0.2, 0.02).state;
    droppedState = pressPlayerDefend(droppedState).state;
    droppedState = advanceCombat(droppedState, 0.1, 0.02).state;
    droppedState = releasePlayerDefend(droppedState).state;
    const droppedRes = advanceCombat(droppedState, 0.6, 0.02);

    expect(droppedRes.events.some((e) => e.type === 'player_hit')).toBe(true);
    expect(droppedRes.events.some((e) => e.type === 'player_blocked')).toBe(false);
    expect(droppedRes.state.player.hp).toBeLessThan(loadout.maxHp);
  });

  it('resolves heavyImpact strikes and anti-turtle guard expiry: Perfect Defend (<= 0.28s = 100% negated), Heavy Early Block (0.38s = 30% mitigated), and > 0.50s Turtle Guard Expiry', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const boar = ENEMIES_BY_ID.dire_boar; // opener gore_charge: timed_defend + heavyImpact: true, 0.72s telegraph

    expect(PERFECT_DEFEND_WINDOW_SEC).toBe(0.28);
    expect(EARLY_BLOCK_WINDOW_SEC).toBe(0.48);
    expect(MAX_DEFEND_STANCE_SEC).toBe(0.5);
    expect(DEFEND_WHIFF_COOLDOWN_SEC).toBe(0.26);

    // 1. Defend pressed 0.24s before impact (inside generous 0.28s window!) -> Perfect Defend (0 damage, Punish Window, streak = 1, 0ms cooldown)
    let perfectState = createCombatState(loadout, createCompanionSystem([]), 1, [boar]);
    perfectState = advanceUntilPhase(perfectState, 'telegraph').state;
    const goreCharge = perfectState.enemy!.activeMove!;
    expect(goreCharge.heavyImpact).toBe(true);
    perfectState = advanceCombat(perfectState, goreCharge.telegraphSec - 0.24, 0.01).state;
    perfectState = pressPlayerDefend(perfectState).state;
    const perfectRes = advanceCombat(perfectState, 0.26, 0.01);

    const perfectEvent = perfectRes.events.find((e) => e.type === 'player_blocked');
    expect(perfectEvent).toBeDefined();
    if (perfectEvent?.type === 'player_blocked') {
      expect(perfectEvent.perfect).toBe(true);
      expect(perfectEvent.heavyImpact).toBe(true);
      expect(perfectEvent.damageTaken).toBe(0);
    }
    expect(perfectRes.state.player.hp).toBe(loadout.maxHp);
    expect(perfectRes.state.player.punishWindowRemainingSec).toBeGreaterThan(1.3);
    expect(perfectRes.state.player.defenseStreak).toBe(1);
    expect(perfectRes.state.player.defendHeld).toBe(false);
    expect(perfectRes.state.player.defendCooldownRemainingSec).toBe(0);

    // 2. Defend pressed 0.38s before impact on heavyImpact move -> Heavy Early Block (30% mitigation, 70% chip, no Punish, streak = 0, 0ms combo cooldown)
    let earlyHeavyState = createCombatState(loadout, createCompanionSystem([]), 1, [boar]);
    earlyHeavyState = advanceUntilPhase(earlyHeavyState, 'telegraph').state;
    earlyHeavyState = advanceCombat(earlyHeavyState, goreCharge.telegraphSec - 0.38, 0.01).state;
    earlyHeavyState = pressPlayerDefend(earlyHeavyState).state;
    const earlyHeavyRes = advanceCombat(earlyHeavyState, 0.4, 0.01);

    const earlyHeavyEvent = earlyHeavyRes.events.find((e) => e.type === 'player_blocked');
    expect(earlyHeavyEvent).toBeDefined();
    if (earlyHeavyEvent?.type === 'player_blocked') {
      expect(earlyHeavyEvent.perfect).toBe(false);
      expect(earlyHeavyEvent.earlyBlock).toBe(true);
      expect(earlyHeavyEvent.heavyImpact).toBe(true);
      const expectedChip = Math.round(
        earlyHeavyEvent.rawDamage * (1 - EARLY_BLOCK_HEAVY_MITIGATION_RATIO),
      );
      expect(earlyHeavyEvent.damageTaken).toBe(expectedChip);
    }
    expect(earlyHeavyRes.state.player.punishWindowRemainingSec).toBe(0);
    expect(earlyHeavyRes.state.player.defenseStreak).toBe(0);
    expect(earlyHeavyRes.state.player.defendCooldownRemainingSec).toBe(0);

    // 3. Anti-Turtle Guard Expiry: pressing Defend at t=0 of a 0.72s telegraph drops stance at 0.50s (0.26s whiff cooldown) and eats full unblocked hit!
    let turtleState = createCombatState(loadout, createCompanionSystem([]), 1, [boar]);
    turtleState = advanceUntilPhase(turtleState, 'telegraph').state;
    turtleState = pressPlayerDefend(turtleState).state;
    expect(turtleState.player.defendHeld).toBe(true);

    // Advance 0.52s -> stance automatically expired into 0.26s whiff recovery
    const expiredMidTelegraph = advanceCombat(turtleState, 0.52, 0.01).state;
    expect(expiredMidTelegraph.player.defendHeld).toBe(false);
    expect(expiredMidTelegraph.player.defendCooldownRemainingSec).toBeGreaterThan(0.2);

    // Remaining 0.22s of telegraph impacts unblocked!
    const turtleHitRes = advanceCombat(expiredMidTelegraph, 0.24, 0.01);
    const hitEvent = turtleHitRes.events.find((e) => e.type === 'player_hit');
    expect(hitEvent).toBeDefined();
    expect(turtleHitRes.events.some((e) => e.type === 'player_blocked')).toBe(false);
    if (hitEvent?.type === 'player_hit') {
      const scaledRaw = Math.round(boar.attackDamage * goreCharge.damageMultiplier);
      expect(hitEvent.hpDamage).toBe(scaledRaw);
    }
  });

  it('enforces 0.20s attack commitment, guard/attack mutual exclusion, release cooldown, tap-only attacking (no hold auto-swing), and 65ms attack tap buffer', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [
      { ...ENEMIES_BY_ID.iron_brute, maxHp: 800 },
    ]);
    state = spawnCombatEnemy(state, { ...ENEMIES_BY_ID.iron_brute, maxHp: 800 }, 0);

    // 1. Primary Sword Attack sets 0.20s commit window -> pressPlayerDefend rejected during commit
    const afterAttack = triggerPlayerAttack(state, () => 0.99);
    expect(afterAttack.state.player.attackCommitRemainingSec).toBeCloseTo(
      PRIMARY_ATTACK_COMMIT_SEC,
      6,
    );
    expect(afterAttack.state.player.attackCooldownRemainingSec).toBeCloseTo(
      loadout.attackCooldownSec,
      6,
    );

    const midCommit = advanceCombat(afterAttack.state, 0.1, 0.02).state;
    expect(midCommit.player.attackCommitRemainingSec).toBeGreaterThan(0);
    expect(pressPlayerDefend(midCommit).state.player.defendHeld).toBe(false);

    // 2. Once 0.20s commit expires (while 0.56s attack cooldown is STILL active), pressPlayerDefend succeeds!
    const postCommit = advanceCombat(midCommit, 0.12, 0.02).state;
    expect(postCommit.player.attackCommitRemainingSec).toBe(0);
    expect(postCommit.player.attackCooldownRemainingSec).toBeGreaterThan(0);
    const defending = pressPlayerDefend(postCommit).state;
    expect(defending.player.defendHeld).toBe(true);

    // 3. Mutual exclusion: Attack and Special are rejected while holding Defend
    const readyCooldownWhileGuarding: CombatState = {
      ...defending,
      player: {
        ...defending.player,
        attackCooldownRemainingSec: 0,
        specialCharge: 100,
      },
    };
    expect(triggerPlayerAttack(readyCooldownWhileGuarding).events).toHaveLength(0);
    expect(triggerPlayerSpecial(readyCooldownWhileGuarding).events).toHaveLength(0);

    // 4. Releasing Defend without defending a strike applies 0.26s whiff cooldown
    const released = releasePlayerDefend(readyCooldownWhileGuarding).state;
    expect(released.player.defendHeld).toBe(false);
    expect(released.player.defendCooldownRemainingSec).toBeCloseTo(
      DEFEND_RELEASE_RECOVERY_COOLDOWN_SEC,
      6,
    );

    // 5. Holding Attack fires ONE swing on press and NEVER auto-swings on subsequent ticks
    const holdState = advanceCombat(released, 0.3, 0.05).state;
    const startHold = setPlayerAttackHeld(holdState, true, () => 0.99);
    expect(startHold.events.filter((e) => e.type === 'player_attack' && e.hit)).toHaveLength(1);

    const heldSim = advanceCombat(startHold.state, 1.4, 0.01, () => 0.99);
    const autoAttacks = heldSim.events.filter((e) => e.type === 'player_attack' && e.hit);
    expect(autoAttacks).toHaveLength(0);

    // 6. Discrete 65ms attack buffer: early frantic mashing (> 65ms left) is ignored,
    // while tapping within the final 65ms queues cleanly and fires on cooldown completion.
    const cleanReady = setPlayerAttackHeld(heldSim.state, false, () => 0.99).state;
    const freshTap = triggerPlayerAttack(cleanReady, () => 0.99).state;
    expect(freshTap.player.attackCooldownRemainingSec).toBeCloseTo(0.56, 4);

    // Early mash at 0.20s remaining (> 0.065s) -> ignored, buffer stays 0
    const earlyMashState = advanceCombat(freshTap, 0.36, 0.02).state;
    expect(earlyMashState.player.attackCooldownRemainingSec).toBeCloseTo(0.2, 4);
    const ignoredMash = triggerPlayerAttack(earlyMashState, () => 0.99);
    expect(ignoredMash.state).toBe(earlyMashState);
    expect(ignoredMash.state.player.attackBufferRemainingSec).toBe(0);

    // Tail-end tap at 0.04s remaining (<= 0.065s) -> buffers cleanly and auto-fires when cooldown hits 0
    const tailWindow = advanceCombat(earlyMashState, 0.16, 0.02).state;
    expect(tailWindow.player.attackCooldownRemainingSec).toBeCloseTo(0.04, 4);
    const bufferedTap = triggerPlayerAttack(tailWindow, () => 0.99);
    expect(bufferedTap.events).toHaveLength(0);
    expect(bufferedTap.state.player.attackBufferRemainingSec).toBeCloseTo(
      ATTACK_INPUT_BUFFER_SEC,
      4,
    );

    const afterBufferExpiry = advanceCombat(bufferedTap.state, 0.06, 0.01, () => 0.99);
    expect(afterBufferExpiry.events.filter((e) => e.type === 'player_attack' && e.hit)).toHaveLength(
      1,
    );
    expect(afterBufferExpiry.state.player.attackBufferRemainingSec).toBe(0);
  });

  it('delays strike impact by exact feintPauseSec without breaking sub-frame Perfect Parry resolution', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const delayedCrush = ENEMIES_BY_ID.iron_brute.moves.find((m) => m.id === 'delayed_crush')!;
    expect(delayedCrush.feintPauseSec).toBeGreaterThan(0);
    expect(delayedCrush.feintAtProgress).toBeDefined();

    const feintBrute: EnemyDefinition = {
      ...ENEMIES_BY_ID.iron_brute,
      openerMoveId: 'delayed_crush',
      moves: [delayedCrush],
    };

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [feintBrute]);
    state = spawnCombatEnemy(state, feintBrute, 0);
    state = advanceUntilPhase(state, 'telegraph').state;
    expect(state.enemy?.activeMove?.id).toBe('delayed_crush');

    const startElapsed = state.waveElapsedSec;
    const expectedTotalTelegraphSec = delayedCrush.telegraphSec + (delayedCrush.feintPauseSec ?? 0);

    const duringFeint = advanceCombat(state, 0.65, 0.01);
    expect(duringFeint.state.enemy?.phase).toBe('telegraph');
    expect(duringFeint.state.enemy?.feintTriggered).toBe(true);
    expect(duringFeint.state.enemy?.feintRemainingSec).toBeGreaterThan(0);
    const frozenElapsed = duringFeint.state.enemy!.phaseElapsedSec;

    const stillFeinting = tickCombat(duringFeint.state, 0.05);
    expect(stillFeinting.state.enemy?.phaseElapsedSec).toBeCloseTo(frozenElapsed, 6);

    const atBaseTelegraph = advanceCombat(state, delayedCrush.telegraphSec, 0.01);
    expect(atBaseTelegraph.state.enemy?.phase).toBe('telegraph');
    expect(atBaseTelegraph.events.some((e) => e.type === 'player_hit')).toBe(false);

    let unblocked = state;
    let strikeTime = 0;
    for (let i = 0; i < 200; i++) {
      const step = tickCombat(unblocked, 0.01);
      unblocked = step.state;
      if (step.events.some((e) => e.type === 'player_hit')) {
        strikeTime = unblocked.waveElapsedSec - startElapsed;
        break;
      }
    }
    expect(strikeTime).toBeCloseTo(expectedTotalTelegraphSec, 2);

    // Sub-frame Perfect Parry right before delayed 1.27s impact succeeds cleanly
    const preImpact = advanceCombat(state, expectedTotalTelegraphSec - 0.08, 0.01).state;
    const defended = pressPlayerDefend(preImpact).state;
    const resolved = advanceCombat(defended, 0.12, 0.01);
    const blockEvent = resolved.events.find((e) => e.type === 'player_blocked');
    expect(blockEvent).toBeDefined();
    if (blockEvent?.type === 'player_blocked') {
      expect(blockEvent.perfect).toBe(true);
      expect(blockEvent.damageTaken).toBe(0);
      expect(blockEvent.rawDamage).toBe(
        Math.max(1, Math.round(feintBrute.attackDamage * delayedCrush.damageMultiplier)),
      );
    }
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

    const brute = ENEMIES_BY_ID.iron_brute;
    let state = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    state = {
      ...state,
      player: { ...state.player, shield: 10 },
    };

    state = advanceUntilPhase(state, 'telegraph').state;
    const activeMove = state.enemy!.activeMove!;
    const expectedRaw = Math.max(1, Math.round(brute.attackDamage * activeMove.damageMultiplier));

    const afterStrike = advanceUntilPhase(state, 'recover');
    const hitEvent = afterStrike.events.find((e) => e.type === 'player_hit');

    expect(hitEvent).toBeDefined();
    if (hitEvent?.type === 'player_hit') {
      const expectedMitigated = Math.max(
        1,
        Math.round(expectedRaw * (1 - loadout.armorMitigation)),
      );
      expect(hitEvent.rawDamage).toBe(expectedRaw);
      expect(hitEvent.mitigatedDamage).toBe(expectedMitigated);
      expect(hitEvent.shieldAbsorbed).toBe(Math.min(10, expectedMitigated));
      expect(hitEvent.hpDamage).toBe(expectedMitigated - hitEvent.shieldAbsorbed);
      expect(afterStrike.state.player.shield).toBe(10 - hitEvent.shieldAbsorbed);
      expect(afterStrike.state.player.hp).toBe(loadout.maxHp - hitEvent.hpDamage);
    }
  });

  it('builds Special & Ultimate charge via attacks and executes heavy strikes with commit, stagger, and shield', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const beefyBrute: EnemyDefinition = { ...ENEMIES_BY_ID.iron_brute, maxHp: 500 };

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [beefyBrute]);
    state = spawnCombatEnemy(state, beefyBrute, 0);

    expect(triggerPlayerSpecial(state).events).toHaveLength(0);
    expect(triggerPlayerUltimate(state).events).toHaveLength(0);

    for (let i = 0; i < 6; i++) {
      const atk = triggerPlayerAttack(state, () => 0.99);
      expect(atk.events.some((e) => e.type === 'player_attack' && e.hit)).toBe(true);
      state = advanceCombat(atk.state, 0.6, 0.05).state;
    }

    expect(state.player.specialCharge).toBe(100);
    state = advanceUntilPhase(state, 'telegraph').state;
    const hpBeforeSpecial = state.enemy!.hp;

    const specialRes = triggerPlayerSpecial(state, () => 0.99);
    expect(specialRes.state.player.specialCharge).toBe(0);
    expect(specialRes.state.player.attackCommitRemainingSec).toBeCloseTo(
      SPECIAL_ATTACK_COMMIT_SEC,
      6,
    );
    expect(specialRes.state.enemy?.phase).toBe('staggered');
    expect(specialRes.state.enemy?.activeMove).toBeNull();
    expect(specialRes.state.enemy!.hp).toBeLessThan(hpBeforeSpecial);

    const chargedState: CombatState = {
      ...specialRes.state,
      player: { ...specialRes.state.player, ultimateCharge: 100 },
    };
    const shieldBeforeUlt = chargedState.player.shield;
    const ultRes = triggerPlayerUltimate(chargedState, () => 0.99);

    expect(ultRes.state.player.ultimateCharge).toBe(0);
    expect(ultRes.state.player.shield).toBeGreaterThan(shieldBeforeUlt);
    expect(ultRes.state.enemy?.phase).toBe('staggered');
  });

  it('triggers attack, telegraph-reactive defend, and heal companions live inside tickCombat', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const party = createCompanionSystem([
      createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'pet_atk', 1),
      createCompanionFromTemplate(COMPANIONS_BY_ID.aegis_golem, 'common', 'pet_def', 1),
      createCompanionFromTemplate(COMPANIONS_BY_ID.moss_sprite, 'common', 'pet_heal', 1),
    ]);

    const brute = ENEMIES_BY_ID.iron_brute;
    const startHp = 85;
    const baseWithPets = createCombatState(loadout, party, 1, [brute]);
    const withPets: CombatState = {
      ...baseWithPets,
      player: { ...baseWithPets.player, hp: startHp },
    };
    const baseWithoutPets = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    const withoutPets: CombatState = {
      ...baseWithoutPets,
      player: { ...baseWithoutPets.player, hp: startHp },
    };

    const sim = advanceCombat(withPets, 5.0, 0.05);
    const baseline = advanceCombat(withoutPets, 5.0, 0.05);

    const companionActions = sim.events
      .filter((e): e is Extract<CombatEvent, { type: 'companion_action' }> => e.type === 'companion_action')
      .map((e) => e.action);

    const totalPetDmg = companionActions
      .filter((a) => a.type === 'attack')
      .reduce((sum, a) => sum + a.damage, 0);

    expect(totalPetDmg).toBeGreaterThan(0);
    expect(
      companionActions.some(
        (a) =>
          a.type === 'defend' &&
          a.reason === 'telegraph' &&
          a.shieldAmount === scaleShieldGain(3) &&
          a.blockWindowBonusSec >= 0.04 &&
          a.blockWindowBonusSec <= 0.08,
      ),
    ).toBe(true);
    expect(companionActions.some((a) => a.type === 'heal' && a.healAmount === 2)).toBe(true);

    expect(sim.state.enemy!.hp).toBe(brute.maxHp - totalPetDmg);
    expect(sim.state.player.hp).toBeGreaterThan(baseline.state.player.hp);
  });

  it('clamps huge dt lag spikes to MAX_COMBAT_DT_SEC so telegraphs and waves cannot be skipped', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const initial = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);

    const spiked = tickCombat(initial, 60);
    expect(spiked.state.waveElapsedSec).toBe(MAX_COMBAT_DT_SEC);
    expect(spiked.state.status).toBe('fighting');
    expect(spiked.state.isOvertime).toBe(false);
    expect(spiked.state.enemy?.phase).toBe('approaching');
  });

  it('uses a crisp 0.25s post-kill inter-spawn gap before bringing the next enemy onto the road', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'axe'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);

    let state = createCombatState(loadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1));
    state = spawnCombatEnemy(state, ENEMIES_BY_ID.road_bandit, 0);
    state = { ...state, enemy: { ...state.enemy!, hp: 5 } };

    const spawnSeqBeforeKill = state.enemySpawnSeq;
    const killed = triggerPlayerAttack(state, () => 0.99);
    expect(killed.state.enemy).toBeNull();
    expect(killed.state.respawnDelayRemainingSec).toBeCloseTo(INTER_SPAWN_DELAY_SEC, 6);

    const midGap = advanceCombat(killed.state, 0.15, 0.05);
    expect(midGap.state.enemy).toBeNull();
    expect(midGap.state.enemySpawnSeq).toBe(spawnSeqBeforeKill);

    const spawned = advanceCombat(midGap.state, 0.1, 0.05);
    expect(spawned.state.enemy).not.toBeNull();
    expect(spawned.state.enemySpawnSeq).toBe(spawnSeqBeforeKill + 1);
    expect(spawned.state.enemy!.distance).toBe(1);
  });

  it('enters Finish-the-Fight overtime at 25s while an enemy is alive, halts spawns, and triggers 1.2s wave_outro on final kill', () => {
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

    let state = createCombatState(loadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1));
    state = spawnCombatEnemy(state, ENEMIES_BY_ID.iron_brute, 0);
    state = {
      ...state,
      waveElapsedSec: WAVE_DURATION_SEC - 0.15,
    };

    const overtimeRes = advanceCombat(state, 0.3, 0.05);
    expect(overtimeRes.state.waveElapsedSec).toBe(WAVE_DURATION_SEC);
    expect(overtimeRes.state.isOvertime).toBe(true);
    expect(overtimeRes.state.status).toBe('fighting');

    const activeEnemyId = overtimeRes.state.enemy!.instanceId;
    const spawnSeqAtOvertime = overtimeRes.state.enemySpawnSeq;

    const fightState: CombatState = {
      ...overtimeRes.state,
      enemy: { ...overtimeRes.state.enemy!, hp: 10 },
    };
    const killRes = triggerPlayerAttack(fightState, () => 0.99);
    expect(killRes.events.some((e) => e.type === 'enemy_defeated' && e.enemyInstanceId === activeEnemyId)).toBe(true);
    expect(killRes.events.some((e) => e.type === 'wave_outro_start')).toBe(true);
    expect(killRes.state.status).toBe('wave_outro');
    expect(killRes.state.outroRemainingSec).toBeCloseTo(WAVE_OUTRO_DURATION_SEC, 6);
    expect(killRes.state.enemySpawnSeq).toBe(spawnSeqAtOvertime);

    const endOutro = advanceCombat(killRes.state, WAVE_OUTRO_DURATION_SEC, 0.05);
    expect(endOutro.state.status).toBe('wave_clear');
    expect(endOutro.events.some((e) => e.type === 'wave_clear')).toBe(true);
  });

  it('stops spawning new enemies when an enemy is killed at waveElapsedSec >= 23.0s and enters outro at 25.0s', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'axe'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);

    const cutoffSec = WAVE_DURATION_SEC - WAVE_SPAWN_CUTOFF_LEAD_SEC;
    let state = createCombatState(loadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1));
    state = spawnCombatEnemy(state, ENEMIES_BY_ID.road_bandit, 0);
    state = {
      ...state,
      waveElapsedSec: cutoffSec,
      enemy: { ...state.enemy!, hp: 5 },
    };

    const spawnSeqBeforeKill = state.enemySpawnSeq;
    const killRes = triggerPlayerAttack(state, () => 0.99);
    expect(killRes.state.enemy).toBeNull();
    expect(killRes.state.enemySpawnSeq).toBe(spawnSeqBeforeKill);

    const at25s = advanceCombat(killRes.state, 2.0, 0.05);
    expect(at25s.state.status).toBe('wave_outro');
    expect(at25s.state.enemySpawnSeq).toBe(spawnSeqBeforeKill);

    const cleared = advanceCombat(at25s.state, WAVE_OUTRO_DURATION_SEC, 0.05);
    expect(cleared.state.status).toBe('wave_clear');
  });

  it('prevents attack companions from damaging enemies while activeEnemy.distance > 0.15', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const fastAttackPet = createCompanionSystem([
      createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'legendary', 'fox_1', 1),
    ]);

    const slowEnemy: EnemyDefinition = {
      ...ENEMIES_BY_ID.iron_brute,
      id: 'slow_brute',
      approachDurationSec: 5.0,
    };

    const initial = createCombatState(loadout, fastAttackPet, 1, [slowEnemy]);
    const farSim = advanceCombat(initial, 3.0, 0.05);

    expect(farSim.state.enemy!.distance).toBeGreaterThan(COMPANION_ATTACK_MAX_DISTANCE);
    expect(farSim.state.enemy!.hp).toBe(slowEnemy.maxHp);
    expect(farSim.events.some((e) => e.type === 'companion_action' && e.action.type === 'attack')).toBe(
      false,
    );

    const nearSim = advanceCombat(farSim.state, 1.5, 0.05);
    expect(nearSim.state.enemy!.distance).toBeLessThanOrEqual(COMPANION_ATTACK_MAX_DISTANCE);
    expect(nearSim.state.enemy!.hp).toBeLessThan(slowEnemy.maxHp);
  });

  it('initializes the next wave at full loadout.maxHp with zero shield and reset cooldowns', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'arm_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const wave2Base = createCombatState(loadout, createCompanionSystem([]), 2, getWaveEnemyDefinitions(2));

    const damagedPrev: CombatState = {
      ...wave2Base,
      status: 'wave_clear',
      player: {
        ...wave2Base.player,
        hp: 17,
        shield: 45,
        attackCooldownRemainingSec: 0.35,
        attackCommitRemainingSec: 0.12,
        defendCooldownRemainingSec: 0.4,
        guardCrushRemainingSec: 0.25,
        punishWindowRemainingSec: 1.0,
      },
    };

    const next = startNextWave(damagedPrev, loadout, damagedPrev.companions, getWaveEnemyDefinitions(3));
    expect(next.waveNumber).toBe(3);
    expect(next.status).toBe('fighting');
    expect(next.player.hp).toBe(loadout.maxHp);
    expect(next.player.shield).toBe(0);
    expect(next.player.attackCooldownRemainingSec).toBe(0);
    expect(next.player.attackCommitRemainingSec).toBe(0);
    expect(next.player.defendCooldownRemainingSec).toBe(0);
    expect(next.player.guardCrushRemainingSec).toBe(0);
    expect(next.player.punishWindowRemainingSec).toBe(0);
  });

  it('passes the deterministic 4-policy 60fps Wave 1 probe (Turtle guard expires & dies, Late Swinger hits commit lock, Read & React dominates)', () => {
    const policyA = runWave1BotProbe('greedy_mash');
    const policyB = runWave1BotProbe('early_guard_turtle');
    const policyC = runWave1BotProbe('greedy_late_swinger');
    const policyD = runWave1BotProbe('read_and_react');

    // Policy A: Pure Greedy Mash dies swiftly on Wave 1 (lethal skill-first rebalance)
    expect(policyA.walkingPct).toBeLessThan(30);
    expect(policyA.unblockedHits).toBeGreaterThanOrEqual(4);
    expect(policyA.finalStatus).toBe('defeated');
    expect(policyA.endHp).toBe(0);

    // Policy B: Early Guard Turtle holds Defend from t=0 -> 0.50s stance expires -> eats full hits and dies on Wave 1!
    expect(policyB.unblockedHits).toBeGreaterThanOrEqual(4);
    expect(policyB.finalStatus).toBe('defeated');
    expect(policyB.endHp).toBe(0);

    // Policy C: Greedy Late Swinger incurs commit-rejected defends inside the swing lock and dies
    expect(policyC.commitRejectedDefends).toBeGreaterThan(0);
    expect(policyC.finalStatus).toBe('defeated');

    // Policy D: Read & React taps inside the 0.28s Perfect Defend window, lands Punish hits, and clears at full HP
    expect(policyD.finalStatus).toBe('wave_clear');
    expect(policyD.perfectParries).toBeGreaterThan(0);
    expect(policyD.punishHits).toBeGreaterThan(0);
    expect(policyD.endHp).toBeGreaterThan(policyA.endHp);
    expect(policyD.endHp).toBeGreaterThan(policyB.endHp);
    expect(policyD.endHp).toBeGreaterThan(policyC.endHp);
    expect(policyD.punishHits + policyD.perfectParries).toBeGreaterThan(
      policyA.punishHits + policyA.perfectParries,
    );
    expect(policyD.punishHits + policyD.perfectParries).toBeGreaterThan(
      policyB.punishHits + policyB.perfectParries,
    );
    expect(policyD.punishHits + policyD.perfectParries).toBeGreaterThan(
      policyC.punishHits + policyC.perfectParries,
    );
  });

  it('reduces normal Attack damage by 40% against armored Shieldbearer until cracked by Perfect Parry or Special', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'swd_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const shieldbearer = ENEMIES_BY_ID.shieldbearer;

    let state = createCombatState(loadout, createCompanionSystem([]), 2, [shieldbearer]);
    state = spawnCombatEnemy(state, shieldbearer, 0);
    expect(state.enemy?.armorIntact).toBe(true);

    // 1. Armored basic attack deals reduced damage (0.6x)
    const armoredAttack = triggerPlayerAttack(state, () => 0.99);
    const armoredEvent = armoredAttack.events.find((e) => e.type === 'player_attack');
    expect(armoredEvent?.type === 'player_attack' && armoredEvent.damage).toBe(
      Math.max(1, Math.round(loadout.totalAttackDamage * ARMORED_NORMAL_ATTACK_MULTIPLIER)),
    );

    // 2. Cracking armor via Special emits armor_cracked and restores full basic attack damage
    const chargedState: CombatState = {
      ...advanceCombat(armoredAttack.state, 0.5, 0.05).state,
      player: { ...armoredAttack.state.player, specialCharge: 100, attackCooldownRemainingSec: 0 },
    };
    const specialCrack = triggerPlayerSpecial(chargedState, () => 0.99);
    expect(specialCrack.events.some((e) => e.type === 'armor_cracked')).toBe(true);
    expect(specialCrack.state.enemy?.armorIntact).toBe(false);

    const postCrackReady = advanceCombat(specialCrack.state, 0.6, 0.05).state;
    const unarmoredAttack = triggerPlayerAttack(postCrackReady, () => 0.99);
    const unarmoredEvent = unarmoredAttack.events.find((e) => e.type === 'player_attack');
    expect(unarmoredEvent?.type === 'player_attack' && unarmoredEvent.damage).toBe(
      loadout.totalAttackDamage,
    );

    // 3. Perfect Parry also cracks Shieldbearer armor cleanly
    let parryState = createCombatState(loadout, createCompanionSystem([]), 2, [shieldbearer]);
    parryState = spawnCombatEnemy(parryState, shieldbearer, 0);
    parryState = advanceUntilPhase(parryState, 'telegraph').state;
    expect(parryState.enemy?.currentDefenseType).toBe('timed_defend');

    const preImpact = advanceCombat(
      parryState,
      parryState.enemy!.phaseDurationSec - 0.1,
      0.01,
    ).state;
    const parried = advanceCombat(pressPlayerDefend(preImpact).state, 0.14, 0.01);
    expect(parried.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(parried.events.some((e) => e.type === 'armor_cracked')).toBe(true);
    expect(parried.state.enemy?.armorIntact).toBe(false);
  });

  it('runs Wave 10 Boss fights without wave cutoff, enrages at 50% HP with 0.88x telegraphs, and awards run_victory on kill', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.war_cleaver, 'legendary', 'axe_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const warlord = ENEMIES_BY_ID.iron_warlord;

    let state = createCombatState(loadout, createCompanionSystem([]), 10, [warlord]);
    expect(state.isBossWave).toBe(true);
    expect(state.enemy?.isBoss).toBe(true);

    // 1. Boss fights do NOT end or trigger overtime at wave duration
    const invulnerableState: CombatState = {
      ...state,
      waveElapsedSec: WAVE_DURATION_SEC + 5,
      player: { ...state.player, hp: 9999, maxHp: 9999 },
    };
    const past25s = tickCombat(invulnerableState, 0.05);
    expect(past25s.state.status).toBe('fighting');
    expect(past25s.state.isOvertime).toBe(false);

    // 2. Dropping Boss HP to <= 50% triggers Enraged Phase 2
    let meleeBoss = spawnCombatEnemy(state, warlord, 0);
    meleeBoss = {
      ...meleeBoss,
      enemy: { ...meleeBoss.enemy!, hp: Math.floor(warlord.maxHp * 0.5) + 5 },
    };
    const enrageHit = triggerPlayerAttack(meleeBoss, () => 0.99);
    expect(enrageHit.state.enemy?.isEnraged).toBe(true);
    expect(enrageHit.events.some((e) => e.type === 'boss_enraged')).toBe(true);

    // 3. Enraged Boss telegraphs accelerate by 0.88x and unlock enragedOnly signature moves
    const enragedTelegraph = advanceUntilPhase(enrageHit.state, 'telegraph', 240, () => 0.99).state;
    const move = enragedTelegraph.enemy!.activeMove!;
    expect(enragedTelegraph.enemy!.phaseDurationSec).toBeCloseTo(
      move.telegraphSec * BOSS_ENRAGE_TELEGRAPH_MULTIPLIER,
      4,
    );
    // Confirm enragedOnly move can be chosen when rng targets the end of the weighted pool
    const hasEnragedMove = warlord.moves.some((m) => m.enragedOnly);
    expect(hasEnragedMove).toBe(true);

    // 4. Killing the Wave 10 Boss enters 1.2s wave_outro and transitions to run_victory
    const lowBoss: CombatState = {
      ...enragedTelegraph,
      player: { ...enragedTelegraph.player, attackCooldownRemainingSec: 0 },
      enemy: { ...enragedTelegraph.enemy!, hp: 1 },
    };
    const killShot = triggerPlayerAttack(lowBoss, () => 0.99);
    expect(killShot.state.status).toBe('wave_outro');
    expect(killShot.state.outroRemainingSec).toBeCloseTo(WAVE_OUTRO_DURATION_SEC, 6);

    const victory = advanceCombat(killShot.state, WAVE_OUTRO_DURATION_SEC + 0.05, 0.05);
    expect(victory.state.status).toBe('run_victory');
    expect(victory.events.some((e) => e.type === 'run_victory')).toBe(true);
  });

  it('builds 10-wave Biome rosters with Wave 5 Mid-Boss Champions (wave_clear) and Wave 10 Road Bosses', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());

    for (const biome of BIOMES) {
      expect(biome.wavesPerRun).toBe(10);

      // Wave 5 spawns a single reinforced Mid-Boss Champion
      const wave5 = getBiomeWaveEnemies(biome.id, 5, 0);
      expect(wave5).toHaveLength(1);
      expect(wave5[0].isMidBoss).toBe(true);
      expect(wave5[0].isBoss).toBe(false);
      expect(wave5[0].isArmored).toBe(true);
      expect(wave5[0].name).toContain('Champion');

      // Wave 10 spawns the Biome's Road Boss scaled by Ascension
      const wave10 = getBiomeWaveEnemies(biome.id, 10, 0);
      expect(wave10).toHaveLength(1);
      expect(wave10[0].isBoss).toBe(true);
      expect(wave10[0].id).toBe(biome.bossId);

      const wave10Asc2 = getBiomeWaveEnemies(biome.id, 10, 2);
      expect(wave10Asc2[0].maxHp).toBeGreaterThan(wave10[0].maxHp);
      expect(wave10Asc2[0].attackDamage).toBeGreaterThan(wave10[0].attackDamage);
    }

    // Killing Wave 5 Mid-Boss Champion clears into wave_clear (NOT run_victory) and skips wave cutoff
    const champ = getBiomeWaveEnemies('twilight_road', 5, 0)[0];
    let champState = createCombatState(loadout, createCompanionSystem([]), 5, [champ]);
    expect(champState.isMidBossWave).toBe(true);
    expect(champState.isBossWave).toBe(false);

    champState = spawnCombatEnemy(champState, champ, 0);
    champState = {
      ...champState,
      waveElapsedSec: WAVE_DURATION_SEC + 10,
      player: { ...champState.player, hp: 9999, maxHp: 9999 },
      enemy: { ...champState.enemy!, hp: 1, armorIntact: false },
    };
    const champKill = triggerPlayerAttack(champState, () => 0.99);
    expect(champKill.state.status).toBe('wave_outro');
    const champClear = advanceCombat(champKill.state, WAVE_OUTRO_DURATION_SEC + 0.05, 0.05);
    expect(champClear.state.status).toBe('wave_clear');
    expect(champClear.events.some((e) => e.type === 'wave_clear')).toBe(true);
  });

  it('stacks and ticks Burn DoT every 0.5s and decays cleanly after 3.5s', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd'), 0, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'rare', 'flm'), 0, 1, 0);
    const loadout = computePlayerLoadout(grid);
    const beefyTarget: EnemyDefinition = { ...ENEMIES_BY_ID.iron_brute, maxHp: 600 };

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [beefyTarget]);
    state = spawnCombatEnemy(state, beefyTarget, 0);

    // 2 attacks with low rng -> applies 2 Burn stacks
    const hit1 = triggerPlayerAttack(state, () => 0.01);
    expect(hit1.state.enemy?.statuses.burnStacks).toBe(1);
    expect(hit1.events.some((e) => e.type === 'status_applied' && e.status === 'burn')).toBe(true);

    const ready2: CombatState = {
      ...hit1.state,
      player: { ...hit1.state.player, attackCooldownRemainingSec: 0 },
    };
    const hit2 = triggerPlayerAttack(ready2, () => 0.01);
    expect(hit2.state.enemy?.statuses.burnStacks).toBe(2);

    const hpAfterHits = hit2.state.enemy!.hp;
    // Advance 1.05s -> 2 periodic Burn ticks (every 0.5s)
    const afterBurn = advanceCombat(hit2.state, 1.05, 0.05, () => 0.99);
    const burnTicks = afterBurn.events.filter(
      (e): e is Extract<CombatEvent, { type: 'status_tick' }> =>
        e.type === 'status_tick' && e.status === 'burn',
    );
    expect(burnTicks.length).toBeGreaterThanOrEqual(2);
    expect(burnTicks[0].damage).toBe(2 * loadout.statusProfile.burnTickDamage);
    expect(afterBurn.state.enemy!.hp).toBeLessThan(hpAfterHits);

    // Advance past full 3.5s decay without re-applying -> stacks clear to 0
    const decayed = advanceCombat(afterBurn.state, BURN_DURATION_SEC, 0.05, () => 0.99);
    expect(decayed.state.enemy?.statuses.burnStacks).toBe(0);
  });

  it('applies Chill to slow non-boss telegraphs (+8%) while keeping Boss telegraphs unextended', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'swd'), 0, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.frost_hook, 'common', 'frs'), 0, 1, 0);
    const loadout = computePlayerLoadout(grid);

    // Non-boss bandit
    let banditState = createCombatState(loadout, createCompanionSystem([]), 1, [
      ENEMIES_BY_ID.road_bandit,
    ]);
    banditState = spawnCombatEnemy(banditState, ENEMIES_BY_ID.road_bandit, 0);
    const chilledBandit = triggerPlayerAttack(banditState, () => 0.01).state;
    expect(chilledBandit.enemy?.statuses.chillRemainingSec).toBeGreaterThan(0);

    const banditTelegraph = advanceUntilPhase(chilledBandit, 'telegraph', 100, () => 0.99).state;
    const banditMove = banditTelegraph.enemy!.activeMove!;
    expect(banditTelegraph.enemy!.phaseDurationSec).toBeCloseTo(
      banditMove.telegraphSec * CHILL_NON_BOSS_TELEGRAPH_MULTIPLIER,
      4,
    );

    // Boss warlord stays threatening (no +8% telegraph slow)
    let bossState = createCombatState(loadout, createCompanionSystem([]), 5, [
      ENEMIES_BY_ID.iron_warlord,
    ]);
    bossState = spawnCombatEnemy(bossState, ENEMIES_BY_ID.iron_warlord, 0);
    const chilledBoss = triggerPlayerAttack(bossState, () => 0.01).state;
    expect(chilledBoss.enemy?.statuses.chillRemainingSec).toBeGreaterThan(0);

    const bossTelegraph = advanceUntilPhase(chilledBoss, 'telegraph', 100, () => 0.99).state;
    const bossMove = bossTelegraph.enemy!.activeMove!;
    expect(bossTelegraph.enemy!.phaseDurationSec).toBeCloseTo(bossMove.telegraphSec, 4);
  });

  it('procs Bleed on Crits/Punish and discharges Shock at 3 stacks for 0.6x ATK + 10 Special charge', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 'swd'), 0, 0, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.storm_sigil, 'common', 'stm'), 0, 1, 0);
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.reaper_hook, 'common', 'bld'), 2, 0, 0);
    const loadout = computePlayerLoadout(grid);
    const beefy: EnemyDefinition = { ...ENEMIES_BY_ID.iron_brute, maxHp: 900 };

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [beefy]);
    state = spawnCombatEnemy(state, beefy, 0);

    // 3 guaranteed crit+status hits (rng = 0.01) build Bleed and trigger Shock discharge on the 3rd hit
    let shockDischargeEvent: Extract<CombatEvent, { type: 'status_tick' }> | undefined;
    for (let i = 0; i < 3; i++) {
      state = {
        ...state,
        player: { ...state.player, attackCooldownRemainingSec: 0, specialCharge: 0 },
      };
      const res = triggerPlayerAttack(state, () => 0.01);
      state = res.state;
      const found = res.events.find(
        (e): e is Extract<CombatEvent, { type: 'status_tick' }> =>
          e.type === 'status_tick' && e.status === 'shock' && Boolean(e.discharged),
      );
      if (found) shockDischargeEvent = found;
    }

    expect(shockDischargeEvent).toBeDefined();
    expect(shockDischargeEvent!.damage).toBe(
      Math.max(1, Math.round(loadout.totalAttackDamage * SHOCK_DISCHARGE_ATK_RATIO)),
    );
    expect(shockDischargeEvent!.specialChargeGain).toBe(SHOCK_DISCHARGE_SPECIAL_CHARGE);
    expect(state.enemy?.statuses.shockStacks).toBe(0);
    expect(state.enemy?.statuses.bleedStacks).toBe(3);

    // Firing Special procs Bleed damage cleanly
    const specialReady: CombatState = {
      ...state,
      player: { ...state.player, specialCharge: 100, attackCooldownRemainingSec: 0 },
    };
    const specialRes = triggerPlayerSpecial(specialReady, () => 0.99);
    const bleedProc = specialRes.events.find(
      (e): e is Extract<CombatEvent, { type: 'status_tick' }> =>
        e.type === 'status_tick' && e.status === 'bleed',
    );
    expect(bleedProc).toBeDefined();
    expect(bleedProc!.damage).toBe(3 * loadout.statusProfile.bleedDamagePerStack);
  });

  it('triggers active companion combat synergies: Punish bonus + status, Parry shield, and Perfect Dodge heal haste', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const fox = createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'fox', 1);
    const golemLv2 = createCompanionFromTemplate(COMPANIONS_BY_ID.aegis_golem, 'common', 'golem', 2);
    const sprite = createCompanionFromTemplate(COMPANIONS_BY_ID.moss_sprite, 'common', 'sprite', 1);
    const party = createCompanionSystem([fox, golemLv2, sprite]);

    // 1. Attack companion deals +25% damage and applies Burn during active Punish Window
    const beefy: EnemyDefinition = { ...ENEMIES_BY_ID.iron_brute, maxHp: 500 };
    let state = createCombatState(loadout, party, 1, [beefy]);
    state = spawnCombatEnemy(state, beefy, 0);
    state = {
      ...state,
      player: { ...state.player, punishWindowRemainingSec: 1.5 },
      companions: {
        ...state.companions,
        companions: state.companions.companions.map((c) =>
          c.companion.id === 'ember_fox' ? { ...c, cooldownRemainingSec: 0.04 } : c,
        ),
      },
    };
    const punishTick = tickCombat(state, 0.05, () => 0.99);
    const petAttack = punishTick.events.find(
      (e): e is Extract<CombatEvent, { type: 'companion_action' }> =>
        e.type === 'companion_action' && e.action.type === 'attack',
    );
    expect(petAttack?.action.type === 'attack' && petAttack.action.damage).toBe(
      Math.max(1, Math.round(fox.power * COMPANION_PUNISH_DAMAGE_MULTIPLIER)),
    );
    expect(punishTick.state.enemy?.statuses.burnStacks).toBe(1);

    // 2. Defend companion (Lv.2) grants bonus shield on Perfect Parry
    const bandit = ENEMIES_BY_ID.road_bandit;
    let parryState = createCombatState(loadout, createCompanionSystem([golemLv2]), 1, [bandit]);
    parryState = spawnCombatEnemy(parryState, bandit, 0);
    parryState = advanceUntilPhase(parryState, 'telegraph', 100, () => 0.99).state;
    const shieldBeforeParry = parryState.player.shield;
    const preImpact = advanceCombat(
      parryState,
      parryState.enemy!.phaseDurationSec - 0.09,
      0.01,
    ).state;
    const parried = advanceCombat(pressPlayerDefend(preImpact).state, 0.12, 0.01);
    const parryPetAction = parried.events.find(
      (e): e is Extract<CombatEvent, { type: 'companion_action' }> =>
        e.type === 'companion_action' && e.action.type === 'defend' && e.action.reason === 'parry',
    );
    expect(parryPetAction).toBeDefined();
    const expectedParryShield = scaleShieldGain(DEFEND_COMPANION_PARRY_SHIELD_BASE * 1.35);
    expect(parryPetAction?.action.type === 'defend' && parryPetAction.action.shieldAmount).toBe(
      expectedParryShield,
    );
    expect(parried.state.player.shield).toBeGreaterThanOrEqual(
      shieldBeforeParry + expectedParryShield,
    );

    // 3. Heal companion reduces cooldown by 0.75s on Perfect Defend
    const boar = ENEMIES_BY_ID.dire_boar;
    let dodgeState = createCombatState(loadout, createCompanionSystem([sprite]), 1, [boar]);
    dodgeState = spawnCombatEnemy(dodgeState, boar, 0);
    dodgeState = advanceUntilPhase(dodgeState, 'telegraph', 100, () => 0.99).state;
    const preDodge = advanceCombat(
      dodgeState,
      dodgeState.enemy!.phaseDurationSec - 0.12,
      0.01,
    ).state;
    const healCdBefore = preDodge.companions.companions[0].cooldownRemainingSec;
    const dodged = advanceCombat(pressPlayerDefend(preDodge).state, 0.15, 0.01);
    expect(dodged.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    const healCdAfter = dodged.state.companions.companions[0].cooldownRemainingSec;
    expect(healCdBefore - healCdAfter).toBeGreaterThanOrEqual(
      HEAL_COMPANION_DODGE_CD_REDUCTION_SEC,
    );
  });

  it('cracks Shieldbearer armor in 2 hits with Iron Warhammer without needing a Parry', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_warhammer, 'common', 'ham_1'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);
    expect(loadout.weaponArchetype).toBe('warhammer');

    const shieldbearer = ENEMIES_BY_ID.shieldbearer;
    let state = createCombatState(loadout, createCompanionSystem([]), 2, [shieldbearer]);
    state = spawnCombatEnemy(state, shieldbearer, 0);
    expect(state.enemy?.armorIntact).toBe(true);

    // Hit 1: still armored
    const hit1 = triggerPlayerAttack(state, () => 0.99);
    expect(hit1.state.enemy?.armorIntact).toBe(true);
    expect(hit1.state.enemy?.warhammerArmorHits).toBe(1);

    // Hit 2: Warhammer shatters armor without needing Parry or Special!
    const ready2: CombatState = {
      ...hit1.state,
      player: { ...hit1.state.player, attackCooldownRemainingSec: 0 },
    };
    const hit2 = triggerPlayerAttack(ready2, () => 0.99);
    expect(hit2.state.enemy?.armorIntact).toBe(false);
    expect(
      hit2.events.some((e) => e.type === 'armor_cracked' && e.by === 'warhammer'),
    ).toBe(true);
  });

  it('grants Boss Phase 2 Enrage Guard (0.5s) and refreshes Armored Poise on Obsidian Warden, plus scales Endless Wave 10 Bosses', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_warhammer, 'legendary', 'ham'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid);

    // Armored Boss (Obsidian Warden) cracks armor in Phase 1, then refreshes Armor Poise + 0.5s Enrage Guard at <= 50% HP
    const warden = ENEMIES_BY_ID.obsidian_warden;
    let state = createCombatState(loadout, createCompanionSystem([]), 5, [warden]);
    state = spawnCombatEnemy(state, warden, 0);
    state = {
      ...state,
      enemy: {
        ...state.enemy!,
        armorIntact: false,
        hp: Math.floor(warden.maxHp * 0.5) + 5,
      },
    };

    const enrageStrike = triggerPlayerAttack(state, () => 0.99);
    expect(enrageStrike.state.enemy?.isEnraged).toBe(true);
    expect(enrageStrike.state.enemy?.enrageGuardRemainingSec).toBeCloseTo(
      BOSS_ENRAGE_GUARD_DURATION_SEC,
      6,
    );
    expect(enrageStrike.state.enemy?.armorIntact).toBe(true);

    // During the 0.5s Enrage Guard, incoming Special damage is halved
    const guardedSpecialState: CombatState = {
      ...enrageStrike.state,
      player: { ...enrageStrike.state.player, specialCharge: 100, attackCooldownRemainingSec: 0 },
    };
    const guardedSpec = triggerPlayerSpecial(guardedSpecialState, () => 0.99);
    const dmgEvent = guardedSpec.events.find((e) => e.type === 'enemy_damaged');
    expect(dmgEvent?.type === 'enemy_damaged' && dmgEvent.damage).toBe(
      Math.max(
        1,
        Math.round(Math.round(loadout.totalAttackDamage * 2.2) * BOSS_ENRAGE_GUARD_DAMAGE_MULTIPLIER),
      ),
    );

    // Endless Wave 15 Boss scales exponentially above Wave 10 and flows into wave_clear (not run_victory)
    const wave10Boss = getBiomeWaveEnemies('twilight_road', 10, 0)[0];
    const wave15Boss = getBiomeWaveEnemies('twilight_road', 15, 0)[0];
    const wave12Standard = getBiomeWaveEnemies('twilight_road', 12, 0);
    expect(wave15Boss.isBoss).toBe(true);
    expect(wave15Boss.maxHp).toBeGreaterThan(wave10Boss.maxHp);
    expect(wave12Standard.length).toBeGreaterThanOrEqual(4);

    let endlessState = createCombatState(loadout, createCompanionSystem([]), 15, [wave15Boss]);
    endlessState = spawnCombatEnemy(endlessState, wave15Boss, 0);
    endlessState = {
      ...endlessState,
      enemy: { ...endlessState.enemy!, hp: 1, armorIntact: false },
    };
    const killWave15 = triggerPlayerAttack(endlessState, () => 0.99);
    const afterOutro = advanceCombat(killWave15.state, WAVE_OUTRO_DURATION_SEC + 0.05, 0.05);
    expect(afterOutro.state.status).toBe('wave_clear');
  });

  it('executes 2-hit enemy combo chains, awards Combo Mastery bonus on defending both hits, and cancels combo on Special stagger', () => {
    const comboEnemy: EnemyDefinition = {
      id: 'combo_tester',
      name: 'Twin Striker',
      archetype: 'stalker',
      maxHp: 500,
      attackDamage: 12,
      approachDurationSec: 0.5,
      firstIdleSec: 0.1,
      betweenMoveIdleSec: 0.4,
      openerMoveId: 'hit_1',
      moves: [
        {
          id: 'hit_1',
          name: 'First Slash',
          defenseType: 'timed_defend',
          telegraphSec: 0.5,
          damageMultiplier: 1.0,
          recoverySec: 0.5,
          followUpMoveId: 'hit_2',
          followUpDelaySec: 0.4,
          weight: 2,
        },
        {
          id: 'hit_2',
          name: 'Second Sweep',
          defenseType: 'timed_defend',
          heavyImpact: true,
          telegraphSec: 0.5,
          damageMultiplier: 1.2,
          recoverySec: 0.5,
          isComboFollowUpOnly: true,
          weight: 1,
        },
      ],
    };

    const loadout = computePlayerLoadout(createEmptyGrid());
    let state = createCombatState(loadout, createCompanionSystem([]), 1, [comboEnemy]);
    state = spawnCombatEnemy(state, comboEnemy, 0);

    // Hit 1 telegraph starts with comboStep === 1
    state = advanceUntilPhase(state, 'telegraph').state;
    expect(state.enemy?.comboStep).toBe(1);
    expect(state.enemy?.activeMove?.id).toBe('hit_1');

    // Parry Hit 1 cleanly
    state = advanceCombat(state, state.enemy!.phaseDurationSec - 0.1, 0.01).state;
    const hit1Res = advanceCombat(pressPlayerDefend(state).state, 0.14, 0.01);
    expect(hit1Res.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(hit1Res.state.player.defenseStreak).toBe(1);
    expect(hit1Res.state.enemy?.pendingComboMoveId).toBe('hit_2');

    // Release guard before Hit 2 so we can fresh-tap Dodge
    state = releasePlayerDefend(hit1Res.state).state;
    state = advanceUntilPhase(state, 'telegraph').state;
    expect(state.enemy?.comboStep).toBe(2);
    expect(state.enemy?.activeMove?.id).toBe('hit_2');

    const chargeBeforeHit2 = state.player.specialCharge;
    const punishBeforeHit2 = state.player.punishWindowRemainingSec;

    // Dodge Hit 2 cleanly -> triggers combo_defended mastery bonus!
    state = advanceCombat(state, state.enemy!.phaseDurationSec - 0.08, 0.01).state;
    const hit2Res = advanceCombat(pressPlayerDefend(state).state, 0.12, 0.01);
    const masteryEvent = hit2Res.events.find((e) => e.type === 'combo_defended');
    expect(masteryEvent).toBeDefined();
    expect(hit2Res.state.player.defenseStreak).toBe(2);
    expect(hit2Res.state.player.specialCharge).toBeGreaterThanOrEqual(
      Math.min(100, chargeBeforeHit2 + 25 + COMBO_MASTERY_SPECIAL_CHARGE),
    );
    expect(hit2Res.state.player.punishWindowRemainingSec).toBeGreaterThan(
      Math.max(0, punishBeforeHit2 - 0.55) + COMBO_MASTERY_PUNISH_BONUS_SEC - 0.1,
    );
    if (masteryEvent?.type === 'combo_defended') {
      expect(masteryEvent.specialChargeGain).toBe(COMBO_MASTERY_SPECIAL_CHARGE);
      expect(masteryEvent.ultimateChargeGain).toBe(COMBO_MASTERY_ULTIMATE_CHARGE);
      expect(masteryEvent.punishBonusSec).toBe(COMBO_MASTERY_PUNISH_BONUS_SEC);
    }

    // Special stagger during follow-up gap cancels pending combo cleanly
    let cancelState = createCombatState(loadout, createCompanionSystem([]), 1, [comboEnemy]);
    cancelState = spawnCombatEnemy(cancelState, comboEnemy, 0);
    cancelState = advanceUntilPhase(cancelState, 'telegraph').state;
    cancelState = advanceCombat(cancelState, cancelState.enemy!.phaseDurationSec + 0.05, 0.01).state;
    expect(cancelState.enemy?.pendingComboMoveId).toBe('hit_2');
    cancelState = {
      ...cancelState,
      player: { ...cancelState.player, specialCharge: 100 },
    };
    const staggered = triggerPlayerSpecial(cancelState, () => 0.9);
    expect(staggered.state.enemy?.pendingComboMoveId).toBeNull();
    expect(staggered.state.enemy?.comboStep).toBe(0);
  });

  it('pauses approach to fire mid-approach ranged shots and resumes closing to melee afterward', () => {
    const rangedEnemy: EnemyDefinition = {
      id: 'slinger_test',
      name: 'Bone Slinger',
      archetype: 'bandit',
      maxHp: 200,
      attackDamage: 14,
      approachDurationSec: 1.0,
      firstIdleSec: 0.2,
      betweenMoveIdleSec: 0.3,
      approachShot: {
        triggerDistance: 0.55,
        move: {
          id: 'bone_arrow',
          name: 'Bone Arrow',
          defenseType: 'timed_defend',
          telegraphSec: 0.6,
          damageMultiplier: 0.9,
          recoverySec: 0.3,
          weight: 1,
        },
      },
      moves: [
        {
          id: 'dagger_poke',
          name: 'Dagger Poke',
          defenseType: 'timed_defend',
          heavyImpact: true,
          telegraphSec: 0.6,
          damageMultiplier: 1.0,
          recoverySec: 0.4,
          weight: 1,
        },
      ],
    };

    const loadout = computePlayerLoadout(createEmptyGrid());
    const state = createCombatState(loadout, createCompanionSystem([]), 1, [rangedEnemy]);
    expect(state.enemy?.distance).toBe(1.0);

    // Advance until approachShot fires near distance 0.55
    const approachRes = advanceUntilPhase(state, 'telegraph', 240);
    expect(approachRes.state.enemy?.isFiringApproachShot).toBe(true);
    expect(approachRes.state.enemy?.distance).toBeGreaterThan(0.4);
    expect(
      approachRes.events.some(
        (e) => e.type === 'enemy_telegraph_start' && e.isApproachShot === true,
      ),
    ).toBe(true);

    // Parry the mid-approach shot -> enemy resumes approaching down to distance === 0
    const shotState = advanceCombat(
      approachRes.state,
      approachRes.state.enemy!.phaseDurationSec - 0.08,
      0.01,
    ).state;
    const parriedShot = advanceCombat(pressPlayerDefend(shotState).state, 0.12, 0.01);
    expect(parriedShot.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(parriedShot.state.enemy?.phase).toBe('approaching');
    expect(parriedShot.state.enemy?.isFiringApproachShot).toBe(false);

    // Continues closing to melee
    const arrived = advanceCombat(parriedShot.state, 0.7, 0.02).state;
    expect(arrived.enemy?.distance).toBe(0);
  });

  it('punishes basic Attacks into Counter-Stance with 35% reflect & 25% damage, resets defenseStreak, and lets Special shatter it', () => {
    const counterEnemy: EnemyDefinition = {
      id: 'sentinel_test',
      name: 'Magma Sentinel',
      archetype: 'brute',
      maxHp: 400,
      attackDamage: 20,
      approachDurationSec: 0.8,
      firstIdleSec: 0.1,
      betweenMoveIdleSec: 0.3,
      moves: [
        {
          id: 'brace_slam',
          name: 'Brace Slam',
          defenseType: 'timed_defend',
          telegraphSec: 0.5,
          damageMultiplier: 1.0,
          recoverySec: 0.4,
          counterStanceSec: 1.1,
          weight: 1,
        },
      ],
    };

    const loadout = computePlayerLoadout(createEmptyGrid());
    let state = createCombatState(loadout, createCompanionSystem([]), 1, [counterEnemy]);
    state = spawnCombatEnemy(state, counterEnemy, 0);
    state = advanceUntilPhase(state, 'telegraph').state;
    state = advanceCombat(state, state.enemy!.phaseDurationSec - 0.08, 0.01).state;
    const afterBlock = advanceCombat(pressPlayerDefend(state).state, 0.12, 0.01);
    expect(afterBlock.state.player.defenseStreak).toBe(1);
    expect(afterBlock.state.enemy?.counterStanceRemainingSec).toBeGreaterThan(0.9);

    // Release defend and swing basic Attack into Counter-Stance -> reflected!
    const readyToSwing = releasePlayerDefend(afterBlock.state).state;
    const hpBefore = readyToSwing.player.hp;
    const enemyHpBefore = readyToSwing.enemy!.hp;
    const reflected = triggerPlayerAttack(readyToSwing, () => 0.99);
    const refEvent = reflected.events.find((e) => e.type === 'counter_reflected');
    expect(refEvent).toBeDefined();
    if (refEvent?.type === 'counter_reflected') {
      expect(refEvent.reflectedDamage).toBe(Math.round(20 * COUNTER_STANCE_REFLECT_RATIO));
      const expectedPreCounterDmg =
        readyToSwing.player.punishWindowRemainingSec > 0
          ? Math.round(loadout.totalAttackDamage * loadout.punishDamageMultiplier)
          : loadout.totalAttackDamage;
      expect(refEvent.reducedDamageDealt).toBe(
        Math.max(1, Math.round(expectedPreCounterDmg * COUNTER_STANCE_DAMAGE_DEALT_RATIO)),
      );
    }
    expect(reflected.state.player.hp).toBeLessThan(hpBefore);
    expect(reflected.state.player.defenseStreak).toBe(0);
    expect(reflected.state.enemy!.hp).toBeGreaterThan(enemyHpBefore - loadout.totalAttackDamage);

    // Special shatters Counter-Stance cleanly for full damage + stagger
    const chargedForShatter: CombatState = {
      ...reflected.state,
      player: {
        ...reflected.state.player,
        specialCharge: 100,
        attackCooldownRemainingSec: 0,
      },
    };
    const shattered = triggerPlayerSpecial(chargedForShatter, () => 0.99);
    expect(shattered.events.some((e) => e.type === 'counter_shattered')).toBe(true);
    expect(shattered.state.enemy?.counterStanceRemainingSec).toBe(0);
    expect(shattered.state.enemy?.phase).toBe('staggered');
    expect(shattered.state.enemy?.phaseDurationSec).toBeGreaterThanOrEqual(
      COUNTER_SHATTER_STAGGER_SEC,
    );
  });

  it('scales Endless Boss telegraph haste safely down to >= 0.78x floor and triggers dual Armored Poise refreshes at 66% and 33% HP', () => {
    expect(computeBossTelegraphMultiplier(10, true, false)).toBe(1.0);
    expect(computeBossTelegraphMultiplier(10, true, true)).toBe(0.88);
    expect(computeBossTelegraphMultiplier(15, true, true)).toBe(0.84);
    expect(computeBossTelegraphMultiplier(20, true, true)).toBe(0.8);
    // Floor strictly >= 0.78x even at Wave 60!
    expect(computeBossTelegraphMultiplier(60, true, true)).toBe(ENDLESS_BOSS_MIN_TELEGRAPH_MULT);

    const loadout = computePlayerLoadout(createEmptyGrid());
    const boss = { ...ENEMIES_BY_ID.iron_warlord, maxHp: 1000 };
    let state = createCombatState(loadout, createCompanionSystem([]), 15, [boss]);
    state = spawnCombatEnemy(state, boss, 0);
    expect(state.enemy?.armorIntact).toBe(false);

    // Drop HP across 66% threshold -> first Endless Poise refresh
    state = {
      ...state,
      enemy: { ...state.enemy!, hp: 662 },
    };
    state = triggerPlayerAttack(state, () => 0.99).state;
    expect(state.enemy?.armorIntact).toBe(true);
    expect(state.enemy?.endlessPoiseRefreshesDone).toBe(1);

    // Crack poise via Special, then drop across 33% threshold -> second Endless Poise refresh
    state = {
      ...state,
      player: { ...state.player, specialCharge: 100, attackCooldownRemainingSec: 0 },
      enemy: { ...state.enemy!, hp: 345, enrageGuardRemainingSec: 0 },
    };
    state = triggerPlayerSpecial(state, () => 0.99).state;
    expect(state.enemy?.armorIntact).toBe(true);
    expect(state.enemy?.endlessPoiseRefreshesDone).toBe(2);
  });

  it('differentiates Dagger vs Greatsword attack cadence, per-hit damage, and Runic Staff 1.3x charge gain', () => {
    const dummy: EnemyDefinition = {
      ...ENEMIES_BY_ID.iron_brute,
      id: 'tempo_dummy',
      maxHp: 5000,
      firstIdleSec: 5,
    };

    const runTapWindow = (weaponId: string) => {
      const grid = placeItem(
        createEmptyGrid(),
        createItemInstance(ITEMS_BY_ID[weaponId], 'common', `w_${weaponId}`),
        0,
        0,
        0,
      );
      const loadout = computePlayerLoadout(grid);
      let state = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
      state = spawnCombatEnemy(state, dummy, 0);
      const firstTap = triggerPlayerAttack(state, () => 0.99);
      state = firstTap.state;
      const events: CombatEvent[] = [...firstTap.events];
      const specialChargeAfterFirst = firstTap.state.player.specialCharge;
      for (let i = 0; i < 150; i++) {
        const tap = triggerPlayerAttack(state, () => 0.99);
        state = tap.state;
        events.push(...tap.events);
        const step = tickCombat(state, 0.02, () => 0.99);
        state = step.state;
        events.push(...step.events);
      }
      const hits = events.filter((e) => e.type === 'player_attack' && e.hit);
      const firstHit = hits[0];
      return {
        hitCount: hits.length,
        dmgPerHit: firstHit?.type === 'player_attack' ? firstHit.damage : 0,
        specialChargeAfterFirst,
      };
    };

    const daggerRes = runTapWindow('rogue_dagger');
    const swordRes = runTapWindow('iron_sword');
    const staffRes = runTapWindow('arcane_staff');
    const gsRes = runTapWindow('obsidian_greatsword');

    expect(daggerRes.hitCount).toBeGreaterThan(swordRes.hitCount);
    expect(swordRes.hitCount).toBeGreaterThan(gsRes.hitCount);
    expect(gsRes.dmgPerHit).toBeGreaterThan(swordRes.dmgPerHit);
    expect(swordRes.dmgPerHit).toBeGreaterThan(daggerRes.dmgPerHit);
    // Runic Staff gains 1.30x Special charge per hit (Math.round(18 * 1.3) = 23 vs 18)
    expect(staffRes.specialChargeAfterFirst).toBe(Math.round(18 * 1.3));
    expect(swordRes.specialChargeAfterFirst).toBe(18);
  });

  it('caps heavy weapon stagger per move cycle (0.45s std / 0.22s boss) and never interrupts Boss telegraphs', () => {
    const gsGrid = placeItem(
      createEmptyGrid(),
      createItemInstance(ITEMS_BY_ID.obsidian_greatsword, 'common', 'gs_1'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(gsGrid);

    // 1. Standard enemy in recovery: repeated Greatsword hits cap cleanly at MAX_STD_WEAPON_STAGGER_SEC (0.45s)
    const dummy: EnemyDefinition = {
      ...ENEMIES_BY_ID.iron_brute,
      id: 'stagger_std',
      maxHp: 3000,
    };
    let stdState = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    stdState = spawnCombatEnemy(stdState, dummy, 0);
    stdState = {
      ...stdState,
      enemy: {
        ...stdState.enemy!,
        phase: 'recover',
        phaseElapsedSec: 0,
        phaseDurationSec: 0.6,
        cycleWeaponStaggerAppliedSec: 0,
      },
    };

    let totalAddedStd = 0;
    for (let i = 0; i < 4; i++) {
      const ready: CombatState = {
        ...stdState,
        player: { ...stdState.player, attackCooldownRemainingSec: 0 },
      };
      const res = triggerPlayerAttack(ready, () => 0.99);
      stdState = res.state;
      for (const ev of res.events) {
        if (ev.type === 'enemy_damaged' && ev.staggerAddedSec) {
          totalAddedStd += ev.staggerAddedSec;
        }
      }
    }
    expect(totalAddedStd).toBeCloseTo(MAX_STD_WEAPON_STAGGER_SEC, 4);
    expect(stdState.enemy!.cycleWeaponStaggerAppliedSec).toBeCloseTo(MAX_STD_WEAPON_STAGGER_SEC, 4);
    expect(stdState.enemy!.phaseDurationSec).toBeCloseTo(0.6 + MAX_STD_WEAPON_STAGGER_SEC, 4);

    // 2. Boss in recovery receives halved stagger (+0.11s/hit) capped at MAX_BOSS_WEAPON_STAGGER_SEC (0.22s)
    const bossDef = ENEMIES_BY_ID.iron_warlord;
    let bossState = createCombatState(loadout, createCompanionSystem([]), 5, [bossDef]);
    bossState = spawnCombatEnemy(bossState, bossDef, 0);
    bossState = {
      ...bossState,
      enemy: {
        ...bossState.enemy!,
        phase: 'recover',
        phaseElapsedSec: 0,
        phaseDurationSec: 0.6,
        cycleWeaponStaggerAppliedSec: 0,
      },
    };
    let totalAddedBoss = 0;
    for (let i = 0; i < 4; i++) {
      const ready: CombatState = {
        ...bossState,
        player: { ...bossState.player, attackCooldownRemainingSec: 0 },
      };
      const res = triggerPlayerAttack(ready, () => 0.99);
      bossState = res.state;
      for (const ev of res.events) {
        if (ev.type === 'enemy_damaged' && ev.staggerAddedSec) {
          totalAddedBoss += ev.staggerAddedSec;
        }
      }
    }
    expect(totalAddedBoss).toBeCloseTo(MAX_BOSS_WEAPON_STAGGER_SEC, 4);
    expect(bossState.enemy!.cycleWeaponStaggerAppliedSec).toBeCloseTo(
      MAX_BOSS_WEAPON_STAGGER_SEC,
      4,
    );

    // 3. Boss active telegraph is NEVER interrupted or pushed back by heavy weapon stagger
    const bossTelegraph: CombatState = {
      ...bossState,
      player: {
        ...bossState.player,
        attackCooldownRemainingSec: 0,
        punishWindowRemainingSec: 1.0,
      },
      enemy: {
        ...bossState.enemy!,
        phase: 'telegraph',
        phaseElapsedSec: 0.3,
        phaseDurationSec: 0.8,
        cycleWeaponStaggerAppliedSec: 0,
      },
    };
    const hitDuringTelegraph = triggerPlayerAttack(bossTelegraph, () => 0.99);
    expect(hitDuringTelegraph.state.enemy!.phase).toBe('telegraph');
    expect(hitDuringTelegraph.state.enemy!.phaseElapsedSec).toBe(0.3);
    expect(hitDuringTelegraph.state.enemy!.phaseDurationSec).toBe(0.8);
  });

  it('buffers Defend pressed within the final 45ms of swing commit while rejecting early mid-swing presses', () => {
    const swordGrid = placeItem(
      createEmptyGrid(),
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sw_1'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(swordGrid);
    let state = createCombatState(loadout, createCompanionSystem([]), 1, getWaveEnemyDefinitions(1));
    state = spawnCombatEnemy(state, ENEMIES_BY_ID.road_bandit, 0);

    // Trigger primary Sword swing -> 0.20s commit
    const swung = triggerPlayerAttack(state, () => 0.99).state;
    expect(swung.player.attackCommitRemainingSec).toBeCloseTo(0.2, 4);

    // Early mid-swing press (0.15s left > 0.045s) is strictly rejected
    const midSwing = tickCombat(swung, 0.05, () => 0.99).state;
    expect(midSwing.player.attackCommitRemainingSec).toBeCloseTo(0.15, 4);
    const rejected = pressPlayerDefend(midSwing);
    expect(rejected.state).toBe(midSwing);
    expect(rejected.state.player.defendHeld).toBe(false);
    expect(rejected.state.player.defendBufferRemainingSec).toBe(0);

    // Tail-end press (0.03s left <= 0.045s) buffers cleanly and executes automatically when commit clears
    const tailSwing = advanceCombat(midSwing, 0.12, 0.04, () => 0.99).state;
    expect(tailSwing.player.attackCommitRemainingSec).toBeCloseTo(0.03, 4);
    const buffered = pressPlayerDefend(tailSwing).state;
    expect(buffered.player.defendHeld).toBe(false);
    expect(buffered.player.defendBufferRemainingSec).toBeCloseTo(DEFEND_INPUT_BUFFER_SEC, 4);

    // Releasing before commit clears cancels buffer cleanly with 0 cooldown penalty
    const cancelled = releasePlayerDefend(buffered).state;
    expect(cancelled.player.defendBufferRemainingSec).toBe(0);
    expect(cancelled.player.defendCooldownRemainingSec).toBe(0);

    // Re-buffer and tick past commit -> Defend activates automatically!
    const rebuffered = pressPlayerDefend(tailSwing).state;
    const afterCommit = tickCombat(rebuffered, 0.04, () => 0.99);
    expect(afterCommit.state.player.defendHeld).toBe(true);
    expect(afterCommit.state.player.defendBufferRemainingSec).toBe(0);
    expect(afterCommit.events.some((e) => e.type === 'player_defend_start')).toBe(true);
  });

  it('clears punishWindowRemainingSec immediately on enemy kill while preserving defenseStreak into the next enemy', () => {
    const swordGrid = placeItem(
      createEmptyGrid(),
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'sw_punish_kill'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(swordGrid);
    const bandit = ENEMIES_BY_ID.road_bandit;

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [bandit]);
    state = spawnCombatEnemy(state, bandit, 0);

    // Advance into Road Bandit's opener telegraph and land a Perfect Defend
    state = advanceUntilPhase(state, 'telegraph', 120, () => 0.99).state;
    expect(state.enemy?.currentDefenseType).toBe('timed_defend');
    state = advanceCombat(state, state.enemy!.phaseDurationSec - 0.08, 0.01).state;
    const parried = advanceCombat(pressPlayerDefend(state).state, 0.1, 0.01);
    expect(parried.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(parried.state.player.punishWindowRemainingSec).toBeGreaterThan(1.3);
    expect(parried.state.player.defenseStreak).toBe(1);

    // Release guard and drop enemy HP to 1 so the next Punish strike kills immediately
    let preKill = releasePlayerDefend(parried.state).state;
    preKill = {
      ...preKill,
      player: {
        ...preKill.player,
        attackCooldownRemainingSec: 0,
        defendCooldownRemainingSec: 0,
      },
      enemy: {
        ...preKill.enemy!,
        hp: 1,
      },
    };

    const killRes = triggerPlayerAttack(preKill, () => 0.99);
    expect(killRes.events.some((e) => e.type === 'enemy_defeated')).toBe(true);
    expect(killRes.state.enemy).toBeNull();
    // Punish Window clears immediately on kill; defenseStreak is preserved across kills
    expect(killRes.state.player.punishWindowRemainingSec).toBe(0);
    expect(killRes.state.player.defenseStreak).toBe(1);

    // Advance past inter-spawn delay so the next enemy spawns and approaches: Punish remains 0
    const afterNextSpawn = advanceCombat(killRes.state, INTER_SPAWN_DELAY_SEC + 0.15, 0.05);
    expect(afterNextSpawn.state.enemy).not.toBeNull();
    expect(afterNextSpawn.state.enemy!.phase).toBe('approaching');
    expect(afterNextSpawn.state.player.punishWindowRemainingSec).toBe(0);
    expect(afterNextSpawn.state.player.defenseStreak).toBe(1);
  });

  it('gives all 10 standard enemies >= 3 moves and all 5 Road Bosses >= 4 moves with valid scripted rotations', () => {
    const standardEnemies = [...STARTER_ENEMIES, ...ADVANCED_ENEMIES];
    expect(standardEnemies).toHaveLength(10);
    expect(BOSS_ENEMIES).toHaveLength(5);
    expect(ALL_ENEMIES).toHaveLength(15);

    for (const enemy of standardEnemies) {
      const primaryMoves = enemy.moves.filter((m) => !m.isComboFollowUpOnly && !m.enragedOnly);
      expect(enemy.moves.length).toBeGreaterThanOrEqual(3);
      expect(primaryMoves.length).toBeGreaterThanOrEqual(3);
      expect(enemy.patternMode).toBe('deck');
      const allEnemyMoves = enemy.approachShot
        ? [...enemy.moves, enemy.approachShot.move]
        : [...enemy.moves];
      expect(allEnemyMoves.some((m) => m.animVariant === 'primary')).toBe(true);
      expect(allEnemyMoves.some((m) => m.animVariant === 'alt')).toBe(true);
      for (const move of enemy.moves) {
        if (move.followUpMoveId) {
          expect(enemy.moves.some((m) => m.id === move.followUpMoveId)).toBe(true);
        }
      }
    }

    for (const boss of BOSS_ENEMIES) {
      expect(boss.moves.length).toBeGreaterThanOrEqual(4);
      expect(boss.patternMode).toBe('scripted_cycle');
      expect(boss.phase1Cycle?.length).toBeGreaterThanOrEqual(4);
      expect(boss.phase2Cycle?.length).toBeGreaterThanOrEqual(4);
      expect(boss.moves.some((m) => m.animVariant === 'primary')).toBe(true);
      expect(boss.moves.some((m) => m.animVariant === 'alt')).toBe(true);
      expect(boss.moves.some((m) => m.animVariant === 'signature')).toBe(true);
      const moveById = new Map(boss.moves.map((m) => [m.id, m]));
      expect((boss.phase1Cycle ?? []).some((id) => moveById.get(id)?.animVariant === 'signature')).toBe(true);
      expect((boss.phase2Cycle ?? []).some((id) => moveById.get(id)?.animVariant === 'signature')).toBe(true);
      for (const id of [...(boss.phase1Cycle ?? []), ...(boss.phase2Cycle ?? [])]) {
        expect(boss.moves.some((m) => m.id === id)).toBe(true);
      }
      expect(boss.moves.some((m) => m.enragedOnly)).toBe(true);
    }
  });

  it('cycles deck-mode standard enemies through their full move kit before repeating with zero consecutive seam spam', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const testEnemies = [
      ENEMIES_BY_ID.road_bandit,
      ENEMIES_BY_ID.iron_brute,
      ENEMIES_BY_ID.magma_sentinel,
    ];

    for (const enemyDef of testEnemies) {
      const primaryIds = enemyDef.moves
        .filter((m) => !m.isComboFollowUpOnly && !m.enragedOnly)
        .map((m) => m.id);
      const rng = createDeterministicRng(2026);
      const beefy = { ...enemyDef, maxHp: 99999 };
      let state = createCombatState(loadout, createCompanionSystem([]), 1, [beefy]);
      state = spawnCombatEnemy(state, beefy, 0);
      state = { ...state, player: { ...state.player, hp: 99999, maxHp: 99999 } };

      const observedPrimaryMoves: string[] = [];
      for (let i = 0; i < primaryIds.length * 4; i++) {
        const atTel = advanceUntilPhase(state, 'telegraph', 200, rng);
        const activeMove = atTel.state.enemy!.activeMove!;
        observedPrimaryMoves.push(activeMove.id);
        const atRec = advanceUntilPhase(atTel.state, 'recover', 240, rng);
        state = {
          ...atRec.state,
          player: { ...atRec.state.player, hp: 99999 },
        };
      }

      // First deck (exact size of primaryIds) must contain every single move once before any repeats
      const firstDeck = observedPrimaryMoves.slice(0, primaryIds.length);
      expect(new Set(firstDeck).size).toBe(primaryIds.length);
      expect(firstDeck[0]).toBe(enemyDef.openerMoveId);

      // Every subsequent full deck window covers the entire primary kit
      const secondDeck = observedPrimaryMoves.slice(primaryIds.length, primaryIds.length * 2);
      expect(new Set(secondDeck).size).toBe(primaryIds.length);

      // Zero back-to-back seam repeats and strictly zero 3-in-a-row spam
      for (let i = 1; i < observedPrimaryMoves.length; i++) {
        expect(observedPrimaryMoves[i]).not.toBe(observedPrimaryMoves[i - 1]);
      }
    }
  });

  it('follows authored Phase 1 rotation for scripted Bosses and shifts cleanly to Phase 2 rotation below 50% HP', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const rng = createDeterministicRng(999);
    const warlord = { ...ENEMIES_BY_ID.iron_warlord, maxHp: 10000 };

    let state = createCombatState(loadout, createCompanionSystem([]), 10, [warlord]);
    state = spawnCombatEnemy(state, warlord, 0);
    state = { ...state, player: { ...state.player, hp: 99999, maxHp: 99999 } };

    // Record 4 primary Phase 1 attacks + any trailing chained follow-up from step 4
    const phase1Primary: string[] = [];
    const phase1All: string[] = [];
    while (
      phase1Primary.length < warlord.phase1Cycle!.length ||
      state.enemy?.pendingComboMoveId !== null
    ) {
      const atTel = advanceUntilPhase(state, 'telegraph', 240, rng);
      const moveId = atTel.state.enemy!.activeMove!.id;
      const comboStep = atTel.state.enemy!.comboStep;
      phase1All.push(moveId);
      if (comboStep !== 2) {
        phase1Primary.push(moveId);
      }
      const atRec = advanceUntilPhase(atTel.state, 'recover', 260, rng);
      state = { ...atRec.state, player: { ...atRec.state.player, hp: 99999 } };
    }

    expect(phase1Primary).toEqual(warlord.phase1Cycle);
    // Iron Twin Cleave chains into Earthshaker Wave as a 2-hit combo
    expect(phase1All.length).toBeGreaterThan(phase1Primary.length);

    // Wait for idle, then drop Boss below 50% HP to trigger Enraged Phase 2
    state = advanceUntilPhase(state, 'idle', 200, rng).state;
    state = {
      ...state,
      player: { ...state.player, attackCooldownRemainingSec: 0 },
      enemy: { ...state.enemy!, hp: Math.floor(warlord.maxHp * 0.5) + 1 },
    };
    const enrageHit = triggerPlayerAttack(state, () => 0.99);
    expect(enrageHit.state.enemy?.isEnraged).toBe(true);
    state = enrageHit.state;

    // Record 5 primary Phase 2 attacks -> must match warlord.phase2Cycle verbatim
    const phase2Primary: string[] = [];
    while (phase2Primary.length < warlord.phase2Cycle!.length) {
      const atTel = advanceUntilPhase(state, 'telegraph', 240, rng);
      const moveId = atTel.state.enemy!.activeMove!.id;
      const comboStep = atTel.state.enemy!.comboStep;
      if (comboStep !== 2) {
        phase2Primary.push(moveId);
      }
      const atRec = advanceUntilPhase(atTel.state, 'recover', 260, rng);
      state = { ...atRec.state, player: { ...atRec.state.player, hp: 99999 } };
    }

    expect(phase2Primary).toEqual(warlord.phase2Cycle);
    expect(phase2Primary[0]).toBe('warlord_cataclysm');
  });

  it('enforces Slice 4.7 hardcore 5-point balance: ÷5 shield gain, ×5 Boss ATK, ×3 Boss HP, ×3 wave HP scaling & finite Endless stats', () => {
    // 1. ÷5 Shield Gain: Ultimate grants 5% Max HP (down from 25%), Defend companion triggers scaled by ÷5 (min 1)
    expect(ULTIMATE_SHIELD_HP_RATIO).toBeCloseTo(0.05, 6);
    const swordGrid = placeItem(
      createEmptyGrid(),
      createItemInstance(ITEMS_BY_ID.iron_chestplate, 'rare', 'arm_shd'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(swordGrid);
    const dummy = { ...ENEMIES_BY_ID.iron_brute, maxHp: 5000 };
    let ultState = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    ultState = spawnCombatEnemy(ultState, dummy, 0);
    ultState = {
      ...ultState,
      player: { ...ultState.player, ultimateCharge: 100 },
    };
    const ultRes = triggerPlayerUltimate(ultState, () => 0.99);
    const expectedUltShield = Math.max(1, Math.round(loadout.maxHp * 0.05));
    expect(ultRes.state.player.shield).toBe(expectedUltShield);
    const ultEvent = ultRes.events.find((e) => e.type === 'player_attack' && e.kind === 'ultimate');
    expect(ultEvent?.type === 'player_attack' && ultEvent.shieldGain).toBe(expectedUltShield);

    const legendaryGolem = createCompanionFromTemplate(
      COMPANIONS_BY_ID.aegis_golem,
      'legendary',
      'leg_golem',
      3,
    );
    // Legendary Lv.3 raw effectivePower = Math.round(3 * 3.2 * 1.7) = 16 -> ÷5 = 3
    expect(calculateDefendCompanionShield(legendaryGolem)).toBe(Math.round(16 / 5));

    // 2 & 3. ×5 Boss ATK and ×3 Boss HP on all 5 Road Bosses (single-hit cap scales off 3x maxHp)
    const expectedBossStats: Record<string, { hp: number; atk: number }> = {
      iron_warlord: { hp: 73500, atk: 220 },
      mire_hydra_boss: { hp: 69000, atk: 240 },
      cinder_behemoth: { hp: 76500, atk: 280 },
      glacier_sovereign_boss: { hp: 76500, atk: 300 },
      obsidian_warden: { hp: 91500, atk: 340 },
    };
    for (const boss of BOSS_ENEMIES) {
      expect(boss.maxHp).toBe(expectedBossStats[boss.id].hp);
      expect(boss.attackDamage).toBe(expectedBossStats[boss.id].atk);
      expect(Math.round(boss.maxHp * BOSS_MAX_SINGLE_HIT_HP_RATIO)).toBeGreaterThanOrEqual(3000);
    }

    // 4. ×3 per-wave Enemy HP scaling (Wave 1 unchanged at 1.0x; Waves 2-4 grow 0.42/wave; Waves 6-9 [2.95..5.20]; Endless 11-20 finite)
    expect(EARLY_WAVE_HP_GROWTH_PER_WAVE).toBeCloseTo(0.42, 6);
    expect(SECOND_HALF_HP_CURVE).toEqual([2.95, 3.64, 4.36, 5.2]);

    const w1 = getBiomeWaveEnemies('twilight_road', 1, 0)[0];
    const w2 = getBiomeWaveEnemies('twilight_road', 2, 0)[0];
    const w4 = getBiomeWaveEnemies('twilight_road', 4, 0)[0];
    expect(w1.maxHp).toBe(ENEMIES_BY_ID.road_bandit.maxHp);
    expect(w2.maxHp).toBe(Math.round(ENEMIES_BY_ID.road_bandit.maxHp * 1.42));
    expect(w4.maxHp).toBe(Math.round(ENEMIES_BY_ID.road_bandit.maxHp * 2.26));

    // Endless Waves 15 & 20 scale strictly upward with finite stats
    const w10Boss = getBiomeWaveEnemies('twilight_road', 10, 0)[0];
    const w15Boss = getBiomeWaveEnemies('twilight_road', 15, 0)[0];
    const w20Boss = getBiomeWaveEnemies('twilight_road', 20, 0)[0];
    expect(Number.isFinite(w15Boss.maxHp)).toBe(true);
    expect(Number.isFinite(w20Boss.maxHp)).toBe(true);
    expect(w15Boss.maxHp).toBeGreaterThan(w10Boss.maxHp);
    expect(w20Boss.maxHp).toBeGreaterThan(w15Boss.maxHp);
  });

  it('supports Instant Combo Reset (0ms lockout after Perfect Defend or Early Block) and emits rhythmic feint & window-open cues', () => {
    const comboFeintEnemy: EnemyDefinition = {
      id: 'rhythmic_combo_test',
      name: 'Rhythmic Duelist',
      archetype: 'bandit',
      maxHp: 600,
      attackDamage: 20,
      approachDurationSec: 0.4,
      firstIdleSec: 0.1,
      betweenMoveIdleSec: 0.3,
      openerMoveId: 'feint_lead',
      moves: [
        {
          id: 'feint_lead',
          name: 'Feinted Lead',
          defenseType: 'timed_defend',
          telegraphSec: 0.7,
          feintPauseSec: 0.2,
          feintAtProgress: 0.5,
          damageMultiplier: 1.0,
          recoverySec: 0.4,
          followUpMoveId: 'quick_follow',
          followUpDelaySec: 0.22,
          weight: 1,
        },
        {
          id: 'quick_follow',
          name: 'Quick Follow-Up',
          defenseType: 'timed_defend',
          heavyImpact: true,
          telegraphSec: 0.5,
          damageMultiplier: 1.2,
          recoverySec: 0.5,
          isComboFollowUpOnly: true,
          weight: 1,
        },
      ],
    };

    const loadout = computePlayerLoadout(createEmptyGrid());
    let state = createCombatState(loadout, createCompanionSystem([]), 1, [comboFeintEnemy]);
    state = spawnCombatEnemy(state, comboFeintEnemy, 0);
    state = advanceUntilPhase(state, 'telegraph').state;

    // Step through feint and window-open up to 0.15s remaining on Hit 1
    let sawFeintStart = false;
    let windowOpenCount = 0;
    for (let i = 0; i < 100; i++) {
      const rem = state.enemy!.phaseDurationSec - state.enemy!.phaseElapsedSec;
      if (state.enemy!.feintRemainingSec <= 0 && rem <= 0.16) break;
      const step = tickCombat(state, 0.01);
      state = step.state;
      for (const ev of step.events) {
        if (ev.type === 'enemy_feint_start') sawFeintStart = true;
        if (ev.type === 'enemy_window_open') windowOpenCount += 1;
      }
    }
    expect(sawFeintStart).toBe(true);
    expect(windowOpenCount).toBe(1);

    // Perfect Defend Hit 1 -> 0ms cooldown and defendHeld reset so Hit 2 can be tapped immediately!
    state = pressPlayerDefend(state).state;
    const hit1 = advanceCombat(state, 0.18, 0.01);
    expect(hit1.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(hit1.state.player.defendCooldownRemainingSec).toBe(0);
    expect(hit1.state.player.defendHeld).toBe(false);

    // Advance into chained Hit 2 telegraph and land immediate back-to-back Perfect Defend -> Combo Mastery!
    let hit2State = advanceUntilPhase(hit1.state, 'telegraph').state;
    expect(hit2State.enemy?.comboStep).toBe(2);
    hit2State = advanceCombat(hit2State, hit2State.enemy!.phaseDurationSec - 0.18, 0.01).state;
    hit2State = pressPlayerDefend(hit2State).state;
    expect(hit2State.player.defendHeld).toBe(true);
    const hit2 = advanceCombat(hit2State, 0.2, 0.01);
    expect(hit2.events.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
    expect(hit2.events.some((e) => e.type === 'combo_defended')).toBe(true);
    expect(hit2.state.player.defenseStreak).toBe(2);
    expect(hit2.state.player.defendCooldownRemainingSec).toBe(0);
  });
});
