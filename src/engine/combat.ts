import { tickCompanions, triggerCompanionTelegraph } from './companion';
import type {
  ActiveEnemy,
  CombatEvent,
  CombatState,
  CombatStepResult,
  CompanionAction,
  CompanionSystemState,
  EnemyDefinition,
  EnemyMove,
  PlayerCombatRuntime,
  PlayerCombatStats,
  RngFn,
} from './types';

export const WAVE_DURATION_SEC = 25;
export const WAVE_SPAWN_CUTOFF_LEAD_SEC = 2.0;
export const WAVE_OUTRO_DURATION_SEC = 1.2;
export const INTER_SPAWN_DELAY_SEC = 0.25;
export const COMPANION_ATTACK_MAX_DISTANCE = 0.15;
export const MAX_COMBAT_DT_SEC = 0.1;
export const ARMORED_NORMAL_ATTACK_MULTIPLIER = 0.6;
export const BOSS_ENRAGE_HP_RATIO = 0.5;
export const BOSS_ENRAGE_TELEGRAPH_MULTIPLIER = 0.88;

export const PERFECT_PARRY_BASE_WINDOW_SEC = 0.18;
export const PERFECT_PARRY_MAX_WINDOW_SEC = 0.33;
export const PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC = 0.45;
export const PUNISH_WINDOW_DURATION_SEC = 1.5;
export const PUNISH_DAMAGE_MULTIPLIER = 1.5;
export const NORMAL_BLOCK_MITIGATION_RATIO = 0.85;
export const NORMAL_BLOCK_POST_COOLDOWN_SEC = 0.12;

export const DODGE_WINDOW_SEC = 0.2;
export const MAX_DODGE_WINDOW_SEC = 0.25;
export const PERFECT_DODGE_WINDOW_SEC = 0.1;
export const CLEAN_DODGE_POST_COOLDOWN_SEC = 0.15;
export const GUARD_CRUSH_STAGGER_SEC = 0.35;
export const DEFEND_RELEASE_RECOVERY_COOLDOWN_SEC = 0.18;

export const PRIMARY_ATTACK_COMMIT_SEC = 0.16;
export const SPECIAL_ATTACK_COMMIT_SEC = 0.24;

export const CRIT_DAMAGE_MULTIPLIER = 1.75;
export const SPECIAL_DAMAGE_MULTIPLIER = 2.2;
export const ULTIMATE_DAMAGE_MULTIPLIER = 3.8;
export const SPECIAL_STAGGER_SEC = 0.65;
export const ULTIMATE_STAGGER_SEC = 1.1;
export const ULTIMATE_SHIELD_HP_RATIO = 0.25;
export const MAX_CHARGE = 100;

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

function clearHeldInputsInPlace(player: PlayerCombatRuntime): void {
  player.attackHeld = false;
  player.defendHeld = false;
  player.defendHoldElapsedSec = 0;
  player.defendDefendedThisHold = false;
}

function computePerfectParryWindowSec(state: CombatState): number {
  const totalWindow = roundTime(
    PERFECT_PARRY_BASE_WINDOW_SEC +
      state.loadout.blockWindowBonusSec +
      state.player.companionBlockWindowBonusSec,
  );
  return Math.min(PERFECT_PARRY_MAX_WINDOW_SEC, totalWindow);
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
    isBoss: Boolean(definition.isBoss),
    isEnraged: false,
    armorIntact: Boolean(definition.isArmored),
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
    lastMoveId: null,
    consecutiveSameMoveCount: 0,
  };
}

function pickNextEnemyDefinition(
  queue: readonly EnemyDefinition[],
  spawnSeq: number,
): EnemyDefinition {
  assertWaveEnemies(queue);
  return queue[(spawnSeq - 1) % queue.length];
}

function selectNextEnemyMove(enemy: ActiveEnemy, rng: RngFn): EnemyMove {
  const availableMoves = enemy.moves.filter((move) => !move.enragedOnly || enemy.isEnraged);
  const moves = availableMoves.length > 0 ? availableMoves : enemy.moves;
  if (moves.length === 0) {
    throw new Error(`ActiveEnemy "${enemy.definitionId}" has no moves configured.`);
  }

  // Guaranteed signature opener on first strike of an engagement
  if (enemy.attackIndex === 0 && enemy.openerMoveId) {
    const opener = moves.find((move) => move.id === enemy.openerMoveId);
    if (opener) {
      return opener;
    }
  }

  // Deterministic anti-streak guard: avoid repeating the same move 3 times in a row when alternatives exist
  const candidates =
    moves.length > 1 && enemy.lastMoveId !== null && enemy.consecutiveSameMoveCount >= 2
      ? moves.filter((move) => move.id !== enemy.lastMoveId)
      : moves;

  const totalWeight = candidates.reduce((sum, move) => sum + Math.max(0, move.weight), 0);
  if (totalWeight <= 0) {
    return candidates[0];
  }

  const roll = clampUnit(rng()) * totalWeight;
  let cumulative = 0;
  for (const move of candidates) {
    cumulative += Math.max(0, move.weight);
    if (roll < cumulative) {
      return move;
    }
  }

  return candidates[candidates.length - 1];
}

function cloneCombatState(state: CombatState): CombatState {
  return {
    ...state,
    loadout: { ...state.loadout },
    player: { ...state.player },
    enemy: state.enemy
      ? {
          ...state.enemy,
          moves: state.enemy.moves.map(cloneMove),
          activeMove: state.enemy.activeMove ? cloneMove(state.enemy.activeMove) : null,
        }
      : null,
    enemyQueue: state.enemyQueue,
    companions: {
      elapsedSec: state.companions.elapsedSec,
      companions: state.companions.companions.map((entry) => ({
        ...entry,
        companion: { ...entry.companion },
      })),
    },
  };
}

function beginWaveOutroInPlace(state: CombatState, events: CombatEvent[]): void {
  clearHeldInputsInPlace(state.player);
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

function damageEnemyInPlace(
  state: CombatState,
  events: CombatEvent[],
  damage: number,
  crit: boolean,
  source: 'attack' | 'special' | 'ultimate' | 'counter' | 'companion',
  isPunish: boolean = false,
): void {
  if (!state.enemy || damage <= 0) return;

  const target = state.enemy;

  // Armored poise: Shieldbearer & Obsidian Warden reduce basic Attacks by 40% until cracked by Parry / Special / Ultimate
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
    }
  }

  target.hp = Math.max(0, target.hp - effectiveDamage);

  events.push({
    type: 'enemy_damaged',
    enemyInstanceId: target.instanceId,
    damage: effectiveDamage,
    crit,
    ...(isPunish ? { isPunish: true } : {}),
    source,
    remainingHp: target.hp,
  });

  // Wave 5 Boss Phase 2 Enrage at <= 50% HP
  if (
    target.isBoss &&
    !target.isEnraged &&
    target.hp > 0 &&
    target.hp <= target.maxHp * BOSS_ENRAGE_HP_RATIO
  ) {
    target.isEnraged = true;
    events.push({
      type: 'boss_enraged',
      enemyInstanceId: target.instanceId,
      enemyName: target.name,
    });
  }

  if (target.hp <= 0) {
    events.push({
      type: 'enemy_defeated',
      enemyInstanceId: target.instanceId,
      enemyName: target.name,
      archetype: target.archetype,
    });

    state.enemiesDefeated += 1;

    // Boss wave OR Finish-the-Fight overtime rule: killing the final enemy triggers the 1.2s outro beat
    if (
      state.isBossWave ||
      state.isOvertime ||
      state.waveElapsedSec + TIME_EPSILON >= state.waveDurationSec
    ) {
      beginWaveOutroInPlace(state, events);
      return;
    }

    // Spawn cutoff rule: never spawn a new enemy once within the final 2.0s of the wave.
    if (isPastSpawnCutoff(state.waveElapsedSec, state.waveDurationSec)) {
      state.enemy = null;
      state.respawnDelayRemainingSec = 0;
      return;
    }

    // Brief inter-spawn gap before the next enemy steps onto the road
    state.enemy = null;
    state.respawnDelayRemainingSec = INTER_SPAWN_DELAY_SEC;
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
  state.player.attackCommitRemainingSec = PRIMARY_ATTACK_COMMIT_SEC;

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

  state.player.specialCharge = clampCharge(state.player.specialCharge + (isCrit ? 24 : 18));
  state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + (isCrit ? 14 : 10));

  const effectiveDisplayDamage = state.enemy.armorIntact
    ? Math.max(1, Math.round(damage * ARMORED_NORMAL_ATTACK_MULTIPLIER))
    : damage;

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
  return true;
}

function applyCompanionActionsInPlace(
  state: CombatState,
  events: CombatEvent[],
  actions: readonly CompanionAction[],
): void {
  for (const action of actions) {
    switch (action.type) {
      case 'attack':
        if (
          state.enemy &&
          state.enemy.distance <= COMPANION_ATTACK_MAX_DISTANCE + TIME_EPSILON
        ) {
          events.push({ type: 'companion_action', action });
          damageEnemyInPlace(state, events, action.damage, false, 'companion');
        }
        break;
      case 'defend':
        events.push({ type: 'companion_action', action });
        state.player.shield += action.shieldAmount;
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
 * punish window, defend hold age, companion buff timers, and unified hold-to-attack.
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

  state.player.attackCommitRemainingSec = Math.max(
    0,
    roundTime(state.player.attackCommitRemainingSec - dt),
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

  // Unified Hold-to-Attack: identical cadence on mobile touch and desktop keyboard
  if (
    state.player.attackHeld &&
    state.status === 'fighting' &&
    state.enemy !== null &&
    state.enemy.distance <= TIME_EPSILON &&
    state.player.attackCooldownRemainingSec <= TIME_EPSILON &&
    state.player.guardCrushRemainingSec <= TIME_EPSILON &&
    !state.player.defendHeld
  ) {
    executePrimaryAttackInPlace(state, rng, events);
  }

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
 * Phase Helper 3: Resolves an enemy strike at exact sub-frame impact timing with distinct
 * `block_only` (Normal Block vs. Perfect Parry + 1.5x Punish Window) and `dodge_only`
 * (Tight 0.20s Dodge vs. Guard Crush on held/early guards).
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
  const impactHoldAgeSec = roundTime(defendHoldElapsedBeforeTick + subFrameOffsetSec);
  const scaledRawDamage = Math.max(1, Math.round(enemy.attackDamage * move.damageMultiplier));

  let enemyRecoveryBonusSec = 0;

  if (move.defenseType === 'block_only') {
    if (defendHeldBeforeTick) {
      const perfectParryWindowSec = computePerfectParryWindowSec(state);
      const isPerfectParry = impactHoldAgeSec <= perfectParryWindowSec + TIME_EPSILON;

      state.player.defendDefendedThisHold = true;

      if (isPerfectParry) {
        // Perfect Parry: 100% mitigation, enemy stagger bonus, 1.5s Punish Window, cracks Armored Poise
        enemyRecoveryBonusSec = PERFECT_PARRY_ENEMY_STAGGER_BONUS_SEC;
        state.player.punishWindowRemainingSec = PUNISH_WINDOW_DURATION_SEC;
        state.player.defendCooldownRemainingSec = 0;
        state.player.specialCharge = clampCharge(state.player.specialCharge + 32);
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
          rawDamage: scaledRawDamage,
          damageTaken: 0,
          mitigatedDamage: scaledRawDamage,
          counterDamage: 0,
          punishWindowSec: PUNISH_WINDOW_DURATION_SEC,
        });
      } else {
        // Normal Block: 85% mitigation (15% chip to shield -> HP), moderate charge, 0.12s post-block cooldown
        const chipDamage = Math.max(
          0,
          Math.round(scaledRawDamage * (1 - NORMAL_BLOCK_MITIGATION_RATIO)),
        );
        const mitigatedDamage = scaledRawDamage - chipDamage;

        let damageTaken = 0;
        if (chipDamage > 0) {
          const chipRes = applyDamageToPlayerInPlace(state.player, chipDamage, 0);
          damageTaken = chipRes.hpDamage;
        }

        state.player.defendCooldownRemainingSec = Math.max(
          state.player.defendCooldownRemainingSec,
          NORMAL_BLOCK_POST_COOLDOWN_SEC,
        );
        state.player.specialCharge = clampCharge(state.player.specialCharge + 18);
        state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + 12);

        events.push({
          type: 'player_blocked',
          perfect: false,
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
      // Unblocked hit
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
  } else {
    // dodge_only (Unblockable) — tight 0.20s base + capped loadout dodge bonus (<= 0.25s total)
    const effectiveDodgeWindowSec = Math.min(
      MAX_DODGE_WINDOW_SEC,
      roundTime(DODGE_WINDOW_SEC + state.loadout.dodgeWindowBonusSec),
    );
    if (defendHeldBeforeTick && impactHoldAgeSec <= effectiveDodgeWindowSec + TIME_EPSILON) {
      // Tight Dodge (0.20s window; <= 0.10s is Perfect Dodge)
      const isPerfectDodge = impactHoldAgeSec <= PERFECT_DODGE_WINDOW_SEC + TIME_EPSILON;

      // Discrete burst evasion: clear held guard stance
      state.player.defendHeld = false;
      state.player.defendHoldElapsedSec = 0;
      state.player.defendDefendedThisHold = false;
      state.player.defendCooldownRemainingSec = isPerfectDodge
        ? 0
        : CLEAN_DODGE_POST_COOLDOWN_SEC;

      state.player.specialCharge = clampCharge(
        state.player.specialCharge + (isPerfectDodge ? 25 : 15),
      );
      state.player.ultimateCharge = clampCharge(
        state.player.ultimateCharge + (isPerfectDodge ? 15 : 10),
      );

      events.push({
        type: 'player_dodged',
        perfect: isPerfectDodge,
        evadedDamage: scaledRawDamage,
      });
    } else if (defendHeldBeforeTick) {
      // Guard Crush: early/held guard shattered by unblockable attack
      const { mitigatedDamage, shieldAbsorbed, hpDamage } = applyDamageToPlayerInPlace(
        state.player,
        scaledRawDamage,
        state.loadout.armorMitigation,
      );

      state.player.defendHeld = false;
      state.player.defendHoldElapsedSec = 0;
      state.player.defendDefendedThisHold = false;
      state.player.guardCrushRemainingSec = GUARD_CRUSH_STAGGER_SEC;

      state.player.specialCharge = clampCharge(state.player.specialCharge + 10);
      state.player.ultimateCharge = clampCharge(state.player.ultimateCharge + 12);

      events.push({
        type: 'guard_crushed',
        damage: mitigatedDamage,
        shieldAbsorbed,
        hpDamage,
        moveName: move.name,
      });

      if (state.player.hp <= 0) {
        clearHeldInputsInPlace(state.player);
        state.status = 'defeated';
        events.push({ type: 'player_defeated', waveNumber: state.waveNumber });
      }
    } else {
      // Uncontested hit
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
  }

  // Advance surviving enemy into move-specific recovery (+ Perfect Parry stagger bonus if applicable)
  if (state.status === 'fighting' && state.enemy && state.enemy.instanceId === enemy.instanceId) {
    state.enemy.attackIndex += 1;
    state.enemy.phase = 'recover';
    state.enemy.phaseElapsedSec = 0;
    state.enemy.phaseDurationSec = roundTime(move.recoverySec + enemyRecoveryBonusSec);
    state.enemy.feintRemainingSec = 0;
    state.enemy.feintTriggered = false;
  }
}

/**
 * Phase Helper 4: Advances enemy approach, arrival idle, deterministic multi-move telegraph
 * with optional mid-telegraph feint pause, strike resolution, and recovery/stagger.
 */
function advanceEnemy(
  state: CombatState,
  dt: number,
  rng: RngFn,
  defendWindowSnapshot: DefendWindowSnapshot,
  events: CombatEvent[],
): void {
  const enemy = state.enemy;
  if (!enemy || state.status !== 'fighting') return;

  switch (enemy.phase) {
    case 'approaching': {
      const approachSpeed = 1 / Math.max(0.05, enemy.approachDurationSec);
      const stepDist = approachSpeed * dt;
      enemy.distance = Math.max(0, roundTime(enemy.distance - stepDist));
      state.roadScrollDistance = roundTime(state.roadScrollDistance + stepDist);

      if (enemy.distance <= TIME_EPSILON) {
        enemy.distance = 0;
        enemy.phase = 'idle';
        enemy.phaseElapsedSec = 0;
        enemy.phaseDurationSec = enemy.firstIdleSec;
      }
      break;
    }

    case 'idle': {
      enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + dt);
      if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
        const chosenMove = cloneMove(selectNextEnemyMove(enemy, rng));
        const effectiveTelegraphSec = enemy.isEnraged
          ? roundTime(chosenMove.telegraphSec * BOSS_ENRAGE_TELEGRAPH_MULTIPLIER)
          : chosenMove.telegraphSec;
        enemy.activeMove = chosenMove;
        enemy.currentDefenseType = chosenMove.defenseType;
        enemy.phase = 'telegraph';
        enemy.phaseElapsedSec = 0;
        enemy.phaseDurationSec = effectiveTelegraphSec;
        enemy.feintRemainingSec = 0;
        enemy.feintTriggered = false;

        if (enemy.lastMoveId === chosenMove.id) {
          enemy.consecutiveSameMoveCount += 1;
        } else {
          enemy.lastMoveId = chosenMove.id;
          enemy.consecutiveSameMoveCount = 1;
        }

        events.push({
          type: 'enemy_telegraph_start',
          enemyInstanceId: enemy.instanceId,
          enemyName: enemy.name,
          moveId: chosenMove.id,
          moveName: chosenMove.name,
          defenseType: chosenMove.defenseType,
          telegraphSec: effectiveTelegraphSec,
          durationSec: effectiveTelegraphSec,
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

      // 3. Advance active wind-up and resolve strike with frame-exact impact offset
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
        }
      }
      break;
    }

    case 'recover':
    case 'staggered': {
      enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + dt);
      if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
        enemy.phase = 'idle';
        enemy.phaseElapsedSec = 0;
        enemy.phaseDurationSec = enemy.betweenMoveIdleSec;
        enemy.activeMove = null;
        enemy.feintRemainingSec = 0;
        enemy.feintTriggered = false;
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
      if (state.isBossWave) {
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

  // Boss fights have no 25s timer cutoff; battle continues until Boss dies or player falls
  if (state.isBossWave) {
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
    waveDurationSec: WAVE_DURATION_SEC,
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
    state.player.attackCommitRemainingSec > TIME_EPSILON ||
    state.player.guardCrushRemainingSec > TIME_EPSILON ||
    state.player.defendCooldownRemainingSec > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  next.player.defendHeld = true;
  next.player.defendHoldElapsedSec = 0;
  next.player.defendDefendedThisHold = false;

  return {
    state: next,
    events: [{ type: 'player_defend_start' }],
  };
}

/**
 * Releases a held Defend stance. Applies a brief `0.18s` recovery cooldown if no
 * strike was defended during that hold (prevents rapid macro tapping).
 */
export function releasePlayerDefend(state: CombatState): CombatStepResult {
  if (!state.player.defendHeld) {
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
 * Sets unified hold-to-attack state (`true` on press, `false` on release).
 * When transitioning `false -> true`, attempts an immediate primary Attack so
 * single taps remain zero-latency on both mobile touch and desktop keyboard.
 */
export function setPlayerAttackHeld(
  state: CombatState,
  held: boolean,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (state.player.attackHeld === held) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];
  next.player.attackHeld = held;

  if (held) {
    executePrimaryAttackInPlace(next, rng, events);
  }

  return { state: next, events };
}

/**
 * Safely releases both held combat inputs (`attackHeld` and `defendHeld`) without
 * penalty on window blur, pause, bag open, or wave transitions.
 */
export function clearPlayerHeldInputs(state: CombatState): CombatState {
  if (!state.player.attackHeld && !state.player.defendHeld) {
    return state;
  }
  const next = cloneCombatState(state);
  clearHeldInputsInPlace(next.player);
  return next;
}

/**
 * Triggers the player's primary weapon Attack (0.16s active swing commitment).
 * Rejected while holding Guard or staggered by Guard Crush.
 */
export function triggerPlayerAttack(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.attackCooldownRemainingSec > TIME_EPSILON ||
    state.player.defendHeld ||
    state.player.guardCrushRemainingSec > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];
  executePrimaryAttackInPlace(next, rng, events);
  return { state: next, events };
}

/**
 * Fires the player's Special heavy strike when `specialCharge >= 100` and an
 * enemy is in melee range. Sets `0.24s` swing commitment, applies `1.5x` Punish
 * damage when active, and staggers the enemy.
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

  next.player.specialCharge = 0;
  next.player.ultimateCharge = clampCharge(next.player.ultimateCharge + 15);
  next.player.attackCooldownRemainingSec = Math.max(
    next.player.attackCooldownRemainingSec,
    next.loadout.attackCooldownSec,
  );
  next.player.attackCommitRemainingSec = Math.max(
    next.player.attackCommitRemainingSec,
    SPECIAL_ATTACK_COMMIT_SEC,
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

  events.push({
    type: 'player_attack',
    kind: 'special',
    hit: true,
    damage,
    crit: isCrit,
    ...(isPunish ? { isPunish: true } : {}),
    weaponArchetype: next.loadout.weaponArchetype,
  });

  const targetId = next.enemy!.instanceId;
  damageEnemyInPlace(next, events, damage, isCrit, 'special', isPunish);

  // Stagger surviving enemy (interrupts telegraph/feint or delays idle/recover)
  if (next.enemy && next.enemy.instanceId === targetId) {
    next.enemy.phase = 'staggered';
    next.enemy.phaseElapsedSec = 0;
    next.enemy.phaseDurationSec = SPECIAL_STAGGER_SEC;
    next.enemy.activeMove = null;
    next.enemy.feintRemainingSec = 0;
    next.enemy.feintTriggered = false;
  }

  return { state: next, events };
}

/**
 * Fires the player's Ultimate cleave when `ultimateCharge >= 100` and an enemy
 * is in melee range. Deals ~3.8x ATK, grants temporary shield, and interrupts telegraphs.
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

  next.player.ultimateCharge = 0;
  next.player.attackCooldownRemainingSec = Math.max(
    next.player.attackCooldownRemainingSec,
    next.loadout.attackCooldownSec,
  );
  next.player.attackCommitRemainingSec = Math.max(
    next.player.attackCommitRemainingSec,
    SPECIAL_ATTACK_COMMIT_SEC,
  );

  // Grant protective barrier on Ultimate activation
  const shieldGain = Math.max(10, Math.round(next.loadout.maxHp * ULTIMATE_SHIELD_HP_RATIO));
  next.player.shield += shieldGain;

  const isCrit = rng() < next.loadout.critChance;
  const isPunish = next.player.punishWindowRemainingSec > TIME_EPSILON;
  let damage = Math.round(next.loadout.totalAttackDamage * ULTIMATE_DAMAGE_MULTIPLIER);
  if (isCrit) {
    damage = Math.round(damage * CRIT_DAMAGE_MULTIPLIER);
  }
  if (isPunish) {
    damage = Math.round(damage * next.loadout.punishDamageMultiplier);
  }

  events.push({
    type: 'player_attack',
    kind: 'ultimate',
    hit: true,
    damage,
    crit: isCrit,
    ...(isPunish ? { isPunish: true } : {}),
    weaponArchetype: next.loadout.weaponArchetype,
  });

  const targetId = next.enemy!.instanceId;
  damageEnemyInPlace(next, events, damage, isCrit, 'ultimate', isPunish);

  // Full telegraph/feint interrupt + heavy stagger on surviving enemy
  if (next.enemy && next.enemy.instanceId === targetId) {
    next.enemy.phase = 'staggered';
    next.enemy.phaseElapsedSec = 0;
    next.enemy.phaseDurationSec = ULTIMATE_STAGGER_SEC;
    next.enemy.activeMove = null;
    next.enemy.feintRemainingSec = 0;
    next.enemy.feintTriggered = false;
  }

  return { state: next, events };
}
