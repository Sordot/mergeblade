import { useEffect, useRef } from 'react';
import { CombatCanvasRenderer } from '../renderer/combatCanvas';
import { subscribeCombatEvents, useGameStore } from '../store/gameStore';
import { CombatHUD } from './CombatHUD';
import { CompanionBar } from './CompanionBar';

export function CombatViewport() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CombatCanvasRenderer | null>(null);

  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const waveElapsedSec = useGameStore((state) => state.combat.waveElapsedSec);
  const waveDurationSec = useGameStore((state) => state.combat.waveDurationSec);
  const isOvertime = useGameStore((state) => state.combat.isOvertime);
  const status = useGameStore((state) => state.combat.status);
  const enemy = useGameStore((state) => state.combat.enemy);
  const enemiesDefeated = useGameStore((state) => state.combat.enemiesDefeated);
  const player = useGameStore((state) => state.combat.player);
  const loadout = useGameStore((state) => state.combat.loadout);
  const isCombatPaused = useGameStore((state) => state.isCombatPaused);
  const isBagOpen = useGameStore((state) => state.isBagOpen);

  const toggleBag = useGameStore((state) => state.toggleBag);
  const nextWave = useGameStore((state) => state.nextWave);
  const restartWave = useGameStore((state) => state.restartWave);

  // Drive pure combat ticks + DPI-responsive Canvas rendering via rAF + ResizeObserver
  useEffect(() => {
    if (!rendererRef.current) {
      rendererRef.current = new CombatCanvasRenderer();
    }
    const renderer = rendererRef.current;

    const unsubscribe = subscribeCombatEvents((events) => {
      renderer.ingestEvents(events);
    });

    let resizeObserver: ResizeObserver | null = null;
    const canvasEl = canvasRef.current;
    if (canvasEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        const latest = useGameStore.getState();
        renderer.render(canvasEl, latest.combat, latest.isCombatPaused);
      });
      resizeObserver.observe(canvasEl);
    }

    let rafId = 0;
    let lastTimeMs = performance.now();

    const frame = (nowMs: number) => {
      const dt = Math.min(Math.max((nowMs - lastTimeMs) / 1000, 0), 0.1);
      lastTimeMs = nowMs;

      const storeState = useGameStore.getState();
      if (!storeState.isCombatPaused && storeState.combat.status === 'fighting') {
        if (!renderer.isInHitstop()) {
          storeState.stepCombat(dt);
        }
        const afterStep = useGameStore.getState();
        renderer.updateVfx(dt, afterStep.combat.enemy?.phase === 'approaching');
      } else if (storeState.combat.status !== 'fighting') {
        renderer.updateVfx(dt, false);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const latest = useGameStore.getState();
        renderer.render(canvas, latest.combat, latest.isCombatPaused);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      unsubscribe();
    };
  }, []);

  // Desktop keyboard bindings (active when bag is closed; B / Tab toggles bag anytime)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const key = event.key;
      const lower = key.toLowerCase();

      if (lower === 'b' || key === 'Tab') {
        event.preventDefault();
        if (!event.repeat) {
          useGameStore.getState().toggleBag();
        }
        return;
      }

      const state = useGameStore.getState();
      if (state.isBagOpen || state.isCombatPaused || state.combat.status !== 'fighting') {
        return;
      }

      // Attack: Space (primary) | aliases: J, D
      if (event.code === 'Space' || key === ' ' || lower === 'j' || lower === 'd') {
        event.preventDefault();
        state.combatAttack();
        return;
      }

      // Defend: Shift (primary) | aliases: A, K (ignore held repeat spam)
      if (key === 'Shift' || lower === 'a' || lower === 'k') {
        event.preventDefault();
        if (!event.repeat) {
          state.combatDefend();
        }
        return;
      }

      // Special: E (primary) | aliases: 1, L (ignore held repeat spam)
      if (lower === 'e' || key === '1' || lower === 'l') {
        event.preventDefault();
        if (!event.repeat) {
          state.combatSpecial();
        }
        return;
      }

      // Ultimate: Q (primary) | aliases: 2, U (ignore held repeat spam)
      if (lower === 'q' || key === '2' || lower === 'u') {
        event.preventDefault();
        if (!event.repeat) {
          state.combatUltimate();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const remainingSec = Math.max(0, waveDurationSec - waveElapsedSec);
  const showOvertime = isOvertime && status === 'fighting';
  const waveProgressPct = showOvertime
    ? 100
    : Math.min(100, (waveElapsedSec / Math.max(1, waveDurationSec)) * 100);
  const hpPct = Math.min(100, Math.max(0, (player.hp / Math.max(1, player.maxHp)) * 100));
  const shieldPct = Math.min(100, Math.max(0, (player.shield / Math.max(1, player.maxHp)) * 100));
  const totalDefendWindowMs = Math.round(
    (loadout.defendWindowSec + player.companionBlockWindowBonusSec) * 1000,
  );

  const showResultOverlay =
    !isBagOpen &&
    (status === 'defeated' || (status === 'wave_clear' && (!enemy || enemy.hp <= 0)));

  return (
    <section className="combat-stage" aria-label="First-person combat viewport">
      <div className="combat-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="combat-canvas"
          aria-label="First-person road battle canvas"
        />

        {/* Top Live Combat HUD Overlay */}
        <div className="combat-top-overlay">
          <div className="combat-top-inner">
            <div className="wave-bar-row">
              <span className="wave-badge">WAVE {waveNumber}</span>
              <div className="wave-progress-track" aria-label="Wave timer progress">
                <div
                  className={`wave-progress-fill ${
                    showOvertime ? 'wave-progress-fill--overtime' : ''
                  }`}
                  style={{ width: `${waveProgressPct}%` }}
                />
              </div>
              {showOvertime ? (
                <span className="wave-overtime-badge" role="status">
                  FINAL ENEMY
                </span>
              ) : (
                <span className="wave-timer-text">{remainingSec.toFixed(1)}s</span>
              )}
              <span className="wave-ko-pill">KO {enemiesDefeated}</span>
            </div>

            <div className="player-vitals-row">
              <div className="hp-bar-shell" aria-label="Player health and shield">
                <div className="hp-bar-fill" style={{ width: `${hpPct}%` }} />
                {player.shield > 0 && (
                  <div className="shield-bar-fill" style={{ width: `${shieldPct}%` }} />
                )}
                <span className="hp-bar-label">
                  HP {player.hp}/{player.maxHp}
                  {player.shield > 0 ? ` (+${player.shield} SHD)` : ''}
                </span>
              </div>

              <div className="loadout-stat-pills" aria-label="Active loadout stats">
                <span className="hud-stat-pill">ATK {loadout.totalAttackDamage}</span>
                <span className="hud-stat-pill">CRIT {Math.round(loadout.critChance * 100)}%</span>
                <span className="hud-stat-pill">DEF {totalDefendWindowMs}ms</span>
              </div>
            </div>

            <CompanionBar />

            {isCombatPaused && !isBagOpen && status === 'fighting' && (
              <div className="combat-paused-badge">PAUSED</div>
            )}
          </div>
        </div>

        {/* Floating Left/Right Thumb Clusters & Center Bag Pill */}
        <CombatHUD />

        {/* Minimal Wave Clear / Defeat Overlay */}
        {showResultOverlay && (
          <div className="wave-result-overlay" role="dialog" aria-label="Wave status">
            <div className={`wave-result-card wave-result-card--${status}`}>
              <h2 className="wave-result-title">
                {status === 'wave_clear'
                  ? `Wave ${waveNumber} Cleared!`
                  : `Defeated on Wave ${waveNumber}`}
              </h2>
              <p className="wave-result-sub">
                Enemies Defeated: {enemiesDefeated} • Loadout ATK {loadout.totalAttackDamage}
              </p>
              <div className="wave-result-actions">
                <button
                  type="button"
                  className="wave-result-btn wave-result-btn--secondary"
                  onClick={() => toggleBag(true)}
                >
                  Open Backpack
                </button>
                {status === 'wave_clear' ? (
                  <button
                    type="button"
                    className="wave-result-btn wave-result-btn--primary"
                    onClick={() => nextWave()}
                  >
                    Next Wave ▸
                  </button>
                ) : (
                  <button
                    type="button"
                    className="wave-result-btn wave-result-btn--primary"
                    onClick={() => restartWave()}
                  >
                    Retry Wave ↻
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
