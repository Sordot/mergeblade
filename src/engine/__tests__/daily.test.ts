import { describe, expect, it } from 'vitest';
import { ENEMIES_BY_ID } from '../../data/enemies';
import { ITEMS_BY_ID } from '../../data/items';
import {
  DAILY_MUTATORS_BY_ID,
  applyDailyMutatorToEnemies,
  applyDailyMutatorToLoadout,
  createSeededRng,
  formatDailyShareText,
  getDailyChallengeConfig,
} from '../daily';
import { createEmptyGrid, placeItem } from '../grid';
import { createItemInstance } from '../items';
import { computePlayerLoadout } from '../loadout';
import { generateRoadChoices } from '../roadEvents';

describe('Seeded Daily Road Engine (daily.ts)', () => {
  it('produces identical Mulberry32 RNG sequences for identical seeds and diverges for different seeds', () => {
    const rngA = createSeededRng('daily_2026-12-25');
    const rngB = createSeededRng('daily_2026-12-25');
    const rngOther = createSeededRng('daily_2026-12-26');

    const seqA = Array.from({ length: 12 }, () => rngA());
    const seqB = Array.from({ length: 12 }, () => rngB());
    const seqOther = Array.from({ length: 12 }, () => rngOther());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqOther);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('deterministically generates DailyChallengeConfig, Road Forks, and mutator modifiers', () => {
    const cfg1 = getDailyChallengeConfig('2026-12-25');
    const cfg2 = getDailyChallengeConfig('2026-12-25');
    expect(cfg1).toEqual(cfg2);
    expect(cfg1.dateKey).toBe('2026-12-25');
    expect(cfg1.ascensionLevel).toBeGreaterThanOrEqual(0);
    expect(cfg1.ascensionLevel).toBeLessThanOrEqual(2);

    const forks1 = generateRoadChoices(2, cfg1.biomeId, createSeededRng(`${cfg1.seed}:w2:roads`));
    const forks2 = generateRoadChoices(2, cfg2.biomeId, createSeededRng(`${cfg2.seed}:w2:roads`));
    expect(forks1).toEqual(forks2);
    expect(forks1).toHaveLength(2);

    // Verify Glass Cannon & Iron Tempo mutators
    const baseEnemies = [ENEMIES_BY_ID.road_bandit];
    const glassEnemies = applyDailyMutatorToEnemies(baseEnemies, DAILY_MUTATORS_BY_ID.glass_cannon);
    expect(glassEnemies[0].attackDamage).toBe(Math.round(baseEnemies[0].attackDamage * 1.25));

    const tempoEnemies = applyDailyMutatorToEnemies(baseEnemies, DAILY_MUTATORS_BY_ID.iron_tempo);
    expect(tempoEnemies[0].approachDurationSec).toBeLessThan(baseEnemies[0].approachDurationSec);

    // Verify Elemental Surge mutator scales status chance & damage
    let grid = createEmptyGrid();
    grid = placeItem(grid, createItemInstance(ITEMS_BY_ID.ember_stone, 'rare', 'flm'), 0, 0, 0);
    const baseLoadout = computePlayerLoadout(grid);
    const surged = applyDailyMutatorToLoadout(baseLoadout, DAILY_MUTATORS_BY_ID.elemental_surge);
    expect(surged.statusProfile.burnChance).toBeGreaterThan(baseLoadout.statusProfile.burnChance);
    expect(surged.statusProfile.burnTickDamage).toBeGreaterThan(
      baseLoadout.statusProfile.burnTickDamage,
    );
  });

  it('formats crisp, deterministic shareable results text for Daily Road clears and defeats', () => {
    const cfg = getDailyChallengeConfig('2026-12-25');
    const winText = formatDailyShareText(
      {
        wavesCleared: 10,
        enemiesDefeated: 42,
        perfectParries: 14,
        perfectDodges: 11,
        guardCrushes: 0,
        highestRarity: 'legendary',
        ascensionKeysEarned: 1,
        legendariesForged: 1,
      },
      cfg,
      'Twilight Road',
      true,
      ['legendary', 'epic', 'rare'],
    );

    expect(winText).toContain('Mergeblade Daily 2026-12-25');
    expect(winText).toContain('Wave 10/10 🏆');
    expect(winText).toContain('14 Parries');
    expect(winText).toContain('11 Dodges');
    expect(winText).toContain('🟩🟩🟩🟩⭐🟩🟩🟩🟩👑');
    expect(winText).toContain('🟨🟪🟦');
  });
});
