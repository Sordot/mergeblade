import { BIOMES_BY_ID, getBiomeWaveEnemies } from '../../data/biomes';
import {
  applyDailyMutatorToEnemies,
  applyRoadChoiceToCombatState,
  applyRoadChoiceToEnemies,
  clearPlayerHeldInputs,
  createCombatState,
  createStandardRoadChoice,
  forceWaveOutro,
  generateRoadChoices,
  generateWaveRewards,
  getAscensionModifiers,
  getCampBonuses,
  pressPlayerDefend,
  recordDailyHistoryEntry,
  recordDiscoveredEnemy,
  recordDiscoveredItems,
  recordRunHistoryEntry,
  recordRunVictory,
  releasePlayerDefend,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  startNextWave as createNextWaveCombatState,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  type CombatEvent,
  type Rotation,
} from '../../engine';
import {
  RUN_SNAPSHOT_VERSION,
  clearSavedRun,
  saveActiveRun,
  saveMetaProfile,
  type SavedRunSnapshot,
} from '../persistence';
import {
  applyFeatCheck,
  emitCombatEvents,
  maxRarity,
  resolveRunRng,
  type CombatSliceActions,
  type RunStats,
  type StoreGet,
  type StoreSet,
} from './types';

function accumulateCombatEvents(stats: RunStats, events: readonly CombatEvent[]): RunStats {
  if (events.length === 0) return stats;
  let next: RunStats | null = null;
  for (const event of events) {
    if (event.type === 'player_blocked' && event.perfect) {
      next = next ?? { ...stats };
      next.perfectParries += 1;
    } else if (event.type === 'player_dodged' && event.perfect) {
      next = next ?? { ...stats };
      next.perfectDodges += 1;
    } else if (event.type === 'guard_crushed') {
      next = next ?? { ...stats };
      next.guardCrushes += 1;
    } else if (event.type === 'enemy_defeated') {
      next = next ?? { ...stats };
      next.enemiesDefeated += 1;
    }
  }
  return next ?? stats;
}

export function createCombatSlice(set: StoreSet, get: StoreGet): CombatSliceActions {
  return {
    stepCombat: (dt, rng) => {
      const state = get();
      const canStepStatus =
        state.combat.status === 'fighting' || state.combat.status === 'wave_outro';
      if (state.isCombatPaused || !canStepStatus) {
        return [];
      }

      const combatRng = resolveRunRng(state, 'combat', rng);
      const prevStatus = state.combat.status;
      const res = tickCombat(state.combat, dt, combatRng);
      const updatedStats = accumulateCombatEvents(state.runStats, res.events);

      if (
        prevStatus !== 'run_victory' &&
        res.state.status === 'run_victory' &&
        state.rewardedWaveNumber !== res.state.waveNumber
      ) {
        const rewardRng = resolveRunRng(state, 'rewards', rng);
        const campBonuses = getCampBonuses(state.meta);
        const ascMods = getAscensionModifiers(state.ascensionLevel);
        const bossReward = generateWaveRewards(res.state.waveNumber, rewardRng, {
          idPrefix: `boss_w${res.state.waveNumber}_r${state.nextIdSeq}`,
          bonusItemCount: campBonuses.extraLootChoice,
          bonusRelicCount: state.dailyConfig?.mutator.bonusRelicsPerWave ?? 0,
          guaranteedMinRarity: state.ascensionLevel > 0 ? 'epic' : 'rare',
          rarityBoost: ascMods.rarityBoost,
          lootBias: BIOMES_BY_ID[state.biomeId]?.lootBias,
        });
        const nextTray = [...state.lootTray, ...bossReward.items];
        const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
        let bestRarity = updatedStats.highestRarity;
        for (const item of bossReward.items) {
          nextTrayRotations[item.instanceId] = 0;
          bestRarity = maxRarity(bestRarity, item.rarity);
        }

        const finalRunStats: RunStats = {
          ...updatedStats,
          wavesCleared: updatedStats.wavesCleared + 1,
          highestRarity: bestRarity,
          ascensionKeysEarned: updatedStats.ascensionKeysEarned + 1,
        };
        let nextMeta = recordRunVictory(
          state.meta,
          state.biomeId,
          state.ascensionLevel,
          finalRunStats,
          state.selectedClassId,
        );
        nextMeta = recordDiscoveredItems(
          nextMeta,
          bossReward.items.map((item) => item.definitionId),
        );
        nextMeta = recordRunHistoryEntry(nextMeta, {
          id: `run_${Date.now()}_w${res.state.waveNumber}`,
          dateIso: new Date().toISOString(),
          mode: state.isDailyRun ? 'daily' : state.isEndlessMode ? 'endless' : 'standard',
          biomeId: state.biomeId,
          classId: state.selectedClassId,
          ascensionLevel: state.ascensionLevel,
          waveReached: res.state.waveNumber,
          victory: true,
          perfectParries: finalRunStats.perfectParries,
          perfectDodges: finalRunStats.perfectDodges,
          highestRarity: finalRunStats.highestRarity,
        });
        if (state.isDailyRun && state.dailyConfig) {
          nextMeta = recordDailyHistoryEntry(nextMeta, {
            dateKey: state.dailyConfig.dateKey,
            biomeId: state.dailyConfig.biomeId,
            ascensionLevel: state.dailyConfig.ascensionLevel,
            mutatorId: state.dailyConfig.mutator.id,
            cleared: true,
            wavesCleared: finalRunStats.wavesCleared,
            perfectParries: finalRunStats.perfectParries,
            perfectDodges: finalRunStats.perfectDodges,
            highestRarity: finalRunStats.highestRarity,
          });
        }
        const victoryFeatCheck = applyFeatCheck(nextMeta, {
          biomeId: state.biomeId,
          ascensionLevel: state.ascensionLevel,
          victory: true,
          waveReached: res.state.waveNumber,
          runStats: finalRunStats,
          activeSynergyCount: state.loadout.activeSynergies.length,
        });
        nextMeta = victoryFeatCheck.meta;
        saveMetaProfile(nextMeta);
        clearSavedRun();

        set({
          meta: nextMeta,
          savedRun: null,
          showRunSummary: true,
          combat: res.state,
          lootTray: nextTray,
          trayRotations: nextTrayRotations,
          lastWaveReward: bossReward,
          pendingChestReveal: null,
          rewardedWaveNumber: res.state.waveNumber,
          pendingCompanionBoxes: state.pendingCompanionBoxes + bossReward.companionBoxCount,
          runStats: finalRunStats,
          isBagOpen: false,
          isRoadForkOpen: false,
          isCombatPaused: true,
          nextIdSeq: state.nextIdSeq + bossReward.items.length,
          toastMessage:
            victoryFeatCheck.featToast ??
            `Boss Defeated! +1 Ascension Key & ${bossReward.items.length} Boss Drops!`,
        });
      } else if (
        prevStatus !== 'wave_clear' &&
        res.state.status === 'wave_clear' &&
        state.rewardedWaveNumber !== res.state.waveNumber
      ) {
        const rewardRng = resolveRunRng(state, 'rewards', rng);
        const roadRng = resolveRunRng(state, 'roads', rng);
        const campBonuses = getCampBonuses(state.meta);
        const ascMods = getAscensionModifiers(state.ascensionLevel);
        const activeRoad = state.activeWaveRoadChoice;
        const isEvenWave = res.state.waveNumber % 2 === 0;
        const isEndlessBossClear = res.state.waveNumber >= 10 && res.state.waveNumber % 5 === 0;
        const roadBonusItems = activeRoad?.bonusClearItems ?? 0;
        const roadBonusScrap = (activeRoad?.bonusClearScrap ?? 0) + (isEndlessBossClear ? 40 : 0);
        const rewardBundle = generateWaveRewards(res.state.waveNumber, rewardRng, {
          idPrefix: `w${res.state.waveNumber}_r${state.nextIdSeq}`,
          bonusItemCount:
            (isEvenWave ? campBonuses.extraLootChoice : 0) +
            roadBonusItems +
            (isEndlessBossClear ? 1 : 0),
          bonusRelicCount: state.dailyConfig?.mutator.bonusRelicsPerWave ?? 0,
          guaranteedMinRarity: isEndlessBossClear
            ? 'epic'
            : activeRoad?.bonusClearMinRarity,
          rarityBoost: ascMods.rarityBoost,
          lootBias: BIOMES_BY_ID[state.biomeId]?.lootBias,
        });
        const nextTray = [...state.lootTray, ...rewardBundle.items];
        const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
        let bestRarity = updatedStats.highestRarity;
        for (const item of rewardBundle.items) {
          nextTrayRotations[item.instanceId] = 0;
          bestRarity = maxRarity(bestRarity, item.rarity);
        }

        const boxSuffix =
          rewardBundle.companionBoxCount > 0
            ? ` + ${rewardBundle.companionBoxCount} Companion Box!`
            : '';
        const scrapSuffix = roadBonusScrap > 0 ? ` +${roadBonusScrap} Scrap` : '';

        const nextRunStats: RunStats = {
          ...updatedStats,
          wavesCleared: updatedStats.wavesCleared + 1,
          highestRarity: bestRarity,
        };
        const nextPendingBoxes = state.pendingCompanionBoxes + rewardBundle.companionBoxCount;
        const nextSeq = state.nextIdSeq + rewardBundle.items.length;
        const nextScrap = state.scrap + roadBonusScrap;
        const nextRoadChoices = generateRoadChoices(
          res.state.waveNumber + 1,
          state.biomeId,
          roadRng,
        );

        let nextMeta = recordDiscoveredItems(
          state.meta,
          rewardBundle.items.map((item) => item.definitionId),
        );
        if (
          res.state.waveNumber >= 6 &&
          res.state.waveNumber > nextMeta.lifetimeStats.highestEndlessWave
        ) {
          nextMeta = {
            ...nextMeta,
            lifetimeStats: {
              ...nextMeta.lifetimeStats,
              highestEndlessWave: res.state.waveNumber,
            },
          };
        }
        const waveFeatCheck = applyFeatCheck(nextMeta, {
          biomeId: state.biomeId,
          ascensionLevel: state.ascensionLevel,
          waveReached: res.state.waveNumber,
          runStats: nextRunStats,
          activeSynergyCount: state.loadout.activeSynergies.length,
        });
        nextMeta = waveFeatCheck.meta;
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }

        const snapshot: SavedRunSnapshot = {
          version: RUN_SNAPSHOT_VERSION,
          biomeId: state.biomeId,
          selectedClassId: state.selectedClassId,
          ascensionLevel: state.ascensionLevel,
          waveNumber: res.state.waveNumber,
          grid: state.grid,
          lootTray: nextTray,
          trayRotations: nextTrayRotations,
          companions: state.companions,
          scrap: nextScrap,
          pendingCompanionBoxes: nextPendingBoxes,
          roadChoices: nextRoadChoices,
          selectedRoadChoice: null,
          roadChoiceLocked: false,
          tinkerDiscountActive: false,
          dailyConfig: state.dailyConfig,
          isEndlessMode: state.isEndlessMode || res.state.waveNumber >= 6,
          runStats: nextRunStats,
          nextIdSeq: nextSeq,
          savedAtIso: new Date().toISOString(),
        };
        saveActiveRun(snapshot);

        set({
          meta: nextMeta,
          savedRun: snapshot,
          combat: res.state,
          lootTray: nextTray,
          trayRotations: nextTrayRotations,
          scrap: nextScrap,
          lastWaveReward: rewardBundle,
          pendingChestReveal: rewardBundle,
          rewardedWaveNumber: res.state.waveNumber,
          pendingCompanionBoxes: nextPendingBoxes,
          roadChoices: nextRoadChoices,
          selectedRoadChoice: null,
          activeWaveRoadChoice: null,
          roadChoiceLocked: false,
          tinkerDiscountActive: false,
          runStats: nextRunStats,
          isBagOpen: true,
          isRoadForkOpen: false,
          isCombatPaused: true,
          nextIdSeq: nextSeq,
          toastMessage:
            waveFeatCheck.featToast ??
            `Wave ${res.state.waveNumber} Cleared! +${rewardBundle.items.length} Items Dropped${scrapSuffix}${boxSuffix}`,
        });
      } else {
        let nextMeta = state.meta;
        if (res.state.enemy?.definitionId) {
          nextMeta = recordDiscoveredEnemy(nextMeta, res.state.enemy.definitionId);
          if (nextMeta !== state.meta) {
            saveMetaProfile(nextMeta);
          }
        }
        set({
          ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
          combat: res.state,
          runStats: updatedStats,
        });
      }

      emitCombatEvents(res.events);
      return res.events;
    },

    combatAttack: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const res = triggerPlayerAttack(state.combat, resolveRunRng(state, 'combat', rng));
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    pressDefend: () => {
      const state = get();
      if (state.isCombatPaused) return [];
      const res = pressPlayerDefend(state.combat);
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    releaseDefend: () => {
      const state = get();
      const res = releasePlayerDefend(state.combat);
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    setAttackHeld: (held, rng) => {
      const state = get();
      if (held && state.isCombatPaused) return [];
      const res = setPlayerAttackHeld(state.combat, held, resolveRunRng(state, 'combat', rng));
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    clearHeldCombatInputs: () => {
      const state = get();
      const cleared = clearPlayerHeldInputs(state.combat);
      if (cleared !== state.combat) {
        set({ combat: cleared });
      }
    },

    combatSpecial: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const res = triggerPlayerSpecial(state.combat, resolveRunRng(state, 'combat', rng));
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    combatUltimate: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const res = triggerPlayerUltimate(state.combat, resolveRunRng(state, 'combat', rng));
      if (res.state !== state.combat) {
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    restartWave: (waveNumber) => {
      const state = get();
      const targetWave = waveNumber ?? state.combat.waveNumber;
      const enemies = applyDailyMutatorToEnemies(
        getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
        state.dailyConfig?.mutator,
      );
      const nextCombat = createCombatState(state.loadout, state.companions, targetWave, enemies);
      let nextMeta = state.meta;
      if (nextCombat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }
      }

      set({
        ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
        combat: nextCombat,
        isBagOpen: false,
        isRoadForkOpen: false,
        isManualPaused: false,
        isCombatPaused: false,
        lastWaveReward: null,
        pendingChestReveal: null,
        rewardedWaveNumber: null,
        toastMessage: `Wave ${targetWave} started!`,
      });
    },

    startNextWave: () => {
      const state = get();
      const targetWave = state.combat.waveNumber + 1;
      const chosenRoad = state.selectedRoadChoice ?? createStandardRoadChoice(targetWave);
      const baseEnemies = applyDailyMutatorToEnemies(
        getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
        state.dailyConfig?.mutator,
      );
      const roadScaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
      const rawNextCombat = createNextWaveCombatState(
        state.combat,
        state.loadout,
        state.companions,
        roadScaledEnemies,
      );
      const nextCombat = applyRoadChoiceToCombatState(rawNextCombat, chosenRoad);

      const isNextBoss = targetWave % 5 === 0;
      const roadLabel = isNextBoss
        ? `BOSS FIGHT — Wave ${targetWave}!`
        : chosenRoad.kind === 'elite_ambush'
          ? `Wave ${targetWave} — Elite Ambush!`
          : chosenRoad.kind === 'blood_shrine'
            ? `Wave ${targetWave} — Blood Pact (75% HP)!`
            : `Advancing to Wave ${targetWave}!`;

      let nextMeta = state.meta;
      if (nextCombat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }
      }

      set({
        ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
        combat: nextCombat,
        isBagOpen: false,
        isRoadForkOpen: false,
        isManualPaused: false,
        isCombatPaused: false,
        lastWaveReward: null,
        pendingChestReveal: null,
        rewardedWaveNumber: null,
        roadChoices: [],
        selectedRoadChoice: null,
        activeWaveRoadChoice: isNextBoss ? null : chosenRoad,
        roadChoiceLocked: false,
        tinkerDiscountActive: false,
        toastMessage: roadLabel,
      });
    },

    nextWave: () => {
      get().startNextWave();
    },

    instantClearWave: () => {
      const state = get();
      if (state.combat.status !== 'fighting') {
        return [];
      }

      const res = forceWaveOutro(state.combat);
      set({
        combat: res.state,
        isBagOpen: false,
        isManualPaused: false,
        isCombatPaused: false,
      });
      emitCombatEvents(res.events);
      return res.events;
    },

    spawnTestEnemy: () => {
      const state = get();
      const nextCombat = spawnCombatEnemy(state.combat, undefined, 0.35);
      let nextMeta = state.meta;
      if (nextCombat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }
      }

      set({
        ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
        combat: nextCombat,
        isBagOpen: false,
        isRoadForkOpen: false,
        isManualPaused: false,
        isCombatPaused: false,
        toastMessage: `Spawned ${nextCombat.enemy?.name ?? 'Enemy'}!`,
      });
    },
  };
}
