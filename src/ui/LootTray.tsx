import { memo, useEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  canMergeItems,
  getShapeDimensions,
  rotateShapeByDegrees,
  type ItemInstance,
  type Rotation,
} from '../engine';
import { MAX_LOOT_TRAY_SIZE, useGameStore } from '../store/gameStore';
import { getArchetypeShortCode, type DragSession, type HoveredItemInfo } from './BackpackDrawer';

interface LootTrayProps {
  dragSession: DragSession | null;
  hoveredItem?: HoveredItemInfo | null;
  onStartTrayDrag: (
    event: ReactPointerEvent<HTMLElement>,
    item: ItemInstance,
    rotation: Rotation,
  ) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onHoverItem?: (info: HoveredItemInfo | null) => void;
}

export const MiniPolyomino = memo(function MiniPolyomino({
  item,
  rotation,
  cellPx = 6.5,
}: {
  item: ItemInstance;
  rotation: Rotation;
  cellPx?: number;
}) {
  const oriented = rotateShapeByDegrees(item.shape, rotation);
  const { rows, cols } = getShapeDimensions(oriented);
  const occupied = new Set(oriented.map(([r, c]) => `${r},${c}`));

  const cells: boolean[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push(occupied.has(`${r},${c}`));
    }
  }

  return (
    <div
      className="mini-shape-grid"
      style={{
        gridTemplateColumns: `repeat(${cols}, ${cellPx}px)`,
        gridTemplateRows: `repeat(${rows}, ${cellPx}px)`,
      }}
      aria-hidden="true"
    >
      {cells.map((filled, idx) => (
        <span
          key={idx}
          className={`mini-shape-cell ${filled ? '' : 'mini-shape-cell--empty'}`}
          style={{ width: `${cellPx}px`, height: `${cellPx}px` }}
        />
      ))}
    </div>
  );
});

export const LootTray = memo(function LootTray({
  dragSession,
  hoveredItem,
  onStartTrayDrag,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onHoverItem,
}: LootTrayProps) {
  const grid = useGameStore((state) => state.grid);
  const lootTray = useGameStore((state) => state.lootTray);
  const trayRotations = useGameStore((state) => state.trayRotations);
  const selectedItem = useGameStore((state) => state.selectedItem);
  const lastRotatedEffect = useGameStore((state) => state.lastRotatedEffect);
  const lastInvalidShake = useGameStore((state) => state.lastInvalidShake);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);

  const [spinningTrayId, setSpinningTrayId] = useState<string | null>(null);
  const [shakingTrayId, setShakingTrayId] = useState<string | null>(null);

  useEffect(() => {
    if (!lastRotatedEffect || lastRotatedEffect.source !== 'tray' || reducedMotion) return;
    setSpinningTrayId(null);
    const raf = window.requestAnimationFrame(() => {
      setSpinningTrayId(lastRotatedEffect.instanceId);
    });
    const timer = window.setTimeout(() => setSpinningTrayId(null), 130);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [lastRotatedEffect, reducedMotion]);

  useEffect(() => {
    if (!lastInvalidShake || lastInvalidShake.source !== 'tray' || reducedMotion) return;
    setShakingTrayId(null);
    const raf = window.requestAnimationFrame(() => {
      setShakingTrayId(lastInvalidShake.instanceId);
    });
    const timer = window.setTimeout(() => setShakingTrayId(null), 200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [lastInvalidShake, reducedMotion]);

  const focusedItem = useMemo(() => {
    if (dragSession?.isDragging) return dragSession.item;
    if (hoveredItem) return hoveredItem.item;
    if (selectedItem?.source === 'grid') return grid.items[selectedItem.instanceId] ?? null;
    if (selectedItem?.source === 'tray') {
      return lootTray.find((i) => i.instanceId === selectedItem.instanceId) ?? null;
    }
    return null;
  }, [dragSession, hoveredItem, selectedItem, grid.items, lootTray]);

  const draggingTrayId =
    dragSession?.isDragging && dragSession.source === 'tray'
      ? dragSession.item.instanceId
      : null;

  const totalSlots = Math.max(6, Math.min(MAX_LOOT_TRAY_SIZE, Math.max(lootTray.length + 1, 6)));

  return (
    <section className="loot-tray" aria-label="Loot holding tray">
      <div className="loot-tray-header">
        <span>Loot Tray (Drag onto Grid)</span>
        <span>
          {lootTray.length}/{MAX_LOOT_TRAY_SIZE}
        </span>
      </div>

      <div className="loot-tray-slots">
        {Array.from({ length: totalSlots }, (_, slotIndex) => {
          const item = lootTray[slotIndex];
          if (!item) {
            return <div key={`empty_${slotIndex}`} className="tray-slot" aria-hidden="true" />;
          }

          const rotation = trayRotations[item.instanceId] ?? 0;
          const isSelected =
            selectedItem?.source === 'tray' && selectedItem.instanceId === item.instanceId;
          const isDragSource = draggingTrayId === item.instanceId;
          const isMergeTwin =
            focusedItem !== null &&
            focusedItem.instanceId !== item.instanceId &&
            canMergeItems(focusedItem, item);
          const isSpinning90 = !reducedMotion && spinningTrayId === item.instanceId;
          const isInvalidShaking = !reducedMotion && shakingTrayId === item.instanceId;

          return (
            <div key={item.instanceId} className="tray-slot">
              <div
                className={[
                  'tray-item-card',
                  `rarity--${item.rarity}`,
                  isSelected ? 'tray-item-card--selected' : '',
                  isDragSource ? 'tray-item-card--dragging-source' : '',
                  isMergeTwin ? 'tray-item-card--merge-twin' : '',
                  isSpinning90 ? 'tray-item-card--spin-90' : '',
                  isInvalidShaking ? 'tray-item-card--invalid-shake' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onPointerDown={(event) => onStartTrayDrag(event, item, rotation)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse' && onHoverItem) {
                    const rect = event.currentTarget.getBoundingClientRect();
                    onHoverItem({
                      source: 'tray',
                      item,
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
                onPointerLeave={() => onHoverItem?.(null)}
                aria-label={`${item.rarity} ${item.name} in loot tray`}
              >
                {isMergeTwin && (
                  <span className="tray-merge-twin-pip" aria-label="Mergeable twin">
                    ✦
                  </span>
                )}
                <div className="tray-item-visual">
                  {spriteAtlas.getItemIconUrl(item.archetype) && (
                    <img
                      src={spriteAtlas.getItemIconUrl(item.archetype)!}
                      alt=""
                      className="tray-item-icon"
                      draggable={false}
                    />
                  )}
                  <MiniPolyomino item={item} rotation={rotation} />
                </div>
                <span className="tray-item-label">{getArchetypeShortCode(item.archetype)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
