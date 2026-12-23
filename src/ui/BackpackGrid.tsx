import { useMemo } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { rotateShapeByDegrees, type PlacedItem } from '../engine';
import { useGameStore } from '../store/gameStore';
import {
  getArchetypeShortCode,
  getRarityPips,
  type DragSession,
  type GridDropPreview,
} from './BackpackDrawer';

interface BackpackGridProps {
  gridRef: RefObject<HTMLDivElement | null>;
  dragSession: DragSession | null;
  preview: GridDropPreview | null;
  onStartGridDrag: (
    event: ReactPointerEvent<HTMLElement>,
    item: PlacedItem,
    row: number,
    col: number,
  ) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

export function BackpackGrid({
  gridRef,
  dragSession,
  preview,
  onStartGridDrag,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: BackpackGridProps) {
  const grid = useGameStore((state) => state.grid);
  const selectedItem = useGameStore((state) => state.selectedItem);
  const selectItem = useGameStore((state) => state.selectItem);

  // Map each placed item's instanceId to its canonical top-left anchor cell "row,col"
  const anchorCellByItem = useMemo(() => {
    const anchors: Record<string, string> = {};
    for (const item of Object.values(grid.items)) {
      const oriented = rotateShapeByDegrees(item.shape, item.rotation);
      if (oriented.length > 0) {
        const [dr, dc] = oriented[0];
        anchors[item.instanceId] = `${item.row + dr},${item.col + dc}`;
      }
    }
    return anchors;
  }, [grid.items]);

  // Quick lookup for live ghost overlay cells
  const previewCellSet = useMemo(() => {
    const set = new Set<string>();
    if (!preview) return set;
    for (const [r, c] of preview.cells) {
      set.add(`${r},${c}`);
    }
    return set;
  }, [preview]);

  const draggingGridId =
    dragSession?.isDragging && dragSession.source === 'grid'
      ? dragSession.item.instanceId
      : null;

  return (
    <div className="grid-section">
      <div className="backpack-grid-frame">
        <div
          ref={gridRef}
          className="backpack-grid"
          role="grid"
          aria-label="7 by 7 backpack grid"
        >
          {grid.cells.map((rowCells, row) =>
            rowCells.map((occupantId, col) => {
              const cellKey = `${row},${col}`;
              const placedItem = occupantId ? grid.items[occupantId] : undefined;
              const isSelected =
                selectedItem?.source === 'grid' &&
                occupantId !== null &&
                selectedItem.instanceId === occupantId;
              const isDragSource = occupantId !== null && draggingGridId === occupantId;
              const isAnchor = placedItem ? anchorCellByItem[placedItem.instanceId] === cellKey : false;

              const joinTop = occupantId !== null && row > 0 && grid.cells[row - 1][col] === occupantId;
              const joinBottom =
                occupantId !== null && row < grid.size - 1 && grid.cells[row + 1][col] === occupantId;
              const joinLeft = occupantId !== null && col > 0 && grid.cells[row][col - 1] === occupantId;
              const joinRight =
                occupantId !== null && col < grid.size - 1 && grid.cells[row][col + 1] === occupantId;

              const hasPreview = preview !== null && previewCellSet.has(cellKey);

              return (
                <div
                  key={cellKey}
                  className="grid-cell"
                  role="gridcell"
                  onClick={() => {
                    if (!placedItem) {
                      selectItem(null);
                    }
                  }}
                >
                  <div className="grid-cell-slot" aria-hidden="true" />

                  {placedItem && (
                    <div
                      className={[
                        'grid-item-cell',
                        `rarity--${placedItem.rarity}`,
                        joinTop ? 'grid-item-cell--join-top' : '',
                        joinBottom ? 'grid-item-cell--join-bottom' : '',
                        joinLeft ? 'grid-item-cell--join-left' : '',
                        joinRight ? 'grid-item-cell--join-right' : '',
                        isSelected ? 'grid-item-cell--selected' : '',
                        isDragSource ? 'grid-item-cell--dragging-source' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onPointerDown={(event) => onStartGridDrag(event, placedItem, row, col)}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={onPointerCancel}
                      aria-label={`${placedItem.rarity} ${placedItem.name}`}
                    >
                      {isAnchor ? (
                        <>
                          {placedItem.bonusAffixes.length > 0 && (
                            <span className="item-affix-star" aria-label="Has bonus affix">
                              ✦
                            </span>
                          )}
                          <div className="item-anchor-badge">
                            <span className="item-anchor-code">
                              {getArchetypeShortCode(placedItem.archetype)}
                            </span>
                            <span className="item-anchor-pips">
                              {getRarityPips(placedItem.rarity)}
                            </span>
                          </div>
                        </>
                      ) : (
                        <span className="item-subcell-dot" aria-hidden="true" />
                      )}
                    </div>
                  )}

                  {hasPreview && preview && (
                    <div
                      className={`grid-ghost-cell grid-ghost-cell--${preview.kind}`}
                      aria-hidden="true"
                    />
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}
