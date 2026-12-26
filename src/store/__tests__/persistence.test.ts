import { describe, expect, it } from 'vitest';
import {
  createDefaultMetaProfile,
  purchaseCampUpgrade,
} from '../../engine';
import { createInitialGameState, useGameStore } from '../gameStore';
import {
  DEFAULT_KEYBINDS,
  META_STORAGE_KEY,
  RUN_SNAPSHOT_VERSION,
  RUN_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  clearSavedRun,
  createDefaultUserSettings,
  exportSaveBundle,
  loadMetaProfile,
  loadSavedRun,
  loadUserSettings,
  matchesKeybind,
  normalizeKeybindToken,
  parseSaveExportBundle,
  saveActiveRun,
  saveMetaProfile,
  saveUserSettings,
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

  it('persists UserSettings, validates custom keybinds, and falls back on corrupt storage', () => {
    const storage = createMemoryStorage();
    const custom = {
      ...createDefaultUserSettings(),
      reducedMotion: true,
      highContrastTelegraphs: true,
      hapticsEnabled: false,
      sfxVolume: 0.45,
      muted: true,
      keybinds: {
        ...DEFAULT_KEYBINDS,
        attack: 'f',
        defend: 'Control',
      },
    };

    expect(saveUserSettings(custom, storage)).toBe(true);
    expect(loadUserSettings(storage)).toEqual(custom);

    // Corrupt JSON & mismatched version fall back to defaults
    storage.setItem(SETTINGS_STORAGE_KEY, '{corrupt');
    expect(loadUserSettings(storage)).toEqual(createDefaultUserSettings());

    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...custom, version: 42 }));
    expect(loadUserSettings(storage)).toEqual(createDefaultUserSettings());

    // Keybind token normalization & matching
    expect(normalizeKeybindToken(' ')).toBe('Space');
    expect(normalizeKeybindToken('Escape')).toBeNull();
    expect(normalizeKeybindToken('Tab')).toBeNull();
    expect(matchesKeybind({ key: ' ', code: 'Space' }, 'Space')).toBe(true);
    expect(matchesKeybind({ key: 'F', code: 'KeyF' }, 'f')).toBe(true);
  });

  it('remaps & resets keybinds, pauses combat when Settings opens, and safely validates Save Export/Import', () => {
    useGameStore.setState(createInitialGameState('twilight_road', 0));
    useGameStore.getState().setAttackHeld(true);
    useGameStore.getState().openSettings(true);
    expect(useGameStore.getState().isSettingsOpen).toBe(true);
    expect(useGameStore.getState().isCombatPaused).toBe(true);
    expect(useGameStore.getState().combat.player.attackHeld).toBe(false);

    // Remap attack -> 'f', then swap attack -> 'e' (which was special) and verify swap
    expect(useGameStore.getState().setKeybind('attack', 'f')).toBe(true);
    expect(useGameStore.getState().settings.keybinds.attack).toBe('f');
    expect(useGameStore.getState().setKeybind('attack', 'e')).toBe(true);
    expect(useGameStore.getState().settings.keybinds.attack).toBe('e');
    expect(useGameStore.getState().settings.keybinds.special).toBe('f');

    useGameStore.getState().resetKeybinds();
    expect(useGameStore.getState().settings.keybinds).toEqual(DEFAULT_KEYBINDS);

    // Export / Import round-trip
    const richMeta = {
      ...createDefaultMetaProfile(),
      ascensionKeys: 7,
      unlockedBiomeIds: ['twilight_road', 'ashen_wastes'] as const,
      lifetimeStats: {
        ...createDefaultMetaProfile().lifetimeStats,
        runsCompleted: 3,
        highestEndlessWave: 11,
      },
    };
    const customSettings = {
      ...createDefaultUserSettings(),
      reducedMotion: true,
      highContrastTelegraphs: true,
    };
    const exportedJson = exportSaveBundle(
      { ...richMeta, unlockedBiomeIds: [...richMeta.unlockedBiomeIds] },
      customSettings,
    );

    const parsed = parseSaveExportBundle(exportedJson);
    expect(parsed.ok).toBe(true);

    // Malformed payloads fail cleanly without crashing
    expect(parseSaveExportBundle('not-json').ok).toBe(false);
    expect(parseSaveExportBundle(JSON.stringify({ version: 99, meta: richMeta })).ok).toBe(false);
    expect(
      parseSaveExportBundle(JSON.stringify({ version: 1, meta: { version: 999 } })).ok,
    ).toBe(false);

    const imported = useGameStore.getState().importSaveData(exportedJson);
    expect(imported.ok).toBe(true);
    expect(useGameStore.getState().meta.ascensionKeys).toBe(7);
    expect(useGameStore.getState().meta.lifetimeStats.highestEndlessWave).toBe(11);
    expect(useGameStore.getState().settings.highContrastTelegraphs).toBe(true);

    // Reset all progress clears meta cleanly
    useGameStore.getState().resetAllProgress();
    expect(useGameStore.getState().meta.ascensionKeys).toBe(0);
    expect(useGameStore.getState().meta.unlockedBiomeIds).toEqual(['twilight_road']);
    expect(useGameStore.getState().screen).toBe('title');
  });
});
