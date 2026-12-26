import type { PointerEvent as ReactPointerEvent } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  getShapeDimensions,
  rotateShapeByDegrees,
  type ItemInstance,
  type Rotation,
} from '../engine';
import { MAX_LOOT_TRAY_SIZE, useGameStore } from '../store/gameStore';
import { getArchetypeShortCode, type DragSession, type HoveredItemInfo } from './BackpackDrawer';

interface LootTrayProps {
  dragSession: DragSession | null;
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

function MiniPolyomino({ item, rotation }: { item: ItemInstance; rotation: Rotation }) {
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
        gridTemplateColumns: `repeat(${cols}, 6.5px)`,
        gridTemplateRows: `repeat(${rows}, 6.5px)`,
      }}
      aria-hidden="true"
    >
      {cells.map((filled, idx) => (
        <span
          key={idx}
          className={`mini-shape-cell ${filled ? '' : 'mini-shape-cell--empty'}`}
        />
      ))}
    </div>
  );
}

export function LootTray({
  dragSession,
  onStartTrayDrag,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onHoverItem,
}: LootTrayProps) {
  const lootTray = useGameStore((state) => state.lootTray);
  const trayRotations = useGameStore((state) => state.trayRotations);
  const selectedItem = useGameStore((state) => state.selectedItem);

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

          return (
            <div key={item.instanceId} className="tray-slot">
              <div
                className={[
                  'tray-item-card',
                  `rarity--${item.rarity}`,
                  isSelected ? 'tray-item-card--selected' : '',
                  isDragSource ? 'tray-item-card--dragging-source' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onPointerDown={(event) => onStartTrayDrag(event, item, rotation)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse' && onHoverItem) {
                    onHoverItem({
                      source: 'tray',
                      item,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }
                }}
                onPointerLeave={() => onHoverItem?.(null)}
                aria-label={`${item.rarity} ${item.name} in loot tray`}
              >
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
}
