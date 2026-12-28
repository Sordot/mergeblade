import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  getRarityIndex,
  rotateShapeByDegrees,
  type ItemInstance,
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
import {
  computeHoveredItemBoardInsights,
  summarizeSynergyBeamLabel,
} from './backpackVisualHelpers';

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
  { sx: '-22px', sy: '-46px', diamond: false },
  { sx: '22px', sy: '-46px', diamond: false },
  { sx: '-48px', sy: '-16px', diamond: true },
  { sx: '48px', sy: '-16px', diamond: true },
  { sx: '-56px', sy: '-36px', diamond: true },
  { sx: '56px', sy: '-36px', diamond: true },
  { sx: '-46px', sy: '24px', diamond: false },
  { sx: '46px', sy: '24px', diamond: false },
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

  // Resolve active focus context (dragging > mouse hover > selected item > null resting state)
  const focusContext = useMemo((): {
    item: ItemInstance;
    source: 'grid' | 'tray';
  } | null => {
    if (dragSession?.isDragging) {
      return { item: dragSession.item, source: dragSession.source };
    }
    if (hoveredItem) {
      const resolved =
        hoveredItem.source === 'grid'
          ? (grid.items[hoveredItem.item.instanceId] ?? hoveredItem.item)
          : hoveredItem.item;
      return { item: resolved, source: hoveredItem.source };
    }
    if (selectedItem?.source === 'grid') {
      const placed = grid.items[selectedItem.instanceId];
      return placed ? { item: placed, source: 'grid' } : null;
    }
    if (selectedItem?.source === 'tray') {
      const trayItem = lootTray.find((i) => i.instanceId === selectedItem.instanceId);
      return trayItem ? { item: trayItem, source: 'tray' } : null;
    }
    return null;
  }, [dragSession, hoveredItem, selectedItem, grid.items, lootTray]);

  // Single-pass pure board insight computation (1:1 shared with Tooltip!)
  const boardInsights = useMemo(
    () =>
      computeHoveredItemBoardInsights(
        grid,
        focusContext?.item ?? null,
        focusContext?.source ?? null,
      ),
    [grid, focusContext],
  );

  // Track active synergy link counts & direct connected partners of a focused grid item
  const { synergyCountById, focusedPartnerIds } = useMemo(() => {
    const countMap = new Map<string, number>();
    const partners = new Set<string>();
    const focusedGridId = boardInsights.activeFocusItemId;

    for (const link of activeSynergies) {
      countMap.set(link.sourceId, (countMap.get(link.sourceId) ?? 0) + 1);
      countMap.set(link.targetId, (countMap.get(link.targetId) ?? 0) + 1);
      if (focusedGridId) {
        if (link.sourceId === focusedGridId) partners.add(link.targetId);
        if (link.targetId === focusedGridId) partners.add(link.sourceId);
      }
    }

    return {
      synergyCountById: countMap,
      focusedPartnerIds: partners,
    };
  }, [activeSynergies, boardInsights.activeFocusItemId]);

  // Map each placed item's instanceId to its canonical top-left anchor cell "row,col"
  // and its visual SVG centroid (in 0..700 coordinates) for synergy beams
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
  const {
    previewCellSet,
    previewAnchorKey,
    previewPartnerIds,
    previewSynergyCount,
    swapDisplacedId,
  } = useMemo(() => {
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

  const hasFocusContext = focusContext !== null;

  // Build Two-Tier Focus-Mode SVG Synergy Beams (Resting Filaments vs Focused Cyan-Gold + Midpoint Chips)
  const { activeBeams, focusedMidpointChips, previewBeams } = useMemo(() => {
    const focusedGridId = boardInsights.activeFocusItemId;
    const byPair = new Map<
      string,
      {
        key: string;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        focused: boolean;
        dimmed: boolean;
        forgedSurge: boolean;
        chipText: string;
      }
    >();

    for (const link of activeSynergies) {
      if (draggingGridId && (link.sourceId === draggingGridId || link.targetId === draggingGridId)) {
        continue;
      }
      const pairKey =
        link.sourceId < link.targetId
          ? `${link.sourceId}::${link.targetId}`
          : `${link.targetId}::${link.sourceId}`;

      const existing = byPair.get(pairKey);
      if (existing) {
        // Bidirectional link (e.g., Runic Staff <-> Flame Relic): combine or keep concise chip
        if (!existing.chipText.includes('+5% ELM') && link.label.includes('Elemental')) {
          existing.chipText = `${existing.chipText} • +5%`;
        }
        continue;
      }

      const p1 = itemCentroids[link.sourceId];
      const p2 = itemCentroids[link.targetId];
      if (!p1 || !p2) continue;

      const forgedSurge =
        mergingItemIds.has(link.sourceId) || mergingItemIds.has(link.targetId);
      const isFocusedLink =
        focusedGridId !== null &&
        (link.sourceId === focusedGridId || link.targetId === focusedGridId);
      const isDimmed = hasFocusContext && !isFocusedLink && !forgedSurge;

      byPair.set(pairKey, {
        key: pairKey,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        focused: isFocusedLink,
        dimmed: isDimmed,
        forgedSurge,
        chipText: summarizeSynergyBeamLabel(link.label),
      });
    }

    const active = Array.from(byPair.values());
    const focusedOnly = active.filter((b) => b.focused);
    // Only display midpoint bonus chips when <= 3 focused beams are active so overlapping chips never pile up
    const midpointChips =
      focusedOnly.length > 0 && focusedOnly.length <= 3 && !dragSession?.isDragging
        ? focusedOnly.map((b) => ({
            key: b.key,
            leftPct: ((b.x1 + b.x2) * 0.5) / 7,
            topPct: ((b.y1 + b.y2) * 0.5) / 7,
            text: b.chipText,
          }))
        : [];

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

    return {
      activeBeams: active,
      focusedMidpointChips: midpointChips,
      previewBeams: prospective,
    };
  }, [
    activeSynergies,
    boardInsights.activeFocusItemId,
    draggingGridId,
    hasFocusContext,
    itemCentroids,
    preview,
    dragSession,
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

  // Show open adjacent target sockets when inspecting a Loot Tray item (or dragging before entering grid)
  const showOpenTargetSockets =
    boardInsights.synergyTargetCells.size > 0 && preview === null;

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
            const isMergeTwin = occupantId !== null && boardInsights.mergeTwinIds.has(occupantId);
            const isCompatiblePartner =
              !dragSession?.isDragging &&
              !isMergeTwin &&
              !isSynergyPartner &&
              occupantId !== null &&
              boardInsights.synergyPartnerIds.has(occupantId);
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

            const isTargetSocket =
              placedItem === undefined &&
              showOpenTargetSockets &&
              boardInsights.synergyTargetCells.has(cellKey);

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
                <div
                  className={`grid-cell-slot ${
                    isTargetSocket ? 'grid-cell-slot--synergy-target' : ''
                  }`}
                  aria-hidden="true"
                />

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
                      isCompatiblePartner ? 'grid-item-cell--compatible-hint' : '',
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
                        {(isSynergyActive || isCompatiblePartner || isPreviewSynergyPartner) && (
                          <span
                            className={`item-synergy-pip ${
                              isCompatiblePartner || isSynergyPartner || isPreviewSynergyPartner
                                ? 'item-synergy-pip--lit'
                                : ''
                            }`}
                            aria-label={
                              isSynergyActive
                                ? `${synergyCount} active adjacency ${synergyCount === 1 ? 'synergy' : 'synergies'}`
                                : 'Compatible synergy partner'
                            }
                          >
                            {isSynergyActive && synergyCount > 1 ? `⚡${synergyCount}` : '⚡'}
                          </span>
                        )}
                        {isMergeTwin && preview?.kind !== 'merge' && (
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
                    {isPreviewAnchor && preview.kind === 'merge' && (
                      <span className="ghost-merge-badge">✦ MERGE UPGRADE!</span>
                    )}
                    {isPreviewAnchor &&
                      (preview.kind === 'valid' || preview.kind === 'swap') &&
                      previewSynergyCount > 0 && (
                        <span className="ghost-synergy-badge">
                          ⚡ +{previewSynergyCount} SYN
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

          {/* Two-Tier Focus-Mode SVG Synergy Beams (Resting Filaments vs Focused Cyan-Gold + Drag Previews) */}
          {(activeBeams.length > 0 || previewBeams.length > 0) && (
            <svg
              className="grid-synergy-svg"
              viewBox="0 0 700 700"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="restingFilamentGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#7dd3fc" />
                  <stop offset="52%" stopColor="#ffe793" />
                  <stop offset="100%" stopColor="#38bdf8" />
                </linearGradient>
                <linearGradient id="focusCyanGoldGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="50%" stopColor="#e0f2fe" />
                  <stop offset="100%" stopColor="#ffe793" />
                </linearGradient>
              </defs>

              {activeBeams.map((beam) => {
                if (beam.forgedSurge) {
                  return (
                    <g key={beam.key} className="synergy-beam--forged-surge">
                      <line
                        x1={beam.x1}
                        y1={beam.y1}
                        x2={beam.x2}
                        y2={beam.y2}
                        stroke="rgba(255, 248, 220, 0.75)"
                        strokeWidth={16}
                        strokeLinecap="round"
                      />
                      <line
                        x1={beam.x1}
                        y1={beam.y1}
                        x2={beam.x2}
                        y2={beam.y2}
                        stroke="#fffbeb"
                        strokeWidth={5.5}
                        strokeLinecap="round"
                      />
                      <circle cx={beam.x1} cy={beam.y1} r={11} fill="#ffe793" />
                      <circle cx={beam.x1} cy={beam.y1} r={4} fill="#fffbeb" />
                      <circle cx={beam.x2} cy={beam.y2} r={11} fill="#ffe793" />
                      <circle cx={beam.x2} cy={beam.y2} r={4} fill="#fffbeb" />
                    </g>
                  );
                }

                if (beam.focused) {
                  return (
                    <g key={beam.key} className="synergy-beam--focused" opacity={1}>
                      {/* Outer electric-cyan halo */}
                      <line
                        x1={beam.x1}
                        y1={beam.y1}
                        x2={beam.x2}
                        y2={beam.y2}
                        stroke="rgba(56, 189, 248, 0.36)"
                        strokeWidth={17}
                        strokeLinecap="round"
                      />
                      {/* Bold obsidian casing (~5.5px screen) */}
                      <line
                        x1={beam.x1}
                        y1={beam.y1}
                        x2={beam.x2}
                        y2={beam.y2}
                        stroke="#08050e"
                        strokeWidth={12}
                        strokeLinecap="round"
                      />
                      {/* Crisp electric-cyan-to-gold core (~2.5px screen) */}
                      <line
                        x1={beam.x1}
                        y1={beam.y1}
                        x2={beam.x2}
                        y2={beam.y2}
                        stroke="url(#focusCyanGoldGrad)"
                        strokeWidth={5.5}
                        strokeLinecap="round"
                      />
                      {/* Directional energy dash flow (static under reducedMotion) */}
                      {!reducedMotion && (
                        <line
                          x1={beam.x1}
                          y1={beam.y1}
                          x2={beam.x2}
                          y2={beam.y2}
                          className="synergy-beam-flow"
                          stroke="#ffffff"
                          strokeWidth={3}
                          strokeDasharray="12 18"
                          strokeLinecap="round"
                        />
                      )}
                      {/* Enlarged glowing obsidian-rimmed end-nodes */}
                      <circle cx={beam.x1} cy={beam.y1} r={11} fill="#08050e" />
                      <circle cx={beam.x1} cy={beam.y1} r={8} fill="#38bdf8" />
                      <circle cx={beam.x1} cy={beam.y1} r={3.8} fill="#ffffff" />
                      <circle cx={beam.x2} cy={beam.y2} r={11} fill="#08050e" />
                      <circle cx={beam.x2} cy={beam.y2} r={8} fill="#38bdf8" />
                      <circle cx={beam.x2} cy={beam.y2} r={3.8} fill="#ffffff" />
                    </g>
                  );
                }

                // Resting filament (0.44 core opacity) or softly dimmed background beam (0.15 opacity)
                return (
                  <g
                    key={beam.key}
                    className="synergy-beam--resting"
                    opacity={beam.dimmed ? 0.15 : 1}
                  >
                    <line
                      x1={beam.x1}
                      y1={beam.y1}
                      x2={beam.x2}
                      y2={beam.y2}
                      stroke="#08050e"
                      strokeWidth={7.8}
                      strokeOpacity={0.78}
                      strokeLinecap="round"
                    />
                    <line
                      x1={beam.x1}
                      y1={beam.y1}
                      x2={beam.x2}
                      y2={beam.y2}
                      stroke="url(#restingFilamentGrad)"
                      strokeWidth={3.3}
                      strokeOpacity={0.44}
                      strokeLinecap="round"
                    />
                    <circle cx={beam.x1} cy={beam.y1} r={7.5} fill="#08050e" fillOpacity={0.85} />
                    <circle cx={beam.x1} cy={beam.y1} r={4.2} fill="#7dd3fc" fillOpacity={0.68} />
                    <circle cx={beam.x2} cy={beam.y2} r={7.5} fill="#08050e" fillOpacity={0.85} />
                    <circle cx={beam.x2} cy={beam.y2} r={4.2} fill="#7dd3fc" fillOpacity={0.68} />
                  </g>
                );
              })}

              {/* Dynamic Electric-Cyan Drag Preview Synergy Beams */}
              {previewBeams.map((beam) => (
                <g key={beam.key} className="synergy-beam--preview">
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="rgba(56, 189, 248, 0.42)"
                    strokeWidth={16}
                    strokeLinecap="round"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="#08050e"
                    strokeWidth={11}
                    strokeLinecap="round"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    className={!reducedMotion ? 'synergy-beam-flow' : undefined}
                    stroke="#e0f2fe"
                    strokeWidth={4.5}
                    strokeDasharray="12 10"
                    strokeLinecap="round"
                  />
                  <circle cx={beam.x1} cy={beam.y1} r={11.5} fill="#08050e" />
                  <circle cx={beam.x1} cy={beam.y1} r={8.5} fill="#38bdf8" />
                  <circle cx={beam.x1} cy={beam.y1} r={4} fill="#ffffff" />
                  <circle cx={beam.x2} cy={beam.y2} r={11.5} fill="#08050e" />
                  <circle cx={beam.x2} cy={beam.y2} r={8.5} fill="#38bdf8" />
                  <circle cx={beam.x2} cy={beam.y2} r={4} fill="#ffffff" />
                </g>
              ))}
            </svg>
          )}

          {/* Crisp >=12px Obsidian-Framed Midpoint Bonus Chips (shown only when <= 3 focused beams) */}
          {focusedMidpointChips.length > 0 && (
            <div className="grid-synergy-chips-layer" aria-hidden="true">
              {focusedMidpointChips.map((chip) => (
                <span
                  key={chip.key}
                  className="synergy-midpoint-chip"
                  style={{
                    left: `${chip.leftPct}%`,
                    top: `${chip.topPct}%`,
                  }}
                >
                  {chip.text}
                </span>
              ))}
            </div>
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
                          <span className="merge-fx-ring merge-fx-ring--inner-gold" />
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
                      <span className="merge-fx-tier">{MERGE_TIER_CALLOUTS[fx.rarity]}</span>
                      {fx.statDeltas.length > 0 && (
                        <span className="merge-fx-stats">{fx.statDeltas.join(' • ')}</span>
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
