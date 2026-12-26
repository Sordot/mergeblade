import { getWaveEnemyDefinitions } from '../src/data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../src/data/items';
import {
  PRIMARY_ATTACK_COMMIT_SEC,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  placeItem,
  pressPlayerDefend,
  releasePlayerDefend,
  setPlayerAttackHeld,
  tickCombat,
  triggerPlayerAttack,
  type CombatState,
} from '../src/engine';

export type ProbePolicyId =
  | 'greedy_mash'
  | 'early_guard_turtle'
  | 'greedy_late_swinger'
  | 'read_and_react';

export interface PolicyProbeResult {
  policy: ProbePolicyId;
  label: string;
  kills: number;
  normalBlocks: number;
  perfectParries: number;
  dodges: number;
  guardCrushes: number;
  punishHits: number;
  commitRejectedDefends: number;
  unblockedHits: number;
  walkingPct: number;
  endHp: number;
  maxHp: number;
  finalStatus: CombatState['status'];
}

const POLICY_LABELS: Record<ProbePolicyId, string> = {
  greedy_mash: 'A — Greedy Mash',
  early_guard_turtle: 'B — Early Guard Turtle',
  greedy_late_swinger: 'C — Greedy Late Swinger',
  read_and_react: 'D — Read & React',
};

function createDeterministicRng(seed: number = 42069): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function runWave1PolicyProbe(policy: ProbePolicyId, seed: number = 42069): PolicyProbeResult {
  let grid = createEmptyGrid();
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'starter_sword_1'),
    0,
    0,
    0,
  );
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'starter_relic_1'),
    1,
    2,
    0,
  );
  const loadout = computePlayerLoadout(grid);
  const companions = createCompanionSystem([
    createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'starter_comp_1', 1),
  ]);

  const rng = createDeterministicRng(seed);
  const dt = 1 / 60;
  let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

  let activeFightingTicks = 0;
  let walkingTicks = 0;
  let normalBlocks = 0;
  let perfectParries = 0;
  let dodges = 0;
  let guardCrushes = 0;
  let punishHits = 0;
  let commitRejectedDefends = 0;
  let unblockedHits = 0;

  let sinceLastSwingSec = 999;

  if (policy === 'greedy_mash') {
    state = setPlayerAttackHeld(state, true, rng).state;
  }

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

      if (policy === 'early_guard_turtle') {
        if (enemy && enemy.phase === 'telegraph') {
          if (state.player.attackHeld) {
            state = setPlayerAttackHeld(state, false, rng).state;
          }
          if (!state.player.defendHeld) {
            state = pressPlayerDefend(state).state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (!state.player.attackHeld) {
            state = setPlayerAttackHeld(state, true, rng).state;
          }
        }
      } else if (policy === 'greedy_late_swinger') {
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= 0.24) {
          // Greedily keeps swinging right into impact, then tries to press Defend ~0.10s into the 0.16s commit window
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
            sinceLastSwingSec >= 0.08 &&
            sinceLastSwingSec <= PRIMARY_ATTACK_COMMIT_SEC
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
        const imminentStrike = inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= 0.34;

        if (imminentStrike) {
          // Stop attacking early enough for 0.16s attack commitment to clear before impact
          if (state.player.attackHeld) {
            state = setPlayerAttackHeld(state, false, rng).state;
          }

          const triggerThreshold =
            enemy.currentDefenseType === 'block_only' ? 0.14 : 0.12;
          if (!state.player.defendHeld && remainingSec <= triggerThreshold) {
            state = pressPlayerDefend(state).state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (!state.player.attackHeld) {
            const holdRes = setPlayerAttackHeld(state, true, rng);
            state = holdRes.state;
            for (const ev of holdRes.events) {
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
        case 'player_dodged':
          dodges += 1;
          break;
        case 'guard_crushed':
          guardCrushes += 1;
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
    policy,
    label: POLICY_LABELS[policy],
    kills: state.enemiesDefeated,
    normalBlocks,
    perfectParries,
    dodges,
    guardCrushes,
    punishHits,
    commitRejectedDefends,
    unblockedHits,
    walkingPct:
      activeFightingTicks > 0
        ? Number(((walkingTicks / activeFightingTicks) * 100).toFixed(1))
        : 0,
    endHp: state.player.hp,
    maxHp: state.player.maxHp,
    finalStatus: state.status,
  };
}

export function runAllFourPolicies(seed: number = 42069): PolicyProbeResult[] {
  return [
    runWave1PolicyProbe('greedy_mash', seed),
    runWave1PolicyProbe('early_guard_turtle', seed),
    runWave1PolicyProbe('greedy_late_swinger', seed),
    runWave1PolicyProbe('read_and_react', seed),
  ];
}

// Print formatted summary table when run as a CLI benchmark script
const results = runAllFourPolicies();
console.log(JSON.stringify(results, null, 2));
