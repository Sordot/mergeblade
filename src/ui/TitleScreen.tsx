import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { BIOMES, BIOMES_BY_ID } from '../data/biomes';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../data/classes';
import { COMPANIONS_BY_ID, ITEMS_BY_ID } from '../data/items';
import {
  ENDLESS_START_WAVE,
  MASTERY_FEATS,
  WAVES_PER_BIOME,
  formatDateKey,
  getDailyChallengeConfig,
  getMaxUnlockedAscension,
  isHeroClassUnlocked,
  type BiomeId,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { AudioToggleButton } from './AudioToggleButton';
import type { CodexTab } from './CodexModal';
import { TitleBackdropCanvas } from './TitleBackdropCanvas';
import { WorldMap } from './WorldMap';

const LazyCampModal = lazy(() =>
  import('./CampModal').then((m) => ({ default: m.CampModal })),
);
const LazyCodexModal = lazy(() =>
  import('./CodexModal').then((m) => ({ default: m.CodexModal })),
);

export function TitleScreen() {
  const meta = useGameStore((state) => state.meta);
  const savedRun = useGameStore((state) => state.savedRun);
  const selectedClassId = useGameStore((state) => state.selectedClassId);
  const devModeEnabled = useGameStore((state) => state.devModeEnabled);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const startBiomeRun = useGameStore((state) => state.startBiomeRun);
  const startDailyRun = useGameStore((state) => state.startDailyRun);
  const setSelectedClass = useGameStore((state) => state.setSelectedClass);
  const unlockHeroClass = useGameStore((state) => state.unlockHeroClass);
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
    blighted_mire: 0,
    ashen_wastes: 0,
    frostspire_keep: 0,
    iron_citadel: 0,
  });
  const [campOpen, setCampOpen] = useState(false);
  const [codexOpen, setCodexOpen] = useState(false);
  const [codexInitialTab, setCodexInitialTab] = useState<CodexTab>('gear');

  const openCodexTo = (tab: CodexTab) => {
    setCodexInitialTab(tab);
    setCodexOpen(true);
  };

  const activeBiome = BIOMES_BY_ID[selectedBiomeId] ?? BIOMES[0];
  const activeClass = HERO_CLASSES_BY_ID[selectedClassId] ?? HERO_CLASSES[0];
  const maxAscForSelected = getMaxUnlockedAscension(meta, selectedBiomeId);
  const currentAscension = Math.min(maxAscForSelected, ascensionByBiome[selectedBiomeId] ?? 0);

  const adjustAscension = useCallback(
    (biomeId: BiomeId, delta: number) => {
      const maxAsc = getMaxUnlockedAscension(meta, biomeId);
      setAscensionByBiome((prev) => ({
        ...prev,
        [biomeId]: Math.max(0, Math.min(maxAsc, (prev[biomeId] ?? 0) + delta)),
      }));
    },
    [meta],
  );

  const savedBiome = savedRun ? BIOMES_BY_ID[savedRun.biomeId] ?? BIOMES[0] : null;

  return (
    <section className="title-screen" aria-label="Mergeblade Title and Road Select">
      <TitleBackdropCanvas reducedMotion={reducedMotion} />

      <div className="title-screen-inner">
        {/* Sleek Floating Obsidian Utility Bar */}
        <nav className="title-utility-bar" aria-label="Expedition utilities">
          <div className="title-utility-left">
            <span className="ascension-key-pill" aria-label="Ascension Keys">
              🗝 {meta.ascensionKeys} Key{meta.ascensionKeys === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="title-feats-pill"
              onClick={() => openCodexTo('feats')}
            >
              🏆 Feats {meta.unlockedFeatIds.length}/{MASTERY_FEATS.length}
            </button>
            <button
              type="button"
              className="title-utility-btn"
              onClick={() => openCodexTo('gear')}
            >
              📖 Codex
            </button>
          </div>

          <div className="title-utility-right">
            <AudioToggleButton />
            <button
              type="button"
              className="title-utility-btn"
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
        </nav>

        {/* Veined Obsidian Hero Crest */}
        <header className="title-hero-crest">
          <div className="title-brand-wrap">
            <span className="title-emblem" aria-hidden="true">
              ⚔️
            </span>
            <div>
              <h1 className="title-logo">MERGEBLADE</h1>
              <p className="title-tagline">First-Person Road Combat • 7x7 Polyomino Backpack</p>
            </div>
          </div>

          <div className="title-crest-stats">
            <span className="title-runs-pill">Clears: {meta.lifetimeStats.runsCompleted}</span>
            {meta.lifetimeStats.highestEndlessWave >= ENDLESS_START_WAVE && (
              <span className="title-runs-pill">
                ∞ Best: W{meta.lifetimeStats.highestEndlessWave}
              </span>
            )}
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
                  {dailyRecord.cleared
                    ? '🏆 Cleared'
                    : `Best W${dailyRecord.wavesCleared}/${WAVES_PER_BIOME}`}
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
            onClick={() => startDailyRun(todayKey, activeClass.id)}
          >
            {dailyRecord?.cleared ? 'Replay Daily ↻' : 'Play Daily Road ▸'}
          </button>
        </div>

        <div className="class-selector-section" role="region" aria-label="Select Hero Class">
          <div className="road-selector-header">
            <h2 className="road-section-title">Select Hero Class</h2>
            <span className="class-active-summary">
              Active: <strong>{activeClass.name}</strong> ({activeClass.passive.name})
            </span>
          </div>

          <div className="class-cards-grid">
            {HERO_CLASSES.map((heroClass) => {
              const unlocked = isHeroClassUnlocked(meta, heroClass.id);
              const isSelected = activeClass.id === heroClass.id;
              const weaponDef = ITEMS_BY_ID[heroClass.starterWeaponId];
              const relicDef = ITEMS_BY_ID[heroClass.starterRelicId];
              const compDef = COMPANIONS_BY_ID[heroClass.starterCompanionId];
              const weaponIcon = weaponDef ? spriteAtlas.getItemIconUrl(weaponDef.archetype) : null;
              const relicIcon = relicDef ? spriteAtlas.getItemIconUrl(relicDef.archetype) : null;
              const compIcon = compDef ? spriteAtlas.getCompanionIconUrl(compDef.id) : null;
              const clearedWithClass = meta.clearedClassIds.includes(heroClass.id);

              return (
                <div
                  key={heroClass.id}
                  className={`class-card ${isSelected ? 'class-card--selected' : ''} ${
                    !unlocked ? 'class-card--locked' : ''
                  }`}
                  style={{ borderTopColor: heroClass.accentColor }}
                  onClick={() => {
                    if (unlocked) setSelectedClass(heroClass.id);
                  }}
                  role="button"
                  tabIndex={unlocked ? 0 : -1}
                  aria-disabled={!unlocked}
                  aria-pressed={isSelected}
                  onKeyDown={(e) => {
                    if (unlocked && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setSelectedClass(heroClass.id);
                    }
                  }}
                >
                  <div className="class-card-top">
                    <div>
                      <h3 className="class-card-name">{heroClass.name}</h3>
                      <span className="class-card-role">{heroClass.role}</span>
                    </div>
                    {!unlocked ? (
                      <span className="biome-lock-badge">🔒 Locked</span>
                    ) : clearedWithClass ? (
                      <span className="biome-clear-badge">★ Cleared</span>
                    ) : isSelected ? (
                      <span className="class-selected-badge">Active</span>
                    ) : null}
                  </div>

                  <div className="class-kit-icons" aria-label="Starting kit">
                    {weaponIcon && weaponDef && (
                      <span className="class-kit-chip" title={weaponDef.name}>
                        <img src={weaponIcon} alt={weaponDef.name} className="class-kit-sprite" />
                        <span>{weaponDef.name}</span>
                      </span>
                    )}
                    {relicIcon && relicDef && (
                      <span className="class-kit-chip" title={relicDef.name}>
                        <img src={relicIcon} alt={relicDef.name} className="class-kit-sprite" />
                        <span>{relicDef.name}</span>
                      </span>
                    )}
                    {compIcon && compDef && (
                      <span className="class-kit-chip" title={compDef.name}>
                        <img src={compIcon} alt={compDef.name} className="class-kit-sprite" />
                        <span>{compDef.name}</span>
                      </span>
                    )}
                  </div>

                  <p className="class-passive-line">
                    <strong>{heroClass.passive.name}:</strong> {heroClass.passive.description}
                  </p>

                  {!unlocked && (
                    <div
                      className="class-unlock-row"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="biome-unlock-req">Clear Twilight Road or:</span>
                      <button
                        type="button"
                        className="class-unlock-btn"
                        disabled={meta.ascensionKeys < (heroClass.unlockKeyCost ?? 1)}
                        onClick={() => unlockHeroClass(heroClass.id)}
                      >
                        Unlock ({heroClass.unlockKeyCost ?? 1} 🗝)
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="road-selector-section">
          <div className="road-selector-header">
            <h2 className="road-section-title">Select Biome Road</h2>
            <div className="title-meta-pills">
              <span className="title-runs-pill">
                Unlocked: {meta.unlockedBiomeIds.length}/{BIOMES.length} Roads
              </span>
            </div>
          </div>

          <WorldMap
            meta={meta}
            selectedBiomeId={selectedBiomeId}
            ascensionByBiome={ascensionByBiome}
            onSelectBiome={setSelectedBiomeId}
            onAdjustAscension={adjustAscension}
          />
        </div>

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
            className="title-codex-btn"
            onClick={() => openCodexTo('gear')}
          >
            📖 Codex
          </button>

          <button
            type="button"
            className="title-start-btn"
            onClick={() => startBiomeRun(activeBiome.id, currentAscension, activeClass.id)}
          >
            Start {activeBiome.name} as {activeClass.name}
            {currentAscension > 0 ? ` (A${currentAscension})` : ''} ▸
          </button>
        </footer>
      </div>

      {campOpen && (
        <Suspense fallback={null}>
          <LazyCampModal open={campOpen} onClose={() => setCampOpen(false)} />
        </Suspense>
      )}
      {codexOpen && (
        <Suspense fallback={null}>
          <LazyCodexModal
            open={codexOpen}
            initialTab={codexInitialTab}
            onClose={() => setCodexOpen(false)}
          />
        </Suspense>
      )}
    </section>
  );
}
