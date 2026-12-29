import { create } from 'zustand';
import {
  applyDailyMutatorToLoadout,
  computePlayerLoadout,
  syncCombatCompanions,
  syncCombatLoadout,
  type CombatState,
  type CompanionSystemState,
  type DailyMutator,
  type GridState,
  type HeroClassId,
} from '../engine';
import { getLiveCombatState, setLiveCombatState } from './liveCombat';
import { createBackpackSlice } from './slices/backpackSlice';
import { createCombatSlice } from './slices/combatSlice';
import { createMetaSlice } from './slices/metaSlice';
import { createInitialGameState, type GameState, type GameStore } from './slices/types';
import { createUiSlice } from './slices/uiSlice';

export { getLiveCombatState, getStoreCommitsPerSec } from './liveCombat';

export {
  MAX_LOOT_TRAY_SIZE,
  createInitialGameState,
  subscribeCombatEvents,
  type AppScreen,
  type CombatEventListener,
  type CompanionFuseFlash,
  type CompanionRevealEvent,
  type GameActions,
  type GameState,
  type GameStore,
  type MergeEffectEvent,
  type PlayerStatDelta,
  type RunStats,
  type SelectedItem,
} from './slices/types';

/**
 * Single source of truth synchronizing derived loadout stats and companion roster
 * into live `combat` state so store fields and combat snapshots never drift.
 */
export function deriveAndSyncCombat(
  grid: GridState,
  companions: CompanionSystemState,
  combat: CombatState,
  dailyMutator?: DailyMutator | null,
  classId?: HeroClassId,
): Pick<GameState, 'grid' | 'loadout' | 'companions' | 'combat'> {
  const liveCombat = getLiveCombatState(combat);
  const resolvedClassId = classId ?? liveCombat.loadout.heroClassId;
  const baseLoadout = computePlayerLoadout(grid, resolvedClassId);
  const nextLoadout = applyDailyMutatorToLoadout(baseLoadout, dailyMutator);
  const syncedLoadoutCombat = syncCombatLoadout(liveCombat, nextLoadout);
  const nextCombat = syncCombatCompanions(syncedLoadoutCombat, companions);
  setLiveCombatState(nextCombat, true);
  return {
    grid,
    loadout: nextLoadout,
    companions,
    combat: nextCombat,
  };
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...createInitialGameState(),
  ...createMetaSlice(set, get),
  ...createUiSlice(set, get),
  ...createBackpackSlice(set, get, deriveAndSyncCombat),
  ...createCombatSlice(set, get),
}));
