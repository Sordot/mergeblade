import {
  REROLL_AFFIX_BASE_COST,
  getAscensionModifiers,
  getCampBonuses,
  getDiscountedForgeCost,
  getSalvageValue,
  isEpicOrHigher,
  type BonusAffix,
  type ItemInstance,
  type Rotation,
} from '../engine';
import { useGameStore } from '../store/gameStore';

function formatAffixLabel(affix: BonusAffix): string {
  switch (affix.type) {
    case 'bonusDamage':
      return `+${affix.value} DMG`;
    case 'critChance':
      return `+${Math.round(affix.value * 1000) / 10}% CRIT`;
    case 'blockWindow':
      return `+${Math.round(affix.value * 1000)}ms BLK`;
    case 'dodgeWindow':
      return `+${Math.round(affix.value * 1000)}ms DDG`;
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
  if (item.stats.dodgeWindow !== undefined) {
    chips.push(`DDG +${Math.round(item.stats.dodgeWindow * 1000)}ms`);
  }
  if (item.stats.attackSpeed !== undefined) chips.push(`SPD ${item.stats.attackSpeed}x`);
  return chips;
}

function getRelicSynergyHint(archetype: string): string | null {
  switch (archetype) {
    case 'flame_relic':
      return 'Synergy: Adjacent Weapon grants +10% Weapon DMG (1x1 diminishes past 2 copies).';
    case 'frost_relic':
      return 'Synergy: Each adjacent Weapon or Armor adds +0.15x Punish DMG (max +0.60x).';
    case 'storm_relic':
      return 'Synergy: Each adjacent Weapon grants +6% Crit Chance.';
    case 'bastion_relic':
      return 'Synergy: Each adjacent Armor grants +15% Armor & Max HP.';
    case 'blood_relic':
      return 'Synergy: Adjacent Weapon +12% Weapon DMG • Adjacent Armor +15% Armor & HP.';
    default:
      return null;
  }
}

export function ItemInspector() {
  const selectedItem = useGameStore((state) => state.selectedItem);
  const grid = useGameStore((state) => state.grid);
  const scrap = useGameStore((state) => state.scrap);
  const meta = useGameStore((state) => state.meta);
  const ascensionLevel = useGameStore((state) => state.ascensionLevel);
  const activeSynergies = useGameStore((state) => state.loadout.activeSynergies);
  const lootTray = useGameStore((state) => state.lootTray);
  const trayRotations = useGameStore((state) => state.trayRotations);
  const rotateSelectedItem = useGameStore((state) => state.rotateSelectedItem);
  const autoFitTrayItem = useGameStore((state) => state.autoFitTrayItem);
  const salvageItem = useGameStore((state) => state.salvageItem);
  const rerollGridItemAffix = useGameStore((state) => state.rerollGridItemAffix);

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
  const campBonuses = getCampBonuses(meta);
  const ascMods = getAscensionModifiers(ascensionLevel);
  const salvageGain = Math.round(getSalvageValue(resolvedItem) * ascMods.scrapRewardMultiplier);
  const rerollCost = getDiscountedForgeCost(REROLL_AFFIX_BASE_COST, campBonuses.forgeDiscountRatio);
  const canRerollAffix =
    selectedItem.source === 'grid' && isEpicOrHigher(resolvedItem.rarity);
  const itemSynergies =
    selectedItem.source === 'grid'
      ? activeSynergies.filter(
          (link) =>
            link.sourceId === resolvedItem!.instanceId || link.targetId === resolvedItem!.instanceId,
        )
      : [];
  const relicHint =
    resolvedItem.category === 'relic' ? getRelicSynergyHint(resolvedItem.archetype) : null;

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

          {canRerollAffix && (
            <button
              type="button"
              className="inspector-btn inspector-btn--forge"
              disabled={scrap < rerollCost}
              onClick={() => rerollGridItemAffix(resolvedItem.instanceId)}
            >
              Reroll ⚙{rerollCost}
            </button>
          )}

          <button
            type="button"
            className="inspector-btn inspector-btn--danger"
            onClick={() => salvageItem(selectedItem.source, resolvedItem.instanceId)}
          >
            Salvage +{salvageGain}⚙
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

      {itemSynergies.length > 0 && (
        <div className="inspector-synergies" aria-label="Active Synergies">
          <span className="inspector-synergies-label">Active Synergies:</span>
          {itemSynergies.map((link, idx) => {
            const partnerId =
              link.sourceId === resolvedItem.instanceId ? link.targetId : link.sourceId;
            const partnerName = grid.items[partnerId]?.name ?? 'Neighbor';
            return (
              <span key={`${link.sourceId}_${link.targetId}_${idx}`} className="synergy-chip">
                ⚡ {link.label} ↔ {partnerName}
              </span>
            );
          })}
        </div>
      )}

      {relicHint && itemSynergies.length === 0 && (
        <p className="inspector-synergy-hint">{relicHint}</p>
      )}
    </section>
  );
}
