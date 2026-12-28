import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { spriteAtlas } from '../assets/sprites';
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
import { ItemInspector, formatAffixLabel } from './ItemInspector';
import { LootTray, MiniPolyomino } from './LootTray';
import { RouteStrip } from './RouteStrip';
import {
  buildTooltipPrimaryStats,
  computeHoveredItemBoardInsights,
  formatConciseSynergyRule,
  getItemSetTags,
} from './backpackVisualHelpers';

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
  spinNonce: number;
  isDragging: boolean;
  cellSizePx: number;
}

interface DragMotionState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  lastMoveTimeMs: number;
  tiltDeg: number;
  rafId: number | null;
}

interface HoverCell {
  row: number;
  col: number;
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
  hoverCell: HoverCell | null,
): GridDropPreview | null {
  if (!session || !session.isDragging || !hoverCell) {
    return null;
  }

  const hoverRow = hoverCell.row;
  const hoverCol = hoverCell.col;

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
  const trayRotations = useGameStore((state) => state.trayRotations);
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
  const ghostElRef = useRef<HTMLDivElement | null>(null);
  const cachedGridRectRef = useRef<DOMRect | null>(null);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const tooltipRef = useRef<HTMLElement | null>(null);
  const [tooltipSize, setTooltipSize] = useState<{ width: number; height: number }>({
    width: 280,
    height: 198,
  });
  const [dragSession, setDragSession] = useState<DragSession | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [hoverCell, setHoverCell] = useState<HoverCell | null>(null);
  const hoverCellRef = useRef<HoverCell | null>(null);
  const dragMotionRef = useRef<DragMotionState>({
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    lastMoveTimeMs: 0,
    tiltDeg: 0,
    rafId: null,
  });

  const handleHoverItem = useCallback((info: HoveredItemInfo | null) => {
    setHoveredItem((prev) => {
      if (prev === null && info === null) return prev;
      if (
        prev !== null &&
        info !== null &&
        prev.source === info.source &&
        prev.item.instanceId === info.item.instanceId
      ) {
        return prev;
      }
      return info;
    });
  }, []);

  const updateHoverCell = useCallback((next: HoverCell | null) => {
    const prev = hoverCellRef.current;
    if (
      (prev === null && next === null) ||
      (prev !== null && next !== null && prev.row === next.row && prev.col === next.col)
    ) {
      return;
    }
    hoverCellRef.current = next;
    setHoverCell(next);
  }, []);

  const cancelGhostRaf = useCallback(() => {
    const rafId = dragMotionRef.current.rafId;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      dragMotionRef.current.rafId = null;
    }
  }, []);

  const applyGhostTransform = useCallback(
    (el: HTMLDivElement, motion: DragMotionState, isReducedMotion: boolean) => {
      el.style.transform = isReducedMotion
        ? `translate3d(${motion.currentX}px, ${motion.currentY}px, 0)`
        : `translate3d(${motion.currentX}px, ${motion.currentY}px, 0) scale(1.04) rotate(${motion.tiltDeg}deg)`;
    },
    [],
  );

  const scheduleGhostRaf = useCallback(() => {
    const motion = dragMotionRef.current;
    if (motion.rafId !== null) return;

    motion.rafId = window.requestAnimationFrame(() => {
      motion.rafId = null;
      const active = dragRef.current;
      if (!active || !active.isDragging) return;

      const isReduced = reducedMotionRef.current;
      if (!isReduced && Math.abs(motion.tiltDeg) >= 0.05) {
        const idleMs = performance.now() - motion.lastMoveTimeMs;
        if (idleMs >= 24) {
          motion.tiltDeg =
            Math.abs(motion.tiltDeg) < 0.14
              ? 0
              : Math.round(motion.tiltDeg * 0.72 * 100) / 100;
        }
      } else if (isReduced) {
        motion.tiltDeg = 0;
      }

      if (ghostElRef.current) {
        applyGhostTransform(ghostElRef.current, motion, isReduced);
      }

      if (!isReduced && Math.abs(motion.tiltDeg) >= 0.05) {
        scheduleGhostRaf();
      }
    });
  }, [applyGhostTransform]);

  const getCachedGridRect = useCallback((): DOMRect | null => {
    if (!cachedGridRectRef.current && gridRef.current) {
      cachedGridRectRef.current = gridRef.current.getBoundingClientRect();
    }
    return cachedGridRectRef.current;
  }, []);

  const resolveHoverCell = useCallback(
    (clientX: number, clientY: number, gridSize: number): HoverCell | null => {
      const rect = getCachedGridRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return null;

      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      if (relX < 0 || relX >= rect.width || relY < 0 || relY >= rect.height) {
        return null;
      }

      const cellW = rect.width / gridSize;
      const cellH = rect.height / gridSize;
      return {
        row: Math.min(gridSize - 1, Math.max(0, Math.floor(relY / cellH))),
        col: Math.min(gridSize - 1, Math.max(0, Math.floor(relX / cellW))),
      };
    },
    [getCachedGridRect],
  );

  // Cancel any in-flight drag rAF cleanly on unmount
  useEffect(() => {
    return () => {
      cancelGhostRaf();
    };
  }, [cancelGhostRaf]);

  // Invalidate cached 7x7 grid DOMRect on resize/scroll only while a drag is active
  const hasDragSession = dragSession !== null;
  useEffect(() => {
    if (!hasDragSession) return;
    const invalidate = () => {
      cachedGridRectRef.current = null;
    };
    window.addEventListener('resize', invalidate, { passive: true });
    window.addEventListener('scroll', invalidate, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('scroll', invalidate, true);
    };
  }, [hasDragSession]);

  // Apply initial direct-DOM transform synchronously before first paint when ghost mounts
  useLayoutEffect(() => {
    if (dragSession?.isDragging && ghostElRef.current) {
      applyGhostTransform(ghostElRef.current, dragMotionRef.current, reducedMotion);
    }
  }, [dragSession?.isDragging, reducedMotion, applyGhostTransform]);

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

  const captureGridRectAndCellSize = useCallback(() => {
    const rect = gridRef.current?.getBoundingClientRect() ?? null;
    cachedGridRectRef.current = rect;
    if (!rect || rect.width <= 0) return 42;
    return rect.width / grid.size;
  }, [grid.size]);

  const startGridDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, item: PlacedItem, clickedRow: number, clickedCol: number) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);

      cancelGhostRaf();
      setHoveredItem(null);
      const cellSizePx = captureGridRectAndCellSize();
      const motion = dragMotionRef.current;
      motion.startX = event.clientX;
      motion.startY = event.clientY;
      motion.currentX = event.clientX;
      motion.currentY = event.clientY;
      motion.lastMoveTimeMs = performance.now();
      motion.tiltDeg = 0;

      updateHoverCell(null);
      updateDragSession({
        pointerId: event.pointerId,
        source: 'grid',
        item,
        rotation: item.rotation,
        grabOffsetRow: clickedRow - item.row,
        grabOffsetCol: clickedCol - item.col,
        spinNonce: 0,
        isDragging: false,
        cellSizePx,
      });
    },
    [cancelGhostRaf, captureGridRectAndCellSize, updateHoverCell, updateDragSession],
  );

  const startTrayDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, item: ItemInstance, rotation: Rotation) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);

      cancelGhostRaf();
      setHoveredItem(null);
      const cellSizePx = captureGridRectAndCellSize();
      const motion = dragMotionRef.current;
      motion.startX = event.clientX;
      motion.startY = event.clientY;
      motion.currentX = event.clientX;
      motion.currentY = event.clientY;
      motion.lastMoveTimeMs = performance.now();
      motion.tiltDeg = 0;

      const oriented = rotateShapeByDegrees(item.shape, rotation);
      const { rows, cols } = getShapeDimensions(oriented);

      updateHoverCell(null);
      updateDragSession({
        pointerId: event.pointerId,
        source: 'tray',
        item,
        rotation,
        grabOffsetRow: Math.floor((rows - 1) / 2),
        grabOffsetCol: Math.floor((cols - 1) / 2),
        spinNonce: 0,
        isDragging: false,
        cellSizePx,
      });
    },
    [cancelGhostRaf, captureGridRectAndCellSize, updateHoverCell, updateDragSession],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;

      const motion = dragMotionRef.current;
      const nowMs = performance.now();
      const dtMs = Math.max(8, nowMs - motion.lastMoveTimeMs);
      const vx = (event.clientX - motion.currentX) / dtMs;
      const isReduced = reducedMotionRef.current;
      const targetTilt = isReduced ? 0 : Math.max(-4.5, Math.min(4.5, vx * 2.35));
      const smoothedTilt = isReduced
        ? 0
        : Math.round((motion.tiltDeg * 0.52 + targetTilt * 0.48) * 100) / 100;

      motion.currentX = event.clientX;
      motion.currentY = event.clientY;
      motion.lastMoveTimeMs = nowMs;

      if (!active.isDragging) {
        const dist = Math.hypot(event.clientX - motion.startX, event.clientY - motion.startY);
        if (dist < DRAG_THRESHOLD_PX) return;

        motion.tiltDeg = smoothedTilt;
        updateDragSession((prev) => (prev ? { ...prev, isDragging: true } : null));
        updateHoverCell(resolveHoverCell(event.clientX, event.clientY, grid.size));
        scheduleGhostRaf();
        return;
      }

      motion.tiltDeg = smoothedTilt;
      updateHoverCell(resolveHoverCell(event.clientX, event.clientY, grid.size));
      scheduleGhostRaf();
    },
    [grid.size, resolveHoverCell, scheduleGhostRaf, updateDragSession, updateHoverCell],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;

      cancelGhostRaf();

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      if (!active.isDragging) {
        // Movement under 6px counts as a tap -> select item to open in ItemInspector
        selectItem({ source: active.source, instanceId: active.item.instanceId });
        cachedGridRectRef.current = null;
        updateHoverCell(null);
        updateDragSession(null);
        return;
      }

      const finalCell = resolveHoverCell(event.clientX, event.clientY, grid.size);
      const dropPreview = computeGridDropPreview(grid, active, finalCell);

      if (dropPreview) {
        let dropOk = false;
        if (dropPreview.kind === 'merge') {
          dropOk =
            active.source === 'grid'
              ? mergeGridItems(active.item.instanceId, dropPreview.targetId)
              : mergeFromTray(active.item.instanceId, dropPreview.targetId);
          if (dropOk && !meta.hasSeenTutorial) {
            markTutorialSeen();
          }
        } else if (dropPreview.kind === 'swap' && active.source === 'grid') {
          dropOk = swapGridItem(
            active.item.instanceId,
            dropPreview.row,
            dropPreview.col,
            active.rotation,
          );
        } else if (dropPreview.kind === 'valid') {
          if (active.source === 'grid') {
            dropOk = moveGridItem(
              active.item.instanceId,
              dropPreview.row,
              dropPreview.col,
              active.rotation,
            );
          } else {
            dropOk = placeFromTray(
              active.item.instanceId,
              dropPreview.row,
              dropPreview.col,
              active.rotation,
            );
          }
        }

        if (dropPreview.kind === 'invalid' || !dropOk) {
          triggerInvalidShake(active.source, active.item.instanceId);
        }
      }

      cachedGridRectRef.current = null;
      updateHoverCell(null);
      updateDragSession(null);
    },
    [
      cancelGhostRaf,
      grid,
      markTutorialSeen,
      mergeFromTray,
      mergeGridItems,
      meta.hasSeenTutorial,
      moveGridItem,
      placeFromTray,
      resolveHoverCell,
      selectItem,
      swapGridItem,
      triggerInvalidShake,
      updateDragSession,
      updateHoverCell,
    ],
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== event.pointerId) return;
      cancelGhostRaf();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      cachedGridRectRef.current = null;
      updateHoverCell(null);
      updateDragSession(null);
    },
    [cancelGhostRaf, updateDragSession, updateHoverCell],
  );

  const preview = useMemo(
    () => computeGridDropPreview(grid, dragSession, hoverCell),
    [grid, dragSession, hoverCell],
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
    return action ? previewLoadoutDelta(grid, action, selectedClassId, loadout) : null;
  }, [grid, preview, dragSession, selectedClassId, loadout]);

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

  const hoverBoardInsights = useMemo(
    () =>
      hoveredItem && !dragSession?.isDragging && isBagOpen
        ? computeHoveredItemBoardInsights(grid, hoveredItem.item, hoveredItem.source)
        : null,
    [hoveredItem, dragSession?.isDragging, isBagOpen, grid],
  );

  const hoverTooltipData = useMemo(() => {
    if (!hoveredItem || dragSession?.isDragging || !isBagOpen) return null;
    const placedOnGrid =
      hoveredItem.source === 'grid' ? grid.items[hoveredItem.item.instanceId] : undefined;
    const item = placedOnGrid ?? hoveredItem.item;
    const itemRotation: Rotation =
      placedOnGrid?.rotation ?? trayRotations[item.instanceId] ?? 0;
    const synergyInfo = getItemSynergyInfo(
      item,
      hoveredItem.source === 'grid' ? grid : undefined,
      loadout,
    );
    const primaryStats = buildTooltipPrimaryStats(item);
    const conciseRule = formatConciseSynergyRule(item);
    const setTags = getItemSetTags(item, grid);

    const MARGIN = 12;
    const GAP = 14;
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

    let rawLeft: number;
    let rawTop: number;

    if (hoveredItem.source === 'tray') {
      // Center cleanly above the hovered Loot Tray card so neighbor cards & grid stay visible
      const cardCenterX = (anchor.left + anchor.right) * 0.5;
      rawLeft = cardCenterX - tooltipW * 0.5;
      rawTop = anchor.top - tooltipH - GAP;
      if (rawTop < MARGIN) {
        rawTop = anchor.bottom + GAP;
      }
    } else {
      // Grid items: anchor to the left of the item (flipping right if left lacks space)
      const fitsLeft = anchor.left - tooltipW - GAP >= MARGIN;
      rawLeft = fitsLeft ? anchor.left - tooltipW - GAP : anchor.right + GAP;
      rawTop = anchor.top - 8;
    }

    const left = Math.max(MARGIN, Math.min(Math.max(MARGIN, viewW - tooltipW - MARGIN), rawLeft));
    const top = Math.max(MARGIN, Math.min(Math.max(MARGIN, viewH - tooltipH - MARGIN), rawTop));

    const mergeTwinCount = hoverBoardInsights?.mergeTwinIds.size ?? 0;
    const synergyPartnerCount = hoverBoardInsights?.synergyPartnerIds.size ?? 0;
    const openTargetCellCount = hoverBoardInsights?.synergyTargetCells.size ?? 0;

    return {
      source: hoveredItem.source,
      item,
      itemRotation,
      primaryStats,
      conciseRule,
      setTags,
      synergyInfo,
      mergeTwinCount,
      synergyPartnerCount,
      openTargetCellCount,
      left,
      top,
    };
  }, [
    hoveredItem,
    dragSession?.isDragging,
    isBagOpen,
    grid,
    trayRotations,
    loadout,
    tooltipSize,
    hoverBoardInsights,
  ]);

  const hoveredIdentity = hoveredItem
    ? `${hoveredItem.source}:${hoveredItem.item.instanceId}:${hoveredItem.item.rarity}:${hoveredItem.item.bonusAffixes.length}`
    : null;

  useLayoutEffect(() => {
    if (!hoveredIdentity || !tooltipRef.current) return;
    const rect = tooltipRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nextW = Math.ceil(rect.width);
      const nextH = Math.ceil(rect.height);
      setTooltipSize((prev) =>
        Math.abs(nextW - prev.width) > 1 || Math.abs(nextH - prev.height) > 1
          ? { width: nextW, height: nextH }
          : prev,
      );
    }
  }, [hoveredIdentity]);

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
                onHoverItem={handleHoverItem}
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
                onHoverItem={handleHoverItem}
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
                onHoverItem={handleHoverItem}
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

      {/* Modern Chunky Obsidian Slab Tooltip (1:1 Gold Merge vs Electric-Cyan Synergy) */}
      {hoverTooltipData && (
        <aside
          ref={tooltipRef}
          key={`${hoverTooltipData.source}_${hoverTooltipData.item.instanceId}`}
          className={`item-hover-tooltip item-hover-tooltip--${hoverTooltipData.item.rarity}`}
          style={{ left: `${hoverTooltipData.left}px`, top: `${hoverTooltipData.top}px` }}
          role="tooltip"
        >
          {/* 1. Header Row: Recessed 36x36 Icon Socket, Bold Name + Rarity/Category, Mini Polyomino */}
          <div className="tooltip-header">
            <div className="tooltip-icon-socket">
              {spriteAtlas.getItemIconUrl(hoverTooltipData.item.archetype) ? (
                <img
                  src={spriteAtlas.getItemIconUrl(hoverTooltipData.item.archetype)!}
                  alt=""
                  className="tooltip-item-sprite"
                  draggable={false}
                />
              ) : (
                <span className="tooltip-icon-fallback">
                  {getArchetypeShortCode(hoverTooltipData.item.archetype)}
                </span>
              )}
            </div>

            <div className="tooltip-title-col">
              <span className="tooltip-name">{hoverTooltipData.item.name}</span>
              <span className="tooltip-subline">
                {hoverTooltipData.item.rarity.toUpperCase()}{' '}
                {hoverTooltipData.item.category.toUpperCase()}
              </span>
            </div>

            <div className="tooltip-shape-socket" title="Polyomino footprint">
              <MiniPolyomino
                item={hoverTooltipData.item}
                rotation={hoverTooltipData.itemRotation}
                cellPx={7}
              />
            </div>
          </div>

          {/* 2. Primary Stat Strip (tabular-nums, >= 12px) */}
          {hoverTooltipData.primaryStats.length > 0 && (
            <div className="tooltip-stat-grid">
              {hoverTooltipData.primaryStats.map((st) => (
                <div
                  key={st.label}
                  className={`tooltip-stat-cell ${
                    st.accent ? `tooltip-stat-cell--${st.accent}` : ''
                  }`}
                >
                  <span className="tooltip-stat-kicker">{st.label}</span>
                  <span className="tooltip-stat-val">{st.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Rolled Epic/Legendary Affixes & 2-Piece Set Progress Tags (>= 12px) */}
          {(hoverTooltipData.item.bonusAffixes.length > 0 ||
            hoverTooltipData.setTags.length > 0) && (
            <div className="tooltip-tags-row">
              {hoverTooltipData.item.bonusAffixes.map((affix, idx) => (
                <span key={`${affix.type}_${idx}`} className="tooltip-affix-pill">
                  ✦ {formatAffixLabel(affix)}
                </span>
              ))}
              {hoverTooltipData.setTags.map((setTag) => (
                <span
                  key={setTag.label}
                  className={`tooltip-set-pill ${
                    setTag.isComplete ? 'tooltip-set-pill--complete' : ''
                  }`}
                >
                  {setTag.isComplete ? '★ ' : ''}
                  {setTag.label} ({Math.min(setTag.currentCount, setTag.targetCount)}/
                  {setTag.targetCount})
                </span>
              ))}
            </div>
          )}

          {/* 3. Dedicated Electric-Cyan ⚡ Synergy Rule Box */}
          <div className="tooltip-synergy-box">
            <div className="tooltip-synergy-rule-row">
              <span className="tooltip-synergy-rule-text">
                ⚡ {hoverTooltipData.conciseRule}
              </span>
              {hoverTooltipData.source === 'grid' &&
                hoverTooltipData.synergyInfo.activeConnections.length > 0 && (
                  <span className="tooltip-synergy-active-pill">
                    ⚡ {hoverTooltipData.synergyInfo.activeConnections.length} ACTIVE
                  </span>
                )}
            </div>

            {hoverTooltipData.source === 'grid' &&
              hoverTooltipData.synergyInfo.activeConnections.length > 0 && (
                <div className="tooltip-synergy-active-list">
                  {hoverTooltipData.synergyInfo.activeConnections.map((conn, idx) => (
                    <span key={`${conn.partnerId}_${idx}`} className="tooltip-synergy-link-chip">
                      ↔ {conn.partnerName}: {conn.label}
                    </span>
                  ))}
                </div>
              )}
          </div>

          {/* 4. Live Grid-Context Footer (Loot Tray Hover Only — Omitted When Empty) */}
          {hoverTooltipData.source === 'tray' &&
            (hoverTooltipData.mergeTwinCount > 0 ||
              hoverTooltipData.synergyPartnerCount > 0) && (
              <div className="tooltip-grid-context-footer">
                {hoverTooltipData.mergeTwinCount > 0 && (
                  <div className="tooltip-context-bar tooltip-context-bar--merge">
                    ✦ MERGE TWIN ON GRID — DROP TO UPGRADE
                  </div>
                )}
                {hoverTooltipData.synergyPartnerCount > 0 && (
                  <div className="tooltip-context-bar tooltip-context-bar--synergy">
                    ⚡ {hoverTooltipData.synergyPartnerCount} SYNERGY{' '}
                    {hoverTooltipData.synergyPartnerCount === 1 ? 'PARTNER' : 'PARTNERS'} ON GRID
                    {hoverTooltipData.openTargetCellCount > 0 ? ' — GLOWING SLOTS OPEN' : ''}
                  </div>
                )}
              </div>
            )}
        </aside>
      )}

      {dragSession && dragSession.isDragging && floatingGhostCells && (
        <div
          ref={ghostElRef}
          className="floating-drag-ghost"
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
