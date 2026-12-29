import { vibrateDefendSuccess } from '../../audio/haptics';
import { sfx } from '../../audio/sfx';
import { BIOMES_BY_ID, getBiomeWaveEnemies } from '../../data/biomes';
import { DEFAULT_HERO_CLASS_ID, HERO_CLASSES_BY_ID } from '../../data/classes';
import {
  ENDLESS_START_WAVE,
  applyDailyMutatorToEnemies,
  applyDailyMutatorToLoadout,
  clearPlayerHeldInputs,
  computePlayerLoadout,
  createCombatState,
  createDefaultMetaProfile,
  formatDateKey,
  generateRoadChoices,
  getDailyChallengeConfig,
  isHeroClassUnlocked,
  purchaseCampUpgrade,
  recordDailyHistoryEntry,
  recordDiscoveredEnemy,
  recordDiscoveredItems,
  recordPartialRunStats,
  recordRunHistoryEntry,
  unlockHeroClassWithKey,
  type CombatState,
  type HeroClassId,
  type MetaProfile,
  type RunHistoryEntry,
} from '../../engine';
import {
  clearSavedRun,
  loadSavedRun,
  parseSaveExportBundle,
  saveMetaProfile,
  saveUserSettings,
} from '../persistence';
import {
  applyFeatCheck,
  applyRuntimeSettings,
  createInitialGameState,
  persistBetweenWavesIfClear,
  resetDailyRngStreams,
  resolveRunRng,
  type GameState,
  type MetaSliceActions,
  type StoreGet,
  type StoreSet,
} from './types';

export function createMetaSlice(set: StoreSet, get: StoreGet): MetaSliceActions {
  return {
    startBiomeRun: (biomeId, ascensionLevel = 0, classId) => {
      const state = get();
      const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
      const desiredClass = classId ?? state.selectedClassId;
      const activeClass: HeroClassId = isHeroClassUnlocked(state.meta, desiredClass)
        ? desiredClass
        : DEFAULT_HERO_CLASS_ID;
      const classDef = HERO_CLASSES_BY_ID[activeClass];
      resetDailyRngStreams();
      clearSavedRun();
      const fresh = createInitialGameState(biome.id, ascensionLevel, state.meta, null, activeClass);
      let nextMeta = recordDiscoveredItems(
        state.meta,
        Object.values(fresh.grid.items).map((item) => item.definitionId),
      );
      if (fresh.combat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, fresh.combat.enemy.definitionId);
      }
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }
      set({
        ...fresh,
        meta: nextMeta,
        screen: 'playing',
        showRunSummary: false,
        isSettingsOpen: false,
        settings: state.settings,
        devModeEnabled: state.devModeEnabled,
        savedRun: null,
        toastMessage: `${classDef.name} entered ${biome.name}${ascensionLevel > 0 ? ` (Ascension ${ascensionLevel})` : ''}!`,
      });
    },

    startDailyRun: (dateKey, classId) => {
      const state = get();
      const resolvedDateKey = dateKey ?? formatDateKey();
      const config = getDailyChallengeConfig(resolvedDateKey);
      const biome = BIOMES_BY_ID[config.biomeId] ?? BIOMES_BY_ID.twilight_road;
      const desiredClass = classId ?? state.selectedClassId;
      const activeClass: HeroClassId = isHeroClassUnlocked(state.meta, desiredClass)
        ? desiredClass
        : DEFAULT_HERO_CLASS_ID;
      resetDailyRngStreams();
      clearSavedRun();
      const fresh = createInitialGameState(
        config.biomeId,
        config.ascensionLevel,
        state.meta,
        config,
        activeClass,
      );
      let nextMeta = recordDiscoveredItems(
        state.meta,
        Object.values(fresh.grid.items).map((item) => item.definitionId),
      );
      if (fresh.combat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, fresh.combat.enemy.definitionId);
      }
      if (nextMeta !== state.meta) {
        saveMetaProfile(nextMeta);
      }
      set({
        ...fresh,
        meta: nextMeta,
        screen: 'playing',
        showRunSummary: false,
        isSettingsOpen: false,
        settings: state.settings,
        devModeEnabled: state.devModeEnabled,
        savedRun: null,
        toastMessage: `Daily Road ${config.dateKey}: ${biome.name} (A${config.ascensionLevel}) • ${config.mutator.name}!`,
      });
    },

    setSelectedClass: (classId) => {
      const state = get();
      if (!isHeroClassUnlocked(state.meta, classId)) {
        return false;
      }
      set({ selectedClassId: classId });
      return true;
    },

    unlockHeroClass: (classId) => {
      const state = get();
      const res = unlockHeroClassWithKey(state.meta, classId);
      if (!res.ok) {
        if (res.reason === 'insufficient_keys') {
          set({
            toastMessage: `Need ${res.cost} Ascension Key (or clear Twilight Road) to unlock Runesmith.`,
          });
        }
        return false;
      }
      saveMetaProfile(res.profile);
      set({
        meta: res.profile,
        selectedClassId: classId,
        toastMessage: `Unlocked ${HERO_CLASSES_BY_ID[classId].name}!`,
      });
      sfx.playMergeChime('epic');
      vibrateDefendSuccess();
      return true;
    },

    enterEndlessMode: () => {
      const state = get();
      if (state.combat.status !== 'run_victory') return;
      const roadRng = resolveRunRng(state, 'roads');
      const nextRoadChoices = generateRoadChoices(
        state.combat.waveNumber + 1,
        state.biomeId,
        roadRng,
      );
      const endlessBetweenWaves: CombatState = {
        ...state.combat,
        status: 'wave_clear',
      };
      const nextStatePartial: Partial<GameState> = {
        isEndlessMode: true,
        showRunSummary: false,
        combat: endlessBetweenWaves,
        roadChoices: nextRoadChoices,
        selectedRoadChoice: null,
        roadChoiceLocked: false,
        tinkerDiscountActive: false,
        isBagOpen: true,
        isRoadForkOpen: false,
        isCombatPaused: true,
        toastMessage: `Entered Endless Road! Organize your Boss loot before Wave ${ENDLESS_START_WAVE}.`,
      };
      set(nextStatePartial);
      persistBetweenWavesIfClear(get, set);
    },

    resumeSavedRun: () => {
      const state = get();
      const snapshot = state.savedRun ?? loadSavedRun();
      if (!snapshot) return false;

      const resumedDailyConfig = snapshot.dailyConfig ?? null;
      const resumedClassId: HeroClassId = snapshot.selectedClassId ?? DEFAULT_HERO_CLASS_ID;
      const loadout = applyDailyMutatorToLoadout(
        computePlayerLoadout(snapshot.grid, resumedClassId),
        resumedDailyConfig?.mutator,
      );
      const waveEnemies = applyDailyMutatorToEnemies(
        getBiomeWaveEnemies(snapshot.biomeId, snapshot.waveNumber, snapshot.ascensionLevel),
        resumedDailyConfig?.mutator,
      );
      const baseCombat = createCombatState(
        loadout,
        snapshot.companions,
        snapshot.waveNumber,
        waveEnemies,
      );
      const betweenWavesCombat: CombatState = {
        ...baseCombat,
        status: 'wave_clear',
        enemy: null,
        waveElapsedSec: baseCombat.waveDurationSec,
        enemiesDefeated: snapshot.runStats.enemiesDefeated,
      };

      const biome = BIOMES_BY_ID[snapshot.biomeId] ?? BIOMES_BY_ID.twilight_road;
      resetDailyRngStreams();
      set({
        screen: 'playing',
        showRunSummary: false,
        biomeId: snapshot.biomeId,
        selectedClassId: resumedClassId,
        ascensionLevel: snapshot.ascensionLevel,
        isDailyRun: resumedDailyConfig !== null,
        isEndlessMode:
          Boolean(snapshot.isEndlessMode) || snapshot.waveNumber >= ENDLESS_START_WAVE,
        dailyConfig: resumedDailyConfig,
        runStats: snapshot.runStats,
        grid: snapshot.grid,
        loadout,
        combat: betweenWavesCombat,
        lootTray: snapshot.lootTray,
        trayRotations: snapshot.trayRotations,
        companions: snapshot.companions,
        scrap: snapshot.scrap,
        pendingCompanionBoxes: snapshot.pendingCompanionBoxes,
        wavesWithoutMergeTwin: snapshot.wavesWithoutMergeTwin ?? 0,
        roadChoices: snapshot.roadChoices ?? [],
        selectedRoadChoice: snapshot.selectedRoadChoice ?? null,
        activeWaveRoadChoice: null,
        roadChoiceLocked: Boolean(snapshot.roadChoiceLocked),
        tinkerDiscountActive: Boolean(snapshot.tinkerDiscountActive),
        rewardedWaveNumber: snapshot.waveNumber,
        lastWaveReward: null,
        pendingChestReveal: null,
        selectedItem: null,
        isBagOpen: true,
        isRoadForkOpen: false,
        isManualPaused: false,
        isCombatPaused: true,
        nextIdSeq: snapshot.nextIdSeq,
        savedRun: snapshot,
        toastMessage: `Resumed ${biome.name} (Wave ${snapshot.waveNumber} cleared)!`,
      });
      return true;
    },

    buyCampUpgrade: (upgradeId) => {
      const state = get();
      const res = purchaseCampUpgrade(state.meta, upgradeId);
      if (!res.ok) {
        set({
          toastMessage:
            res.reason === 'max_level'
              ? 'Camp upgrade is already at max level.'
              : `Need ${res.cost} Ascension Key${res.cost === 1 ? '' : 's'} for this upgrade.`,
        });
        return false;
      }

      saveMetaProfile(res.profile);
      set({
        meta: res.profile,
        toastMessage: `Upgraded Camp (${upgradeId.replace(/_/g, ' ')}) to Lv.${res.newLevel}!`,
      });
      sfx.playMergeChime('epic');
      vibrateDefendSuccess();
      return true;
    },

    abandonRun: () => {
      const state = get();
      const nextMeta = recordPartialRunStats(state.meta, state.runStats);
      saveMetaProfile(nextMeta);
      clearSavedRun();
      set({
        meta: nextMeta,
        savedRun: null,
        isBagOpen: false,
        isRoadForkOpen: false,
        isCombatPaused: true,
      });
    },

    endRunToSummary: () => {
      const state = get();
      let nextMeta = recordPartialRunStats(state.meta, state.runStats, state.combat.waveNumber);
      const historyEntry: RunHistoryEntry = {
        id: `run_${Date.now()}_${state.combat.waveNumber}`,
        dateIso: new Date().toISOString(),
        mode: state.isDailyRun ? 'daily' : state.isEndlessMode ? 'endless' : 'standard',
        biomeId: state.biomeId,
        classId: state.selectedClassId,
        ascensionLevel: state.ascensionLevel,
        waveReached: state.combat.waveNumber,
        victory: false,
        perfectParries: state.runStats.perfectParries,
        perfectDodges: state.runStats.perfectDodges,
        highestRarity: state.runStats.highestRarity,
      };
      nextMeta = recordRunHistoryEntry(nextMeta, historyEntry);
      if (state.isDailyRun && state.dailyConfig) {
        nextMeta = recordDailyHistoryEntry(nextMeta, {
          dateKey: state.dailyConfig.dateKey,
          biomeId: state.dailyConfig.biomeId,
          ascensionLevel: state.dailyConfig.ascensionLevel,
          mutatorId: state.dailyConfig.mutator.id,
          cleared: false,
          wavesCleared: state.runStats.wavesCleared,
          perfectParries: state.runStats.perfectParries,
          perfectDodges: state.runStats.perfectDodges,
          highestRarity: state.runStats.highestRarity,
        });
      }
      const featRes = applyFeatCheck(nextMeta, {
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        victory: false,
        waveReached: state.combat.waveNumber,
        runStats: state.runStats,
        activeSynergyCount: state.loadout.activeSynergies.length,
      });
      nextMeta = featRes.meta;
      saveMetaProfile(nextMeta);
      clearSavedRun();
      set({
        meta: nextMeta,
        savedRun: null,
        showRunSummary: true,
        isBagOpen: false,
        isRoadForkOpen: false,
        isCombatPaused: true,
        combat: clearPlayerHeldInputs(state.combat),
        ...(featRes.featToast ? { toastMessage: featRes.featToast } : {}),
      });
    },

    importSaveData: (jsonText) => {
      const parsed = parseSaveExportBundle(jsonText);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      saveMetaProfile(parsed.meta);
      saveUserSettings(parsed.settings);
      applyRuntimeSettings(parsed.settings);
      set({
        meta: parsed.meta,
        settings: parsed.settings,
        toastMessage: 'Save data imported successfully!',
      });
      return { ok: true };
    },

    resetAllProgress: () => {
      const state = get();
      const freshMeta = createDefaultMetaProfile();
      saveMetaProfile(freshMeta);
      clearSavedRun();
      resetDailyRngStreams();
      const fresh = createInitialGameState('twilight_road', 0, freshMeta, null);
      set({
        ...fresh,
        screen: 'title',
        isSettingsOpen: false,
        settings: state.settings,
        devModeEnabled: state.devModeEnabled,
        savedRun: null,
        toastMessage: 'All progress has been reset.',
      });
    },

    markTutorialSeen: () => {
      const state = get();
      if (state.meta.hasSeenTutorial) return;
      const nextMeta: MetaProfile = { ...state.meta, hasSeenTutorial: true };
      saveMetaProfile(nextMeta);
      set({ meta: nextMeta });
    },

    resetStore: () => set(createInitialGameState()),
  };
}
