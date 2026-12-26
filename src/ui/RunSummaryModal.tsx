import { BIOMES_BY_ID } from '../data/biomes';
import { formatDailyShareText, getRarityIndex } from '../engine';
import { useGameStore } from '../store/gameStore';

export function RunSummaryModal() {
  const showRunSummary = useGameStore((state) => state.showRunSummary);
  const status = useGameStore((state) => state.combat.status);
  const biomeId = useGameStore((state) => state.biomeId);
  const ascensionLevel = useGameStore((state) => state.ascensionLevel);
  const isDailyRun = useGameStore((state) => state.isDailyRun);
  const isEndlessMode = useGameStore((state) => state.isEndlessMode);
  const dailyConfig = useGameStore((state) => state.dailyConfig);
  const highestEndlessWave = useGameStore((state) => state.meta.lifetimeStats.highestEndlessWave);
  const grid = useGameStore((state) => state.grid);
  const runStats = useGameStore((state) => state.runStats);
  const returnToTitle = useGameStore((state) => state.returnToTitle);
  const startBiomeRun = useGameStore((state) => state.startBiomeRun);
  const startDailyRun = useGameStore((state) => state.startDailyRun);
  const enterEndlessMode = useGameStore((state) => state.enterEndlessMode);
  const setToastMessage = useGameStore((state) => state.setToastMessage);

  if (!showRunSummary) return null;

  const isVictory = status === 'run_victory';
  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;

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
        <div className="run-summary-kicker">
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

        <div className="run-summary-grid">
          <div className="summary-stat-box">
            <span className="summary-stat-label">Waves Cleared</span>
            <span className="summary-stat-val">{runStats.wavesCleared}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Enemies Defeated</span>
            <span className="summary-stat-val">{runStats.enemiesDefeated}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Perfect Parries</span>
            <span className="summary-stat-val">{runStats.perfectParries}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Perfect Dodges</span>
            <span className="summary-stat-val">{runStats.perfectDodges}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Guard Crushes</span>
            <span className="summary-stat-val">{runStats.guardCrushes}</span>
          </div>
          <div className="summary-stat-box">
            <span className="summary-stat-label">Highest Rarity</span>
            <span className={`summary-stat-val summary-rarity--${runStats.highestRarity}`}>
              {runStats.highestRarity.toUpperCase()}
            </span>
          </div>
          <div className="summary-stat-box summary-stat-box--accent">
            <span className="summary-stat-label">Ascension Keys Earned</span>
            <span className="summary-stat-val">🗝 +{runStats.ascensionKeysEarned}</span>
          </div>
          {highestEndlessWave >= 6 && (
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

        <div className="run-summary-actions">
          {dailyShareText && (
            <button
              type="button"
              className="wave-result-btn wave-result-btn--accent"
              onClick={() => void handleCopyDaily()}
            >
              📋 Copy Result
            </button>
          )}
          {isVictory && !isEndlessMode && !isDailyRun && (
            <button
              type="button"
              className="wave-result-btn wave-result-btn--accent"
              onClick={() => enterEndlessMode()}
            >
              ∞ Enter Endless Road (Wave 6+) ▸
            </button>
          )}
          <button
            type="button"
            className="wave-result-btn wave-result-btn--secondary"
            onClick={() => returnToTitle()}
          >
            {isVictory ? 'Claim Victory & Return' : 'Return to Road Select'}
          </button>
          <button
            type="button"
            className="wave-result-btn wave-result-btn--primary"
            onClick={() =>
              isDailyRun && dailyConfig
                ? startDailyRun(dailyConfig.dateKey)
                : startBiomeRun(biomeId, ascensionLevel)
            }
          >
            Play Again ↻
          </button>
        </div>
      </div>
    </div>
  );
}
