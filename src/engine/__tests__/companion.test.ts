import { describe, expect, it } from 'vitest';
import { COMPANIONS_BY_ID, STARTER_COMPANIONS } from '../../data/items';
import {
  COMPANION_LEVEL_SCALE_PER_LEVEL,
  MAX_COMPANION_LEVEL,
  MAX_COMPANION_TICK_DT_SEC,
  addCompanionToSystem,
  addOrFuseCompanion,
  applyCompanionActions,
  calculateCompanionEffectivePower,
  calculateDefendCompanionShield,
  createCompanionFromTemplate,
  createCompanionSystem,
  rollGachaCompanion,
  scaleShieldGain,
  tickCompanions,
  triggerCompanionTelegraph,
  type CombatSnapshot,
  type CompanionAction,
  type CompanionSystemState,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

/** Helper to simulate multi-second combat using realistic fixed frame steps. */
function stepCompanions(
  initialState: CompanionSystemState,
  totalSec: number,
  stepSec: number = 0.5,
): { state: CompanionSystemState; actions: CompanionAction[] } {
  let state = initialState;
  const actions: CompanionAction[] = [];
  const steps = Math.round(totalSec / stepSec);

  for (let i = 0; i < steps; i++) {
    const res = tickCompanions(state, stepSec);
    state = res.state;
    actions.push(...res.actions);
  }

  return { state, actions };
}

describe('Companion Auto-Action System', () => {
  it('fires attack companion on every cooldownSec interval and applies damage', () => {
    const attacker = createCompanionFromTemplate(
      COMPANIONS_BY_ID.ember_fox,
      'common',
      'comp_atk_1',
      1,
    );
    let system = createCompanionSystem([attacker]);

    // Advance 1.5s in 0.5s steps -> below 2.0s cooldown, should not trigger yet
    let sim = stepCompanions(system, 1.5, 0.5);
    expect(sim.actions).toHaveLength(0);
    expect(sim.state.elapsedSec).toBe(1.5);
    expect(sim.state.companions[0].cooldownRemainingSec).toBe(0.5);
    system = sim.state;

    // Advance 0.5s -> reaches 2.0s, triggers once with formula-derived effective power
    const expectedAtkPower = calculateCompanionEffectivePower(attacker);
    const tick = tickCompanions(system, 0.5);
    expect(tick.actions).toHaveLength(1);
    expect(tick.actions[0]).toMatchObject({
      type: 'attack',
      companionInstanceId: 'comp_atk_1',
      triggeredAtSec: 2,
      reason: 'interval',
      damage: expectedAtkPower,
    });
    expect(tick.state.companions[0].triggerCount).toBe(1);
    system = tick.state;

    // Advance 4.5s across realistic frames -> triggers at 4.0s and 6.0s, leaving 1.5s remaining
    sim = stepCompanions(system, 4.5, 0.5);
    expect(sim.actions).toHaveLength(2);
    expect(sim.actions.map((a) => a.triggeredAtSec)).toEqual([4, 6]);
    expect(sim.state.companions[0].triggerCount).toBe(3);
    expect(sim.state.companions[0].cooldownRemainingSec).toBe(1.5);

    // Applying actions reduces enemy HP cleanly by exact emitted companion damage
    const initialEnemyHp = 50;
    const combat: CombatSnapshot = {
      playerHp: 80,
      playerMaxHp: 100,
      playerShield: 0,
      activeBlockWindowBonusSec: 0,
      enemyHp: initialEnemyHp,
    };
    const afterCombat = applyCompanionActions(combat, sim.actions);
    expect(afterCombat.enemyHp).toBe(initialEnemyHp - sim.actions.length * expectedAtkPower);
  });

  it('fires defend companion on interval or enemy telegraph without double-firing on cooldown', () => {
    const defender = createCompanionFromTemplate(
      COMPANIONS_BY_ID.aegis_golem,
      'uncommon',
      'comp_def_1',
      2,
    );
    const expectedShield = calculateDefendCompanionShield(defender);
    expect(expectedShield).toBe(scaleShieldGain(calculateCompanionEffectivePower(defender)));
    expect(expectedShield).toBe(1);

    // 1. Advance 0.5s, then 0.5s with enemy telegraph at t=1.0s before first interval
    let system = createCompanionSystem([defender]);
    system = tickCompanions(system, 0.5).state;
    const telegraphTick = tickCompanions(system, 0.5, { enemyTelegraph: true });
    expect(telegraphTick.actions).toHaveLength(1);
    expect(telegraphTick.actions[0]).toMatchObject({
      type: 'defend',
      companionInstanceId: 'comp_def_1',
      triggeredAtSec: 1,
      reason: 'telegraph',
      shieldAmount: expectedShield,
    });
    if (telegraphTick.actions[0].type === 'defend') {
      // Modest rebalanced block-window extension (+0.04s to +0.08s)
      expect(telegraphTick.actions[0].blockWindowBonusSec).toBeGreaterThanOrEqual(0.04);
      expect(telegraphTick.actions[0].blockWindowBonusSec).toBeLessThanOrEqual(0.08);
      expect(telegraphTick.actions[0].durationSec).toBeGreaterThan(0);
    }
    system = telegraphTick.state;

    // 2. Immediate second telegraph while on cooldown (4.0s) does NOT trigger
    const blockedTelegraph = triggerCompanionTelegraph(system);
    expect(blockedTelegraph.actions).toHaveLength(0);

    // 3. Advancing 4.0s across frames fires on interval at t=5.0s
    const sim = stepCompanions(system, 4.0, 0.5);
    expect(sim.actions).toHaveLength(1);
    expect(sim.actions[0]).toMatchObject({
      type: 'defend',
      triggeredAtSec: 5,
      reason: 'interval',
      shieldAmount: expectedShield,
    });

    // Apply defend action to combat snapshot
    const combat: CombatSnapshot = {
      playerHp: 60,
      playerMaxHp: 100,
      playerShield: 0,
      activeBlockWindowBonusSec: 0,
      enemyHp: 100,
    };
    const nextCombat = applyCompanionActions(combat, sim.actions);
    expect(nextCombat.playerShield).toBe(expectedShield);
    expect(nextCombat.activeBlockWindowBonusSec).toBeGreaterThan(0);
  });

  it('fires heal companion on cooldownSec and scales restoration with power, rarity, and level', () => {
    const level1Healer = createCompanionFromTemplate(
      COMPANIONS_BY_ID.moss_sprite,
      'common',
      'comp_heal_lvl1',
      1,
    );
    const level5RareHealer = createCompanionFromTemplate(
      COMPANIONS_BY_ID.moss_sprite,
      'rare',
      'comp_heal_lvl5',
      5,
    );

    const sys1 = createCompanionSystem([level1Healer]);
    const sys5 = createCompanionSystem([level5RareHealer]);

    // Tick in 0.1s increments up to 3.0s to verify floating-point stability
    let state1 = sys1;
    let state5 = sys5;
    let heal1Amount = 0;
    let heal5Amount = 0;

    for (let i = 0; i < 30; i++) {
      const res1 = tickCompanions(state1, 0.1);
      const res5 = tickCompanions(state5, 0.1);
      state1 = res1.state;
      state5 = res5.state;

      for (const action of res1.actions) {
        if (action.type === 'heal') heal1Amount += action.healAmount;
      }
      for (const action of res5.actions) {
        if (action.type === 'heal') heal5Amount += action.healAmount;
      }
    }

    expect(state1.companions[0].triggerCount).toBe(1);
    expect(state5.companions[0].triggerCount).toBe(1);
    expect(heal1Amount).toBe(calculateCompanionEffectivePower(level1Healer));
    expect(heal5Amount).toBe(calculateCompanionEffectivePower(level5RareHealer));
    expect(heal5Amount).toBeGreaterThan(heal1Amount);

    // Effective power enforces minimum floor of 1 even for fractional/zero base power
    expect(
      calculateCompanionEffectivePower({
        ...level1Healer,
        power: 0,
      }),
    ).toBe(1);

    // Applying heal clamps at playerMaxHp
    const combat: CombatSnapshot = {
      playerHp: 97,
      playerMaxHp: 100,
      playerShield: 0,
      activeBlockWindowBonusSec: 0,
      enemyHp: 100,
    };
    const healed = applyCompanionActions(combat, [
      {
        type: 'heal',
        companionId: level5RareHealer.id,
        companionInstanceId: level5RareHealer.instanceId,
        companionName: level5RareHealer.name,
        triggeredAtSec: 3,
        reason: 'interval',
        healAmount: heal5Amount,
      },
    ]);
    expect(healed.playerHp).toBe(100);
  });

  it('orders simultaneous and interleaved actions across attack, defend, and heal companions', () => {
    const party = [
      createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'atk', 1), // 2.0s
      createCompanionFromTemplate(COMPANIONS_BY_ID.moss_sprite, 'common', 'heal', 1), // 3.0s
      createCompanionFromTemplate(COMPANIONS_BY_ID.aegis_golem, 'common', 'def', 1), // 4.0s
    ];

    const system = createCompanionSystem(party);
    const { actions } = stepCompanions(system, 6.0, 0.5);

    // Expected timeline:
    // t=2: atk, t=3: heal, t=4: atk, t=4: def, t=6: atk, t=6: heal
    expect(actions.map((a) => [a.triggeredAtSec, a.type])).toEqual([
      [2, 'attack'],
      [3, 'heal'],
      [4, 'attack'],
      [4, 'defend'],
      [6, 'attack'],
      [6, 'heal'],
    ]);
  });

  it('guards against huge dt lag spikes (e.g., backgrounded mobile tab) by clamping dt and preventing burst-firing', () => {
    // 1. Standard 2.0s cooldown companion receiving a 60s background-tab lag spike
    const attacker = createCompanionFromTemplate(
      COMPANIONS_BY_ID.ember_fox,
      'common',
      'atk_spike',
      1,
    );
    const system = createCompanionSystem([attacker]);

    const afterSpike = tickCompanions(system, 60);
    expect(afterSpike.state.elapsedSec).toBe(MAX_COMPANION_TICK_DT_SEC);
    expect(afterSpike.actions).toHaveLength(0);
    expect(afterSpike.state.companions[0].cooldownRemainingSec).toBe(
      attacker.cooldownSec - MAX_COMPANION_TICK_DT_SEC,
    );

    // 2. Fast companion (0.15s cooldown) receiving a 120s lag spike still fires AT MOST ONCE
    const fastCompanion = {
      ...attacker,
      instanceId: 'fast_spike',
      cooldownSec: 0.15,
    };
    const fastSystem = createCompanionSystem([fastCompanion]);
    const fastTick = tickCompanions(fastSystem, 120);

    expect(fastTick.actions).toHaveLength(1);
    expect(fastTick.state.elapsedSec).toBe(MAX_COMPANION_TICK_DT_SEC);
    expect(fastTick.state.companions[0].triggerCount).toBe(1);
    expect(fastTick.state.companions[0].cooldownRemainingSec).toBe(0.15);
  });

  it('adds companions immutably via addCompanionToSystem without resetting existing timers', () => {
    const fox = createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'fox_1', 1);
    const sprite = createCompanionFromTemplate(
      COMPANIONS_BY_ID.moss_sprite,
      'rare',
      'sprite_1',
      1,
    );

    const initial = createCompanionSystem([fox]);
    const ticked = tickCompanions(initial, 0.5).state;
    const withSecond = addCompanionToSystem(ticked, sprite);

    expect(ticked.companions).toHaveLength(1);
    expect(withSecond.companions).toHaveLength(2);
    expect(withSecond.companions[0].cooldownRemainingSec).toBe(1.5);
    expect(withSecond.companions[1].cooldownRemainingSec).toBe(sprite.cooldownSec);
  });

  it('rolls gacha companions deterministically according to rarity weights', () => {
    const commonRoll = rollGachaCompanion(
      STARTER_COMPANIONS,
      createSequenceRng([0.1, 0.0]),
      'gacha_1',
    );
    const legendaryRoll = rollGachaCompanion(
      STARTER_COMPANIONS,
      createSequenceRng([0.99, 0.99]),
      'gacha_2',
    );

    expect(commonRoll.instanceId).toBe('gacha_1');
    expect(commonRoll.rarity).toBe('common');
    expect(commonRoll.id).toBe(STARTER_COMPANIONS[0].id);
    expect(commonRoll.level).toBe(1);

    expect(legendaryRoll.instanceId).toBe('gacha_2');
    expect(legendaryRoll.rarity).toBe('legendary');
    expect(legendaryRoll.id).toBe(STARTER_COMPANIONS[STARTER_COMPANIONS.length - 1].id);
    expect(legendaryRoll.level).toBe(1);
  });

  it('fuses duplicate companions up to Lv.3 (+35%/level) and promotes rarity if the new pull is higher', () => {
    const foxLv1 = createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'fox_1', 1);
    const foxPullRare = createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'rare', 'fox_2', 1);
    const foxPullCommon = createCompanionFromTemplate(
      COMPANIONS_BY_ID.ember_fox,
      'common',
      'fox_3',
      1,
    );

    const sys1 = createCompanionSystem([foxLv1]);
    const powerLv1 = calculateCompanionEffectivePower(foxLv1);

    // First duplicate pull fuses Lv 1 common -> Lv 2 rare (without duplicating roster slot)
    const fuse1 = addOrFuseCompanion(sys1, foxPullRare);
    expect(fuse1.fused).toBe(true);
    expect(fuse1.state.companions).toHaveLength(1);
    expect(fuse1.companion.level).toBe(2);
    expect(fuse1.companion.rarity).toBe('rare');
    expect(calculateCompanionEffectivePower(fuse1.companion)).toBeGreaterThan(powerLv1);

    // Second duplicate pull fuses Lv 2 rare -> Lv 3 rare (preserves higher rarity)
    const fuse2 = addOrFuseCompanion(fuse1.state, foxPullCommon);
    expect(fuse2.fused).toBe(true);
    expect(fuse2.state.companions).toHaveLength(1);
    expect(fuse2.companion.level).toBe(MAX_COMPANION_LEVEL);
    expect(fuse2.companion.rarity).toBe('rare');

    // Verify exact +35% per level multiplier formula on a common companion
    const lv2Common = createCompanionFromTemplate(COMPANIONS_BY_ID.ember_fox, 'common', 'c2', 2);
    expect(calculateCompanionEffectivePower(lv2Common)).toBe(
      Math.max(1, Math.round(lv2Common.power * (1 + COMPANION_LEVEL_SCALE_PER_LEVEL))),
    );
  });
});
