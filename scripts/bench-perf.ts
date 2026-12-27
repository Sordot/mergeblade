import { performance } from 'node:perf_hooks';
import { getBiomeWaveEnemies } from '../src/data/biomes';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../src/data/items';
import {
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createEmptyGrid,
  createItemInstance,
  createSeededRng,
  placeItem,
  pressPlayerDefend,
  previewLoadoutDelta,
  previewPlacementSynergies,
  releasePlayerDefend,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  type GridState,
} from '../src/engine';
import { useGameStore } from '../src/store/gameStore';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildPackedTestGrid(): GridState {
  let grid = createEmptyGrid();
  const placements: Array<{
    defId: string;
    rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
    id: string;
    r: number;
    c: number;
    rot: 0 | 90 | 180 | 270;
  }> = [
    { defId: 'obsidian_greatsword', rarity: 'epic', id: 'b_gs_1', r: 0, c: 0, rot: 0 },
    { defId: 'storm_sigil', rarity: 'rare', id: 'b_storm_1', r: 0, c: 1, rot: 0 },
    { defId: 'arcane_staff', rarity: 'rare', id: 'b_staff_1', r: 0, c: 4, rot: 0 },
    { defId: 'frost_hook', rarity: 'epic', id: 'b_frost_1', r: 1, c: 1, rot: 0 },
    { defId: 'ember_stone', rarity: 'uncommon', id: 'b_ember_1', r: 3, c: 0, rot: 0 },
    { defId: 'cinder_shard', rarity: 'common', id: 'b_ember_2', r: 3, c: 1, rot: 0 },
    { defId: 'iron_chestplate', rarity: 'rare', id: 'b_plate_1', r: 3, c: 2, rot: 0 },
    { defId: 'bastion_idol', rarity: 'rare', id: 'b_bastion_1', r: 3, c: 3, rot: 0 },
    { defId: 'parry_buckler', rarity: 'uncommon', id: 'b_buckler_1', r: 5, c: 0, rot: 90 },
    { defId: 'reaper_hook', rarity: 'rare', id: 'b_blood_1', r: 4, c: 5, rot: 0 },
  ];

  for (const p of placements) {
    const def = ITEMS_BY_ID[p.defId];
    if (!def) continue;
    const item = createItemInstance(def, p.rarity, p.id);
    grid = placeItem(grid, item, p.r, p.c, p.rot);
  }
  return grid;
}

function benchCombatHotLoop() {
  const grid = buildPackedTestGrid();
  const loadout = computePlayerLoadout(grid, 'vanguard');
  const companions = createCompanionSystem([
    createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'rare', 'c_fox', 2),
    createCompanionFromTemplate(COMPANIONS_BY_ID.aegis_golem, 'rare', 'c_golem', 2),
    createCompanionFromTemplate(COMPANIONS_BY_ID.moss_sprite, 'uncommon', 'c_moss', 2),
  ]);
  const bossWave = getBiomeWaveEnemies('twilight_road', 10, 2);
  const rng = createSeededRng('bench_combat_v44');
  const dt = 1 / 60;
  const TICKS = 10_000;

  let state = createCombatState(loadout, companions, 10, bossWave);

  // Warmup (500 ticks)
  for (let i = 0; i < 500; i++) {
    if (state.enemy && state.enemy.distance <= 0 && state.player.attackCooldownRemainingSec <= 0) {
      state = triggerPlayerAttack(state, rng).state;
    }
    const res = tickCombat(state, dt, rng);
    state = res.state;
    if (state.status !== 'fighting') {
      state = createCombatState(loadout, companions, 10, bossWave);
    }
  }

  // Fresh deterministic measurement
  const runRng = createSeededRng('bench_combat_measure_v44');
  state = createCombatState(loadout, companions, 10, bossWave);

  const samplesUs = new Float64Array(TICKS);
  let totalEvents = 0;
  const startTotal = performance.now();

  for (let i = 0; i < TICKS; i++) {
    // Realistic reactive player cadence: parry/dodge telegraphs + discrete attack taps + specials
    if (state.enemy && state.enemy.phase === 'telegraph') {
      const rem = state.enemy.phaseDurationSec - state.enemy.phaseElapsedSec;
      if (state.enemy.feintRemainingSec <= 0 && rem <= 0.14 && !state.player.defendHeld) {
        state = pressPlayerDefend(state).state;
      }
    } else {
      if (state.player.defendHeld) {
        state = releasePlayerDefend(state).state;
      }
      if (state.enemy && state.enemy.distance <= 0 && state.player.guardCrushRemainingSec <= 0) {
        if (state.player.specialCharge >= 100) {
          state = triggerPlayerSpecial(state, runRng).state;
        } else if (state.player.attackCooldownRemainingSec <= 0) {
          state = triggerPlayerAttack(state, runRng).state;
        }
      }
    }

    const t0 = performance.now();
    const res = tickCombat(state, dt, runRng);
    const t1 = performance.now();
    samplesUs[i] = (t1 - t0) * 1000;
    totalEvents += res.events.length;
    state = res.state;

    if (state.status !== 'fighting') {
      state = createCombatState(loadout, companions, 10, bossWave);
    }
  }

  const totalMs = performance.now() - startTotal;
  const sorted = Array.from(samplesUs).sort((a, b) => a - b);
  const p99Us = sorted[Math.floor(TICKS * 0.99)];

  return {
    ticks: TICKS,
    totalMs: round2(totalMs),
    avgUsPerTick: round2((totalMs * 1000) / TICKS),
    p99UsPerTick: round2(p99Us),
    totalEvents,
  };
}

function benchPackedGridHotPath() {
  const grid = buildPackedTestGrid();
  const candidateRelic = createItemInstance(ITEMS_BY_ID.ember_stone, 'rare', 'drag_ember_preview');
  const CALLS = 5_000;
  let sink = 0;

  // Warmup
  for (let i = 0; i < 300; i++) {
    const l = computePlayerLoadout(grid, 'vanguard');
    sink += l.totalAttackDamage;
    sink += previewPlacementSynergies(grid, candidateRelic, 1, 3, 0).length;
    const d = previewLoadoutDelta(
      grid,
      { kind: 'place', item: candidateRelic, row: 1, col: 3, rotation: 0 },
      'vanguard',
    );
    if (d) sink += d.attackDamage;
  }

  const tLoad0 = performance.now();
  for (let i = 0; i < CALLS; i++) {
    sink += computePlayerLoadout(grid, 'vanguard').totalAttackDamage;
  }
  const loadMs = performance.now() - tLoad0;

  const tSyn0 = performance.now();
  for (let i = 0; i < CALLS; i++) {
    sink += previewPlacementSynergies(grid, candidateRelic, 1, 3, 0).length;
  }
  const synMs = performance.now() - tSyn0;

  const tDelta0 = performance.now();
  for (let i = 0; i < CALLS; i++) {
    const d = previewLoadoutDelta(
      grid,
      { kind: 'place', item: candidateRelic, row: 1, col: 3, rotation: 0 },
      'vanguard',
    );
    if (d) sink += d.attackDamage;
  }
  const deltaMs = performance.now() - tDelta0;

  return {
    calls: CALLS,
    itemCount: Object.keys(grid.items).length,
    computePlayerLoadout: {
      totalMs: round2(loadMs),
      avgUsPerCall: round2((loadMs * 1000) / CALLS),
    },
    previewPlacementSynergies: {
      totalMs: round2(synMs),
      avgUsPerCall: round2((synMs * 1000) / CALLS),
    },
    previewLoadoutDelta: {
      totalMs: round2(deltaMs),
      avgUsPerCall: round2((deltaMs * 1000) / CALLS),
    },
    _sink: sink,
  };
}

function benchStoreCommitRate() {
  useGameStore.getState().resetStore();
  useGameStore.getState().startBiomeRun('twilight_road', 0, 'vanguard');
  const rng = createSeededRng('bench_store_commits_v43b');
  const FRAMES = 600; // 10 seconds at 60fps
  const dt = 1 / 60;

  let commits = 0;
  const unsub = useGameStore.subscribe(() => {
    commits += 1;
  });

  for (let i = 0; i < FRAMES; i++) {
    const store = useGameStore.getState();
    const combat = store.combat;
    if (combat.status !== 'fighting') {
      store.restartWave(1);
    } else if (
      combat.enemy &&
      combat.enemy.distance <= 0 &&
      combat.player.attackCooldownRemainingSec <= 0
    ) {
      store.combatAttack(rng);
    }
    store.stepCombat(dt, rng);
  }

  unsub();
  return {
    simulatedFrames: FRAMES,
    simulatedSeconds: FRAMES / 60,
    totalStoreCommits: commits,
    commitsPerSec: round2(commits / (FRAMES / 60)),
  };
}

const report = {
  combatHotLoop: benchCombatHotLoop(),
  gridLoadout: benchPackedGridHotPath(),
  storeCommitRate: benchStoreCommitRate(),
};

console.log(JSON.stringify(report, null, 2));
