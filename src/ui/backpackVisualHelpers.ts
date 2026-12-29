import {
  canItemsSynergize,
  canMergeItems,
  canPlaceItem,
  getRarityIndex,
  getWeaponTempoProfile,
  rotateShapeByDegrees,
  type GridState,
  type ItemCategory,
  type ItemInstance,
  type Rotation,
} from '../engine';

export interface TooltipStatCell {
  readonly label: string;
  readonly value: string;
  readonly accent?: 'gold' | 'cyan' | 'emerald';
}

export interface ItemSetTagInfo {
  readonly label: string;
  readonly currentCount: number;
  readonly targetCount: number;
  readonly isComplete: boolean;
}

export interface HoveredItemBoardInsights {
  readonly activeFocusItemId: string | null;
  readonly mergeTwinIds: Set<string>;
  readonly synergyPartnerIds: Set<string>;
  readonly synergyTargetCells: Set<string>;
}

const ALL_ROTATIONS: readonly Rotation[] = [0, 90, 180, 270] as const;

const CARDINAL_DIRS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

/**
 * Pure single-pass board analysis for a hovered, selected, or dragged item.
 * Computes:
 * - `mergeTwinIds`: placed grid items matching `canMergeItems(item, placed)`
 * - `synergyPartnerIds`: placed grid items matching `canItemsSynergize(item, placed)`
 * - `synergyTargetCells`: empty `"r,c"` cells orthogonally adjacent to at least one
 *   compatible synergy partner where `item` can validly fit (in at least one rotation)
 *   to form an active synergy link.
 * Never mutates `grid`.
 */
export function computeHoveredItemBoardInsights(
  grid: GridState,
  item: ItemInstance | null,
  source: 'grid' | 'tray' | null,
): HoveredItemBoardInsights {
  const mergeTwinIds = new Set<string>();
  const synergyPartnerIds = new Set<string>();
  const synergyTargetCells = new Set<string>();

  if (!item || !source) {
    return {
      activeFocusItemId: null,
      mergeTwinIds,
      synergyPartnerIds,
      synergyTargetCells,
    };
  }

  const isPlacedOnGrid = source === 'grid' && Boolean(grid.items[item.instanceId]);
  const activeFocusItemId = isPlacedOnGrid ? item.instanceId : null;

  for (const placed of Object.values(grid.items)) {
    if (placed.instanceId === item.instanceId) continue;
    if (canMergeItems(item, placed)) {
      mergeTwinIds.add(placed.instanceId);
    }
    if (canItemsSynergize(item, placed)) {
      synergyPartnerIds.add(placed.instanceId);
    }
  }

  // Compute valid open adjacent target sockets when inspecting/dragging an item with grid synergy partners
  if (synergyPartnerIds.size > 0 && source === 'tray') {
    const size = grid.size;
    const partnerAdjMask = new Uint8Array(size * size);
    let anyCandidateNeighbor = false;

    for (let r = 0; r < size; r++) {
      const rowCells = grid.cells[r];
      for (let c = 0; c < size; c++) {
        if (rowCells[c] !== null) continue;
        for (const [dr, dc] of CARDINAL_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          const neighborId = grid.cells[nr][nc];
          if (neighborId !== null && synergyPartnerIds.has(neighborId)) {
            partnerAdjMask[r * size + c] = 1;
            anyCandidateNeighbor = true;
            break;
          }
        }
      }
    }

    if (anyCandidateNeighbor) {
      const seenShapeKeys = new Set<string>();
      for (const rot of ALL_ROTATIONS) {
        const oriented = rotateShapeByDegrees(item.shape, rot);
        const shapeKey = oriented.map(([dr, dc]) => `${dr}:${dc}`).join('|');
        if (seenShapeKeys.has(shapeKey)) continue;
        seenShapeKeys.add(shapeKey);

        for (let anchorR = 0; anchorR < size; anchorR++) {
          for (let anchorC = 0; anchorC < size; anchorC++) {
            if (!canPlaceItem(grid, oriented, anchorR, anchorC)) continue;

            let touchesPartner = false;
            for (const [dr, dc] of oriented) {
              const cr = anchorR + dr;
              const cc = anchorC + dc;
              if (partnerAdjMask[cr * size + cc] === 1) {
                touchesPartner = true;
                break;
              }
            }

            if (touchesPartner) {
              for (const [dr, dc] of oriented) {
                const cr = anchorR + dr;
                const cc = anchorC + dc;
                if (partnerAdjMask[cr * size + cc] === 1) {
                  synergyTargetCells.add(`${cr},${cc}`);
                }
              }
            }
          }
        }
      }
    }
  }

  return {
    activeFocusItemId,
    mergeTwinIds,
    synergyPartnerIds,
    synergyTargetCells,
  };
}

/**
 * Formats structured primary stat cells for the chunky Obsidian Slab Tooltip
 * (`tabular-nums`, `>= 12px`), reflecting exact Slice 4.7 weapon/armor/relic values.
 */
export function buildTooltipPrimaryStats(item: ItemInstance): TooltipStatCell[] {
  const cells: TooltipStatCell[] = [];
  const tier = Math.max(0, getRarityIndex(item.rarity));

  if (item.category === 'weapon') {
    const dmg = item.stats.damage ?? 0;
    const tempo = getWeaponTempoProfile(item);
    const dps = Math.round((dmg / tempo.attackCooldownSec) * 10) / 10;

    cells.push({ label: 'DMG', value: `${dmg}`, accent: 'gold' });
    cells.push({ label: 'SPD', value: `${tempo.attackCooldownSec.toFixed(2)}s` });
    cells.push({ label: 'DPS', value: `${dps}` });
    if (tempo.staggerSec > 0) {
      cells.push({ label: 'STAGGER', value: `+${tempo.staggerSec.toFixed(2)}s` });
    }
    if (tempo.chargeGainMultiplier > 1) {
      cells.push({
        label: 'CHARGE',
        value: `${tempo.chargeGainMultiplier.toFixed(1)}×`,
        accent: 'cyan',
      });
    }
    return cells;
  }

  if (item.stats.maxHp !== undefined) {
    cells.push({ label: 'HP', value: `+${item.stats.maxHp}`, accent: 'emerald' });
  }
  if (item.stats.armor !== undefined) {
    cells.push({ label: 'ARM', value: `+${item.stats.armor}` });
  }
  if (item.stats.damage !== undefined) {
    cells.push({ label: 'DMG', value: `+${item.stats.damage}`, accent: 'gold' });
  }
  if (item.stats.critChance !== undefined) {
    cells.push({
      label: 'CRIT',
      value: `+${Math.round(item.stats.critChance * 1000) / 10}%`,
      accent: 'gold',
    });
  }
  const defendMs = Math.round(
    ((item.stats.blockWindow ?? 0) + (item.stats.dodgeWindow ?? 0)) * 1000,
  );
  if (defendMs > 0) {
    cells.push({ label: 'DEFEND', value: `+${defendMs}ms`, accent: 'cyan' });
  }
  if (item.archetype === 'buckler') {
    cells.push({ label: 'PUNISH', value: '+0.15×', accent: 'gold' });
  }

  // Intrinsic Slice 4.7 elemental relic status proc rates
  if (item.category === 'relic') {
    switch (item.archetype) {
      case 'flame_relic':
        cells.push({ label: 'BURN', value: '38%', accent: 'gold' });
        break;
      case 'frost_relic':
        cells.push({
          label: 'CHILL',
          value: `${Math.round((0.42 + tier * 0.05) * 100)}%`,
          accent: 'cyan',
        });
        break;
      case 'blood_relic':
        cells.push({
          label: 'BLEED',
          value: `${Math.min(100, Math.round((0.75 + tier * 0.08) * 100))}%`,
          accent: 'gold',
        });
        break;
      case 'storm_relic':
        cells.push({
          label: 'SHOCK',
          value: `${Math.round((0.42 + tier * 0.05) * 100)}%`,
          accent: 'cyan',
        });
        break;
      case 'chrono_prism':
        cells.push({
          label: 'CHILL/SHK',
          value: `${Math.round((0.28 + tier * 0.04) * 100)}%`,
          accent: 'cyan',
        });
        break;
    }
  }

  return cells;
}

/**
 * Returns one concise plain-English line for the Dedicated Synergy Rule Box (`⚡`).
 */
export function formatConciseSynergyRule(item: ItemInstance): string {
  if (item.category === 'relic') {
    switch (item.archetype) {
      case 'flame_relic':
        return 'Next to Weapon: +9% Weapon DMG & Burn';
      case 'frost_relic':
        return 'Next to Weapon/Armor: +0.15× Punish DMG';
      case 'storm_relic':
        return 'Next to Weapon: +6% Crit Chance each';
      case 'bastion_relic':
        return 'Next to Armor: +15% Armor & Max HP each';
      case 'blood_relic':
        return 'Next to Weapon (+10.8% DMG) or Armor (+15% ARM/HP)';
      case 'chrono_prism':
        return 'Next to Weapon/Armor: +0.15× Punish & +4% Crit';
      case 'titan_core':
        return 'Next to Weapon (+10.8% DMG) or Armor (+15% ARM/HP)';
      default:
        return 'Place next to compatible gear to activate bonuses';
    }
  }

  if (item.category === 'weapon') {
    if (item.archetype === 'arcane_staff') {
      return 'Next to Elem. Relic: +5% Elemental Proc each';
    }
    return 'Next to Relics: Activates DMG, Crit, or Punish';
  }

  return 'Next to Relics: Activates +15% Armor/HP or Punish';
}

function getSetFamiliesForItem(
  category: ItemCategory,
  archetype: string,
): readonly { family: string; label: string }[] {
  if (category === 'weapon') {
    return [{ family: 'vanguard', label: 'VANGUARD SET' }];
  }
  if (category === 'armor' || archetype === 'bastion_relic' || archetype === 'titan_core') {
    return [{ family: 'bastion', label: 'BASTION SET' }];
  }
  switch (archetype) {
    case 'flame_relic':
      return [{ family: 'flame', label: 'FLAME SET' }];
    case 'frost_relic':
      return [{ family: 'frost', label: 'FROST SET' }];
    case 'storm_relic':
      return [{ family: 'storm', label: 'STORM SET' }];
    case 'blood_relic':
      return [{ family: 'blood', label: 'BLOOD SET' }];
    case 'chrono_prism':
      return [
        { family: 'frost', label: 'FROST SET' },
        { family: 'storm', label: 'STORM SET' },
      ];
    default:
      return [];
  }
}

/**
 * Computes live 2-piece Set Bonus progress (`BASTION SET (1/2)`, `FLAME SET (2/2)`)
 * across currently placed grid items for the inspected item.
 */
export function getItemSetTags(item: ItemInstance, grid: GridState): ItemSetTagInfo[] {
  const families = getSetFamiliesForItem(item.category, item.archetype);
  if (families.length === 0) return [];

  const counts: Record<string, number> = {
    vanguard: 0,
    bastion: 0,
    flame: 0,
    frost: 0,
    storm: 0,
    blood: 0,
  };

  for (const placed of Object.values(grid.items)) {
    for (const entry of getSetFamiliesForItem(placed.category, placed.archetype)) {
      counts[entry.family] = (counts[entry.family] ?? 0) + 1;
    }
  }

  return families.map((entry) => {
    const count = counts[entry.family] ?? 0;
    return {
      label: entry.label,
      currentCount: count,
      targetCount: 2,
      isComplete: count >= 2,
    };
  });
}

/**
 * Formats specific, non-abbreviated multiplier text for a single hovered Synergy Beam
 * (e.g. `"+0.15× Punish • +4% Crit"`, `"+10.8% Weapon DMG"`, `"+15% Armor & Max HP"`).
 */
export function formatSynergyBeamDetail(rawLabel: string): string {
  const trimmed = rawLabel.trim();
  if (!trimmed) return '⚡ Synergy Bonus';
  if (trimmed.includes('0.15x Punish & +4% Crit')) {
    return '+0.15× Punish • +4% Crit';
  }
  if (trimmed.includes('0.15x Punish')) {
    return '+0.15× Punish DMG';
  }
  if (trimmed.includes('15% Armor & HP')) {
    return '+15% Armor & Max HP';
  }
  if (trimmed.includes('Elemental')) {
    return '+5% Elem. Proc';
  }
  return trimmed.replace(/(\d)x\b/g, '$1×');
}

/**
 * Compact fallback label formatter retained for backwards-compatible callers/tests.
 */
export function summarizeSynergyBeamLabel(rawLabel: string): string {
  return formatSynergyBeamDetail(rawLabel);
}

export interface SynergyBeamSegment {
  readonly key: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/**
 * Pure geometric hit-test in `0..700` SVG grid coordinates finding the closest hovered
 * synergy beam shaft / midpoint node without intercepting item center clicks or drags.
 */
export function findHoveredSynergyBeam<T extends SynergyBeamSegment>(
  svgX: number,
  svgY: number,
  beams: readonly T[],
): T | null {
  if (beams.length === 0) return null;

  let bestBeam: T | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < beams.length; i++) {
    const b = beams[i];
    const dx = b.x2 - b.x1;
    const dy = b.y2 - b.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) continue;

    const midX = (b.x1 + b.x2) * 0.5;
    const midY = (b.y1 + b.y2) * 0.5;
    const midDist = Math.hypot(svgX - midX, svgY - midY);

    const rawT = ((svgX - b.x1) * dx + (svgY - b.y1) * dy) / lenSq;
    // Keep item center anchors (t < 0.22 or t > 0.78) reserved for item hover tooltips
    const onInteriorShaft = rawT >= 0.22 && rawT <= 0.78;
    const clampedT = Math.max(0.22, Math.min(0.78, rawT));
    const projX = b.x1 + clampedT * dx;
    const projY = b.y1 + clampedT * dy;
    const shaftDist = Math.hypot(svgX - projX, svgY - projY);

    const hitsMidNode = midDist <= 24;
    const hitsShaft = onInteriorShaft && shaftDist <= 18;
    if (!hitsMidNode && !hitsShaft) continue;

    // Prefer direct midpoint-node proximity when multiple beams share a hub item
    const score = Math.min(midDist * 0.85, shaftDist);
    if (score < bestScore) {
      bestScore = score;
      bestBeam = b;
    }
  }

  return bestBeam;
}
