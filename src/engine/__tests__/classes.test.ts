import { describe, expect, it } from 'vitest';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../../data/classes';
import { ENEMIES_BY_ID, getWaveEnemyDefinitions } from '../../data/enemies';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../../data/items';
import {
  MAX_BLOCK_WINDOW_BONUS_SEC,
  MAX_PLAYER_CRIT_CHANCE,
  RUNESMITH_SUNDER_ATTACK_INTERVAL_MULT,
  RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT,
  RUNESMITH_SUNDER_DURATION_SEC,
  SKIRMISHER_FLURRY_HIT_COUNT,
  VANGUARD_STUN_BOSS_SEC,
  VANGUARD_STUN_STANDARD_SEC,
  computePlayerLoadout,
  createCombatState,
  createCompanionFromTemplate,
  createCompanionSystem,
  createDefaultMetaProfile,
  createEmptyGrid,
  createItemInstance,
  getSalvageValue,
  isHeroClassUnlocked,
  placeItem,
  pressPlayerDefend,
  recordRunVictory,
  setPlayerAttackHeld,
  spawnCombatEnemy,
  tickCombat,
  triggerPlayerAttack,
  triggerPlayerSpecial,
  triggerPlayerUltimate,
  unlockHeroClassWithKey,
  type CombatEvent,
} from '../index';

describe('Playable Hero Classes (Slice 2.5)', () => {
  it('defines 3 valid classes whose starter gear and companions all exist in the catalog', () => {
    expect(HERO_CLASSES).toHaveLength(3);
    for (const heroClass of HERO_CLASSES) {
      expect(ITEMS_BY_ID[heroClass.starterWeaponId]).toBeDefined();
      expect(ITEMS_BY_ID[heroClass.starterRelicId]).toBeDefined();
      expect(COMPANIONS_BY_ID[heroClass.starterCompanionId]).toBeDefined();
    }
    expect(HERO_CLASSES_BY_ID.vanguard.starterWeaponId).toBe('iron_sword');
    expect(HERO_CLASSES_BY_ID.vanguard.starterRelicId).toBe('bastion_idol');
    expect(HERO_CLASSES_BY_ID.vanguard.starterCompanionId).toBe('ember_fox');
  });

  it('applies Vanguard Iron Guard (+10% Max HP, +0.05s Perfect Defend window) while strictly obeying the 0.15s hard cap', () => {
    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'w1'),
      0,
      0,
      0,
    );
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.bastion_idol, 'common', 'r1'),
      1,
      2,
      0,
    );

    const baseline = computePlayerLoadout(grid);
    const vanguard = computePlayerLoadout(grid, 'vanguard');

    expect(vanguard.maxHp).toBe(Math.round(baseline.maxHp * 1.1));
    expect(vanguard.blockWindowBonusSec).toBeCloseTo(baseline.blockWindowBonusSec + 0.05, 3);

    // Hard cap compliance when stacked with huge blockWindow affixes
    let stacked = createEmptyGrid();
    for (let i = 0; i < 6; i++) {
      stacked = placeItem(
        stacked,
        createItemInstance(ITEMS_BY_ID.ember_stone, 'legendary', `blk_${i}`, [
          { type: 'blockWindow', value: 0.1, label: '+Block Window' },
        ]),
        0,
        i,
        0,
      );
    }
    const cappedVanguard = computePlayerLoadout(stacked, 'vanguard');
    expect(cappedVanguard.blockWindowBonusSec).toBe(MAX_BLOCK_WINDOW_BONUS_SEC);
    expect(cappedVanguard.blockWindowBonusSec).toBeLessThanOrEqual(0.15);
  });

  it('applies Skirmisher Shadowstep (+8% Crit capped at 0.75, +20% Special charge on Perfect Defend)', () => {
    const empty = createEmptyGrid();
    const baseline = computePlayerLoadout(empty);
    const skirmisher = computePlayerLoadout(empty, 'skirmisher');

    expect(skirmisher.critChance).toBeCloseTo(baseline.critChance + 0.08, 3);
    expect(skirmisher.perfectDodgeSpecialChargeBonusRatio).toBeCloseTo(0.2, 3);

    // Crit cap check
    let critGrid = createEmptyGrid();
    for (let i = 0; i < 6; i++) {
      critGrid = placeItem(
        critGrid,
        createItemInstance(ITEMS_BY_ID.ember_stone, 'legendary', `crt_${i}`, [
          { type: 'critChance', value: 0.25, label: '+Crit Chance' },
        ]),
        0,
        i,
        0,
      );
    }
    expect(computePlayerLoadout(critGrid, 'skirmisher').critChance).toBe(MAX_PLAYER_CRIT_CHANCE);

    // Live combat verification: Perfect Defend grants 38 Special charge for Skirmisher (Math.round(32 * 1.2)) vs 32 baseline
    const boar = ENEMIES_BY_ID.dire_boar;
    const runPerfectDefend = (loadout: ReturnType<typeof computePlayerLoadout>) => {
      let state = createCombatState(loadout, createCompanionSystem([]), 1, [boar]);
      state = spawnCombatEnemy(state, boar, 0);
      let guard = 0;
      while (state.enemy?.phase !== 'telegraph' && guard < 30) {
        state = tickCombat(state, 0.05, () => 0.1).state;
        guard += 1;
      }
      expect(state.enemy?.phase).toBe('telegraph');
      expect(state.enemy?.currentDefenseType).toBe('timed_defend');
      // Advance inside the 0.28s Perfect Defend window (~0.12s before impact)
      while (
        state.enemy?.phase === 'telegraph' &&
        state.enemy.phaseDurationSec - state.enemy.phaseElapsedSec > 0.13
      ) {
        const rem = state.enemy.phaseDurationSec - state.enemy.phaseElapsedSec;
        const step = Math.min(0.05, Math.max(0.01, rem - 0.12));
        state = tickCombat(state, step, () => 0.1).state;
      }
      state = pressPlayerDefend(state).state;
      const step1 = tickCombat(state, 0.08, () => 0.1);
      const step2 = tickCombat(step1.state, 0.08, () => 0.1);
      const allEvents = [...step1.events, ...step2.events];
      expect(allEvents.some((e) => e.type === 'player_blocked' && e.perfect)).toBe(true);
      return step2.state.player.specialCharge;
    };

    const baseSpecial = runPerfectDefend(baseline);
    const skirmSpecial = runPerfectDefend(skirmisher);
    expect(baseSpecial).toBe(32);
    expect(skirmSpecial).toBe(Math.round(32 * 1.2));
  });

  it('applies Runesmith Master Crafter (+25 starting Scrap, +15% Salvage) and unlocks via Twilight Road clear or 1 Key', () => {
    const runesmith = HERO_CLASSES_BY_ID.runesmith;
    expect(runesmith.passive.startingScrapBonus).toBe(25);

    const rareItem = createItemInstance(ITEMS_BY_ID.iron_sword, 'rare', 's1');
    expect(getSalvageValue(rareItem)).toBe(60);
    expect(getSalvageValue(rareItem, 'vanguard')).toBe(60);
    expect(getSalvageValue(rareItem, 'runesmith')).toBe(Math.round(60 * 1.15));

    // Unlock rules: locked initially -> unlocks via 1 Ascension Key OR Twilight Road clear
    const freshMeta = createDefaultMetaProfile();
    expect(isHeroClassUnlocked(freshMeta, 'vanguard')).toBe(true);
    expect(isHeroClassUnlocked(freshMeta, 'skirmisher')).toBe(true);
    expect(isHeroClassUnlocked(freshMeta, 'runesmith')).toBe(false);

    // Insufficient keys rejected
    const failed = unlockHeroClassWithKey(freshMeta, 'runesmith');
    expect(failed.ok).toBe(false);

    // Spending 1 Ascension Key unlocks Runesmith
    const withKey = { ...freshMeta, ascensionKeys: 1 };
    const unlockedByKey = unlockHeroClassWithKey(withKey, 'runesmith');
    expect(unlockedByKey.ok).toBe(true);
    if (unlockedByKey.ok) {
      expect(unlockedByKey.profile.ascensionKeys).toBe(0);
      expect(isHeroClassUnlocked(unlockedByKey.profile, 'runesmith')).toBe(true);
    }

    // Clearing Twilight Road also unlocks Runesmith & records cleared class
    const cleared = recordRunVictory(
      freshMeta,
      'twilight_road',
      0,
      {
        wavesCleared: 5,
        enemiesDefeated: 25,
        perfectParries: 8,
        perfectDodges: 7,
        guardCrushes: 0,
        highestRarity: 'epic',
        ascensionKeysEarned: 1,
        legendariesForged: 0,
      },
      'skirmisher',
    );
    expect(isHeroClassUnlocked(cleared, 'runesmith')).toBe(true);
    expect(cleared.clearedClassIds).toContain('skirmisher');
  });

  it('kills pure Greedy Mash on Wave 1 across all 3 Hero Classes (Slice 3.0 lethality gate)', () => {
    for (const heroClass of HERO_CLASSES) {
      let grid = createEmptyGrid();
      grid = placeItem(
        grid,
        createItemInstance(ITEMS_BY_ID[heroClass.starterWeaponId], 'common', 'sw'),
        0,
        0,
        0,
      );
      grid = placeItem(
        grid,
        createItemInstance(ITEMS_BY_ID[heroClass.starterRelicId], 'common', 'sr'),
        heroClass.id === 'vanguard' ? 1 : 0,
        heroClass.id === 'vanguard' ? 2 : 1,
        0,
      );
      const loadout = computePlayerLoadout(grid, heroClass.id);
      const companions = createCompanionSystem([
        createCompanionFromTemplate(
          COMPANIONS_BY_ID[heroClass.starterCompanionId],
          'common',
          'sc',
          1,
        ),
      ]);

      let seed = 42069;
      const rng = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      let state = createCombatState(loadout, companions, 1, getWaveEnemyDefinitions(1));
      state = setPlayerAttackHeld(state, true, rng).state;

      for (let frame = 0; frame < 60 * 35; frame++) {
        if (state.status !== 'fighting' && state.status !== 'wave_outro') break;
        state = tickCombat(state, 1 / 60, rng).state;
      }
      expect(state.status).toBe('defeated');
    }
  });

  it('executes Vanguard Bastion Knockdown: interrupts active telegraphs, stuns 2.2s std / 1.4s Boss, blocks new attacks, and resumes cleanly', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.iron_sword, 'common', 'vw'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid, 'vanguard');

    // 1. Standard / Champion enemy -> 2.2s knockdown stun + active wind-up interrupt
    const brute = { ...ENEMIES_BY_ID.iron_brute, maxHp: 5000 };
    let stdState = createCombatState(loadout, createCompanionSystem([]), 1, [brute]);
    stdState = spawnCombatEnemy(stdState, brute, 0);
    while (stdState.enemy?.phase !== 'telegraph') {
      stdState = tickCombat(stdState, 0.05, () => 0.5).state;
    }
    stdState = {
      ...stdState,
      player: { ...stdState.player, ultimateCharge: 100 },
    };

    const ultStd = triggerPlayerUltimate(stdState, () => 0.99);
    const castEv = ultStd.events.find((e) => e.type === 'ultimate_cast');
    expect(castEv?.type === 'ultimate_cast' && castEv.heroClassId).toBe('vanguard');
    expect(castEv?.type === 'ultimate_cast' && castEv.poiseBroken).toBe(true);
    expect(castEv?.type === 'ultimate_cast' && castEv.stunDurationSec).toBe(
      VANGUARD_STUN_STANDARD_SEC,
    );
    expect(ultStd.state.enemy?.activeMove).toBeNull();
    expect(ultStd.state.enemy?.phase).toBe('staggered');
    expect(ultStd.state.enemy?.stunRemainingSec).toBeCloseTo(VANGUARD_STUN_STANDARD_SEC, 5);
    expect(ultStd.state.player.punishWindowRemainingSec).toBeGreaterThanOrEqual(1.5);

    // Enemy cannot start a new attack while stunned (e.g. after 1.5s, still 0.7s stun left)
    let after15 = ultStd.state;
    for (let i = 0; i < 30; i++) {
      const step = tickCombat(after15, 0.05, () => 0.5);
      expect(step.events.some((e) => e.type === 'enemy_telegraph_start')).toBe(false);
      after15 = step.state;
    }
    expect(after15.enemy?.phase).toBe('staggered');
    expect(after15.enemy?.stunRemainingSec).toBeCloseTo(0.7, 3);

    // Advancing past remaining 0.7s + betweenMoveIdleSec resumes attacks cleanly
    let sawResumedTelegraph = false;
    let resumed = after15;
    for (let i = 0; i < 60; i++) {
      const step = tickCombat(resumed, 0.05, () => 0.5);
      if (step.events.some((e) => e.type === 'enemy_telegraph_start')) {
        sawResumedTelegraph = true;
      }
      resumed = step.state;
    }
    expect(resumed.enemy?.stunRemainingSec).toBe(0);
    expect(sawResumedTelegraph).toBe(true);

    // 2. Road Boss -> 1.4s knockdown stun (even while Enraged)
    const warlord = { ...ENEMIES_BY_ID.iron_warlord, isBoss: true };
    let bossState = createCombatState(loadout, createCompanionSystem([]), 10, [warlord]);
    bossState = spawnCombatEnemy(bossState, warlord, 0);
    bossState = {
      ...bossState,
      enemy: { ...bossState.enemy!, isEnraged: true, phase: 'telegraph', phaseDurationSec: 0.9 },
      player: { ...bossState.player, ultimateCharge: 100 },
    };
    const ultBoss = triggerPlayerUltimate(bossState, () => 0.99);
    expect(ultBoss.state.enemy?.stunRemainingSec).toBeCloseTo(VANGUARD_STUN_BOSS_SEC, 5);
    expect(ultBoss.state.enemy?.activeMove).toBeNull();
  });

  it('executes Skirmisher Shadow Flurry: delivers 5 sequential strikes over ~0.48s with +1 Bleed stack per hit and cancels remaining hits on early KO', () => {
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.rogue_dagger, 'common', 'sw'), 0, 0, 0);
    const loadout = computePlayerLoadout(grid, 'skirmisher');
    const dummy = { ...ENEMIES_BY_ID.iron_brute, maxHp: 6000 };

    let state = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    state = spawnCombatEnemy(state, dummy, 0);
    state = { ...state, player: { ...state.player, ultimateCharge: 100 } };

    const allFlurryHits: Array<Extract<CombatEvent, { type: 'flurry_hit' }>> = [];
    const castRes = triggerPlayerUltimate(state, () => 0.99);
    state = castRes.state;
    for (const e of castRes.events) {
      if (e.type === 'flurry_hit') allFlurryHits.push(e);
    }
    expect(allFlurryHits).toHaveLength(1);
    expect(allFlurryHits[0].hitIndex).toBe(0);
    expect(state.enemy?.statuses.bleedStacks).toBe(1);
    expect(state.player.flurryHitsRemaining).toBe(4);

    // Step across 0.55s at 60fps -> remaining 4 strikes fire sequentially (5 total, 5 Bleed stacks)
    for (let f = 0; f < 34; f++) {
      const step = tickCombat(state, 1 / 60, () => 0.99);
      state = step.state;
      for (const e of step.events) {
        if (e.type === 'flurry_hit') allFlurryHits.push(e);
      }
    }

    expect(allFlurryHits).toHaveLength(SKIRMISHER_FLURRY_HIT_COUNT);
    expect(allFlurryHits.map((h) => h.hitIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(allFlurryHits.every((h) => h.bleedStacksApplied === 1)).toBe(true);
    expect(state.enemy?.statuses.bleedStacks).toBe(5);
    expect(state.player.flurryHitsRemaining).toBe(0);

    // Advancing another 1.0s ticks periodic Bleed DOT reliably
    let sawBleedDot = false;
    for (let f = 0; f < 62; f++) {
      const step = tickCombat(state, 1 / 60, () => 0.99);
      state = step.state;
      if (step.events.some((e) => e.type === 'status_tick' && e.status === 'bleed')) {
        sawBleedDot = true;
      }
    }
    expect(sawBleedDot).toBe(true);

    // Early KO cancels remaining queued flurry strikes cleanly
    const fragile = { ...ENEMIES_BY_ID.road_bandit, maxHp: 18 };
    let koState = createCombatState(loadout, createCompanionSystem([]), 1, [fragile, dummy]);
    koState = spawnCombatEnemy(koState, fragile, 0);
    koState = { ...koState, player: { ...koState.player, ultimateCharge: 100 } };

    let koFlurryCount = 0;
    const koCast = triggerPlayerUltimate(koState, () => 0.99);
    koState = koCast.state;
    koFlurryCount += koCast.events.filter((e) => e.type === 'flurry_hit').length;
    for (let f = 0; f < 40; f++) {
      const step = tickCombat(koState, 1 / 60, () => 0.99);
      koState = step.state;
      koFlurryCount += step.events.filter((e) => e.type === 'flurry_hit').length;
    }
    expect(koFlurryCount).toBeLessThan(5);
    expect(koState.player.flurryHitsRemaining).toBe(0);
  });

  it('executes Runesmith Lightning Strike: applies 6.0s Sunder (+25% damage taken & +35% inter-attack time without slowing active telegraphs) and expires cleanly', () => {
    let grid = createEmptyGrid();
    grid = placeItem(
      grid,
      createItemInstance(ITEMS_BY_ID.iron_warhammer, 'common', 'rw'),
      0,
      0,
      0,
    );
    const loadout = computePlayerLoadout(grid, 'runesmith');
    const dummy = {
      ...ENEMIES_BY_ID.iron_brute,
      maxHp: 9000,
      firstIdleSec: 1.0,
      betweenMoveIdleSec: 1.0,
    };

    // Baseline basic attack damage before Sunder
    let baseState = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    baseState = spawnCombatEnemy(baseState, dummy, 0);
    const baseAtk = triggerPlayerAttack(baseState, () => 0.99);
    const baseDmg =
      baseAtk.events.find((e) => e.type === 'enemy_damaged')?.damage ?? 0;
    expect(baseDmg).toBeGreaterThan(0);

    // Cast Runesmith Ultimate -> applies 6.0s Sunder
    let sunderState = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    sunderState = spawnCombatEnemy(sunderState, dummy, 0);
    sunderState = {
      ...sunderState,
      player: { ...sunderState.player, ultimateCharge: 100 },
    };
    const ultRes = triggerPlayerUltimate(sunderState, () => 0.99);
    sunderState = ultRes.state;
    expect(sunderState.enemy?.sunderRemainingSec).toBeCloseTo(RUNESMITH_SUNDER_DURATION_SEC, 5);
    expect(sunderState.enemy?.sunderDamageTakenMult).toBeCloseTo(
      RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT,
      5,
    );
    expect(sunderState.enemy?.sunderAttackIntervalMult).toBeCloseTo(
      RUNESMITH_SUNDER_ATTACK_INTERVAL_MULT,
      5,
    );

    // Basic attack during Sunder deals 1.25x damage
    sunderState = {
      ...sunderState,
      player: { ...sunderState.player, attackCooldownRemainingSec: 0 },
    };
    const boostedAtk = triggerPlayerAttack(sunderState, () => 0.99);
    const boostedDmg =
      boostedAtk.events.find((e) => e.type === 'enemy_damaged')?.damage ?? 0;
    expect(boostedDmg).toBe(Math.round(baseDmg * RUNESMITH_SUNDER_DAMAGE_TAKEN_MULT));

    // Inter-attack idle pacing takes +35% longer (1.0s idle -> 1.35s real time), while active telegraph duration stays unchanged
    let timingState = createCombatState(loadout, createCompanionSystem([]), 1, [dummy]);
    timingState = spawnCombatEnemy(timingState, dummy, 0);
    timingState = {
      ...timingState,
      enemy: {
        ...timingState.enemy!,
        phase: 'idle',
        phaseElapsedSec: 0,
        phaseDurationSec: 1.0,
        sunderRemainingSec: 6.0,
        sunderDamageTakenMult: 1.25,
        sunderAttackIntervalMult: 1.35,
      },
    };

    // At 1.05s real time, unsundered 1.0s idle would have started telegraph, but Sundered (+35% -> 1.35s) is still idle!
    for (let i = 0; i < 21; i++) {
      timingState = tickCombat(timingState, 0.05, () => 0.5).state;
    }
    expect(timingState.enemy?.phase).toBe('idle');

    // Advancing to 1.36s crosses the +35% slowed idle threshold into telegraph, whose duration equals exact move telegraphSec
    let telegraphStartEv: Extract<CombatEvent, { type: 'enemy_telegraph_start' }> | undefined;
    for (let i = 0; i < 8; i++) {
      const step = tickCombat(timingState, 0.05, () => 0.5);
      timingState = step.state;
      const found = step.events.find(
        (e): e is Extract<CombatEvent, { type: 'enemy_telegraph_start' }> =>
          e.type === 'enemy_telegraph_start',
      );
      if (found) telegraphStartEv = found;
    }
    expect(telegraphStartEv).toBeDefined();
    const rawMoveSec = timingState.enemy?.activeMove?.telegraphSec ?? 0;
    expect(telegraphStartEv!.telegraphSec).toBeCloseTo(rawMoveSec, 5);

    // Advancing past remaining Sunder time expires debuff back to 1.0x damage & cadence
    let expired = sunderState;
    for (let i = 0; i < 65; i++) {
      expired = tickCombat(expired, 0.1, () => 0.99).state;
    }
    expect(expired.enemy?.sunderRemainingSec).toBe(0);
    expect(expired.enemy?.sunderDamageTakenMult).toBe(1.0);
    expect(expired.enemy?.sunderAttackIntervalMult).toBe(1.0);

    expired = {
      ...expired,
      player: { ...expired.player, attackCooldownRemainingSec: 0, punishWindowRemainingSec: 0 },
    };
    const postExpireAtk = triggerPlayerAttack(expired, () => 0.99);
    const postExpireDmg =
      postExpireAtk.events.find((e) => e.type === 'enemy_damaged')?.damage ?? 0;
    expect(postExpireDmg).toBe(baseDmg);
  });

  it('produces bit-identical deterministic combat traces for all 3 Class Ultimates & Weapon Specials', () => {
    for (const heroClass of HERO_CLASSES) {
      const runTrace = () => {
        let seed = 918273;
        const rng = () => {
          seed = (1664525 * seed + 1013904223) >>> 0;
          return seed / 0x100000000;
        };
        let grid = createEmptyGrid();
        grid = placeItem(
          grid,
          createItemInstance(ITEMS_BY_ID[heroClass.starterWeaponId], 'rare', 'w'),
          0,
          0,
          0,
        );
        const loadout = computePlayerLoadout(grid, heroClass.id);
        const foe = { ...ENEMIES_BY_ID.iron_brute, maxHp: 4000 };
        let state = createCombatState(loadout, createCompanionSystem([]), 1, [foe]);
        state = spawnCombatEnemy(state, foe, 0);
        state = {
          ...state,
          player: { ...state.player, specialCharge: 100, ultimateCharge: 100 },
        };

        const events: CombatEvent[] = [];
        const u = triggerPlayerUltimate(state, rng);
        state = u.state;
        events.push(...u.events);

        for (let i = 0; i < 40; i++) {
          const step = tickCombat(state, 1 / 60, rng);
          state = step.state;
          events.push(...step.events);
          if (i === 35) {
            state = {
              ...state,
              player: { ...state.player, attackCooldownRemainingSec: 0 },
            };
            const sp = triggerPlayerSpecial(state, rng);
            state = sp.state;
            events.push(...sp.events);
          }
        }
        return { finalEnemyHp: state.enemy?.hp, events };
      };

      expect(runTrace()).toEqual(runTrace());
    }
  });
});
