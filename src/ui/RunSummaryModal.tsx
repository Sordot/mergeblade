import { BIOMES_BY_ID } from '../data/biomes';
import { useGameStore } from '../store/gameStore';

export function RunSummaryModal() {
  const showRunSummary = useGameStore((state) => state.showRunSummary);
  const status = useGameStore((state) => state.combat.status);
  const biomeId = useGameStore((state) => state.biomeId);
  const ascensionLevel = useGameStore((state) => state.ascensionLevel);
  const runStats = useGameStore((state) => state.runStats);
  const returnToTitle = useGameStore((state) => state.returnToTitle);
  const startBiomeRun = useGameStore((state) => state.startBiomeRun);

  if (!showRunSummary) return null;

  const isVictory = status === 'run_victory';
  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Run Summary"
    >
      <div className={`run-summary-card ${isVictory ? 'run-summary-card--victory' : ''}`}>
        <div className="run-summary-kicker">
          {biome.name.toUpperCase()}
          {ascensionLevel > 0 ? ` • ASCENSION ${ascensionLevel}` : ''}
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
        </div>

        <div className="run-summary-actions">
          <button
            type="button"
            className="wave-result-btn wave-result-btn--secondary"
            onClick={() => returnToTitle()}
          >
            Return to Road Select
          </button>
          <button
            type="button"
            className="wave-result-btn wave-result-btn--primary"
            onClick={() => startBiomeRun(biomeId, ascensionLevel)}
          >
            Play Again ↻
          </button>
        </div>
      </div>
    </div>
  );
}
