import { BIOMES, getBiomeWaveEnemies } from '../src/data/biomes';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../src/data/classes';
import { getWaveEnemyDefinitions } from '../src/data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID, STARTER_COMPANIONS } from '../src/data/items';
import {
  DEFEND_INPUT_BUFFER_SEC,
  MID_BOSS_WAVE,
  WAVES_PER_BIOME,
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
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type BiomeId,
  type CombatState,
  type GridState,
  type HeroClassId,
  type ItemInstance,
  type RngFn,
} from '../src/engine';

export type ProbePolicyId =
  | 'greedy_mash'
  | 'early_guard_turtle'
  | 'greedy_late_swinger'
  | 'read_and_react'
  | 'imperfect_human';

export interface PolicyProbeResult {
  policy: ProbePolicyId;
  label: string;
  durationSec: number;
  kills: number;
  earlyBlocks: number;
  perfectDefends: number;
  punishHits: number;
  commitRejectedDefends: number;
  unblockedHits: number;
  distinctMovesSeen: number;
  totalShieldGained: number;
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
  midBossName: string;
  midBossCleared: boolean;
  midBossDurationSec: number;
  bossName: string;
  bossMaxHp: number;
  bossAttackDamage: number;
  bossSingleHitDanger: number;
  bossDurationSec: number;
  bossEnraged: boolean;
  bossEndHp: number;
  distinctBossMovesSeen: number;
  bossShieldGained: number;
  totalShieldGained: number;
  playerEndHp: number;
  perfectDefends: number;
  earlyBlocks: number;
  statusTicks: number;
}

const POLICY_LABELS: Record<ProbePolicyId, string> = {
  greedy_mash: 'A — Greedy Mash',
  early_guard_turtle: 'B — Early Guard Turtle',
  greedy_late_swinger: 'C — Greedy Late Swinger',
  read_and_react: 'D — Read & React',
  imperfect_human: 'E — Imperfect Human (~72%)',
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
  const humanRng = createDeterministicRng(seed ^ 0x51a7);
  const dt = 1 / 60;
  let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

  let activeFightingTicks = 0;
  let walkingTicks = 0;
  let earlyBlocks = 0;
  let perfectDefends = 0;
  let punishHits = 0;
  let commitRejectedDefends = 0;
  let unblockedHits = 0;
  let totalShieldGained = 0;
  const distinctMoves = new Set<string>();

  let sinceLastSwingSec = 999;
  let turtleHeldKey: string | null = null;
  let decidedTelegraphKey = '';
  let humanDecision: 'perfect' | 'early_block' | 'miss' = 'perfect';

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
      } else if (policy === 'read_and_react' || policy === 'imperfect_human') {
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (policy === 'imperfect_human' && inTelegraph) {
          const key = `${enemy.instanceId}_${enemy.attackIndex}_${enemy.comboStep}`;
          if (key !== decidedTelegraphKey) {
            decidedTelegraphKey = key;
            const roll = humanRng();
            if (roll < 0.18) {
              // Missed reaction (~18% of telegraphs)
              humanDecision = 'miss';
            } else if (roll < 0.52) {
              // Slightly early Defend press (~34% -> Early Block 60% std / 30% heavy mitigation)
              humanDecision = 'early_block';
            } else {
              // Clean Perfect Defend inside 0.28s window (~48%)
              humanDecision = 'perfect';
            }
          }
        } else if (policy === 'read_and_react') {
          humanDecision = 'perfect';
        }

        const imminentStrike =
          inTelegraph &&
          enemy.feintRemainingSec <= 0 &&
          remainingSec <= (humanDecision === 'early_block' ? 0.45 : 0.36);

        if (imminentStrike && humanDecision !== 'miss') {
          const triggerThreshold = humanDecision === 'early_block' ? 0.39 : 0.18;
          if (!state.player.defendHeld && remainingSec <= triggerThreshold) {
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
          if (ev.perfect) perfectDefends += 1;
          else earlyBlocks += 1;
          break;
        case 'player_hit':
          unblockedHits += 1;
          break;
        case 'enemy_damaged':
          if (ev.isPunish) punishHits += 1;
          break;
        case 'enemy_telegraph_start':
          distinctMoves.add(ev.moveId);
          break;
        case 'companion_action':
          if (ev.action.type === 'defend') totalShieldGained += ev.action.shieldAmount;
          break;
        case 'player_attack':
          if (ev.kind === 'ultimate' && ev.shieldGain) totalShieldGained += ev.shieldGain;
          break;
      }
    }
  }

  return {
    policy,
    label: POLICY_LABELS[policy],
    durationSec: Number((activeFightingTicks / 60).toFixed(1)),
    kills: state.enemiesDefeated,
    earlyBlocks,
    perfectDefends,
    punishHits,
    commitRejectedDefends,
    unblockedHits,
    distinctMovesSeen: distinctMoves.size,
    totalShieldGained,
    walkingPct:
      activeFightingTicks > 0
        ? Number(((walkingTicks / activeFightingTicks) * 100).toFixed(1))
        : 0,
    endHp: state.player.hp,
    maxHp: state.player.maxHp,
    finalStatus: state.status,
  };
}

export function runAllFivePolicies(seed: number = 42069): PolicyProbeResult[] {
  return [
    runWave1PolicyProbe('greedy_mash', seed),
    runWave1PolicyProbe('early_guard_turtle', seed),
    runWave1PolicyProbe('greedy_late_swinger', seed),
    runWave1PolicyProbe('read_and_react', seed),
    runWave1PolicyProbe('imperfect_human', seed),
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
      grid,
      lootTray: queue,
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
 * Simulates a full 10-wave (Wave 5 Mid-Boss Champion + Wave 10 Road Boss) expedition at 60fps
 * using discrete tap-to-attack and realistic skilled Read-and-React timing.
 */
export function runFullBiomeProbe(
  biomeId: BiomeId,
  ascension: number = 0,
  mode: 'merge_and_react' | 'no_merge_control' = 'merge_and_react',
  seed: number = 77711,
): BiomeRunProbeResult {
  const biome = BIOMES.find((b) => b.id === biomeId) ?? BIOMES[0];
  const rng = createDeterministicRng(seed + ascension * 997);
  const decisionRng = createDeterministicRng((seed ^ 0x51a7) + ascension * 131);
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
  let wavesWithoutMergeTwin = 0;
  let totalKills = 0;
  let wavesCleared = 0;
  let perfectDefends = 0;
  let earlyBlocks = 0;
  let statusTicks = 0;
  let midBossName = '';
  let midBossCleared = false;
  let midBossDurationSec = 0;
  let bossName = '';
  let bossMaxHp = 0;
  let bossAttackDamage = 0;
  let bossSingleHitDanger = 0;
  let bossDurationSec = 0;
  let bossEnraged = false;
  let bossEndHp = 0;
  let bossShieldGained = 0;
  let totalShieldGained = 0;
  const bossMovesSeen = new Set<string>();
  let playerEndHp = 0;

  const dt = 1 / 60;
  let finalResult: 'run_victory' | 'defeated' | 'timeout' = 'timeout';

  for (let wave = 1; wave <= WAVES_PER_BIOME; wave++) {
    const loadout = computePlayerLoadout(grid);
    const isMidBoss = wave === MID_BOSS_WAVE;
    const isBoss = wave === WAVES_PER_BIOME;
    const roadChoices =
      wave >= 2 && !isMidBoss && !isBoss ? generateRoadChoices(wave, biomeId, rng) : [];
    const chosenRoad =
      mode === 'merge_and_react'
        ? (roadChoices.find((c) => c.kind === 'elite_ambush') ?? roadChoices[0] ?? null)
        : (roadChoices.find((c) => c.kind === 'standard') ?? null);

    const baseEnemies = getBiomeWaveEnemies(biomeId, wave, ascension);
    if (isMidBoss && baseEnemies[0]) {
      midBossName = baseEnemies[0].name;
    }
    if (isBoss && baseEnemies[0]) {
      bossName = baseEnemies[0].name;
      bossMaxHp = baseEnemies[0].maxHp;
      bossAttackDamage = baseEnemies[0].attackDamage;
      const peakMult = Math.max(...baseEnemies[0].moves.map((m) => m.damageMultiplier));
      bossSingleHitDanger = Math.round(bossAttackDamage * peakMult);
    }
    const scaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
    let state = applyRoadChoiceToCombatState(
      createCombatState(loadout, companions, wave, scaledEnemies),
      chosenRoad,
    );

    const maxFrames = isBoss ? 60 * 480 : isMidBoss ? 60 * 180 : 60 * 60;
    let decidedTelegraphKey = '';
    let readOutcome: 'perfect' | 'early_block' | 'miss' = 'perfect';
    let milestoneActiveFrames = 0;

    const recordRunEvents = (events: readonly import('../src/engine').CombatEvent[]) => {
      for (const ev of events) {
        if (ev.type === 'player_blocked') {
          if (ev.perfect) perfectDefends += 1;
          else earlyBlocks += 1;
        } else if (ev.type === 'status_tick') statusTicks += 1;
        else if (ev.type === 'boss_enraged') bossEnraged = true;
        else if (ev.type === 'enemy_telegraph_start' && isBoss) bossMovesSeen.add(ev.moveId);
        else if (ev.type === 'companion_action' && ev.action.type === 'defend') {
          totalShieldGained += ev.action.shieldAmount;
          if (isBoss) bossShieldGained += ev.action.shieldAmount;
        } else if (ev.type === 'player_attack' && ev.kind === 'ultimate' && ev.shieldGain) {
          totalShieldGained += ev.shieldGain;
          if (isBoss) bossShieldGained += ev.shieldGain;
        }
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
        if (isBoss || isMidBoss) milestoneActiveFrames += 1;
        const enemy = state.enemy;
        if (enemy?.isEnraged) bossEnraged = true;
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (inTelegraph) {
          const key = `${enemy.instanceId}_${enemy.attackIndex}_${enemy.comboStep}`;
          if (key !== decidedTelegraphKey) {
            decidedTelegraphKey = key;
            // Unified 0.28s+ single-button Timed Defend: skilled player lands ~86% Perfect, ~10% Early Block, ~4% Miss
            const hasFeint = Boolean(enemy.activeMove?.feintPauseSec);
            const perfectRate = enemy.isEnraged ? 0.82 : hasFeint ? 0.85 : 0.88;
            const earlyBlockCutoff = enemy.isEnraged ? 0.94 : 0.96;
            const roll = decisionRng();
            readOutcome =
              roll < perfectRate ? 'perfect' : roll < earlyBlockCutoff ? 'early_block' : 'miss';
          }
        }

        const stopLeadSec = Math.max(
          readOutcome === 'early_block' ? 0.44 : 0.36,
          loadout.attackCommitSec + 0.14,
        );
        const imminentStrike =
          inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= stopLeadSec;
        const enemyCountering = enemy !== null && enemy.counterStanceRemainingSec > 0;

        if (imminentStrike && readOutcome !== 'miss') {
          const triggerAt = readOutcome === 'early_block' ? 0.39 : 0.18;
          if (!state.player.defendHeld && remainingSec <= triggerAt) {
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
          // Fire Ultimate or Special when charged & enemy in melee (shatters Counter-Stance too!)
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
          // Discrete tap attack (hold fire while enemy is braced in reflective Counter-Stance)
          if (
            !enemyCountering &&
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const r = triggerPlayerAttack(state, rng);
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

    if (isMidBoss) {
      midBossDurationSec = Number((milestoneActiveFrames / 60).toFixed(1));
      midBossCleared = state.status === 'wave_clear';
    }
    if (isBoss) {
      bossDurationSec = Number((milestoneActiveFrames / 60).toFixed(1));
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

    // Collect wave drops, wave Scrap, companion boxes, and merge/forge between waves
    const ascMods = getAscensionModifiers(ascension);
    const rewardBundle = generateWaveRewards(wave, rng, {
      idPrefix: `p_w${wave}`,
      bonusItemCount: chosenRoad?.bonusClearItems ?? 0,
      guaranteedMinRarity: chosenRoad?.bonusClearMinRarity,
      rarityBoost: ascMods.rarityBoost,
      lootBias: biome.lootBias,
      grid,
      lootTray: [],
      wavesWithoutMergeTwin,
    });
    wavesWithoutMergeTwin = rewardBundle.hadMergeTwin ? 0 : wavesWithoutMergeTwin + 1;
    scrap +=
      Math.round(rewardBundle.scrapReward * ascMods.scrapRewardMultiplier) +
      Math.round((chosenRoad?.bonusClearScrap ?? 0) * (biome.lootBias.scrapMultiplier ?? 1));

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
    midBossName,
    midBossCleared,
    midBossDurationSec,
    bossName,
    bossMaxHp,
    bossAttackDamage,
    bossSingleHitDanger,
    bossDurationSec,
    bossEnraged,
    bossEndHp,
    distinctBossMovesSeen: bossMovesSeen.size,
    bossShieldGained,
    totalShieldGained,
    playerEndHp,
    perfectDefends,
    earlyBlocks,
    statusTicks,
  };
}

export interface ClassWave1ProbeResult {
  classId: HeroClassId;
  className: string;
  policy: 'greedy_mash' | 'read_and_react';
  kills: number;
  perfectDefends: number;
  punishHits: number;
  specialsUsed: number;
  ultimatesUsed: number;
  startingScrap: number;
  endHp: number;
  maxHp: number;
  finalStatus: CombatState['status'];
}

export interface EndlessMilestoneResult {
  wave: number;
  bossName: string;
  bossMaxHp: number;
  bossAttackDamage: number;
  bossDurationSec: number;
  bossEnraged: boolean;
  distinctBossMovesSeen: number;
  totalShieldGained: number;
  result: 'cleared' | 'defeated' | 'timeout';
  playerEndHp: number;
  playerMaxHp: number;
  finalAtk: number;
  merges: number;
  synergies: number;
  finiteStatsOk: boolean;
}

export function runClassWave1Probe(
  classId: HeroClassId,
  policy: 'greedy_mash' | 'read_and_react',
  seed: number = 42069,
): ClassWave1ProbeResult {
  const classDef = HERO_CLASSES_BY_ID[classId];
  let grid = createEmptyGrid();
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID[classDef.starterWeaponId], 'common', 'starter_w1'),
    0,
    0,
    0,
  );
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID[classDef.starterRelicId], 'common', 'starter_r1'),
    classId === 'vanguard' ? 1 : 0,
    classId === 'vanguard' ? 2 : 1,
    0,
  );

  const loadout = computePlayerLoadout(grid, classId);
  const companions = createCompanionSystem([
    createCompanionFromTemplate(
      COMPANIONS_BY_ID[classDef.starterCompanionId],
      'common',
      'starter_c1',
      1,
    ),
  ]);

  const rng = createDeterministicRng(seed);
  const dt = 1 / 60;
  let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

  let perfectDefends = 0;
  let punishHits = 0;
  let specialsUsed = 0;
  let ultimatesUsed = 0;

  for (let frame = 0; frame < 60 * 45; frame++) {
    if (state.status === 'wave_clear' || state.status === 'defeated') break;

    if (state.status === 'fighting') {
      const enemy = state.enemy;
      if (policy === 'greedy_mash') {
        if (
          enemy &&
          enemy.distance <= 0 &&
          state.player.attackCooldownRemainingSec <= 0 &&
          !state.player.defendHeld &&
          state.player.guardCrushRemainingSec <= 0
        ) {
          const tap = triggerPlayerAttack(state, rng);
          state = tap.state;
        }
      } else if (policy === 'read_and_react') {
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;
        const stopLeadSec = Math.max(0.36, loadout.attackCommitSec + 0.14);
        const imminentStrike =
          inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= stopLeadSec;

        if (imminentStrike) {
          if (!state.player.defendHeld && remainingSec <= 0.18) {
            state = pressPlayerDefend(state).state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (enemy && enemy.distance <= 0 && state.player.ultimateCharge >= 100) {
            const ult = triggerPlayerUltimate(state, rng);
            state = ult.state;
            if (ult.events.some((e) => e.type === 'ultimate_cast')) {
              ultimatesUsed += 1;
            }
          } else if (enemy && enemy.distance <= 0 && state.player.specialCharge >= 100) {
            const sp = triggerPlayerSpecial(state, rng);
            state = sp.state;
            if (sp.events.some((e) => e.type === 'player_attack' && e.kind === 'special' && e.hit)) {
              specialsUsed += 1;
            }
          } else if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const tap = triggerPlayerAttack(state, rng);
            state = tap.state;
            for (const ev of tap.events) {
              if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
            }
          }
        }
      }
    }

    const res = tickCombat(state, dt, rng);
    state = res.state;
    for (const ev of res.events) {
      if (ev.type === 'player_blocked' && ev.perfect) perfectDefends += 1;
      else if (ev.type === 'enemy_damaged' && ev.isPunish) punishHits += 1;
    }
  }

  return {
    classId,
    className: classDef.name,
    policy,
    kills: state.enemiesDefeated,
    perfectDefends,
    punishHits,
    specialsUsed,
    ultimatesUsed,
    startingScrap: classDef.passive.startingScrapBonus,
    endHp: state.player.hp,
    maxHp: state.player.maxHp,
    finalStatus: state.status,
  };
}

export function runThreeClassWave1Suite(): ClassWave1ProbeResult[] {
  const results: ClassWave1ProbeResult[] = [];
  for (const heroClass of HERO_CLASSES) {
    results.push(runClassWave1Probe(heroClass.id, 'greedy_mash'));
    results.push(runClassWave1Probe(heroClass.id, 'read_and_react'));
  }
  return results;
}

export function runEndlessWave20Probe(
  classId: HeroClassId = 'vanguard',
  seed: number = 77701,
): { highestWaveCleared: number; milestones: EndlessMilestoneResult[] } {
  const rng = createDeterministicRng(seed);
  const decisionRng = createDeterministicRng(seed ^ 0x71c3);
  const seqRef = { value: 1 };
  const classDef = HERO_CLASSES_BY_ID[classId];

  let grid = createEmptyGrid();
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID[classDef.starterWeaponId], 'common', 'endless_w1'),
    0,
    0,
    0,
  );
  grid = placeItem(
    grid,
    createItemInstance(ITEMS_BY_ID[classDef.starterRelicId], 'common', 'endless_r1'),
    classId === 'vanguard' ? 1 : 0,
    classId === 'vanguard' ? 2 : 1,
    0,
  );
  let companions = createCompanionSystem([
    createCompanionFromTemplate(
      COMPANIONS_BY_ID[classDef.starterCompanionId],
      'common',
      'endless_c1',
      1,
    ),
  ]);
  let scrap = classDef.passive.startingScrapBonus;
  let merges = 0;
  let wavesWithoutMergeTwin = 0;
  let highestWaveCleared = 0;
  const milestones: EndlessMilestoneResult[] = [];
  const dt = 1 / 60;

  for (let wave = 1; wave <= 20; wave++) {
    const loadout = computePlayerLoadout(grid, classId);
    const isMidBoss = wave === MID_BOSS_WAVE;
    const isBoss = wave >= WAVES_PER_BIOME && wave % 5 === 0;
    const roadChoices =
      !isMidBoss && !isBoss && wave >= 2 ? generateRoadChoices(wave, 'twilight_road', rng) : [];
    const chosenRoad =
      roadChoices.find((c) => c.kind === 'elite_ambush') ?? roadChoices[0] ?? null;

    const baseEnemies = getBiomeWaveEnemies('twilight_road', wave, 0);
    const scaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
    let state = applyRoadChoiceToCombatState(
      createCombatState(loadout, companions, wave, scaledEnemies),
      chosenRoad,
    );

    const bossMaxHp = isBoss ? (scaledEnemies[0]?.maxHp ?? 0) : 0;
    const bossAttackDamage = isBoss ? (scaledEnemies[0]?.attackDamage ?? 0) : 0;
    const bossName = isBoss ? (scaledEnemies[0]?.name ?? 'Boss') : '';
    const maxFrames = isBoss ? 60 * 480 : isMidBoss ? 60 * 180 : 60 * 60;
    let activeFrames = 0;
    let bossEnraged = false;
    let waveShieldGained = 0;
    const bossMovesSeen = new Set<string>();
    let decidedKey = '';
    let endlessRead: 'perfect' | 'early_block' | 'miss' = 'perfect';

    for (let frame = 0; frame < maxFrames; frame++) {
      if (
        state.status === 'wave_clear' ||
        state.status === 'run_victory' ||
        state.status === 'defeated'
      ) {
        break;
      }

      if (state.status === 'fighting') {
        activeFrames += 1;
        const enemy = state.enemy;
        if (enemy?.isEnraged) bossEnraged = true;
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;

        if (inTelegraph) {
          const key = `${enemy.instanceId}_${enemy.attackIndex}_${enemy.comboStep}`;
          if (key !== decidedKey) {
            decidedKey = key;
            const perfectRate = enemy.isEnraged || enemy.activeMove?.feintPauseSec ? 0.91 : 0.94;
            const roll = decisionRng();
            endlessRead = roll < perfectRate ? 'perfect' : roll < 0.992 ? 'early_block' : 'miss';
          }
        }

        const stopLeadSec = Math.max(
          endlessRead === 'early_block' ? 0.44 : 0.36,
          loadout.attackCommitSec + 0.14,
        );
        const imminentStrike =
          inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= stopLeadSec;
        const enemyCountering = enemy !== null && enemy.counterStanceRemainingSec > 0;

        if (imminentStrike && endlessRead !== 'miss') {
          const triggerAt = endlessRead === 'early_block' ? 0.39 : 0.18;
          if (!state.player.defendHeld && remainingSec <= triggerAt) {
            state = pressPlayerDefend(state).state;
          }
        } else {
          if (state.player.defendHeld) {
            state = releasePlayerDefend(state).state;
          }
          if (
            enemy &&
            enemy.distance <= 0 &&
            !imminentStrike &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            if (state.player.ultimateCharge >= 100) {
              const r = triggerPlayerUltimate(state, rng);
              state = r.state;
              for (const ev of r.events) {
                if (ev.type === 'player_attack' && ev.kind === 'ultimate' && ev.shieldGain) {
                  waveShieldGained += ev.shieldGain;
                }
              }
            } else if (state.player.specialCharge >= 100) {
              state = triggerPlayerSpecial(state, rng).state;
            }
          }
          if (
            !enemyCountering &&
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            state = triggerPlayerAttack(state, rng).state;
          }
        }
      }

      const step = tickCombat(state, dt, rng);
      state = step.state;
      for (const ev of step.events) {
        if (ev.type === 'boss_enraged') bossEnraged = true;
        else if (ev.type === 'enemy_telegraph_start' && isBoss) bossMovesSeen.add(ev.moveId);
        else if (ev.type === 'companion_action' && ev.action.type === 'defend') {
          waveShieldGained += ev.action.shieldAmount;
        }
      }
    }

    const cleared = state.status === 'wave_clear' || state.status === 'run_victory';
    const finiteStatsOk =
      Number.isFinite(loadout.totalAttackDamage) &&
      Number.isFinite(loadout.maxHp) &&
      Number.isFinite(state.player.hp) &&
      Number.isFinite(bossMaxHp) &&
      Number.isFinite(bossAttackDamage) &&
      !Number.isNaN(state.player.hp);

    if (isBoss) {
      milestones.push({
        wave,
        bossName,
        bossMaxHp,
        bossAttackDamage,
        bossDurationSec: Number((activeFrames / 60).toFixed(1)),
        bossEnraged,
        distinctBossMovesSeen: bossMovesSeen.size,
        totalShieldGained: waveShieldGained,
        result: cleared ? 'cleared' : state.status === 'defeated' ? 'defeated' : 'timeout',
        playerEndHp: state.player.hp,
        playerMaxHp: state.player.maxHp,
        finalAtk: loadout.totalAttackDamage,
        merges,
        synergies: loadout.activeSynergies.length,
        finiteStatsOk,
      });
    }

    if (!cleared) {
      break;
    }

    highestWaveCleared = wave;

    const rewardBundle = generateWaveRewards(wave, rng, {
      idPrefix: `endless_w${wave}`,
      bonusItemCount: chosenRoad?.bonusClearItems ?? 0,
      guaranteedMinRarity: isBoss ? 'epic' : chosenRoad?.bonusClearMinRarity,
      grid,
      lootTray: [],
      wavesWithoutMergeTwin,
    });
    wavesWithoutMergeTwin = rewardBundle.hadMergeTwin ? 0 : wavesWithoutMergeTwin + 1;
    scrap +=
      rewardBundle.scrapReward +
      (chosenRoad?.bonusClearScrap ?? 0) +
      (wave > WAVES_PER_BIOME && isBoss ? 40 : 0);

    const opt = optimizeGridBetweenWaves(grid, rewardBundle.items, scrap, wave, rng, seqRef);
    grid = opt.grid;
    scrap = opt.scrap;
    merges += opt.merges;

    for (let b = 0; b < rewardBundle.companionBoxCount; b++) {
      const pulled = rollGachaCompanion(STARTER_COMPANIONS, rng, `endless_pet_${seqRef.value++}`);
      if (
        companions.companions.length < 3 ||
        companions.companions.some((c) => c.companion.id === pulled.id && c.companion.level < 3)
      ) {
        companions = addOrFuseCompanion(companions, pulled).state;
      }
    }
  }

  return { highestWaveCleared, milestones };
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

export interface WeaponWave1BenchmarkResult {
  weaponId: string;
  weaponName: string;
  archetype: string;
  shape: string;
  cooldownSec: number;
  hitsLanded: number;
  avgDmgPerHit: number;
  staggerAddedSec: number;
  specialsCast: number;
  kills: number;
  endHp: number;
  maxHp: number;
  finalStatus: CombatState['status'];
}

export function runSixWeaponWave1Benchmark(seed: number = 42069): WeaponWave1BenchmarkResult[] {
  const weaponIds = [
    'rogue_dagger',
    'iron_sword',
    'woodcutter_axe',
    'iron_warhammer',
    'arcane_staff',
    'obsidian_greatsword',
  ] as const;

  const dt = 1 / 60;
  return weaponIds.map((weaponId) => {
    const def = ITEMS_BY_ID[weaponId];
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(def, 'common', `bench_${weaponId}`), 0, 0, 0);
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'bench_relic'),
      1,
      2,
      0,
    );
    const loadout = computePlayerLoadout(grid);
    const companions = createCompanionSystem([
      createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'bench_pet', 1),
    ]);

    const rng = createDeterministicRng(seed);
    let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));

    let hitsLanded = 0;
    let totalDamage = 0;
    let staggerAddedSec = 0;
    let specialsCast = 0;

    const record = (events: readonly import('../src/engine').CombatEvent[]) => {
      for (const ev of events) {
        if (ev.type === 'player_attack' && ev.hit) {
          hitsLanded += 1;
          totalDamage += ev.damage;
          if (ev.kind === 'special') specialsCast += 1;
        } else if (ev.type === 'enemy_damaged' && ev.staggerAddedSec) {
          staggerAddedSec += ev.staggerAddedSec;
        }
      }
    };

    for (let frame = 0; frame < 60 * 45; frame++) {
      if (state.status === 'wave_clear' || state.status === 'defeated') break;

      if (state.status === 'fighting') {
        const enemy = state.enemy;
        const inTelegraph = enemy !== null && enemy.phase === 'telegraph';
        const remainingSec = inTelegraph
          ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
          : 999;
        // Stop swinging early enough for heavy weapon commit windows to clear before reaction beat
        const stopLeadSec = Math.max(0.34, loadout.attackCommitSec + 0.16);
        const imminentStrike =
          inTelegraph && enemy.feintRemainingSec <= 0 && remainingSec <= stopLeadSec;

        if (imminentStrike) {
          if (!state.player.defendHeld && remainingSec <= 0.18) {
            const r = pressPlayerDefend(state);
            state = r.state;
            record(r.events);
          }
        } else {
          if (state.player.defendHeld) {
            const r = releasePlayerDefend(state);
            state = r.state;
            record(r.events);
          }
          if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.specialCharge >= 100 &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const r = triggerPlayerSpecial(state, rng);
            state = r.state;
            record(r.events);
          } else if (
            enemy &&
            enemy.distance <= 0 &&
            state.player.attackCooldownRemainingSec <= 0 &&
            !state.player.defendHeld &&
            state.player.guardCrushRemainingSec <= 0
          ) {
            const r = triggerPlayerAttack(state, rng);
            state = r.state;
            record(r.events);
          }
        }
      }

      const step = tickCombat(state, dt, rng);
      state = step.state;
      record(step.events);
    }

    return {
      weaponId,
      weaponName: def.name,
      archetype: def.archetype,
      shape: def.shape.length === 3 ? '1x3' : '1x2',
      cooldownSec: loadout.attackCooldownSec,
      hitsLanded,
      avgDmgPerHit: hitsLanded > 0 ? Number((totalDamage / hitsLanded).toFixed(1)) : 0,
      staggerAddedSec: Number(staggerAddedSec.toFixed(2)),
      specialsCast,
      kills: state.enemiesDefeated,
      endHp: state.player.hp,
      maxHp: state.player.maxHp,
      finalStatus: state.status,
    };
  });
}

const isFullMode = typeof process !== 'undefined' && process.argv.includes('--full');
const wave1Results = runAllFivePolicies();

function assertProbeInvariants(
  w1: PolicyProbeResult[],
  weapons?: WeaponWave1BenchmarkResult[],
  biomes?: BiomeRunProbeResult[],
  classes?: ClassWave1ProbeResult[],
  endless?: { highestWaveCleared: number; milestones: EndlessMilestoneResult[] },
): void {
  const byPolicy = new Map(w1.map((r) => [r.policy, r]));
  for (const lethalPolicy of ['greedy_mash', 'early_guard_turtle', 'greedy_late_swinger'] as const) {
    const res = byPolicy.get(lethalPolicy);
    if (!res || res.finalStatus !== 'defeated') {
      throw new Error(`Probe invariant failed: ${lethalPolicy} must be defeated on Wave 1 (got ${res?.finalStatus})`);
    }
  }
  const readReact = byPolicy.get('read_and_react');
  if (!readReact || readReact.finalStatus !== 'wave_clear' || readReact.endHp < readReact.maxHp) {
    throw new Error(`Probe invariant failed: read_and_react must clear Wave 1 at full HP (got ${readReact?.finalStatus} ${readReact?.endHp}/${readReact?.maxHp})`);
  }
  const human = byPolicy.get('imperfect_human');
  if (!human || human.finalStatus !== 'wave_clear' || human.endHp >= human.maxHp || human.earlyBlocks === 0) {
    throw new Error(`Probe invariant failed: imperfect_human must clear Wave 1 with realistic HP wear & Early Blocks (got ${human?.finalStatus} ${human?.endHp}/${human?.maxHp}, earlyBlocks=${human?.earlyBlocks})`);
  }

  if (classes) {
    for (const c of classes) {
      if (c.policy === 'greedy_mash' && c.finalStatus !== 'defeated') {
        throw new Error(`Probe invariant failed: ${c.classId} greedy_mash must die on Wave 1`);
      }
      if (c.policy === 'read_and_react' && (c.finalStatus !== 'wave_clear' || c.endHp < c.maxHp)) {
        throw new Error(`Probe invariant failed: ${c.classId} read_and_react must clear Wave 1 at full HP`);
      }
    }
  }

  if (weapons) {
    for (const w of weapons) {
      if (w.finalStatus !== 'wave_clear' || w.endHp < w.maxHp) {
        throw new Error(`Probe invariant failed: weapon ${w.weaponId} must clear Wave 1 at full HP`);
      }
    }
  }

  if (biomes) {
    for (const b of biomes) {
      if (b.mode === 'merge_and_react' && b.result !== 'run_victory') {
        throw new Error(`Probe invariant failed: ${b.biomeId} A${b.ascension} merge_and_react must achieve run_victory (got ${b.result} on W${b.wavesCleared})`);
      }
      if (b.mode === 'no_merge_control' && b.result === 'run_victory') {
        throw new Error(`Probe invariant failed: unmerged control must not clear Iron Citadel A2`);
      }
    }
  }

  if (endless) {
    if (endless.highestWaveCleared < 20 || endless.milestones.some((m) => m.result !== 'cleared' || !m.finiteStatsOk)) {
      throw new Error(`Probe invariant failed: Endless Wave 10/15/20 milestones must clear cleanly with finite stats`);
    }
  }
}

if (isFullMode) {
  const biomeResults = runFullBiomeBossSuite();
  const classResults = runThreeClassWave1Suite();
  const endlessResult = runEndlessWave20Probe();
  const weaponBenchmarks = runSixWeaponWave1Benchmark();
  assertProbeInvariants(wave1Results, weaponBenchmarks, biomeResults, classResults, endlessResult);
  console.log(
    JSON.stringify(
      {
        wave1: wave1Results,
        weaponsWave1: weaponBenchmarks,
        biomes: biomeResults,
        classes: classResults,
        endless: endlessResult,
      },
      null,
      2,
    ),
  );
} else {
  assertProbeInvariants(wave1Results);
  console.log(JSON.stringify(wave1Results, null, 2));
}
