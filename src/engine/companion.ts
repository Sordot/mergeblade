import {
  RARITY_MULTIPLIERS,
  RARITY_ORDER,
  type AttackCompanionAction,
  type CombatSnapshot,
  type Companion,
  type CompanionAction,
  type CompanionRuntimeState,
  type CompanionSystemState,
  type CompanionTemplate,
  type CompanionTickOptions,
  type CompanionTickResult,
  type CompanionTriggerReason,
  type DefendCompanionAction,
  type HealCompanionAction,
  type Rarity,
  type RngFn,
} from './types';

const TIME_EPSILON = 1e-9;

/**
 * Maximum effective delta time processed in a single `tickCompanions` call.
 * Prevents backgrounded mobile browser tabs from burst-firing dozens of actions on resume.
 */
export const MAX_COMPANION_TICK_DT_SEC = 0.5;

export const MAX_COMPANION_LEVEL = 3;
export const COMPANION_LEVEL_SCALE_PER_LEVEL = 0.35;

/** Global shield reduction divisor (Slice 4.7: all shield gains scaled by ÷5 / 0.20x, min 1). */
export const SHIELD_GAIN_DIVISOR = 5;
export const SHIELD_GAIN_MULTIPLIER = 0.2;

/**
 * Scales any raw shield gain by ÷5 (0.20x), enforcing a floor of `1` on positive grants
 * so low-tier shield procs remain visible while cutting total shield accumulation by 5x.
 */
export function scaleShieldGain(rawShield: number): number {
  if (!Number.isFinite(rawShield) || rawShield <= 0) return 0;
  return Math.max(1, Math.round(rawShield / SHIELD_GAIN_DIVISOR));
}

export const COMPANION_RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = {
  common: 0.55,
  uncommon: 0.25,
  rare: 0.13,
  epic: 0.05,
  legendary: 0.02,
} as const;

function roundTime(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Instantiates a concrete `Companion` from a catalog `CompanionTemplate`.
 */
export function createCompanionFromTemplate(
  template: CompanionTemplate,
  rarity: Rarity,
  instanceId: string,
  level: number = 1,
): Companion {
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError(`Companion level must be a positive integer, received: ${level}`);
  }
  if (!Number.isFinite(template.cooldownSec) || template.cooldownSec <= 0) {
    throw new RangeError(
      `Companion cooldownSec must be positive, received: ${template.cooldownSec}`,
    );
  }

  return {
    id: template.id,
    instanceId,
    name: template.name,
    type: template.type,
    rarity,
    level,
    cooldownSec: template.cooldownSec,
    power: template.basePower,
  };
}

/**
 * Performs a deterministic gacha-style companion roll from `pool` using `rng`.
 * First RNG call selects rarity via `COMPANION_RARITY_WEIGHTS`; second selects a template.
 */
export function rollGachaCompanion(
  pool: readonly CompanionTemplate[],
  rng: RngFn = Math.random,
  instanceId?: string,
): Companion {
  if (pool.length === 0) {
    throw new Error('Cannot roll companion from an empty pool.');
  }

  const rarityRoll = clampUnit(rng());
  let cumulative = 0;
  let chosenRarity: Rarity = RARITY_ORDER[RARITY_ORDER.length - 1];

  for (const rarity of RARITY_ORDER) {
    cumulative += COMPANION_RARITY_WEIGHTS[rarity];
    if (rarityRoll < cumulative) {
      chosenRarity = rarity;
      break;
    }
  }

  const templateRoll = clampUnit(rng());
  const index = Math.min(pool.length - 1, Math.floor(templateRoll * pool.length));
  const template = pool[index];
  const resolvedId = instanceId ?? `companion_${template.id}_${chosenRarity}`;

  return createCompanionFromTemplate(template, chosenRarity, resolvedId, 1);
}

/**
 * Calculates scaled companion output from base `power`, `rarity`, and `level`,
 * floored cleanly at `1` so low-level support pets never output `0`.
 */
export function calculateCompanionEffectivePower(companion: Companion): number {
  const effectiveLevel = Math.max(1, companion.level);
  const levelMultiplier = 1 + (effectiveLevel - 1) * COMPANION_LEVEL_SCALE_PER_LEVEL;
  const rarityMultiplier = RARITY_MULTIPLIERS[companion.rarity];
  return Math.max(1, Math.round(companion.power * rarityMultiplier * levelMultiplier));
}

/**
 * Returns the actual combat Shield granted by a `defend` companion trigger after the
 * Slice 4.7 ÷5 shield reduction (`Math.max(1, Math.round(effectivePower / 5))`).
 */
export function calculateDefendCompanionShield(companion: Companion): number {
  return scaleShieldGain(calculateCompanionEffectivePower(companion));
}

function buildCompanionAction(
  companion: Companion,
  triggeredAtSec: number,
  reason: CompanionTriggerReason,
): CompanionAction {
  const effectivePower = calculateCompanionEffectivePower(companion);

  switch (companion.type) {
    case 'attack': {
      const action: AttackCompanionAction = {
        type: 'attack',
        companionId: companion.id,
        companionInstanceId: companion.instanceId,
        companionName: companion.name,
        triggeredAtSec,
        reason: 'interval',
        damage: effectivePower,
      };
      return action;
    }

    case 'defend': {
      // Modest support block-window extension (~+0.04s to +0.08s); shield scaled by ÷5 (min 1)
      const blockWindowBonusSec =
        Math.round(Math.min(0.08, 0.035 + effectivePower * 0.0035) * 1000) / 1000;
      const action: DefendCompanionAction = {
        type: 'defend',
        companionId: companion.id,
        companionInstanceId: companion.instanceId,
        companionName: companion.name,
        triggeredAtSec,
        reason,
        shieldAmount: scaleShieldGain(effectivePower),
        blockWindowBonusSec,
        durationSec: Math.min(companion.cooldownSec, 3.0),
      };
      return action;
    }

    case 'heal': {
      const action: HealCompanionAction = {
        type: 'heal',
        companionId: companion.id,
        companionInstanceId: companion.instanceId,
        companionName: companion.name,
        triggeredAtSec,
        reason: 'interval',
        healAmount: effectivePower,
      };
      return action;
    }
  }
}

/**
 * Initializes combat runtime state for a party of companions at `elapsedSec = 0`.
 */
export function createCompanionSystem(companions: readonly Companion[]): CompanionSystemState {
  const runtimeCompanions: CompanionRuntimeState[] = companions.map((companion) => {
    if (!Number.isFinite(companion.cooldownSec) || companion.cooldownSec <= 0) {
      throw new RangeError(
        `Companion "${companion.instanceId}" must have cooldownSec > 0, received: ${companion.cooldownSec}`,
      );
    }

    return {
      companion: { ...companion },
      cooldownRemainingSec: companion.cooldownSec,
      triggerCount: 0,
      lastTriggeredAtSec: null,
    };
  });

  return {
    elapsedSec: 0,
    companions: runtimeCompanions,
  };
}

export interface AddOrFuseCompanionResult {
  state: CompanionSystemState;
  fused: boolean;
  companion: Companion;
}

/**
 * Adds a companion to `CompanionSystemState`, or automatically fuses it into an
 * existing companion of the same template ID if `level < MAX_COMPANION_LEVEL`
 * (incrementing level +1, scaling power by +35%/level, and promoting rarity if higher).
 */
export function addOrFuseCompanion(
  state: CompanionSystemState,
  companion: Companion,
): AddOrFuseCompanionResult {
  if (!Number.isFinite(companion.cooldownSec) || companion.cooldownSec <= 0) {
    throw new RangeError(
      `Companion "${companion.instanceId}" must have cooldownSec > 0, received: ${companion.cooldownSec}`,
    );
  }

  const fuseIndex = state.companions.findIndex(
    (entry) =>
      entry.companion.id === companion.id && entry.companion.level < MAX_COMPANION_LEVEL,
  );

  if (fuseIndex >= 0) {
    let fusedCompanion: Companion = companion;
    const nextCompanions = state.companions.map((entry, idx) => {
      if (idx !== fuseIndex) {
        return { ...entry, companion: { ...entry.companion } };
      }
      const existingRank = RARITY_ORDER.indexOf(entry.companion.rarity);
      const pulledRank = RARITY_ORDER.indexOf(companion.rarity);
      const nextRarity = pulledRank > existingRank ? companion.rarity : entry.companion.rarity;
      const nextLevel = Math.min(MAX_COMPANION_LEVEL, entry.companion.level + 1);
      fusedCompanion = {
        ...entry.companion,
        rarity: nextRarity,
        level: nextLevel,
      };
      return {
        ...entry,
        companion: fusedCompanion,
      };
    });

    return {
      state: {
        elapsedSec: state.elapsedSec,
        companions: nextCompanions,
      },
      fused: true,
      companion: fusedCompanion,
    };
  }

  const addedCompanion = { ...companion };
  return {
    state: {
      elapsedSec: state.elapsedSec,
      companions: [
        ...state.companions.map((entry) => ({
          ...entry,
          companion: { ...entry.companion },
        })),
        {
          companion: addedCompanion,
          cooldownRemainingSec: companion.cooldownSec,
          triggerCount: 0,
          lastTriggeredAtSec: null,
        },
      ],
    },
    fused: false,
    companion: addedCompanion,
  };
}

/**
 * Purely adds or fuses a companion into an existing `CompanionSystemState`,
 * preserving all active companions' cooldown timers and trigger counts.
 */
export function addCompanionToSystem(
  state: CompanionSystemState,
  companion: Companion,
): CompanionSystemState {
  return addOrFuseCompanion(state, companion).state;
}

/**
 * Triggers reactive `defend` companions immediately upon an enemy telegraph if
 * they have not yet triggered or their cooldown has elapsed.
 */
export function triggerCompanionTelegraph(state: CompanionSystemState): CompanionTickResult {
  const actions: CompanionAction[] = [];

  const nextCompanions: CompanionRuntimeState[] = state.companions.map((entry) => {
    if (entry.companion.type !== 'defend') {
      return entry;
    }

    const canReact =
      entry.lastTriggeredAtSec === null || entry.cooldownRemainingSec <= TIME_EPSILON;

    if (!canReact) {
      return entry;
    }

    actions.push(buildCompanionAction(entry.companion, state.elapsedSec, 'telegraph'));

    return {
      companion: entry.companion,
      cooldownRemainingSec: entry.companion.cooldownSec,
      triggerCount: entry.triggerCount + 1,
      lastTriggeredAtSec: state.elapsedSec,
    };
  });

  return {
    state: {
      elapsedSec: state.elapsedSec,
      companions: nextCompanions,
    },
    actions,
  };
}

/**
 * Advances companion timers by `deltaSec` (clamped to `maxDeltaSec`, defaulting
 * to `MAX_COMPANION_TICK_DT_SEC`) and emits at most 1 interval trigger per companion
 * per tick so background-tab lag spikes cannot cause burst-firing on resume.
 * If `options.enemyTelegraph` is true, ready `defend` companions also react at
 * the end of the tick.
 */
export function tickCompanions(
  state: CompanionSystemState,
  deltaSec: number,
  options: CompanionTickOptions = {},
): CompanionTickResult {
  if (!Number.isFinite(deltaSec) || deltaSec < 0) {
    throw new RangeError(`deltaSec must be a finite non-negative number, received: ${deltaSec}`);
  }

  const maxStep = options.maxDeltaSec ?? MAX_COMPANION_TICK_DT_SEC;
  if (!Number.isFinite(maxStep) || maxStep <= 0) {
    throw new RangeError(`maxDeltaSec must be a finite positive number, received: ${maxStep}`);
  }

  const effectiveDt = Math.min(deltaSec, maxStep);
  const allowAttack = options.allowAttack ?? true;
  const startElapsed = state.elapsedSec;
  const endElapsed = roundTime(startElapsed + effectiveDt);

  const indexedActions: Array<{ order: number; action: CompanionAction }> = [];

  const nextCompanions: CompanionRuntimeState[] = state.companions.map((entry, idx) => {
    let cd = entry.cooldownRemainingSec;
    let triggerCount = entry.triggerCount;
    let lastTriggeredAtSec = entry.lastTriggeredAtSec;

    if (entry.companion.type === 'attack' && !allowAttack) {
      cd = roundTime(Math.max(0, cd - effectiveDt));
    } else if (effectiveDt + TIME_EPSILON >= cd) {
      const triggerTime = roundTime(startElapsed + cd);
      const overflow = Math.max(0, effectiveDt - cd);

      const action = buildCompanionAction(entry.companion, triggerTime, 'interval');
      indexedActions.push({ order: idx, action });

      triggerCount += 1;
      lastTriggeredAtSec = triggerTime;

      // Preserve sub-cooldown cadence without allowing multi-trigger burst carryover.
      cd =
        overflow < entry.companion.cooldownSec - TIME_EPSILON
          ? roundTime(entry.companion.cooldownSec - overflow)
          : entry.companion.cooldownSec;
    } else {
      cd = roundTime(Math.max(0, cd - effectiveDt));
    }

    return {
      companion: entry.companion,
      cooldownRemainingSec: cd,
      triggerCount,
      lastTriggeredAtSec,
    };
  });

  indexedActions.sort((a, b) =>
    a.action.triggeredAtSec !== b.action.triggeredAtSec
      ? a.action.triggeredAtSec - b.action.triggeredAtSec
      : a.order - b.order,
  );

  let nextState: CompanionSystemState = {
    elapsedSec: endElapsed,
    companions: nextCompanions,
  };

  const actions = indexedActions.map((item) => item.action);

  if (options.enemyTelegraph) {
    const telegraphResult = triggerCompanionTelegraph(nextState);
    nextState = telegraphResult.state;
    actions.push(...telegraphResult.actions);
  }

  return {
    state: nextState,
    actions,
  };
}

/**
 * Pure helper that applies emitted companion actions to a combat snapshot.
 */
export function applyCompanionActions(
  snapshot: CombatSnapshot,
  actions: readonly CompanionAction[],
): CombatSnapshot {
  let { playerHp, playerShield, activeBlockWindowBonusSec, enemyHp } = snapshot;
  const { playerMaxHp } = snapshot;

  for (const action of actions) {
    switch (action.type) {
      case 'attack':
        enemyHp = Math.max(0, enemyHp - action.damage);
        break;
      case 'defend':
        playerShield += action.shieldAmount;
        activeBlockWindowBonusSec = Math.max(
          activeBlockWindowBonusSec,
          action.blockWindowBonusSec,
        );
        break;
      case 'heal':
        playerHp = Math.min(playerMaxHp, playerHp + action.healAmount);
        break;
    }
  }

  return {
    playerHp,
    playerMaxHp,
    playerShield,
    activeBlockWindowBonusSec,
    enemyHp,
  };
}
