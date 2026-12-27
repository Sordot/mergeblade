import { describe, expect, it } from 'vitest';
import {
  MASTERY_FEATS,
  UI_THEMES,
  createDefaultMetaProfile,
  evaluateFeats,
  getUnlockedUiThemes,
  isUiThemeUnlocked,
  recordRunVictory,
} from '../index';

describe('Mastery Feats & Unlockable Cosmetic Themes (Slice 2.8)', () => {
  it('defines 8 Mastery Feats and evaluates all unlock conditions deterministically', () => {
    expect(MASTERY_FEATS).toHaveLength(8);
    expect(UI_THEMES).toHaveLength(3);

    let profile = createDefaultMetaProfile();
    expect(profile.unlockedFeatIds).toEqual([]);
    expect(isUiThemeUnlocked(profile, 'twilight_slate')).toBe(true);
    expect(isUiThemeUnlocked(profile, 'gilded_forge')).toBe(false);
    expect(isUiThemeUnlocked(profile, 'obsidian_citadel')).toBe(false);

    // 1. First Blood + Untouchable + Ghost Step
    const eval1 = evaluateFeats(profile, {
      biomeId: 'twilight_road',
      ascensionLevel: 0,
      victory: true,
      runStats: {
        wavesCleared: 5,
        enemiesDefeated: 30,
        perfectParries: 10,
        perfectDodges: 12,
        guardCrushes: 0,
        highestRarity: 'epic',
        ascensionKeysEarned: 1,
        legendariesForged: 0,
      },
    });
    expect(eval1.newlyUnlocked.map((f) => f.id)).toEqual([
      'first_blood',
      'untouchable',
      'ghost_step',
    ]);
    profile = eval1.profile;

    // 3 feats unlocked -> Gilded Forge (2 feats) unlocked, Obsidian Citadel (5 feats) still locked
    expect(isUiThemeUnlocked(profile, 'gilded_forge')).toBe(true);
    expect(isUiThemeUnlocked(profile, 'obsidian_citadel')).toBe(false);
    expect(getUnlockedUiThemes(profile).map((t) => t.id)).toEqual([
      'twilight_slate',
      'gilded_forge',
    ]);

    // 2. Idempotency check: re-evaluating the same context unlocks nothing and keeps reference
    const repeat = evaluateFeats(profile, {
      biomeId: 'twilight_road',
      ascensionLevel: 0,
      victory: true,
      runStats: {
        wavesCleared: 5,
        enemiesDefeated: 30,
        perfectParries: 10,
        perfectDodges: 12,
        guardCrushes: 0,
        highestRarity: 'epic',
        ascensionKeysEarned: 1,
        legendariesForged: 0,
      },
    });
    expect(repeat.newlyUnlocked).toHaveLength(0);
    expect(repeat.profile).toBe(profile);

    // 3. Master Forger + Synergy Architect -> reaches 5 feats -> unlocks Obsidian Citadel!
    const eval2 = evaluateFeats(profile, {
      hasLegendaryItem: true,
      activeSynergyCount: 6,
    });
    expect(eval2.newlyUnlocked.map((f) => f.id)).toEqual(['master_forger', 'synergy_architect']);
    profile = eval2.profile;
    expect(profile.unlockedFeatIds).toHaveLength(5);
    expect(isUiThemeUnlocked(profile, 'obsidian_citadel')).toBe(true);

    // 4. Citadel Conqueror (Iron Citadel A2+) at standard Wave 10 must NOT prematurely unlock Endless Walker (Wave 15+)
    const eval3 = evaluateFeats(profile, {
      biomeId: 'iron_citadel',
      ascensionLevel: 2,
      victory: true,
      waveReached: 10,
    });
    expect(eval3.newlyUnlocked.map((f) => f.id)).toEqual(['citadel_conqueror']);
    profile = eval3.profile;

    // 4b. Reaching Wave 15 in Endless Road unlocks Endless Walker
    const evalEndless = evaluateFeats(profile, {
      biomeId: 'iron_citadel',
      ascensionLevel: 2,
      waveReached: 15,
    });
    expect(evalEndless.newlyUnlocked.map((f) => f.id)).toEqual(['endless_walker']);
    profile = evalEndless.profile;

    // 5. Class Master (clear 10-wave run with all 3 Hero Classes)
    const sampleSummary = {
      wavesCleared: 10,
      enemiesDefeated: 20,
      perfectParries: 5,
      perfectDodges: 5,
      guardCrushes: 0,
      highestRarity: 'rare' as const,
      ascensionKeysEarned: 1,
      legendariesForged: 0,
    };
    profile = recordRunVictory(profile, 'twilight_road', 0, sampleSummary, 'vanguard');
    profile = recordRunVictory(profile, 'twilight_road', 0, sampleSummary, 'skirmisher');
    expect(evaluateFeats(profile).newlyUnlocked).toHaveLength(0);

    profile = recordRunVictory(profile, 'twilight_road', 0, sampleSummary, 'runesmith');
    const eval4 = evaluateFeats(profile);
    expect(eval4.newlyUnlocked.map((f) => f.id)).toEqual(['class_master']);
    expect(eval4.profile.unlockedFeatIds).toHaveLength(8);
  });
});
