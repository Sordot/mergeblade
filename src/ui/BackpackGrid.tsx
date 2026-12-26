import { useEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { rotateShapeByDegrees, type PlacedItem, type Rarity } from '../engine';
import { useGameStore, type MergeEffectEvent } from '../store/gameStore';

const MERGE_RING_COLORS: Readonly<Record<Rarity, string>> = {
  common: '#cbd5e1',
  uncommon: '#34d399',
  rare: '#60a5fa',
  epic: '#c084fc',
  legendary: '#f5c84c',
};

const MERGE_SPARK_VECTORS = [
  { sx: '-34px', sy: '-28px' },
  { sx: '0px', sy: '-40px' },
  { sx: '34px', sy: '-28px' },
  { sx: '-40px', sy: '4px' },
  { sx: '40px', sy: '4px' },
  { sx: '-28px', sy: '30px' },
  { sx: '0px', sy: '36px' },
  { sx: '28px', sy: '30px' },
] as const;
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
  const lastMergeEffect = useGameStore((state) => state.lastMergeEffect);
  const clearLastMergeEffect = useGameStore((state) => state.clearLastMergeEffect);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);

  const [activeMergeFx, setActiveMergeFx] = useState<MergeEffectEvent | null>(null);

  useEffect(() => {
    if (!lastMergeEffect) return;
    setActiveMergeFx(lastMergeEffect);
    const durationMs = reducedMotion ? 480 : 980;
    const timer = window.setTimeout(() => {
      setActiveMergeFx((curr) => (curr?.id === lastMergeEffect.id ? null : curr));
      clearLastMergeEffect();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [lastMergeEffect, reducedMotion, clearLastMergeEffect]);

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
  // and its visual SVG centroid (in 0..700 coordinates) for molten-gold synergy beams
  const { anchorCellByItem, itemCentroids } = useMemo(() => {
    const anchors: Record<string, string> = {};
    const centroids: Record<string, { x: number; y: number }> = {};
    for (const item of Object.values(grid.items)) {
      const oriented = rotateShapeByDegrees(item.shape, item.rotation);
      if (oriented.length > 0) {
        const [dr, dc] = oriented[0];
        anchors[item.instanceId] = `${item.row + dr},${item.col + dc}`;
        let sumX = 0;
        let sumY = 0;
        for (const [or, oc] of oriented) {
          sumX += (item.col + oc + 0.5) * 100;
          sumY += (item.row + or + 0.5) * 100;
        }
        centroids[item.instanceId] = {
          x: sumX / oriented.length,
          y: sumY / oriented.length,
        };
      }
    }
    return { anchorCellByItem: anchors, itemCentroids: centroids };
  }, [grid.items]);

  // Quick lookup for live ghost overlay cells, pre-drop synergy partner highlights, and swap target
  const { previewCellSet, previewAnchorKey, previewPartnerIds, previewSynergyCount, swapDisplacedId } =
    useMemo(() => {
      const cellSet = new Set<string>();
      const partners = new Set<string>();
      let anchorKey: string | null = null;
      let synCount = 0;
      let displacedId: string | null = null;

      if (preview) {
        for (const [r, c] of preview.cells) {
          const key = `${r},${c}`;
          cellSet.add(key);
          if (!anchorKey) anchorKey = key;
        }
        if (preview.kind === 'valid' || preview.kind === 'swap') {
          synCount = preview.previewSynergies.length;
          const draggedId = dragSession?.item.instanceId ?? null;
          for (const link of preview.previewSynergies) {
            if (link.sourceId !== draggedId) partners.add(link.sourceId);
            if (link.targetId !== draggedId) partners.add(link.targetId);
          }
        }
        if (preview.kind === 'swap') {
          displacedId = preview.displacedId;
        }
      }

      return {
        previewCellSet: cellSet,
        previewAnchorKey: anchorKey,
        previewPartnerIds: partners,
        previewSynergyCount: synCount,
        swapDisplacedId: displacedId,
      };
    }, [preview, dragSession?.item.instanceId]);

  const draggingGridId =
    dragSession?.isDragging && dragSession.source === 'grid'
      ? dragSession.item.instanceId
      : null;

  // Build deduplicated molten-gold SVG synergy beam segments (active links + live drag previews)
  const { activeBeams, previewBeams } = useMemo(() => {
    const selectedGridId = selectedItem?.source === 'grid' ? selectedItem.instanceId : null;
    const seen = new Set<string>();
    const active: {
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      highlighted: boolean;
    }[] = [];

    for (const link of activeSynergies) {
      // Hide old beams from an item currently being dragged so preview beams read crisply
      if (draggingGridId && (link.sourceId === draggingGridId || link.targetId === draggingGridId)) {
        continue;
      }
      const pairKey =
        link.sourceId < link.targetId
          ? `${link.sourceId}::${link.targetId}`
          : `${link.targetId}::${link.sourceId}`;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);

      const p1 = itemCentroids[link.sourceId];
      const p2 = itemCentroids[link.targetId];
      if (!p1 || !p2) continue;

      active.push({
        key: pairKey,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        highlighted:
          selectedGridId !== null &&
          (link.sourceId === selectedGridId || link.targetId === selectedGridId),
      });
    }

    const prospective: { key: string; x1: number; y1: number; x2: number; y2: number }[] = [];
    if (
      preview &&
      (preview.kind === 'valid' || preview.kind === 'swap') &&
      preview.previewSynergies.length > 0 &&
      preview.cells.length > 0 &&
      dragSession
    ) {
      let sumX = 0;
      let sumY = 0;
      for (const [r, c] of preview.cells) {
        sumX += (c + 0.5) * 100;
        sumY += (r + 0.5) * 100;
      }
      const draggedCenter = {
        x: sumX / preview.cells.length,
        y: sumY / preview.cells.length,
      };
      const draggedId = dragSession.item.instanceId;
      const seenPartners = new Set<string>();

      for (const link of preview.previewSynergies) {
        const partnerId = link.sourceId === draggedId ? link.targetId : link.sourceId;
        if (seenPartners.has(partnerId)) continue;
        seenPartners.add(partnerId);
        const partnerCenter = itemCentroids[partnerId];
        if (!partnerCenter) continue;
        prospective.push({
          key: `prev_${partnerId}`,
          x1: draggedCenter.x,
          y1: draggedCenter.y,
          x2: partnerCenter.x,
          y2: partnerCenter.y,
        });
      }
    }

    return { activeBeams: active, previewBeams: prospective };
  }, [activeSynergies, draggingGridId, itemCentroids, preview, dragSession, selectedItem]);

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
              const isPreviewSynergyPartner =
                occupantId !== null && previewPartnerIds.has(occupantId);
              const isSwapTarget = occupantId !== null && swapDisplacedId === occupantId;
              const isDragSource = occupantId !== null && draggingGridId === occupantId;
              const isMergePopping =
                !reducedMotion &&
                occupantId !== null &&
                activeMergeFx?.itemInstanceId === occupantId;
              const isAnchor = placedItem ? anchorCellByItem[placedItem.instanceId] === cellKey : false;

              const joinTop = occupantId !== null && row > 0 && grid.cells[row - 1][col] === occupantId;
              const joinBottom =
                occupantId !== null && row < grid.size - 1 && grid.cells[row + 1][col] === occupantId;
              const joinLeft = occupantId !== null && col > 0 && grid.cells[row][col - 1] === occupantId;
              const joinRight =
                occupantId !== null && col < grid.size - 1 && grid.cells[row][col + 1] === occupantId;

              const hasPreview = preview !== null && previewCellSet.has(cellKey);
              const isPreviewAnchor = hasPreview && previewAnchorKey === cellKey;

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
                        isPreviewSynergyPartner ? 'grid-item-cell--synergy-preview' : '',
                        isSwapTarget ? 'grid-item-cell--swap-target' : '',
                        isDragSource ? 'grid-item-cell--dragging-source' : '',
                        isMergePopping ? 'grid-item-cell--merge-pop' : '',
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
                          {isSwapTarget && (
                            <span className="item-swap-badge" aria-label="Will swap positions">
                              ⇄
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
                    >
                      {isPreviewAnchor && previewSynergyCount > 0 && (
                        <span className="ghost-synergy-badge">
                          +{previewSynergyCount} SYN
                        </span>
                      )}
                      {isPreviewAnchor && preview.kind === 'swap' && previewSynergyCount === 0 && (
                        <span className="ghost-swap-badge">⇄ SWAP</span>
                      )}
                    </div>
                  )}
                </div>
              );
            }),
          )}

          {/* Non-interactive Molten-Gold SVG Synergy Beams & Node Pips */}
          {(activeBeams.length > 0 || previewBeams.length > 0) && (
            <svg
              className="grid-synergy-svg"
              viewBox="0 0 700 700"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="backpackGoldBeam" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#a6741b" />
                  <stop offset="50%" stopColor="#ffe793" />
                  <stop offset="100%" stopColor="#f5c84c" />
                </linearGradient>
              </defs>

              {activeBeams.map((beam) => (
                <g key={beam.key} opacity={beam.highlighted ? 1 : 0.72}>
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="rgba(245, 200, 76, 0.34)"
                    strokeWidth={beam.highlighted ? 12 : 9}
                    strokeLinecap="round"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="url(#backpackGoldBeam)"
                    strokeWidth={beam.highlighted ? 4 : 3}
                    strokeLinecap="round"
                  />
                  <circle cx={beam.x1} cy={beam.y1} r={beam.highlighted ? 9 : 7} fill="#f5c84c" />
                  <circle cx={beam.x1} cy={beam.y1} r={3.5} fill="#fffbeb" />
                  <circle cx={beam.x2} cy={beam.y2} r={beam.highlighted ? 9 : 7} fill="#f5c84c" />
                  <circle cx={beam.x2} cy={beam.y2} r={3.5} fill="#fffbeb" />
                </g>
              ))}

              {previewBeams.map((beam) => (
                <g key={beam.key} className="synergy-beam--preview">
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="rgba(255, 231, 147, 0.45)"
                    strokeWidth={14}
                    strokeLinecap="round"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="#fff8dc"
                    strokeWidth={4}
                    strokeDasharray="12 8"
                    strokeLinecap="round"
                  />
                  <circle cx={beam.x1} cy={beam.y1} r={10} fill="#ffe793" />
                  <circle cx={beam.x2} cy={beam.y2} r={10} fill="#ffe793" />
                </g>
              ))}
            </svg>
          )}

          {/* Non-blocking Gold-Vein Polyomino Merge Celebration VFX */}
          {activeMergeFx && (
            <div className="grid-merge-fx-layer" aria-hidden="true">
              <div
                key={activeMergeFx.id}
                className="merge-fx-anchor"
                style={{
                  left: `${((activeMergeFx.col + 0.5) / grid.size) * 100}%`,
                  top: `${((activeMergeFx.row + 0.5) / grid.size) * 100}%`,
                }}
              >
                {!reducedMotion && (
                  <>
                    <span className="merge-fx-flash" />
                    <span
                      className="merge-fx-ring"
                      style={
                        {
                          '--merge-ring-color': MERGE_RING_COLORS[activeMergeFx.rarity],
                        } as React.CSSProperties
                      }
                    />
                    {MERGE_SPARK_VECTORS.map((vec, idx) => (
                      <span
                        key={idx}
                        className="merge-fx-spark"
                        style={
                          {
                            '--sx': vec.sx,
                            '--sy': vec.sy,
                            '--merge-spark-color':
                              idx % 2 === 0 ? '#ffe793' : MERGE_RING_COLORS[activeMergeFx.rarity],
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </>
                )}
                <div className="merge-fx-callout">
                  <span className="merge-fx-tier">
                    TIER UP • {activeMergeFx.rarity.toUpperCase()}
                  </span>
                  {activeMergeFx.statDeltas.length > 0 && (
                    <span className="merge-fx-stats">{activeMergeFx.statDeltas.join(' • ')}</span>
                  )}
                  {activeMergeFx.bonusAffixLabel && (
                    <span className="merge-fx-affix">✦ {activeMergeFx.bonusAffixLabel}</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
