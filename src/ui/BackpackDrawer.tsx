import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  canMergeItems,
  canPlaceItem,
  getItemAtCell,
  getOccupiedCellCount,
  getOccupiedCells,
  getRarityIndex,
  getShapeDimensions,
  rotateShapeByDegrees,
  type CellOffset,
  type GridState,
  type ItemInstance,
  type PlacedItem,
  type Rotation,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { BackpackGrid } from './BackpackGrid';
import { ItemInspector } from './ItemInspector';
import { LootTray } from './LootTray';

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
      kind: 'valid' | 'invalid';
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
    case 'chestplate':
      return 'ARM';
    case 'shield':
      return 'SHD';
    case 'flame_relic':
      return 'FLM';
    case 'bastion_relic':
      return 'BST';
    case 'storm_relic':
      return 'STM';
    case 'blood_relic':
      return 'BLD';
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

  return {
    kind: isValid ? 'valid' : 'invalid',
    row: targetRow,
    col: targetCol,
    cells: visibleCells,
  };
}

export function BackpackDrawer() {
  const grid = useGameStore((state) => state.grid);
  const isBagOpen = useGameStore((state) => state.isBagOpen);
  const toggleBag = useGameStore((state) => state.toggleBag);
  const selectItem = useGameStore((state) => state.selectItem);
  const placeFromTray = useGameStore((state) => state.placeFromTray);
  const mergeFromTray = useGameStore((state) => state.mergeFromTray);
  const moveGridItem = useGameStore((state) => state.moveGridItem);
  const mergeGridItems = useGameStore((state) => state.mergeGridItems);
  const rotateSelectedItem = useGameStore((state) => state.rotateSelectedItem);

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
          if (finalSession.source === 'grid') {
            mergeGridItems(finalSession.item.instanceId, preview.targetId);
          } else {
            mergeFromTray(finalSession.item.instanceId, preview.targetId);
          }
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
      mergeFromTray,
      mergeGridItems,
      moveGridItem,
      placeFromTray,
      selectItem,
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
          <div className="drawer-title-group">
            <h2 className="drawer-title">7x7 Backpack</h2>
            <span className="drawer-capacity-pill">
              {occupiedCells}/{totalCells} Cells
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

        <div className="drawer-body">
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
        </div>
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
