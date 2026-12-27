import {
  MID_BOSS_WAVE,
  WAVES_PER_BIOME,
  type BiomeDefinition,
  type BiomeId,
  type EnemyDefinition,
} from '../engine/types';
import { ADVANCED_ENEMIES, BOSS_ENEMIES, ENEMIES_BY_ID, STARTER_ENEMIES } from './enemies';

export const WAVES_PER_BIOME_RUN = WAVES_PER_BIOME;
export const MID_BOSS_HP_MULTIPLIER = 10.8;
export const MID_BOSS_DAMAGE_MULTIPLIER = 1.3;
export const ENDLESS_WAVE_EXPONENTIAL_BASE = 1.12;
export const ENDLESS_BOSS_EXPONENTIAL_BASE = 1.21;

export const BIOMES: readonly BiomeDefinition[] = [
  {
    id: 'twilight_road',
    name: 'Twilight Road',
    subtitle: 'Moonlit frontier highway prowled by bandits, bone slingers, and the Iron Warlord.',
    wavesPerRun: WAVES_PER_BIOME_RUN,
    standardEnemyIds: ['road_bandit', 'dire_boar', 'bone_slinger', 'iron_brute', 'shieldbearer'],
    midBossEnemyId: 'iron_brute',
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
    midBossEnemyId: 'plague_alchemist',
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
    midBossEnemyId: 'magma_sentinel',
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
    midBossEnemyId: 'frost_revenant',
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
    midBossEnemyId: 'valkyrie_lancer',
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

const SECOND_HALF_HP_CURVE: readonly number[] = [1.65, 1.88, 2.12, 2.4];
const SECOND_HALF_DMG_CURVE: readonly number[] = [1.35, 1.46, 1.58, 1.72];

/**
 * Builds the enemy roster for a given Biome, Wave (1..10 or Endless 11+), and Ascension Level (0..N).
 * - Wave 1 of Twilight Road keeps the exact starter trio for benchmark parity.
 * - Waves 1–4: opening skirmish through each Biome's signature roster.
 * - Wave 5: reinforced Mid-Boss Champion (`isMidBoss: true`, `isArmored: true`).
 * - Waves 6–9: escalated biome waves introducing full combo/Counter-Stance packs.
 * - Wave 10: Biome's signature Road Boss.
 * - Wave 11+ (Endless Road): smooth exponential scaling (`1.12^(wave - 10)` standard,
 *   `1.24^(wave - 10)` bosses), rotating all 10 standard foes and 5 Road Bosses every 5 waves (15, 20, 25...).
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

  // Wave 5: Mid-Boss Champion (reinforced signature elite with Armored Poise & Champion badge)
  if (safeWave === MID_BOSS_WAVE) {
    const baseChampion = ENEMIES_BY_ID[biome.midBossEnemyId] ?? ENEMIES_BY_ID.iron_brute;
    const wave5HpScale = 1.56 * MID_BOSS_HP_MULTIPLIER * biome.hpMultiplier * ascHpScale;
    const wave5DmgScale = 1.32 * MID_BOSS_DAMAGE_MULTIPLIER * biome.damageMultiplier * ascDmgScale;
    const champion = cloneEnemyDef(baseChampion, wave5HpScale, wave5DmgScale);
    return [
      {
        ...champion,
        name: `${baseChampion.name} Champion`,
        isArmored: true,
        isMidBoss: true,
        isBoss: false,
      },
    ];
  }

  // Wave 10: Biome's signature Road Boss
  if (safeWave === biome.wavesPerRun) {
    const boss = ENEMIES_BY_ID[biome.bossId] ?? ENEMIES_BY_ID.iron_warlord;
    return [cloneEnemyDef(boss, ascHpScale, ascDmgScale)];
  }

  // Endless Road (Wave 11+): Exponential scaling & rotating Road Boss every 5 waves (15, 20, 25...)
  if (safeWave > biome.wavesPerRun) {
    const endlessWavesPast = safeWave - biome.wavesPerRun;
    const endlessExp = Math.pow(ENDLESS_WAVE_EXPONENTIAL_BASE, endlessWavesPast);

    if (safeWave % 5 === 0) {
      const bossExp = Math.pow(ENDLESS_BOSS_EXPONENTIAL_BASE, endlessWavesPast);
      const bossRotationIndex = (Math.floor(endlessWavesPast / 5) - 1) % BOSS_ENEMIES.length;
      const boss = BOSS_ENEMIES[bossRotationIndex] ?? ENEMIES_BY_ID.iron_warlord;
      return [cloneEnemyDef(boss, bossExp * ascHpScale, endlessExp * ascDmgScale)];
    }

    const allStandard: readonly EnemyDefinition[] = [...STARTER_ENEMIES, ...ADVANCED_ENEMIES];
    const rotated = allStandard.map((_, idx) => allStandard[(idx + safeWave) % allStandard.length]);
    const wave9BaseHp = SECOND_HALF_HP_CURVE[3] * biome.hpMultiplier;
    const wave9BaseDmg = SECOND_HALF_DMG_CURVE[3] * biome.damageMultiplier;

    return rotated.map((enemy) =>
      cloneEnemyDef(
        enemy,
        wave9BaseHp * endlessExp * ascHpScale,
        wave9BaseDmg * endlessExp * ascDmgScale,
      ),
    );
  }

  // Waves 6–9: Escalated second half (biome roster + elite combo/counter-stance pressure)
  if (safeWave > MID_BOSS_WAVE) {
    const idx = Math.min(SECOND_HALF_HP_CURVE.length - 1, safeWave - MID_BOSS_WAVE - 1);
    const waveHpScale = SECOND_HALF_HP_CURVE[idx] * biome.hpMultiplier * ascHpScale;
    const waveDmgScale = SECOND_HALF_DMG_CURVE[idx] * biome.damageMultiplier * ascDmgScale;

    const baseDefs = biome.standardEnemyIds
      .map((id) => ENEMIES_BY_ID[id])
      .filter((def): def is EnemyDefinition => Boolean(def));
    // Rotate queue start by wave so later waves open with heavier/combo elites
    const rotatedDefs = baseDefs.map((_, i) => baseDefs[(i + idx + 1) % baseDefs.length]);
    return rotatedDefs.map((enemy) => cloneEnemyDef(enemy, waveHpScale, waveDmgScale));
  }

  // Waves 1–4: Wave 1 Twilight Road keeps exact starter trio; Waves 2–4 & deeper biomes use biome roster
  const baseDefs: readonly EnemyDefinition[] =
    biomeId === 'twilight_road' && safeWave === 1
      ? STARTER_ENEMIES
      : biome.standardEnemyIds
          .map((id) => ENEMIES_BY_ID[id])
          .filter((def): def is EnemyDefinition => Boolean(def));

  const waveHpScale = (1 + (safeWave - 1) * 0.14) * biome.hpMultiplier * ascHpScale;
  const waveDmgScale = (1 + (safeWave - 1) * 0.08) * biome.damageMultiplier * ascDmgScale;

  return baseDefs.map((enemy) => cloneEnemyDef(enemy, waveHpScale, waveDmgScale));
}
