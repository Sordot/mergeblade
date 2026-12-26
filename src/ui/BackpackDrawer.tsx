import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { sfx } from '../audio/sfx';
import {
  BUY_COMPANION_BOX_BASE_COST,
  FORGE_ITEM_BASE_COST,
  WANDERING_TINKER_DISCOUNT_RATIO,
  canMergeItems,
  canPlaceItem,
  getCampBonuses,
  getDiscountedForgeCost,
  getItemAtCell,
  getItemSynergyInfo,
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
import { ItemInspector, formatAffixLabel, formatStatChips } from './ItemInspector';
import { LootTray } from './LootTray';
import { RouteStrip } from './RouteStrip';

const DRAG_THRESHOLD_PX = 6;

export interface HoveredItemInfo {
  source: 'grid' | 'tray';
  item: ItemInstance;
  x: number;
  y: number;
  anchorRect?: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
}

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
  lastMoveTimeMs: number;
  tiltDeg: number;
  spinNonce: number;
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
    case 'greatsword':
      return 'GTS';
    case 'arcane_staff':
      return 'STF';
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
  const triggerInvalidShake = useGameStore((state) => state.triggerInvalidShake);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const requestStartNextWave = useGameStore((state) => state.requestStartNextWave);
  const restartWave = useGameStore((state) => state.restartWave);
  const claimRewardCompanionBox = useGameStore((state) => state.claimRewardCompanionBox);
  const markTutorialSeen = useGameStore((state) => state.markTutorialSeen);

  const [activeTab, setActiveTab] = useState<'backpack' | 'forge'>('backpack');
  const [hoveredItem, setHoveredItem] = useState<HoveredItemInfo | null>(null);
  const [anvilFlashKey, setAnvilFlashKey] = useState<
    'weapon' | 'armor' | 'relic' | 'companion' | null
  >(null);
  const anvilTimerRef = useRef<number | null>(null);

  const triggerAnvilFlash = useCallback(
    (key: 'weapon' | 'armor' | 'relic' | 'companion') => {
      if (anvilTimerRef.current !== null) {
        window.clearTimeout(anvilTimerRef.current);
      }
      setAnvilFlashKey(key);
      anvilTimerRef.current = window.setTimeout(() => {
        setAnvilFlashKey(null);
        anvilTimerRef.current = null;
      }, 250);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (anvilTimerRef.current !== null) {
        window.clearTimeout(anvilTimerRef.current);
      }
    };
  }, []);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLElement | null>(null);
  const [tooltipSize, setTooltipSize] = useState<{ width: number; height: number }>({
    width: 248,
    height: 176,
  });
  const [dragSession, setDragSession] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  // Clear hover tooltip whenever bag closes or drag begins
  useEffect(() => {
    if (!isBagOpen || dragSession?.isDragging) {
      setHoveredItem(null);
    }
  }, [isBagOpen, dragSession?.isDragging]);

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
        sfx.playGridSnap();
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
            spinNonce: prev.spinNonce + 1,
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

  // Smoothly damp velocity-driven drag tilt back to 0deg when cursor holds steady
  useEffect(() => {
    if (!dragSession?.isDragging || reducedMotion) return;
    if (Math.abs(dragSession.tiltDeg) < 0.05) return;

    const timer = window.setTimeout(() => {
      updateDragSession((prev) => {
        if (!prev || !prev.isDragging) return prev;
        const idleMs = performance.now() - prev.lastMoveTimeMs;
        if (idleMs < 24) return prev;
        const decayed = Math.abs(prev.tiltDeg) < 0.14 ? 0 : prev.tiltDeg * 0.68;
        return { ...prev, tiltDeg: decayed };
      });
    }, 32);

    return () => window.clearTimeout(timer);
  }, [dragSession?.isDragging, dragSession?.tiltDeg, dragSession?.lastMoveTimeMs, reducedMotion, updateDragSession]);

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
        lastMoveTimeMs: performance.now(),
        tiltDeg: 0,
        spinNonce: 0,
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
        lastMoveTimeMs: performance.now(),
        tiltDeg: 0,
        spinNonce: 0,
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

      const nowMs = performance.now();
      const dtMs = Math.max(8, nowMs - active.lastMoveTimeMs);
      const vx = (event.clientX - active.currentX) / dtMs;
      const targetTilt = reducedMotion
        ? 0
        : Math.max(-4.5, Math.min(4.5, vx * 2.35));
      const smoothedTilt = reducedMotion
        ? 0
        : Math.round((active.tiltDeg * 0.52 + targetTilt * 0.48) * 100) / 100;

      const dist = Math.hypot(event.clientX - active.startX, event.clientY - active.startY);
      const isDragging = active.isDragging || dist >= DRAG_THRESHOLD_PX;

      updateDragSession({
        ...active,
        currentX: event.clientX,
        currentY: event.clientY,
        lastMoveTimeMs: nowMs,
        tiltDeg: isDragging ? smoothedTilt : 0,
        isDragging,
      });
    },
    [reducedMotion, updateDragSession],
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
        let dropOk = false;
        if (preview.kind === 'merge') {
          dropOk =
            finalSession.source === 'grid'
              ? mergeGridItems(finalSession.item.instanceId, preview.targetId)
              : mergeFromTray(finalSession.item.instanceId, preview.targetId);
          if (dropOk && !meta.hasSeenTutorial) {
            markTutorialSeen();
          }
        } else if (preview.kind === 'swap' && finalSession.source === 'grid') {
          dropOk = swapGridItem(
            finalSession.item.instanceId,
            preview.row,
            preview.col,
            finalSession.rotation,
          );
        } else if (preview.kind === 'valid') {
          if (finalSession.source === 'grid') {
            dropOk = moveGridItem(
              finalSession.item.instanceId,
              preview.row,
              preview.col,
              finalSession.rotation,
            );
          } else {
            dropOk = placeFromTray(
              finalSession.item.instanceId,
              preview.row,
              preview.col,
              finalSession.rotation,
            );
          }
        }

        if (preview.kind === 'invalid' || !dropOk) {
          triggerInvalidShake(finalSession.source, finalSession.item.instanceId);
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
      triggerInvalidShake,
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

  const hoverTooltipData = useMemo(() => {
    if (!hoveredItem || dragSession?.isDragging || !isBagOpen) return null;
    const item =
      hoveredItem.source === 'grid'
        ? (grid.items[hoveredItem.item.instanceId] ?? hoveredItem.item)
        : hoveredItem.item;
    const synergyInfo = getItemSynergyInfo(
      item,
      hoveredItem.source === 'grid' ? grid : undefined,
      loadout,
    );
    const MARGIN = 12;
    const GAP = 12;
    const viewW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const tooltipW = tooltipSize.width;
    const tooltipH = tooltipSize.height;
    const anchor = hoveredItem.anchorRect ?? {
      left: hoveredItem.x - 16,
      right: hoveredItem.x + 16,
      top: hoveredItem.y - 16,
      bottom: hoveredItem.y + 16,
    };

    // Smart horizontal edge clamping: flip left when near right edge or hovering inside right-docked grid
    const fitsLeft = anchor.left - tooltipW - GAP >= MARGIN;
    const overflowsRight = anchor.right + GAP + tooltipW > viewW - MARGIN;
    let rawLeft: number;
    if (overflowsRight || (hoveredItem.source === 'grid' && fitsLeft)) {
      rawLeft = fitsLeft ? anchor.left - tooltipW - GAP : anchor.right - tooltipW;
    } else {
      rawLeft = anchor.right + GAP;
    }
    const left = Math.max(MARGIN, Math.min(Math.max(MARGIN, viewW - tooltipW - MARGIN), rawLeft));

    // Smart vertical edge clamping: flip upward above bottom Loot Tray cards or whenever bottom would clip
    const overflowsBottom = anchor.top + tooltipH > viewH - MARGIN;
    const rawTop =
      hoveredItem.source === 'tray' || overflowsBottom
        ? anchor.top - tooltipH - 10
        : anchor.top - 6;
    const top = Math.max(MARGIN, Math.min(Math.max(MARGIN, viewH - tooltipH - MARGIN), rawTop));

    return {
      item,
      statChips: formatStatChips(item),
      synergyInfo,
      left,
      top,
    };
  }, [hoveredItem, dragSession?.isDragging, isBagOpen, grid, loadout, tooltipSize]);

  useLayoutEffect(() => {
    if (!hoveredItem || !tooltipRef.current) return;
    const rect = tooltipRef.current.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      (Math.abs(rect.width - tooltipSize.width) > 1 ||
        Math.abs(rect.height - tooltipSize.height) > 1)
    ) {
      setTooltipSize({ width: Math.ceil(rect.width), height: Math.ceil(rect.height) });
    }
  }, [hoveredItem, tooltipSize.width, tooltipSize.height]);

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
          {/* Row 1: Title, Capacity, Scrap, inline Backpack|Forge switch, Hide */}
          <div className="drawer-header-top">
            <div className="drawer-title-group">
              <h2 className="drawer-title">7x7 Bag</h2>
              <span className="drawer-capacity-pill">
                {occupiedCells}/{totalCells}
              </span>
              <span className="drawer-scrap-pill" aria-label="Available scrap">
                ⚙ {scrap}
              </span>
            </div>

            <div className="drawer-header-actions">
              <div
                className="drawer-tab-bar drawer-tab-bar--compact"
                role="tablist"
                aria-label="Backpack sections"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'backpack'}
                  className={`drawer-tab-btn ${activeTab === 'backpack' ? 'drawer-tab-btn--active' : ''}`}
                  onClick={() => setActiveTab('backpack')}
                >
                  Bag
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'forge'}
                  className={`drawer-tab-btn ${activeTab === 'forge' ? 'drawer-tab-btn--active' : ''}`}
                  onClick={() => setActiveTab('forge')}
                >
                  Forge
                </button>
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => toggleBag(false)}
              >
                ▾
              </button>
            </div>
          </div>

          {/* Row 2: Compact RouteStrip + Single-Line Live Loadout Stats & Set Bonuses */}
          <RouteStrip />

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
              'PUN',
              `${loadout.punishDamageMultiplier.toFixed(2)}x`,
              `${(loadoutDelta?.after.punishDamageMultiplier ?? loadout.punishDamageMultiplier).toFixed(2)}x`,
              loadoutDelta?.punishDamageMultiplier ?? 0,
              `${(loadoutDelta?.punishDamageMultiplier ?? 0).toFixed(2)}x`,
            )}
            {renderStatPill(
              '⚡SYN',
              `${loadout.activeSynergies.length}`,
              `${loadoutDelta?.after.activeSynergies.length ?? loadout.activeSynergies.length}`,
              loadoutDelta?.synergyCount ?? 0,
              `${loadoutDelta?.synergyCount ?? 0}`,
              loadout.activeSynergies.length > 0 ? 'drawer-stat-pill--synergy' : '',
            )}
            {loadout.activeSetBonuses.map((bonus) => (
              <span
                key={bonus.id}
                className="set-bonus-pill"
                title={`${bonus.name}: ${bonus.description}`}
              >
                ★ {bonus.name}
              </span>
            ))}
            {loadout.statusProfile.burnChance > 0 && (
              <span className="drawer-stat-pill">
                🔥{Math.round(loadout.statusProfile.burnChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.chillChance > 0 && (
              <span className="drawer-stat-pill">
                ❄️{Math.round(loadout.statusProfile.chillChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.bleedChance > 0 && (
              <span className="drawer-stat-pill">
                🩸{Math.round(loadout.statusProfile.bleedChance * 100)}%
              </span>
            )}
            {loadout.statusProfile.shockChance > 0 && (
              <span className="drawer-stat-pill">
                ⚡{Math.round(loadout.statusProfile.shockChance * 100)}%
              </span>
            )}
          </div>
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
                  className={`forge-card ${anvilFlashKey === 'weapon' ? 'forge-card--anvil-flash' : ''}`}
                  disabled={scrap < forgeItemCost}
                  onClick={() => {
                    if (forgeItem('weapon')) triggerAnvilFlash('weapon');
                  }}
                >
                  <span className="forge-card-title">Forge Weapon</span>
                  <span className="forge-card-sub">Random 1×2 / 1×3 Weapon (incl. Greatsword & Staff)</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className={`forge-card ${anvilFlashKey === 'armor' ? 'forge-card--anvil-flash' : ''}`}
                  disabled={scrap < forgeItemCost}
                  onClick={() => {
                    if (forgeItem('armor')) triggerAnvilFlash('armor');
                  }}
                >
                  <span className="forge-card-title">Forge Armor</span>
                  <span className="forge-card-sub">Random 1x2 Vest, Chestplate, or Buckler</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className={`forge-card ${anvilFlashKey === 'relic' ? 'forge-card--anvil-flash' : ''}`}
                  disabled={scrap < forgeItemCost}
                  onClick={() => {
                    if (forgeItem('relic')) triggerAnvilFlash('relic');
                  }}
                >
                  <span className="forge-card-title">Forge Relic</span>
                  <span className="forge-card-sub">Polyomino Synergy Relic (1x1 / L / T / Hook / Z / 2x2)</span>
                  <span className="forge-card-cost">⚙ {forgeItemCost} Scrap</span>
                </button>

                <button
                  type="button"
                  className={`forge-card forge-card--accent ${anvilFlashKey === 'companion' ? 'forge-card--anvil-flash' : ''}`}
                  disabled={scrap < companionBoxCost}
                  onClick={() => {
                    if (purchaseCompanionBox()) {
                      sfx.playAnvilStrike();
                      triggerAnvilFlash('companion');
                    }
                  }}
                >
                  <span className="forge-card-title">Buy Companion Box</span>
                  <span className="forge-card-sub">Summon or Fuse an Attack, Defend, or Heal pet</span>
                  <span className="forge-card-cost">⚙ {companionBoxCost} Scrap</span>
                </button>
              </div>

              <LootTray
                dragSession={dragSession}
                hoveredItem={hoveredItem}
                onStartTrayDrag={startTrayDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onHoverItem={setHoveredItem}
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

              {combatStatus === 'wave_clear' && (pendingCompanionBoxes > 0 || lastWaveReward) && (
                <section className="wave-reward-ribbon" aria-label="Wave clear rewards">
                  <span className="wave-reward-ribbon-text">
                    {lastWaveReward
                      ? `Wave ${lastWaveReward.waveNumber} Cleared • +${lastWaveReward.items.length} Drops`
                      : `Wave ${waveNumber} Cleared`}
                  </span>
                  {pendingCompanionBoxes > 0 && (
                    <button
                      type="button"
                      className="wave-reward-box-btn"
                      onClick={() => claimRewardCompanionBox()}
                    >
                      🐾 Open Companion Box
                      {pendingCompanionBoxes > 1 ? ` (${pendingCompanionBoxes})` : ''}
                    </button>
                  )}
                </section>
              )}

              <BackpackGrid
                gridRef={gridRef}
                dragSession={dragSession}
                preview={preview}
                hoveredItem={hoveredItem}
                onHoverItem={setHoveredItem}
                onStartGridDrag={startGridDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              />

              <LootTray
                dragSession={dragSession}
                hoveredItem={hoveredItem}
                onStartTrayDrag={startTrayDrag}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onHoverItem={setHoveredItem}
              />

              <ItemInspector />
            </>
          )}
        </div>

        {(combatStatus === 'wave_clear' || combatStatus === 'defeated') && (
          <div className="drawer-footer-cta">
            {combatStatus === 'wave_clear' ? (
              <button
                type="button"
                className="drawer-start-wave-btn"
                onClick={() => requestStartNextWave()}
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

      {/* Desktop Hover Tooltip with Dedicated ⚡ Synergy Block & Viewport Edge Clamping */}
      {hoverTooltipData && (
        <aside
          ref={tooltipRef}
          className="item-hover-tooltip"
          style={{ left: `${hoverTooltipData.left}px`, top: `${hoverTooltipData.top}px` }}
          role="tooltip"
        >
          <div className="tooltip-header">
            <span className="tooltip-name">{hoverTooltipData.item.name}</span>
            <span className={`rarity-tag rarity--${hoverTooltipData.item.rarity}`}>
              {hoverTooltipData.item.rarity}
            </span>
          </div>

          <div className="inspector-stats-row">
            {hoverTooltipData.statChips.map((chip) => (
              <span key={chip} className="stat-chip">
                {chip}
              </span>
            ))}
            {hoverTooltipData.item.bonusAffixes.map((affix, idx) => (
              <span key={`${affix.type}_${idx}`} className="affix-chip">
                ✦ {formatAffixLabel(affix)}
              </span>
            ))}
          </div>

          <div
            className={`synergy-callout-box ${
              hoverTooltipData.synergyInfo.activeConnections.length > 0
                ? 'synergy-callout-box--active'
                : 'synergy-callout-box--inactive'
            }`}
          >
            <div className="synergy-callout-head">
              <span className="synergy-callout-title">
                ⚡ Synergy
                {hoverTooltipData.synergyInfo.activeConnections.length > 0
                  ? ` (${hoverTooltipData.synergyInfo.activeConnections.length} Active)`
                  : ' — Inactive'}
              </span>
              <span className="synergy-rule-badge">
                {hoverTooltipData.synergyInfo.ruleBadge}
              </span>
            </div>

            {hoverTooltipData.synergyInfo.activeConnections.length > 0 ? (
              <div className="synergy-links-list">
                {hoverTooltipData.synergyInfo.activeConnections.map((conn, idx) => (
                  <span key={`${conn.partnerId}_${idx}`} className="synergy-chip">
                    {conn.direction === 'grants'
                      ? `⚡ ↔ ${conn.partnerName}: ${conn.label}`
                      : `⚡ Buffed by ${conn.partnerName}: ${conn.label}`}
                  </span>
                ))}
              </div>
            ) : (
              <p className="synergy-callout-desc">
                {hoverTooltipData.synergyInfo.ruleDescription}
              </p>
            )}
          </div>
        </aside>
      )}

      {dragSession && dragSession.isDragging && floatingGhostCells && (
        <div
          className="floating-drag-ghost"
          style={{
            left: `${dragSession.currentX}px`,
            top: `${dragSession.currentY}px`,
            transform: reducedMotion
              ? 'none'
              : `scale(1.04) rotate(${dragSession.tiltDeg}deg)`,
          }}
          aria-hidden="true"
        >
          <div
            key={dragSession.spinNonce}
            className={
              !reducedMotion && dragSession.spinNonce > 0
                ? 'floating-drag-rotator floating-drag-rotator--spin'
                : 'floating-drag-rotator'
            }
          >
            {floatingGhostCells.map(([dr, dc], idx) => {
              const left = (dc - dragSession.grabOffsetCol - 0.5) * dragSession.cellSizePx;
              const top = (dr - dragSession.grabOffsetRow - 0.5) * dragSession.cellSizePx;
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
        </div>
      )}
    </>
  );
}
