import type { CombatState } from '../engine';
import type { RunStats } from './slices/types';

/**
 * Minimum simulated seconds between continuous React/Zustand combat snapshots
 * (~12Hz) when no discrete HUD-visible state transition occurred.
 */
export const CONTINUOUS_COMBAT_COMMIT_INTERVAL_SEC = 0.08;

let liveCombatState: CombatState | null = null;
let lastStoreCombatRef: CombatState | null = null;
let liveRunStats: RunStats | null = null;
let lastStoreRunStatsRef: RunStats | null = null;
let uncommittedSimSec = 0;

// Fixed circular buffer of recent commit timestamps (ms) for rolling 1-sec commit rate
const COMMIT_RING_SIZE = 256;
const commitRingMs = new Float64Array(COMMIT_RING_SIZE);
let commitRingHead = 0;
let commitRingCount = 0;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function recordStoreCombatCommit(): void {
  const t = nowMs();
  commitRingMs[commitRingHead] = t;
  commitRingHead = (commitRingHead + 1) % COMMIT_RING_SIZE;
  if (commitRingCount < COMMIT_RING_SIZE) {
    commitRingCount += 1;
  }
}

/**
 * Returns the authoritative latest `CombatState` (including un-committed 60fps
 * ticks), automatically resyncing if external code (such as tests or run reset)
 * replaced `storeCombat` via Zustand `setState(...)`.
 */
export function getLiveCombatState(storeCombat: CombatState): CombatState {
  if (storeCombat !== lastStoreCombatRef) {
    liveCombatState = storeCombat;
    lastStoreCombatRef = storeCombat;
    uncommittedSimSec = 0;
  }
  return liveCombatState ?? storeCombat;
}

export function getLiveRunStats(storeRunStats: RunStats): RunStats {
  if (storeRunStats !== lastStoreRunStatsRef) {
    liveRunStats = storeRunStats;
    lastStoreRunStatsRef = storeRunStats;
  }
  return liveRunStats ?? storeRunStats;
}

export function setLiveCombatState(
  nextCombat: CombatState,
  committedToStore: boolean,
  dtSec: number = 0,
  nextRunStats?: RunStats,
): void {
  liveCombatState = nextCombat;
  if (nextRunStats) {
    liveRunStats = nextRunStats;
  }
  if (committedToStore) {
    lastStoreCombatRef = nextCombat;
    if (nextRunStats) {
      lastStoreRunStatsRef = nextRunStats;
    }
    uncommittedSimSec = 0;
    recordStoreCombatCommit();
  } else {
    uncommittedSimSec += dtSec;
  }
}

export function getUncommittedSimSec(): number {
  return uncommittedSimSec;
}

/**
 * Rolling number of Zustand combat commits in the last 1,000ms (read at 2Hz by Perf HUD).
 */
export function getStoreCommitsPerSec(): number {
  if (commitRingCount === 0) return 0;
  const cutoff = nowMs() - 1000;
  let count = 0;
  for (let i = 0; i < commitRingCount; i++) {
    const idx = (commitRingHead - 1 - i + COMMIT_RING_SIZE) % COMMIT_RING_SIZE;
    if (commitRingMs[idx] >= cutoff) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}
