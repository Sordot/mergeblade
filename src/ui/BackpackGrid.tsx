import { useMemo } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { spriteAtlas } from '../assets/sprites';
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
  const activeSynergies = useGameStore((state) => state.loadout.activeSynergies);
  const selectedItem = useGameStore((state) => state.selectedItem);
  const selectItem = useGameStore((state) => state.selectItem);

  // Track items with any active synergy and direct synergy partners of the selected item
  const { synergizedIds, selectedPartnerIds } = useMemo(() => {
    const allSynergized = new Set<string>();
    const partners = new Set<string>();
    const selectedGridId = selectedItem?.source === 'grid' ? selectedItem.instanceId : null;

    for (const link of activeSynergies) {
      allSynergized.add(link.sourceId);
      allSynergized.add(link.targetId);
      if (selectedGridId) {
        if (link.sourceId === selectedGridId) partners.add(link.targetId);
        if (link.targetId === selectedGridId) partners.add(link.sourceId);
      }
    }

    return { synergizedIds: allSynergized, selectedPartnerIds: partners };
  }, [activeSynergies, selectedItem]);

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
              const isSynergyActive = occupantId !== null && synergizedIds.has(occupantId);
              const isSynergyPartner = occupantId !== null && selectedPartnerIds.has(occupantId);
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
                        isSynergyActive ? 'grid-item-cell--synergy-active' : '',
                        isSynergyPartner ? 'grid-item-cell--synergy-partner' : '',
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
                          {isSynergyActive && (
                            <span className="item-synergy-pip" aria-label="Active adjacency synergy">
                              ⚡
                            </span>
                          )}
                          <div className="item-anchor-badge">
                            {spriteAtlas.getItemIconUrl(placedItem.archetype) ? (
                              <img
                                src={spriteAtlas.getItemIconUrl(placedItem.archetype)!}
                                alt=""
                                className="item-anchor-icon"
                                draggable={false}
                              />
                            ) : (
                              <span className="item-anchor-code">
                                {getArchetypeShortCode(placedItem.archetype)}
                              </span>
                            )}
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
