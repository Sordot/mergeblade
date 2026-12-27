import { describe, expect, it } from 'vitest';
import {
  BASE_MAX_COMPANIONS,
  MAX_RUN_HISTORY,
  META_PROFILE_VERSION,
  createDefaultMetaProfile,
  getAscensionModifiers,
  getCampBonuses,
  getCampUpgradeCost,
  getMaxUnlockedAscension,
  purchaseCampUpgrade,
  recordDiscoveredEnemy,
  recordDiscoveredItems,
  recordPartialRunStats,
  recordRunHistoryEntry,
  recordRunVictory,
} from '../meta';

describe('Pure Meta-Progression Engine (meta.ts)', () => {
  it('initializes a valid v1 MetaProfile with Twilight Road unlocked and zero camp upgrades', () => {
    const profile = createDefaultMetaProfile();
    expect(profile.version).toBe(META_PROFILE_VERSION);
    expect(profile.ascensionKeys).toBe(0);
    expect(profile.unlockedBiomeIds).toEqual(['twilight_road']);
    expect(profile.hasSeenTutorial).toBe(false);

    const bonuses = getCampBonuses(profile);
    expect(bonuses).toEqual({
      startingScrap: 0,
      extraLootChoice: 0,
      maxCompanions: BASE_MAX_COMPANIONS,
      forgeDiscountRatio: 0,
    });
  });

  it('enforces Ascension Key costs, max upgrade caps, and accurate Camp bonus scaling', () => {
    let profile = { ...createDefaultMetaProfile(), ascensionKeys: 2 };

    // First level of starting_scrap costs 1 key -> +20 Scrap
    expect(getCampUpgradeCost('starting_scrap', 0)).toBe(1);
    const buy1 = purchaseCampUpgrade(profile, 'starting_scrap');
    expect(buy1.ok).toBe(true);
    if (buy1.ok) {
      expect(buy1.newLevel).toBe(1);
      expect(buy1.cost).toBe(1);
      profile = buy1.profile;
    }
    expect(profile.ascensionKeys).toBe(1);
    expect(getCampBonuses(profile).startingScrap).toBe(20);

    // Level 2 costs 2 keys -> rejected with only 1 key left
    const rejected = purchaseCampUpgrade(profile, 'starting_scrap');
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe('insufficient_keys');
      expect(rejected.cost).toBe(2);
    }

    // Grant keys to max out all upgrades and verify exact bonus caps
    profile = { ...profile, ascensionKeys: 25 };
    profile = purchaseCampUpgrade(profile, 'starting_scrap').profile;
    profile = purchaseCampUpgrade(profile, 'starting_scrap').profile;
    const maxedScrap = purchaseCampUpgrade(profile, 'starting_scrap');
    expect(maxedScrap.ok).toBe(false);
    if (!maxedScrap.ok) {
      expect(maxedScrap.reason).toBe('max_level');
      expect(maxedScrap.cost).toBeNull();
    }

    profile = purchaseCampUpgrade(profile, 'extra_loot_choice').profile;
    profile = purchaseCampUpgrade(profile, 'extra_loot_choice').profile;
    profile = purchaseCampUpgrade(profile, 'companion_capacity').profile;
    profile = purchaseCampUpgrade(profile, 'companion_capacity').profile;
    profile = purchaseCampUpgrade(profile, 'forge_discount').profile;
    profile = purchaseCampUpgrade(profile, 'forge_discount').profile;

    expect(getCampBonuses(profile)).toEqual({
      startingScrap: 65,
      extraLootChoice: 2,
      maxCompanions: 5,
      forgeDiscountRatio: 0.2,
    });
  });

  it('scales enemy HP/ATK and rarity/scrap rewards cleanly across Ascension levels', () => {
    const a0 = getAscensionModifiers(0);
    expect(a0.enemyHpMultiplier).toBe(1);
    expect(a0.enemyDamageMultiplier).toBe(1);
    expect(a0.rarityBoost).toBe(0);
    expect(a0.scrapRewardMultiplier).toBe(1);

    const a2 = getAscensionModifiers(2);
    expect(a2.enemyHpMultiplier).toBeCloseTo(1.3, 4);
    expect(a2.enemyDamageMultiplier).toBeCloseTo(1.2, 4);
    expect(a2.rarityBoost).toBeGreaterThan(a0.rarityBoost);
    expect(a2.scrapRewardMultiplier).toBeGreaterThan(a0.scrapRewardMultiplier);
  });

  it('unlocks Biomes sequentially, awards Ascension Keys, and tracks lifetime stats on run victory', () => {
    let profile = createDefaultMetaProfile();
    expect(getMaxUnlockedAscension(profile, 'twilight_road')).toBe(0);

    const runSummary = {
      wavesCleared: 10,
      enemiesDefeated: 28,
      perfectParries: 11,
      perfectDodges: 9,
      guardCrushes: 1,
      highestRarity: 'legendary' as const,
      ascensionKeysEarned: 1,
      legendariesForged: 1,
    };

    // Clearing Twilight Road A0 unlocks Blighted Mire (Biome 2) and Twilight Road A1
    profile = recordRunVictory(profile, 'twilight_road', 0, runSummary);
    expect(profile.ascensionKeys).toBe(1);
    expect(profile.unlockedBiomeIds).toEqual(['twilight_road', 'blighted_mire']);
    expect(getMaxUnlockedAscension(profile, 'twilight_road')).toBe(1);
    expect(profile.lifetimeStats).toEqual({
      runsCompleted: 1,
      totalKills: 28,
      perfectParries: 11,
      perfectDodges: 9,
      legendariesForged: 1,
      highestEndlessWave: 0,
    });

    // Clearing Blighted Mire -> Ashen Wastes -> Frostspire Keep -> Iron Citadel sequentially
    profile = recordRunVictory(profile, 'blighted_mire', 0, runSummary);
    expect(profile.unlockedBiomeIds).toEqual(['twilight_road', 'blighted_mire', 'ashen_wastes']);
    profile = recordRunVictory(profile, 'ashen_wastes', 0, runSummary);
    expect(profile.unlockedBiomeIds).toEqual([
      'twilight_road',
      'blighted_mire',
      'ashen_wastes',
      'frostspire_keep',
    ]);
    profile = recordRunVictory(profile, 'frostspire_keep', 0, runSummary);
    expect(profile.ascensionKeys).toBe(4);
    expect(profile.unlockedBiomeIds).toEqual([
      'twilight_road',
      'blighted_mire',
      'ashen_wastes',
      'frostspire_keep',
      'iron_citadel',
    ]);

    // Partial abandoned run updates kills/parries and highestEndlessWave without incrementing keys
    const afterPartial = recordPartialRunStats(
      profile,
      {
        ...runSummary,
        enemiesDefeated: 5,
        perfectParries: 2,
        perfectDodges: 1,
        legendariesForged: 0,
      },
      11,
    );
    expect(afterPartial.ascensionKeys).toBe(4);
    expect(afterPartial.lifetimeStats.runsCompleted).toBe(4);
    expect(afterPartial.lifetimeStats.totalKills).toBe(117);
    expect(afterPartial.lifetimeStats.highestEndlessWave).toBe(11);
  });

  it('deduplicates Codex item/enemy discoveries and caps Run History to the 10 most recent runs', () => {
    let profile = createDefaultMetaProfile();

    // Item discovery deduplication + reference stability
    profile = recordDiscoveredItems(profile, ['iron_sword', 'bastion_idol', 'iron_sword']);
    expect(profile.discoveredItemIds).toEqual(['iron_sword', 'bastion_idol']);
    const sameRef = recordDiscoveredItems(profile, ['iron_sword']);
    expect(sameRef).toBe(profile);

    // Enemy discovery deduplication
    profile = recordDiscoveredEnemy(profile, 'road_bandit');
    expect(profile.discoveredEnemyIds).toEqual(['road_bandit']);
    expect(recordDiscoveredEnemy(profile, 'road_bandit')).toBe(profile);

    // Push 13 runs -> capped strictly at MAX_RUN_HISTORY (10) newest-first
    for (let i = 1; i <= 13; i++) {
      profile = recordRunHistoryEntry(profile, {
        id: `run_${i}`,
        dateIso: `2026-12-${String(i).padStart(2, '0')}T12:00:00.000Z`,
        mode: i % 3 === 0 ? 'daily' : 'standard',
        biomeId: 'twilight_road',
        classId: 'vanguard',
        ascensionLevel: 0,
        waveReached: 5,
        victory: true,
        perfectParries: i,
        perfectDodges: i,
        highestRarity: 'epic',
      });
    }
    expect(profile.runHistory).toHaveLength(MAX_RUN_HISTORY);
    expect(profile.runHistory[0].id).toBe('run_13');
    expect(profile.runHistory[9].id).toBe('run_4');
  });
});
