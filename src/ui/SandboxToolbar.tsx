import { useState } from 'react';
import {
  getFeelConfig,
  resetFeelOverrides,
  updateFeelOverrides,
  type FeelRuntimeConfig,
} from '../renderer/combat/constants';
import { useGameStore } from '../store/gameStore';

const DEV_WEAPON_OPTIONS = [
  { id: 'rogue_dagger', archetype: 'dagger', label: 'Dagger' },
  { id: 'iron_sword', archetype: 'sword', label: 'Sword' },
  { id: 'woodcutter_axe', archetype: 'axe', label: 'Axe' },
  { id: 'iron_warhammer', archetype: 'warhammer', label: 'Hammer' },
  { id: 'arcane_staff', archetype: 'arcane_staff', label: 'Staff' },
  { id: 'obsidian_greatsword', archetype: 'greatsword', label: 'Greatsword' },
] as const;

interface FeelSliderDef {
  key: keyof FeelRuntimeConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const FEEL_SLIDERS: readonly FeelSliderDef[] = [
  {
    key: 'hitstopScale',
    label: 'Hitstop',
    min: 0,
    max: 2,
    step: 0.05,
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    key: 'cameraMotionScale',
    label: 'Cam Lunge/Sway',
    min: 0,
    max: 2,
    step: 0.05,
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    key: 'cameraShakeScale',
    label: 'Cam Shake',
    min: 0,
    max: 2,
    step: 0.05,
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    key: 'telegraphRingEaseExponent',
    label: 'Ring Ease',
    min: 0.8,
    max: 1.8,
    step: 0.02,
    format: (v) => `${v.toFixed(2)}`,
  },
  {
    key: 'feintShudderScale',
    label: 'Feint Shudder',
    min: 0,
    max: 2,
    step: 0.05,
    format: (v) => `${v.toFixed(2)}x`,
  },
  {
    key: 'windowOpenFlashOpacity',
    label: 'Peak Flash',
    min: 0,
    max: 1,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
];

export function SandboxToolbar() {
  const [collapsed, setCollapsed] = useState(false);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [feelConfig, setFeelConfig] = useState<FeelRuntimeConfig>(() => ({ ...getFeelConfig() }));

  const isManualPaused = useGameStore((state) => state.isManualPaused);
  const combatStatus = useGameStore((state) => state.combat.status);
  const activeWeaponArchetype = useGameStore((state) => state.loadout.weaponArchetype);
  const spawnRandomGear = useGameStore((state) => state.spawnRandomGear);
  const spawnRandomRelic = useGameStore((state) => state.spawnRandomRelic);
  const openCompanionBox = useGameStore((state) => state.openCompanionBox);
  const autoFitAllTray = useGameStore((state) => state.autoFitAllTray);
  const clearGrid = useGameStore((state) => state.clearGrid);
  const devEquipWeapon = useGameStore((state) => state.devEquipWeapon);
  const restartWave = useGameStore((state) => state.restartWave);
  const instantClearWave = useGameStore((state) => state.instantClearWave);
  const spawnTestEnemy = useGameStore((state) => state.spawnTestEnemy);
  const toggleManualPause = useGameStore((state) => state.toggleManualPause);
  const setToastMessage = useGameStore((state) => state.setToastMessage);

  const handleSliderChange = (key: keyof FeelRuntimeConfig, value: number) => {
    const updated = updateFeelOverrides({ [key]: value });
    setFeelConfig(updated);
  };

  const handleResetFeel = () => {
    setFeelConfig(resetFeelOverrides());
    setToastMessage('Feel Tuner reset to defaults.');
  };

  const handleCopyFeelJson = () => {
    const json = JSON.stringify(getFeelConfig(), null, 2);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(json)
        .then(() => setToastMessage('Copied Feel Tuner JSON to clipboard!'))
        .catch(() => setToastMessage('Clipboard unavailable — check console.'));
    } else {
      setToastMessage('Feel Tuner JSON ready (clipboard unavailable).');
    }
  };

  return (
    <header className="sandbox-toolbar" aria-label="Sandbox playtesting toolbar">
      <div className="sandbox-toolbar-header">
        <span className="sandbox-toolbar-title">Mergeblade Sandbox • Feel Lab</span>
        <div className="sandbox-header-actions">
          <button
            type="button"
            className={`sandbox-collapse-btn ${tunerOpen ? 'sandbox-collapse-btn--active' : ''}`}
            onClick={() => setTunerOpen((prev) => !prev)}
            aria-expanded={tunerOpen}
          >
            Feel Tuner {tunerOpen ? '▴' : '▾'}
          </button>
          <button
            type="button"
            className="sandbox-collapse-btn"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
          >
            {collapsed ? 'Tools ▾' : 'Hide ▴'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="sandbox-btn-row">
            <button type="button" className="sandbox-btn" onClick={() => spawnRandomGear()}>
              Spawn Gear
            </button>
            <button type="button" className="sandbox-btn" onClick={() => spawnRandomRelic()}>
              Spawn Relic
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--accent"
              onClick={() => openCompanionBox()}
            >
              Companion Box
            </button>
            <button type="button" className="sandbox-btn" onClick={() => autoFitAllTray()}>
              Auto-Fit All
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--accent"
              disabled={combatStatus !== 'fighting'}
              onClick={() => instantClearWave()}
            >
              Instant Clear
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--combat"
              onClick={() => restartWave(5)}
            >
              Boss W5
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--combat"
              onClick={() => restartWave()}
            >
              Restart
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--combat"
              onClick={() => spawnTestEnemy()}
            >
              Spawn Foe
            </button>
            <button
              type="button"
              className="sandbox-btn"
              onClick={() => toggleManualPause()}
            >
              {isManualPaused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--danger"
              onClick={() => clearGrid()}
            >
              Clear Grid
            </button>
          </div>

          <div className="sandbox-weapon-row" aria-label="Quick weapon A/B swapper">
            <span className="sandbox-row-label">Weapon:</span>
            {DEV_WEAPON_OPTIONS.map((wpn) => (
              <button
                key={wpn.id}
                type="button"
                className={`sandbox-btn sandbox-btn--weapon ${
                  activeWeaponArchetype === wpn.archetype ? 'sandbox-btn--weapon-active' : ''
                }`}
                onClick={() => devEquipWeapon(wpn.id)}
              >
                {wpn.label}
              </button>
            ))}
          </div>
        </>
      )}

      {tunerOpen && (
        <section className="feel-tuner-panel" aria-label="Live Feel Tuner">
          <div className="feel-tuner-grid">
            {FEEL_SLIDERS.map((slider) => (
              <label key={slider.key} className="feel-slider-item">
                <div className="feel-slider-head">
                  <span className="feel-slider-label">{slider.label}</span>
                  <span className="feel-slider-val">{slider.format(feelConfig[slider.key])}</span>
                </div>
                <input
                  type="range"
                  className="feel-slider-input"
                  min={slider.min}
                  max={slider.max}
                  step={slider.step}
                  value={feelConfig[slider.key]}
                  onChange={(e) => handleSliderChange(slider.key, Number(e.target.value))}
                />
              </label>
            ))}
          </div>

          <div className="feel-tuner-actions">
            <button type="button" className="sandbox-btn" onClick={handleResetFeel}>
              Reset Defaults
            </button>
            <button
              type="button"
              className="sandbox-btn sandbox-btn--accent"
              onClick={handleCopyFeelJson}
            >
              Copy JSON
            </button>
          </div>
        </section>
      )}
    </header>
  );
}
