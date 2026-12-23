import type { BonusAffix, ItemInstance, Rotation } from '../engine';
import { useGameStore } from '../store/gameStore';

function formatAffixLabel(affix: BonusAffix): string {
  switch (affix.type) {
    case 'bonusDamage':
      return `+${affix.value} DMG`;
    case 'critChance':
      return `+${Math.round(affix.value * 1000) / 10}% CRIT`;
    case 'blockWindow':
      return `+${Math.round(affix.value * 1000)}ms BLK`;
  }
}

function formatStatChips(item: ItemInstance): string[] {
  const chips: string[] = [];
  if (item.stats.damage !== undefined) chips.push(`DMG ${item.stats.damage}`);
  if (item.stats.armor !== undefined) chips.push(`ARM ${item.stats.armor}`);
  if (item.stats.maxHp !== undefined) chips.push(`HP +${item.stats.maxHp}`);
  if (item.stats.critChance !== undefined) {
    chips.push(`CRIT ${Math.round(item.stats.critChance * 1000) / 10}%`);
  }
  if (item.stats.blockWindow !== undefined) {
    chips.push(`BLK +${Math.round(item.stats.blockWindow * 1000)}ms`);
  }
  if (item.stats.attackSpeed !== undefined) chips.push(`SPD ${item.stats.attackSpeed}x`);
  return chips;
}

export function ItemInspector() {
  const selectedItem = useGameStore((state) => state.selectedItem);
  const grid = useGameStore((state) => state.grid);
  const lootTray = useGameStore((state) => state.lootTray);
  const trayRotations = useGameStore((state) => state.trayRotations);
  const rotateSelectedItem = useGameStore((state) => state.rotateSelectedItem);
  const autoFitTrayItem = useGameStore((state) => state.autoFitTrayItem);
  const discardItem = useGameStore((state) => state.discardItem);

  let resolvedItem: ItemInstance | undefined;
  let currentRotation: Rotation = 0;

  if (selectedItem?.source === 'grid') {
    const placed = grid.items[selectedItem.instanceId];
    resolvedItem = placed;
    if (placed) currentRotation = placed.rotation;
  } else if (selectedItem?.source === 'tray') {
    resolvedItem = lootTray.find((entry) => entry.instanceId === selectedItem.instanceId);
    if (resolvedItem) {
      currentRotation = trayRotations[resolvedItem.instanceId] ?? 0;
    }
  }

  if (!selectedItem || !resolvedItem) {
    return (
      <section className="item-inspector" aria-label="Item inspector">
        <p className="inspector-hint">
          Tap any item to inspect or rotate • Drag to move or merge • Press R to rotate
        </p>
      </section>
    );
  }

  const statChips = formatStatChips(resolvedItem);

  return (
    <section className="item-inspector" aria-label="Selected item details">
      <div className="inspector-top">
        <div className="inspector-title-wrap">
          <div className="inspector-name-row">
            <h3 className="inspector-name">{resolvedItem.name}</h3>
            <span className={`rarity-tag rarity--${resolvedItem.rarity}`}>
              {resolvedItem.rarity}
            </span>
          </div>
          <p className="inspector-subtitle">
            {resolvedItem.category} • {resolvedItem.archetype.replace('_', ' ')} • {currentRotation}°
          </p>
        </div>

        <div className="inspector-actions">
          <button
            type="button"
            className="inspector-btn inspector-btn--primary"
            onClick={() => rotateSelectedItem()}
          >
            Rotate 90°
          </button>

          {selectedItem.source === 'tray' && (
            <button
              type="button"
              className="inspector-btn inspector-btn--fit"
              onClick={() => autoFitTrayItem(resolvedItem.instanceId)}
            >
              Auto-Fit
            </button>
          )}

          <button
            type="button"
            className="inspector-btn inspector-btn--danger"
            onClick={() => discardItem(selectedItem.source, resolvedItem.instanceId)}
          >
            Discard
          </button>
        </div>
      </div>

      <div className="inspector-stats-row">
        {statChips.map((chip) => (
          <span key={chip} className="stat-chip">
            {chip}
          </span>
        ))}
        {resolvedItem.bonusAffixes.map((affix, idx) => (
          <span key={`${affix.type}_${idx}`} className="affix-chip">
            ✦ {formatAffixLabel(affix)}
          </span>
        ))}
      </div>
    </section>
  );
}
