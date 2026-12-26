import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  BUY_COMPANION_BOX_BASE_COST,
  FORGE_ITEM_BASE_COST,
  WANDERING_TINKER_DISCOUNT_RATIO,
  canMergeItems,
  canPlaceItem,
  getCampBonuses,
  getDiscountedForgeCost,
  getItemAtCell,
  getOccupiedCellCount,
  getOccupiedCells,
  getRarityIndex,
  getShapeDimensions,
  getSwapPlan,
  previewLoadoutDelta,
  previewPlacementSynergies,
  rotateShapeByDegrees,
  type CellOffset,
  type GridState,
  type ItemInstance,
  type LoadoutPreviewAction,
  type LoadoutStatDelta,
  type PlacedItem,
  type Rotation,
  type SynergyLink,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { BackpackGrid } from './BackpackGrid';
import { ItemInspector } from './ItemInspector';
import { LootTray } from './LootTray';
import { RoadForkBar } from './RoadForkBar';
import { RouteStrip } from './RouteStrip';

const DRAG_THRESHOLD_PX = 6;

export interface DragSession {
  pointerId: number;
  source: 'grid' | 'tray';
  item: ItemInstance;
  rotation: Rotation;
  grabOffsetRow: number;
  grabOffsetCol: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  isDragging: boolean;
  cellSizePx: number;
}

export type GridDropPreview =
  | {
      kind: 'merge';
      targetId: string;
      cells: CellOffset[];
    }
  | {
      kind: 'valid';
      row: number;
      col: number;
      cells: CellOffset[];
      previewSynergies: SynergyLink[];
    }
  | {
      kind: 'swap';
      row: number;
      col: number;
      displacedId: string;
      displacedCells: CellOffset[];
      cells: CellOffset[];
      previewSynergies: SynergyLink[];
    }
  | {
      kind: 'invalid';
      row: number;
      col: number;
      cells: CellOffset[];
    };

export function getArchetypeShortCode(archetype: string): string {
  switch (archetype) {
    case 'sword':
      return 'SWD';
    case 'axe':
      return 'AXE';
    case 'dagger':
      return 'DAG';
    case 'warhammer':
      return 'HAM';
    case 'chestplate':
      return 'ARM';
    case 'shield':
      return 'SHD';
    case 'buckler':
      return 'BCK';
    case 'flame_relic':
      return 'FLM';
    case 'frost_relic':
      return 'FRS';
    case 'bastion_relic':
      return 'BST';
    case 'storm_relic':
      return 'STM';
    case 'blood_relic':
      return 'BLD';
    case 'chrono_prism':
      return 'CHR';
    case 'titan_core':
      return 'TTN';
    default:
      return archetype.slice(0, 3).toUpperCase();
  }
}

export function getRarityPips(rarity: ItemInstance['rarity']): string {
  const tier = getRarityIndex(rarity) + 1;
  return tier === 5 ? '★★★★★' : '●'.repeat(Math.max(1, tier));
}

function computeGridDropPreview(
  grid: GridState,
  session: DragSession | null,
  gridEl: HTMLDivElement | null,
): GridDropPreview | null {
  if (!session || !session.isDragging || !gridEl) {
    return null;
  }

  const rect = gridEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const relX = session.currentX - rect.left;
  const relY = session.currentY - rect.top;

  if (relX < 0 || relX >= rect.width || relY < 0 || relY >= rect.height) {
    return null;
  }

  const cellW = rect.width / grid.size;
  const cellH = rect.height / grid.size;
  const hoverRow = Math.min(grid.size - 1, Math.max(0, Math.floor(relY / cellH)));
  const hoverCol = Math.min(grid.size - 1, Math.max(0, Math.floor(relX / cellW)));

  // Merge Priority Rule: check hovered grid item before placement collision
  const hoveredItem = getItemAtCell(grid, hoverRow, hoverCol);
  if (
    hoveredItem &&
    hoveredItem.instanceId !== session.item.instanceId &&
    canMergeItems(session.item, hoveredItem)
  ) {
    return {
      kind: 'merge',
      targetId: hoveredItem.instanceId,
      cells: getOccupiedCells(
        hoveredItem.shape,
        hoveredItem.row,
        hoveredItem.col,
        hoveredItem.rotation,
      ),
    };
  }

  const targetRow = hoverRow - session.grabOffsetRow;
  const targetCol = hoverCol - session.grabOffsetCol;
  const oriented = rotateShapeByDegrees(session.item.shape, session.rotation);
  const ignoreId = session.source === 'grid' ? session.item.instanceId : undefined;
  const isValid = canPlaceItem(grid, oriented, targetRow, targetCol, ignoreId);

  const visibleCells: CellOffset[] = oriented
    .map(([dr, dc]): CellOffset => [targetRow + dr, targetCol + dc])
    .filter(([r, c]) => r >= 0 && r < grid.size && c >= 0 && c < grid.size);

  if (isValid) {
    return {
      kind: 'valid',
      row: targetRow,
      col: targetCol,
      cells: visibleCells,
      previewSynergies: previewPlacementSynergies(
        grid,
        session.item,
        targetRow,
        targetCol,
        session.rotation,
      ),
    };
  }

  // Smart single-target swap check when dragging a grid item over one occupied piece
  if (session.source === 'grid') {
    const swapPlan = getSwapPlan(
      grid,
      session.item.instanceId,
      targetRow,
      targetCol,
      session.rotation,
    );
    if (swapPlan) {
      const displaced = grid.items[swapPlan.displacedId];
      const displacedCells = displaced
        ? getOccupiedCells(displaced.shape, displaced.row, displaced.col, displaced.rotation)
        : [];
      return {
        kind: 'swap',
        row: targetRow,
        col: targetCol,
        displacedId: swapPlan.displacedId,
        displacedCells,
        cells: visibleCells,
        previewSynergies: previewPlacementSynergies(
          grid,
          session.item,
          targetRow,
          targetCol,
          session.rotation,
        ),
      };
    }
  }

  return {
    kind: 'invalid',
    row: targetRow,
    col: targetCol,
    cells: visibleCells,
  };
}

export function BackpackDrawer() {
  const grid = useGameStore((state) => state.grid);
  const loadout = useGameStore((state) => state.loadout);
  const selectedClassId = useGameStore((state) => state.selectedClassId);
  const scrap = useGameStore((state) => state.scrap);
  const meta = useGameStore((state) => state.meta);
  const tinkerDiscountActive = useGameStore((state) => state.tinkerDiscountActive);
  const isBagOpen = useGameStore((state) => state.isBagOpen);
  const combatStatus = useGameStore((state) => state.combat.status);
  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const lastWaveReward = useGameStore((state) => state.lastWaveReward);
  const pendingCompanionBoxes = useGameStore((state) => state.pendingCompanionBoxes);
  const toggleBag = useGameStore((state) => state.toggleBag);
  const selectItem = useGameStore((state) => state.selectItem);
  const placeFromTray = useGameStore((state) => state.placeFromTray);
  const mergeFromTray = useGameStore((state) => state.mergeFromTray);
  const moveGridItem = useGameStore((state) => state.moveGridItem);
  const swapGridItem = useGameStore((state) => state.swapGridItem);
  const mergeGridItems = useGameStore((state) => state.mergeGridItems);
  const rotateSelectedItem = useGameStore((state) => state.rotateSelectedItem);
  const forgeItem = useGameStore((state) => state.forgeItem);
  const purchaseCompanionBox = useGameStore((state) => state.purchaseCompanionBox);
  const startNextWave = useGameStore((state) => state.startNextWave);
  const restartWave = useGameStore((state) => state.restartWave);
  const claimRewardCompanionBox = useGameStore((state) => state.claimRewardCompanionBox);
  const markTutorialSeen = useGameStore((state) => state.markTutorialSeen);

  const [activeTab, setActiveTab] = useState<'backpack' | 'forge'>('backpack');

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [dragSession, setDragSession] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  const updateDragSession = useCallback(
    (updater: DragSession | null | ((prev: DragSession | null) => DragSession | null)) => {
      setDragSession((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        dragRef.current = next;
        return next;
      });
    },
    [],
  );

  // Desktop R key rotation: rotates active dragged piece + live ghost OR selected item
  useEffect(() => {
    if (!isBagOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'r' && event.key !== 'R') return;
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const activeDrag = dragRef.current;
      if (activeDrag && activeDrag.isDragging) {
        event.preventDefault();
        updateDragSession((prev) => {
          if (!prev) return null;
          const prevOriented = rotateShapeByDegrees(prev.item.shape, prev.rotation);
          const { rows } = getShapeDimensions(prevOriented);
          const nextRotation = ((prev.rotation + 90) % 360) as Rotation;
          return {
            ...prev,
            rotation: nextRotation,
            grabOffsetRow: prev.grabOffsetCol,
            grabOffsetCol: Math.max(0, rows - 1 - prev.grabOffsetRow),
          };
        });
        return;
      }

      event.preventDefault();
      rotateSelectedItem();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isBagOpen, rotateSelectedItem, updateDragSession]);

  const measureCellSize = useCallback(() => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 42;
    return rect.width / grid.size;
  }, [grid.size]);

  const startGridDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, item: PlacedItem, clickedRow: number, clickedCol: number) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);

      updateDragSession({
        pointerId: event.pointerId,
        source: 'grid',
        item,
        rotation: item.rotation,
        grabOffsetRow: clickedRow - item.row,
        grabOffsetCol: clickedCol - item.col,
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        isDragging: false,
        cellSizePx: measureCellSize(),
      });
    },
    [measureCellSize, updateDragSession],
  );

  const startTrayDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, item: ItemInstance, rotation: Rotation) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);

      const oriented = rotateShapeByDegrees(item.shape, rotation);
      const { rows, cols } = getShapeDimensions(oriented);

      updateDragSession({
        pointerId: event.pointerId,
        source: 'tray',
        item,
        rotation,
        grabOffsetRow: Math.floor((rows - 1) / 2),
        grabOffsetCol: Math.floor((cols - 1) / 2),
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        isDragging: false,
        cellSizePx: measureCellSize(),
      });
    },
    [measureCellSize, updateDragSession],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;

      const dist = Math.hypot(event.clientX - active.startX, event.clientY - active.startY);
      const isDragging = active.isDragging || dist >= DRAG_THRESHOLD_PX;

      updateDragSession({
        ...active,
        currentX: event.clientX,
        currentY: event.clientY,
        isDragging,
      });
    },
    [updateDragSession],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      if (!active.isDragging) {
        // Movement under 6px counts as a tap -> select item to open in ItemInspector
        selectItem({ source: active.source, instanceId: active.item.instanceId });
        updateDragSession(null);
        return;
      }

      const finalSession: DragSession = {
        ...active,
        currentX: event.clientX,
        currentY: event.clientY,
      };
      const preview = computeGridDropPreview(grid, finalSession, gridRef.current);

      if (preview) {
        if (preview.kind === 'merge') {
          const mergedOk =
            finalSession.source === 'grid'
              ? mergeGridItems(finalSession.item.instanceId, preview.targetId)
              : mergeFromTray(finalSession.item.instanceId, preview.targetId);
          if (mergedOk && !meta.hasSeenTutorial) {
            markTutorialSeen();
          }
        } else if (preview.kind === 'swap' && finalSession.source === 'grid') {
          swapGridItem(
            finalSession.item.instanceId,
            preview.row,
            preview.col,
            finalSession.rotation,
          );
        } else if (preview.kind === 'valid') {
          if (finalSession.source === 'grid') {
            moveGridItem(
              finalSession.item.instanceId,
              preview.row,
              preview.col,
              finalSession.rotation,
            );
          } else {
            placeFromTray(
              finalSession.item.instanceId,
              preview.row,
              preview.col,
              finalSession.rotation,
            );
          }
        }
      }

      updateDragSession(null);
    },
    [
      grid,
      markTutorialSeen,
      mergeFromTray,
      mergeGridItems,
      meta.hasSeenTutorial,
      moveGridItem,
      placeFromTray,
      selectItem,
      swapGridItem,
      updateDragSession,
    ],
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      updateDragSession(null);
    },
    [updateDragSession],
  );

  const preview = useMemo(
    () => computeGridDropPreview(grid, dragSession, gridRef.current),
    [grid, dragSession],
  );

  const loadoutDelta: LoadoutStatDelta | null = useMemo(() => {
    if (!preview || !dragSession || preview.kind === 'invalid') return null;
    let action: LoadoutPreviewAction | null = null;
    if (preview.kind === 'valid') {
      action = {
        kind: 'place',
        item: dragSession.item,
        row: preview.row,
        col: preview.col,
        rotation: dragSession.rotation,
      };
    } else if (preview.kind === 'swap' && dragSession.source === 'grid') {
      action = {
        kind: 'swap',
        itemId: dragSession.item.instanceId,
        row: preview.row,
        col: preview.col,
        rotation: dragSession.rotation,
      };
    } else if (preview.kind === 'merge') {
      action = {
        kind: 'merge',
        sourceItem: dragSession.item,
        targetId: preview.targetId,
      };
    }
    return action ? previewLoadoutDelta(grid, action, selectedClassId) : null;
  }, [grid, preview, dragSession, selectedClassId]);

  const renderStatPill = (
    label: string,
    currentText: string,
    nextText: string,
    deltaVal: number,
    deltaText: string,
    extraClass: string = '',
  ) => {
    const hasDelta = loadoutDelta !== null && Math.abs(deltaVal) > 0.0005;
    const isUp = deltaVal > 0;
    const cls = [
      'drawer-stat-pill',
      extraClass,
      hasDelta ? (isUp ? 'drawer-stat-pill--delta-up' : 'drawer-stat-pill--delta-down') : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <span className={cls}>
        {label}{' '}
        {hasDelta ? (
          <>
            {currentText}→{nextText}{' '}
            <span className={isUp ? 'stat-delta-val--up' : 'stat-delta-val--down'}>
              ({isUp ? '+' : ''}
              {deltaText})
            </span>
          </>
        ) : (
          currentText
        )}
      </span>
    );
  };

  const campBonuses = useMemo(() => getCampBonuses(meta), [meta]);
  const effectiveForgeDiscount = tinkerDiscountActive
    ? 1 - (1 - campBonuses.forgeDiscountRatio) * (1 - WANDERING_TINKER_DISCOUNT_RATIO)
    : campBonuses.forgeDiscountRatio;
  const forgeItemCost = getDiscountedForgeCost(FORGE_ITEM_BASE_COST, effectiveForgeDiscount);
  const companionBoxCost = getDiscountedForgeCost(
    BUY_COMPANION_BOX_BASE_COST,
    effectiveForgeDiscount,
  );

  const occupiedCells = useMemo(() => getOccupiedCellCount(grid), [grid]);
  const totalCells = grid.size * grid.size;

  const floatingGhostCells = useMemo(() => {
    if (!dragSession || !dragSession.isDragging) return null;
    return rotateShapeByDegrees(dragSession.item.shape, dragSession.rotation);
  }, [dragSession]);

  return (
    <>
      <div
        className={`drawer-backdrop ${isBagOpen ? 'drawer-backdrop--open' : ''}`}
        onClick={() => toggleBag(false)}
        aria-hidden="true"
      />

      <section
        className={`backpack-drawer ${isBagOpen ? 'backpack-drawer--open' : ''}`}
        aria-label="7x7 Backpack Drawer"
        inert={!isBagOpen}
      >
        <div className="drawer-header">
          <div className="drawer-header-top">
            <div className="drawer-title-group">
              <h2 className="drawer-title">7x7 Backpack</h2>
              <span className="drawer-capacity-pill">
                {occupiedCells}/{totalCells}
              </span>
              <span className="drawer-scrap-pill" aria-label="Available scrap">
                ⚙ {scrap} Scrap
              </span>
            </div>

            <button
              type="button"
              className="drawer-close-btn"
              onClick={() => toggleBag(false)}
            >
              Hide ▾
            </button>
          </div>

          <RouteStrip />

          <div className="drawer-tab-bar" role="tablist" aria-label="Backpack sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'backpack'}
              className={`drawer-tab-btn ${activeTab === 'backpack' ? 'drawer-tab-btn--active' : ''}`}
              onClick={() => setActiveTab('backpack')}
            >
              Backpack
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'forge'}
              className={`drawer-tab-btn ${activeTab === 'forge' ? 'drawer-tab-btn--active' : ''}`}
              onClick={() => setActiveTab('forge')}
            >
              Scrap Forge
            </button>
          </div>

          <div className="drawer-loadout-strip" aria-label="Live loadout stats summary">
            {renderStatPill(
              'ATK',
              `${loadout.totalAttackDamage}`,
              `${loadoutDelta?.after.totalAttackDamage ?? loadout.totalAttackDamage}`,
              loadoutDelta?.attackDamage ?? 0,
              `${loadoutDelta?.attackDamage ?? 0}`,
            )}
            {renderStatPill(
              'HP',
              `${loadout.maxHp}`,
              `${loadoutDelta?.after.maxHp ?? loadout.maxHp}`,
              loadoutDelta?.maxHp ?? 0,
              `${loadoutDelta?.maxHp ?? 0}`,
            )}
            {renderStatPill(
              'CRIT',
              `${Math.round(loadout.critChance * 100)}%`,
              `${Math.round((loadoutDelta?.after.critChance ?? loadout.critChance) * 100)}%`,
              Math.round((loadoutDelta?.critChance ?? 0) * 100),
              `${Math.round((loadoutDelta?.critChance ?? 0) * 100)}%`,
            )}
            {renderStatPill(
              'ARM',
              `${loadout.totalArmor}`,
              `${loadoutDelta?.after.totalArmor ?? loadout.totalArmor}`,
              loadoutDelta?.totalArmor ?? 0,
              `${loadoutDelta?.totalArmor ?? 0}`,
            )}
            {renderStatPill(
              'PUNISH',
              `${loadout.punishDamageMultiplier.toFixed(2)}x`,
              `${(loadoutDelta?.after.punishDamageMultiplier ?? loadout.punishDamageMultiplier).toFixed(2)}x`,
              loadoutDelta?.punishDamageMultiplier ?? 0,
              `${(loadoutDelta?.punishDamageMultiplier ?? 0).toFixed(2)}x`,
            )}
            {renderStatPill(
              'SYN',
              `${loadout.activeSynergies.length}`,
              `${loadoutDelta?.after.activeSynergies.length ?? loadout.activeSynergies.length}`,
              loadoutDelta?.synergyCount ?? 0,
              `${loadoutDelta?.synergyCount ?? 0}`,
              loadout.activeSynergies.length > 0 ? 'drawer-stat-pill--synergy' : '',
            )}
            {loadout.statusProfile.burnChance > 0 && (
              <span className="drawer-stat-pill">
                🔥 {Math.round(loadout.statusProfile.burnChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.chillChance > 0 && (
              <span className="drawer-stat-pill">
                ❄️ {Math.round(loadout.statusProfile.chillChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.bleedChance > 0 && (
              <span className="drawer-stat-pill">
                🩸 {Math.round(loadout.statusProfile.bleedChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.shockChance > 0 && (
              <span className="drawer-stat-pill">
                ⚡ {Math.round(loadout.statusProfile.shockChance * 100)}%
              </span>
            )}
          </div>

          {loadout.activeSetBonuses.length > 0 && (
            <div className="drawer-set-bonuses" aria-label="Active Set Bonuses">
              {loadout.activeSetBonuses.map((bonus) => (
                <span
                  key={bonus.id}
                  className="set-bonus-pill"
                  title={`${bonus.name}: ${bonus.description}`}
                >
                  ★ {bonus.name} ({bonus.description})
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="drawer-body">
          {activeTab === 'forge' ? (
            <section className="scrap-forge-panel" aria-label="Scrap Forge crafting">
              <div className="forge-intro">
                <div className="forge-heading-row">
                  <h3 className="forge-heading">Scrap Forge</h3>
                  {tinkerDiscountActive && (
                    <span className="tinker-discount-pill">WANDERING TINKER -50% (1×)</span>
                  )}
                </div>
                <p className="forge-desc">
                  Salvage unwanted gear from your grid or tray, then craft targeted pieces or
                  reroll Epic+ affixes in the Inspector.
                </p>
              </div>

              <div className="forge-grid">
                <button
                  type="button"
                  className="forge-card"
                  disabled={scrap < forgeItemCost}
                  onClick={() => forgeItem('weapon')}
                >
                  <span className="forge-card-title">Forge Weapon</span>
                  <span className="forge-card-sub">Random 1x2 Sword, Axe, or Dagger</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className="forge-card"
                  disabled={scrap < forgeItemCost}
                  onClick={() => forgeItem('armor')}
                >
                  <span className="forge-card-title">Forge Armor</span>
                  <span className="forge-card-sub">Random 1x2 Vest, Chestplate, or Buckler</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className="forge-card"
                  disabled={scrap < forgeItemCost}
                  onClick={() => forgeItem('relic')}
                >
                  <span className="forge-card-title">Forge Relic</span>
                  <span className="forge-card-sub">Polyomino Synergy Relic (1x1 / L / T / Hook)</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className="forge-card forge-card--accent"
                  disabled={scrap < companionBoxCost}
                  onClick={() => purchaseCompanionBox()}
                >
                  <span className="forge-card-title">Buy Companion Box</span>
                  <span className="forge-card-sub">Recruit a new Attack, Defend, or Heal pet</span>
                  <span className="forge-card-cost">⚙ {companionBoxCost} Scrap</span>
                </button>
              </div>

              <LootTray
                dragSession={dragSession}
                onStartTrayDrag={startTrayDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              />
            </section>
          ) : (
            <>
              {!meta.hasSeenTutorial && combatStatus === 'wave_clear' && (
                <div className="bag-onboarding-hint" role="status">
                  <span>Tip: Drag matching gear together to Merge into higher rarities!</span>
                  <button
                    type="button"
                    className="bag-onboarding-btn"
                    onClick={() => markTutorialSeen()}
                  >
                    Got it
                  </button>
                </div>
              )}

              {combatStatus === 'wave_clear' && (lastWaveReward || pendingCompanionBoxes > 0) && (
                <section className="wave-reward-banner" aria-label="Wave clear rewards">
                  <div className="wave-reward-banner-top">
                    <div className="wave-reward-headline">
                      <span className="wave-reward-title">
                        {lastWaveReward
                          ? `Wave ${lastWaveReward.waveNumber} Cleared! +${lastWaveReward.items.length} Items Dropped`
                          : `Wave ${waveNumber} Cleared!`}
                      </span>
                      <span className="wave-reward-sub">
                        Drag or merge your loot into the 7x7 grid before the next wave.
                      </span>
                    </div>

                    {pendingCompanionBoxes > 0 && (
                      <button
                        type="button"
                        className="wave-reward-box-btn"
                        onClick={() => claimRewardCompanionBox()}
                      >
                        Open Companion Box
                        {pendingCompanionBoxes > 1 ? ` (${pendingCompanionBoxes})` : ''}
                      </button>
                    )}
                  </div>

                  {lastWaveReward && lastWaveReward.items.length > 0 && (
                    <div className="wave-reward-chips">
                      {lastWaveReward.items.map((item) => (
                        <span
                          key={item.instanceId}
                          className={`wave-reward-chip rarity--${item.rarity}`}
                        >
                          {item.name}
                        </span>
                      ))}
                    </div>
                  )}
                </section>
              )}

              <BackpackGrid
                gridRef={gridRef}
                dragSession={dragSession}
                preview={preview}
                onStartGridDrag={startGridDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              />

              <ItemInspector />

              <LootTray
                dragSession={dragSession}
                onStartTrayDrag={startTrayDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              />
            </>
          )}
        </div>

        {(combatStatus === 'wave_clear' || combatStatus === 'defeated') && (
          <div className="drawer-footer-cta">
            {combatStatus === 'wave_clear' && <RoadForkBar />}
            {combatStatus === 'wave_clear' ? (
              <button
                type="button"
                className="drawer-start-wave-btn"
                onClick={() => startNextWave()}
              >
                Start Wave {waveNumber + 1} ▸
              </button>
            ) : (
              <button
                type="button"
                className="drawer-start-wave-btn drawer-start-wave-btn--retry"
                onClick={() => restartWave()}
              >
                Retry Wave {waveNumber} ↻
              </button>
            )}
          </div>
        )}
      </section>

      {dragSession && dragSession.isDragging && floatingGhostCells && (
        <div className="floating-drag-ghost" aria-hidden="true">
          {floatingGhostCells.map(([dr, dc], idx) => {
            const left =
              dragSession.currentX +
              (dc - dragSession.grabOffsetCol - 0.5) * dragSession.cellSizePx;
            const top =
              dragSession.currentY +
              (dr - dragSession.grabOffsetRow - 0.5) * dragSession.cellSizePx;
            const size = dragSession.cellSizePx - 3;

            return (
              <div
                key={`${dr}-${dc}`}
                className={`floating-drag-cell rarity--${dragSession.item.rarity}`}
                style={{
                  left: `${left}px`,
                  top: `${top}px`,
                  width: `${size}px`,
                  height: `${size}px`,
                }}
              >
                {idx === 0 && (
                  <span className="item-anchor-code">
                    {getArchetypeShortCode(dragSession.item.archetype)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
