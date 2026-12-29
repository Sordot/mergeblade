export const GRID_SIZE = 7 as const;
export const WAVES_PER_BIOME = 10 as const;
export const MID_BOSS_WAVE = 5 as const;
export const ENDLESS_START_WAVE = 11 as const;
export const ENDLESS_WALKER_TARGET_WAVE = 15 as const;

export type CellOffset = readonly [row: number, col: number];
export type ShapeCells = readonly CellOffset[];

export type ShapeId = '1x1' | '1x2' | '1x3' | 'L' | 'T' | 'hook' | 'Z' | '2x2';

/** Clockwise rotation in degrees. */
export type Rotation = 0 | 90 | 180 | 270;

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export const RARITY_ORDER: readonly Rarity[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
] as const;

export const RARITY_MULTIPLIERS: Readonly<Record<Rarity, number>> = {
  common: 1.0,
  uncommon: 1.35,
  rare: 1.8,
  epic: 2.4,
  legendary: 3.2,
} as const;

export type ItemCategory = 'weapon' | 'armor' | 'relic';

export type ItemArchetype = string;

export interface ItemStats {
  damage?: number;
  armor?: number;
  maxHp?: number;
  critChance?: number;
  blockWindow?: number;
  dodgeWindow?: number;
  attackSpeed?: number;
}

export type BonusAffixType =
  | 'critChance'
  | 'bonusDamage'
  | 'blockWindow'
  | 'dodgeWindow'
  | 'burnChance'
  | 'chillChance'
  | 'bleedChance'
  | 'shockChance';

export type StatusEffectType = 'burn' | 'chill' | 'bleed' | 'shock';

export interface EnemyStatusState {
  burnStacks: number;
  burnRemainingSec: number;
  burnTickAccumSec: number;
  chillRemainingSec: number;
  bleedStacks: number;
  bleedRemainingSec: number;
  bleedTickAccumSec: number;
  shockStacks: number;
  shockRemainingSec: number;
}

export interface PlayerStatusProfile {
  burnChance: number;
  burnTickDamage: number;
  burnTickIntervalSec: number;
  chillChance: number;
  bleedChance: number;
  bleedDamagePerStack: number;
  shockChance: number;
}

export interface BonusAffix {
  type: BonusAffixType;
  value: number;
  label: string;
}

export interface ItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  archetype: ItemArchetype;
  shape: ShapeCells;
  baseStats: ItemStats;
  /** Intrinsic primary swing cooldown in seconds (weapons only; unscaled by rarity). */
  attackCooldownSec?: number;
  /** Intrinsic active swing commitment lock before Defend is accepted (weapons only). */
  attackCommitSec?: number;
  /** Bonus recovery stagger added on hit for heavy weapons (halved vs bosses). */
  staggerSec?: number;
  /** Special/Ultimate charge gain multiplier on weapon hits (defaults to 1.0; 1.30 on Runic Staff). */
  chargeGainMultiplier?: number;
  description?: string;
}

export interface ItemInstance {
  instanceId: string;
  definitionId: string;
  name: string;
  category: ItemCategory;
  archetype: ItemArchetype;
  rarity: Rarity;
  shape: ShapeCells;
  baseStats: ItemStats;
  stats: ItemStats;
  attackCooldownSec?: number;
  attackCommitSec?: number;
  staggerSec?: number;
  chargeGainMultiplier?: number;
  bonusAffixes: readonly BonusAffix[];
}

export interface PlacedItem extends ItemInstance {
  row: number;
  col: number;
  rotation: Rotation;
}

export interface PlacementCandidate {
  row: number;
  col: number;
  rotation: Rotation;
}

export interface GridState {
  size: number;
  items: Record<string, PlacedItem>;
  cells: (string | null)[][];
}

export type RngFn = () => number;

export interface MergeOptions {
  rng?: RngFn;
  newInstanceId?: string;
}

export interface MergeResult {
  grid: GridState;
  mergedItem: PlacedItem;
  rolledAffix: BonusAffix | null;
  consumedIds: readonly [sourceId: string, targetId: string];
}

export type CompanionType = 'attack' | 'defend' | 'heal';

export interface CompanionTemplate {
  id: string;
  name: string;
  type: CompanionType;
  cooldownSec: number;
  basePower: number;
  description?: string;
}

export interface Companion {
  id: string;
  instanceId: string;
  name: string;
  type: CompanionType;
  rarity: Rarity;
  level: number;
  cooldownSec: number;
  power: number;
}

export interface CompanionRuntimeState {
  companion: Companion;
  cooldownRemainingSec: number;
  triggerCount: number;
  lastTriggeredAtSec: number | null;
}

export interface CompanionSystemState {
  elapsedSec: number;
  companions: CompanionRuntimeState[];
}

export type CompanionTriggerReason = 'interval' | 'telegraph' | 'parry';

export interface AttackCompanionAction {
  type: 'attack';
  companionId: string;
  companionInstanceId: string;
  companionName: string;
  triggeredAtSec: number;
  reason: 'interval';
  damage: number;
}

export interface DefendCompanionAction {
  type: 'defend';
  companionId: string;
  companionInstanceId: string;
  companionName: string;
  triggeredAtSec: number;
  reason: CompanionTriggerReason;
  shieldAmount: number;
  blockWindowBonusSec: number;
  durationSec: number;
}

export interface HealCompanionAction {
  type: 'heal';
  companionId: string;
  companionInstanceId: string;
  companionName: string;
  triggeredAtSec: number;
  reason: 'interval';
  healAmount: number;
}

export type CompanionAction =
  | AttackCompanionAction
  | DefendCompanionAction
  | HealCompanionAction;

export interface CompanionTickOptions {
  enemyTelegraph?: boolean;
  /** When false, attack companions hold ready at 0s cooldown until an enemy is in range. */
  allowAttack?: boolean;
  /** Optional override for maximum clamped delta step (defaults to MAX_COMPANION_TICK_DT_SEC). */
  maxDeltaSec?: number;
}

export interface CompanionTickResult {
  state: CompanionSystemState;
  actions: CompanionAction[];
}

export interface CombatSnapshot {
  playerHp: number;
  playerMaxHp: number;
  playerShield: number;
  activeBlockWindowBonusSec: number;
  enemyHp: number;
}

export type WeaponVisualArchetype =
  | 'sword'
  | 'axe'
  | 'dagger'
  | 'warhammer'
  | 'greatsword'
  | 'arcane_staff'
  | 'unarmed';

export type HeroClassId = 'vanguard' | 'skirmisher' | 'runesmith';

export interface HeroClassPassive {
  name: string;
  description: string;
  maxHpMultiplier: number;
  blockWindowBonusSec: number;
  critChanceBonus: number;
  perfectDodgeSpecialChargeBonusRatio: number;
  startingScrapBonus: number;
  salvageScrapMultiplier: number;
}

export interface HeroClassUltimateInfo {
  name: string;
  description: string;
}

export interface HeroClassDefinition {
  id: HeroClassId;
  name: string;
  role: string;
  description: string;
  accentColor: string;
  starterWeaponId: string;
  starterRelicId: string;
  starterCompanionId: string;
  unlockRequiresBiomeId?: BiomeId;
  unlockKeyCost?: number;
  passive: HeroClassPassive;
  ultimate: HeroClassUltimateInfo;
}

export interface SynergyLink {
  sourceId: string;
  targetId: string;
  label: string;
}

export interface SetBonusInfo {
  id: string;
  name: string;
  family: string;
  count: number;
  description: string;
}

export interface PlayerCombatStats {
  attackDamage: number;
  bonusDamage: number;
  totalAttackDamage: number;
  maxHp: number;
  totalArmor: number;
  armorMitigation: number;
  critChance: number;
  blockWindowBonusSec: number;
  dodgeWindowBonusSec: number;
  punishDamageMultiplier: number;
  defendWindowSec: number;
  perfectDodgeSpecialChargeBonusRatio: number;
  heroClassId?: HeroClassId;
  attackCooldownSec: number;
  attackCommitSec: number;
  staggerSec: number;
  chargeGainMultiplier: number;
  weaponArchetype: WeaponVisualArchetype;
  primaryWeaponArchetype: WeaponVisualArchetype;
  primaryWeaponId?: string;
  weaponRarity: Rarity | null;
  activeSynergies: readonly SynergyLink[];
  activeSetBonuses: readonly SetBonusInfo[];
  statusProfile: PlayerStatusProfile;
}

export type DefenseType = 'timed_defend';

export type EnemyArchetype =
  | 'bandit'
  | 'boar'
  | 'brute'
  | 'shieldbearer'
  | 'stalker'
  | 'bone_slinger'
  | 'plague_alchemist'
  | 'frost_revenant'
  | 'magma_sentinel'
  | 'valkyrie_lancer'
  | 'warlord_boss'
  | 'mire_hydra_boss'
  | 'behemoth_boss'
  | 'glacier_sovereign_boss'
  | 'warden_boss';

export type BiomeId =
  | 'twilight_road'
  | 'blighted_mire'
  | 'ashen_wastes'
  | 'frostspire_keep'
  | 'iron_citadel';

export interface BiomeLootBias {
  label: string;
  weaponWeightBonus?: number;
  armorWeightBonus?: number;
  relicWeightBonus?: number;
  scrapMultiplier?: number;
  epicRarityBonus?: number;
}

export interface BiomePalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  mountainColor: string;
  groundTop: string;
  groundBottom: string;
  roadColor: string;
  roadEdgeColor: string;
  laneColor: string;
  accentColor: string;
}

export interface BiomeDefinition {
  id: BiomeId;
  name: string;
  subtitle: string;
  wavesPerRun: number;
  standardEnemyIds: readonly string[];
  midBossEnemyId: string;
  bossId: string;
  hpMultiplier: number;
  damageMultiplier: number;
  lootBias: BiomeLootBias;
  unlockRequiresBiomeId?: BiomeId;
  palette: BiomePalette;
}

export type EnemyPhase = 'approaching' | 'idle' | 'telegraph' | 'recover' | 'staggered';

export type EnemyPatternMode = 'deck' | 'scripted_cycle';

export type EnemyAttackAnimVariant = 'primary' | 'alt' | 'signature';

export interface EnemyMove {
  id: string;
  name: string;
  defenseType: DefenseType;
  /** True for heavy/signature threats where Early Block only mitigates 30% instead of 60%. */
  heavyImpact?: boolean;
  /** Sprite animation strip used for this move (`'primary'`, `'alt'`, or Boss `'signature'`). */
  animVariant?: EnemyAttackAnimVariant;
  /** Active telegraph wind-up duration in seconds (excluding optional feint pause). */
  telegraphSec: number;
  /** Multiplier applied to the enemy's base `attackDamage`. */
  damageMultiplier: number;
  /** Post-strike recovery opening before the next idle/telegraph. */
  recoverySec: number;
  /** Optional brief mid-telegraph hesitation pause in seconds. */
  feintPauseSec?: number;
  /** Normalized `0..1` telegraph progress at which the feint pause triggers. */
  feintAtProgress?: number;
  /** Optional move ID chained immediately after this strike (2-hit combo). */
  followUpMoveId?: string;
  /** Brief delay in seconds before the chained follow-up move telegraph begins. */
  followUpDelaySec?: number;
  /** Optional reflective Counter-Stance duration entered after this strike. */
  counterStanceSec?: number;
  /** When true, this move is only executed as a chained follow-up and not rolled randomly. */
  isComboFollowUpOnly?: boolean;
  /** Positive selection weight for deterministic random selection. */
  weight: number;
  /** When true, this signature move only enters the Boss move pool in Enraged Phase 2. */
  enragedOnly?: boolean;
}

export interface ApproachShotSpec {
  /** Normalized road distance (`0..1`) at which the enemy pauses to fire a ranged shot. */
  triggerDistance: number;
  /** Telegraphed ranged move executed during approach. */
  move: EnemyMove;
}

export interface EnemyDefinition {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  maxHp: number;
  attackDamage: number;
  /** Target time in seconds to travel from `distance = 1.0` to `0.0`. */
  approachDurationSec: number;
  /** Short arrival delay before the opening move telegraph starts. */
  firstIdleSec: number;
  /** Short pause between subsequent moves. */
  betweenMoveIdleSec: number;
  /** Optional guaranteed first move ID on arrival. */
  openerMoveId?: string;
  /** Optional telegraphed ranged shot fired mid-approach before reaching melee. */
  approachShot?: ApproachShotSpec;
  /** Arrives with an Armor Poise layer reducing normal Attack damage by 40% until cracked. */
  isArmored?: boolean;
  /** Marks a Wave 5 Mid-Boss Champion (no wave timer cutoff; clears into `wave_clear` with Rare+ & Companion Box). */
  isMidBoss?: boolean;
  /** Marks a Wave 10 Road Boss or Endless Wave 15+ Boss (no wave timer cutoff; Wave 10 triggers `run_victory`). */
  isBoss?: boolean;
  /** Pattern cycling strategy: `'deck'` (shuffled bag, default for standard enemies) or `'scripted_cycle'` (authored rotation for Bosses/Mid-Bosses). */
  patternMode?: EnemyPatternMode;
  /** Authored Phase 1 move ID sequence for `'scripted_cycle'` enemies and bosses. */
  phase1Cycle?: readonly string[];
  /** Authored Phase 2 (Enraged <= 50% HP) move ID sequence for `'scripted_cycle'` bosses. */
  phase2Cycle?: readonly string[];
  /** Structured weighted moveset for this enemy. */
  moves: readonly EnemyMove[];
}

export interface ActiveEnemy {
  instanceId: string;
  definitionId: string;
  name: string;
  archetype: EnemyArchetype;
  hp: number;
  maxHp: number;
  attackDamage: number;
  approachDurationSec: number;
  firstIdleSec: number;
  betweenMoveIdleSec: number;
  openerMoveId?: string;
  approachShot?: ApproachShotSpec;
  approachShotFired: boolean;
  isFiringApproachShot: boolean;
  isMidBoss: boolean;
  isBoss: boolean;
  isEnraged: boolean;
  /** True if this enemy archetype spawned with Armored Poise (refreshed on Boss Phase 2 Enrage). */
  startsArmored: boolean;
  armorIntact: boolean;
  /** Brief Phase 2 Enrage roar guard timer (0.5s) reducing burst damage during transition. */
  enrageGuardRemainingSec: number;
  /** Warhammer hits landed while armor is intact (cracks armor on hit #2). */
  warhammerArmorHits: number;
  /** Tracks how many Endless Boss poise refresh thresholds (66%, 33%) have triggered. */
  endlessPoiseRefreshesDone: number;
  /** Pending chained follow-up move ID (2-hit combo). */
  pendingComboMoveId: string | null;
  /** Delay countdown before launching `pendingComboMoveId`. */
  pendingComboDelayRemainingSec: number;
  /** `0` normal strike, `1` first hit of combo chain, `2` follow-up hit of combo chain. */
  comboStep: 0 | 1 | 2;
  /** True if the player cleanly defended hit 1 of the current 2-hit combo. */
  comboFirstHitDefended: boolean;
  /** Remaining reflective Counter-Stance duration (`> 0` reflects basic Attacks). */
  counterStanceRemainingSec: number;
  /** Total weapon stagger applied during the current move cycle (anti-stunlock cap). */
  cycleWeaponStaggerAppliedSec: number;
  /** True once a non-boss enemy received its single heavy Punish-window pushback this cycle. */
  cyclePunishPushbackDone: boolean;
  /** Active pattern cycling mode (`'deck'` or `'scripted_cycle'`). */
  patternMode: EnemyPatternMode;
  /** Authored Phase 1 move cycle sequence (when using `'scripted_cycle'`). */
  phase1Cycle?: readonly string[];
  /** Authored Phase 2 (Enraged) move cycle sequence (when using `'scripted_cycle'`). */
  phase2Cycle?: readonly string[];
  /** Deterministic shuffle-bag queue of remaining move IDs for `'deck'` mode. */
  moveCycleQueue: string[];
  /** Current step cursor inside `phase1Cycle` / `phase2Cycle` for `'scripted_cycle'` mode. */
  moveCycleIndex: number;
  /** True once `'scripted_cycle'` has pivoted onto `phase2Cycle` after Enrage. */
  phase2CycleActive: boolean;
  moves: readonly EnemyMove[];
  /** Normalized distance along road: `1.0` far horizon -> `0.0` melee engagement. */
  distance: number;
  phase: EnemyPhase;
  phaseElapsedSec: number;
  phaseDurationSec: number;
  attackIndex: number;
  currentDefenseType: DefenseType;
  /** Currently executing move during `telegraph` / `recover`, or null outside a move. */
  activeMove: EnemyMove | null;
  /** Remaining mid-telegraph feint pause duration in seconds (`0` when not feinting). */
  feintRemainingSec: number;
  /** True once the active move's feint pause has already triggered. */
  feintTriggered: boolean;
  /** True once the active telegraph's Perfect Defend sweet-spot window-open cue has emitted. */
  windowOpenEmitted: boolean;
  /** Most recently selected move ID for deterministic anti-repeat tracking. */
  lastMoveId: string | null;
  /** Consecutive times `lastMoveId` was chosen. */
  consecutiveSameMoveCount: number;
  /** Remaining Vanguard Bastion Knockdown stun duration (`> 0` prevents new attacks/timers). */
  stunRemainingSec: number;
  /** Remaining Runesmith Gilded Lightning sunder/slow debuff duration (`> 0` boosts incoming DMG & slows inter-attack cadence). */
  sunderRemainingSec: number;
  /** Multiplier on incoming damage while `sunderRemainingSec > 0` (`1.25` when active, `1.0` otherwise). */
  sunderDamageTakenMult: number;
  /** Multiplier on inter-attack idle/recovery time while `sunderRemainingSec > 0` (`1.35` when active, `1.0` otherwise). */
  sunderAttackIntervalMult: number;
  /** Active elemental debuffs (burn, chill, bleed, shock). */
  statuses: EnemyStatusState;
}

export type CombatStatus = 'fighting' | 'wave_outro' | 'wave_clear' | 'run_victory' | 'defeated';

export interface PlayerCombatRuntime {
  hp: number;
  maxHp: number;
  shield: number;
  attackCooldownRemainingSec: number;
  attackCommitRemainingSec: number;
  attackBufferRemainingSec: number;
  defendBufferRemainingSec: number;
  attackHeld: boolean;
  defendHeld: boolean;
  defendHoldElapsedSec: number;
  defendDefendedThisHold: boolean;
  defendCooldownRemainingSec: number;
  guardCrushRemainingSec: number;
  punishWindowRemainingSec: number;
  companionBlockWindowBonusSec: number;
  companionBlockBuffRemainingSec: number;
  specialCharge: number;
  ultimateCharge: number;
  defenseStreak: number;
  /** Remaining queued Skirmisher Shadow Flurry strikes (`0` when inactive). */
  flurryHitsRemaining: number;
  /** 0-based index (`0..4`) of the next queued Shadow Flurry strike. */
  flurryNextHitIndex: number;
  /** Countdown (s) until the next queued Shadow Flurry strike resolves. */
  flurryTimerRemainingSec: number;
  /** Target enemy `instanceId` locked when Shadow Flurry began (cancels cleanly on KO). */
  flurryTargetEnemyId: string | null;
}

export type PlayerCombatState = PlayerCombatRuntime;

export interface CombatState {
  waveNumber: number;
  waveElapsedSec: number;
  waveDurationSec: number;
  /** True on Wave 5 Mid-Boss Champion encounters (no wave timer cutoff; clears into `wave_clear`). */
  isMidBossWave: boolean;
  /** True on Wave 10 Road Boss & Endless Wave 15+ Boss encounters (no cutoff; Wave 10 triggers `run_victory`). */
  isBossWave: boolean;
  /** Remaining duration of the post-wave outro beat before transitioning to `wave_clear` / `run_victory`. */
  outroRemainingSec: number;
  /** Short post-kill gap before the next enemy steps onto the road. */
  respawnDelayRemainingSec: number;
  /** True once wave timer hits 25s; halts new spawns until the active enemy is defeated. */
  isOvertime: boolean;
  status: CombatStatus;
  roadScrollDistance: number;
  enemiesDefeated: number;
  enemySpawnSeq: number;
  loadout: PlayerCombatStats;
  player: PlayerCombatRuntime;
  enemy: ActiveEnemy | null;
  enemyQueue: readonly EnemyDefinition[];
  companions: CompanionSystemState;
}

export type SpecialBonusEffect =
  | 'twin_rend'
  | 'crescent_wave'
  | 'cleave_rend'
  | 'earth_shock'
  | 'obsidian_cleave'
  | 'tri_rune_barrage'
  | 'iron_impact';

export type CombatEvent =
  | {
      type: 'player_attack';
      kind: 'basic' | 'special' | 'ultimate';
      hit: boolean;
      damage: number;
      crit: boolean;
      isPunish?: boolean;
      shieldGain?: number;
      weaponArchetype: WeaponVisualArchetype;
    }
  | {
      type: 'special_cast';
      weaponId: string;
      weaponArchetype: WeaponVisualArchetype;
      heroClassId: HeroClassId;
      damage: number;
      isCrit: boolean;
      isPunish: boolean;
      bonusEffect: SpecialBonusEffect;
    }
  | {
      type: 'ultimate_cast';
      heroClassId: HeroClassId;
      abilityName: string;
      weaponArchetype: WeaponVisualArchetype;
      damage: number;
      crit: boolean;
      isPunish: boolean;
      shieldGain: number;
      poiseBroken?: boolean;
      stunDurationSec?: number;
      flurryTotalHits?: number;
      debuffDurationSec?: number;
      damageTakenMult?: number;
      attackIntervalMult?: number;
    }
  | {
      type: 'flurry_hit';
      source: 'ultimate_flurry';
      hitIndex: number;
      totalHits: number;
      damage: number;
      crit: boolean;
      isPunish: boolean;
      bleedStacksApplied: number;
      totalBleedStacks: number;
      weaponArchetype: WeaponVisualArchetype;
    }
  | {
      type: 'player_defend_start';
    }
  | {
      type: 'enemy_damaged';
      enemyInstanceId: string;
      damage: number;
      crit: boolean;
      isPunish?: boolean;
      staggerAddedSec?: number;
      source: 'attack' | 'special' | 'ultimate' | 'counter' | 'companion' | 'status';
      remainingHp: number;
    }
  | {
      type: 'status_applied';
      enemyInstanceId: string;
      status: StatusEffectType;
      stacks: number;
      durationSec: number;
    }
  | {
      type: 'status_tick';
      enemyInstanceId: string;
      status: StatusEffectType;
      damage: number;
      stacks: number;
      discharged?: boolean;
      specialChargeGain?: number;
    }
  | {
      type: 'player_blocked';
      perfect: boolean;
      earlyBlock?: boolean;
      heavyImpact?: boolean;
      rawDamage: number;
      damageTaken: number;
      mitigatedDamage: number;
      counterDamage: number;
      punishWindowSec?: number;
    }
  | {
      type: 'enemy_feint_start';
      moveId: string;
      moveName: string;
      feintPauseSec: number;
    }
  | {
      type: 'enemy_window_open';
      moveId: string;
      moveName: string;
      windowSec: number;
      heavyImpact?: boolean;
    }
  | {
      type: 'combo_defended';
      enemyInstanceId: string;
      enemyName: string;
      specialChargeGain: number;
      ultimateChargeGain: number;
      punishBonusSec: number;
    }
  | {
      type: 'counter_reflected';
      enemyInstanceId: string;
      enemyName: string;
      reflectedDamage: number;
      shieldAbsorbed: number;
      hpDamage: number;
      reducedDamageDealt: number;
    }
  | {
      type: 'counter_shattered';
      enemyInstanceId: string;
      enemyName: string;
      by: 'special' | 'ultimate';
    }
  | {
      type: 'player_hit';
      rawDamage: number;
      mitigatedDamage: number;
      shieldAbsorbed: number;
      hpDamage: number;
    }
  | {
      type: 'enemy_telegraph_start';
      enemyInstanceId: string;
      enemyName: string;
      moveId: string;
      moveName: string;
      defenseType: DefenseType;
      heavyImpact?: boolean;
      animVariant?: EnemyAttackAnimVariant;
      telegraphSec: number;
      durationSec: number;
      isApproachShot?: boolean;
      comboStep?: 1 | 2;
    }
  | {
      type: 'armor_cracked';
      enemyInstanceId: string;
      enemyName: string;
      by: 'parry' | 'special' | 'ultimate' | 'warhammer';
    }
  | {
      type: 'boss_enraged';
      enemyInstanceId: string;
      enemyName: string;
    }
  | {
      type: 'enemy_defeated';
      enemyInstanceId: string;
      enemyName: string;
      archetype: EnemyArchetype;
    }
  | {
      type: 'companion_action';
      action: CompanionAction;
    }
  | {
      type: 'wave_outro_start';
      waveNumber: number;
      enemiesDefeated: number;
      durationSec: number;
    }
  | {
      type: 'wave_clear';
      waveNumber: number;
      enemiesDefeated: number;
    }
  | {
      type: 'run_victory';
      waveNumber: number;
      enemiesDefeated: number;
    }
  | {
      type: 'player_defeated';
      waveNumber: number;
    };

export interface CombatStepResult {
  state: CombatState;
  events: CombatEvent[];
}

export interface WaveRewardRarityOdds {
  readonly common: number;
  readonly uncommon: number;
  readonly rare: number;
  readonly epic: number;
  readonly legendary: number;
}

export type BackpackGrid = GridState;

export interface WaveRewardOptions {
  idPrefix?: string;
  /** Extra bonus items granted by Camp upgrades, Elite Ambushes, or Boss kills. */
  bonusItemCount?: number;
  /** Extra guaranteed Relic drops (e.g., Daily Relic Surge mutator). */
  bonusRelicCount?: number;
  /** Guarantees at least one Uncommon, Rare, or Epic drop. */
  guaranteedMinRarity?: 'uncommon' | 'rare' | 'epic';
  /** Additive rarity weight shift for Ascension levels. */
  rarityBoost?: number;
  /** Optional Biome-specific category & rarity loot bias. */
  lootBias?: BiomeLootBias;
  /** Optional current 7x7 grid for Grid-Aware Smart Loot & 2.0x discovery affinity. */
  grid?: GridState;
  /** Optional unplaced Loot Tray items (avoids feeding a 3rd unmerged copy when a pair already exists). */
  lootTray?: readonly ItemInstance[];
  /** Consecutive cleared waves without receiving a mergeable twin (`>= 1` triggers 100% pity). */
  wavesWithoutMergeTwin?: number;
}

export interface WaveRewardBundle {
  waveNumber: number;
  items: ItemInstance[];
  companionBoxCount: number;
  scrapReward: number;
  /** True when at least one dropped item can immediately merge with a non-Legendary item on `options.grid`. */
  hadMergeTwin: boolean;
}

export type CampUpgradeId =
  | 'starting_scrap'
  | 'extra_loot_choice'
  | 'companion_capacity'
  | 'forge_discount';

export interface CampUpgradeDefinition {
  id: CampUpgradeId;
  name: string;
  description: string;
  maxLevel: number;
  costsByLevel: readonly number[];
  effectLabels: readonly string[];
}

export interface CampBonuses {
  startingScrap: number;
  extraLootChoice: number;
  maxCompanions: number;
  forgeDiscountRatio: number;
}

export interface AscensionModifiers {
  level: number;
  enemyHpMultiplier: number;
  enemyDamageMultiplier: number;
  rarityBoost: number;
  scrapRewardMultiplier: number;
}

export interface LifetimeStats {
  runsCompleted: number;
  totalKills: number;
  perfectParries: number;
  perfectDodges: number;
  legendariesForged: number;
  highestEndlessWave: number;
}

export type DailyMutatorId = 'glass_cannon' | 'elemental_surge' | 'relic_surge' | 'iron_tempo';

export interface DailyMutator {
  id: DailyMutatorId;
  name: string;
  description: string;
  playerDamageMultiplier: number;
  enemyDamageMultiplier: number;
  statusDamageMultiplier: number;
  statusChanceMultiplier: number;
  bonusRelicsPerWave: number;
  enemyApproachMultiplier: number;
}

export interface DailyChallengeConfig {
  dateKey: string;
  seed: string;
  biomeId: BiomeId;
  ascensionLevel: number;
  mutator: DailyMutator;
}

export interface DailyHistoryEntry {
  dateKey: string;
  biomeId: BiomeId;
  ascensionLevel: number;
  mutatorId: DailyMutatorId;
  cleared: boolean;
  wavesCleared: number;
  perfectParries: number;
  perfectDodges: number;
  highestRarity: Rarity;
}

export type RunMode = 'standard' | 'daily' | 'endless';

export interface RunHistoryEntry {
  id: string;
  dateIso: string;
  mode: RunMode;
  biomeId: BiomeId;
  classId: HeroClassId;
  ascensionLevel: number;
  waveReached: number;
  victory: boolean;
  perfectParries: number;
  perfectDodges: number;
  highestRarity: Rarity;
}

export type FeatId =
  | 'first_blood'
  | 'untouchable'
  | 'ghost_step'
  | 'master_forger'
  | 'synergy_architect'
  | 'citadel_conqueror'
  | 'endless_walker'
  | 'class_master';

export interface FeatDefinition {
  id: FeatId;
  name: string;
  description: string;
  icon: string;
}

export type UiThemeId = 'twilight_slate' | 'gilded_forge' | 'obsidian_citadel';

export interface UiThemeDefinition {
  id: UiThemeId;
  name: string;
  description: string;
  requiredFeats: number;
}

export interface MetaProfile {
  version: number;
  ascensionKeys: number;
  unlockedBiomeIds: BiomeId[];
  unlockedClassIds: HeroClassId[];
  clearedClassIds: HeroClassId[];
  highestAscensionByBiome: Record<BiomeId, number>;
  campUpgrades: Record<CampUpgradeId, number>;
  hasSeenTutorial: boolean;
  lifetimeStats: LifetimeStats;
  dailyHistory: Record<string, DailyHistoryEntry>;
  discoveredItemIds: string[];
  discoveredEnemyIds: string[];
  runHistory: RunHistoryEntry[];
  unlockedFeatIds: FeatId[];
}

export interface RunSummaryStats {
  wavesCleared: number;
  enemiesDefeated: number;
  perfectParries: number;
  perfectDodges: number;
  guardCrushes: number;
  highestRarity: Rarity;
  ascensionKeysEarned: number;
  legendariesForged: number;
}

export type RoadChoiceKind = 'standard' | 'elite_ambush' | 'blood_shrine' | 'wandering_tinker';

export interface RoadChoice {
  id: string;
  kind: RoadChoiceKind;
  title: string;
  subtitle: string;
  riskLabel: string;
  rewardLabel: string;
  enemyHpMultiplier: number;
  enemyDamageMultiplier: number;
  startHpRatio: number;
  bonusClearItems: number;
  bonusClearMinRarity?: 'uncommon' | 'rare';
  bonusClearScrap: number;
  immediateScrap?: number;
  immediateRareRelic?: boolean;
  forgeSingleUseDiscountRatio?: number;
}
