import { memo } from 'react';
import {
  REROLL_AFFIX_BASE_COST,
  canMergeItems,
  getAscensionModifiers,
  getCampBonuses,
  getDiscountedForgeCost,
  getItemSynergyInfo,
  getSalvageValue,
  getWeaponTempoProfile,
  isEpicOrHigher,
  type BonusAffix,
  type ItemInstance,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { formatConciseSynergyRule } from './backpackVisualHelpers';

export function formatAffixLabel(affix: BonusAffix): string {
  switch (affix.type) {
    case 'bonusDamage':
      return `+${affix.value} DMG`;
    case 'critChance':
      return `+${Math.round(affix.value * 1000) / 10}% CRIT`;
    case 'blockWindow':
    case 'dodgeWindow':
      return `+${Math.round(affix.value * 1000)}ms DEF`;
    case 'burnChance':
      return `+${Math.round(affix.value * 100)}% BURN`;
    case 'chillChance':
      return `+${Math.round(affix.value * 100)}% CHILL`;
    case 'bleedChance':
      return `+${Math.round(affix.value * 100)}% BLEED`;
    case 'shockChance':
      return `+${Math.round(affix.value * 100)}% SHOCK`;
  }
}

export function formatStatChips(item: ItemInstance): string[] {
  const chips: string[] = [];
  if (item.stats.damage !== undefined) chips.push(`DMG ${item.stats.damage}`);
  if (item.category === 'weapon') {
    const tempo = getWeaponTempoProfile(item);
    chips.push(`${tempo.attackCooldownSec.toFixed(2)}s • ${tempo.speedLabel}`);
    if (item.stats.damage !== undefined) {
      const dps = Math.round((item.stats.damage / tempo.attackCooldownSec) * 10) / 10;
      chips.push(`${dps} DPS`);
    }
    if (tempo.staggerSec > 0) {
      chips.push(
        `+${tempo.staggerSec.toFixed(2)}s Stagger (Boss +${(tempo.staggerSec * 0.5).toFixed(2)}s)`,
      );
    }
    if (tempo.chargeGainMultiplier > 1) {
      chips.push(`+${Math.round((tempo.chargeGainMultiplier - 1) * 100)}% Charge`);
    }
  }
  if (item.stats.armor !== undefined) chips.push(`ARM ${item.stats.armor}`);
  if (item.stats.maxHp !== undefined) chips.push(`HP +${item.stats.maxHp}`);
  if (item.stats.critChance !== undefined) {
    chips.push(`CRIT ${Math.round(item.stats.critChance * 1000) / 10}%`);
  }
  const defendWindowMs = Math.round(
    ((item.stats.blockWindow ?? 0) + (item.stats.dodgeWindow ?? 0)) * 1000,
  );
  if (defendWindowMs > 0) {
    chips.push(`DEF +${defendWindowMs}ms`);
  }
  if (item.stats.attackSpeed !== undefined) chips.push(`SPD ${item.stats.attackSpeed}x`);
  return chips;
}

export const ItemInspector = memo(function ItemInspector() {
  const selectedItem = useGameStore((state) => state.selectedItem);
  const grid = useGameStore((state) => state.grid);
  const loadout = useGameStore((state) => state.loadout);
  const scrap = useGameStore((state) => state.scrap);
  const meta = useGameStore((state) => state.meta);
  const ascensionLevel = useGameStore((state) => state.ascensionLevel);
  const lootTray = useGameStore((state) => state.lootTray);
  const rotateSelectedItem = useGameStore((state) => state.rotateSelectedItem);
  const autoFitTrayItem = useGameStore((state) => state.autoFitTrayItem);
  const salvageItem = useGameStore((state) => state.salvageItem);
  const rerollGridItemAffix = useGameStore((state) => state.rerollGridItemAffix);

  let resolvedItem: ItemInstance | undefined;

  if (selectedItem?.source === 'grid') {
    resolvedItem = grid.items[selectedItem.instanceId];
  } else if (selectedItem?.source === 'tray') {
    resolvedItem = lootTray.find((entry) => entry.instanceId === selectedItem.instanceId);
  }

  if (!selectedItem || !resolvedItem) {
    return (
      <section className="item-inspector" aria-label="Item inspector">
        <p className="inspector-hint">
          Hover or tap any piece to inspect stats & ⚡ Synergies • Drag to place, swap, or merge •
          Press R to rotate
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
  const synergyInfo = getItemSynergyInfo(
    resolvedItem,
    selectedItem.source === 'grid' ? grid : undefined,
    loadout,
  );
  const hasActiveSynergy = synergyInfo.activeConnections.length > 0;
  const hasMergeTwinOnGrid = Object.values(grid.items).some(
    (placed) =>
      placed.instanceId !== resolvedItem.instanceId && canMergeItems(resolvedItem, placed),
  );

  return (
    <section className="item-inspector" aria-label="Selected item details">
      <div className="inspector-top">
        <div className="inspector-title-wrap">
          <div className="inspector-name-row">
            <h3 className="inspector-name">{resolvedItem.name}</h3>
            <span className={`rarity-tag rarity--${resolvedItem.rarity}`}>
              {resolvedItem.rarity}
            </span>
            {hasMergeTwinOnGrid && (
              <span className="inspector-merge-pill" title="Identical twin on grid — drop to upgrade!">
                ✦ MERGE
              </span>
            )}
          </div>
        </div>

        <div className="inspector-actions">
          <button
            type="button"
            className="inspector-btn inspector-btn--primary"
            onClick={() => rotateSelectedItem()}
          >
            Rotate
          </button>

          {selectedItem.source === 'tray' && (
            <button
              type="button"
              className="inspector-btn inspector-btn--fit"
              onClick={() => autoFitTrayItem(resolvedItem.instanceId)}
            >
              Fit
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

      {/* Dedicated Bidirectional ⚡ Electric-Cyan Synergy Block */}
      <div
        className={`synergy-callout-box ${
          hasActiveSynergy ? 'synergy-callout-box--active' : 'synergy-callout-box--inactive'
        }`}
        aria-label="Synergy details"
      >
        <div className="synergy-callout-head">
          <span className="synergy-callout-title">
            ⚡ SYNERGY{hasActiveSynergy ? ` • ${synergyInfo.activeConnections.length} ACTIVE` : ''}
          </span>
          <span className="synergy-rule-badge">{synergyInfo.ruleBadge}</span>
        </div>

        {hasActiveSynergy ? (
          <div className="synergy-links-list">
            {synergyInfo.activeConnections.map((conn, idx) => (
              <span key={`${conn.partnerId}_${idx}`} className="synergy-chip">
                {conn.direction === 'grants'
                  ? `⚡ ↔ ${conn.partnerName}: ${conn.label}`
                  : `⚡ ${conn.partnerName}: ${conn.label}`}
              </span>
            ))}
          </div>
        ) : (
          <p className="synergy-callout-desc">⚡ {formatConciseSynergyRule(resolvedItem)}</p>
        )}
      </div>
    </section>
  );
});
