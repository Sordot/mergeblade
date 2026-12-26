import type { BiomeDefinition, BiomeId, EnemyDefinition } from '../engine/types';
import { ENEMIES_BY_ID, STARTER_ENEMIES } from './enemies';

export const WAVES_PER_BIOME_RUN = 5;

export const BIOMES: readonly BiomeDefinition[] = [
  {
    id: 'twilight_road',
    name: 'Twilight Road',
    subtitle: 'Moonlit frontier highway prowled by bandits, boars, and the Iron Warlord.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: ['road_bandit', 'dire_boar', 'iron_brute', 'shieldbearer', 'shadow_stalker'],
    bossId: 'iron_warlord',
    hpMultiplier: 1.0,
    damageMultiplier: 1.0,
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
    id: 'ashen_wastes',
    name: 'Ashen Wastes',
    subtitle: 'Scorched obsidian flats where stalkers and the Cinder Behemoth hunt.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: ['dire_boar', 'shadow_stalker', 'road_bandit', 'shieldbearer', 'iron_brute'],
    bossId: 'cinder_behemoth',
    hpMultiplier: 1.22,
    damageMultiplier: 1.15,
    unlockRequiresBiomeId: 'twilight_road',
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
    id: 'iron_citadel',
    name: 'Iron Citadel',
    subtitle: 'Armored fortress bridge guarded by Shieldbearers and the Obsidian Warden.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: ['shieldbearer', 'iron_brute', 'shadow_stalker', 'road_bandit'],
    bossId: 'obsidian_warden',
    hpMultiplier: 1.45,
    damageMultiplier: 1.28,
    unlockRequiresBiomeId: 'ashen_wastes',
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
  ashen_wastes: BIOMES[1],
  iron_citadel: BIOMES[2],
};

/**
 * Builds the enemy roster for a given Biome, Wave (1..5), and Ascension Level (0..N).
 * - Wave 1 of Twilight Road at Ascension 0 keeps the exact starter trio for benchmark parity.
 * - Waves 2–4 mix in Shieldbearer and Shadow Stalker scaled by wave, biome, and ascension.
 * - Wave 5 spawns the single Biome Road Boss.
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

  // Wave 5: Single Road Boss encounter
  if (safeWave >= biome.wavesPerRun) {
    const boss = ENEMIES_BY_ID[biome.bossId] ?? ENEMIES_BY_ID.iron_warlord;
    return [
      {
        ...boss,
        maxHp: Math.round(boss.maxHp * ascHpScale),
        attackDamage: Math.round(boss.attackDamage * ascDmgScale),
        moves: boss.moves.map((m) => ({ ...m })),
      },
    ];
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

  return baseDefs.map((enemy) => ({
    ...enemy,
    maxHp: Math.round(enemy.maxHp * waveHpScale),
    attackDamage: Math.round(enemy.attackDamage * waveDmgScale),
    moves: enemy.moves.map((m) => ({ ...m })),
  }));
}
