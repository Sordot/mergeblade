import { useGameStore } from '../store/gameStore';
import { CompanionBar } from './CompanionBar';

const COMBAT_ACTIONS = ['Attack', 'Defend', 'Special', 'Ultimate'] as const;

export function CombatPlaceholder() {
  const gridItemsCount = useGameStore((state) => Object.keys(state.grid.items).length);
  const trayCount = useGameStore((state) => state.lootTray.length);
  const isBagOpen = useGameStore((state) => state.isBagOpen);
  const toggleBag = useGameStore((state) => state.toggleBag);

  return (
    <section className="combat-stage" aria-label="Combat backdrop placeholder">
      <div className="combat-road-perspective" aria-hidden="true" />

      <CompanionBar />

      <div className="combat-center-plaque">
        <p className="combat-center-title">Combat Viewport — Slice 0.3</p>
        <p className="combat-center-sub">
          Canvas battle loop mounts here behind the slide-up backpack
        </p>
      </div>

      <footer className="combat-hud">
        <button
          type="button"
          className="bag-toggle-btn"
          onClick={() => toggleBag()}
          aria-expanded={isBagOpen}
        >
          <span>{isBagOpen ? 'Hide Backpack' : 'Open Backpack'}</span>
          <span className="bag-toggle-counts">
            {gridItemsCount} Grid • {trayCount} Tray
          </span>
        </button>

        <div className="combat-actions-grid" aria-label="Combat actions (stubbed for Slice 0.3)">
          {COMBAT_ACTIONS.map((label) => (
            <button
              key={label}
              type="button"
              className="combat-action-btn"
              disabled
              title="Combat actions unlock in Slice 0.3"
            >
              {label}
            </button>
          ))}
        </div>
      </footer>
    </section>
  );
}
