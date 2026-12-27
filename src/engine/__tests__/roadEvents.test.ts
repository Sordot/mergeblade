import { describe, expect, it } from 'vitest';
import { ENEMIES_BY_ID } from '../../data/enemies';
import { createCombatState } from '../combat';
import { createCompanionSystem } from '../companion';
import { createEmptyGrid } from '../grid';
import { computePlayerLoadout } from '../loadout';
import {
  BLOOD_SHRINE_IMMEDIATE_SCRAP,
  BLOOD_SHRINE_START_HP_RATIO,
  ELITE_AMBUSH_BONUS_SCRAP,
  ELITE_AMBUSH_DAMAGE_MULTIPLIER,
  ELITE_AMBUSH_HP_MULTIPLIER,
  WANDERING_TINKER_DISCOUNT_RATIO,
  applyRoadChoiceToCombatState,
  applyRoadChoiceToEnemies,
  createBloodShrineChoice,
  createEliteAmbushChoice,
  createStandardRoadChoice,
  createWanderingTinkerChoice,
  generateRoadChoices,
  rollBloodShrineRelic,
} from '../roadEvents';

function createSequenceRng(values: number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
}

describe('Pure Road Fork & Shrine Engine (roadEvents.ts)', () => {
  it('generates 2 distinct choices before Waves 2, 3, 4, 6, 7, 8, 9 & Endless non-boss waves, and returns empty for 1, 5, 10, 15', () => {
    for (const skipWave of [1, 5, 10, 15]) {
      expect(generateRoadChoices(skipWave, 'twilight_road', () => 0.2)).toEqual([]);
    }

    for (const nextWave of [2, 3, 4, 6, 7, 8, 9, 11, 14]) {
      const a = generateRoadChoices(nextWave, 'twilight_road', createSequenceRng([0.8, 0.2]));
      const b = generateRoadChoices(nextWave, 'twilight_road', createSequenceRng([0.8, 0.2]));
      expect(a).toEqual(b);
      expect(a).toHaveLength(2);
      expect(a[0].kind).not.toBe(a[1].kind);
    }

    // Verify all 4 road kinds can be generated deterministically
    const tinkerAndShrine = generateRoadChoices(
      3,
      'iron_citadel',
      createSequenceRng([0.1, 0.9, 0.8]),
    );
    expect(tinkerAndShrine[0].kind).toBe('wandering_tinker');
    expect(tinkerAndShrine[0].forgeSingleUseDiscountRatio).toBe(WANDERING_TINKER_DISCOUNT_RATIO);
    expect(tinkerAndShrine[1].kind).toBe('blood_shrine');
    expect(tinkerAndShrine[1].immediateRareRelic).toBe(true);

    const standardAndElite = generateRoadChoices(
      2,
      'twilight_road',
      createSequenceRng([0.9, 0.1]),
    );
    expect(standardAndElite[0].kind).toBe('standard');
    expect(standardAndElite[1].kind).toBe('elite_ambush');
    expect(standardAndElite[1].bonusClearScrap).toBe(ELITE_AMBUSH_BONUS_SCRAP);
  });

  it('scales Elite Ambush enemies by +20% HP and +10% ATK without mutating definitions', () => {
    const base = [ENEMIES_BY_ID.road_bandit, ENEMIES_BY_ID.iron_brute];
    const elite = createEliteAmbushChoice(4);
    expect(elite.bonusClearItems).toBe(1);
    expect(elite.bonusClearMinRarity).toBe('rare');

    const scaled = applyRoadChoiceToEnemies(base, elite);
    expect(scaled[0].maxHp).toBe(Math.round(base[0].maxHp * ELITE_AMBUSH_HP_MULTIPLIER));
    expect(scaled[0].attackDamage).toBe(
      Math.round(base[0].attackDamage * ELITE_AMBUSH_DAMAGE_MULTIPLIER),
    );
    expect(scaled[1].maxHp).toBe(Math.round(base[1].maxHp * ELITE_AMBUSH_HP_MULTIPLIER));

    // Standard Road preserves base enemy stats identically
    const standardScaled = applyRoadChoiceToEnemies(base, createStandardRoadChoice(2));
    expect(standardScaled[0].maxHp).toBe(base[0].maxHp);
    expect(standardScaled[0].attackDamage).toBe(base[0].attackDamage);
  });

  it('applies Blood Shrine 75% starting HP modifier and rolls deterministic Rare Relics', () => {
    const loadout = computePlayerLoadout(createEmptyGrid());
    const baseCombat = createCombatState(loadout, createCompanionSystem([]), 2, [
      ENEMIES_BY_ID.road_bandit,
    ]);

    const scrapShrine = createBloodShrineChoice(2, false);
    expect(scrapShrine.immediateScrap).toBe(BLOOD_SHRINE_IMMEDIATE_SCRAP);
    expect(scrapShrine.startHpRatio).toBe(BLOOD_SHRINE_START_HP_RATIO);

    const adjusted = applyRoadChoiceToCombatState(baseCombat, scrapShrine);
    expect(adjusted.player.hp).toBe(Math.round(baseCombat.player.maxHp * 0.75));
    expect(adjusted.player.maxHp).toBe(baseCombat.player.maxHp);

    // Tinker choice preserves full starting HP
    const tinkerCombat = applyRoadChoiceToCombatState(baseCombat, createWanderingTinkerChoice(3));
    expect(tinkerCombat.player.hp).toBe(baseCombat.player.maxHp);

    // Deterministic Rare Relic drop
    const relic = rollBloodShrineRelic(() => 0.0, 'blood_relic_test');
    expect(relic.category).toBe('relic');
    expect(relic.rarity).toBe('rare');
    expect(relic.instanceId).toBe('blood_relic_test');
  });
});
