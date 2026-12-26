import { useState } from 'react';
import { useGameStore } from '../store/gameStore';

export function SandboxToolbar() {
  const [collapsed, setCollapsed] = useState(false);

  const isManualPaused = useGameStore((state) => state.isManualPaused);
  const combatStatus = useGameStore((state) => state.combat.status);
  const spawnRandomGear = useGameStore((state) => state.spawnRandomGear);
  const spawnRandomRelic = useGameStore((state) => state.spawnRandomRelic);
  const openCompanionBox = useGameStore((state) => state.openCompanionBox);
  const autoFitAllTray = useGameStore((state) => state.autoFitAllTray);
  const clearGrid = useGameStore((state) => state.clearGrid);
  const restartWave = useGameStore((state) => state.restartWave);
  const instantClearWave = useGameStore((state) => state.instantClearWave);
  const spawnTestEnemy = useGameStore((state) => state.spawnTestEnemy);
  const toggleManualPause = useGameStore((state) => state.toggleManualPause);

  return (
    <header className="sandbox-toolbar" aria-label="Sandbox playtesting toolbar">
      <div className="sandbox-toolbar-header">
        <span className="sandbox-toolbar-title">Mergeblade Sandbox • Slice 1.4</span>
        <button
          type="button"
          className="sandbox-collapse-btn"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
        >
          {collapsed ? 'Tools ▾' : 'Hide ▴'}
        </button>
      </div>

      {!collapsed && (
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
            Open Companion Box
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
            Instant Clear Wave
          </button>
          <button
            type="button"
            className="sandbox-btn sandbox-btn--combat"
            onClick={() => restartWave(5)}
          >
            Boss Wave 5
          </button>
          <button
            type="button"
            className="sandbox-btn sandbox-btn--combat"
            onClick={() => restartWave()}
          >
            Restart Wave
          </button>
          <button
            type="button"
            className="sandbox-btn sandbox-btn--combat"
            onClick={() => spawnTestEnemy()}
          >
            Spawn Enemy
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
      )}
    </header>
  );
}
