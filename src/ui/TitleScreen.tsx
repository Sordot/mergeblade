import { useMemo, useState } from 'react';
import { BIOMES, BIOMES_BY_ID } from '../data/biomes';
import {
  formatDateKey,
  getAscensionModifiers,
  getDailyChallengeConfig,
  getMaxUnlockedAscension,
  type BiomeId,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { AudioToggleButton } from './AudioToggleButton';
import { CampModal } from './CampModal';

export function TitleScreen() {
  const meta = useGameStore((state) => state.meta);
  const savedRun = useGameStore((state) => state.savedRun);
  const devModeEnabled = useGameStore((state) => state.devModeEnabled);
  const startBiomeRun = useGameStore((state) => state.startBiomeRun);
  const startDailyRun = useGameStore((state) => state.startDailyRun);
  const resumeSavedRun = useGameStore((state) => state.resumeSavedRun);
  const setDevMode = useGameStore((state) => state.setDevMode);
  const openSettings = useGameStore((state) => state.openSettings);

  const todayKey = useMemo(() => formatDateKey(), []);
  const dailyConfig = useMemo(() => getDailyChallengeConfig(todayKey), [todayKey]);
  const dailyBiome = BIOMES_BY_ID[dailyConfig.biomeId] ?? BIOMES[0];
  const dailyRecord = meta.dailyHistory?.[todayKey];

  const [selectedBiomeId, setSelectedBiomeId] = useState<BiomeId>('twilight_road');
  const [ascensionByBiome, setAscensionByBiome] = useState<Record<BiomeId, number>>({
    twilight_road: 0,
    ashen_wastes: 0,
    iron_citadel: 0,
  });
  const [campOpen, setCampOpen] = useState(false);

  const unlockedSet = new Set(meta.unlockedBiomeIds);
  const activeBiome = BIOMES_BY_ID[selectedBiomeId] ?? BIOMES[0];
  const maxAscForSelected = getMaxUnlockedAscension(meta, selectedBiomeId);
  const currentAscension = Math.min(maxAscForSelected, ascensionByBiome[selectedBiomeId] ?? 0);
  const ascMods = getAscensionModifiers(currentAscension);

  const adjustAscension = (biomeId: BiomeId, delta: number) => {
    const maxAsc = getMaxUnlockedAscension(meta, biomeId);
    setAscensionByBiome((prev) => ({
      ...prev,
      [biomeId]: Math.max(0, Math.min(maxAsc, (prev[biomeId] ?? 0) + delta)),
    }));
  };

  const savedBiome = savedRun ? BIOMES_BY_ID[savedRun.biomeId] ?? BIOMES[0] : null;

  return (
    <section className="title-screen" aria-label="Mergeblade Title and Road Select">
      <div className="title-screen-inner">
        <header className="title-top-bar">
          <div className="title-brand-wrap">
            <span className="title-emblem" aria-hidden="true">
              ⚔️
            </span>
            <div>
              <h1 className="title-logo">MERGEBLADE</h1>
              <p className="title-tagline">First-Person Road Combat • 7x7 Polyomino Backpack</p>
            </div>
          </div>

          <div className="title-top-controls">
            <AudioToggleButton />
            <button
              type="button"
              className="title-settings-btn"
              onClick={() => openSettings(true)}
              aria-label="Open Settings"
            >
              ⚙ Settings
            </button>
            <label className="dev-toggle-label">
              <input
                type="checkbox"
                checked={devModeEnabled}
                onChange={(e) => setDevMode(e.target.checked)}
              />
              <span>Dev Tools</span>
            </label>
          </div>
        </header>

        {savedRun && savedBiome && (
          <div className="resume-banner" role="region" aria-label="Saved run available">
            <div>
              <p className="resume-kicker">Saved Expedition Ready</p>
              <p className="resume-meta">
                {savedBiome.name}
                {savedRun.ascensionLevel > 0 ? ` • Ascension ${savedRun.ascensionLevel}` : ''} •
                Wave {savedRun.waveNumber} Cleared • ⚙ {savedRun.scrap} Scrap
              </p>
            </div>
            <button
              type="button"
              className="resume-run-btn"
              onClick={() => resumeSavedRun()}
            >
              Resume Run ▸
            </button>
          </div>
        )}

        <div className="daily-road-card" role="region" aria-label="Daily Road Challenge">
          <div className="daily-road-info">
            <div className="daily-road-top">
              <span className="daily-road-kicker">DAILY ROAD • {dailyConfig.dateKey}</span>
              <span className="daily-mutator-pill">⚡ {dailyConfig.mutator.name}</span>
              {dailyRecord && (
                <span
                  className={`daily-status-pill ${
                    dailyRecord.cleared ? 'daily-status-pill--cleared' : ''
                  }`}
                >
                  {dailyRecord.cleared ? '🏆 Cleared' : `Best W${dailyRecord.wavesCleared}/5`}
                </span>
              )}
            </div>
            <p className="daily-road-meta">
              <strong>{dailyBiome.name}</strong> (Ascension {dailyConfig.ascensionLevel}) —{' '}
              {dailyConfig.mutator.description}
            </p>
          </div>
          <button
            type="button"
            className="daily-play-btn"
            onClick={() => startDailyRun(todayKey)}
          >
            {dailyRecord?.cleared ? 'Replay Daily ↻' : 'Play Daily Road ▸'}
          </button>
        </div>

        <div className="road-selector-section">
          <div className="road-selector-header">
            <h2 className="road-section-title">Select Biome Road</h2>
            <div className="title-meta-pills">
              <span className="ascension-key-pill">
                🗝 {meta.ascensionKeys} Key{meta.ascensionKeys === 1 ? '' : 's'}
              </span>
              <span className="title-runs-pill">
                Clears: {meta.lifetimeStats.runsCompleted}
              </span>
              {meta.lifetimeStats.highestEndlessWave >= 6 && (
                <span className="title-runs-pill">
                  ∞ Best: W{meta.lifetimeStats.highestEndlessWave}
                </span>
              )}
            </div>
          </div>

          <div className="biome-cards-grid">
            {BIOMES.map((biome) => {
              const unlocked = unlockedSet.has(biome.id);
              const isSelected = selectedBiomeId === biome.id;
              const maxAsc = getMaxUnlockedAscension(meta, biome.id);
              const chosenAsc = Math.min(maxAsc, ascensionByBiome[biome.id] ?? 0);
              const highestCleared = meta.highestAscensionByBiome[biome.id] ?? -1;
              const unlockName = biome.unlockRequiresBiomeId
                ? BIOMES_BY_ID[biome.unlockRequiresBiomeId]?.name
                : null;

              return (
                <div
                  key={biome.id}
                  className={`biome-card ${isSelected ? 'biome-card--selected' : ''} ${
                    !unlocked ? 'biome-card--locked' : ''
                  }`}
                  style={{ borderTopColor: biome.palette.accentColor }}
                  onClick={() => {
                    if (unlocked) setSelectedBiomeId(biome.id);
                  }}
                  role="button"
                  tabIndex={unlocked ? 0 : -1}
                  aria-disabled={!unlocked}
                  aria-pressed={isSelected}
                  onKeyDown={(e) => {
                    if (unlocked && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setSelectedBiomeId(biome.id);
                    }
                  }}
                >
                  <div className="biome-card-top">
                    <h3 className="biome-card-name">{biome.name}</h3>
                    {!unlocked ? (
                      <span className="biome-lock-badge">🔒 Locked</span>
                    ) : highestCleared >= 0 ? (
                      <span className="biome-clear-badge">Cleared A{highestCleared}</span>
                    ) : (
                      <span className="biome-open-badge">5 Waves + Boss</span>
                    )}
                  </div>

                  <p className="biome-card-sub">{biome.subtitle}</p>

                  {!unlocked ? (
                    <p className="biome-unlock-req">
                      Clear {unlockName ?? 'previous road'} to unlock
                    </p>
                  ) : (
                    <div
                      className="ascension-stepper"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="ascension-stepper-label">
                        Ascension {chosenAsc}
                        {maxAsc > 0 ? ` / ${maxAsc}` : ''}
                      </span>
                      <div className="ascension-stepper-btns">
                        <button
                          type="button"
                          className="stepper-btn"
                          disabled={chosenAsc <= 0}
                          onClick={() => adjustAscension(biome.id, -1)}
                          aria-label={`Decrease ${biome.name} Ascension`}
                        >
                          −
                        </button>
                        <button
                          type="button"
                          className="stepper-btn"
                          disabled={chosenAsc >= maxAsc}
                          onClick={() => adjustAscension(biome.id, 1)}
                          aria-label={`Increase ${biome.name} Ascension`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {currentAscension > 0 && (
          <div className="ascension-preview-bar">
            <span>
              Ascension {currentAscension} Modifiers: Enemy HP ×{ascMods.enemyHpMultiplier} • ATK ×
              {ascMods.enemyDamageMultiplier} • Loot Rarity +{Math.round(ascMods.rarityBoost * 100)}
              % • Scrap ×{ascMods.scrapRewardMultiplier}
            </span>
          </div>
        )}

        <footer className="title-cta-footer">
          <button
            type="button"
            className="title-camp-btn"
            onClick={() => setCampOpen(true)}
          >
            ⛺ Camp Upgrades ({meta.ascensionKeys} 🗝)
          </button>

          <button
            type="button"
            className="title-start-btn"
            onClick={() => startBiomeRun(activeBiome.id, currentAscension)}
          >
            Start {activeBiome.name}
            {currentAscension > 0 ? ` (A${currentAscension})` : ''} ▸
          </button>
        </footer>
      </div>

      <CampModal open={campOpen} onClose={() => setCampOpen(false)} />
    </section>
  );
}
