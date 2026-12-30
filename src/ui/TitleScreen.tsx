import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { sfx } from '../audio/sfx';
import { BIOMES, BIOMES_BY_ID } from '../data/biomes';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../data/classes';
import { ITEMS_BY_ID } from '../data/items';
import {
  CAMP_UPGRADE_DEFINITIONS,
  formatDateKey,
  getCampUpgradeCost,
  getDailyChallengeConfig,
  getMaxUnlockedAscension,
  isHeroClassUnlocked,
  type BiomeId,
  type HeroClassId,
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

const CLASS_PLAIN_PERKS: Readonly<Record<HeroClassId, string>> = {
  vanguard: '+10% HP & +50ms Defend',
  skirmisher: '+8% Crit & +20% Defend Charge',
  runesmith: '+25 Scrap & +15% Salvage',
};

const CLASS_PLAIN_ULTIMATES: Readonly<Record<HeroClassId, string>> = {
  vanguard: 'ULT: Knockdown & Stun',
  skirmisher: 'ULT: 5-Hit Bleed Flurry',
  runesmith: 'ULT: +25% DMG & Slow Bolt',
};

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

  const hasDevUrlFlag = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('dev') === '1',
    [],
  );

  const todayKey = useMemo(() => formatDateKey(), []);
  const dailyConfig = useMemo(() => getDailyChallengeConfig(todayKey), [todayKey]);
  const dailyRecord = meta.dailyHistory?.[todayKey];

  const canAffordCampUpgrade = useMemo(
    () =>
      CAMP_UPGRADE_DEFINITIONS.some((upgrade) => {
        const level = meta.campUpgrades[upgrade.id] ?? 0;
        const cost = getCampUpgradeCost(upgrade.id, level);
        return cost !== null && meta.ascensionKeys >= cost;
      }),
    [meta.ascensionKeys, meta.campUpgrades],
  );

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
  const dailySubLabel = dailyRecord?.cleared
    ? 'CLEARED ✓'
    : `${dailyConfig.mutator.name.toUpperCase()} • A${dailyConfig.ascensionLevel}`;

  return (
    <section className="title-screen" aria-label="Mergeblade Main Menu">
      <TitleBackdropCanvas reducedMotion={reducedMotion} />

      <div className="title-screen-inner">
        {/* Zone 1 — Minimal Top Navigation Bar */}
        <nav className="menu-top-bar" aria-label="Main menu navigation">
          <div className="menu-top-left">
            <span className="menu-keys-pill" aria-label="Ascension Keys">
              <svg
                className="menu-key-glyph"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="7.5" cy="15.5" r="4.5" />
                <path d="M10.8 12.2L21 2" />
                <path d="M17 6l3 3" />
                <path d="M14 9l2.5 2.5" />
              </svg>
              <span>
                {meta.ascensionKeys} {meta.ascensionKeys === 1 ? 'KEY' : 'KEYS'}
              </span>
            </span>
          </div>

          <div className="menu-top-right">
            <button
              type="button"
              className={`menu-btn-obsidian menu-nav-btn ${
                canAffordCampUpgrade ? 'menu-btn-obsidian--gilded' : ''
              }`}
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                setCampOpen(true);
              }}
            >
              <span>CAMP</span>
              {canAffordCampUpgrade && <span className="menu-nav-dot" aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="menu-btn-obsidian menu-nav-btn"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                openCodexTo('gear');
              }}
            >
              CODEX
            </button>

            <button
              type="button"
              className="menu-btn-obsidian menu-nav-btn"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                openSettings(true);
              }}
            >
              SETTINGS
            </button>

            <AudioToggleButton variant="menu" />

            {(hasDevUrlFlag || devModeEnabled) && (
              <button
                type="button"
                className={`menu-btn-obsidian menu-nav-btn ${
                  devModeEnabled ? 'menu-btn-obsidian--gilded' : ''
                }`}
                onClick={() => {
                  sfx.playUiSlabClick('secondary');
                  setDevMode(!devModeEnabled);
                }}
                aria-pressed={devModeEnabled}
              >
                DEV
              </button>
            )}
          </div>
        </nav>

        {/* Zone 2 — Hero Crest + Streamlined Selection Deck */}
        <div className="menu-deck">
          <header className="menu-crest">
            <h1 className="menu-title-logo">MERGEBLADE</h1>
            <div className="menu-crest-vein" aria-hidden="true" />
          </header>

          <section className="menu-section" aria-label="Choose Hero">
            <h2 className="menu-section-heading">CHOOSE HERO</h2>

            <div className="hero-class-grid">
              {HERO_CLASSES.map((heroClass) => {
                const unlocked = isHeroClassUnlocked(meta, heroClass.id);
                const isSelected = activeClass.id === heroClass.id;
                const weaponDef = ITEMS_BY_ID[heroClass.starterWeaponId];
                const weaponIcon = weaponDef
                  ? spriteAtlas.getItemIconUrl(weaponDef.archetype)
                  : null;
                const keyCost = heroClass.unlockKeyCost ?? 1;
                const canUnlockWithKeys = meta.ascensionKeys >= keyCost;

                return (
                  <div
                    key={heroClass.id}
                    className={[
                      'hero-class-card',
                      isSelected ? 'hero-class-card--selected' : '',
                      !unlocked ? 'hero-class-card--locked' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => {
                      if (unlocked) {
                        if (!isSelected) sfx.playUiSlabClick('tab');
                        setSelectedClass(heroClass.id);
                      }
                    }}
                    role="button"
                    tabIndex={unlocked ? 0 : -1}
                    aria-disabled={!unlocked}
                    aria-pressed={isSelected}
                    onKeyDown={(e) => {
                      if (unlocked && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        if (!isSelected) sfx.playUiSlabClick('tab');
                        setSelectedClass(heroClass.id);
                      }
                    }}
                  >
                    <div className="hero-class-header">
                      <div className="hero-weapon-socket">
                        {weaponIcon && weaponDef && (
                          <img
                            src={weaponIcon}
                            alt={weaponDef.name}
                            className="hero-weapon-sprite"
                          />
                        )}
                      </div>

                      <div className="hero-class-heading">
                        <h3 className="hero-class-name">{heroClass.name}</h3>
                        {!unlocked && (
                          <span className="hero-lock-tag">
                            LOCKED • {keyCost} {keyCost === 1 ? 'KEY' : 'KEYS'}
                          </span>
                        )}
                      </div>

                      {!unlocked && canUnlockWithKeys && (
                        <button
                          type="button"
                          className="menu-btn-obsidian menu-btn-obsidian--gilded hero-unlock-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            unlockHeroClass(heroClass.id);
                          }}
                        >
                          UNLOCK
                        </button>
                      )}
                    </div>

                    <div className="hero-class-copy">
                      <p className="hero-class-perk">{CLASS_PLAIN_PERKS[heroClass.id]}</p>
                      <p
                        className="hero-class-ult"
                        title={`${heroClass.ultimate.name} — ${heroClass.ultimate.description}`}
                      >
                        {CLASS_PLAIN_ULTIMATES[heroClass.id]}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="menu-section" aria-label="Choose Road">
            <h2 className="menu-section-heading">CHOOSE ROAD</h2>

            <WorldMap
              meta={meta}
              selectedBiomeId={selectedBiomeId}
              ascensionByBiome={ascensionByBiome}
              onSelectBiome={setSelectedBiomeId}
              onAdjustAscension={adjustAscension}
            />
          </section>
        </div>

        {/* Zone 3 — Anchored Bottom Launch Dock */}
        <footer className="menu-launch-dock" aria-label="Launch Run">
          {savedRun && savedBiome ? (
            <div className="menu-launch-primary-group">
              <button
                type="button"
                className="menu-btn-primary menu-launch-cta"
                onClick={() => {
                  sfx.playUiSlabClick('primary');
                  resumeSavedRun();
                }}
              >
                <span className="menu-cta-main">RESUME WAVE {savedRun.waveNumber}</span>
                <span className="menu-cta-sub">
                  {savedBiome.name.toUpperCase()} • A{savedRun.ascensionLevel}
                </span>
              </button>

              <button
                type="button"
                className="menu-btn-obsidian menu-new-run-btn"
                onClick={() => {
                  sfx.playUiSlabClick('secondary');
                  startBiomeRun(activeBiome.id, currentAscension, activeClass.id);
                }}
              >
                NEW RUN
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="menu-btn-primary menu-launch-cta"
              onClick={() => {
                sfx.playUiSlabClick('primary');
                startBiomeRun(activeBiome.id, currentAscension, activeClass.id);
              }}
            >
              <span className="menu-cta-main">START RUN</span>
              <span className="menu-cta-sub">
                {activeBiome.name.toUpperCase()} • A{currentAscension}
              </span>
            </button>
          )}

          <button
            type="button"
            className="menu-btn-obsidian menu-btn-obsidian--gilded menu-daily-btn"
            onClick={() => {
              sfx.playUiSlabClick('primary');
              startDailyRun(todayKey, activeClass.id);
            }}
          >
            <span className="menu-daily-main">DAILY ROAD</span>
            <span
              className={`menu-daily-sub ${
                dailyRecord?.cleared ? 'menu-daily-sub--cleared' : ''
              }`}
            >
              {dailySubLabel}
            </span>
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
