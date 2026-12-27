import { describe, expect, it } from 'vitest';
import {
  COMPANION_BOX_MILESTONE_WAVES,
  generateWaveRewards,
  getWaveRarityOdds,
  isCompanionBoxMilestoneWave,
  rollWaveRewardRarity,
  type BiomeLootBias,
} from '../index';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('Headless Wave-Clear Loot Reward Generator', () => {
  it('produces identical deterministic WaveRewardBundle outputs for the same wave and rng', () => {
    const seq = [0.2, 0.1, 0.85, 0.3, 0.5, 0.1, 0.7, 0.4, 0.9];
    const bundleA = generateWaveRewards(3, createSequenceRng(seq));
    const bundleB = generateWaveRewards(3, createSequenceRng(seq));

    expect(bundleA).toEqual(bundleB);
    expect(bundleA.waveNumber).toBe(3);
    expect(bundleA.items.length).toBeGreaterThanOrEqual(2);
    expect(bundleA.items.length).toBeLessThanOrEqual(3);
  });

  it('drops tight 2-item bundles on standard waves and 3-item Rare+ spikes on Wave 5 Mid-Boss & Wave 10 Boss', () => {
    const standardBundle = generateWaveRewards(1, createSequenceRng([0.1, 0.2, 0.2, 0.4, 0.1]));
    expect(standardBundle.items).toHaveLength(2);
    expect(['weapon', 'armor']).toContain(standardBundle.items[0].category);
    expect(standardBundle.items[1].category).toBe('relic');
    expect(standardBundle.scrapReward).toBeGreaterThan(0);

    // Wave 4 guarantees Rare+ on slot 0 even with a low rarity roll
    const wave4Bundle = generateWaveRewards(4, () => 0.01);
    expect(wave4Bundle.items).toHaveLength(2);
    expect(wave4Bundle.items[0].rarity).toBe('rare');

    // Wave 5 Mid-Boss grants 3 items (Rare+ guaranteed) + Companion Box + bonus Scrap
    const midBossBundle = generateWaveRewards(5, () => 0.01);
    expect(midBossBundle.items).toHaveLength(3);
    expect(midBossBundle.items[0].rarity).toBe('rare');
    expect(midBossBundle.companionBoxCount).toBe(1);
    expect(midBossBundle.scrapReward).toBeGreaterThan(wave4Bundle.scrapReward);

    // Wave 10 Road Boss grants 3 items + Companion Box + higher Scrap
    const bossBundle = generateWaveRewards(10, () => 0.5);
    expect(bossBundle.items).toHaveLength(3);
    expect(bossBundle.companionBoxCount).toBe(1);
    expect(bossBundle.scrapReward).toBeGreaterThan(midBossBundle.scrapReward);
  });

  it('scales rarity drop odds smoothly across Waves 1-10 and unlocks rare at Wave 3+ & epic at Wave 5+', () => {
    for (let wave = 1; wave <= 12; wave++) {
      const odds = getWaveRarityOdds(wave);
      const sum = odds.common + odds.uncommon + odds.rare + odds.epic + odds.legendary;
      expect(sum).toBeCloseTo(1.0, 3);
    }

    const w1 = getWaveRarityOdds(1);
    const w2 = getWaveRarityOdds(2);
    const w3 = getWaveRarityOdds(3);
    const w4 = getWaveRarityOdds(4);
    const w5 = getWaveRarityOdds(5);
    const w9 = getWaveRarityOdds(9);

    // Wave 1: mostly common with small uncommon chance, zero rare/epic
    expect(w1.common).toBeGreaterThan(w1.uncommon);
    expect(w1.uncommon).toBeGreaterThan(0);
    expect(w1.rare).toBe(0);
    expect(w1.epic).toBe(0);

    // Wave 2: higher uncommon than Wave 1, still no rare
    expect(w2.uncommon).toBeGreaterThan(w1.uncommon);
    expect(w2.rare).toBe(0);

    // Waves 3-9: rare & epic climb smoothly into endgame merge fuel
    expect(w3.rare).toBeGreaterThan(0);
    expect(w4.rare).toBeGreaterThan(w3.rare);
    expect(w5.rare).toBeGreaterThan(w4.rare);
    expect(w5.epic).toBeGreaterThan(0);
    expect(w9.epic).toBeGreaterThan(w5.epic);
    expect(w9.rare + w9.epic + w9.legendary).toBeGreaterThan(0.6);

    // High roll yields uncommon on W1, rare on W3, epic on W5
    expect(rollWaveRewardRarity(1, () => 0.95)).toBe('uncommon');
    expect(rollWaveRewardRarity(1, () => 0.1)).toBe('common');
    expect(rollWaveRewardRarity(3, () => 0.98)).toBe('rare');
    expect(rollWaveRewardRarity(5, () => 0.98)).toBe('epic');
  });

  it('awards deterministic Companion Box milestones at Wave 5 Mid-Boss, Wave 8, Wave 10 Boss & Endless 5-wave Bosses', () => {
    expect(COMPANION_BOX_MILESTONE_WAVES).toEqual([5, 8]);
    expect(isCompanionBoxMilestoneWave(5)).toBe(true);
    expect(isCompanionBoxMilestoneWave(8)).toBe(true);
    expect(isCompanionBoxMilestoneWave(10)).toBe(true);
    expect(isCompanionBoxMilestoneWave(15)).toBe(true);

    expect(generateWaveRewards(1, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(2, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(4, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(5, () => 0.5).companionBoxCount).toBe(1);
    expect(generateWaveRewards(7, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(8, () => 0.5).companionBoxCount).toBe(1);
    expect(generateWaveRewards(9, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(10, () => 0.5).companionBoxCount).toBe(1);
    expect(generateWaveRewards(15, () => 0.5).companionBoxCount).toBe(1);
  });

  it('applies Biome lootBias category weights and Iron Citadel Epic+ upgrade bonus cleanly', () => {
    // Compare 120 deterministic rolls with Blighted Mire (+20% Relic) vs Ashen Wastes (+20% Weapon)
    const countCategories = (lootBias: BiomeLootBias) => {
      let seed = 9001;
      const rng = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      const counts = { weapon: 0, armor: 0, relic: 0, epicPlus: 0 };
      for (let i = 0; i < 120; i++) {
        const b = generateWaveRewards(4, rng, { lootBias });
        for (const item of b.items) {
          counts[item.category] += 1;
          if (item.rarity === 'epic' || item.rarity === 'legendary') counts.epicPlus += 1;
        }
      }
      return counts;
    };

    const mire = countCategories({ label: '+20% Relic', relicWeightBonus: 0.2 });
    const ashen = countCategories({ label: '+20% Weapon', weaponWeightBonus: 0.2 });
    const frost = countCategories({ label: '+20% Armor', armorWeightBonus: 0.2 });
    const citadel = countCategories({ label: '+10% Epic+', epicRarityBonus: 0.1 });

    expect(mire.relic).toBeGreaterThan(ashen.relic);
    expect(ashen.weapon).toBeGreaterThan(frost.weapon);
    expect(frost.armor).toBeGreaterThan(ashen.armor);
    expect(citadel.epicPlus).toBeGreaterThan(mire.epicPlus);
  });
});
