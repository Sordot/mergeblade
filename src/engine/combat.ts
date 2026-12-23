import { tickCompanions, triggerCompanionTelegraph } from './companion';
import type {
  ActiveEnemy,
  CombatEvent,
  CombatState,
  CombatStepResult,
  CompanionAction,
  CompanionSystemState,
  EnemyDefinition,
  PlayerCombatRuntime,
  PlayerCombatStats,
  RngFn,
} from './types';

export const WAVE_DURATION_SEC = 25;
export const MAX_COMBAT_DT_SEC = 0.1;
export const PERFECT_DEFEND_THRESHOLD_SEC = 0.16;
export const DEFEND_RECOVERY_COOLDOWN_SEC = 0.45;
export const NORMAL_DEFEND_SUCCESS_COOLDOWN_SEC = 0.18;
export const NORMAL_BLOCK_MITIGATION_RATIO = 0.85;
export const CRIT_DAMAGE_MULTIPLIER = 1.75;
export const SPECIAL_DAMAGE_MULTIPLIER = 2.2;
export const ULTIMATE_DAMAGE_MULTIPLIER = 3.8;
export const SPECIAL_STAGGER_SEC = 0.65;
export const ULTIMATE_STAGGER_SEC = 1.1;
export const ULTIMATE_SHIELD_HP_RATIO = 0.25;
export const MAX_CHARGE = 100;

const TIME_EPSILON = 1e-9;

const FALLBACK_WAVE_ENEMIES: readonly EnemyDefinition[] = [
  {
    id: 'road_bandit',
    name: 'Road Bandit',
    archetype: 'bandit',
    maxHp: 75,
    attackDamage: 14,
    approachSpeed: 0.44,
    idleSec: 0.8,
    telegraphSec: 0.88,
    recoverSec: 0.65,
    attackPattern: ['block'],
  },
  {
    id: 'dire_boar',
    name: 'Dire Boar',
    archetype: 'boar',
    maxHp: 58,
    attackDamage: 17,
    approachSpeed: 0.58,
    idleSec: 0.7,
    telegraphSec: 0.8,
    recoverSec: 0.55,
    attackPattern: ['dodge'],
  },
  {
    id: 'iron_brute',
    name: 'Iron Brute',
    archetype: 'brute',
    maxHp: 115,
    attackDamage: 22,
    approachSpeed: 0.34,
    idleSec: 0.9,
    telegraphSec: 0.95,
    recoverSec: 0.75,
    attackPattern: ['block', 'dodge'],
  },
] as const;

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clampCharge(value: number): number {
  return Math.min(MAX_CHARGE, Math.max(0, Math.round(value)));
}

function instantiateEnemy(
  definition: EnemyDefinition,
  spawnSeq: number,
  initialDistance: number = 1.0,
): ActiveEnemy {
  const clampedDistance = Math.min(1, Math.max(0, initialDistance));
  const inMelee = clampedDistance <= TIME_EPSILON;
  const firstDefense = definition.attackPattern[0] ?? 'block';

  return {
    instanceId: `${definition.id}_${spawnSeq}`,
    definitionId: definition.id,
    name: definition.name,
    archetype: definition.archetype,
    hp: definition.maxHp,
    maxHp: definition.maxHp,
    attackDamage: definition.attackDamage,
    approachSpeed: definition.approachSpeed,
    idleSec: definition.idleSec,
    telegraphSec: definition.telegraphSec,
    recoverSec: definition.recoverSec,
    attackPattern: [...definition.attackPattern],
    distance: inMelee ? 0 : clampedDistance,
    phase: inMelee ? 'idle' : 'approaching',
    phaseElapsedSec: 0,
    phaseDurationSec: inMelee ? definition.idleSec : 0,
    attackIndex: 0,
    currentDefenseType: firstDefense,
  };
}

function pickNextEnemyDefinition(
  queue: readonly EnemyDefinition[],
  spawnSeq: number,
): EnemyDefinition {
  const source = queue.length > 0 ? queue : FALLBACK_WAVE_ENEMIES;
  return source[(spawnSeq - 1) % source.length];
}

function cloneCombatState(state: CombatState): CombatState {
  return {
    ...state,
    loadout: { ...state.loadout },
    player: { ...state.player },
    enemy: state.enemy ? { ...state.enemy, attackPattern: [...state.enemy.attackPattern] } : null,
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

function damageEnemyInPlace(
  state: CombatState,
  events: CombatEvent[],
  damage: number,
  crit: boolean,
  source: 'attack' | 'special' | 'ultimate' | 'counter' | 'companion',
): void {
  if (!state.enemy || damage <= 0) return;

  const target = state.enemy;
  target.hp = Math.max(0, target.hp - damage);

  events.push({
    type: 'enemy_damaged',
    enemyInstanceId: target.instanceId,
    damage,
    crit,
    source,
    remainingHp: target.hp,
  });

  if (target.hp <= 0) {
    events.push({
      type: 'enemy_defeated',
      enemyInstanceId: target.instanceId,
      enemyName: target.name,
      archetype: target.archetype,
    });

    state.enemiesDefeated += 1;

    // Finish-the-Fight overtime rule: once timer reaches 25s, defeating the final active enemy clears the wave.
    if (state.isOvertime || state.waveElapsedSec + TIME_EPSILON >= state.waveDurationSec) {
      state.isOvertime = true;
      state.enemy = null;
      state.status = 'wave_clear';
      events.push({
        type: 'wave_clear',
        waveNumber: state.waveNumber,
        enemiesDefeated: state.enemiesDefeated,
      });
      return;
    }

    state.enemySpawnSeq += 1;
    const nextDef = pickNextEnemyDefinition(state.enemyQueue, state.enemySpawnSeq);
    state.enemy = instantiateEnemy(nextDef, state.enemySpawnSeq, 1.0);
  }
}

function applyCompanionActionsInPlace(
  state: CombatState,
  events: CombatEvent[],
  actions: readonly CompanionAction[],
): void {
  for (const action of actions) {
    events.push({ type: 'companion_action', action });

    switch (action.type) {
      case 'attack':
        if (state.enemy) {
          damageEnemyInPlace(state, events, action.damage, false, 'companion');
        }
        break;
      case 'defend':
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
 * Creates a fresh 25-second combat wave state wired to the player's current
 * backpack loadout and companion roster.
 */
export function createCombatState(
  loadout: PlayerCombatStats,
  companions: CompanionSystemState,
  waveNumber: number = 1,
  enemyQueue: readonly EnemyDefinition[] = FALLBACK_WAVE_ENEMIES,
): CombatState {
  const safeWave = Math.max(1, Math.floor(waveNumber));
  const resolvedQueue = enemyQueue.length > 0 ? enemyQueue : FALLBACK_WAVE_ENEMIES;
  const firstDef = pickNextEnemyDefinition(resolvedQueue, 1);

  return {
    waveNumber: safeWave,
    waveElapsedSec: 0,
    waveDurationSec: WAVE_DURATION_SEC,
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
      defendActiveRemainingSec: 0,
      defendElapsedSec: 0,
      defendCooldownRemainingSec: 0,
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
    if (next.player.hp <= 0) {
      next.player.hp = next.player.maxHp;
    }
  }
  next.enemySpawnSeq += 1;
  const enemyDef = definition ?? pickNextEnemyDefinition(next.enemyQueue, next.enemySpawnSeq);
  next.enemy = instantiateEnemy(enemyDef, next.enemySpawnSeq, initialDistance);
  return next;
}

/**
 * Advances combat simulation by `dt` seconds (clamped to `MAX_COMBAT_DT_SEC`).
 *
 * "Finish the Fight" Wave Rule:
 * - When `waveElapsedSec >= waveDurationSec` (25.0s), no additional enemies spawn (`isOvertime = true`).
 * - If an enemy is currently active (`enemy !== null && enemy.hp > 0`), combat continues until
 *   that final enemy is killed, at which point `status` transitions to `'wave_clear'`.
 * - If no enemy is active when `25.0s` is reached, combat transitions immediately to `'wave_clear'`.
 */
export function tickCombat(
  state: CombatState,
  dt: number,
  _rng: RngFn = Math.random,
): CombatStepResult {
  if (!Number.isFinite(dt) || dt < 0) {
    throw new RangeError(`tickCombat expects finite non-negative dt, received: ${dt}`);
  }

  if (state.status !== 'fighting' || dt === 0) {
    return { state, events: [] };
  }

  const effectiveDt = Math.min(dt, MAX_COMBAT_DT_SEC);
  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];

  // Snapshot defend state at start of tick for frame-exact strike resolution
  const defendRemainingBeforeTick = next.player.defendActiveRemainingSec;
  const defendElapsedBeforeTick = next.player.defendElapsedSec;

  // 1. Advance player timers
  next.player.attackCooldownRemainingSec = Math.max(
    0,
    roundTime(next.player.attackCooldownRemainingSec - effectiveDt),
  );
  next.player.defendCooldownRemainingSec = Math.max(
    0,
    roundTime(next.player.defendCooldownRemainingSec - effectiveDt),
  );

  if (next.player.defendActiveRemainingSec > 0) {
    next.player.defendElapsedSec = roundTime(next.player.defendElapsedSec + effectiveDt);
    next.player.defendActiveRemainingSec = Math.max(
      0,
      roundTime(next.player.defendActiveRemainingSec - effectiveDt),
    );
    if (next.player.defendActiveRemainingSec <= TIME_EPSILON) {
      next.player.defendActiveRemainingSec = 0;
      next.player.defendElapsedSec = 0;
      next.player.defendCooldownRemainingSec = Math.max(
        next.player.defendCooldownRemainingSec,
        DEFEND_RECOVERY_COOLDOWN_SEC,
      );
    }
  }

  if (next.player.companionBlockBuffRemainingSec > 0) {
    next.player.companionBlockBuffRemainingSec = Math.max(
      0,
      roundTime(next.player.companionBlockBuffRemainingSec - effectiveDt),
    );
    if (next.player.companionBlockBuffRemainingSec <= TIME_EPSILON) {
      next.player.companionBlockBuffRemainingSec = 0;
      next.player.companionBlockWindowBonusSec = 0;
    }
  }

  // 2. Tick active companions
  if (next.companions.companions.length > 0) {
    const companionTick = tickCompanions(next.companions, effectiveDt);
    next.companions = companionTick.state;
    if (companionTick.actions.length > 0) {
      applyCompanionActionsInPlace(next, events, companionTick.actions);
    }
  }

  // 3. Ensure an active enemy exists (only during normal spawning phase before overtime boundary)
  if (
    next.status === 'fighting' &&
    !next.enemy &&
    !next.isOvertime &&
    next.waveElapsedSec + effectiveDt + TIME_EPSILON < next.waveDurationSec
  ) {
    next.enemySpawnSeq += 1;
    const def = pickNextEnemyDefinition(next.enemyQueue, next.enemySpawnSeq);
    next.enemy = instantiateEnemy(def, next.enemySpawnSeq, 1.0);
  }

  // 4. Advance enemy state machine
  const enemy = next.enemy;
  if (enemy) {
    switch (enemy.phase) {
      case 'approaching': {
        const stepDist = enemy.approachSpeed * effectiveDt;
        enemy.distance = Math.max(0, roundTime(enemy.distance - stepDist));
        next.roadScrollDistance = roundTime(next.roadScrollDistance + stepDist);

        if (enemy.distance <= TIME_EPSILON) {
          enemy.distance = 0;
          enemy.phase = 'idle';
          enemy.phaseElapsedSec = 0;
          enemy.phaseDurationSec = enemy.idleSec;
        }
        break;
      }

      case 'idle': {
        enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + effectiveDt);
        if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
          const defenseType =
            enemy.attackPattern[enemy.attackIndex % enemy.attackPattern.length] ?? 'block';
          enemy.phase = 'telegraph';
          enemy.phaseElapsedSec = 0;
          enemy.phaseDurationSec = enemy.telegraphSec;
          enemy.currentDefenseType = defenseType;

          events.push({
            type: 'enemy_telegraph_start',
            enemyInstanceId: enemy.instanceId,
            enemyName: enemy.name,
            defenseType,
            durationSec: enemy.telegraphSec,
          });

          // Reactive defend companions trigger automatically on telegraph start
          if (next.companions.companions.length > 0) {
            const telegraphRes = triggerCompanionTelegraph(next.companions);
            next.companions = telegraphRes.state;
            if (telegraphRes.actions.length > 0) {
              applyCompanionActionsInPlace(next, events, telegraphRes.actions);
            }
          }
        }
        break;
      }

      case 'telegraph': {
        const strikeOffsetInFrame = Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec);
        enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + effectiveDt);

        if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
          const defendActiveAtStrike =
            defendRemainingBeforeTick > 0 &&
            strikeOffsetInFrame <= defendRemainingBeforeTick + TIME_EPSILON;
          const defendElapsedAtStrike = roundTime(defendElapsedBeforeTick + strikeOffsetInFrame);

          if (defendActiveAtStrike) {
            const isPerfect = defendElapsedAtStrike <= PERFECT_DEFEND_THRESHOLD_SEC + TIME_EPSILON;

            // Consume defend window on successful defense
            next.player.defendActiveRemainingSec = 0;
            next.player.defendElapsedSec = 0;
            next.player.defendCooldownRemainingSec = isPerfect
              ? 0
              : NORMAL_DEFEND_SUCCESS_COOLDOWN_SEC;

            if (enemy.currentDefenseType === 'block') {
              const rawDamage = enemy.attackDamage;
              const chipDamage = isPerfect
                ? 0
                : Math.max(0, Math.round(rawDamage * (1 - NORMAL_BLOCK_MITIGATION_RATIO)));
              const mitigatedDamage = rawDamage - chipDamage;

              let damageTaken = 0;
              if (chipDamage > 0) {
                const res = applyDamageToPlayerInPlace(next.player, chipDamage, 0);
                damageTaken = res.hpDamage;
              }

              const counterDamage = isPerfect
                ? Math.max(1, Math.round(next.loadout.totalAttackDamage * 0.5))
                : 0;

              next.player.specialCharge = clampCharge(
                next.player.specialCharge + (isPerfect ? 32 : 22),
              );
              next.player.ultimateCharge = clampCharge(
                next.player.ultimateCharge + (isPerfect ? 22 : 15),
              );

              events.push({
                type: 'player_blocked',
                perfect: isPerfect,
                rawDamage,
                damageTaken,
                mitigatedDamage,
                counterDamage,
              });

              if (next.player.hp <= 0) {
                next.status = 'defeated';
                events.push({ type: 'player_defeated', waveNumber: next.waveNumber });
              } else if (counterDamage > 0) {
                damageEnemyInPlace(next, events, counterDamage, false, 'counter');
              }
            } else {
              // Dodgeable attack completely evaded
              next.player.specialCharge = clampCharge(
                next.player.specialCharge + (isPerfect ? 32 : 22),
              );
              next.player.ultimateCharge = clampCharge(
                next.player.ultimateCharge + (isPerfect ? 22 : 15),
              );

              events.push({
                type: 'player_dodged',
                perfect: isPerfect,
                evadedDamage: enemy.attackDamage,
              });
            }
          } else {
            // Unblocked hit: armor mitigation -> shield first -> player HP
            const { mitigatedDamage, shieldAbsorbed, hpDamage } = applyDamageToPlayerInPlace(
              next.player,
              enemy.attackDamage,
              next.loadout.armorMitigation,
            );

            next.player.specialCharge = clampCharge(next.player.specialCharge + 10);
            next.player.ultimateCharge = clampCharge(next.player.ultimateCharge + 12);

            events.push({
              type: 'player_hit',
              rawDamage: enemy.attackDamage,
              mitigatedDamage,
              shieldAbsorbed,
              hpDamage,
            });

            if (next.player.hp <= 0) {
              next.status = 'defeated';
              events.push({ type: 'player_defeated', waveNumber: next.waveNumber });
            }
          }

          // Advance enemy to recovery if still fighting and same enemy survived
          if (
            next.status === 'fighting' &&
            next.enemy &&
            next.enemy.instanceId === enemy.instanceId
          ) {
            next.enemy.attackIndex += 1;
            next.enemy.phase = 'recover';
            next.enemy.phaseElapsedSec = 0;
            next.enemy.phaseDurationSec = next.enemy.recoverSec;
          }
        }
        break;
      }

      case 'recover':
      case 'staggered': {
        enemy.phaseElapsedSec = roundTime(enemy.phaseElapsedSec + effectiveDt);
        if (enemy.phaseElapsedSec + TIME_EPSILON >= enemy.phaseDurationSec) {
          enemy.phase = 'idle';
          enemy.phaseElapsedSec = 0;
          enemy.phaseDurationSec = enemy.idleSec;
        }
        break;
      }
    }
  }

  // 5. Advance wave countdown and apply "Finish the Fight" overtime rule
  if (next.status === 'fighting') {
    next.waveElapsedSec = Math.min(
      next.waveDurationSec,
      roundTime(next.waveElapsedSec + effectiveDt),
    );
    if (next.waveElapsedSec + TIME_EPSILON >= next.waveDurationSec) {
      next.waveElapsedSec = next.waveDurationSec;
      next.isOvertime = true;

      // Clear immediately only if no active enemy remains alive
      if (!next.enemy || next.enemy.hp <= 0) {
        next.enemy = null;
        next.status = 'wave_clear';
        events.push({
          type: 'wave_clear',
          waveNumber: next.waveNumber,
          enemiesDefeated: next.enemiesDefeated,
        });
      }
    }
  }

  return { state: next, events };
}

/**
 * Triggers the player's primary weapon Attack.
 * Deals `totalAttackDamage` (with crit roll) when the enemy is in melee range,
 * or performs a harmless approach whiff if the enemy is still far down the road.
 */
export function triggerPlayerAttack(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (state.status !== 'fighting' || state.player.attackCooldownRemainingSec > TIME_EPSILON) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const events: CombatEvent[] = [];
  next.player.attackCooldownRemainingSec = next.loadout.attackCooldownSec;

  const inMelee = next.enemy !== null && next.enemy.distance <= TIME_EPSILON;
  if (!inMelee || !next.enemy) {
    events.push({
      type: 'player_attack',
      kind: 'basic',
      hit: false,
      damage: 0,
      crit: false,
      weaponArchetype: next.loadout.weaponArchetype,
    });
    return { state: next, events };
  }

  const isCrit = rng() < next.loadout.critChance;
  const rawDamage = next.loadout.totalAttackDamage;
  const damage = isCrit ? Math.round(rawDamage * CRIT_DAMAGE_MULTIPLIER) : rawDamage;

  next.player.specialCharge = clampCharge(next.player.specialCharge + (isCrit ? 24 : 18));
  next.player.ultimateCharge = clampCharge(next.player.ultimateCharge + (isCrit ? 14 : 10));

  events.push({
    type: 'player_attack',
    kind: 'basic',
    hit: true,
    damage,
    crit: isCrit,
    weaponArchetype: next.loadout.weaponArchetype,
  });

  damageEnemyInPlace(next, events, damage, isCrit, 'attack');
  return { state: next, events };
}

/**
 * Opens the unified single-button Defend (Block / Dodge) active window,
 * scaled by `loadout.defendWindowSec` plus any active defend companion bonus.
 */
export function triggerPlayerDefend(state: CombatState): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.defendActiveRemainingSec > TIME_EPSILON ||
    state.player.defendCooldownRemainingSec > TIME_EPSILON
  ) {
    return { state, events: [] };
  }

  const next = cloneCombatState(state);
  const activeWindow = roundTime(
    next.loadout.defendWindowSec + next.player.companionBlockWindowBonusSec,
  );
  next.player.defendActiveRemainingSec = activeWindow;
  next.player.defendElapsedSec = 0;

  return { state: next, events: [] };
}

/**
 * Fires the player's Special heavy strike when `specialCharge >= 100` and an
 * enemy is in melee range. Deals ~2.2x ATK and staggers the enemy.
 */
export function triggerPlayerSpecial(
  state: CombatState,
  rng: RngFn = Math.random,
): CombatStepResult {
  if (
    state.status !== 'fighting' ||
    state.player.specialCharge < MAX_CHARGE ||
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

  const isCrit = rng() < next.loadout.critChance;
  const baseDamage = Math.round(next.loadout.totalAttackDamage * SPECIAL_DAMAGE_MULTIPLIER);
  const damage = isCrit ? Math.round(baseDamage * CRIT_DAMAGE_MULTIPLIER) : baseDamage;

  events.push({
    type: 'player_attack',
    kind: 'special',
    hit: true,
    damage,
    crit: isCrit,
    weaponArchetype: next.loadout.weaponArchetype,
  });

  const targetId = next.enemy!.instanceId;
  damageEnemyInPlace(next, events, damage, isCrit, 'special');

  // Stagger surviving enemy (interrupts telegraph or delays idle/recover)
  if (next.enemy && next.enemy.instanceId === targetId) {
    next.enemy.phase = 'staggered';
    next.enemy.phaseElapsedSec = 0;
    next.enemy.phaseDurationSec = SPECIAL_STAGGER_SEC;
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

  // Grant protective barrier on Ultimate activation
  const shieldGain = Math.max(10, Math.round(next.loadout.maxHp * ULTIMATE_SHIELD_HP_RATIO));
  next.player.shield += shieldGain;

  const isCrit = rng() < next.loadout.critChance;
  const baseDamage = Math.round(next.loadout.totalAttackDamage * ULTIMATE_DAMAGE_MULTIPLIER);
  const damage = isCrit ? Math.round(baseDamage * CRIT_DAMAGE_MULTIPLIER) : baseDamage;

  events.push({
    type: 'player_attack',
    kind: 'ultimate',
    hit: true,
    damage,
    crit: isCrit,
    weaponArchetype: next.loadout.weaponArchetype,
  });

  const targetId = next.enemy!.instanceId;
  damageEnemyInPlace(next, events, damage, isCrit, 'ultimate');

  // Full telegraph interrupt + heavy stagger on surviving enemy
  if (next.enemy && next.enemy.instanceId === targetId) {
    next.enemy.phase = 'staggered';
    next.enemy.phaseElapsedSec = 0;
    next.enemy.phaseDurationSec = ULTIMATE_STAGGER_SEC;
  }

  return { state: next, events };
}
