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
/** Slice 4.7: 3x per-wave HP growth slope for Waves 2–5 (0.14 -> 0.42/wave; Wave 1 stays 1.0x). */
export const EARLY_WAVE_HP_GROWTH_PER_WAVE = 0.42;
/** Slice 4.7: 3x per-wave HP deltas above 1.0 for Waves 6–9 ([1.65, 1.88, 2.12, 2.40] -> [2.95, 3.64, 4.36, 5.20]). */
export const SECOND_HALF_HP_CURVE: readonly number[] = [2.95, 3.64, 4.36, 5.2];
export const SECOND_HALF_DMG_CURVE: readonly number[] = [1.35, 1.46, 1.58, 1.72];
/** Controlled Endless per-wave HP slope anchored cleanly to Wave 9/10 scaled HP (finite through Wave 20+). */
export const ENDLESS_WAVE_HP_GROWTH_PER_WAVE = 0.36;
export const ENDLESS_BOSS_HP_GROWTH_PER_WAVE = 0.36;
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
    phase1Cycle: enemy.phase1Cycle ? [...enemy.phase1Cycle] : undefined,
    phase2Cycle: enemy.phase2Cycle ? [...enemy.phase2Cycle] : undefined,
    moves: enemy.moves.map((m) => ({ ...m })),
  };
}

/**
 * Builds the enemy roster for a given Biome, Wave (1..10 or Endless 11+), and Ascension Level (0..N).
 * - Wave 1 of Twilight Road keeps the exact starter trio at 1.0x HP for benchmark parity.
 * - Waves 2–4: 3x per-wave HP slope (`1 + (wave - 1) * 0.42`).
 * - Wave 5: reinforced Mid-Boss Champion (`isMidBoss: true`, `isArmored: true`, `scripted_cycle`).
 * - Waves 6–9: escalated biome waves using `SECOND_HALF_HP_CURVE` (`[2.95, 3.64, 4.36, 5.20]`).
 * - Wave 10: Biome's signature Road Boss (3x base HP, 5x base ATK).
 * - Wave 11+ (Endless Road): controlled linear HP ramp (`1 + 0.36 * (wave - 10)`) anchored smoothly
 *   to Wave 9/10's scaled HP so stats stay strictly finite through Wave 20+.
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

  // Wave 5: Mid-Boss Champion (reinforced signature elite with Armored Poise & scripted cycle)
  if (safeWave === MID_BOSS_WAVE) {
    const baseChampion = ENEMIES_BY_ID[biome.midBossEnemyId] ?? ENEMIES_BY_ID.iron_brute;
    const wave5BaseHpScale = 1 + (MID_BOSS_WAVE - 1) * EARLY_WAVE_HP_GROWTH_PER_WAVE;
    const wave5HpScale = wave5BaseHpScale * MID_BOSS_HP_MULTIPLIER * biome.hpMultiplier * ascHpScale;
    const wave5DmgScale = 1.32 * MID_BOSS_DAMAGE_MULTIPLIER * biome.damageMultiplier * ascDmgScale;
    const champion = cloneEnemyDef(baseChampion, wave5HpScale, wave5DmgScale);
    const primaryIds = champion.moves
      .filter((m) => !m.isComboFollowUpOnly && !m.enragedOnly)
      .map((m) => m.id);
    const orderedCycle =
      champion.openerMoveId && primaryIds.includes(champion.openerMoveId)
        ? [champion.openerMoveId, ...primaryIds.filter((id) => id !== champion.openerMoveId)]
        : primaryIds;
    return [
      {
        ...champion,
        name: `${baseChampion.name} Champion`,
        isArmored: true,
        isMidBoss: true,
        isBoss: false,
        patternMode: 'scripted_cycle',
        phase1Cycle: orderedCycle,
      },
    ];
  }

  // Wave 10: Biome's signature Road Boss
  if (safeWave === biome.wavesPerRun) {
    const boss = ENEMIES_BY_ID[biome.bossId] ?? ENEMIES_BY_ID.iron_warlord;
    return [cloneEnemyDef(boss, ascHpScale, ascDmgScale)];
  }

  // Endless Road (Wave 11+): Controlled finite HP ramp anchored to Wave 9/10 scaled HP + rotating Boss every 5 waves
  if (safeWave > biome.wavesPerRun) {
    const endlessWavesPast = safeWave - biome.wavesPerRun;
    const endlessDmgExp = Math.pow(ENDLESS_WAVE_EXPONENTIAL_BASE, endlessWavesPast);

    if (safeWave % 5 === 0) {
      const bossHpMult = 1 + endlessWavesPast * ENDLESS_BOSS_HP_GROWTH_PER_WAVE;
      const bossRotationIndex = (Math.floor(endlessWavesPast / 5) - 1) % BOSS_ENEMIES.length;
      const boss = BOSS_ENEMIES[bossRotationIndex] ?? ENEMIES_BY_ID.iron_warlord;
      return [cloneEnemyDef(boss, bossHpMult * ascHpScale, endlessDmgExp * ascDmgScale)];
    }

    const endlessHpMult = 1 + endlessWavesPast * ENDLESS_WAVE_HP_GROWTH_PER_WAVE;
    const allStandard: readonly EnemyDefinition[] = [...STARTER_ENEMIES, ...ADVANCED_ENEMIES];
    const rotated = allStandard.map((_, idx) => allStandard[(idx + safeWave) % allStandard.length]);
    const wave9BaseHp = SECOND_HALF_HP_CURVE[3] * biome.hpMultiplier;
    const wave9BaseDmg = SECOND_HALF_DMG_CURVE[3] * biome.damageMultiplier;

    return rotated.map((enemy) =>
      cloneEnemyDef(
        enemy,
        wave9BaseHp * endlessHpMult * ascHpScale,
        wave9BaseDmg * endlessDmgExp * ascDmgScale,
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

  // Waves 1–4: Wave 1 Twilight Road keeps exact starter trio at 1.0x HP; Waves 2–4 scale by 0.42/wave (3x slope)
  const baseDefs: readonly EnemyDefinition[] =
    biomeId === 'twilight_road' && safeWave === 1
      ? STARTER_ENEMIES
      : biome.standardEnemyIds
          .map((id) => ENEMIES_BY_ID[id])
          .filter((def): def is EnemyDefinition => Boolean(def));

  const waveHpScale =
    (1 + (safeWave - 1) * EARLY_WAVE_HP_GROWTH_PER_WAVE) * biome.hpMultiplier * ascHpScale;
  const waveDmgScale = (1 + (safeWave - 1) * 0.08) * biome.damageMultiplier * ascDmgScale;

  return baseDefs.map((enemy) => cloneEnemyDef(enemy, waveHpScale, waveDmgScale));
}
