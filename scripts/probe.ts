import { BIOMES, getBiomeWaveEnemies } from '../src/data/biomes';
import { getWaveEnemyDefinitions } from '../src/data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID, STARTER_COMPANIONS } from '../src/data/items';
import {
  PRIMARY_ATTACK_COMMIT_SEC,
  addOrFuseCompanion,
  applyRoadChoiceToCombatState,
  applyRoadChoiceToEnemies,
  canMergeItems,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  findFirstFit,
  forgeTargetedItem,
  generateRoadChoices,
  generateWaveRewards,
  getAscensionModifiers,
  getSalvageValue,
  mergeItemIntoGridTarget,
  mergeItems,
  placeItem,
  pressPlayerDefend,
  releasePlayerDefend,
  rollGachaCompanion,
  setPlayerAttackHeld,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type BiomeId,
  type CombatState,
  type GridState,
  type ItemInstance,
  type RngFn,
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

export interface BiomeRunProbeResult {
  biomeId: BiomeId;
  biomeName: string;
  ascension: number;
  mode: 'merge_and_react' | 'no_merge_control';
  result: 'run_victory' | 'defeated' | 'timeout';
  wavesCleared: number;
  totalKills: number;
  merges: number;
  synergies: number;
  setBonuses: number;
  finalAtk: number;
  finalMaxHp: number;
  bossDurationSec: number;
  bossEnraged: boolean;
  bossEndHp: number;
  playerEndHp: number;
  perfectParries: number;
  dodges: number;
  statusTicks: number;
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

function optimizeGridBetweenWaves(
  initialGrid: GridState,
  drops: ItemInstance[],
  scrapIn: number,
  waveNumber: number,
  rng: RngFn,
  seqRef: { value: number },
): { grid: GridState; scrap: number; merges: number } {
  let grid = initialGrid;
  let scrap = scrapIn;
  let merges = 0;

  // Try forging a weapon/relic if we have surplus scrap
  const queue: ItemInstance[] = [...drops];
  if (scrap >= 35) {
    const forged = forgeTargetedItem(scrap, waveNumber % 2 === 1 ? 'weapon' : 'relic', waveNumber, rng, {
      instanceId: `probe_forged_${seqRef.value++}`,
    });
    if (forged.ok) {
      scrap = forged.scrap;
      queue.push(forged.item);
    }
  }

  // Place or merge every dropped item
  for (const item of queue) {
    const gridItems = Object.values(grid.items);
    const mergeTarget = gridItems.find((placed) => canMergeItems(item, placed));
    if (mergeTarget) {
      const merged = mergeItemIntoGridTarget(grid, item, mergeTarget.instanceId, {
        rng,
        newInstanceId: `probe_m_${seqRef.value++}`,
      });
      grid = merged.grid;
      merges += 1;
      continue;
    }

    const fit = findFirstFit(grid, item.shape);
    if (fit) {
      grid = placeItem(grid, item, fit.row, fit.col, fit.rotation);
    } else {
      scrap += getSalvageValue(item);
    }
  }

  // Consolidate any on-grid matching pairs
  let mergedPair = true;
  while (mergedPair) {
    mergedPair = false;
    const placed = Object.values(grid.items);
    outer: for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        if (canMergeItems(placed[i], placed[j])) {
          const res = mergeItems(grid, placed[i].instanceId, placed[j].instanceId, {
            rng,
            newInstanceId: `probe_m_${seqRef.value++}`,
          });
          grid = res.grid;
          merges += 1;
          mergedPair = true;
          break outer;
        }
      }
    }
  }

  return { grid, scrap, merges };
}

/**
 * Simulates a full 5-wave + Wave 5 Road Boss expedition at 60fps.
 * Uses a realistic Read-and-React player model (85% clean reads on regular moves,
 * slightly tighter 78% clean reads on Enraged Boss Phase 2 moves; uses Specials & Ultimates).
 */
export function runFullBiomeProbe(
  biomeId: BiomeId,
  ascension: number = 0,
  mode: 'merge_and_react' | 'no_merge_control' = 'merge_and_react',
  seed: number = 77711,
): BiomeRunProbeResult {
  const biome = BIOMES.find((b) => b.id === biomeId) ?? BIOMES[0];
  const rng = createDeterministicRng(seed + ascension * 997);
  const seqRef = { value: 1 };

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

  let companions = createCompanionSystem([
    createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'starter_comp_1', 1),
  ]);
  let scrap = 0;
  let merges = 0;
  let totalKills = 0;
  let wavesCleared = 0;
  let perfectParries = 0;
  let dodges = 0;
  let statusTicks = 0;
  let bossDurationSec = 0;
  let bossEnraged = false;
  let bossEndHp = 0;
  let playerEndHp = 0;

  const dt = 1 / 60;
  let finalResult: 'run_victory' | 'defeated' | 'timeout' = 'timeout';

  for (let wave = 1; wave <= 5; wave++) {
    const loadout = computePlayerLoadout(grid);
    const roadChoices = wave >= 2 && wave <= 4 ? generateRoadChoices(wave, biomeId, rng) : [];
    const chosenRoad =
      mode === 'merge_and_react'
        ? (roadChoices.find((c) => c.kind === 'elite_ambush') ?? roadChoices[0] ?? null)
        : (roadChoices.find((c) => c.kind === 'standard') ?? null);

    const baseEnemies = getBiomeWaveEnemies(biomeId, wave, ascension);
    const scaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
    let state = applyRoadChoiceToCombatState(
      createCombatState(loadout, companions, wave, scaledEnemies),
      chosenRoad,
    );

    const maxFrames = wave === 5 ? 60 * 120 : 60 * 50;
    let decidedTelegraphKey = '';
    let readWillSucceed = true;
    let bossActiveFrames = 0;

    const recordRunEvents = (events: readonly import('../src/engine').CombatEvent[]) => {
      for (const ev of events) {
        if (ev.type === 'player_blocked' && ev.perfect) perfectParries += 1;
        else if (ev.type === 'player_dodged') dodges += 1;
        else if (ev.type === 'status_tick') statusTicks += 1;
        else if (ev.type === 'boss_enraged') bossEnraged = true;
      }
    };

    for (let frame = 0; frame < maxFrames; frame++) {
      if (
        state.status === 'wave_clear' ||
        state.status === 'run_victory' ||
        state.status === 'defeated'
      ) {
        break;
      }

      if (state.status === 'fighting') {
        if (wave === 5) bossActiveFrames += 1;
        const enemy = state.enemy;
        if (enemy?.isEnraged) bossEnraged = true;
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (inTelegraph) {
          const key = `${enemy.instanceId}_${enemy.attackIndex}`;
          if (key !== decidedTelegraphKey) {
            decidedTelegraphKey = key;
            // Realistic skilled human read rate: 84% standard, 76% on feints, 70% on Enraged Boss moves
            const hasFeint = Boolean(enemy.activeMove?.feintPauseSec);
            const readRate = enemy.isEnraged ? 0.7 : hasFeint ? 0.76 : 0.84;
            readWillSucceed = rng() < readRate;
          }
        }

        const imminentStrike =
          inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= 0.36;

        if (imminentStrike && readWillSucceed) {
          if (state.player.attackHeld) {
            const r = setPlayerAttackHeld(state, false, rng);
            state = r.state;
            recordRunEvents(r.events);
          }
          const triggerThreshold =
            enemy.currentDefenseType === 'block_only' ? 0.14 : 0.12;
          if (!state.player.defendHeld && remainingSec <= triggerThreshold) {
            const r = pressPlayerDefend(state);
            state = r.state;
            recordRunEvents(r.events);
          }
        } else {
          if (state.player.defendHeld) {
            const r = releasePlayerDefend(state);
            state = r.state;
            recordRunEvents(r.events);
          }
          // Fire Ultimate or Special when charged & enemy in melee
          if (
            enemy &&
            enemy.distance <= 0 &&
            !imminentStrike &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            if (state.player.ultimateCharge >= 100) {
              const r = triggerPlayerUltimate(state, rng);
              state = r.state;
              recordRunEvents(r.events);
            } else if (state.player.specialCharge >= 100) {
              const r = triggerPlayerSpecial(state, rng);
              state = r.state;
              recordRunEvents(r.events);
            }
          }
          if (!state.player.attackHeld) {
            const r = setPlayerAttackHeld(state, true, rng);
            state = r.state;
            recordRunEvents(r.events);
          }
        }
      }

      const step = tickCombat(state, dt, rng);
      state = step.state;
      recordRunEvents(step.events);
    }

    totalKills += state.enemiesDefeated;
    playerEndHp = state.player.hp;

    if (wave === 5) {
      bossDurationSec = Number((bossActiveFrames / 60).toFixed(1));
      bossEndHp = state.enemy ? state.enemy.hp : 0;
    }

    if (state.status === 'defeated') {
      finalResult = 'defeated';
      break;
    }

    if (state.status === 'run_victory') {
      wavesCleared += 1;
      finalResult = 'run_victory';
      break;
    }

    if (state.status !== 'wave_clear') {
      finalResult = 'timeout';
      break;
    }

    wavesCleared += 1;

    // Collect wave drops, companion boxes, and merge/forge between waves
    const ascMods = getAscensionModifiers(ascension);
    const rewardBundle = generateWaveRewards(wave, rng, {
      idPrefix: `p_w${wave}`,
      bonusItemCount: chosenRoad?.bonusClearItems ?? 0,
      guaranteedMinRarity: chosenRoad?.bonusClearMinRarity,
      rarityBoost: ascMods.rarityBoost,
    });
    scrap += chosenRoad?.bonusClearScrap ?? 0;

    if (mode === 'merge_and_react') {
      const opt = optimizeGridBetweenWaves(grid, rewardBundle.items, scrap, wave, rng, seqRef);
      grid = opt.grid;
      scrap = opt.scrap;
      merges += opt.merges;

      for (let b = 0; b < rewardBundle.companionBoxCount; b++) {
        const pulled = rollGachaCompanion(STARTER_COMPANIONS, rng, `probe_pet_${seqRef.value++}`);
        if (
          companions.companions.length < 3 ||
          companions.companions.some((c) => c.companion.id === pulled.id && c.companion.level < 3)
        ) {
          companions = addOrFuseCompanion(companions, pulled).state;
        }
      }
    }
  }

  const finalLoadout = computePlayerLoadout(grid);
  return {
    biomeId,
    biomeName: biome.name,
    ascension,
    mode,
    result: finalResult,
    wavesCleared,
    totalKills,
    merges,
    synergies: finalLoadout.activeSynergies.length,
    setBonuses: finalLoadout.activeSetBonuses.length,
    finalAtk: finalLoadout.totalAttackDamage,
    finalMaxHp: finalLoadout.maxHp,
    bossDurationSec,
    bossEnraged,
    bossEndHp,
    playerEndHp,
    perfectParries,
    dodges,
    statusTicks,
  };
}

export function runFullBiomeBossSuite(): BiomeRunProbeResult[] {
  const results: BiomeRunProbeResult[] = [];
  for (const biome of BIOMES) {
    results.push(runFullBiomeProbe(biome.id, 0, 'merge_and_react'));
    results.push(runFullBiomeProbe(biome.id, 2, 'merge_and_react'));
  }
  // Control run verifying unmerged starter gear cannot brute-force Iron Citadel A2
  results.push(runFullBiomeProbe('iron_citadel', 2, 'no_merge_control'));
  return results;
}

const isFullMode = typeof process !== 'undefined' && process.argv.includes('--full');
const wave1Results = runAllFourPolicies();

if (isFullMode) {
  const biomeResults = runFullBiomeBossSuite();
  console.log(JSON.stringify({ wave1: wave1Results, biomes: biomeResults }, null, 2));
} else {
  console.log(JSON.stringify(wave1Results, null, 2));
}
