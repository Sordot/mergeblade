export const GRID_SIZE = 7 as const;

export type CellOffset = readonly [row: number, col: number];
export type ShapeCells = readonly CellOffset[];

export type ShapeId = '1x1' | '1x2' | 'L' | 'T' | 'hook';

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
  attackSpeed?: number;
}

export type BonusAffixType = 'critChance' | 'bonusDamage' | 'blockWindow';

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

export type CompanionTriggerReason = 'interval' | 'telegraph';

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
