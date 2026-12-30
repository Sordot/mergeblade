import { useEffect, useMemo, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { sfx } from '../audio/sfx';
import { BIOMES_BY_ID } from '../data/biomes';
import { HERO_CLASSES_BY_ID } from '../data/classes';
import {
  ENDLESS_START_WAVE,
  formatDailyShareText,
  getRarityIndex,
  rotateShapeByDegrees,
} from '../engine';
import { useGameStore } from '../store/gameStore';

function useRollingProgress(active: boolean, reducedMotion: boolean, durationMs: number = 550): number {
  const [progress, setProgress] = useState(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (!active) {
      setProgress(reducedMotion ? 1 : 0);
      return;
    }
    if (reducedMotion || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setProgress(1);
      return;
    }

    let rafId: number | null = null;
    const startTime = performance.now();
    setProgress(0);

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Ease-out cubic for snappy arcade stat roll-up
      const eased = 1 - Math.pow(1 - t, 3);
      setProgress(eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [active, reducedMotion, durationMs]);

  return progress;
}

export function RunSummaryModal() {
  const showRunSummary = useGameStore((state) => state.showRunSummary);
  const status = useGameStore((state) => state.combat.status);
  const biomeId = useGameStore((state) => state.biomeId);
  const selectedClassId = useGameStore((state) => state.selectedClassId);
  const ascensionLevel = useGameStore((state) => state.ascensionLevel);
  const isDailyRun = useGameStore((state) => state.isDailyRun);
  const isEndlessMode = useGameStore((state) => state.isEndlessMode);
  const dailyConfig = useGameStore((state) => state.dailyConfig);
  const highestEndlessWave = useGameStore((state) => state.meta.lifetimeStats.highestEndlessWave);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const grid = useGameStore((state) => state.grid);
  const loadout = useGameStore((state) => state.loadout);
  const runStats = useGameStore((state) => state.runStats);
  const returnToTitle = useGameStore((state) => state.returnToTitle);
  const startBiomeRun = useGameStore((state) => state.startBiomeRun);
  const startDailyRun = useGameStore((state) => state.startDailyRun);
  const enterEndlessMode = useGameStore((state) => state.enterEndlessMode);
  const setToastMessage = useGameStore((state) => state.setToastMessage);

  const rollProgress = useRollingProgress(showRunSummary, reducedMotion, 550);
  const roll = (val: number) => Math.round(val * rollProgress);

  const { synergizedIds, anchorByItem, topWeapon } = useMemo(() => {
    const synIds = new Set<string>();
    for (const link of loadout.activeSynergies) {
      synIds.add(link.sourceId);
      synIds.add(link.targetId);
    }

    const anchors: Record<string, string> = {};
    const items = Object.values(grid.items);
    for (const item of items) {
      const oriented = rotateShapeByDegrees(item.shape, item.rotation);
      if (oriented.length > 0) {
        const [dr, dc] = oriented[0];
        anchors[item.instanceId] = `${item.row + dr},${item.col + dc}`;
      }
    }

    const weapons = items
      .filter((i) => i.category === 'weapon')
      .sort((a, b) => {
        const rDiff = getRarityIndex(b.rarity) - getRarityIndex(a.rarity);
        if (rDiff !== 0) return rDiff;
        return (b.stats.damage ?? 0) - (a.stats.damage ?? 0);
      });

    return {
      synergizedIds: synIds,
      anchorByItem: anchors,
      topWeapon: weapons[0] ?? null,
    };
  }, [grid.items, loadout.activeSynergies]);

  if (!showRunSummary) return null;

  const isVictory = status === 'run_victory';
  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
  const heroClass = HERO_CLASSES_BY_ID[selectedClassId] ?? HERO_CLASSES_BY_ID.vanguard;

  const topRarities = Object.values(grid.items)
    .sort((a, b) => getRarityIndex(b.rarity) - getRarityIndex(a.rarity))
    .slice(0, 4)
    .map((item) => item.rarity);

  const dailyShareText =
    isDailyRun && dailyConfig
      ? formatDailyShareText(runStats, dailyConfig, biome.name, isVictory, topRarities)
      : null;

  const handleCopyDaily = async () => {
    if (!dailyShareText) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(dailyShareText);
        setToastMessage('Copied!');
      } else {
        setToastMessage('Daily result ready to copy.');
      }
    } catch {
      setToastMessage('Could not access clipboard.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Run Summary"
    >
      <div className={`run-summary-card ${isVictory ? 'run-summary-card--victory' : ''}`}>
        <div className={`run-summary-crest ${isVictory ? 'run-summary-crest--victory' : ''}`}>
          <span className="run-summary-emblem" aria-hidden="true">
            {isVictory ? '👑' : '⚔️'}
          </span>
          <div className="run-summary-kicker">
            {heroClass.name.toUpperCase()} •{' '}
            {isDailyRun && dailyConfig
              ? `DAILY ROAD ${dailyConfig.dateKey} • ${dailyConfig.mutator.name.toUpperCase()}`
              : `${biome.name.toUpperCase()}${ascensionLevel > 0 ? ` • ASCENSION ${ascensionLevel}` : ''}`}
          </div>
          <h2 className="run-summary-title">
            {isVictory ? 'Road Conquered!' : 'Run Complete'}
          </h2>
          <p className="run-summary-sub">
            {isVictory
              ? 'You vanquished the Road Boss and claimed an Ascension Key!'
              : 'Your progress has been recorded to your lifetime profile.'}
          </p>
        </div>

        <div className="obsidian-divider" aria-hidden="true" />

        <div className="run-summary-grid">
          <div className="summary-stat-box">
            <span className="summary-stat-label">Waves Cleared</span>
            <span className="summary-stat-val">{roll(runStats.wavesCleared)}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Enemies Defeated</span>
            <span className="summary-stat-val">{roll(runStats.enemiesDefeated)}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Perfect Defends</span>
            <span className="summary-stat-val">
              {roll(runStats.perfectParries + runStats.perfectDodges)}
            </span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Legendaries Forged</span>
            <span className="summary-stat-val">{roll(runStats.legendariesForged)}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Highest Rarity</span>
            <span className={`summary-stat-val summary-rarity--${runStats.highestRarity}`}>
              {runStats.highestRarity.toUpperCase()}
            </span>
          </div>
          <div className="summary-stat-box summary-stat-box--accent">
            <span className="summary-stat-label">Ascension Keys Earned</span>
            <span className="summary-stat-val">🗝 +{roll(runStats.ascensionKeysEarned)}</span>
          </div>
          {highestEndlessWave >= ENDLESS_START_WAVE && (
            <div className="summary-stat-box summary-stat-box--accent">
              <span className="summary-stat-label">Best Endless Wave</span>
              <span className="summary-stat-val">∞ Wave {highestEndlessWave}</span>
            </div>
          )}
        </div>

        {dailyShareText && (
          <pre className="daily-share-preview" aria-label="Daily share result preview">
            {dailyShareText}
          </pre>
        )}

        {/* Final 7x7 Build Snapshot Mini-Map (Obsidian & Gold Framed) */}
        <section className="summary-build-snapshot" aria-label="Final 7x7 build snapshot">
          <div className="summary-minimap-grid" role="img" aria-label="Final 7 by 7 backpack layout">
            {grid.cells.map((rowCells, row) =>
              rowCells.map((occId, col) => {
                const key = `${row},${col}`;
                const item = occId ? grid.items[occId] : undefined;
                const isAnchor = item ? anchorByItem[item.instanceId] === key : false;
                const hasSyn = occId !== null && synergizedIds.has(occId);
                const iconUrl =
                  item && isAnchor ? spriteAtlas.getItemIconUrl(item.archetype) : null;

                return (
                  <div
                    key={key}
                    className={[
                      'summary-minimap-cell',
                      item ? `summary-minimap-cell--filled rarity--${item.rarity}` : '',
                      hasSyn ? 'summary-minimap-cell--synergy' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    title={item ? `${item.rarity.toUpperCase()} ${item.name}` : undefined}
                  >
                    {iconUrl && (
                      <img src={iconUrl} alt="" className="summary-minimap-icon" draggable={false} />
                    )}
                  </div>
                );
              }),
            )}
          </div>

          <div className="summary-build-details">
            <h3 className="summary-build-heading">Final Build Snapshot</h3>
            <div className="summary-build-callout">
              <span className="summary-build-kicker">Top Weapon</span>
              <span
                className={`summary-build-val ${
                  topWeapon ? `summary-rarity--${topWeapon.rarity}` : ''
                }`}
              >
                {topWeapon ? `${topWeapon.name} (${topWeapon.rarity.toUpperCase()})` : 'Unarmed'}
              </span>
            </div>
            <div className="summary-build-pills">
              <span className="hud-stat-pill">ATK {loadout.totalAttackDamage}</span>
              <span className="hud-stat-pill">HP {loadout.maxHp}</span>
              <span className="hud-stat-pill">CRIT {Math.round(loadout.critChance * 100)}%</span>
              <span className="hud-stat-pill">ARM {loadout.totalArmor}</span>
              <span className="hud-stat-pill">SYN {loadout.activeSynergies.length}</span>
            </div>
            {loadout.activeSetBonuses.length > 0 && (
              <div className="summary-build-sets">
                {loadout.activeSetBonuses.map((bonus) => (
                  <span key={bonus.id} className="set-bonus-pill">
                    ★ {bonus.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="run-summary-actions">
          {dailyShareText && (
            <button
              type="button"
              className="wave-result-btn wave-result-btn--accent"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                void handleCopyDaily();
              }}
            >
              📋 Copy Result
            </button>
          )}
          {isVictory && !isEndlessMode && !isDailyRun && (
            <button
              type="button"
              className="wave-result-btn wave-result-btn--accent"
              onClick={() => {
                sfx.playUiSlabClick('primary');
                enterEndlessMode();
              }}
            >
              ∞ Enter Endless Road (Wave {ENDLESS_START_WAVE}+) ▸
            </button>
          )}
          <button
            type="button"
            className="wave-result-btn wave-result-btn--secondary"
            onClick={() => {
              sfx.playUiSlabClick('secondary');
              returnToTitle();
            }}
          >
            {isVictory ? 'Claim Victory & Return' : 'Return to Road Select'}
          </button>
          <button
            type="button"
            className="wave-result-btn wave-result-btn--primary"
            onClick={() => {
              sfx.playUiSlabClick('primary');
              if (isDailyRun && dailyConfig) {
                startDailyRun(dailyConfig.dateKey, selectedClassId);
              } else {
                startBiomeRun(biomeId, ascensionLevel, selectedClassId);
              }
            }}
          >
            Play Again ↻
          </button>
        </div>
      </div>
    </div>
  );
}
