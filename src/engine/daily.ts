import {
  MID_BOSS_WAVE,
  WAVES_PER_BIOME,
  type BiomeId,
  type DailyChallengeConfig,
  type DailyMutator,
  type DailyMutatorId,
  type EnemyDefinition,
  type PlayerCombatStats,
  type Rarity,
  type RngFn,
  type RunSummaryStats,
} from './types';

const DAILY_BIOME_POOL: readonly BiomeId[] = [
  'twilight_road',
  'blighted_mire',
  'ashen_wastes',
  'frostspire_keep',
  'iron_citadel',
] as const;

export const DAILY_MUTATORS: readonly DailyMutator[] = [
  {
    id: 'glass_cannon',
    name: 'Glass Cannon',
    description: '+25% Player DMG and +25% Enemy DMG across every wave.',
    playerDamageMultiplier: 1.25,
    enemyDamageMultiplier: 1.25,
    statusDamageMultiplier: 1.0,
    statusChanceMultiplier: 1.0,
    bonusRelicsPerWave: 0,
    enemyApproachMultiplier: 1.0,
  },
  {
    id: 'elemental_surge',
    name: 'Elemental Surge',
    description: '+40% Status Effect damage and +40% trigger chance.',
    playerDamageMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    statusDamageMultiplier: 1.4,
    statusChanceMultiplier: 1.4,
    bonusRelicsPerWave: 0,
    enemyApproachMultiplier: 1.0,
  },
  {
    id: 'relic_surge',
    name: 'Relic Surge',
    description: '+1 guaranteed bonus Relic dropped after every cleared wave.',
    playerDamageMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    statusDamageMultiplier: 1.0,
    statusChanceMultiplier: 1.0,
    bonusRelicsPerWave: 1,
    enemyApproachMultiplier: 1.0,
  },
  {
    id: 'iron_tempo',
    name: 'Iron Tempo',
    description: 'Enemies close the road 25% faster for relentless combat tempo.',
    playerDamageMultiplier: 1.0,
    enemyDamageMultiplier: 1.0,
    statusDamageMultiplier: 1.0,
    statusChanceMultiplier: 1.0,
    bonusRelicsPerWave: 0,
    enemyApproachMultiplier: 0.75,
  },
] as const;

export const DAILY_MUTATORS_BY_ID: Readonly<Record<DailyMutatorId, DailyMutator>> = {
  glass_cannon: DAILY_MUTATORS[0],
  elemental_surge: DAILY_MUTATORS[1],
  relic_surge: DAILY_MUTATORS[2],
  iron_tempo: DAILY_MUTATORS[3],
};

/**
 * Deterministic 32-bit FNV-1a string hash producing a uint32 seed.
 */
export function hashSeedString(seedString: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seedString.length; i++) {
    hash ^= seedString.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash === 0 ? 0x9e3779b9 : hash >>> 0;
}

/**
 * Fast, deterministic Mulberry32 PRNG seeded from an arbitrary string.
 * Returns numbers uniformly in `[0, 1)`.
 */
export function createSeededRng(seedString: string): RngFn {
  let a = hashSeedString(seedString);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Formats a `Date` into canonical `YYYY-MM-DD` Daily Road key.
 */
export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministically builds the Daily Road challenge configuration for `dateKey` (`YYYY-MM-DD`).
 */
export function getDailyChallengeConfig(dateKey: string): DailyChallengeConfig {
  const normalizedKey = dateKey.trim() || '2026-01-01';
  const seed = `mergeblade_daily_${normalizedKey}`;
  const rng = createSeededRng(seed);

  const biomeIdx = Math.min(DAILY_BIOME_POOL.length - 1, Math.floor(rng() * DAILY_BIOME_POOL.length));
  const ascensionLevel = Math.min(2, Math.floor(rng() * 3));
  const mutatorIdx = Math.min(DAILY_MUTATORS.length - 1, Math.floor(rng() * DAILY_MUTATORS.length));

  return {
    dateKey: normalizedKey,
    seed,
    biomeId: DAILY_BIOME_POOL[biomeIdx],
    ascensionLevel,
    mutator: DAILY_MUTATORS[mutatorIdx],
  };
}

/**
 * Applies Daily mutator modifiers immutably to a wave's enemy roster.
 */
export function applyDailyMutatorToEnemies(
  enemies: readonly EnemyDefinition[],
  mutator: DailyMutator | null | undefined,
): EnemyDefinition[] {
  if (!mutator) {
    return enemies.map((e) => ({ ...e, moves: e.moves.map((m) => ({ ...m })) }));
  }

  return enemies.map((e) => ({
    ...e,
    attackDamage: Math.max(1, Math.round(e.attackDamage * mutator.enemyDamageMultiplier)),
    approachDurationSec: Math.max(
      0.35,
      Math.round(e.approachDurationSec * mutator.enemyApproachMultiplier * 1000) / 1000,
    ),
    moves: e.moves.map((m) => ({ ...m })),
  }));
}

/**
 * Applies Daily mutator modifiers immutably to derived `PlayerCombatStats`.
 */
export function applyDailyMutatorToLoadout(
  loadout: PlayerCombatStats,
  mutator: DailyMutator | null | undefined,
): PlayerCombatStats {
  if (!mutator) return loadout;

  const attackDamage = Math.max(1, Math.round(loadout.attackDamage * mutator.playerDamageMultiplier));
  const bonusDamage = Math.round(loadout.bonusDamage * mutator.playerDamageMultiplier);
  const totalAttackDamage = attackDamage + bonusDamage;

  const sp = loadout.statusProfile;
  const scaleChance = (v: number) =>
    v > 0 ? Math.min(0.95, Math.round(v * mutator.statusChanceMultiplier * 1000) / 1000) : 0;

  return {
    ...loadout,
    attackDamage,
    bonusDamage,
    totalAttackDamage,
    statusProfile: {
      ...sp,
      burnChance: scaleChance(sp.burnChance),
      burnTickDamage:
        sp.burnTickDamage > 0
          ? Math.max(1, Math.round(sp.burnTickDamage * mutator.statusDamageMultiplier))
          : 0,
      chillChance: scaleChance(sp.chillChance),
      bleedChance: scaleChance(sp.bleedChance),
      bleedDamagePerStack:
        sp.bleedDamagePerStack > 0
          ? Math.max(1, Math.round(sp.bleedDamagePerStack * mutator.statusDamageMultiplier))
          : 0,
      shockChance: scaleChance(sp.shockChance),
    },
  };
}

const RARITY_EMOJI: Readonly<Record<Rarity, string>> = {
  common: '⬜',
  uncommon: '🟩',
  rare: '🟦',
  epic: '🟪',
  legendary: '🟨',
};

/**
 * Builds a spoiler-free copyable results grid for Daily Road completions/attempts.
 */
export function formatDailyShareText(
  summary: RunSummaryStats,
  config: DailyChallengeConfig,
  biomeName: string,
  cleared: boolean,
  topItemRarities: readonly Rarity[] = [],
): string {
  const wavesDisplay = `${Math.min(WAVES_PER_BIOME, summary.wavesCleared)}/${WAVES_PER_BIOME}`;
  const trophy = cleared ? ' 🏆' : ' 💀';
  const ascTag = config.ascensionLevel > 0 ? ` (A${config.ascensionLevel})` : ' (A0)';

  const waveCells: string[] = [];
  for (let w = 1; w <= WAVES_PER_BIOME; w++) {
    if (w <= summary.wavesCleared) {
      waveCells.push(w === WAVES_PER_BIOME ? '👑' : w === MID_BOSS_WAVE ? '⭐' : '🟩');
    } else if (!cleared && w === summary.wavesCleared + 1) {
      waveCells.push('🟥');
    } else {
      waveCells.push('⬛');
    }
  }

  const rarityGems =
    topItemRarities.length > 0
      ? topItemRarities.slice(0, 4).map((r) => RARITY_EMOJI[r]).join('')
      : RARITY_EMOJI[summary.highestRarity];

  const totalPerfectDefends = summary.perfectParries + summary.perfectDodges;
  const line1 = `Mergeblade Daily ${config.dateKey} | ${biomeName}${ascTag} | Wave ${wavesDisplay}${trophy}`;
  const line2 = `Mutator: ${config.mutator.name} | 🛡 ${totalPerfectDefends} Perfect Defends`;
  const line3 = `${waveCells.join('')} ${rarityGems}`;
  return `${line1}\n${line2}\n${line3}`;
}
