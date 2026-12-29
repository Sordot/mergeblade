import { describe, expect, it } from 'vitest';
import {
  createDefaultMetaProfile,
  purchaseCampUpgrade,
  recordDiscoveredEnemy,
  recordDiscoveredItems,
  recordRunHistoryEntry,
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
    // Backwards-compatible hydration when wavesWithoutMergeTwin is omitted in legacy snapshots
    expect(loaded?.wavesWithoutMergeTwin).toBe(0);

    // Explicit non-zero wavesWithoutMergeTwin round-trips cleanly
    expect(saveActiveRun({ ...snapshot, wavesWithoutMergeTwin: 1 }, storage)).toBe(true);
    expect(loadSavedRun(storage)?.wavesWithoutMergeTwin).toBe(1);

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

  it('persists UserSettings (including bgmVolume/bgmMuted), hydrates legacy settings defaults, and falls back on corrupt storage', () => {
    const storage = createMemoryStorage();
    const custom = {
      ...createDefaultUserSettings(),
      reducedMotion: true,
      highContrastTelegraphs: true,
      hapticsEnabled: false,
      sfxVolume: 0.45,
      muted: true,
      bgmVolume: 0.3,
      bgmMuted: true,
      keybinds: {
        ...DEFAULT_KEYBINDS,
        attack: 'f',
        defend: 'Control',
      },
    };

    expect(saveUserSettings(custom, storage)).toBe(true);
    expect(loadUserSettings(storage)).toEqual(custom);

    // Backwards-compatible hydration when legacy v1 settings lack bgmVolume / bgmMuted
    storage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        reducedMotion: false,
        highContrastTelegraphs: false,
        hapticsEnabled: true,
        sfxVolume: 0.8,
        muted: false,
        uiTheme: 'twilight_slate',
        keybinds: DEFAULT_KEYBINDS,
      }),
    );
    const hydratedLegacy = loadUserSettings(storage);
    expect(hydratedLegacy.sfxVolume).toBe(0.8);
    expect(hydratedLegacy.bgmVolume).toBe(0.45);
    expect(hydratedLegacy.bgmMuted).toBe(false);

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

  it('hydrates legacy v1 MetaProfile without Codex/History fields and round-trips discoveries + 10-run cap', () => {
    const storage = createMemoryStorage();
    // Simulate a legacy v1 save missing new Bundle 3 arrays
    const legacyRaw = {
      version: 1,
      ascensionKeys: 3,
      unlockedBiomeIds: ['twilight_road', 'ashen_wastes'],
      highestAscensionByBiome: { twilight_road: 0, ashen_wastes: -1, iron_citadel: -1 },
      campUpgrades: { starting_scrap: 1, extra_loot_choice: 0, companion_capacity: 0, forge_discount: 0 },
      hasSeenTutorial: true,
      lifetimeStats: {
        runsCompleted: 1,
        totalKills: 30,
        perfectParries: 10,
        perfectDodges: 8,
        legendariesForged: 0,
        highestEndlessWave: 0,
      },
      dailyHistory: {},
    };
    storage.setItem(META_STORAGE_KEY, JSON.stringify(legacyRaw));
    const hydrated = loadMetaProfile(storage);
    expect(hydrated.ascensionKeys).toBe(3);
    // Legacy save with ashen_wastes automatically unlocks preceding blighted_mire in 5-biome sequence
    expect(hydrated.unlockedBiomeIds).toEqual(['twilight_road', 'blighted_mire', 'ashen_wastes']);
    expect(hydrated.unlockedClassIds).toContain('runesmith'); // twilight_road cleared -> auto-unlocked!
    expect(hydrated.discoveredItemIds).toEqual([]);
    expect(hydrated.discoveredEnemyIds).toEqual([]);
    expect(hydrated.runHistory).toEqual([]);

    // Round-trip discoveries & capped run history
    let enriched = recordDiscoveredItems(hydrated, ['iron_sword', 'storm_sigil']);
    enriched = recordDiscoveredEnemy(enriched, 'iron_warlord');
    enriched = recordRunHistoryEntry(enriched, {
      id: 'hist_1',
      dateIso: '2026-12-25T10:00:00.000Z',
      mode: 'endless',
      biomeId: 'twilight_road',
      classId: 'skirmisher',
      ascensionLevel: 1,
      waveReached: 10,
      victory: false,
      perfectParries: 15,
      perfectDodges: 14,
      highestRarity: 'legendary',
    });
    expect(saveMetaProfile(enriched, storage)).toBe(true);
    const reloaded = loadMetaProfile(storage);
    expect(reloaded.discoveredItemIds).toEqual(['iron_sword', 'storm_sigil']);
    expect(reloaded.discoveredEnemyIds).toEqual(['iron_warlord']);
    expect(reloaded.runHistory).toHaveLength(1);
    expect(reloaded.runHistory[0].mode).toBe('endless');
  });
});
