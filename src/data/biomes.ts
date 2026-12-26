import type { BiomeDefinition, BiomeId, EnemyDefinition } from '../engine/types';
import { ADVANCED_ENEMIES, BOSS_ENEMIES, ENEMIES_BY_ID, STARTER_ENEMIES } from './enemies';

export const WAVES_PER_BIOME_RUN = 5;
export const ENDLESS_WAVE_EXPONENTIAL_BASE = 1.12;
export const ENDLESS_BOSS_EXPONENTIAL_BASE = 1.24;

export const BIOMES: readonly BiomeDefinition[] = [
  {
    id: 'twilight_road',
    name: 'Twilight Road',
    subtitle: 'Moonlit frontier highway prowled by bandits, bone slingers, and the Iron Warlord.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: ['road_bandit', 'dire_boar', 'bone_slinger', 'iron_brute', 'shieldbearer'],
    bossId: 'iron_warlord',
    hpMultiplier: 1.0,
    damageMultiplier: 1.0,
    lootBias: {
      label: 'Balanced Spoils',
    },
    palette: {
      skyTop: '#070b16',
      skyMid: '#111c36',
      skyBottom: '#26314c',
      mountainColor: '#0d1527',
      groundTop: '#131926',
      groundBottom: '#080b12',
      roadColor: '#252d3f',
      roadEdgeColor: 'rgba(148, 163, 184, 0.34)',
      laneColor: 'rgba(226, 232, 240, 0.22)',
      accentColor: '#fbbf24',
    },
  },
  {
    id: 'blighted_mire',
    name: 'Blighted Mire',
    subtitle: 'Toxic emerald bog haunted by plague alchemists, bone slingers, and the Mire Hydra.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: [
      'bone_slinger',
      'plague_alchemist',
      'dire_boar',
      'shadow_stalker',
      'road_bandit',
    ],
    bossId: 'mire_hydra_boss',
    hpMultiplier: 1.18,
    damageMultiplier: 1.14,
    lootBias: {
      label: '+20% Relic Drops',
      relicWeightBonus: 0.2,
    },
    unlockRequiresBiomeId: 'twilight_road',
    palette: {
      skyTop: '#061412',
      skyMid: '#0e2b25',
      skyBottom: '#1c4437',
      mountainColor: '#091f1a',
      groundTop: '#12241d',
      groundBottom: '#07110d',
      roadColor: '#1e332a',
      roadEdgeColor: 'rgba(52, 211, 153, 0.42)',
      laneColor: 'rgba(167, 243, 208, 0.22)',
      accentColor: '#34d399',
    },
  },
  {
    id: 'ashen_wastes',
    name: 'Ashen Wastes',
    subtitle: 'Scorched obsidian flats where magma sentinels and the Cinder Behemoth hunt.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: [
      'magma_sentinel',
      'dire_boar',
      'shadow_stalker',
      'shieldbearer',
      'iron_brute',
    ],
    bossId: 'cinder_behemoth',
    hpMultiplier: 1.34,
    damageMultiplier: 1.24,
    lootBias: {
      label: '+20% Weapon Drops',
      weaponWeightBonus: 0.2,
    },
    unlockRequiresBiomeId: 'blighted_mire',
    palette: {
      skyTop: '#180907',
      skyMid: '#3a140d',
      skyBottom: '#6b2212',
      mountainColor: '#230b08',
      groundTop: '#1e110d',
      groundBottom: '#0d0706',
      roadColor: '#2f1c17',
      roadEdgeColor: 'rgba(249, 115, 22, 0.42)',
      laneColor: 'rgba(253, 186, 116, 0.24)',
      accentColor: '#f97316',
    },
  },
  {
    id: 'frostspire_keep',
    name: 'Frostspire Keep',
    subtitle: 'Glacial ramparts swept by blizzard steel, frost revenants, and the Glacier Sovereign.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: [
      'frost_revenant',
      'shieldbearer',
      'bone_slinger',
      'iron_brute',
      'shadow_stalker',
    ],
    bossId: 'glacier_sovereign_boss',
    hpMultiplier: 1.5,
    damageMultiplier: 1.34,
    lootBias: {
      label: '+20% Armor & +15% Scrap',
      armorWeightBonus: 0.2,
      scrapMultiplier: 1.15,
    },
    unlockRequiresBiomeId: 'ashen_wastes',
    palette: {
      skyTop: '#071322',
      skyMid: '#122c4a',
      skyBottom: '#234f78',
      mountainColor: '#0c1f35',
      groundTop: '#13273d',
      groundBottom: '#08121f',
      roadColor: '#213852',
      roadEdgeColor: 'rgba(125, 211, 252, 0.46)',
      laneColor: 'rgba(224, 242, 254, 0.26)',
      accentColor: '#38bdf8',
    },
  },
  {
    id: 'iron_citadel',
    name: 'Iron Citadel',
    subtitle: 'Armored fortress bridge guarded by Valkyrie Lancers and the Obsidian Warden.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: [
      'valkyrie_lancer',
      'shieldbearer',
      'magma_sentinel',
      'frost_revenant',
      'iron_brute',
    ],
    bossId: 'obsidian_warden',
    hpMultiplier: 1.66,
    damageMultiplier: 1.44,
    lootBias: {
      label: '+10% Epic+ Odds',
      epicRarityBonus: 0.1,
    },
    unlockRequiresBiomeId: 'frostspire_keep',
    palette: {
      skyTop: '#090915',
      skyMid: '#1b1635',
      skyBottom: '#332559',
      mountainColor: '#120e24',
      groundTop: '#151324',
      groundBottom: '#080710',
      roadColor: '#232036',
      roadEdgeColor: 'rgba(192, 132, 252, 0.4)',
      laneColor: 'rgba(216, 180, 254, 0.22)',
      accentColor: '#c084fc',
    },
  },
] as const;

export const BIOMES_BY_ID: Readonly<Record<BiomeId, BiomeDefinition>> = {
  twilight_road: BIOMES[0],
  blighted_mire: BIOMES[1],
  ashen_wastes: BIOMES[2],
  frostspire_keep: BIOMES[3],
  iron_citadel: BIOMES[4],
};

function cloneEnemyDef(enemy: EnemyDefinition, hpScale: number, dmgScale: number): EnemyDefinition {
  return {
    ...enemy,
    maxHp: Math.round(enemy.maxHp * hpScale),
    attackDamage: Math.round(enemy.attackDamage * dmgScale),
    approachShot: enemy.approachShot
      ? {
          triggerDistance: enemy.approachShot.triggerDistance,
          move: { ...enemy.approachShot.move },
        }
      : undefined,
    moves: enemy.moves.map((m) => ({ ...m })),
  };
}

/**
 * Builds the enemy roster for a given Biome, Wave (1..5 or Endless 6+), and Ascension Level (0..N).
 * - Wave 1 of Twilight Road keeps the exact starter trio for benchmark parity.
 * - Waves 2–4 deploy each Biome's signature 5-foe roster scaled by wave, biome, and ascension.
 * - Wave 5 spawns the Biome's signature Road Boss.
 * - Wave 6+ (Endless Mode): smooth exponential scaling (`1.12^(wave - 5)` standard,
 *   `1.16^(wave - 5)` bosses), rotating all 10 standard foes and 5 Road Bosses every 5 waves.
 */
export function getBiomeWaveEnemies(
  biomeId: BiomeId,
  waveNumber: number,
  ascensionLevel: number = 0,
): EnemyDefinition[] {
  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES[0];
  const safeWave = Math.max(1, Math.floor(waveNumber));
  const safeAscension = Math.max(0, Math.floor(ascensionLevel));

  const ascHpScale = 1 + safeAscension * 0.15;
  const ascDmgScale = 1 + safeAscension * 0.1;

  // Wave 5: Biome's signature Road Boss
  if (safeWave === biome.wavesPerRun) {
    const boss = ENEMIES_BY_ID[biome.bossId] ?? ENEMIES_BY_ID.iron_warlord;
    return [cloneEnemyDef(boss, ascHpScale, ascDmgScale)];
  }

  // Endless Mode (Wave 6+): Exponential scaling & rotating Road Boss every 5 waves (10, 15, 20...)
  if (safeWave > biome.wavesPerRun) {
    const endlessExp = Math.pow(ENDLESS_WAVE_EXPONENTIAL_BASE, safeWave - biome.wavesPerRun);

    if (safeWave % biome.wavesPerRun === 0) {
      const bossExp = Math.pow(ENDLESS_BOSS_EXPONENTIAL_BASE, safeWave - biome.wavesPerRun);
      const bossRotationIndex = (Math.floor(safeWave / biome.wavesPerRun) - 1) % BOSS_ENEMIES.length;
      const boss = BOSS_ENEMIES[bossRotationIndex] ?? ENEMIES_BY_ID.iron_warlord;
      return [cloneEnemyDef(boss, bossExp * ascHpScale, endlessExp * ascDmgScale)];
    }

    const allStandard: readonly EnemyDefinition[] = [...STARTER_ENEMIES, ...ADVANCED_ENEMIES];
    const rotated = allStandard.map((_, idx) => allStandard[(idx + safeWave) % allStandard.length]);
    const wave4BaseHp = (1 + 3 * 0.18) * biome.hpMultiplier;
    const wave4BaseDmg = (1 + 3 * 0.12) * biome.damageMultiplier;

    return rotated.map((enemy) =>
      cloneEnemyDef(enemy, wave4BaseHp * endlessExp * ascHpScale, wave4BaseDmg * endlessExp * ascDmgScale),
    );
  }

  // Wave 1 on Twilight Road uses classic starter trio; deeper waves & biomes introduce full roster
  const baseDefs: readonly EnemyDefinition[] =
    biomeId === 'twilight_road' && safeWave === 1
      ? STARTER_ENEMIES
      : biome.standardEnemyIds
          .map((id) => ENEMIES_BY_ID[id])
          .filter((def): def is EnemyDefinition => Boolean(def));

  const waveHpScale = (1 + (safeWave - 1) * 0.18) * biome.hpMultiplier * ascHpScale;
  const waveDmgScale = (1 + (safeWave - 1) * 0.12) * biome.damageMultiplier * ascDmgScale;

  return baseDefs.map((enemy) => cloneEnemyDef(enemy, waveHpScale, waveDmgScale));
}
