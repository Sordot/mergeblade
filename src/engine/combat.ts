import { scaleShieldGain, tickCompanions, triggerCompanionTelegraph } from './companion';
import {
  WAVES_PER_BIOME,
  type ActiveEnemy,
  type CombatEvent,
  type CombatState,
  type CombatStepResult,
  type CompanionAction,
  type CompanionSystemState,
  type EnemyDefinition,
  type EnemyMove,
  type EnemyPatternMode,
  type EnemyStatusState,
  type HeroClassId,
  type PlayerCombatRuntime,
  type PlayerCombatStats,
  type RngFn,
  type SpecialBonusEffect,
  type StatusEffectType,
  type WeaponVisualArchetype,
} from './types';

export const WAVE_DURATION_SEC = 20;
export const LATE_WAVE_DURATION_SEC = 22;
export const WAVE_SPAWN_CUTOFF_LEAD_SEC = 2.0;
export const WAVE_OUTRO_DURATION_SEC = 1.2;
export const INTER_SPAWN_DELAY_SEC = 0.25;
export const COMPANION_ATTACK_MAX_DISTANCE = 0.15;
export const MAX_COMBAT_DT_SEC = 0.1;
export const ARMORED_NORMAL_ATTACK_MULTIPLIER = 0.6;
export const BOSS_ENRAGE_HP_RATIO = 0.5;
export const BOSS_ENRAGE_TELEGRAPH_MULTIPLIER = 0.88;
export const BOSS_ENRAGE_GUARD_DURATION_SEC = 0.5;
export const BOSS_ENRAGE_GUARD_DAMAGE_MULTIPLIER = 0.5;
export const BOSS_MAX_SINGLE_HIT_HP_RATIO = 0.045;
export const MID_BOSS_MAX_SINGLE_HIT_HP_RATIO = 0.075;
export const ENDLESS_BOSS_MIN_TELEGRAPH_MULT = 0.78;
export const ENDLESS_BOSS_POISE_THRESHOLDS: readonly number[] = [0.66, 0.33];

export function getWaveDurationSec(waveNumber: number): number {
  return waveNumber >= 6 ? LATE_WAVE_DURATION_SEC : WAVE_DURATION_SEC;
}

export const COMBO_MASTERY_SPECIAL_CHARGE = 15;
export const COMBO_MASTERY_ULTIMATE_CHARGE = 10;
export const COMBO_MASTERY_PUNISH_BONUS_SEC = 0.5;
export const DEFAULT_COMBO_FOLLOWUP_DELAY_SEC = 0.42;

export const COUNTER_STANCE_REFLECT_RATIO = 0.35;
export const COUNTER_STANCE_DAMAGE_DEALT_RATIO = 0.25;
export const COUNTER_SHATTER_STAGGER_SEC = 0.5;

export const BURN_MAX_STACKS = 5;
export const BURN_DURATION_SEC = 3.5;
export const CHILL_DURATION_SEC = 4.0;
export const CHILL_RECOVERY_SLOW_MULTIPLIER = 1.15;
export const CHILL_NON_BOSS_TELEGRAPH_MULTIPLIER = 1.08;
export const BLEED_MAX_STACKS = 5;
export const BLEED_DURATION_SEC = 5.0;
export const BLEED_TICK_INTERVAL_SEC = 1.0;
export const SHOCK_DISCHARGE_STACKS = 3;
export const SHOCK_DURATION_SEC = 4.5;
export const SHOCK_DISCHARGE_ATK_RATIO = 0.6;
export const SHOCK_DISCHARGE_SPECIAL_CHARGE = 10;

export const COMPANION_PUNISH_DAMAGE_MULTIPLIER = 1.25;
export const DEFEND_COMPANION_PARRY_SHIELD_BASE = 4;
export const HEAL_COMPANION_DODGE_CD_REDUCTION_SEC = 0.75;

/** Unified Timed Defend constants (Slice 4.14). */
export const PERFECT_DEFEND_WINDOW_SEC = 0.28;
export const PERFECT_DEFEND_MAX_WINDOW_SEC = 0.43;
export const EARLY_BLOCK_WINDOW_SEC = 0.48;
export const MAX_DEFEND_STANCE_SEC = 0.5;
export const DEFEND_WHIFF_COOLDOWN_SEC = 0.26;
export const EARLY_BLOCK_STANDARD_MITIGATION_RATIO = 0.6;
export const EARLY_BLOCK_HEAVY_MITIGATION_RATIO = 0.3;

export const PERFECT_PARRY_BASE_WINDOW_SEC = PERFECT_DEFEND_WINDOW_SEC;
export const PERFECT_PARRY_MAX_WINDOW_SEC = PERFECT_DEFEND_MAX_WINDOW_SEC;
export const PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC = 0.45;
export const PUNISH_WINDOW_DURATION_SEC = 1.5;
export const PUNISH_DAMAGE_MULTIPLIER = 1.5;
export const NORMAL_BLOCK_MITIGATION_RATIO = EARLY_BLOCK_STANDARD_MITIGATION_RATIO;
export const NORMAL_BLOCK_POST_COOLDOWN_SEC = 0;

export const DEFEND_RELEASE_RECOVERY_COOLDOWN_SEC = DEFEND_WHIFF_COOLDOWN_SEC;
export const DEFEND_INPUT_BUFFER_SEC = 0.045;
export const ATTACK_INPUT_BUFFER_SEC = 0.065;

export const PRIMARY_ATTACK_COMMIT_SEC = 0.2;
export const SPECIAL_ATTACK_COMMIT_SEC = 0.24;

export const MAX_STD_WEAPON_STAGGER_SEC = 0.45;
export const MAX_BOSS_WEAPON_STAGGER_SEC = 0.22;
export const PUNISH_HEAVY_PUSHBACK_SEC = 0.06;

export const CRIT_DAMAGE_MULTIPLIER = 1.75;
export const SPECIAL_DAMAGE_MULTIPLIER = 2.2;
export const ULTIMATE_DAMAGE_MULTIPLIER = 3.8;
export const SPECIAL_STAGGER_SEC = 0.65;
export const ULTIMATE_STAGGER_SEC = 1.1;
export const ULTIMATE_SHIELD_HP_RATIO = 0.05;
export const MAX_PLAYER_SHIELD_HP_RATIO = 0.5;
export const MAX_CHARGE = 100;

/** Class Ultimate constants. */
export const VANGUARD_ULTIMATE_ATK_MULT = 3.8;
export const VANGUARD_STUN_STANDARD_SEC = 2.2;
export const VANGUARD_STUN_BOSS_SEC = 1.4;

export const SKIRMISHER_FLURRY_HIT_COUNT = 5;
export const SKIRMISHER_FLURRY_INTERVAL_SEC = 0.12;
export const SKIRMISHER_FLURRY_HIT_ATK_MULT = 0.84;
export const SKIRMISHER_FLURRY_COMMIT_SEC = 0.18;

export const RUNESMITH_ULTIMATE_ATK_MULT = 3.5;
export const RUNESMITH_SUNDER_DURATION_SEC = 6.0;
export const RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT = 1.25;
export const RUNESMITH_SUNDER_ATTACK_INTERVAL_MULT = 1.35;

const TIME_EPSILON = 1e-9;

interface DefendWindowSnapshot {
  defendHeldBeforeTick: boolean;
  defendHoldElapsedBeforeTick: number;
}

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampCharge(value: number): number {
  return Math.min(MAX_CHARGE, Math.max(0, Math.round(value)));
}

function assertWaveEnemies(waveEnemies: readonly EnemyDefinition[]): void {
  if (waveEnemies.length === 0) {
    throw new Error('waveEnemies must contain at least one EnemyDefinition.');
  }
}

function cloneMove(move: EnemyMove): EnemyMove {
  return { ...move };
}

/**
 * Computes effective telegraph speed multiplier for Bosses (including Endless Boss
 * haste scaling at Wave 15+, strictly floored at `ENDLESS_BOSS_MIN_TELEGRAPH_MULT = 0.78`).
 */
export function computeBossTelegraphMultiplier(
  waveNumber: number,
  isBoss: boolean,
  isEnraged: boolean,
): number {
  if (!isBoss) return 1.0;
  const endlessTier =
    waveNumber > WAVES_PER_BIOME ? Math.floor((waveNumber - WAVES_PER_BIOME) / 5) : 0;
  const base = isEnraged ? BOSS_ENRAGE_TELEGRAPH_MULTIPLIER : 1.0;
  const scaled = roundTime(base - endlessTier * 0.04);
  return Math.max(ENDLESS_BOSS_MIN_TELEGRAPH_MULT, scaled);
}

function computeBossRecoveryMultiplier(waveNumber: number, isBoss: boolean): number {
  if (!isBoss || waveNumber <= WAVES_PER_BIOME) return 1.0;
  const endlessTier = Math.floor((waveNumber - WAVES_PER_BIOME) / 5);
  return Math.max(0.72, roundTime(1 - endlessTier * 0.08));
}

function clearPendingFlurryInPlace(player: PlayerCombatRuntime): void {
  player.flurryHitsRemaining = 0;
  player.flurryNextHitIndex = 0;
  player.flurryTimerRemainingSec = 0;
  player.flurryTargetEnemyId = null;
}

function clearHeldInputsInPlace(player: PlayerCombatRuntime): void {
  player.attackHeld = false;
  player.attackBufferRemainingSec = 0;
  player.defendHeld = false;
  player.defendHoldElapsedSec = 0;
  player.defendDefendedThisHold = false;
  player.defendBufferRemainingSec = 0;
}

export function computePerfectDefendWindowSec(state: CombatState): number {
  const totalWindow = roundTime(
    PERFECT_DEFEND_WINDOW_SEC +
      state.loadout.blockWindowBonusSec +
      state.player.companionBlockWindowBonusSec,
  );
  return Math.min(PERFECT_DEFEND_MAX_WINDOW_SEC, totalWindow);
}

function createEmptyEnemyStatuses(): EnemyStatusState {
  return {
    burnStacks: 0,
    burnRemainingSec: 0,
    burnTickAccumSec: 0,
    chillRemainingSec: 0,
    bleedStacks: 0,
    bleedRemainingSec: 0,
    bleedTickAccumSec: 0,
    shockStacks: 0,
    shockRemainingSec: 0,
  };
}

function instantiateEnemy(
  definition: EnemyDefinition,
  spawnSeq: number,
  initialDistance: number = 1.0,
): ActiveEnemy {
  if (definition.moves.length === 0) {
    throw new Error(`EnemyDefinition "${definition.id}" must define at least one move.`);
  }

  const clampedDistance = Math.min(1, Math.max(0, initialDistance));
  const inMelee = clampedDistance <= TIME_EPSILON;
  const openerMove =
    (definition.openerMoveId
      ? definition.moves.find((move) => move.id === definition.openerMoveId)
      : undefined) ?? definition.moves[0];

  const resolvedPatternMode: EnemyPatternMode =
    definition.patternMode ??
    (definition.phase1Cycle && definition.phase1Cycle.length > 0 ? 'scripted_cycle' : 'deck');

  return {
    instanceId: `${definition.id}_${spawnSeq}`,
    definitionId: definition.id,
    name: definition.name,
    archetype: definition.archetype,
    hp: definition.maxHp,
    maxHp: definition.maxHp,
    attackDamage: definition.attackDamage,
    approachDurationSec: Math.max(0.05, definition.approachDurationSec),
    firstIdleSec: Math.max(0, definition.firstIdleSec),
    betweenMoveIdleSec: Math.max(0, definition.betweenMoveIdleSec),
    openerMoveId: definition.openerMoveId,
    approachShot: definition.approachShot
      ? {
          triggerDistance: definition.approachShot.triggerDistance,
          move: cloneMove(definition.approachShot.move),
        }
      : undefined,
    approachShotFired: inMelee,
    isFiringApproachShot: false,
    isMidBoss: Boolean(definition.isMidBoss),
    isBoss: Boolean(definition.isBoss),
    isEnraged: false,
    startsArmored: Boolean(definition.isArmored),
    armorIntact: Boolean(definition.isArmored),
    enrageGuardRemainingSec: 0,
    warhammerArmorHits: 0,
    endlessPoiseRefreshesDone: 0,
    pendingComboMoveId: null,
    pendingComboDelayRemainingSec: 0,
    comboStep: 0,
    comboFirstHitDefended: false,
    counterStanceRemainingSec: 0,
    cycleWeaponStaggerAppliedSec: 0,
    cyclePunishPushbackDone: false,
    patternMode: resolvedPatternMode,
    phase1Cycle: definition.phase1Cycle ? [...definition.phase1Cycle] : undefined,
    phase2Cycle: definition.phase2Cycle ? [...definition.phase2Cycle] : undefined,
    moveCycleQueue: [],
    moveCycleIndex: 0,
    phase2CycleActive: false,
    moves: definition.moves.map(cloneMove),
    distance: inMelee ? 0 : clampedDistance,
    phase: inMelee ? 'idle' : 'approaching',
    phaseElapsedSec: 0,
    phaseDurationSec: inMelee ? Math.max(0, definition.firstIdleSec) : 0,
    attackIndex: 0,
    currentDefenseType: openerMove.defenseType,
    activeMove: null,
    feintRemainingSec: 0,
    feintTriggered: false,
    windowOpenEmitted: false,
    lastMoveId: null,
    consecutiveSameMoveCount: 0,
    stunRemainingSec: 0,
    sunderRemainingSec: 0,
    sunderDamageTakenMult: 1.0,
    sunderAttackIntervalMult: 1.0,
    statuses: createEmptyEnemyStatuses(),
  };
}

function pickNextEnemyDefinition(
  queue: readonly EnemyDefinition[],
  spawnSeq: number,
): EnemyDefinition {
  assertWaveEnemies(queue);
  return queue[(spawnSeq - 1) % queue.length];
}

function shuffleMoveIds(
  ids: readonly string[],
  rng: RngFn,
  avoidFirstId: string | null,
): string[] {
  const deck = [...ids];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(clampUnit(rng()) * (i + 1)));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }

  // Strictly prevent the first move of a newly refilled deck from repeating the last move played
  if (deck.length > 1 && avoidFirstId !== null && deck[0] === avoidFirstId) {
    const swapIdx = 1 + Math.min(deck.length - 2, Math.floor(clampUnit(rng()) * (deck.length - 1)));
    const tmp = deck[0];
    deck[0] = deck[swapIdx];
    deck[swapIdx] = tmp;
  }

  return deck;
}

function selectNextEnemyMove(enemy: ActiveEnemy, rng: RngFn): EnemyMove {
  const availableMoves = enemy.moves.filter(
    (move) => (!move.enragedOnly || enemy.isEnraged) && !move.isComboFollowUpOnly,
  );
  const moves = availableMoves.length > 0 ? availableMoves : enemy.moves;
  if (moves.length === 0) {
    throw new Error(`ActiveEnemy "${enemy.definitionId}" has no moves configured.`);
  }

  // Mode A: Scripted Cycle (Road Bosses & Mid-Boss Champions) — follows authored Phase 1
  // rotation and shifts immediately onto Phase 2 rotation upon Enrage (<= 50% HP).
  if (enemy.patternMode === 'scripted_cycle') {
    if (enemy.isEnraged && !enemy.phase2CycleActive && enemy.phase2Cycle?.length) {
      enemy.phase2CycleActive = true;
      enemy.moveCycleIndex = 0;
    }

    const activeCycle =
      enemy.phase2CycleActive && enemy.phase2Cycle && enemy.phase2Cycle.length > 0
        ? enemy.phase2Cycle
        : enemy.phase1Cycle && enemy.phase1Cycle.length > 0
          ? enemy.phase1Cycle
          : moves.map((m) => m.id);

    const cycleLen = activeCycle.length;
    for (let attempt = 0; attempt < cycleLen; attempt++) {
      const targetId = activeCycle[(enemy.moveCycleIndex + attempt) % cycleLen];
      const matched = moves.find((move) => move.id === targetId);
      if (matched) {
        enemy.moveCycleIndex = (enemy.moveCycleIndex + attempt + 1) % cycleLen;
        return matched;
      }
    }
    return moves[0];
  }

  // Mode B: Deterministic Shuffle-Bag Deck (Standard Enemies) — guarantees the enemy
  // traverses its entire eligible primary move kit before refilling, with zero seam repeats.
  if (enemy.attackIndex === 0 && enemy.openerMoveId) {
    const opener = moves.find((move) => move.id === enemy.openerMoveId);
    if (opener) {
      const remainingIds = moves
        .filter((move) => move.id !== opener.id)
        .map((move) => move.id);
      enemy.moveCycleQueue =
        remainingIds.length > 0 ? shuffleMoveIds(remainingIds, rng, opener.id) : [];
      return opener;
    }
  }

  // Pull next valid move from the current shuffled deck
  while (enemy.moveCycleQueue.length > 0) {
    const nextId = enemy.moveCycleQueue.shift()!;
    const matched = moves.find((move) => move.id === nextId);
    if (matched) {
      return matched;
    }
  }

  // Refill deck with every eligible primary move and forbid repeating `enemy.lastMoveId` at the seam
  const freshDeck = shuffleMoveIds(
    moves.map((move) => move.id),
    rng,
    enemy.lastMoveId,
  );
  const chosenId = freshDeck.shift();
  enemy.moveCycleQueue = freshDeck;
  return moves.find((move) => move.id === chosenId) ?? moves[0];
}

function cloneCombatState(state: CombatState): CombatState {
  // Share immutable descriptors (`loadout`, `enemy.moves`, `enemy.approachShot`,
  // `enemy.activeMove`, `enemy.phase1Cycle`, `enemy.phase2Cycle`, `enemyQueue`,
  // `companions`) by reference; shallow-copy mutable `statuses` and `moveCycleQueue`.
  return {
    ...state,
    player: { ...state.player },
    enemy: state.enemy
      ? {
          ...state.enemy,
          moveCycleQueue: [...state.enemy.moveCycleQueue],
          statuses: { ...state.enemy.statuses },
        }
      : null,
  };
}

function beginWaveOutroInPlace(state: CombatState, events: CombatEvent[]): void {
  clearHeldInputsInPlace(state.player);
  clearPendingFlurryInPlace(state.player);
  state.player.punishWindowRemainingSec = 0;
  state.isOvertime = true;
  state.enemy = null;
  state.respawnDelayRemainingSec = 0;
  state.status = 'wave_outro';
  state.outroRemainingSec = WAVE_OUTRO_DURATION_SEC;
  events.push({
    type: 'wave_outro_start',
    waveNumber: state.waveNumber,
    enemiesDefeated: state.enemiesDefeated,
    durationSec: WAVE_OUTRO_DURATION_SEC,
  });
}

function isPastSpawnCutoff(waveElapsedSec: number, waveDurationSec: number): boolean {
  return waveElapsedSec + TIME_EPSILON >= waveDurationSec - WAVE_SPAWN_CUTOFF_LEAD_SEC;
}

function applyWeaponStaggerInPlace(
  state: CombatState,
  enemy: ActiveEnemy,
  isPunish: boolean,
): number {
  const rawStagger = state.loadout.staggerSec ?? 0;
  if (rawStagger <= TIME_EPSILON || enemy.hp <= 0 || state.status !== 'fighting') {
    return 0;
  }

  const cap = enemy.isBoss
    ? MAX_BOSS_WEAPON_STAGGER_SEC
    : enemy.isMidBoss
      ? 0.3
      : MAX_STD_WEAPON_STAGGER_SEC;
  const remainingBudget = Math.max(0, roundTime(cap - enemy.cycleWeaponStaggerAppliedSec));
  if (remainingBudget <= TIME_EPSILON) {
    return 0;
  }

  // Never interrupt feints or active 2-hit combo follow-up delays
  if (enemy.feintRemainingSec > TIME_EPSILON || enemy.pendingComboMoveId !== null) {
    return 0;
  }

  if (enemy.phase === 'recover' || enemy.phase === 'idle') {
    const scaledStagger = roundTime(
      enemy.isBoss ? rawStagger * 0.5 : enemy.isMidBoss ? rawStagger * 0.75 : rawStagger,
    );
    const delta = Math.min(remainingBudget, scaledStagger);
    if (delta <= TIME_EPSILON) return 0;
    enemy.phaseDurationSec = roundTime(enemy.phaseDurationSec + delta);
    enemy.cycleWeaponStaggerAppliedSec = roundTime(enemy.cycleWeaponStaggerAppliedSec + delta);
    return delta;
  }

  // On non-boss standard enemies during an active Punish Window, heavy hits apply one tiny 0.06s pushback per cycle
  if (
    !enemy.isBoss &&
    !enemy.isMidBoss &&
    isPunish &&
    !enemy.cyclePunishPushbackDone &&
    enemy.phase === 'telegraph' &&
    enemy.comboStep === 0
  ) {
    const delta = Math.min(remainingBudget, PUNISH_HEAVY_PUSHBACK_SEC);
    if (delta <= TIME_EPSILON) return 0;
    enemy.phaseElapsedSec = Math.max(0, roundTime(enemy.phaseElapsedSec - delta));
    enemy.cyclePunishPushbackDone = true;
    enemy.cycleWeaponStaggerAppliedSec = roundTime(enemy.cycleWeaponStaggerAppliedSec + delta);
    return delta;
  }

  return 0;
}

function damageEnemyInPlace(
  state: CombatState,
  events: CombatEvent[],
  damage: number,
  crit: boolean,
  source: 'attack' | 'special' | 'ultimate' | 'counter' | 'companion' | 'status',
  isPunish: boolean = false,
): number {
  if (!state.enemy || damage <= 0) return 0;

  const target = state.enemy;

  // Armored poise: Shieldbearer & Obsidian Warden reduce basic Attacks by 40% until cracked by Parry / Special / Ultimate / 2 Warhammer hits
  let effectiveDamage = damage;
  if (target.armorIntact) {
    if (source === 'special' || source === 'ultimate') {
      target.armorIntact = false;
      events.push({
        type: 'armor_cracked',
        enemyInstanceId: target.instanceId,
        enemyName: target.name,
        by: source,
      });
    } else if (source === 'attack') {
      effectiveDamage = Math.max(1, Math.round(damage * ARMORED_NORMAL_ATTACK_MULTIPLIER));
      if (state.loadout.weaponArchetype === 'warhammer') {
        target.warhammerArmorHits += 1;
        if (target.warhammerArmorHits >= 2) {
          target.armorIntact = false;
          events.push({
            type: 'armor_cracked',
            enemyInstanceId: target.instanceId,
            enemyName: target.name,
            by: 'warhammer',
          });
        }
      }
    }
  }

  // Runesmith Gilded Lightning Sunder debuff: +25% incoming damage across attacks, specials, companions & DOTs
  if (target.sunderRemainingSec > TIME_EPSILON && target.sunderDamageTakenMult !== 1) {
    effectiveDamage = Math.max(1, Math.round(effectiveDamage * target.sunderDamageTakenMult));
  }

  // Brief Phase 2 Enrage Guard reduces incoming damage by 50% during the 0.5s enrage roar
  if (target.enrageGuardRemainingSec > TIME_EPSILON) {
    effectiveDamage = Math.max(1, Math.round(effectiveDamage * BOSS_ENRAGE_GUARD_DAMAGE_MULTIPLIER));
  }

  // Boss / Mid-Boss single-hit burst cap prevents lucky Punish+Crit Ultimates from skipping phases
  if ((target.isBoss || target.isMidBoss) && target.hp > 1) {
    const capRatio = target.isBoss
      ? BOSS_MAX_SINGLE_HIT_HP_RATIO
      : MID_BOSS_MAX_SINGLE_HIT_HP_RATIO;
    const hitCap = Math.max(1, Math.round(target.maxHp * capRatio));
    if (effectiveDamage > hitCap) {
      effectiveDamage = hitCap;
    }
  }

  target.hp = Math.max(0, target.hp - effectiveDamage);

  let staggerAddedSec = 0;
  if (target.hp > 0 && (source === 'attack' || source === 'special')) {
    staggerAddedSec = applyWeaponStaggerInPlace(state, target, isPunish);
  }

  events.push({
    type: 'enemy_damaged',
    enemyInstanceId: target.instanceId,
    damage: effectiveDamage,
    crit,
    ...(isPunish ? { isPunish: true } : {}),
    ...(staggerAddedSec > 0 ? { staggerAddedSec } : {}),
    source,
    remainingHp: target.hp,
  });

  // Boss Phase 2 Enrage at <= 50% HP (grants brief 0.5s Enrage Guard + refreshes Armor Poise on armored bosses)
  if (
    target.isBoss &&
    !target.isEnraged &&
    target.hp > 0 &&
    target.hp <= target.maxHp * BOSS_ENRAGE_HP_RATIO
  ) {
    target.isEnraged = true;
    target.enrageGuardRemainingSec = BOSS_ENRAGE_GUARD_DURATION_SEC;
    if (target.startsArmored) {
      target.armorIntact = true;
      target.warhammerArmorHits = 0;
    }
    events.push({
      type: 'boss_enraged',
      enemyInstanceId: target.instanceId,
      enemyName: target.name,
    });
  }

  // Endless Boss escalation (Wave 15+): two Armored Poise refresh thresholds at 66% and 33% HP
  if (
    target.isBoss &&
    state.waveNumber >= WAVES_PER_BIOME + 5 &&
    target.hp > 0 &&
    target.endlessPoiseRefreshesDone < ENDLESS_BOSS_POISE_THRESHOLDS.length
  ) {
    const nextThreshold = ENDLESS_BOSS_POISE_THRESHOLDS[target.endlessPoiseRefreshesDone];
    if (target.hp <= target.maxHp * nextThreshold) {
      target.endlessPoiseRefreshesDone += 1;
      target.armorIntact = true;
      target.warhammerArmorHits = 0;
      target.enrageGuardRemainingSec = Math.max(target.enrageGuardRemainingSec, 0.35);
    }
  }

  if (target.hp <= 0) {
    // Punish Window & queued Shadow Flurry hits are strictly bound to the target; clear immediately on kill
    state.player.punishWindowRemainingSec = 0;
    clearPendingFlurryInPlace(state.player);

    events.push({
      type: 'enemy_defeated',
      enemyInstanceId: target.instanceId,
      enemyName: target.name,
      archetype: target.archetype,
    });

    state.enemiesDefeated += 1;

    // Boss wave, Mid-Boss Champion wave, OR Finish-the-Fight overtime rule:
    // killing the final enemy triggers the 1.2s outro beat
    if (
      state.isBossWave ||
      state.isMidBossWave ||
      state.isOvertime ||
      state.waveElapsedSec + TIME_EPSILON >= state.waveDurationSec
    ) {
      beginWaveOutroInPlace(state, events);
      return effectiveDamage;
    }

    // Spawn cutoff rule: never spawn a new enemy once within the final 2.0s of the wave.
    if (isPastSpawnCutoff(state.waveElapsedSec, state.waveDurationSec)) {
      state.enemy = null;
      state.respawnDelayRemainingSec = 0;
      return effectiveDamage;
    }

    // Brief inter-spawn gap before the next enemy steps onto the road
    state.enemy = null;
    state.respawnDelayRemainingSec = INTER_SPAWN_DELAY_SEC;
  }

  return effectiveDamage;
}

function applyStatusStackInPlace(
  state: CombatState,
  events: CombatEvent[],
  status: StatusEffectType,
): void {
  const enemy = state.enemy;
  if (!enemy || enemy.hp <= 0 || state.status !== 'fighting') return;

  switch (status) {
    case 'burn': {
      enemy.statuses.burnStacks = Math.min(BURN_MAX_STACKS, enemy.statuses.burnStacks + 1);
      enemy.statuses.burnRemainingSec = BURN_DURATION_SEC;
      events.push({
        type: 'status_applied',
        enemyInstanceId: enemy.instanceId,
        status: 'burn',
        stacks: enemy.statuses.burnStacks,
        durationSec: BURN_DURATION_SEC,
      });
      break;
    }

    case 'chill': {
      enemy.statuses.chillRemainingSec = CHILL_DURATION_SEC;
      events.push({
        type: 'status_applied',
        enemyInstanceId: enemy.instanceId,
        status: 'chill',
        stacks: 1,
        durationSec: CHILL_DURATION_SEC,
      });
      break;
    }

    case 'bleed': {
      enemy.statuses.bleedStacks = Math.min(BLEED_MAX_STACKS, enemy.statuses.bleedStacks + 1);
      enemy.statuses.bleedRemainingSec = BLEED_DURATION_SEC;
      events.push({
        type: 'status_applied',
        enemyInstanceId: enemy.instanceId,
        status: 'bleed',
        stacks: enemy.statuses.bleedStacks,
        durationSec: BLEED_DURATION_SEC,
      });
      break;
    }

    case 'shock': {
      const nextStacks = enemy.statuses.shockStacks + 1;
      enemy.statuses.shockRemainingSec = SHOCK_DURATION_SEC;
      if (nextStacks >= SHOCK_DISCHARGE_STACKS) {
        enemy.statuses.shockStacks = 0;
        enemy.statuses.shockRemainingSec = 0;
        const burstDmg = Math.max(
          1,
          Math.round(state.loadout.totalAttackDamage * SHOCK_DISCHARGE_ATK_RATIO),
        );
        state.player.specialCharge = clampCharge(
          state.player.specialCharge + SHOCK_DISCHARGE_SPECIAL_CHARGE,
        );
        events.push({
          type: 'status_applied',
          enemyInstanceId: enemy.instanceId,
          status: 'shock',
          stacks: SHOCK_DISCHARGE_STACKS,
          durationSec: 0,
        });
        events.push({
          type: 'status_tick',
          enemyInstanceId: enemy.instanceId,
          status: 'shock',
          damage: burstDmg,
          stacks: SHOCK_DISCHARGE_STACKS,
          discharged: true,
          specialChargeGain: SHOCK_DISCHARGE_SPECIAL_CHARGE,
        });
        damageEnemyInPlace(state, events, burstDmg, false, 'status');
      } else {
        enemy.statuses.shockStacks = nextStacks;
        events.push({
          type: 'status_applied',
          enemyInstanceId: enemy.instanceId,
          status: 'shock',
          stacks: nextStacks,
          durationSec: SHOCK_DURATION_SEC,
        });
      }
      break;
    }
  }
}

function rollPlayerHitStatusesInPlace(
  state: CombatState,
  rng: RngFn,
  events: CombatEvent[],
  isCrit: boolean,
  isPunish: boolean,
): void {
  const sp = state.loadout.statusProfile;
  if (!sp || !state.enemy || state.enemy.hp <= 0 || state.status !== 'fighting') return;

  if (sp.burnChance > 0 && rng() < sp.burnChance) {
    applyStatusStackInPlace(state, events, 'burn');
  }
  if (sp.chillChance > 0 && rng() < sp.chillChance) {
    applyStatusStackInPlace(state, events, 'chill');
  }
  if ((isCrit || isPunish) && sp.bleedChance > 0 && rng() < sp.bleedChance) {
    applyStatusStackInPlace(state, events, 'bleed');
  }
  if (sp.shockChance > 0 && rng() < sp.shockChance) {
    applyStatusStackInPlace(state, events, 'shock');
  }
}

function resolveBleedDamagePerStack(state: CombatState): number {
  const configured = state.loadout.statusProfile?.bleedDamagePerStack ?? 0;
  if (configured > 0) {
    return Math.max(4, configured);
  }
  return Math.max(6, Math.round(state.loadout.totalAttackDamage * 0.12));
}

function triggerBleedProcInPlace(state: CombatState, events: CombatEvent[]): void {
  const enemy = state.enemy;
  if (!enemy || enemy.hp <= 0 || enemy.statuses.bleedStacks <= 0 || state.status !== 'fighting') {
    return;
  }
  const perStack = resolveBleedDamagePerStack(state);
  const rawBleedDamage = enemy.statuses.bleedStacks * perStack;
  const sunderMult =
    enemy.sunderRemainingSec > TIME_EPSILON ? enemy.sunderDamageTakenMult : 1.0;
  const displayBleedDmg = Math.max(1, Math.round(rawBleedDamage * sunderMult));
  events.push({
    type: 'status_tick',
    enemyInstanceId: enemy.instanceId,
    status: 'bleed',
    damage: displayBleedDmg,
    stacks: enemy.statuses.bleedStacks,
  });
  damageEnemyInPlace(state, events, rawBleedDamage, false, 'status');
}

function advanceEnemyStatusesInPlace(
  state: CombatState,
  dt: number,
  events: CombatEvent[],
): void {
  const enemy = state.enemy;
  if (!enemy || enemy.hp <= 0 || state.status !== 'fighting') return;

  const st = enemy.statuses;

  // Chill decay
  if (st.chillRemainingSec > TIME_EPSILON) {
    st.chillRemainingSec = Math.max(0, roundTime(st.chillRemainingSec - dt));
  }

  // Bleed periodic DoT tick + decay
  if (st.bleedStacks > 0 && st.bleedRemainingSec > TIME_EPSILON) {
    const perStack = resolveBleedDamagePerStack(state);
    st.bleedTickAccumSec = roundTime(st.bleedTickAccumSec + dt);

    while (
      st.bleedTickAccumSec + TIME_EPSILON >= BLEED_TICK_INTERVAL_SEC &&
      state.enemy &&
      state.enemy.instanceId === enemy.instanceId &&
      state.enemy.hp > 0 &&
      state.status === 'fighting'
    ) {
      st.bleedTickAccumSec = Math.max(0, roundTime(st.bleedTickAccumSec - BLEED_TICK_INTERVAL_SEC));
      const rawBleedDmg = st.bleedStacks * perStack;
      const sunderMult =
        enemy.sunderRemainingSec > TIME_EPSILON ? enemy.sunderDamageTakenMult : 1.0;
      const displayDmg = Math.max(1, Math.round(rawBleedDmg * sunderMult));
      events.push({
        type: 'status_tick',
        enemyInstanceId: enemy.instanceId,
        status: 'bleed',
        damage: displayDmg,
        stacks: st.bleedStacks,
      });
      damageEnemyInPlace(state, events, rawBleedDmg, false, 'status');
    }

    if (state.enemy && state.enemy.instanceId === enemy.instanceId) {
      st.bleedRemainingSec = Math.max(0, roundTime(st.bleedRemainingSec - dt));
      if (st.bleedRemainingSec <= TIME_EPSILON) {
        st.bleedStacks = 0;
        st.bleedTickAccumSec = 0;
      }
    }
  } else if (st.bleedRemainingSec <= TIME_EPSILON) {
    st.bleedStacks = 0;
    st.bleedTickAccumSec = 0;
  }

  // Shock decay
  if (st.shockRemainingSec > TIME_EPSILON) {
    st.shockRemainingSec = Math.max(0, roundTime(st.shockRemainingSec - dt));
    if (st.shockRemainingSec <= TIME_EPSILON) {
      st.shockStacks = 0;
    }
  }

  // Burn periodic DoT tick + decay
  if (st.burnStacks > 0 && st.burnRemainingSec > TIME_EPSILON) {
    const tickInterval = Math.max(0.2, state.loadout.statusProfile?.burnTickIntervalSec ?? 0.5);
    const dmgPerStack = Math.max(2, state.loadout.statusProfile?.burnTickDamage ?? 3);
    st.burnTickAccumSec = roundTime(st.burnTickAccumSec + dt);

    while (
      st.burnTickAccumSec + TIME_EPSILON >= tickInterval &&
      state.enemy &&
      state.enemy.instanceId === enemy.instanceId &&
      state.enemy.hp > 0 &&
      state.status === 'fighting'
    ) {
      st.burnTickAccumSec = Math.max(0, roundTime(st.burnTickAccumSec - tickInterval));
      const burnDmg = st.burnStacks * dmgPerStack;
      const sunderMult =
        enemy.sunderRemainingSec > TIME_EPSILON ? enemy.sunderDamageTakenMult : 1.0;
      const displayBurnDmg = Math.max(1, Math.round(burnDmg * sunderMult));
      events.push({
        type: 'status_tick',
        enemyInstanceId: enemy.instanceId,
        status: 'burn',
        damage: displayBurnDmg,
        stacks: st.burnStacks,
      });
      damageEnemyInPlace(state, events, burnDmg, false, 'status');
    }

    if (state.enemy && state.enemy.instanceId === enemy.instanceId) {
      st.burnRemainingSec = Math.max(0, roundTime(st.burnRemainingSec - dt));
      if (st.burnRemainingSec <= TIME_EPSILON) {
        st.burnStacks = 0;
        st.burnTickAccumSec = 0;
      }
    }
  }
}

function executePrimaryAttackInPlace(
  state: CombatState,
  rng: RngFn,
  events: CombatEvent[],
): boolean {
  if (
    state.status !== 'fighting' ||
    state.player.attackCooldownRemainingSec > TIME_EPSILON ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON
  ) {
    return false;
  }

  state.player.attackCooldownRemainingSec = state.loadout.attackCooldownSec;
  state.player.attackCommitRemainingSec =
    state.loadout.attackCommitSec ?? PRIMARY_ATTACK_COMMIT_SEC;

  const inMelee = state.enemy !== null && state.enemy.distance <= TIME_EPSILON;
  if (!inMelee || !state.enemy) {
    events.push({
      type: 'player_attack',
      kind: 'basic',
      hit: false,
      damage: 0,
      crit: false,
      weaponArchetype: state.loadout.weaponArchetype,
    });
    return true;
  }

  const isCrit = rng() < state.loadout.critChance;
  const isPunish = state.player.punishWindowRemainingSec > TIME_EPSILON;
  let damage = state.loadout.totalAttackDamage;
  if (isCrit) {
    damage = Math.round(damage * CRIT_DAMAGE_MULTIPLIER);
  }
  if (isPunish) {
    damage = Math.round(damage * state.loadout.punishDamageMultiplier);
  }

  // Counter-Stance punishment: hitting an enemy braced in Counter-Stance with basic Attack
  // deals only 25% damage and reflects 35% of the enemy's base ATK back onto the player.
  if (state.enemy.counterStanceRemainingSec > TIME_EPSILON) {
    const reducedDamage = Math.max(1, Math.round(damage * COUNTER_STANCE_DAMAGE_DEALT_RATIO));
    const reflectedRaw = Math.max(
      1,
      Math.round(state.enemy.attackDamage * COUNTER_STANCE_REFLECT_RATIO),
    );
    const reflectRes = applyDamageToPlayerInPlace(
      state.player,
      reflectedRaw,
      state.loadout.armorMitigation,
    );
    state.player.defenseStreak = 0;

    events.push({
      type: 'player_attack',
      kind: 'basic',
      hit: true,
      damage: reducedDamage,
      crit: false,
      weaponArchetype: state.loadout.weaponArchetype,
    });
    events.push({
      type: 'counter_reflected',
      enemyInstanceId: state.enemy.instanceId,
      enemyName: state.enemy.name,
      reflectedDamage: reflectRes.mitigatedDamage,
      shieldAbsorbed: reflectRes.shieldAbsorbed,
      hpDamage: reflectRes.hpDamage,
      reducedDamageDealt: reducedDamage,
    });

    damageEnemyInPlace(state, events, reducedDamage, false, 'attack', false);

    if (state.player.hp <= 0) {
      clearHeldInputsInPlace(state.player);
      state.status = 'defeated';
      events.push({ type: 'player_defeated', waveNumber: state.waveNumber });
    }
    return true;
  }

  const chargeMult = state.loadout.chargeGainMultiplier ?? 1.0;
  state.player.specialCharge = clampCharge(
    state.player.specialCharge + Math.round((isCrit ? 24 : 18) * chargeMult),
  );
  state.player.ultimateCharge = clampCharge(
    state.player.ultimateCharge + Math.round((isCrit ? 14 : 10) * chargeMult),
  );

  let effectiveDisplayDamage = state.enemy.armorIntact
    ? Math.max(1, Math.round(damage * ARMORED_NORMAL_ATTACK_MULTIPLIER))
    : damage;
  if (state.enemy.sunderRemainingSec > TIME_EPSILON && state.enemy.sunderDamageTakenMult !== 1) {
    effectiveDisplayDamage = Math.max(
      1,
      Math.round(effectiveDisplayDamage * state.enemy.sunderDamageTakenMult),
    );
  }

  events.push({
    type: 'player_attack',
    kind: 'basic',
    hit: true,
    damage: effectiveDisplayDamage,
    crit: isCrit,
    ...(isPunish ? { isPunish: true } : {}),
    weaponArchetype: state.loadout.weaponArchetype,
  });

  damageEnemyInPlace(state, events, damage, isCrit, 'attack', isPunish);
  rollPlayerHitStatusesInPlace(state, rng, events, isCrit, isPunish);
  return true;
}

function addPlayerShieldCappedInPlace(player: PlayerCombatRuntime, amount: number): void {
  if (amount <= 0) return;
  const maxShield = Math.max(1, Math.round(player.maxHp * MAX_PLAYER_SHIELD_HP_RATIO));
  player.shield = Math.min(maxShield, player.shield + amount);
}

function applyCompanionActionsInPlace(
  state: CombatState,
  events: CombatEvent[],
  actions: readonly CompanionAction[],
): void {
  const isPunishActive = state.player.punishWindowRemainingSec > TIME_EPSILON;

  for (const action of actions) {
    switch (action.type) {
      case 'attack':
        if (
          state.enemy &&
          state.enemy.distance <= COMPANION_ATTACK_MAX_DISTANCE + TIME_EPSILON
        ) {
          const punishScaled = isPunishActive
            ? Math.max(1, Math.round(action.damage * COMPANION_PUNISH_DAMAGE_MULTIPLIER))
            : action.damage;
          const sunderMult =
            state.enemy.sunderRemainingSec > TIME_EPSILON
              ? state.enemy.sunderDamageTakenMult
              : 1.0;
          const displayDamage =
            sunderMult !== 1 ? Math.max(1, Math.round(punishScaled * sunderMult)) : punishScaled;
          const emittedAction: CompanionAction =
            displayDamage !== action.damage ? { ...action, damage: displayDamage } : action;
          events.push({ type: 'companion_action', action: emittedAction });
          damageEnemyInPlace(state, events, punishScaled, false, 'companion', isPunishActive);
          if (isPunishActive && state.enemy && state.enemy.hp > 0 && state.status === 'fighting') {
            const petStatus: StatusEffectType =
              action.companionId === 'thunder_hawk' ? 'shock' : 'burn';
            applyStatusStackInPlace(state, events, petStatus);
          }
        }
        break;
      case 'defend':
        events.push({ type: 'companion_action', action });
        addPlayerShieldCappedInPlace(state.player, action.shieldAmount);
        state.player.companionBlockWindowBonusSec = Math.max(
          state.player.companionBlockWindowBonusSec,
          action.blockWindowBonusSec,
        );
        state.player.companionBlockBuffRemainingSec = Math.max(
          state.player.companionBlockBuffRemainingSec,
          action.durationSec,
        );
        break;
      case 'heal':
        events.push({ type: 'companion_action', action });
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + action.healAmount);
        break;
    }
  }
}

function executeFlurryStrikeInPlace(
  state: CombatState,
  rng: RngFn,
  events: CombatEvent[],
  hitIndex: number,
): { damage: number; crit: boolean; isPunish: boolean } {
  const enemy = state.enemy;
  if (!enemy || enemy.hp <= 0 || enemy.distance > TIME_EPSILON || state.status !== 'fighting') {
    clearPendingFlurryInPlace(state.player);
    return { damage: 0, crit: false, isPunish: false };
  }

  const targetId = enemy.instanceId;
  const isCrit = rng() < state.loadout.critChance;
  const isPunish = state.player.punishWindowRemainingSec > TIME_EPSILON;
  let rawDamage = Math.max(
    1,
    Math.round(state.loadout.totalAttackDamage * SKIRMISHER_FLURRY_HIT_ATK_MULT),
  );
  if (isCrit) {
    rawDamage = Math.round(rawDamage * CRIT_DAMAGE_MULTIPLIER);
  }
  if (isPunish) {
    rawDamage = Math.round(rawDamage * state.loadout.punishDamageMultiplier);
  }

  const dealtDamage = damageEnemyInPlace(state, events, rawDamage, isCrit, 'ultimate', isPunish);

  let totalBleedStacks = 0;
  let bleedApplied = 0;
  if (
    state.enemy &&
    state.enemy.instanceId === targetId &&
    state.enemy.hp > 0 &&
    state.status === 'fighting'
  ) {
    applyStatusStackInPlace(state, events, 'bleed');
    rollPlayerHitStatusesInPlace(state, rng, events, isCrit, isPunish);
    totalBleedStacks = state.enemy?.statuses.bleedStacks ?? 0;
    bleedApplied = 1;
  }

  events.push({
    type: 'flurry_hit',
    source: 'ultimate_flurry',
    hitIndex,
    totalHits: SKIRMISHER_FLURRY_HIT_COUNT,
    damage: dealtDamage,
    crit: isCrit,
    isPunish,
    bleedStacksApplied: bleedApplied,
    totalBleedStacks,
    weaponArchetype: state.loadout.weaponArchetype,
  });

  return { damage: dealtDamage, crit: isCrit, isPunish };
}

function advancePendingFlurryInPlace(
  state: CombatState,
  dt: number,
  rng: RngFn,
  events: CombatEvent[],
): void {
  if (state.player.flurryHitsRemaining <= 0) return;

  if (
    state.status !== 'fighting' ||
    !state.enemy ||
    state.enemy.hp <= 0 ||
    state.enemy.distance > TIME_EPSILON ||
    (state.player.flurryTargetEnemyId !== null &&
      state.enemy.instanceId !== state.player.flurryTargetEnemyId)
  ) {
    clearPendingFlurryInPlace(state.player);
    return;
  }

  state.player.flurryTimerRemainingSec = roundTime(state.player.flurryTimerRemainingSec - dt);

  while (
    state.player.flurryHitsRemaining > 0 &&
    state.player.flurryTimerRemainingSec <= TIME_EPSILON &&
    state.status === 'fighting' &&
    state.enemy &&
    state.enemy.hp > 0 &&
    state.enemy.instanceId === state.player.flurryTargetEnemyId
  ) {
    const hitIndex = state.player.flurryNextHitIndex;
    state.player.flurryHitsRemaining -= 1;
    state.player.flurryNextHitIndex += 1;

    executeFlurryStrikeInPlace(state, rng, events, hitIndex);

    if (
      state.player.flurryHitsRemaining > 0 &&
      state.status === 'fighting' &&
      state.enemy &&
      state.enemy.hp > 0 &&
      state.enemy.instanceId === state.player.flurryTargetEnemyId
    ) {
      state.player.flurryTimerRemainingSec = roundTime(
        state.player.flurryTimerRemainingSec + SKIRMISHER_FLURRY_INTERVAL_SEC,
      );
    } else {
      clearPendingFlurryInPlace(state.player);
      break;
    }
  }
}

function applyDamageToPlayerInPlace(
  player: PlayerCombatRuntime,
  rawDamage: number,
  armorMitigation: number,
): { mitigatedDamage: number; shieldAbsorbed: number; hpDamage: number } {
  const mitigatedDamage =
    rawDamage <= 0 ? 0 : Math.max(1, Math.round(rawDamage * (1 - armorMitigation)));
  const shieldAbsorbed = Math.min(player.shield, mitigatedDamage);
  const hpDamage = mitigatedDamage - shieldAbsorbed;

  player.shield -= shieldAbsorbed;
  player.hp = Math.max(0, player.hp - hpDamage);

  return { mitigatedDamage, shieldAbsorbed, hpDamage };
}

/**
 * Phase Helper 1: Advances player cooldowns, swing commitment, guard crush stagger,
 * punish window, defend hold age, companion buff timers, and discrete buffered tap attacks.
 */
function advancePlayerTimers(
  state: CombatState,
  dt: number,
  rng: RngFn,
  events: CombatEvent[],
): DefendWindowSnapshot {
  const snapshot: DefendWindowSnapshot = {
    defendHeldBeforeTick: state.player.defendHeld,
    defendHoldElapsedBeforeTick: state.player.defendHoldElapsedSec,
  };

  const prevCommitSec = state.player.attackCommitRemainingSec;
  const prevBufferSec = state.player.defendBufferRemainingSec;
  const prevAttackCooldownSec = state.player.attackCooldownRemainingSec;
  const prevAttackBufferSec = state.player.attackBufferRemainingSec;

  state.player.attackCommitRemainingSec = Math.max(
    0,
    roundTime(state.player.attackCommitRemainingSec - dt),
  );
  state.player.defendBufferRemainingSec = Math.max(
    0,
    roundTime(state.player.defendBufferRemainingSec - dt),
  );
  state.player.attackBufferRemainingSec = Math.max(
    0,
    roundTime(state.player.attackBufferRemainingSec - dt),
  );
  state.player.attackCooldownRemainingSec = Math.max(
    0,
    roundTime(state.player.attackCooldownRemainingSec - dt),
  );
  state.player.defendCooldownRemainingSec = Math.max(
    0,
    roundTime(state.player.defendCooldownRemainingSec - dt),
  );
  state.player.guardCrushRemainingSec = Math.max(
    0,
    roundTime(state.player.guardCrushRemainingSec - dt),
  );
  state.player.punishWindowRemainingSec = Math.max(
    0,
    roundTime(state.player.punishWindowRemainingSec - dt),
  );

  if (state.player.defendHeld) {
    state.player.defendHoldElapsedSec = roundTime(state.player.defendHoldElapsedSec + dt);
    // Anti-turtle guard expiry: stance drops automatically after MAX_DEFEND_STANCE_SEC (0.50s)
    // and incurs whiff recovery if no strike was defended during the stance.
    if (state.player.defendHoldElapsedSec + TIME_EPSILON >= MAX_DEFEND_STANCE_SEC) {
      const defendedSomething = state.player.defendDefendedThisHold;
      state.player.defendHeld = false;
      state.player.defendHoldElapsedSec = 0;
      state.player.defendDefendedThisHold = false;
      if (!defendedSomething) {
        state.player.defendCooldownRemainingSec = Math.max(
          state.player.defendCooldownRemainingSec,
          DEFEND_WHIFF_COOLDOWN_SEC,
        );
      }
    }
  }

  // Execute micro-buffered Defend on the exact tick swing commitment finishes
  if (
    prevBufferSec > TIME_EPSILON &&
    state.status === 'fighting' &&
    !state.player.defendHeld &&
    state.player.attackCommitRemainingSec <= TIME_EPSILON &&
    prevCommitSec <= prevBufferSec + TIME_EPSILON &&
    state.player.guardCrushRemainingSec <= TIME_EPSILON &&
    state.player.defendCooldownRemainingSec <= TIME_EPSILON
  ) {
    state.player.defendBufferRemainingSec = 0;
    state.player.attackBufferRemainingSec = 0;
    state.player.defendHeld = true;
    state.player.defendHoldElapsedSec = Math.max(0, roundTime(dt - prevCommitSec));
    state.player.defendDefendedThisHold = false;
    snapshot.defendHeldBeforeTick = true;
    snapshot.defendHoldElapsedBeforeTick = roundTime(-prevCommitSec);
    events.push({ type: 'player_defend_start' });
  }

  if (state.player.companionBlockBuffRemainingSec > 0) {
    state.player.companionBlockBuffRemainingSec = Math.max(
      0,
      roundTime(state.player.companionBlockBuffRemainingSec - dt),
    );
    if (state.player.companionBlockBuffRemainingSec <= TIME_EPSILON) {
      state.player.companionBlockBuffRemainingSec = 0;
      state.player.companionBlockWindowBonusSec = 0;
    }
  }

  // Discrete 65ms Attack tap buffer: executes a single queued tap cleanly once cooldown ends
  // (holding Attack never auto-swings).
  if (
    prevAttackBufferSec > TIME_EPSILON &&
    state.status === 'fighting' &&
    state.player.attackCooldownRemainingSec <= TIME_EPSILON &&
    prevAttackCooldownSec <= prevAttackBufferSec + TIME_EPSILON &&
    state.player.guardCrushRemainingSec <= TIME_EPSILON &&
    state.player.defendBufferRemainingSec <= TIME_EPSILON &&
    !state.player.defendHeld
  ) {
    state.player.attackBufferRemainingSec = 0;
    executePrimaryAttackInPlace(state, rng, events);
  }

  // Advance deterministic queued Skirmisher Shadow Flurry strikes
  advancePendingFlurryInPlace(state, dt, rng, events);

  return snapshot;
}

/**
 * Phase Helper 2: Advances active companion cooldowns with the near-melee range guard
 * (`activeEnemy.distance <= 0.15`) and applies emitted actions.
 */
function advanceCompanions(
  state: CombatState,
  dt: number,
  _rng: RngFn,
  events: CombatEvent[],
): void {
  if (state.status !== 'fighting' || state.companions.companions.length === 0) return;

  const canCompanionAttack =
    state.enemy !== null && state.enemy.distance <= COMPANION_ATTACK_MAX_DISTANCE + TIME_EPSILON;
  const companionTick = tickCompanions(state.companions, dt, {
    allowAttack: canCompanionAttack,
  });
  state.companions = companionTick.state;
  if (companionTick.actions.length > 0) {
    applyCompanionActionsInPlace(state, events, companionTick.actions);
  }
}

/**
 * Phase Helper 3: Resolves an enemy strike at exact sub-frame impact timing using the
 * unified Timed Defend model:
 * - Perfect Defend (<= 0.28s + bonus): 100% negated, Punish Window, full charge, streak++
 * - Early Block (0.28s..0.48s): 60% std / 30% heavy mitigation, no Punish, no streak
 * - Instant Combo Reset (0ms lockout) after either Perfect Defend or Early Block
 * - Unblocked hit if guard was not active or expired past 0.50s
 */
function resolveEnemyStrike(
  state: CombatState,
  enemy: ActiveEnemy,
  move: EnemyMove,
  defendWindowSnapshot: DefendWindowSnapshot,
  subFrameOffsetSec: number,
  events: CombatEvent[],
): void {
  const { defendHeldBeforeTick, defendHoldElapsedBeforeTick } = defendWindowSnapshot;
  const rawImpactHoldAgeSec = roundTime(defendHoldElapsedBeforeTick + subFrameOffsetSec);
  const defendActiveAtImpact =
    defendHeldBeforeTick &&
    rawImpactHoldAgeSec >= -TIME_EPSILON &&
    rawImpactHoldAgeSec <= EARLY_BLOCK_WINDOW_SEC + TIME_EPSILON;
  const impactHoldAgeSec = Math.max(0, rawImpactHoldAgeSec);
  const scaledRawDamage = Math.max(1, Math.round(enemy.attackDamage * move.damageMultiplier));
  const isHeavyImpact = Boolean(move.heavyImpact);

  let enemyRecoveryBonusSec = 0;
  let isPerfectDefend = false;

  if (defendActiveAtImpact) {
    const perfectDefendWindowSec = computePerfectDefendWindowSec(state);
    isPerfectDefend = impactHoldAgeSec <= perfectDefendWindowSec + TIME_EPSILON;

    // Instant Combo Reset: clear active stance & recovery lockout so 2-hit combos stay responsive
    state.player.defendHeld = false;
    state.player.defendHoldElapsedSec = 0;
    state.player.defendDefendedThisHold = false;
    state.player.defendCooldownRemainingSec = 0;

    if (isPerfectDefend) {
      // Perfect Defend: 100% mitigation, enemy stagger bonus, 1.5s Punish Window, cracks Armored Poise
      enemyRecoveryBonusSec = PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC;
      state.player.punishWindowRemainingSec = PUNISH_WINDOW_DURATION_SEC;

      const chargeBonusRatio = state.loadout.perfectDodgeSpecialChargeBonusRatio ?? 0;
      const specialGain = Math.round(32 * (1 + chargeBonusRatio));
      state.player.specialCharge = clampCharge(state.player.specialCharge + specialGain);
      state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + 22);

      if (enemy.armorIntact) {
        enemy.armorIntact = false;
        events.push({
          type: 'armor_cracked',
          enemyInstanceId: enemy.instanceId,
          enemyName: enemy.name,
          by: 'parry',
        });
      }

      events.push({
        type: 'player_blocked',
        perfect: true,
        ...(isHeavyImpact ? { heavyImpact: true } : {}),
        rawDamage: scaledRawDamage,
        damageTaken: 0,
        mitigatedDamage: scaledRawDamage,
        counterDamage: 0,
        punishWindowSec: PUNISH_WINDOW_DURATION_SEC,
      });

      // Active companion synergies on Perfect Defend:
      // - Defend companions grant Parry shield (÷5 via scaleShieldGain)
      // - Heal companions accelerate heal cooldown by 0.75s
      for (const entry of state.companions.companions) {
        if (entry.companion.type === 'defend') {
          const rawParryShield =
            DEFEND_COMPANION_PARRY_SHIELD_BASE * (1 + (entry.companion.level - 1) * 0.35);
          const parryShield = scaleShieldGain(rawParryShield);
          addPlayerShieldCappedInPlace(state.player, parryShield);
          events.push({
            type: 'companion_action',
            action: {
              type: 'defend',
              companionId: entry.companion.id,
              companionInstanceId: entry.companion.instanceId,
              companionName: entry.companion.name,
              triggeredAtSec: state.companions.elapsedSec,
              reason: 'parry',
              shieldAmount: parryShield,
              blockWindowBonusSec: 0,
              durationSec: 0,
            },
          });
        } else if (entry.companion.type === 'heal') {
          entry.cooldownRemainingSec = Math.max(
            0,
            roundTime(entry.cooldownRemainingSec - HEAL_COMPANION_DODGE_CD_REDUCTION_SEC),
          );
        }
      }
    } else {
      // Forgiving Early Block (0.28s..0.48s): 60% std / 30% heavy mitigation (further reduced by Armor),
      // no Punish Window, resets defenseStreak, 0ms combo recovery lockout.
      const mitigationRatio = isHeavyImpact
        ? EARLY_BLOCK_HEAVY_MITIGATION_RATIO
        : EARLY_BLOCK_STANDARD_MITIGATION_RATIO;
      const rawChipDamage = Math.max(0, Math.round(scaledRawDamage * (1 - mitigationRatio)));

      let damageTaken = 0;
      let effectiveChip = 0;
      if (rawChipDamage > 0) {
        const chipRes = applyDamageToPlayerInPlace(
          state.player,
          rawChipDamage,
          state.loadout.armorMitigation,
        );
        effectiveChip = chipRes.mitigatedDamage;
        damageTaken = chipRes.hpDamage;
      }
      const mitigatedDamage = Math.max(0, scaledRawDamage - effectiveChip);

      state.player.specialCharge = clampCharge(state.player.specialCharge + 16);
      state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + 10);

      events.push({
        type: 'player_blocked',
        perfect: false,
        earlyBlock: true,
        ...(isHeavyImpact ? { heavyImpact: true } : {}),
        rawDamage: scaledRawDamage,
        damageTaken,
        mitigatedDamage,
        counterDamage: 0,
      });

      if (state.player.hp <= 0) {
        clearHeldInputsInPlace(state.player);
        state.status = 'defeated';
        events.push({ type: 'player_defeated', waveNumber: state.waveNumber });
      }
    }
  } else {
    // Unblocked hit (no active stance, or stance expired past 0.50s)
    const { mitigatedDamage, shieldAbsorbed, hpDamage } = applyDamageToPlayerInPlace(
      state.player,
      scaledRawDamage,
      state.loadout.armorMitigation,
    );

    state.player.specialCharge = clampCharge(state.player.specialCharge + 10);
    state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + 12);

    events.push({
      type: 'player_hit',
      rawDamage: scaledRawDamage,
      mitigatedDamage,
      shieldAbsorbed,
      hpDamage,
    });

    if (state.player.hp <= 0) {
      clearHeldInputsInPlace(state.player);
      state.status = 'defeated';
      events.push({ type: 'player_defeated', waveNumber: state.waveNumber });
    }
  }

  // Update defense streak (strictly increments on Perfect Defend; resets on Early Block or unblocked hit)
  if (state.status === 'fighting' && isPerfectDefend) {
    state.player.defenseStreak += 1;
  } else {
    state.player.defenseStreak = 0;
  }

  if (enemy.comboStep === 1) {
    enemy.comboFirstHitDefended = isPerfectDefend;
  } else if (
    enemy.comboStep === 2 &&
    enemy.comboFirstHitDefended &&
    isPerfectDefend &&
    state.status === 'fighting'
  ) {
    state.player.specialCharge = clampCharge(
      state.player.specialCharge + COMBO_MASTERY_SPECIAL_CHARGE,
    );
    state.player.ultimateCharge = clampCharge(
      state.player.ultimateCharge + COMBO_MASTERY_ULTIMATE_CHARGE,
    );
    state.player.punishWindowRemainingSec = roundTime(
      Math.max(state.player.punishWindowRemainingSec, 0) + COMBO_MASTERY_PUNISH_BONUS_SEC,
    );
    events.push({
      type: 'combo_defended',
      enemyInstanceId: enemy.instanceId,
      enemyName: enemy.name,
      specialChargeGain: COMBO_MASTERY_SPECIAL_CHARGE,
      ultimateChargeGain: COMBO_MASTERY_ULTIMATE_CHARGE,
      punishBonusSec: COMBO_MASTERY_PUNISH_BONUS_SEC,
    });
  }

  // Bleed procs whenever the enemy finishes a strike
  if (state.status === 'fighting' && state.enemy && state.enemy.instanceId === enemy.instanceId) {
    triggerBleedProcInPlace(state, events);
  }

  // Advance surviving enemy: mid-approach return, combo chain delay, Counter-Stance, or normal recovery
  if (state.status === 'fighting' && state.enemy && state.enemy.instanceId === enemy.instanceId) {
    const active = state.enemy;
    active.feintRemainingSec = 0;
    active.feintTriggered = false;

    if (active.isFiringApproachShot) {
      active.isFiringApproachShot = false;
      active.activeMove = null;
      active.comboStep = 0;
      active.comboFirstHitDefended = false;
      if (active.distance > TIME_EPSILON) {
        active.phase = 'approaching';
        active.phaseElapsedSec = 0;
        active.phaseDurationSec = 0;
      } else {
        active.phase = 'idle';
        active.phaseElapsedSec = 0;
        active.phaseDurationSec = active.firstIdleSec;
      }
      return;
    }

    const followUpMove =
      move.followUpMoveId && active.comboStep === 1
        ? active.moves.find((candidate) => candidate.id === move.followUpMoveId)
        : undefined;

    if (followUpMove) {
      const delaySec = Math.max(0.15, move.followUpDelaySec ?? DEFAULT_COMBO_FOLLOWUP_DELAY_SEC);
      active.attackIndex += 1;
      active.pendingComboMoveId = followUpMove.id;
      active.pendingComboDelayRemainingSec = delaySec;
      active.phase = 'recover';
      active.phaseElapsedSec = 0;
      active.phaseDurationSec = delaySec;
      return;
    }

    const chillMult =
      active.statuses.chillRemainingSec > TIME_EPSILON ? CHILL_RECOVERY_SLOW_MULTIPLIER : 1.0;
    const bossRecMult = computeBossRecoveryMultiplier(state.waveNumber, active.isBoss);
    active.attackIndex += 1;
    active.comboStep = 0;
    active.comboFirstHitDefended = false;
    active.pendingComboMoveId = null;
    active.pendingComboDelayRemainingSec = 0;
    active.cycleWeaponStaggerAppliedSec = 0;
    active.cyclePunishPushbackDone = false;
    active.phase = 'recover';
    active.phaseElapsedSec = 0;
    const baseRecovery = roundTime(
      move.recoverySec * bossRecMult * chillMult + enemyRecoveryBonusSec,
    );
    if (move.counterStanceSec && move.counterStanceSec > TIME_EPSILON) {
      active.counterStanceRemainingSec = move.counterStanceSec;
      active.phaseDurationSec = Math.max(baseRecovery, move.counterStanceSec);
    } else {
      active.phaseDurationSec = baseRecovery;
    }
  }
}

function startEnemyTelegraphInPlace(
  state: CombatState,
  enemy: ActiveEnemy,
  chosenMove: EnemyMove,
  events: CombatEvent[],
  options: { isApproachShot?: boolean; comboStep?: 0 | 1 | 2 } = {},
): void {
  const chillTelegraphMult =
    !enemy.isBoss && enemy.statuses.chillRemainingSec > TIME_EPSILON
      ? CHILL_NON_BOSS_TELEGRAPH_MULTIPLIER
      : 1.0;
  const bossTelegraphMult = computeBossTelegraphMultiplier(
    state.waveNumber,
    enemy.isBoss,
    enemy.isEnraged,
  );
  const effectiveTelegraphSec = roundTime(
    chosenMove.telegraphSec * bossTelegraphMult * chillTelegraphMult,
  );

  const hasValidFollowUp =
    !options.isApproachShot &&
    options.comboStep !== 2 &&
    Boolean(
      chosenMove.followUpMoveId &&
        enemy.moves.some((candidate) => candidate.id === chosenMove.followUpMoveId),
    );
  const resolvedComboStep: 0 | 1 | 2 =
    options.comboStep === 2 ? 2 : hasValidFollowUp ? 1 : 0;

  enemy.activeMove = cloneMove(chosenMove);
  enemy.currentDefenseType = chosenMove.defenseType;
  enemy.phase = 'telegraph';
  enemy.phaseElapsedSec = 0;
  enemy.phaseDurationSec = effectiveTelegraphSec;
  enemy.feintRemainingSec = 0;
  enemy.feintTriggered = false;
  enemy.windowOpenEmitted = false;
  enemy.counterStanceRemainingSec = 0;
  enemy.comboStep = resolvedComboStep;
  if (resolvedComboStep !== 2) {
    enemy.comboFirstHitDefended = false;
  }

  if (!options.isApproachShot && resolvedComboStep !== 2) {
    if (enemy.lastMoveId === chosenMove.id) {
      enemy.consecutiveSameMoveCount += 1;
    } else {
      enemy.lastMoveId = chosenMove.id;
      enemy.consecutiveSameMoveCount = 1;
    }
  }

  events.push({
    type: 'enemy_telegraph_start',
    enemyInstanceId: enemy.instanceId,
    enemyName: enemy.name,
    moveId: chosenMove.id,
    moveName: chosenMove.name,
    defenseType: chosenMove.defenseType,
    ...(chosenMove.heavyImpact ? { heavyImpact: true } : {}),
    ...(chosenMove.animVariant ? { animVariant: chosenMove.animVariant } : {}),
    telegraphSec: effectiveTelegraphSec,
    durationSec: effectiveTelegraphSec,
    ...(options.isApproachShot ? { isApproachShot: true } : {}),
    ...(resolvedComboStep === 1 || resolvedComboStep === 2
      ? { comboStep: resolvedComboStep }
      : {}),
  });

  // Reactive defend companions trigger automatically on telegraph start
  if (state.companions.companions.length > 0) {
    const telegraphRes = triggerCompanionTelegraph(state.companions);
    state.companions = telegraphRes.state;
    if (telegraphRes.actions.length > 0) {
      applyCompanionActionsInPlace(state, events, telegraphRes.actions);
    }
  }
}

/**
 * Phase Helper 4: Advances enemy approach (including optional mid-approach ranged shots),
 * arrival idle, deterministic multi-move telegraph + feint pause, 2-hit combos,
 * Counter-Stance timers, strike resolution, and recovery/stagger.
 */
function advanceEnemy(
  state: CombatState,
  dt: number,
  rng: RngFn,
  defendWindowSnapshot: DefendWindowSnapshot,
  events: CombatEvent[],
): void {
  advanceEnemyStatusesInPlace(state, dt, events);
  const enemy = state.enemy;
  if (!enemy || state.status !== 'fighting') return;

  if (enemy.enrageGuardRemainingSec > TIME_EPSILON) {
    enemy.enrageGuardRemainingSec = Math.max(0, roundTime(enemy.enrageGuardRemainingSec - dt));
  }
  if (enemy.counterStanceRemainingSec > TIME_EPSILON) {
    enemy.counterStanceRemainingSec = Math.max(0, roundTime(enemy.counterStanceRemainingSec - dt));
  }
  if (enemy.sunderRemainingSec > TIME_EPSILON) {
    enemy.sunderRemainingSec = Math.max(0, roundTime(enemy.sunderRemainingSec - dt));
    if (enemy.sunderRemainingSec <= TIME_EPSILON) {
      enemy.sunderRemainingSec = 0;
      enemy.sunderDamageTakenMult = 1.0;
      enemy.sunderAttackIntervalMult = 1.0;
    }
  }

  // Vanguard Bastion Knockdown Stun: holds enemy knocked down and unable to start or advance attacks
  if (enemy.stunRemainingSec > TIME_EPSILON) {
    const consumedStun = Math.min(enemy.stunRemainingSec, dt);
    enemy.stunRemainingSec = Math.max(0, roundTime(enemy.stunRemainingSec - dt));
    enemy.phase = 'staggered';
    enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + consumedStun);
    if (enemy.stunRemainingSec > TIME_EPSILON) {
      return;
    }
    // Stun expired: transition cleanly into normal between-move idle
    const chillMult =
      enemy.statuses.chillRemainingSec > TIME_EPSILON ? CHILL_RECOVERY_SLOW_MULTIPLIER : 1.0;
    const bossRecMult = computeBossRecoveryMultiplier(state.waveNumber, enemy.isBoss);
    enemy.phase = 'idle';
    enemy.phaseElapsedSec = 0;
    enemy.phaseDurationSec = roundTime(enemy.betweenMoveIdleSec * bossRecMult * chillMult);
    enemy.activeMove = null;
    enemy.feintRemainingSec = 0;
    enemy.feintTriggered = false;
    enemy.comboStep = 0;
    enemy.comboFirstHitDefended = false;
    enemy.pendingComboMoveId = null;
    enemy.pendingComboDelayRemainingSec = 0;
    const leftoverDt = Math.max(0, roundTime(dt - consumedStun));
    if (leftoverDt <= TIME_EPSILON) {
      return;
    }
    dt = leftoverDt;
  }

  const interAttackDt =
    enemy.sunderRemainingSec > TIME_EPSILON && enemy.sunderAttackIntervalMult > 1
      ? roundTime(dt / enemy.sunderAttackIntervalMult)
      : dt;

  switch (enemy.phase) {
    case 'approaching': {
      const approachSpeed = 1 / Math.max(0.05, enemy.approachDurationSec);
      const stepDist = approachSpeed * dt;
      enemy.distance = Math.max(0, roundTime(enemy.distance - stepDist));
      state.roadScrollDistance = roundTime(state.roadScrollDistance + stepDist);

      // Mid-approach ranged shot trigger (pauses approach cleanly while telegraphing shot)
      if (
        enemy.approachShot &&
        !enemy.approachShotFired &&
        enemy.distance <= enemy.approachShot.triggerDistance + TIME_EPSILON
      ) {
        enemy.approachShotFired = true;
        enemy.isFiringApproachShot = true;
        enemy.distance = Math.max(0.08, Math.min(enemy.distance, enemy.approachShot.triggerDistance));
        startEnemyTelegraphInPlace(state, enemy, enemy.approachShot.move, events, {
          isApproachShot: true,
        });
        break;
      }

      if (enemy.distance <= TIME_EPSILON) {
        enemy.distance = 0;
        enemy.phase = 'idle';
        enemy.phaseElapsedSec = 0;
        enemy.phaseDurationSec = enemy.firstIdleSec;
      }
      break;
    }

    case 'idle': {
      enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + interAttackDt);
      if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
        const chosenMove = cloneMove(selectNextEnemyMove(enemy, rng));
        startEnemyTelegraphInPlace(state, enemy, chosenMove, events);
      }
      break;
    }

    case 'telegraph': {
      const activeMove = enemy.activeMove ?? enemy.moves[0];
      let remainingStep = dt;

      // 1. Consume any active feint pause before advancing telegraph wind-up
      if (enemy.feintRemainingSec > TIME_EPSILON) {
        const pauseConsumed = Math.min(enemy.feintRemainingSec, remainingStep);
        enemy.feintRemainingSec = Math.max(0, roundTime(enemy.feintRemainingSec - pauseConsumed));
        remainingStep = Math.max(0, roundTime(remainingStep - pauseConsumed));
      }

      // 2. Check if a configured mid-telegraph feint pause triggers during this step
      if (
        remainingStep > TIME_EPSILON &&
        !enemy.feintTriggered &&
        activeMove.feintPauseSec !== undefined &&
        activeMove.feintPauseSec > TIME_EPSILON &&
        activeMove.feintAtProgress !== undefined
      ) {
        const feintPointSec = roundTime(
          enemy.phaseDurationSec * clampUnit(activeMove.feintAtProgress),
        );
        if (enemy.phaseElapsedSec + remainingStep + TIME_EPSILON >= feintPointSec) {
          const preFeintDt = Math.max(0, roundTime(feintPointSec - enemy.phaseElapsedSec));
          enemy.phaseElapsedSec = feintPointSec;
          remainingStep = Math.max(0, roundTime(remainingStep - preFeintDt));
          enemy.feintTriggered = true;
          enemy.feintRemainingSec = activeMove.feintPauseSec;
          events.push({
            type: 'enemy_feint_start',
            moveId: activeMove.id,
            moveName: activeMove.name,
            feintPauseSec: activeMove.feintPauseSec,
          });

          if (remainingStep > TIME_EPSILON) {
            const pauseConsumed = Math.min(enemy.feintRemainingSec, remainingStep);
            enemy.feintRemainingSec = Math.max(
              0,
              roundTime(enemy.feintRemainingSec - pauseConsumed),
            );
            remainingStep = Math.max(0, roundTime(remainingStep - pauseConsumed));
          }
        }
      }

      // 3. Advance active wind-up, emit sweet-spot window-open cue once, and resolve strike
      if (remainingStep > TIME_EPSILON) {
        const timeConsumedBeforeAdvance = roundTime(dt - remainingStep);
        const timeUntilStrike = Math.max(
          0,
          roundTime(enemy.phaseDurationSec - enemy.phaseElapsedSec),
        );
        enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + remainingStep);

        if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
          const strikeOffsetInFrame = roundTime(timeConsumedBeforeAdvance + timeUntilStrike);
          resolveEnemyStrike(
            state,
            enemy,
            activeMove,
            defendWindowSnapshot,
            strikeOffsetInFrame,
            events,
          );
        } else if (!enemy.windowOpenEmitted && enemy.feintRemainingSec <= TIME_EPSILON) {
          const remainingToStrike = roundTime(enemy.phaseDurationSec - enemy.phaseElapsedSec);
          const perfectWindowSec = computePerfectDefendWindowSec(state);
          if (remainingToStrike <= perfectWindowSec + TIME_EPSILON) {
            enemy.windowOpenEmitted = true;
            events.push({
              type: 'enemy_window_open',
              moveId: activeMove.id,
              moveName: activeMove.name,
              windowSec: perfectWindowSec,
              ...(activeMove.heavyImpact ? { heavyImpact: true } : {}),
            });
          }
        }
      }
      break;
    }

    case 'recover':
    case 'staggered': {
      const stepRecoverDt =
        enemy.phase === 'recover' && !enemy.pendingComboMoveId ? interAttackDt : dt;
      enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + stepRecoverDt);
      if (enemy.phase === 'recover' && enemy.pendingComboMoveId) {
        enemy.pendingComboDelayRemainingSec = Math.max(
          0,
          roundTime(enemy.pendingComboDelayRemainingSec - dt),
        );
      }
      if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
        if (enemy.phase === 'recover' && enemy.pendingComboMoveId) {
          const followUp = enemy.moves.find((m) => m.id === enemy.pendingComboMoveId);
          enemy.pendingComboMoveId = null;
          enemy.pendingComboDelayRemainingSec = 0;
          if (followUp) {
            startEnemyTelegraphInPlace(state, enemy, followUp, events, { comboStep: 2 });
            break;
          }
        }

        const chillMult =
          enemy.statuses.chillRemainingSec > TIME_EPSILON ? CHILL_RECOVERY_SLOW_MULTIPLIER : 1.0;
        const bossRecMult = computeBossRecoveryMultiplier(state.waveNumber, enemy.isBoss);
        enemy.phase = 'idle';
        enemy.phaseElapsedSec = 0;
        enemy.phaseDurationSec = roundTime(enemy.betweenMoveIdleSec * bossRecMult * chillMult);
        enemy.activeMove = null;
        enemy.feintRemainingSec = 0;
        enemy.feintTriggered = false;
        enemy.comboStep = 0;
        enemy.comboFirstHitDefended = false;
        enemy.pendingComboMoveId = null;
        enemy.pendingComboDelayRemainingSec = 0;
      }
      break;
    }
  }
}

/**
 * Phase Helper 5: Manages the 25s wave timer, 23s spawn cutoff, 0.25s post-kill respawn gap,
 * Finish-the-Fight overtime detection, and the 1.2s `wave_outro` -> `wave_clear` transition.
 */
function advanceWaveFlow(
  state: CombatState,
  dt: number,
  _rng: RngFn,
  events: CombatEvent[],
): void {
  if (state.status === 'wave_outro') {
    state.outroRemainingSec = Math.max(0, roundTime(state.outroRemainingSec - dt));
    if (state.outroRemainingSec <= TIME_EPSILON) {
      state.outroRemainingSec = 0;
      // Wave 10 Road Boss triggers Run Victory (offering Claim Victory or Endless Wave 11+);
      // Wave 5 Mid-Boss Champions and Endless Bosses (Wave 15, 20, 25...) flow smoothly into wave_clear!
      if (state.isBossWave && state.waveNumber === WAVES_PER_BIOME) {
        state.status = 'run_victory';
        events.push({
          type: 'run_victory',
          waveNumber: state.waveNumber,
          enemiesDefeated: state.enemiesDefeated,
        });
      } else {
        state.status = 'wave_clear';
        events.push({
          type: 'wave_clear',
          waveNumber: state.waveNumber,
          enemiesDefeated: state.enemiesDefeated,
        });
      }
    }
    return;
  }

  if (state.status !== 'fighting') {
    return;
  }

  // Boss & Mid-Boss Champion fights have no wave timer cutoff; battle continues until defeated
  if (state.isBossWave || state.isMidBossWave) {
    state.waveElapsedSec = roundTime(state.waveElapsedSec + dt);
    return;
  }

  if (!state.enemy) {
    // Gentle forward march during the 0.25s inter-spawn gap or final 2s clear road
    state.roadScrollDistance = roundTime(state.roadScrollDistance + 0.35 * dt);

    if (!state.isOvertime && !isPastSpawnCutoff(state.waveElapsedSec + dt, state.waveDurationSec)) {
      if (state.respawnDelayRemainingSec > TIME_EPSILON) {
        state.respawnDelayRemainingSec = Math.max(
          0,
          roundTime(state.respawnDelayRemainingSec - dt),
        );
      }

      if (state.respawnDelayRemainingSec <= TIME_EPSILON) {
        state.respawnDelayRemainingSec = 0;
        state.enemySpawnSeq += 1;
        const nextDef = pickNextEnemyDefinition(state.enemyQueue, state.enemySpawnSeq);
        state.enemy = instantiateEnemy(nextDef, state.enemySpawnSeq, 1.0);
      }
    }
  }

  state.waveElapsedSec = Math.min(
    state.waveDurationSec,
    roundTime(state.waveElapsedSec + dt),
  );

  if (state.waveElapsedSec + TIME_EPSILON >= state.waveDurationSec) {
    state.waveElapsedSec = state.waveDurationSec;
    state.isOvertime = true;

    // Enter wave-end outro beat immediately if no active enemy remains alive
    if (!state.enemy || state.enemy.hp <= 0) {
      beginWaveOutroInPlace(state, events);
    }
  }
}

/**
 * Creates a fresh 25-second combat wave state wired to the player's current
 * backpack loadout, companion roster, and explicit `waveEnemies` roster.
 */
export function createCombatState(
  loadout: PlayerCombatStats,
  companions: CompanionSystemState,
  waveNumber: number,
  waveEnemies: readonly EnemyDefinition[],
): CombatState {
  assertWaveEnemies(waveEnemies);

  const safeWave = Math.max(1, Math.floor(waveNumber));
  const resolvedQueue = waveEnemies.map((enemy) => ({
    ...enemy,
    moves: enemy.moves.map(cloneMove),
  }));
  const firstDef = pickNextEnemyDefinition(resolvedQueue, 1);

  return {
    waveNumber: safeWave,
    waveElapsedSec: 0,
    waveDurationSec: getWaveDurationSec(safeWave),
    isMidBossWave: Boolean(firstDef.isMidBoss),
    isBossWave: Boolean(firstDef.isBoss),
    outroRemainingSec: 0,
    respawnDelayRemainingSec: 0,
    isOvertime: false,
    status: 'fighting',
    roadScrollDistance: 0,
    enemiesDefeated: 0,
    enemySpawnSeq: 1,
    loadout: { ...loadout },
    player: {
      hp: loadout.maxHp,
      maxHp: loadout.maxHp,
      shield: 0,
      attackCooldownRemainingSec: 0,
      attackCommitRemainingSec: 0,
      attackBufferRemainingSec: 0,
      defendBufferRemainingSec: 0,
      attackHeld: false,
      defendHeld: false,
      defendHoldElapsedSec: 0,
      defendDefendedThisHold: false,
      defendCooldownRemainingSec: 0,
      guardCrushRemainingSec: 0,
      punishWindowRemainingSec: 0,
      companionBlockWindowBonusSec: 0,
      companionBlockBuffRemainingSec: 0,
      specialCharge: 0,
      ultimateCharge: 0,
      defenseStreak: 0,
      flurryHitsRemaining: 0,
      flurryNextHitIndex: 0,
      flurryTimerRemainingSec: 0,
      flurryTargetEnemyId: null,
    },
    enemy: instantiateEnemy(firstDef, 1, 1.0),
    enemyQueue: resolvedQueue,
    companions: {
      elapsedSec: 0,
      companions: companions.companions.map((entry) => ({
        companion: { ...entry.companion },
        cooldownRemainingSec: entry.companion.cooldownSec,
        triggerCount: 0,
        lastTriggeredAtSec: null,
      })),
    },
  };
}

/**
 * Purely synchronizes updated backpack loadout stats into live combat state,
 * preserving the player's current HP percentage when `maxHp` scales up or down.
 */
export function syncCombatLoadout(
  state: CombatState,
  nextLoadout: PlayerCombatStats,
): CombatState {
  const next = cloneCombatState(state);
  const prevMaxHp = next.player.maxHp;

  next.loadout = { ...nextLoadout };
  next.player.maxHp = nextLoadout.maxHp;

  if (next.player.hp <= 0) {
    next.player.hp = 0;
  } else if (prevMaxHp > 0 && prevMaxHp !== nextLoadout.maxHp) {
    const ratio = next.player.hp / prevMaxHp;
    next.player.hp = Math.min(nextLoadout.maxHp, Math.max(1, Math.round(ratio * nextLoadout.maxHp)));
  } else {
    next.player.hp = Math.min(nextLoadout.maxHp, next.player.hp);
  }

  return next;
}

/**
 * Purely synchronizes the active companion roster into combat while preserving
 * cooldown timers for companions already participating in the wave.
 */
export function syncCombatCompanions(
  state: CombatState,
  roster: CompanionSystemState,
): CombatState {
  const next = cloneCombatState(state);
  const existingById = new Map(
    next.companions.companions.map((entry) => [entry.companion.instanceId, entry]),
  );

  next.companions = {
    elapsedSec: next.companions.elapsedSec,
    companions: roster.companions.map((entry) => {
      const prior = existingById.get(entry.companion.instanceId);
      if (prior) {
        return {
          ...prior,
          companion: { ...entry.companion },
        };
      }
      return {
        companion: { ...entry.companion },
        cooldownRemainingSec: entry.companion.cooldownSec,
        triggerCount: 0,
        lastTriggeredAtSec: null,
      };
    }),
  };

  return next;
}

/**
 * Creates a clean next-wave (`waveNumber + 1`) combat state with full player HP,
 * zero temporary shield, and reset attack/defend cooldowns using explicit `waveEnemies`.
 */
export function startNextWave(
  prevState: CombatState,
  loadout: PlayerCombatStats,
  companions: CompanionSystemState,
  waveEnemies: readonly EnemyDefinition[],
): CombatState {
  return createCombatState(loadout, companions, prevState.waveNumber + 1, waveEnemies);
}

/**
 * Sandbox/testing helper that finishes the current wave immediately and enters
 * the 1.2s `wave_outro` beat so the full outro -> chest loot flow can be previewed.
 */
export function forceWaveOutro(state: CombatState): CombatStepResult {
  if (state.status !== 'fighting') {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];

  if (next.enemy && next.enemy.hp > 0) {
    const defeated = next.enemy;
    defeated.hp = 0;
    next.enemiesDefeated += 1;
    events.push({
      type: 'enemy_defeated',
      enemyInstanceId: defeated.instanceId,
      enemyName: defeated.name,
      archetype: defeated.archetype,
    });
  }

  next.waveElapsedSec = next.waveDurationSec;
  beginWaveOutroInPlace(next, events);
  return { state: next, events };
}

/**
 * Spawns a specific or next queued enemy directly into the combat road (used by
 * sandbox playtesting controls and deterministic tests).
 */
export function spawnCombatEnemy(
  state: CombatState,
  definition?: EnemyDefinition,
  initialDistance: number = 0.4,
): CombatState {
  const next = cloneCombatState(state);
  if (next.status !== 'fighting') {
    next.status = 'fighting';
    next.outroRemainingSec = 0;
    if (next.player.hp <= 0) {
      next.player.hp = next.player.maxHp;
    }
  }
  next.respawnDelayRemainingSec = 0;
  next.enemySpawnSeq += 1;
  const enemyDef = definition ?? pickNextEnemyDefinition(next.enemyQueue, next.enemySpawnSeq);
  next.enemy = instantiateEnemy(enemyDef, next.enemySpawnSeq, initialDistance);
  return next;
}

/**
 * Advances combat simulation by `dt` seconds (clamped to `MAX_COMBAT_DT_SEC`)
 * by orchestrating focused pure phase helpers.
 */
export function tickCombat(
  state: CombatState,
  dt: number,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (!Number.isFinite(dt) || dt < 0) {
    throw new RangeError(`tickCombat expects finite non-negative dt, received: ${dt}`);
  }

  if (dt === 0) {
    return { state, events: [] };
  }

  const effectiveDt = Math.min(dt, MAX_COMBAT_DT_SEC);

  if (state.status === 'wave_outro') {
    const next = cloneCombatState(state);
    const events: CombatEvent[] = [];
    advanceWaveFlow(next, effectiveDt, rng, events);
    return { state: next, events };
  }

  if (state.status !== 'fighting') {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];

  const defendSnapshot = advancePlayerTimers(next, effectiveDt, rng, events);
  if (next.status !== 'fighting') {
    return { state: next, events };
  }

  advanceCompanions(next, effectiveDt, rng, events);
  advanceEnemy(next, effectiveDt, rng, defendSnapshot, events);
  advanceWaveFlow(next, effectiveDt, rng, events);

  return { state: next, events };
}

/**
 * Presses and holds the single Defend control.
 * Rejected during active swing commitment (`attackCommitRemainingSec > 0`),
 * Guard Crush stagger, or post-defend recovery cooldown.
 */
export function pressPlayerDefend(state: CombatState): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON ||
    state.player.defendCooldownRemainingSec > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  // Tight 45ms micro input buffer: captures Defend pressed on the final sliver of swing commitment
  // while continuing to reject early greedy commits (> 45ms remaining).
  if (state.player.attackCommitRemainingSec > TIME_EPSILON) {
    if (state.player.attackCommitRemainingSec <= DEFEND_INPUT_BUFFER_SEC + TIME_EPSILON) {
      const next = cloneCombatState(state);
      next.player.defendBufferRemainingSec = DEFEND_INPUT_BUFFER_SEC;
      next.player.attackBufferRemainingSec = 0;
      return { state: next, events: [] };
    }
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  next.player.defendHeld = true;
  next.player.defendHoldElapsedSec = 0;
  next.player.defendDefendedThisHold = false;
  next.player.defendBufferRemainingSec = 0;
  next.player.attackBufferRemainingSec = 0;

  return {
    state: next,
    events: [{ type: 'player_defend_start' }],
  };
}

/**
 * Releases a held Defend stance (or cancels a pending 45ms buffered Defend press).
 * Applies a brief `0.18s` recovery cooldown if no strike was defended during an active hold.
 */
export function releasePlayerDefend(state: CombatState): CombatStepResult {
  if (!state.player.defendHeld) {
    if (state.player.defendBufferRemainingSec > TIME_EPSILON) {
      const next = cloneCombatState(state);
      next.player.defendBufferRemainingSec = 0;
      return { state: next, events: [] };
    }
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const defendedSomething = next.player.defendDefendedThisHold;
  next.player.defendHeld = false;
  next.player.defendHoldElapsedSec = 0;
  next.player.defendDefendedThisHold = false;

  if (!defendedSomething) {
    next.player.defendCooldownRemainingSec = Math.max(
      next.player.defendCooldownRemainingSec,
      DEFEND_RELEASE_RECOVERY_COOLDOWN_SEC,
    );
  }

  return { state: next, events: [] };
}

/**
 * Deprecated legacy wrapper retained for compatibility: executes at most ONE
 * discrete attack (or 65ms tail-end buffer) on press and never auto-swings while held.
 */
export function setPlayerAttackHeld(
  state: CombatState,
  held: boolean,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (state.player.attackHeld === held) {
    return { state, events: [] };
  }

  if (!held) {
    const next = cloneCombatState(state);
    next.player.attackHeld = false;
    return { state: next, events: [] };
  }

  const attackRes = triggerPlayerAttack(state, rng);
  const next = attackRes.state === state ? cloneCombatState(state) : attackRes.state;
  next.player.attackHeld = true;
  return { state: next, events: attackRes.events };
}

/**
 * Safely releases held combat inputs and pending micro-buffers without penalty
 * on window blur, pause, bag open, or wave transitions.
 */
export function clearPlayerHeldInputs(state: CombatState): CombatState {
  if (
    !state.player.attackHeld &&
    !state.player.defendHeld &&
    state.player.defendBufferRemainingSec <= TIME_EPSILON &&
    state.player.attackBufferRemainingSec <= TIME_EPSILON
  ) {
    return state;
  }
  const next = cloneCombatState(state);
  clearHeldInputsInPlace(next.player);
  return next;
}

/**
 * Triggers a discrete primary weapon Attack (with weapon-scaled active swing commitment).
 * Tapping within the final `ATTACK_INPUT_BUFFER_SEC` (65ms) of attack cooldown queues
 * the next swing cleanly; earlier frantic mashing (> 65ms remaining) is ignored.
 * Rejected while holding Guard or staggered by Guard Crush.
 */
export function triggerPlayerAttack(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  if (state.player.attackCooldownRemainingSec > TIME_EPSILON) {
    if (state.player.attackCooldownRemainingSec <= ATTACK_INPUT_BUFFER_SEC + TIME_EPSILON) {
      const next = cloneCombatState(state);
      next.player.attackBufferRemainingSec = ATTACK_INPUT_BUFFER_SEC;
      return { state: next, events: [] };
    }
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  next.player.attackBufferRemainingSec = 0;
  const events: CombatEvent[] = [];
  executePrimaryAttackInPlace(next, rng, events);
  return { state: next, events };
}

function resolveSpecialBonusEffect(archetype: WeaponVisualArchetype): SpecialBonusEffect {
  switch (archetype) {
    case 'dagger':
      return 'twin_rend';
    case 'sword':
      return 'crescent_wave';
    case 'axe':
      return 'cleave_rend';
    case 'warhammer':
      return 'earth_shock';
    case 'greatsword':
      return 'obsidian_cleave';
    case 'arcane_staff':
      return 'tri_rune_barrage';
    case 'unarmed':
    default:
      return 'iron_impact';
  }
}

/**
 * Fires the player's Special heavy strike when `specialCharge >= 100` and an
 * enemy is in melee range. Sets `0.24s` swing commitment, applies `1.5x` Punish
 * damage when active, emits `special_cast`, and staggers the enemy.
 */
export function triggerPlayerSpecial(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.specialCharge < MAX_CHARGE ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON ||
    !state.enemy ||
    state.enemy.distance > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];
  const heroClassId: HeroClassId = next.loadout.heroClassId ?? 'vanguard';
  const weaponArchetype = next.loadout.weaponArchetype;
  const weaponId = next.loadout.primaryWeaponId ?? weaponArchetype;

  const chargeMult = next.loadout.chargeGainMultiplier ?? 1.0;
  next.player.specialCharge = 0;
  next.player.ultimateCharge = clampCharge(
    next.player.ultimateCharge + Math.round(15 * chargeMult),
  );
  next.player.attackCooldownRemainingSec = Math.max(
    next.player.attackCooldownRemainingSec,
    next.loadout.attackCooldownSec,
  );
  next.player.attackCommitRemainingSec = Math.max(
    next.player.attackCommitRemainingSec,
    SPECIAL_ATTACK_COMMIT_SEC,
    next.loadout.attackCommitSec ?? PRIMARY_ATTACK_COMMIT_SEC,
  );

  const isCrit = rng() < next.loadout.critChance;
  const isPunish = next.player.punishWindowRemainingSec > TIME_EPSILON;
  let damage = Math.round(next.loadout.totalAttackDamage * SPECIAL_DAMAGE_MULTIPLIER);
  if (isCrit) {
    damage = Math.round(damage * CRIT_DAMAGE_MULTIPLIER);
  }
  if (isPunish) {
    damage = Math.round(damage * next.loadout.punishDamageMultiplier);
  }

  const targetId = next.enemy!.instanceId;
  const shatteredCounter = next.enemy!.counterStanceRemainingSec > TIME_EPSILON;
  if (shatteredCounter) {
    next.enemy!.counterStanceRemainingSec = 0;
    events.push({
      type: 'counter_shattered',
      enemyInstanceId: next.enemy!.instanceId,
      enemyName: next.enemy!.name,
      by: 'special',
    });
  }

  const sunderDisplayMult =
    next.enemy!.sunderRemainingSec > TIME_EPSILON ? next.enemy!.sunderDamageTakenMult : 1.0;
  const displayDamage =
    sunderDisplayMult !== 1 ? Math.max(1, Math.round(damage * sunderDisplayMult)) : damage;

  events.push({
    type: 'player_attack',
    kind: 'special',
    hit: true,
    damage: displayDamage,
    crit: isCrit,
    ...(isPunish ? { isPunish: true } : {}),
    weaponArchetype,
  });

  const dealtDamage = damageEnemyInPlace(next, events, damage, isCrit, 'special', isPunish);
  events.push({
    type: 'special_cast',
    weaponId,
    weaponArchetype,
    heroClassId,
    damage: dealtDamage,
    isCrit,
    isPunish,
    bonusEffect: resolveSpecialBonusEffect(weaponArchetype),
  });

  if (next.enemy && next.enemy.instanceId === targetId) {
    triggerBleedProcInPlace(next, events);
    rollPlayerHitStatusesInPlace(next, rng, events, isCrit, isPunish);
  }

  // Stagger surviving enemy (Bosses resist Special telegraph interruption so Phase 2 stays threatening)
  if (next.enemy && next.enemy.instanceId === targetId) {
    if (!next.enemy.isBoss || shatteredCounter) {
      next.enemy.phase = 'staggered';
      next.enemy.phaseElapsedSec = 0;
      next.enemy.phaseDurationSec = Math.max(SPECIAL_STAGGER_SEC, COUNTER_SHATTER_STAGGER_SEC);
      next.enemy.activeMove = null;
      next.enemy.feintRemainingSec = 0;
      next.enemy.feintTriggered = false;
      next.enemy.pendingComboMoveId = null;
      next.enemy.pendingComboDelayRemainingSec = 0;
      next.enemy.comboStep = 0;
      next.enemy.comboFirstHitDefended = false;
    } else if (next.enemy.phase !== 'telegraph') {
      next.enemy.phase = 'staggered';
      next.enemy.phaseElapsedSec = 0;
      next.enemy.phaseDurationSec = roundTime(SPECIAL_STAGGER_SEC * 0.45);
      next.enemy.pendingComboMoveId = null;
      next.enemy.pendingComboDelayRemainingSec = 0;
      next.enemy.comboStep = 0;
      next.enemy.comboFirstHitDefended = false;
    }
  }

  return { state: next, events };
}

/**
 * Fires the Hero Class's signature Ultimate ability when `ultimateCharge >= 100`
 * and an enemy is in melee range:
 * - Vanguard: *Bastion Knockdown* (3.8x ATK burst, breaks poise/interrupts wind-ups, opens Punish, 2.2s std / 1.4s Boss stun)
 * - Skirmisher: *Shadow Flurry* (5 rapid strikes over ~0.48s; every hit rolls Crit/Punish and applies +1 Bleed stack)
 * - Runesmith: *Lightning Strike* (3.5x ATK sky-bolt + 6.0s Sunder debuff: +25% damage taken & +35% time between enemy attacks)
 */
export function triggerPlayerUltimate(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.ultimateCharge < MAX_CHARGE ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON ||
    !state.enemy ||
    state.enemy.distance > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];
  const heroClassId: HeroClassId = next.loadout.heroClassId ?? 'vanguard';
  const weaponArchetype = next.loadout.weaponArchetype;

  clearPendingFlurryInPlace(next.player);
  next.player.ultimateCharge = 0;
  next.player.attackCooldownRemainingSec = Math.max(
    next.player.attackCooldownRemainingSec,
    next.loadout.attackCooldownSec,
  );
  next.player.attackCommitRemainingSec = Math.max(
    next.player.attackCommitRemainingSec,
    heroClassId === 'skirmisher' ? SKIRMISHER_FLURRY_COMMIT_SEC : SPECIAL_ATTACK_COMMIT_SEC,
  );

  // Grant protective barrier on Ultimate activation (Slice 4.7 ÷5 shield scale: 5% Max HP, min 1)
  const shieldGain = Math.max(1, Math.round(next.loadout.maxHp * ULTIMATE_SHIELD_HP_RATIO));
  addPlayerShieldCappedInPlace(next.player, shieldGain);

  const targetId = next.enemy!.instanceId;
  const shatteredCounter = next.enemy!.counterStanceRemainingSec > TIME_EPSILON;
  if (shatteredCounter) {
    next.enemy!.counterStanceRemainingSec = 0;
    events.push({
      type: 'counter_shattered',
      enemyInstanceId: next.enemy!.instanceId,
      enemyName: next.enemy!.name,
      by: 'ultimate',
    });
  }

  if (heroClassId === 'skirmisher') {
    // Skirmisher — Shadow Flurry: Hit 0 lands immediately; Hits 1..4 tick sequentially every 0.12s (0.48s span)
    const firstHit = executeFlurryStrikeInPlace(next, rng, events, 0);
    events.push({
      type: 'player_attack',
      kind: 'ultimate',
      hit: true,
      damage: firstHit.damage,
      crit: firstHit.crit,
      ...(firstHit.isPunish ? { isPunish: true } : {}),
      shieldGain,
      weaponArchetype,
    });
    events.push({
      type: 'ultimate_cast',
      heroClassId: 'skirmisher',
      abilityName: 'Shadow Flurry',
      weaponArchetype,
      damage: firstHit.damage,
      crit: firstHit.crit,
      isPunish: firstHit.isPunish,
      shieldGain,
      flurryTotalHits: SKIRMISHER_FLURRY_HIT_COUNT,
    });

    if (next.enemy && next.enemy.instanceId === targetId && next.enemy.hp > 0 && next.status === 'fighting') {
      next.player.flurryHitsRemaining = SKIRMISHER_FLURRY_HIT_COUNT - 1;
      next.player.flurryNextHitIndex = 1;
      next.player.flurryTimerRemainingSec = SKIRMISHER_FLURRY_INTERVAL_SEC;
      next.player.flurryTargetEnemyId = targetId;
    }

    return { state: next, events };
  }

  if (heroClassId === 'runesmith') {
    // Runesmith — Gilded Lightning Strike: 3.5x ATK burst + 6.0s Sunder (+25% DMG taken, +35% inter-attack time)
    const isCrit = rng() < next.loadout.critChance;
    const isPunish = next.player.punishWindowRemainingSec > TIME_EPSILON;
    let rawDamage = Math.round(next.loadout.totalAttackDamage * RUNESMITH_ULTIMATE_ATK_MULT);
    if (isCrit) {
      rawDamage = Math.round(rawDamage * CRIT_DAMAGE_MULTIPLIER);
    }
    if (isPunish) {
      rawDamage = Math.round(rawDamage * next.loadout.punishDamageMultiplier);
    }

    const dealtDamage = damageEnemyInPlace(next, events, rawDamage, isCrit, 'ultimate', isPunish);
    events.push({
      type: 'player_attack',
      kind: 'ultimate',
      hit: true,
      damage: dealtDamage,
      crit: isCrit,
      ...(isPunish ? { isPunish: true } : {}),
      shieldGain,
      weaponArchetype,
    });
    events.push({
      type: 'ultimate_cast',
      heroClassId: 'runesmith',
      abilityName: 'Lightning Strike',
      weaponArchetype,
      damage: dealtDamage,
      crit: isCrit,
      isPunish,
      shieldGain,
      debuffDurationSec: RUNESMITH_SUNDER_DURATION_SEC,
      damageTakenMult: RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT,
      attackIntervalMult: RUNESMITH_SUNDER_ATTACK_INTERVAL_MULT,
    });

    if (next.enemy && next.enemy.instanceId === targetId && next.enemy.hp > 0 && next.status === 'fighting') {
      next.enemy.sunderRemainingSec = RUNESMITH_SUNDER_DURATION_SEC;
      next.enemy.sunderDamageTakenMult = RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT;
      next.enemy.sunderAttackIntervalMult = RUNESMITH_SUNDER_ATTACK_INTERVAL_MULT;
      triggerBleedProcInPlace(next, events);
      rollPlayerHitStatusesInPlace(next, rng, events, isCrit, isPunish);
    }

    return { state: next, events };
  }

  // Vanguard (default) — Bastion Knockdown: 3.8x ATK burst, breaks poise & telegraphs, opens Punish, 2.2s / 1.4s Boss stun
  const isCrit = rng() < next.loadout.critChance;
  const isPunish = next.player.punishWindowRemainingSec > TIME_EPSILON;
  let rawDamage = Math.round(next.loadout.totalAttackDamage * VANGUARD_ULTIMATE_ATK_MULT);
  if (isCrit) {
    rawDamage = Math.round(rawDamage * CRIT_DAMAGE_MULTIPLIER);
  }
  if (isPunish) {
    rawDamage = Math.round(rawDamage * next.loadout.punishDamageMultiplier);
  }

  const targetIsBoss = next.enemy!.isBoss;
  const stunDurationSec = targetIsBoss ? VANGUARD_STUN_BOSS_SEC : VANGUARD_STUN_STANDARD_SEC;
  const dealtDamage = damageEnemyInPlace(next, events, rawDamage, isCrit, 'ultimate', isPunish);

  events.push({
    type: 'player_attack',
    kind: 'ultimate',
    hit: true,
    damage: dealtDamage,
    crit: isCrit,
    ...(isPunish ? { isPunish: true } : {}),
    shieldGain,
    weaponArchetype,
  });
  events.push({
    type: 'ultimate_cast',
    heroClassId: 'vanguard',
    abilityName: 'Bastion Knockdown',
    weaponArchetype,
    damage: dealtDamage,
    crit: isCrit,
    isPunish,
    shieldGain,
    poiseBroken: true,
    stunDurationSec,
  });

  if (next.enemy && next.enemy.instanceId === targetId && next.enemy.hp > 0 && next.status === 'fighting') {
    triggerBleedProcInPlace(next, events);
    rollPlayerHitStatusesInPlace(next, rng, events, isCrit, isPunish);
  }

  if (next.enemy && next.enemy.instanceId === targetId && next.enemy.hp > 0 && next.status === 'fighting') {
    // Unconditional poise break, telegraph/feint/combo interrupt, Punish Window & Knockdown Stun
    next.player.punishWindowRemainingSec = Math.max(
      next.player.punishWindowRemainingSec,
      PUNISH_WINDOW_DURATION_SEC,
    );
    next.enemy.stunRemainingSec = Math.max(next.enemy.stunRemainingSec, stunDurationSec);
    next.enemy.phase = 'staggered';
    next.enemy.phaseElapsedSec = 0;
    next.enemy.phaseDurationSec = Math.max(next.enemy.stunRemainingSec, stunDurationSec);
    next.enemy.activeMove = null;
    next.enemy.feintRemainingSec = 0;
    next.enemy.feintTriggered = false;
    next.enemy.windowOpenEmitted = false;
    next.enemy.isFiringApproachShot = false;
    next.enemy.pendingComboMoveId = null;
    next.enemy.pendingComboDelayRemainingSec = 0;
    next.enemy.comboStep = 0;
    next.enemy.comboFirstHitDefended = false;
  }

  return { state: next, events };
}
