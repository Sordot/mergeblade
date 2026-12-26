import { describe, expect, it } from 'vitest';
import {
  createDefaultMetaProfile,
  purchaseCampUpgrade,
} from '../../engine';
import { createInitialGameState, useGameStore } from '../gameStore';
import {
  META_STORAGE_KEY,
  RUN_SNAPSHOT_VERSION,
  RUN_STORAGE_KEY,
  clearSavedRun,
  loadMetaProfile,
  loadSavedRun,
  saveActiveRun,
  saveMetaProfile,
  type SavedRunSnapshot,
  type StorageLike,
} from '../persistence';

function createMemoryStorage(): StorageLike & { dump: Map<string, string> } {
  const dump = new Map<string, string>();
  return {
    dump,
    getItem: (key) => dump.get(key) ?? null,
    setItem: (key, value) => {
      dump.set(key, value);
    },
    removeItem: (key) => {
      dump.delete(key);
    },
  };
}

describe('Versioned localStorage Persistence (persistence.ts)', () => {
  it('round-trips MetaProfile safely and falls back cleanly on corrupt JSON or mismatched version', () => {
    const storage = createMemoryStorage();
    const base = { ...createDefaultMetaProfile(), ascensionKeys: 4 };
    const upgraded = purchaseCampUpgrade(base, 'starting_scrap').profile;

    expect(saveMetaProfile(upgraded, storage)).toBe(true);
    const loaded = loadMetaProfile(storage);
    expect(loaded).toEqual(upgraded);

    // Corrupt JSON fallback
    storage.setItem(META_STORAGE_KEY, '{not-valid-json!!!');
    expect(loadMetaProfile(storage)).toEqual(createDefaultMetaProfile());

    // Wrong version fallback
    storage.setItem(META_STORAGE_KEY, JSON.stringify({ ...upgraded, version: 999 }));
    expect(loadMetaProfile(storage)).toEqual(createDefaultMetaProfile());
  });

  it('round-trips SavedRunSnapshot, clears cleanly, and rejects corrupt or outdated run payloads', () => {
    const storage = createMemoryStorage();
    const initial = createInitialGameState('ashen_wastes', 1);

    const snapshot: SavedRunSnapshot = {
      version: RUN_SNAPSHOT_VERSION,
      biomeId: initial.biomeId,
      ascensionLevel: initial.ascensionLevel,
      waveNumber: 3,
      grid: initial.grid,
      lootTray: initial.lootTray,
      trayRotations: initial.trayRotations,
      companions: initial.companions,
      scrap: 55,
      pendingCompanionBoxes: 1,
      runStats: {
        wavesCleared: 3,
        enemiesDefeated: 14,
        perfectParries: 6,
        perfectDodges: 4,
        guardCrushes: 1,
        highestRarity: 'epic',
        ascensionKeysEarned: 0,
        legendariesForged: 0,
      },
      nextIdSeq: 19,
      savedAtIso: '2026-12-25T12:00:00.000Z',
    };

    expect(saveActiveRun(snapshot, storage)).toBe(true);
    const loaded = loadSavedRun(storage);
    expect(loaded).not.toBeNull();
    expect(loaded?.biomeId).toBe('ashen_wastes');
    expect(loaded?.waveNumber).toBe(3);
    expect(loaded?.scrap).toBe(55);
    expect(loaded?.runStats.highestRarity).toBe('epic');

    // Corrupt JSON returns null
    storage.setItem(RUN_STORAGE_KEY, '<<<broken>>>');
    expect(loadSavedRun(storage)).toBeNull();

    // Outdated version returns null
    storage.setItem(RUN_STORAGE_KEY, JSON.stringify({ ...snapshot, version: 2 }));
    expect(loadSavedRun(storage)).toBeNull();

    // Clearing removes key
    saveActiveRun(snapshot, storage);
    expect(clearSavedRun(storage)).toBe(true);
    expect(loadSavedRun(storage)).toBeNull();
  });

  it('restores a between-waves run snapshot cleanly via useGameStore.resumeSavedRun and applies Camp startingScrap', () => {
    const metaWithUpgrade = purchaseCampUpgrade(
      { ...createDefaultMetaProfile(), ascensionKeys: 2 },
      'starting_scrap',
    ).profile;

    useGameStore.setState(createInitialGameState('twilight_road', 0, metaWithUpgrade));
    expect(useGameStore.getState().scrap).toBe(20);

    // Clear Wave 1 to generate a live savedRun snapshot
    useGameStore.getState().instantClearWave();
    for (let i = 0; i < 12; i++) {
      useGameStore.getState().stepCombat(0.1, () => 0.4);
    }

    const afterWave1 = useGameStore.getState();
    expect(afterWave1.combat.status).toBe('wave_clear');
    expect(afterWave1.savedRun).not.toBeNull();
    const capturedSnapshot = afterWave1.savedRun!;

    // Reset live state to fresh wave 1 but preserve capturedSnapshot, then resume
    useGameStore.setState({
      ...createInitialGameState('twilight_road', 0, metaWithUpgrade),
      savedRun: capturedSnapshot,
    });
    expect(useGameStore.getState().resumeSavedRun()).toBe(true);

    const resumed = useGameStore.getState();
    expect(resumed.combat.status).toBe('wave_clear');
    expect(resumed.combat.waveNumber).toBe(capturedSnapshot.waveNumber);
    expect(resumed.isBagOpen).toBe(true);
    expect(resumed.lootTray).toHaveLength(capturedSnapshot.lootTray.length);
  });
});
