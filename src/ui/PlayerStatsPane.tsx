import { memo, useMemo, useState } from 'react';
import { sfx } from '../audio/sfx';
import type { LoadoutStatDelta, PlayerCombatStats, SetBonusInfo } from '../engine';
import { useGameStore } from '../store/gameStore';

export type StatTileId = 'ATK' | 'HP' | 'ARM' | 'CRIT' | 'PUN' | 'SYN';

export interface PlayerStatTileModel {
  readonly id: StatTileId;
  readonly label: StatTileId;
  readonly value: string;
  readonly deltaText: string | null;
  readonly deltaDirection: 'up' | 'down' | null;
  readonly cyanAccent: boolean;
}

function formatPunishMultiplier(mult: number): string {
  return `${mult.toFixed(2).replace(/0$/, '')}×`;
}

/**
 * Pure formatter converting live `PlayerCombatStats` and optional cell-quantized
 * drag `LoadoutStatDelta` into the 6 canonical `PlayerStatsPane` tiles.
 */
export function buildPlayerStatTiles(
  loadout: PlayerCombatStats,
  statDeltas: LoadoutStatDelta | null = null,
): PlayerStatTileModel[] {
  const atkDelta = statDeltas ? statDeltas.attackDamage : 0;
  const hpDelta = statDeltas ? statDeltas.maxHp : 0;
  const armDelta = statDeltas ? statDeltas.totalArmor : 0;

  const baseCritPct = Math.round(loadout.critChance * 100);
  const afterCritPct = statDeltas ? Math.round(statDeltas.after.critChance * 100) : baseCritPct;
  const critDeltaPct = afterCritPct - baseCritPct;

  const punDiff = statDeltas
    ? Math.round((statDeltas.after.punishDamageMultiplier - loadout.punishDamageMultiplier) * 100) /
      100
    : 0;
  const hasPunDelta = Math.abs(punDiff) >= 0.01;

  const synCount = loadout.activeSynergies.length;
  const synDelta = statDeltas ? statDeltas.synergyCount : 0;

  return [
    {
      id: 'ATK',
      label: 'ATK',
      value: `${loadout.totalAttackDamage}`,
      deltaText: atkDelta !== 0 ? (atkDelta > 0 ? `+${atkDelta}` : `${atkDelta}`) : null,
      deltaDirection: atkDelta > 0 ? 'up' : atkDelta < 0 ? 'down' : null,
      cyanAccent: false,
    },
    {
      id: 'HP',
      label: 'HP',
      value: `${loadout.maxHp}`,
      deltaText: hpDelta !== 0 ? (hpDelta > 0 ? `+${hpDelta}` : `${hpDelta}`) : null,
      deltaDirection: hpDelta > 0 ? 'up' : hpDelta < 0 ? 'down' : null,
      cyanAccent: false,
    },
    {
      id: 'ARM',
      label: 'ARM',
      value: `${loadout.totalArmor}`,
      deltaText: armDelta !== 0 ? (armDelta > 0 ? `+${armDelta}` : `${armDelta}`) : null,
      deltaDirection: armDelta > 0 ? 'up' : armDelta < 0 ? 'down' : null,
      cyanAccent: false,
    },
    {
      id: 'CRIT',
      label: 'CRIT',
      value: `${baseCritPct}%`,
      deltaText:
        critDeltaPct !== 0 ? (critDeltaPct > 0 ? `+${critDeltaPct}%` : `${critDeltaPct}%`) : null,
      deltaDirection: critDeltaPct > 0 ? 'up' : critDeltaPct < 0 ? 'down' : null,
      cyanAccent: false,
    },
    {
      id: 'PUN',
      label: 'PUN',
      value: formatPunishMultiplier(loadout.punishDamageMultiplier),
      deltaText: hasPunDelta
        ? `${punDiff > 0 ? '+' : ''}${punDiff.toFixed(2).replace(/0$/, '')}×`
        : null,
      deltaDirection: hasPunDelta ? (punDiff > 0 ? 'up' : 'down') : null,
      cyanAccent: false,
    },
    {
      id: 'SYN',
      label: 'SYN',
      value: `${synCount}`,
      deltaText: synDelta !== 0 ? (synDelta > 0 ? `+${synDelta}` : `${synDelta}`) : null,
      deltaDirection: synDelta > 0 ? 'up' : synDelta < 0 ? 'down' : null,
      cyanAccent: synCount > 0 || (statDeltas !== null && statDeltas.after.activeSynergies.length > 0),
    },
  ];
}

export function formatSetBonusTag(bonus: Pick<SetBonusInfo, 'family' | 'count'>): string {
  const count = Math.min(2, Math.max(2, bonus.count));
  return `★ ${bonus.family.toUpperCase()} ${count}/2`;
}

export interface PlayerStatsPaneProps {
  variant?: 'desktop' | 'popover' | 'drawer-inline';
  defaultCollapsed?: boolean;
  statDeltas?: LoadoutStatDelta | null;
  onClose?: () => void;
}

export const PlayerStatsPane = memo(function PlayerStatsPane({
  variant = 'desktop',
  defaultCollapsed = false,
  statDeltas,
  onClose,
}: PlayerStatsPaneProps) {
  const loadout = useGameStore((state) => state.loadout);
  const storePreviewDelta = useGameStore((state) => state.previewLoadoutDelta);
  const activeDeltas = statDeltas !== undefined ? statDeltas : storePreviewDelta;

  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  const tiles = useMemo(
    () => buildPlayerStatTiles(loadout, activeDeltas),
    [loadout, activeDeltas],
  );

  const hasAnyDelta = useMemo(
    () => tiles.some((tile) => tile.deltaDirection !== null),
    [tiles],
  );

  // Auto-reveal tiles while dragging an item with live stat deltas so feedback is always visible
  const isExpanded = variant === 'popover' || !collapsed || hasAnyDelta;
  const activeSets = activeDeltas ? activeDeltas.after.activeSetBonuses : loadout.activeSetBonuses;

  return (
    <aside
      className={[
        'player-stats-pane',
        `player-stats-pane--${variant}`,
        hasAnyDelta ? 'player-stats-pane--previewing' : '',
        !isExpanded ? 'player-stats-pane--collapsed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label="Player loadout stats"
    >
      <div className="player-stats-header">
        {variant === 'popover' ? (
          <>
            <span className="player-stats-title">STATS</span>
            {onClose && (
              <button
                type="button"
                className="player-stats-close-btn"
                onClick={() => {
                  sfx.playUiSlabClick('close');
                  onClose();
                }}
                aria-label="Close stats popover"
              >
                CLOSE
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="player-stats-toggle-btn"
            onClick={() => {
              sfx.playUiSlabClick('tab');
              setCollapsed((prev) => !prev);
            }}
            aria-expanded={isExpanded}
          >
            <span className="player-stats-title">
              {isExpanded ? 'STATS −' : 'STATS +'}
            </span>
            {!isExpanded && (
              <span className="player-stats-collapsed-summary">
                ATK {loadout.totalAttackDamage} • HP {loadout.maxHp}
                {loadout.activeSynergies.length > 0
                  ? ` • SYN ${loadout.activeSynergies.length}`
                  : ''}
              </span>
            )}
          </button>
        )}
      </div>

      {isExpanded && (
        <>
          <div className="player-stats-grid">
            {tiles.map((tile) => (
              <div
                key={tile.id}
                className={[
                  'player-stat-tile',
                  tile.cyanAccent ? 'player-stat-tile--syn-active' : '',
                  tile.deltaDirection === 'up' ? 'player-stat-tile--delta-up' : '',
                  tile.deltaDirection === 'down' ? 'player-stat-tile--delta-down' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="player-stat-label">{tile.label}</span>
                <div className="player-stat-val-row">
                  <span className="player-stat-val">{tile.value}</span>
                  {tile.deltaText && (
                    <span
                      className={`player-stat-delta ${
                        tile.deltaDirection === 'up'
                          ? 'player-stat-delta--up'
                          : 'player-stat-delta--down'
                      }`}
                    >
                      {tile.deltaText}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {activeSets.length > 0 && (
            <div className="player-stats-sets" aria-label="Active set bonuses">
              {activeSets.map((bonus) => (
                <span
                  key={bonus.id}
                  className="player-set-tag"
                  title={`${bonus.name}: ${bonus.description}`}
                >
                  {formatSetBonusTag(bonus)}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </aside>
  );
});
