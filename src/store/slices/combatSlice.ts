import { BIOMES_BY_ID, getBiomeWaveEnemies } from '../../data/biomes';
import {
  ENDLESS_START_WAVE,
  MID_BOSS_WAVE,
  PERFECT_DEFEND_MAX_WINDOW_SEC,
  PERFECT_DEFEND_WINDOW_SEC,
  WAVES_PER_BIOME,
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
  type CombatState,
  type Rotation,
} from '../../engine';
import {
  CONTINUOUS_COMBAT_COMMIT_INTERVAL_SEC,
  getLiveCombatState,
  getLiveRunStats,
  getUncommittedSimSec,
  setLiveCombatState,
} from '../liveCombat';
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
    } else if (event.type === 'enemy_defeated') {
      next = next ?? { ...stats };
      next.enemiesDefeated += 1;
    }
  }
  return next ?? stats;
}

function isTelegraphSweetSpot(combat: CombatState): boolean {
  const enemy = combat.enemy;
  if (!enemy || enemy.phase !== 'telegraph' || enemy.feintRemainingSec > 0) {
    return false;
  }
  const remaining = Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec);
  const perfectWindow = Math.min(
    PERFECT_DEFEND_MAX_WINDOW_SEC,
    PERFECT_DEFEND_WINDOW_SEC +
      combat.loadout.blockWindowBonusSec +
      combat.player.companionBlockWindowBonusSec,
  );
  return remaining <= perfectWindow;
}

function hasDiscreteHudChange(prev: CombatState, next: CombatState): boolean {
  if (
    prev.status !== next.status ||
    prev.isOvertime !== next.isOvertime ||
    prev.waveNumber !== next.waveNumber ||
    prev.enemiesDefeated !== next.enemiesDefeated
  ) {
    return true;
  }

  const prevP = prev.player;
  const nextP = next.player;
  if (
    prevP.hp !== nextP.hp ||
    prevP.maxHp !== nextP.maxHp ||
    prevP.shield !== nextP.shield ||
    prevP.defendHeld !== nextP.defendHeld ||
    prevP.attackHeld !== nextP.attackHeld ||
    prevP.defenseStreak !== nextP.defenseStreak ||
    prevP.companionBlockWindowBonusSec !== nextP.companionBlockWindowBonusSec ||
    (prevP.defendCooldownRemainingSec > 0) !== (nextP.defendCooldownRemainingSec > 0) ||
    (prevP.punishWindowRemainingSec > 0) !== (nextP.punishWindowRemainingSec > 0) ||
    (prevP.specialCharge >= 100) !== (nextP.specialCharge >= 100) ||
    (prevP.ultimateCharge >= 100) !== (nextP.ultimateCharge >= 100)
  ) {
    return true;
  }

  const prevComps = prev.companions.companions;
  const nextComps = next.companions.companions;
  if (prevComps.length !== nextComps.length) return true;
  for (let i = 0; i < prevComps.length; i++) {
    if (
      prevComps[i].triggerCount !== nextComps[i].triggerCount ||
      (prevComps[i].cooldownRemainingSec <= 0) !== (nextComps[i].cooldownRemainingSec <= 0)
    ) {
      return true;
    }
  }

  const prevE = prev.enemy;
  const nextE = next.enemy;
  if (prevE === null && nextE === null) return false;
  if (prevE === null || nextE === null) return true;
  if (
    prevE.instanceId !== nextE.instanceId ||
    prevE.hp !== nextE.hp ||
    prevE.armorIntact !== nextE.armorIntact ||
    prevE.isEnraged !== nextE.isEnraged ||
    (prevE.phase === 'telegraph') !== (nextE.phase === 'telegraph') ||
    (prevE.feintRemainingSec > 0) !== (nextE.feintRemainingSec > 0) ||
    isTelegraphSweetSpot(prev) !== isTelegraphSweetSpot(next) ||
    prevE.activeMove?.id !== nextE.activeMove?.id ||
    (prevE.counterStanceRemainingSec > 0) !== (nextE.counterStanceRemainingSec > 0) ||
    (prevE.stunRemainingSec > 0) !== (nextE.stunRemainingSec > 0) ||
    (prevE.sunderRemainingSec > 0) !== (nextE.sunderRemainingSec > 0)
  ) {
    return true;
  }

  return false;
}

export function createCombatSlice(set: StoreSet, get: StoreGet): CombatSliceActions {
  return {
    stepCombat: (dt, rng) => {
      const state = get();
      const liveCombat = getLiveCombatState(state.combat);
      const canStepStatus =
        liveCombat.status === 'fighting' || liveCombat.status === 'wave_outro';
      if (state.isCombatPaused || !canStepStatus) {
        return [];
      }

      const combatRng = resolveRunRng(state, 'combat', rng);
      const prevStatus = liveCombat.status;
      const res = tickCombat(liveCombat, dt, combatRng);
      const liveStats = getLiveRunStats(state.runStats);
      const updatedStats = accumulateCombatEvents(liveStats, res.events);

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
          grid: state.grid,
          lootTray: state.lootTray,
          wavesWithoutMergeTwin: state.wavesWithoutMergeTwin,
        });
        const nextWavesWithoutMergeTwin = bossReward.hadMergeTwin
          ? 0
          : state.wavesWithoutMergeTwin + 1;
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

        const bossScrapGain = Math.round(bossReward.scrapReward * ascMods.scrapRewardMultiplier);

        setLiveCombatState(res.state, true, 0, finalRunStats);
        set({
          meta: nextMeta,
          savedRun: null,
          showRunSummary: true,
          combat: res.state,
          lootTray: nextTray,
          trayRotations: nextTrayRotations,
          scrap: state.scrap + bossScrapGain,
          lastWaveReward: bossReward,
          pendingChestReveal: null,
          rewardedWaveNumber: res.state.waveNumber,
          pendingCompanionBoxes: state.pendingCompanionBoxes + bossReward.companionBoxCount,
          wavesWithoutMergeTwin: nextWavesWithoutMergeTwin,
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
        const isMidBossClear = res.state.waveNumber === MID_BOSS_WAVE;
        const isEndlessBossClear =
          res.state.waveNumber > WAVES_PER_BIOME && res.state.waveNumber % 5 === 0;
        const roadBonusItems = activeRoad?.bonusClearItems ?? 0;
        const rewardBundle = generateWaveRewards(res.state.waveNumber, rewardRng, {
          idPrefix: `w${res.state.waveNumber}_r${state.nextIdSeq}`,
          bonusItemCount:
            (isEvenWave ? campBonuses.extraLootChoice : 0) +
            roadBonusItems,
          bonusRelicCount: state.dailyConfig?.mutator.bonusRelicsPerWave ?? 0,
          guaranteedMinRarity: isEndlessBossClear
            ? 'epic'
            : activeRoad?.bonusClearMinRarity,
          rarityBoost: ascMods.rarityBoost,
          lootBias: BIOMES_BY_ID[state.biomeId]?.lootBias,
          grid: state.grid,
          lootTray: state.lootTray,
          wavesWithoutMergeTwin: state.wavesWithoutMergeTwin,
        });
        const nextWavesWithoutMergeTwin = rewardBundle.hadMergeTwin
          ? 0
          : state.wavesWithoutMergeTwin + 1;
        const waveScrapGain = Math.round(rewardBundle.scrapReward * ascMods.scrapRewardMultiplier);
        const roadBonusScrap = (activeRoad?.bonusClearScrap ?? 0) + (isEndlessBossClear ? 40 : 0);
        const totalScrapGain = waveScrapGain + roadBonusScrap;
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
        const scrapSuffix = totalScrapGain > 0 ? ` +${totalScrapGain} Scrap` : '';

        const nextRunStats: RunStats = {
          ...updatedStats,
          wavesCleared: updatedStats.wavesCleared + 1,
          highestRarity: bestRarity,
        };
        const nextPendingBoxes = state.pendingCompanionBoxes + rewardBundle.companionBoxCount;
        const nextSeq = state.nextIdSeq + rewardBundle.items.length;
        const nextScrap = state.scrap + totalScrapGain;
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
          res.state.waveNumber >= ENDLESS_START_WAVE &&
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
          wavesWithoutMergeTwin: nextWavesWithoutMergeTwin,
          roadChoices: nextRoadChoices,
          selectedRoadChoice: null,
          roadChoiceLocked: false,
          tinkerDiscountActive: false,
          dailyConfig: state.dailyConfig,
          isEndlessMode: state.isEndlessMode || res.state.waveNumber >= ENDLESS_START_WAVE,
          runStats: nextRunStats,
          nextIdSeq: nextSeq,
          savedAtIso: new Date().toISOString(),
        };
        saveActiveRun(snapshot);

        setLiveCombatState(res.state, true, 0, nextRunStats);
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
          wavesWithoutMergeTwin: nextWavesWithoutMergeTwin,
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
            `${isMidBossClear ? 'Mid-Boss Champion Defeated!' : `Wave ${res.state.waveNumber} Cleared!`} +${rewardBundle.items.length} Items${scrapSuffix}${boxSuffix}`,
        });
      } else {
        let nextMeta = state.meta;
        if (res.state.enemy?.definitionId) {
          nextMeta = recordDiscoveredEnemy(nextMeta, res.state.enemy.definitionId);
          if (nextMeta !== state.meta) {
            saveMetaProfile(nextMeta);
          }
        }

        const pendingSimSec = getUncommittedSimSec() + dt;
        const shouldCommitToReact =
          nextMeta !== state.meta ||
          pendingSimSec >= CONTINUOUS_COMBAT_COMMIT_INTERVAL_SEC - 1e-6 ||
          hasDiscreteHudChange(state.combat, res.state);

        if (shouldCommitToReact) {
          setLiveCombatState(res.state, true, 0, updatedStats);
          set({
            ...(nextMeta !== state.meta ? { meta: nextMeta } : {}),
            combat: res.state,
            runStats: updatedStats,
          });
        } else {
          setLiveCombatState(res.state, false, dt, updatedStats);
        }
      }

      emitCombatEvents(res.events);
      return res.events;
    },

    combatAttack: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const liveCombat = getLiveCombatState(state.combat);
      const res = triggerPlayerAttack(liveCombat, resolveRunRng(state, 'combat', rng));
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    pressDefend: () => {
      const state = get();
      if (state.isCombatPaused) return [];
      const liveCombat = getLiveCombatState(state.combat);
      const res = pressPlayerDefend(liveCombat);
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    releaseDefend: () => {
      const state = get();
      const liveCombat = getLiveCombatState(state.combat);
      const res = releasePlayerDefend(liveCombat);
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    setAttackHeld: (held, rng) => {
      const state = get();
      if (held && state.isCombatPaused) return [];
      const liveCombat = getLiveCombatState(state.combat);
      const res = setPlayerAttackHeld(liveCombat, held, resolveRunRng(state, 'combat', rng));
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    clearHeldCombatInputs: () => {
      const state = get();
      const liveCombat = getLiveCombatState(state.combat);
      const cleared = clearPlayerHeldInputs(liveCombat);
      if (cleared !== liveCombat) {
        setLiveCombatState(cleared, true);
        set({ combat: cleared });
      }
    },

    combatSpecial: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const liveCombat = getLiveCombatState(state.combat);
      const res = triggerPlayerSpecial(liveCombat, resolveRunRng(state, 'combat', rng));
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    combatUltimate: (rng) => {
      const state = get();
      if (state.isCombatPaused) return [];
      const liveCombat = getLiveCombatState(state.combat);
      const res = triggerPlayerUltimate(liveCombat, resolveRunRng(state, 'combat', rng));
      if (res.state !== liveCombat) {
        setLiveCombatState(res.state, true);
        set({ combat: res.state });
      }
      emitCombatEvents(res.events);
      return res.events;
    },

    restartWave: (waveNumber) => {
      const state = get();
      const liveCombat = getLiveCombatState(state.combat);
      const targetWave = waveNumber ?? liveCombat.waveNumber;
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

      setLiveCombatState(nextCombat, true);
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
      const liveCombat = getLiveCombatState(state.combat);
      const targetWave = liveCombat.waveNumber + 1;
      const chosenRoad = state.selectedRoadChoice ?? createStandardRoadChoice(targetWave);
      const baseEnemies = applyDailyMutatorToEnemies(
        getBiomeWaveEnemies(state.biomeId, targetWave, state.ascensionLevel),
        state.dailyConfig?.mutator,
      );
      const roadScaledEnemies = applyRoadChoiceToEnemies(baseEnemies, chosenRoad);
      const rawNextCombat = createNextWaveCombatState(
        liveCombat,
        state.loadout,
        state.companions,
        roadScaledEnemies,
      );
      const nextCombat = applyRoadChoiceToCombatState(rawNextCombat, chosenRoad);

      const isNextMidBoss = targetWave === MID_BOSS_WAVE;
      const isNextBoss = targetWave >= WAVES_PER_BIOME && targetWave % 5 === 0;
      const isNextMilestone = isNextMidBoss || isNextBoss;
      const roadLabel = isNextBoss
        ? `BOSS FIGHT — Wave ${targetWave}!`
        : isNextMidBoss
          ? `CHAMPION DUEL — Wave ${targetWave}!`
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

      setLiveCombatState(nextCombat, true);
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
        activeWaveRoadChoice: isNextMilestone ? null : chosenRoad,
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
      const liveCombat = getLiveCombatState(state.combat);
      if (liveCombat.status !== 'fighting') {
        return [];
      }

      const res = forceWaveOutro(liveCombat);
      setLiveCombatState(res.state, true);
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
      const liveCombat = getLiveCombatState(state.combat);
      const nextCombat = spawnCombatEnemy(liveCombat, undefined, 0.35);
      let nextMeta = state.meta;
      if (nextCombat.enemy?.definitionId) {
        nextMeta = recordDiscoveredEnemy(nextMeta, nextCombat.enemy.definitionId);
        if (nextMeta !== state.meta) {
          saveMetaProfile(nextMeta);
        }
      }

      setLiveCombatState(nextCombat, true);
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
