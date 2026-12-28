import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  canItemsSynergize,
  canMergeItems,
  getRarityIndex,
  rotateShapeByDegrees,
  type PlacedItem,
  type Rarity,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import {
  getArchetypeShortCode,
  getRarityPips,
  type DragSession,
  type GridDropPreview,
  type HoveredItemInfo,
} from './BackpackDrawer';

const MERGE_RING_COLORS: Readonly<Record<Rarity, string>> = {
  common: '#cbd5e1',
  uncommon: '#4ade80',
  rare: '#60a5fa',
  epic: '#c084fc',
  legendary: '#ffe793',
};

const MERGE_TIER_CALLOUTS: Readonly<Record<Rarity, string>> = {
  common: 'FORGED',
  uncommon: '▲ UNCOMMON!',
  rare: '★ RARE!',
  epic: '✦ EPIC!',
  legendary: '✧ LEGENDARY! ✧',
};

const MERGE_SPARK_COUNTS: Readonly<Record<Rarity, number>> = {
  common: 6,
  uncommon: 8,
  rare: 12,
  epic: 16,
  legendary: 20,
};

const MERGE_SPARK_VECTORS = [
  { sx: '-36px', sy: '-30px', diamond: true },
  { sx: '0px', sy: '-44px', diamond: true },
  { sx: '36px', sy: '-30px', diamond: true },
  { sx: '-44px', sy: '4px', diamond: false },
  { sx: '44px', sy: '4px', diamond: false },
  { sx: '-30px', sy: '32px', diamond: true },
  { sx: '0px', sy: '40px', diamond: false },
  { sx: '30px', sy: '32px', diamond: true },
  // Rare+ inner & diagonal forge sparks
  { sx: '-22px', sy: '-46px', diamond: false },
  { sx: '22px', sy: '-46px', diamond: false },
  { sx: '-48px', sy: '-16px', diamond: true },
  { sx: '48px', sy: '-16px', diamond: true },
  // Epic+ wide forge spray
  { sx: '-56px', sy: '-36px', diamond: true },
  { sx: '56px', sy: '-36px', diamond: true },
  { sx: '-46px', sy: '24px', diamond: false },
  { sx: '46px', sy: '24px', diamond: false },
  // Legendary molten supernova sparks
  { sx: '-14px', sy: '-58px', diamond: true },
  { sx: '14px', sy: '-58px', diamond: true },
  { sx: '-60px', sy: '0px', diamond: true },
  { sx: '60px', sy: '0px', diamond: true },
] as const;

interface BackpackGridProps {
  gridRef: RefObject<HTMLDivElement | null>;
  dragSession: DragSession | null;
  preview: GridDropPreview | null;
  hoveredItem: HoveredItemInfo | null;
  onHoverItem: (info: HoveredItemInfo | null) => void;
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

export const BackpackGrid = memo(function BackpackGrid({
  gridRef,
  dragSession,
  preview,
  hoveredItem,
  onHoverItem,
  onStartGridDrag,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: BackpackGridProps) {
  const grid = useGameStore((state) => state.grid);
  const lootTray = useGameStore((state) => state.lootTray);
  const activeSynergies = useGameStore((state) => state.loadout.activeSynergies);
  const selectedItem = useGameStore((state) => state.selectedItem);
  const selectItem = useGameStore((state) => state.selectItem);
  const activeMergeEffects = useGameStore((state) => state.activeMergeEffects);
  const dismissMergeEffect = useGameStore((state) => state.dismissMergeEffect);
  const lastPlacedEffect = useGameStore((state) => state.lastPlacedEffect);
  const clearLastPlacedEffect = useGameStore((state) => state.clearLastPlacedEffect);
  const lastRotatedEffect = useGameStore((state) => state.lastRotatedEffect);
  const lastInvalidShake = useGameStore((state) => state.lastInvalidShake);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);

  const [settlingIds, setSettlingIds] = useState<ReadonlySet<string>>(new Set());
  const [spinningGridId, setSpinningGridId] = useState<string | null>(null);
  const [shakingGridId, setShakingGridId] = useState<string | null>(null);

  // Schedule independent non-blocking cleanup for every active merge celebration in the ring
  const mergeTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = mergeTimersRef.current;
    const durationMs = reducedMotion ? 460 : 660;
    const activeIds = new Set(activeMergeEffects.map((fx) => fx.id));

    for (const [id, timerId] of timers.entries()) {
      if (!activeIds.has(id)) {
        window.clearTimeout(timerId);
        timers.delete(id);
      }
    }

    for (const fx of activeMergeEffects) {
      if (!timers.has(fx.id)) {
        const timerId = window.setTimeout(() => {
          timers.delete(fx.id);
          dismissMergeEffect(fx.id);
        }, durationMs);
        timers.set(fx.id, timerId);
      }
    }
  }, [activeMergeEffects, reducedMotion, dismissMergeEffect]);

  useEffect(() => {
    const timers = mergeTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  // Precompute active merge item IDs and highest active board-rim flare rarity
  const { mergingItemIds, boardRimFlareRarity } = useMemo(() => {
    const ids = new Set<string>();
    let bestRarity: Rarity | null = null;
    for (const fx of activeMergeEffects) {
      ids.add(fx.itemInstanceId);
      if (
        getRarityIndex(fx.rarity) >= 2 &&
        (!bestRarity || getRarityIndex(fx.rarity) > getRarityIndex(bestRarity))
      ) {
        bestRarity = fx.rarity;
      }
    }
    return { mergingItemIds: ids, boardRimFlareRarity: bestRarity };
  }, [activeMergeEffects]);

  useEffect(() => {
    if (!lastPlacedEffect) return;
    if (reducedMotion) {
      clearLastPlacedEffect();
      return;
    }
    setSettlingIds(new Set(lastPlacedEffect.instanceIds));
    const timer = window.setTimeout(() => {
      setSettlingIds(new Set());
      clearLastPlacedEffect();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [lastPlacedEffect, reducedMotion, clearLastPlacedEffect]);

  useEffect(() => {
    if (!lastRotatedEffect || lastRotatedEffect.source !== 'grid' || reducedMotion) return;
    setSpinningGridId(null);
    const raf = window.requestAnimationFrame(() => {
      setSpinningGridId(lastRotatedEffect.instanceId);
    });
    const timer = window.setTimeout(() => {
      setSpinningGridId(null);
    }, 130);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [lastRotatedEffect, reducedMotion]);

  useEffect(() => {
    if (!lastInvalidShake || lastInvalidShake.source !== 'grid' || reducedMotion) return;
    setShakingGridId(null);
    const raf = window.requestAnimationFrame(() => {
      setShakingGridId(lastInvalidShake.instanceId);
    });
    const timer = window.setTimeout(() => {
      setShakingGridId(null);
    }, 200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [lastInvalidShake, reducedMotion]);

  // Resolve currently focused item (hovered item takes precedence when not dragging, else selected item)
  const focusedItem = useMemo(() => {
    if (dragSession?.isDragging) return dragSession.item;
    if (hoveredItem) return hoveredItem.item;
    if (selectedItem?.source === 'grid') return grid.items[selectedItem.instanceId] ?? null;
    if (selectedItem?.source === 'tray') {
      return lootTray.find((i) => i.instanceId === selectedItem.instanceId) ?? null;
    }
    return null;
  }, [dragSession, hoveredItem, selectedItem, grid.items, lootTray]);

  // Track synergy link counts per item, focused item's active partners, compatible hints, and Merge-Twin beacons
  const { synergyCountById, focusedPartnerIds, compatibleHintIds, mergeTwinIds } = useMemo(() => {
    const countMap = new Map<string, number>();
    const partners = new Set<string>();
    const compatible = new Set<string>();
    const mergeTwins = new Set<string>();
    const focusedGridId =
      focusedItem && grid.items[focusedItem.instanceId] ? focusedItem.instanceId : null;

    for (const link of activeSynergies) {
      countMap.set(link.sourceId, (countMap.get(link.sourceId) ?? 0) + 1);
      countMap.set(link.targetId, (countMap.get(link.targetId) ?? 0) + 1);
      if (focusedGridId) {
        if (link.sourceId === focusedGridId) partners.add(link.targetId);
        if (link.targetId === focusedGridId) partners.add(link.sourceId);
      }
    }

    if (focusedItem) {
      for (const placed of Object.values(grid.items)) {
        if (placed.instanceId === focusedItem.instanceId) continue;
        if (canMergeItems(focusedItem, placed)) {
          mergeTwins.add(placed.instanceId);
          continue;
        }
        if (partners.has(placed.instanceId)) continue;
        if (canItemsSynergize(focusedItem, placed)) {
          compatible.add(placed.instanceId);
        }
      }
    }

    return {
      synergyCountById: countMap,
      focusedPartnerIds: partners,
      compatibleHintIds: compatible,
      mergeTwinIds: mergeTwins,
    };
  }, [activeSynergies, focusedItem, grid.items]);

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

  // Build deduplicated molten-gold SVG synergy beam segments (active links + live drag previews + merge surge)
  const { activeBeams, previewBeams } = useMemo(() => {
    const focusedGridId =
      focusedItem && grid.items[focusedItem.instanceId] ? focusedItem.instanceId : null;
    const seen = new Set<string>();
    const active: {
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      highlighted: boolean;
      forgedSurge: boolean;
    }[] = [];

    for (const link of activeSynergies) {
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

      const forgedSurge =
        mergingItemIds.has(link.sourceId) || mergingItemIds.has(link.targetId);

      active.push({
        key: pairKey,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        highlighted:
          forgedSurge ||
          (focusedGridId !== null &&
            (link.sourceId === focusedGridId || link.targetId === focusedGridId)),
        forgedSurge,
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
  }, [
    activeSynergies,
    draggingGridId,
    itemCentroids,
    preview,
    dragSession,
    focusedItem,
    grid.items,
    mergingItemIds,
  ]);

  // Precompute 49-cell occupancy & seamless polyomino join flags once per grid mutation
  const gridCellModels = useMemo(() => {
    const models: {
      row: number;
      col: number;
      cellKey: string;
      occupantId: string | null;
      placedItem: PlacedItem | undefined;
      joinTop: boolean;
      joinBottom: boolean;
      joinLeft: boolean;
      joinRight: boolean;
    }[] = [];
    for (let row = 0; row < grid.size; row++) {
      const rowCells = grid.cells[row];
      for (let col = 0; col < grid.size; col++) {
        const occupantId = rowCells[col];
        const placedItem = occupantId ? grid.items[occupantId] : undefined;
        models.push({
          row,
          col,
          cellKey: `${row},${col}`,
          occupantId,
          placedItem,
          joinTop: occupantId !== null && row > 0 && grid.cells[row - 1][col] === occupantId,
          joinBottom:
            occupantId !== null && row < grid.size - 1 && grid.cells[row + 1][col] === occupantId,
          joinLeft: occupantId !== null && col > 0 && rowCells[col - 1] === occupantId,
          joinRight: occupantId !== null && col < grid.size - 1 && rowCells[col + 1] === occupantId,
        });
      }
    }
    return models;
  }, [grid]);

  return (
    <div className="grid-section">
      <div
        className={[
          'backpack-grid-frame',
          boardRimFlareRarity && !reducedMotion
            ? `backpack-grid-frame--forge-${boardRimFlareRarity}`
            : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div
          ref={gridRef}
          className="backpack-grid"
          role="grid"
          aria-label="7 by 7 backpack grid"
        >
          {gridCellModels.map((cell) => {
            const {
              row,
              col,
              cellKey,
              occupantId,
              placedItem,
              joinTop,
              joinBottom,
              joinLeft,
              joinRight,
            } = cell;
            const isSelected =
              selectedItem?.source === 'grid' &&
              occupantId !== null &&
              selectedItem.instanceId === occupantId;
            const synergyCount = occupantId !== null ? (synergyCountById.get(occupantId) ?? 0) : 0;
            const isSynergyActive = synergyCount > 0;
            const isSynergyPartner = occupantId !== null && focusedPartnerIds.has(occupantId);
            const isMergeTwin = occupantId !== null && mergeTwinIds.has(occupantId);
            const isCompatibleHint =
              !dragSession?.isDragging &&
              !isMergeTwin &&
              occupantId !== null &&
              compatibleHintIds.has(occupantId);
            const isPreviewSynergyPartner =
              occupantId !== null && previewPartnerIds.has(occupantId);
            const isSwapTarget = occupantId !== null && swapDisplacedId === occupantId;
            const isDragSource = occupantId !== null && draggingGridId === occupantId;
            const isSettling =
              !reducedMotion && occupantId !== null && settlingIds.has(occupantId);
            const isSpinning90 =
              !reducedMotion && occupantId !== null && spinningGridId === occupantId;
            const isInvalidShaking =
              !reducedMotion && occupantId !== null && shakingGridId === occupantId;
            const isMergePopping = occupantId !== null && mergingItemIds.has(occupantId);
            const isAnchor = placedItem ? anchorCellByItem[placedItem.instanceId] === cellKey : false;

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
                      isMergeTwin ? 'grid-item-cell--merge-twin' : '',
                      isCompatibleHint ? 'grid-item-cell--compatible-hint' : '',
                      isPreviewSynergyPartner ? 'grid-item-cell--synergy-preview' : '',
                      isSwapTarget ? 'grid-item-cell--swap-target' : '',
                      isDragSource ? 'grid-item-cell--dragging-source' : '',
                      isSettling ? 'grid-item-cell--settle-thump' : '',
                      isSpinning90 ? 'grid-item-cell--spin-90' : '',
                      isInvalidShaking ? 'grid-item-cell--invalid-shake' : '',
                      isMergePopping
                        ? reducedMotion
                          ? 'grid-item-cell--merge-highlight'
                          : 'grid-item-cell--merge-pop'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onPointerDown={(event) => onStartGridDrag(event, placedItem, row, col)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerCancel}
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse') {
                        if (
                          hoveredItem?.source === 'grid' &&
                          hoveredItem.item.instanceId === placedItem.instanceId
                        ) {
                          return;
                        }
                        const rect = event.currentTarget.getBoundingClientRect();
                        onHoverItem({
                          source: 'grid',
                          item: placedItem,
                          x: event.clientX,
                          y: event.clientY,
                          anchorRect: {
                            left: rect.left,
                            right: rect.right,
                            top: rect.top,
                            bottom: rect.bottom,
                          },
                        });
                      }
                    }}
                    onPointerLeave={() => onHoverItem(null)}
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
                          <span
                            className="item-synergy-pip"
                            aria-label={`${synergyCount} active adjacency ${synergyCount === 1 ? 'synergy' : 'synergies'}`}
                          >
                            {synergyCount > 1 ? `⚡${synergyCount}` : '⚡'}
                          </span>
                        )}
                        {isMergeTwin && (
                          <span className="item-merge-twin-badge" aria-label="Mergeable twin">
                            ✦ MERGE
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
          })}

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
                <g
                  key={beam.key}
                  className={
                    beam.forgedSurge
                      ? 'synergy-beam--forged-surge'
                      : beam.highlighted
                        ? 'synergy-beam--focused'
                        : undefined
                  }
                  opacity={beam.highlighted ? 1 : 0.72}
                >
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke={
                      beam.forgedSurge
                        ? 'rgba(255, 248, 220, 0.72)'
                        : 'rgba(245, 200, 76, 0.34)'
                    }
                    strokeWidth={beam.forgedSurge ? 16 : beam.highlighted ? 12 : 9}
                    strokeLinecap="round"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke={beam.forgedSurge ? '#fffbeb' : 'url(#backpackGoldBeam)'}
                    strokeWidth={beam.forgedSurge ? 5.5 : beam.highlighted ? 4 : 3}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={beam.x1}
                    cy={beam.y1}
                    r={beam.forgedSurge ? 11 : beam.highlighted ? 9 : 7}
                    fill={beam.forgedSurge ? '#ffe793' : '#f5c84c'}
                  />
                  <circle cx={beam.x1} cy={beam.y1} r={3.5} fill="#fffbeb" />
                  <circle
                    cx={beam.x2}
                    cy={beam.y2}
                    r={beam.forgedSurge ? 11 : beam.highlighted ? 9 : 7}
                    fill={beam.forgedSurge ? '#ffe793' : '#f5c84c'}
                  />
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

          {/* Non-blocking Multi-Slot Molten-Anvil Polyomino Merge Alchemy Layer */}
          {activeMergeEffects.length > 0 && (
            <div className="grid-merge-fx-layer" aria-hidden="true">
              {activeMergeEffects.map((fx) => {
                const ringColor = MERGE_RING_COLORS[fx.rarity];
                const rarityRank = getRarityIndex(fx.rarity);
                const sparks = MERGE_SPARK_VECTORS.slice(0, MERGE_SPARK_COUNTS[fx.rarity]);
                const centerLeftPct = ((fx.centerCol + 0.5) / grid.size) * 100;
                const centerTopPct = ((fx.centerRow + 0.5) / grid.size) * 100;
                // Keep floating callout cleanly inside the top of the grid when merging on row 0
                const calloutTopPct =
                  fx.minRow <= 0
                    ? ((fx.minRow + 0.22) / grid.size) * 100
                    : (fx.minRow / grid.size) * 100;
                const calloutLeftPct = Math.max(
                  18,
                  Math.min(82, ((fx.centerCol + 0.5) / grid.size) * 100),
                );

                return (
                  <div key={fx.id} className="merge-fx-instance">
                    {/* Beat 1: Exact Polyomino Footprint Seam Crucible Implosion Flash */}
                    {!reducedMotion &&
                      fx.occupiedCells.map(([r, c]) => (
                        <span
                          key={`${fx.id}_cell_${r}_${c}`}
                          className="merge-cell-crucible"
                          style={
                            {
                              left: `${(c / grid.size) * 100}%`,
                              top: `${(r / grid.size) * 100}%`,
                              width: `${100 / grid.size}%`,
                              height: `${100 / grid.size}%`,
                              '--merge-ring-color': ringColor,
                            } as React.CSSProperties
                          }
                        />
                      ))}

                    {/* Beat 2: Centroid Anvil Shock-Rings & Rarity Spark Spray */}
                    {!reducedMotion && (
                      <div
                        className="merge-fx-anchor"
                        style={{
                          left: `${centerLeftPct}%`,
                          top: `${centerTopPct}%`,
                        }}
                      >
                        <span
                          className={`merge-fx-flash ${
                            rarityRank >= 3 ? 'merge-fx-flash--grand' : ''
                          }`}
                        />
                        <span
                          className="merge-fx-ring"
                          style={
                            {
                              '--merge-ring-color': ringColor,
                            } as React.CSSProperties
                          }
                        />
                        {rarityRank >= 2 && (
                          <span
                            className="merge-fx-ring merge-fx-ring--inner-gold"
                          />
                        )}
                        {sparks.map((vec, idx) => (
                          <span
                            key={idx}
                            className={`merge-fx-spark ${
                              vec.diamond ? 'merge-fx-spark--diamond' : ''
                            }`}
                            style={
                              {
                                '--sx': vec.sx,
                                '--sy': vec.sy,
                                '--merge-spark-color':
                                  idx % 2 === 0 ? '#ffe793' : ringColor,
                              } as React.CSSProperties
                            }
                          />
                        ))}
                      </div>
                    )}

                    {/* Beat 3: Chunky >=12px Obsidian-Stroked Floating Upgrade Callout */}
                    <div
                      className={`merge-fx-callout merge-fx-callout--${fx.rarity}`}
                      style={
                        {
                          left: `${calloutLeftPct}%`,
                          top: `${calloutTopPct}%`,
                          '--merge-ring-color': ringColor,
                        } as React.CSSProperties
                      }
                    >
                      <span className="merge-fx-tier">
                        {MERGE_TIER_CALLOUTS[fx.rarity]}
                      </span>
                      {fx.statDeltas.length > 0 && (
                        <span className="merge-fx-stats">
                          {fx.statDeltas.join(' • ')}
                        </span>
                      )}
                      {fx.bonusAffixLabel && (
                        <span className="merge-fx-affix">✦ {fx.bonusAffixLabel}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
