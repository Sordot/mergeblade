import {
  vibrateDefendSuccess,
  vibrateLight,
  vibrateMergeSuccess,
} from '../../audio/haptics';
import { sfx } from '../../audio/sfx';
import { BIOMES_BY_ID } from '../../data/biomes';
import {
  ITEMS_BY_ID,
  STARTER_ARMOR,
  STARTER_COMPANIONS,
  STARTER_RELICS,
  STARTER_WEAPONS,
} from '../../data/items';
import {
  MAX_COMPANION_LEVEL,
  WANDERING_TINKER_DISCOUNT_RATIO,
  addOrFuseCompanion,
  buyCompanionBox,
  calculateCompanionEffectivePower,
  canMergeItems,
  canMoveItem,
  canPlaceItem,
  canSwapGridItem,
  createEmptyGrid,
  createItemInstance,
  findFirstFit,
  forgeTargetedItem,
  getAscensionModifiers,
  getCampBonuses,
  getSalvageValue,
  mergeItemIntoGridTarget,
  mergeItems,
  moveItem,
  placeItem,
  recordDiscoveredItems,
  removeItem,
  rerollBonusAffix,
  rollBloodShrineRelic,
  rollGachaCompanion,
  rotateShapeByDegrees,
  swapGridItems,
  type BonusAffix,
  type Companion,
  type CompanionSystemState,
  type ItemDefinition,
  type ItemInstance,
  type PlayerCombatStats,
  type Rarity,
  type RngFn,
  type Rotation,
} from '../../engine';
import { saveMetaProfile } from '../persistence';
import {
  MAX_ACTIVE_MERGE_EFFECTS,
  MAX_LOOT_TRAY_SIZE,
  RARITY_RANK,
  applyFeatCheck,
  capitalize,
  formatAffixSummary,
  maxRarity,
  persistBetweenWavesIfClear,
  resolveRunRng,
  type BackpackSliceActions,
  type CompanionRevealEvent,
  type DeriveAndSyncCombatFn,
  type MergeEffectEvent,
  type SelectedItem,
  type StoreGet,
  type StoreSet,
} from './types';

const GEAR_POOL: readonly ItemDefinition[] = [...STARTER_WEAPONS, ...STARTER_ARMOR];

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function pickFromPool<T>(pool: readonly T[], rng: RngFn): T {
  const roll = clampUnit(rng());
  const index = Math.min(pool.length - 1, Math.floor(roll * pool.length));
  return pool[index];
}

function nextClockwiseRotation(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation;
}

function buildMergeToast(
  name: string,
  rarity: Rarity,
  rolledAffix: BonusAffix | null,
): string {
  const base = `Merged into ${capitalize(rarity)} ${name}!`;
  return rolledAffix ? `${base} Bonus: ${formatAffixSummary(rolledAffix)}` : base;
}

function buildCompanionRevealEvent(
  beforeSystem: CompanionSystemState,
  pulled: Companion,
  fusion: { fused: boolean; companion: Companion },
  seq: number,
): CompanionRevealEvent {
  const existingBefore = fusion.fused
    ? (beforeSystem.companions.find(
        (e) => e.companion.instanceId === fusion.companion.instanceId,
      )?.companion ?? null)
    : null;
  const prevLevel = existingBefore?.level ?? 1;
  const prevPower = existingBefore
    ? calculateCompanionEffectivePower(existingBefore)
    : calculateCompanionEffectivePower(pulled);
  const newPower = calculateCompanionEffectivePower(fusion.companion);
  const prevRarity = existingBefore?.rarity ?? pulled.rarity;
  const promotedRarity =
    existingBefore !== null && RARITY_RANK[fusion.companion.rarity] > RARITY_RANK[prevRarity];

  return {
    id: `cbox_${seq}_${Date.now()}`,
    companion: { ...fusion.companion },
    wasFused: fusion.fused,
    previousLevel: prevLevel,
    newLevel: fusion.companion.level,
    previousPower: prevPower,
    newPower,
    previousRarity: prevRarity,
    promotedRarity,
  };
}

function buildMergeStatDeltas(
  before: PlayerCombatStats,
  after: PlayerCombatStats,
  mergedItemStats: ItemInstance['stats'],
): string[] {
  const deltas: string[] = [];
  const atkDiff = after.totalAttackDamage - before.totalAttackDamage;
  const hpDiff = after.maxHp - before.maxHp;
  const armDiff = after.totalArmor - before.totalArmor;
  const critDiffPct = Math.round((after.critChance - before.critChance) * 100);
  if (atkDiff > 0) deltas.push(`+${atkDiff} ATK`);
  if (hpDiff > 0) deltas.push(`+${hpDiff} HP`);
  if (armDiff > 0 && deltas.length < 2) deltas.push(`+${armDiff} ARM`);
  if (critDiffPct > 0 && deltas.length < 2) deltas.push(`+${critDiffPct}% CRIT`);
  if (deltas.length === 0) {
    if (mergedItemStats.damage) deltas.push(`${mergedItemStats.damage} ATK`);
    else if (mergedItemStats.maxHp) deltas.push(`${mergedItemStats.maxHp} HP`);
  }
  return deltas.slice(0, 2);
}

function createMergeEffectPayload(
  seq: number,
  mergedItem: ItemInstance & { row: number; col: number; rotation: Rotation },
  beforeLoadout: PlayerCombatStats,
  afterLoadout: PlayerCombatStats,
  rolledAffix: BonusAffix | null,
): MergeEffectEvent {
  const oriented = rotateShapeByDegrees(mergedItem.shape, mergedItem.rotation);
  const occupiedCells: [number, number][] =
    oriented.length > 0
      ? oriented.map(([dr, dc]) => [mergedItem.row + dr, mergedItem.col + dc])
      : [[mergedItem.row, mergedItem.col]];
  const [anchorRow, anchorCol] = occupiedCells[0];
  let sumR = 0;
  let sumC = 0;
  let minRow = anchorRow;
  let maxRow = anchorRow;
  let minCol = anchorCol;
  let maxCol = anchorCol;
  for (const [r, c] of occupiedCells) {
    sumR += r;
    sumC += c;
    if (r < minRow) minRow = r;
    if (r > maxRow) maxRow = r;
    if (c < minCol) minCol = c;
    if (c > maxCol) maxCol = c;
  }

  return {
    id: `mfx_${seq}_${Date.now()}`,
    itemInstanceId: mergedItem.instanceId,
    itemName: mergedItem.name,
    row: anchorRow,
    col: anchorCol,
    centerRow: sumR / occupiedCells.length,
    centerCol: sumC / occupiedCells.length,
    minRow,
    maxRow,
    minCol,
    maxCol,
    occupiedCells,
    rarity: mergedItem.rarity,
    tierNumber: (RARITY_RANK[mergedItem.rarity] ?? 0) + 1,
    statDeltas: buildMergeStatDeltas(beforeLoadout, afterLoadout, mergedItem.stats),
    bonusAffixLabel: rolledAffix ? formatAffixSummary(rolledAffix) : null,
    timestamp: Date.now(),
  };
}

export function createBackpackSlice(
  set: StoreSet,
  get: StoreGet,
  deriveAndSyncCombat: DeriveAndSyncCombatFn,
): BackpackSliceActions {
  return {
    selectRoadChoice: (choiceId, rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'roads', rng);
      if (state.combat.status !== 'wave_clear') return false;
      const choice = state.roadChoices.find((entry) => entry.id === choiceId);
      if (!choice) return false;
      if (state.roadChoiceLocked && state.selectedRoadChoice?.id !== choice.id) {
        return false;
      }
      if (state.selectedRoadChoice?.id === choice.id) {
        return true;
      }

      if (choice.kind === 'blood_shrine') {
        if (choice.immediateRareRelic) {
          const relic = rollBloodShrineRelic(effectiveRng, `shrine_relic_${state.nextIdSeq}`);
          const nextMeta = recordDiscoveredItems(state.meta, [relic.definitionId]);
          if (nextMeta !== state.meta) saveMetaProfile(nextMeta);
          set({
            meta: nextMeta,
            selectedRoadChoice: choice,
            roadChoiceLocked: true,
            lootTray: [...state.lootTray, relic],
            trayRotations: { ...state.trayRotations, [relic.instanceId]: 0 },
            runStats: {
              ...state.runStats,
              highestRarity: maxRarity(state.runStats.highestRarity, relic.rarity),
            },
            nextIdSeq: state.nextIdSeq + 1,
            toastMessage: `Blood Shrine Pact: Rare ${relic.name} dropped! (Next wave starts at 75% HP)`,
          });
        } else {
          const bonusScrap = choice.immediateScrap ?? 45;
          set({
            selectedRoadChoice: choice,
            roadChoiceLocked: true,
            scrap: state.scrap + bonusScrap,
            toastMessage: `Blood Shrine Pact: +${bonusScrap} Scrap! (Next wave starts at 75% HP)`,
          });
        }
        sfx.playRoadForkSelect('blood_shrine');
        vibrateDefendSuccess();
        persistBetweenWavesIfClear(get, set);
        return true;
      }

      if (choice.kind === 'wandering_tinker') {
        set({
          selectedRoadChoice: choice,
          roadChoiceLocked: true,
          tinkerDiscountActive: true,
          toastMessage: 'Wandering Tinker: 50% off your next Forge craft or Companion Box!',
        });
        sfx.playRoadForkSelect('wandering_tinker');
        vibrateLight();
        persistBetweenWavesIfClear(get, set);
        return true;
      }

      set({
        selectedRoadChoice: choice,
        toastMessage:
          choice.kind === 'elite_ambush'
            ? 'Road Chosen: Elite Ambush (+20% HP / +10% ATK for bonus spoils!)'
            : 'Road Chosen: Standard Road.',
      });
      sfx.playRoadForkSelect(choice.kind);
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    spawnRandomGear: (rng = Math.random) => {
      const state = get();
      if (state.lootTray.length >= MAX_LOOT_TRAY_SIZE) {
        set({
          toastMessage: `Loot tray full (${MAX_LOOT_TRAY_SIZE}/${MAX_LOOT_TRAY_SIZE}) — place or discard an item first.`,
        });
        return null;
      }

      const definition = pickFromPool(GEAR_POOL, rng);
      const rarity: Rarity = clampUnit(rng()) < 0.65 ? 'common' : 'uncommon';
      const instanceId = `gear_${state.nextIdSeq}`;
      const item = createItemInstance(definition, rarity, instanceId);

      set({
        lootTray: [...state.lootTray, item],
        trayRotations: { ...state.trayRotations, [instanceId]: 0 },
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: `Found ${capitalize(rarity)} ${item.name}`,
      });
      return item;
    },

    spawnRandomRelic: (rng = Math.random) => {
      const state = get();
      if (state.lootTray.length >= MAX_LOOT_TRAY_SIZE) {
        set({
          toastMessage: `Loot tray full (${MAX_LOOT_TRAY_SIZE}/${MAX_LOOT_TRAY_SIZE}) — place or discard an item first.`,
        });
        return null;
      }

      const definition = pickFromPool(STARTER_RELICS, rng);
      const rarity: Rarity = clampUnit(rng()) < 0.65 ? 'common' : 'uncommon';
      const instanceId = `relic_${state.nextIdSeq}`;
      const item = createItemInstance(definition, rarity, instanceId);

      set({
        lootTray: [...state.lootTray, item],
        trayRotations: { ...state.trayRotations, [instanceId]: 0 },
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: `Found ${capitalize(rarity)} ${item.name} Relic`,
      });
      return item;
    },

    openCompanionBox: (rng = Math.random) => {
      const state = get();
      const instanceId = `comp_${state.nextIdSeq}`;
      const rolled = rollGachaCompanion(STARTER_COMPANIONS, rng, instanceId);
      const fusion = addOrFuseCompanion(state.companions, rolled);
      const reveal = buildCompanionRevealEvent(state.companions, rolled, fusion, state.nextIdSeq);

      set({
        ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
        pendingCompanionReveal: reveal,
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: fusion.fused
          ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (${capitalize(fusion.companion.rarity)})`
          : `Recruited ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
      });
      if (fusion.fused) {
        sfx.playMergeChime(fusion.companion.rarity);
        vibrateDefendSuccess();
      }
      return fusion.companion;
    },

    claimRewardCompanionBox: (rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'companion', rng);
      if (state.pendingCompanionBoxes <= 0) {
        return null;
      }

      const instanceId = `comp_${state.nextIdSeq}`;
      const rolled = rollGachaCompanion(STARTER_COMPANIONS, effectiveRng, instanceId);
      const canFuse = state.companions.companions.some(
        (entry) => entry.companion.id === rolled.id && entry.companion.level < MAX_COMPANION_LEVEL,
      );
      const maxPets = getCampBonuses(state.meta).maxCompanions;
      if (!canFuse && state.companions.companions.length >= maxPets) {
        set({
          toastMessage: `Companion roster full (${maxPets}/${maxPets}) — upgrade Beastmaster Whistle at Camp!`,
        });
        return null;
      }

      const fusion = addOrFuseCompanion(state.companions, rolled);
      const reveal = buildCompanionRevealEvent(state.companions, rolled, fusion, state.nextIdSeq);
      set({
        ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
        pendingCompanionBoxes: state.pendingCompanionBoxes - 1,
        pendingCompanionReveal: reveal,
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: fusion.fused
          ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (${capitalize(fusion.companion.rarity)})`
          : `Companion Box Opened: ${rolled.name} (${rolled.type.toUpperCase()} • ${capitalize(rolled.rarity)})!`,
      });
      if (fusion.fused) {
        sfx.playMergeChime(fusion.companion.rarity);
      } else {
        sfx.playChestPop();
      }
      vibrateDefendSuccess();
      persistBetweenWavesIfClear(get, set);
      return fusion.companion;
    },

    placeFromTray: (instanceId, row, col, rotation) => {
      const state = get();
      const item = state.lootTray.find((entry) => entry.instanceId === instanceId);
      if (!item) {
        return false;
      }

      const targetRotation = rotation ?? state.trayRotations[instanceId] ?? 0;
      const orientedShape = rotateShapeByDegrees(item.shape, targetRotation);
      if (!canPlaceItem(state.grid, orientedShape, row, col)) {
        return false;
      }

      const nextGrid = placeItem(state.grid, item, row, col, targetRotation);
      const nextTray = state.lootTray.filter((entry) => entry.instanceId !== instanceId);
      const nextTrayRotations = { ...state.trayRotations };
      delete nextTrayRotations[instanceId];

      const nextSelection: SelectedItem | null =
        state.selectedItem?.source === 'tray' && state.selectedItem.instanceId === instanceId
          ? { source: 'grid', instanceId }
          : state.selectedItem;

      const synced = deriveAndSyncCombat(
        nextGrid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const featCheck = applyFeatCheck(state.meta, {
        activeSynergyCount: synced.loadout.activeSynergies.length,
      });

      set({
        ...synced,
        ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        selectedItem: nextSelection,
        lastPlacedEffect: {
          id: `place_${instanceId}_${Date.now()}`,
          instanceIds: [instanceId],
          timestamp: Date.now(),
        },
        ...(featCheck.featToast ? { toastMessage: featCheck.featToast } : {}),
      });
      const hasSynergy =
        synced.loadout.activeSynergies.some(
          (link) => link.sourceId === instanceId || link.targetId === instanceId,
        ) || synced.loadout.activeSetBonuses.length > state.loadout.activeSetBonuses.length;
      if (!featCheck.featToast) {
        sfx.playItemPlace(item.category, hasSynergy);
      }
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    mergeFromTray: (trayInstanceId, targetGridInstanceId, rng = Math.random) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'merge', rng);
      const trayItem = state.lootTray.find((entry) => entry.instanceId === trayInstanceId);
      const targetItem = state.grid.items[targetGridInstanceId];
      if (!trayItem || !targetItem || !canMergeItems(trayItem, targetItem)) {
        return false;
      }

      const mergedId = `merged_${state.nextIdSeq}`;
      const result = mergeItemIntoGridTarget(state.grid, trayItem, targetGridInstanceId, {
        rng: effectiveRng,
        newInstanceId: mergedId,
      });

      const nextTray = state.lootTray.filter((entry) => entry.instanceId !== trayInstanceId);
      const nextTrayRotations = { ...state.trayRotations };
      delete nextTrayRotations[trayInstanceId];

      const synced = deriveAndSyncCombat(
        result.grid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const featCheck = applyFeatCheck(state.meta, {
        activeSynergyCount: synced.loadout.activeSynergies.length,
        hasLegendaryItem: result.mergedItem.rarity === 'legendary',
      });

      const mergeEffect = createMergeEffectPayload(
        state.nextIdSeq,
        result.mergedItem,
        state.loadout,
        synced.loadout,
        result.rolledAffix,
      );
      const nextActiveMerges = [
        ...state.activeMergeEffects.slice(-(MAX_ACTIVE_MERGE_EFFECTS - 1)),
        mergeEffect,
      ];

      set({
        ...synced,
        ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
        lastMergeEffect: mergeEffect,
        activeMergeEffects: nextActiveMerges,
        runStats: {
          ...state.runStats,
          highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
          legendariesForged:
            state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
        },
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: featCheck.featToast
          ? `${buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix)} • ${featCheck.featToast}`
          : buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix),
      });
      sfx.playMergeChime(result.mergedItem.rarity);
      vibrateMergeSuccess();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    moveGridItem: (instanceId, toRow, toCol, newRotation) => {
      const state = get();
      if (!canMoveItem(state.grid, instanceId, toRow, toCol, newRotation)) {
        return false;
      }

      const movedItem = state.grid.items[instanceId];
      const nextGrid = moveItem(state.grid, instanceId, toRow, toCol, newRotation);
      const synced = deriveAndSyncCombat(
        nextGrid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const featCheck = applyFeatCheck(state.meta, {
        activeSynergyCount: synced.loadout.activeSynergies.length,
      });
      set({
        ...synced,
        ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
        lastPlacedEffect: {
          id: `move_${instanceId}_${Date.now()}`,
          instanceIds: [instanceId],
          timestamp: Date.now(),
        },
        ...(featCheck.featToast ? { toastMessage: featCheck.featToast } : {}),
      });
      const hasSynergy =
        synced.loadout.activeSynergies.some(
          (link) => link.sourceId === instanceId || link.targetId === instanceId,
        ) || synced.loadout.activeSetBonuses.length > state.loadout.activeSetBonuses.length;
      if (!featCheck.featToast) {
        sfx.playItemPlace(movedItem?.category, hasSynergy);
      }
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    swapGridItem: (sourceId, toRow, toCol, newRotation) => {
      const state = get();
      if (!canSwapGridItem(state.grid, sourceId, toRow, toCol, newRotation)) {
        return false;
      }

      const sourceItem = state.grid.items[sourceId];
      const sourceName = sourceItem?.name ?? 'Item';
      const result = swapGridItems(state.grid, sourceId, toRow, toCol, newRotation);
      const displacedName = state.grid.items[result.displacedId]?.name ?? 'Item';

      const synced = deriveAndSyncCombat(
        result.grid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const featCheck = applyFeatCheck(state.meta, {
        activeSynergyCount: synced.loadout.activeSynergies.length,
      });

      set({
        ...synced,
        ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
        lastPlacedEffect: {
          id: `swap_${sourceId}_${Date.now()}`,
          instanceIds: [sourceId, result.displacedId],
          timestamp: Date.now(),
        },
        toastMessage: featCheck.featToast ?? `Swapped ${sourceName} ⇄ ${displacedName}`,
      });
      const hasSynergy =
        synced.loadout.activeSynergies.some(
          (link) => link.sourceId === sourceId || link.targetId === sourceId,
        ) || synced.loadout.activeSetBonuses.length > state.loadout.activeSetBonuses.length;
      if (!featCheck.featToast) {
        sfx.playItemPlace(sourceItem?.category, hasSynergy);
      }
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    mergeGridItems: (sourceId, targetId, rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'merge', rng);
      const source = state.grid.items[sourceId];
      const target = state.grid.items[targetId];
      if (!source || !target || !canMergeItems(source, target)) {
        return false;
      }

      const mergedId = `merged_${state.nextIdSeq}`;
      const result = mergeItems(state.grid, sourceId, targetId, {
        rng: effectiveRng,
        newInstanceId: mergedId,
      });

      const synced = deriveAndSyncCombat(
        result.grid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const featCheck = applyFeatCheck(state.meta, {
        activeSynergyCount: synced.loadout.activeSynergies.length,
        hasLegendaryItem: result.mergedItem.rarity === 'legendary',
      });

      const mergeEffect = createMergeEffectPayload(
        state.nextIdSeq,
        result.mergedItem,
        state.loadout,
        synced.loadout,
        result.rolledAffix,
      );
      const nextActiveMerges = [
        ...state.activeMergeEffects.slice(-(MAX_ACTIVE_MERGE_EFFECTS - 1)),
        mergeEffect,
      ];

      set({
        ...synced,
        ...(featCheck.meta !== state.meta ? { meta: featCheck.meta } : {}),
        selectedItem: { source: 'grid', instanceId: result.mergedItem.instanceId },
        lastMergeEffect: mergeEffect,
        activeMergeEffects: nextActiveMerges,
        runStats: {
          ...state.runStats,
          highestRarity: maxRarity(state.runStats.highestRarity, result.mergedItem.rarity),
          legendariesForged:
            state.runStats.legendariesForged + (result.mergedItem.rarity === 'legendary' ? 1 : 0),
        },
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: featCheck.featToast
          ? `${buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix)} • ${featCheck.featToast}`
          : buildMergeToast(result.mergedItem.name, result.mergedItem.rarity, result.rolledAffix),
      });
      sfx.playMergeChime(result.mergedItem.rarity);
      vibrateMergeSuccess();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    rotateSelectedItem: () => {
      const state = get();
      if (!state.selectedItem) {
        return false;
      }

      if (state.selectedItem.source === 'grid') {
        const item = state.grid.items[state.selectedItem.instanceId];
        if (!item) {
          return false;
        }

        const nextRotation = nextClockwiseRotation(item.rotation);
        if (!canMoveItem(state.grid, item.instanceId, item.row, item.col, nextRotation)) {
          sfx.playItemInvalidDrop();
          set({
            lastInvalidShake: {
              source: 'grid',
              instanceId: item.instanceId,
              seq: (state.lastInvalidShake?.seq ?? 0) + 1,
            },
            toastMessage: `Cannot rotate ${item.name} in place — space blocked.`,
          });
          return false;
        }

        const nextGrid = moveItem(state.grid, item.instanceId, item.row, item.col, nextRotation);
        sfx.playItemRotate(item.category);
        set({
          ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
          lastRotatedEffect: {
            source: 'grid',
            instanceId: item.instanceId,
            seq: (state.lastRotatedEffect?.seq ?? 0) + 1,
          },
        });
        return true;
      }

      const trayItem = state.lootTray.find(
        (entry) => entry.instanceId === state.selectedItem?.instanceId,
      );
      if (!trayItem) {
        return false;
      }

      const currentRotation = state.trayRotations[trayItem.instanceId] ?? 0;
      const nextRotation = nextClockwiseRotation(currentRotation);
      sfx.playItemRotate(trayItem.category);
      set({
        trayRotations: {
          ...state.trayRotations,
          [trayItem.instanceId]: nextRotation,
        },
        lastRotatedEffect: {
          source: 'tray',
          instanceId: trayItem.instanceId,
          seq: (state.lastRotatedEffect?.seq ?? 0) + 1,
        },
      });
      return true;
    },

    autoFitTrayItem: (instanceId) => {
      const state = get();
      const item = state.lootTray.find((entry) => entry.instanceId === instanceId);
      if (!item) {
        return false;
      }

      const fit = findFirstFit(state.grid, item.shape);
      if (!fit) {
        set({ toastMessage: `Bag Full — no space fits ${item.name}.` });
        return false;
      }

      const nextGrid = placeItem(state.grid, item, fit.row, fit.col, fit.rotation);
      const nextTray = state.lootTray.filter((entry) => entry.instanceId !== instanceId);
      const nextTrayRotations = { ...state.trayRotations };
      delete nextTrayRotations[instanceId];

      const nextSelection: SelectedItem | null =
        state.selectedItem?.source === 'tray' && state.selectedItem.instanceId === instanceId
          ? { source: 'grid', instanceId }
          : state.selectedItem;

      const synced = deriveAndSyncCombat(nextGrid, state.companions, state.combat);
      set({
        ...synced,
        lootTray: nextTray,
        trayRotations: nextTrayRotations,
        selectedItem: nextSelection,
        lastPlacedEffect: {
          id: `autofit_${instanceId}_${Date.now()}`,
          instanceIds: [instanceId],
          timestamp: Date.now(),
        },
        toastMessage: `Auto-fitted ${item.name} into backpack.`,
      });
      const hasSynergy =
        synced.loadout.activeSynergies.some(
          (link) => link.sourceId === instanceId || link.targetId === instanceId,
        ) || synced.loadout.activeSetBonuses.length > state.loadout.activeSetBonuses.length;
      sfx.playItemPlace(item.category, hasSynergy);
      return true;
    },

    autoFitAllTray: () => {
      const state = get();
      if (state.lootTray.length === 0) {
        set({ toastMessage: 'Loot tray is empty.' });
        return 0;
      }

      let workingGrid = state.grid;
      const remainingTray: ItemInstance[] = [];
      const nextTrayRotations: Record<string, Rotation> = { ...state.trayRotations };
      const placedIds = new Set<string>();
      let placedCount = 0;

      // Smart auto-pack: place larger / awkward polyomino shapes before 1x1 gap fillers
      const orderedTray = [...state.lootTray].sort((a, b) => b.shape.length - a.shape.length);

      for (const item of orderedTray) {
        const fit = findFirstFit(workingGrid, item.shape);
        if (fit) {
          workingGrid = placeItem(workingGrid, item, fit.row, fit.col, fit.rotation);
          delete nextTrayRotations[item.instanceId];
          placedIds.add(item.instanceId);
          placedCount += 1;
        } else {
          remainingTray.push(item);
        }
      }

      let nextSelection = state.selectedItem;
      if (nextSelection?.source === 'tray' && placedIds.has(nextSelection.instanceId)) {
        nextSelection = { source: 'grid', instanceId: nextSelection.instanceId };
      }

      let toastMessage: string;
      if (placedCount === 0) {
        toastMessage = 'Bag Full — could not fit any tray items.';
      } else if (remainingTray.length > 0) {
        toastMessage = `Bag Full — fitted ${placedCount}, ${remainingTray.length} left in tray.`;
      } else {
        toastMessage = `Auto-fitted ${placedCount} item${placedCount === 1 ? '' : 's'} into backpack.`;
      }

      const synced = deriveAndSyncCombat(workingGrid, state.companions, state.combat);
      set({
        ...synced,
        lootTray: remainingTray,
        trayRotations: nextTrayRotations,
        selectedItem: nextSelection,
        toastMessage,
      });
      if (placedCount > 0) {
        const firstPlaced = orderedTray.find((entry) => placedIds.has(entry.instanceId));
        const hasAnySynergy =
          synced.loadout.activeSynergies.length > state.loadout.activeSynergies.length ||
          synced.loadout.activeSetBonuses.length > state.loadout.activeSetBonuses.length;
        sfx.playItemPlace(firstPlaced?.category, hasAnySynergy);
      } else {
        sfx.playItemInvalidDrop();
      }
      return placedCount;
    },

    salvageItem: (source, instanceId) => {
      const state = get();
      const ascScrapMult = getAscensionModifiers(state.ascensionLevel).scrapRewardMultiplier;
      const biomeScrapMult = BIOMES_BY_ID[state.biomeId]?.lootBias.scrapMultiplier ?? 1;
      const totalScrapMult = ascScrapMult * biomeScrapMult;
      const clearSelection =
        state.selectedItem?.source === source && state.selectedItem.instanceId === instanceId
          ? null
          : state.selectedItem;

      if (source === 'grid') {
        const existing = state.grid.items[instanceId];
        if (!existing) return 0;
        const gain = Math.round(getSalvageValue(existing, state.selectedClassId) * totalScrapMult);
        const nextGrid = removeItem(state.grid, instanceId);
        set({
          ...deriveAndSyncCombat(
            nextGrid,
            state.companions,
            state.combat,
            state.dailyConfig?.mutator,
            state.selectedClassId,
          ),
          scrap: state.scrap + gain,
          selectedItem: clearSelection,
          toastMessage: `Salvaged ${existing.name} (+${gain} Scrap)`,
        });
        sfx.playItemSalvage(existing.category);
        vibrateLight();
        persistBetweenWavesIfClear(get, set);
        return gain;
      }

      const trayItem = state.lootTray.find((entry) => entry.instanceId === instanceId);
      if (!trayItem) return 0;
      const gain = Math.round(getSalvageValue(trayItem, state.selectedClassId) * totalScrapMult);
      const nextTrayRotations = { ...state.trayRotations };
      delete nextTrayRotations[instanceId];

      set({
        lootTray: state.lootTray.filter((entry) => entry.instanceId !== instanceId),
        trayRotations: nextTrayRotations,
        scrap: state.scrap + gain,
        selectedItem: clearSelection,
        toastMessage: `Salvaged ${trayItem.name} (+${gain} Scrap)`,
      });
      sfx.playItemSalvage(trayItem.category);
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return gain;
    },

    forgeItem: (category, rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'forge', rng);
      const campDiscount = getCampBonuses(state.meta).forgeDiscountRatio;
      const discountRatio = state.tinkerDiscountActive
        ? 1 - (1 - campDiscount) * (1 - WANDERING_TINKER_DISCOUNT_RATIO)
        : campDiscount;
      const res = forgeTargetedItem(state.scrap, category, state.combat.waveNumber, effectiveRng, {
        instanceId: `forged_${category}_${state.nextIdSeq}`,
        discountRatio,
        grid: state.grid,
        lootTray: state.lootTray,
      });

      if (!res.ok) {
        set({ toastMessage: `Need ${res.cost} Scrap to forge ${category}.` });
        return null;
      }

      const nextMeta = recordDiscoveredItems(state.meta, [res.item.definitionId]);
      if (nextMeta !== state.meta) saveMetaProfile(nextMeta);
      set({
        meta: nextMeta,
        scrap: res.scrap,
        tinkerDiscountActive: false,
        lootTray: [...state.lootTray, res.item],
        trayRotations: { ...state.trayRotations, [res.item.instanceId]: 0 },
        runStats: {
          ...state.runStats,
          highestRarity: maxRarity(state.runStats.highestRarity, res.item.rarity),
        },
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: `Forged ${capitalize(res.item.rarity)} ${res.item.name} (-${res.cost} Scrap)`,
      });
      sfx.playAnvilStrike();
      sfx.playMergeChime(res.item.rarity);
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return res.item;
    },

    rerollGridItemAffix: (instanceId, rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'forge', rng);
      const discountRatio = getCampBonuses(state.meta).forgeDiscountRatio;
      const res = rerollBonusAffix(state.scrap, state.grid, instanceId, effectiveRng, {
        discountRatio,
      });
      if (!res.ok) {
        const msg =
          res.reason === 'insufficient_scrap'
            ? `Need ${res.cost} Scrap to reroll affix.`
            : 'Only Epic or Legendary grid items can reroll affixes.';
        set({ toastMessage: msg });
        return false;
      }

      set({
        ...deriveAndSyncCombat(res.grid, state.companions, state.combat),
        scrap: res.scrap,
        toastMessage: `Rerolled ${res.updatedItem.name}: ${formatAffixSummary(res.newAffix)} (-${res.cost} Scrap)`,
      });
      sfx.playMergeChime(res.updatedItem.rarity);
      vibrateLight();
      persistBetweenWavesIfClear(get, set);
      return true;
    },

    purchaseCompanionBox: (rng) => {
      const state = get();
      const effectiveRng = resolveRunRng(state, 'companion', rng);
      const bonuses = getCampBonuses(state.meta);
      const effectiveDiscount = state.tinkerDiscountActive
        ? 1 - (1 - bonuses.forgeDiscountRatio) * (1 - WANDERING_TINKER_DISCOUNT_RATIO)
        : bonuses.forgeDiscountRatio;

      const res = buyCompanionBox(state.scrap, effectiveRng, {
        instanceId: `comp_${state.nextIdSeq}`,
        discountRatio: effectiveDiscount,
      });
      if (!res.ok) {
        set({ toastMessage: `Need ${res.cost} Scrap to buy Companion Box.` });
        return null;
      }

      const canFuse = state.companions.companions.some(
        (entry) =>
          entry.companion.id === res.companion.id && entry.companion.level < MAX_COMPANION_LEVEL,
      );
      if (!canFuse && state.companions.companions.length >= bonuses.maxCompanions) {
        set({
          toastMessage: `Companion roster full (${bonuses.maxCompanions}/${bonuses.maxCompanions}) — upgrade Beastmaster Whistle at Camp!`,
        });
        return null;
      }

      const fusion = addOrFuseCompanion(state.companions, res.companion);
      const reveal = buildCompanionRevealEvent(
        state.companions,
        res.companion,
        fusion,
        state.nextIdSeq,
      );
      set({
        ...deriveAndSyncCombat(state.grid, fusion.state, state.combat),
        scrap: res.scrap,
        tinkerDiscountActive: false,
        pendingCompanionReveal: reveal,
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: fusion.fused
          ? `Companion Fused! ${fusion.companion.name} Lv.${fusion.companion.level} (-${res.cost} Scrap)`
          : `Forged Companion Box: ${res.companion.name} (${capitalize(res.companion.rarity)}) (-${res.cost} Scrap)`,
      });
      if (fusion.fused) {
        sfx.playMergeChime(fusion.companion.rarity);
      } else {
        sfx.playChestPop();
      }
      vibrateDefendSuccess();
      persistBetweenWavesIfClear(get, set);
      return fusion.companion;
    },

    discardItem: (source, instanceId) => {
      const state = get();
      const clearSelection =
        state.selectedItem?.source === source && state.selectedItem.instanceId === instanceId
          ? null
          : state.selectedItem;

      if (source === 'grid') {
        const existing = state.grid.items[instanceId];
        if (!existing) return;
        const nextGrid = removeItem(state.grid, instanceId);
        set({
          ...deriveAndSyncCombat(nextGrid, state.companions, state.combat),
          selectedItem: clearSelection,
          toastMessage: `Discarded ${existing.name}.`,
        });
        return;
      }

      const trayItem = state.lootTray.find((entry) => entry.instanceId === instanceId);
      if (!trayItem) return;
      const nextTrayRotations = { ...state.trayRotations };
      delete nextTrayRotations[instanceId];

      set({
        lootTray: state.lootTray.filter((entry) => entry.instanceId !== instanceId),
        trayRotations: nextTrayRotations,
        selectedItem: clearSelection,
        toastMessage: `Discarded ${trayItem.name}.`,
      });
    },

    devEquipWeapon: (weaponId) => {
      const state = get();
      const def = ITEMS_BY_ID[weaponId];
      if (!def || def.category !== 'weapon') return false;

      // Remove existing weapons from the grid so the new weapon becomes primary immediately
      let nextGrid = state.grid;
      for (const item of Object.values(state.grid.items)) {
        if (item.category === 'weapon') {
          nextGrid = removeItem(nextGrid, item.instanceId);
        }
      }

      const instanceId = `dev_wpn_${state.nextIdSeq}`;
      const newWeapon = createItemInstance(def, 'common', instanceId);
      const fit = findFirstFit(nextGrid, newWeapon.shape);
      if (fit) {
        nextGrid = placeItem(nextGrid, newWeapon, fit.row, fit.col, fit.rotation);
      } else {
        // Guarantee placement even on packed dev grids by clearing cells at (0,0)
        for (const [dr, dc] of newWeapon.shape) {
          const occupantId = nextGrid.cells[dr]?.[dc];
          if (occupantId && nextGrid.items[occupantId]) {
            nextGrid = removeItem(nextGrid, occupantId);
          }
        }
        nextGrid = placeItem(nextGrid, newWeapon, 0, 0, 0);
      }

      const synced = deriveAndSyncCombat(
        nextGrid,
        state.companions,
        state.combat,
        state.dailyConfig?.mutator,
        state.selectedClassId,
      );
      const staggerNote =
        synced.loadout.staggerSec > 0 ? ` • +${synced.loadout.staggerSec.toFixed(2)}s Stagger` : '';
      set({
        ...synced,
        nextIdSeq: state.nextIdSeq + 1,
        toastMessage: `Dev Equipped ${def.name} (${synced.loadout.attackCooldownSec.toFixed(2)}s${staggerNote})`,
      });
      return true;
    },

    clearGrid: () => {
      const state = get();
      const emptyGrid = createEmptyGrid();
      set({
        ...deriveAndSyncCombat(emptyGrid, state.companions, state.combat),
        lootTray: [],
        trayRotations: {},
        selectedItem: null,
        toastMessage: 'Backpack and loot tray cleared.',
      });
    },
  };
}
