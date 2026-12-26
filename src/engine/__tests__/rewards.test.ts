import { describe, expect, it } from 'vitest';
import {
  COMPANION_BOX_WAVE_INTERVAL,
  generateWaveRewards,
  getWaveRarityOdds,
  rollWaveRewardRarity,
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

  it('always produces 2-3 items with at least 1 gear piece and 1 relic or additional gear', () => {
    // Roll >= 0.99 for count triggers 2-item drop; roll 0.0 triggers 3-item drop
    const twoItemBundle = generateWaveRewards(1, createSequenceRng([0.99, 0.1, 0.2, 0.2, 0.4, 0.1]));
    expect(twoItemBundle.items).toHaveLength(2);
    expect(['weapon', 'armor']).toContain(twoItemBundle.items[0].category);
    expect(twoItemBundle.items[1].category).toBe('relic');

    const threeItemBundle = generateWaveRewards(
      1,
      createSequenceRng([0.05, 0.5, 0.1, 0.9, 0.3, 0.2, 0.8, 0.6, 0.95]),
    );
    expect(threeItemBundle.items).toHaveLength(3);
    expect(['weapon', 'armor']).toContain(threeItemBundle.items[0].category);
    expect(['weapon', 'armor', 'relic']).toContain(threeItemBundle.items[1].category);
    expect(['weapon', 'armor', 'relic']).toContain(threeItemBundle.items[2].category);
  });

  it('scales rarity drop odds gently upward across waves 1-5 and unlocks rare at Wave 3+', () => {
    for (let wave = 1; wave <= 5; wave++) {
      const odds = getWaveRarityOdds(wave);
      const sum = odds.common + odds.uncommon + odds.rare + odds.epic + odds.legendary;
      expect(sum).toBeCloseTo(1.0, 3);
    }

    const w1 = getWaveRarityOdds(1);
    const w2 = getWaveRarityOdds(2);
    const w3 = getWaveRarityOdds(3);
    const w4 = getWaveRarityOdds(4);
    const w5 = getWaveRarityOdds(5);

    // Wave 1: mostly common with small uncommon chance, zero rare/epic
    expect(w1.common).toBeGreaterThan(w1.uncommon);
    expect(w1.uncommon).toBeGreaterThan(0);
    expect(w1.rare).toBe(0);
    expect(w1.epic).toBe(0);

    // Wave 2: higher uncommon than Wave 1, still no rare
    expect(w2.uncommon).toBeGreaterThan(w1.uncommon);
    expect(w2.rare).toBe(0);

    // Wave 3+: unlocks rare drops and scales upward
    expect(w3.rare).toBeGreaterThan(0);
    expect(w4.rare).toBeGreaterThan(w3.rare);
    expect(w5.rare).toBeGreaterThan(w4.rare);
    expect(w5.epic).toBeGreaterThan(0);

    // High roll (0.95) yields uncommon on Wave 1, rare on Wave 3, and epic on Wave 5 (0.98)
    expect(rollWaveRewardRarity(1, () => 0.95)).toBe('uncommon');
    expect(rollWaveRewardRarity(1, () => 0.1)).toBe('common');
    expect(rollWaveRewardRarity(3, () => 0.95)).toBe('rare');
    expect(rollWaveRewardRarity(5, () => 0.98)).toBe('epic');
  });

  it('awards a deterministic milestone Companion Box every 2nd wave', () => {
    expect(COMPANION_BOX_WAVE_INTERVAL).toBe(2);

    expect(generateWaveRewards(1, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(2, () => 0.5).companionBoxCount).toBe(1);
    expect(generateWaveRewards(3, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(4, () => 0.5).companionBoxCount).toBe(1);
    expect(generateWaveRewards(5, () => 0.5).companionBoxCount).toBe(0);
    expect(generateWaveRewards(6, () => 0.5).companionBoxCount).toBe(1);
  });
});
