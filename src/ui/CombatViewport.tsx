import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BIOMES_BY_ID } from '../data/biomes';
import { ENDLESS_START_WAVE } from '../engine';
import { CombatCanvasRenderer } from '../renderer/combatCanvas';
import { recordRafMount, recordRafUnmount } from '../renderer/combat/perfStats';
import { getLiveCombatState, subscribeCombatEvents, useGameStore } from '../store/gameStore';
import { matchesKeybind, type KeybindMap } from '../store/persistence';
import { AudioToggleButton } from './AudioToggleButton';
import { CombatHUD } from './CombatHUD';
import { CompanionBar } from './CompanionBar';

export function CombatViewport() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CombatCanvasRenderer | null>(null);

  // Primitive + ~15Hz quantized timer selectors via useShallow prevent 60fps HUD re-renders
  const {
    biomeId,
    ascensionLevel,
    waveNumber,
    isMidBossWave,
    isBossWave,
    bossName,
    bossHp,
    bossMaxHp,
    bossEnraged,
    remainingTenthSec,
    waveProgressBucket,
    isOvertime,
    status,
    activeTelegraphType,
    hasAliveEnemy,
    enemiesDefeated,
    playerHp,
    playerMaxHp,
    playerShield,
    totalAttackDamage,
    critChancePct,
    totalDefendWindowMs,
    isCombatPaused,
    isBagOpen,
    isRoadForkOpen,
    selectedRoadChoiceTitle,
    showRunSummary,
    hasSeenTutorial,
    reducedMotion,
  } = useGameStore(
    useShallow((state) => {
      const { combat } = state;
      const remaining = Math.max(0, combat.waveDurationSec - combat.waveElapsedSec);
      const rawPct = Math.min(100, (combat.waveElapsedSec / Math.max(1, combat.waveDurationSec)) * 100);
      const featuredBoss = combat.isBossWave || combat.isMidBossWave ? combat.enemy : null;
      return {
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        waveNumber: combat.waveNumber,
        isMidBossWave: combat.isMidBossWave,
        isBossWave: combat.isBossWave,
        bossName: featuredBoss?.name ?? (combat.isMidBossWave ? 'Mid-Boss Champion' : 'Road Boss'),
        bossHp: featuredBoss?.hp ?? 0,
        bossMaxHp: featuredBoss?.maxHp ?? 1,
        bossEnraged: Boolean(featuredBoss?.isEnraged),
        // ~10Hz display tenths for countdown label, ~15Hz quantized progress bar
        remainingTenthSec: Math.round(remaining * 10) / 10,
        waveProgressBucket: Math.round(rawPct * 3) / 3,
        isOvertime: combat.isOvertime,
        status: combat.status,
        activeTelegraphType:
          combat.enemy?.phase === 'telegraph' ? combat.enemy.currentDefenseType : null,
        hasAliveEnemy: combat.enemy !== null && combat.enemy.hp > 0,
        enemiesDefeated: combat.enemiesDefeated,
        playerHp: combat.player.hp,
        playerMaxHp: combat.player.maxHp,
        playerShield: combat.player.shield,
        totalAttackDamage: combat.loadout.totalAttackDamage,
        critChancePct: Math.round(combat.loadout.critChance * 100),
        totalDefendWindowMs: Math.round(
          (combat.loadout.defendWindowSec + combat.player.companionBlockWindowBonusSec) * 1000,
        ),
        isCombatPaused: state.isCombatPaused,
        isBagOpen: state.isBagOpen,
        isRoadForkOpen: state.isRoadForkOpen,
        selectedRoadChoiceTitle: state.selectedRoadChoice?.title ?? null,
        showRunSummary: state.showRunSummary,
        hasSeenTutorial: state.meta.hasSeenTutorial,
        reducedMotion: state.settings.reducedMotion,
      };
    }),
  );

  const toggleBag = useGameStore((state) => state.toggleBag);
  const openSettings = useGameStore((state) => state.openSettings);
  const requestStartNextWave = useGameStore((state) => state.requestStartNextWave);
  const restartWave = useGameStore((state) => state.restartWave);
  const endRunToSummary = useGameStore((state) => state.endRunToSummary);
  const returnToTitle = useGameStore((state) => state.returnToTitle);

  // Lightweight first-run Wave 1 onboarding cues (non-blocking & dismissible)
  const [onboardingCue, setOnboardingCue] = useState<'block_only' | 'dodge_only' | null>(null);
  const shownCuesRef = useRef<{ block: boolean; dodge: boolean }>({ block: false, dodge: false });

  useEffect(() => {
    if (hasSeenTutorial || waveNumber !== 1 || status !== 'fighting') {
      setOnboardingCue(null);
      return;
    }
    if (activeTelegraphType === 'block_only' && !shownCuesRef.current.block) {
      shownCuesRef.current.block = true;
      setOnboardingCue('block_only');
    } else if (activeTelegraphType === 'dodge_only' && !shownCuesRef.current.dodge) {
      shownCuesRef.current.dodge = true;
      setOnboardingCue('dodge_only');
    }
  }, [hasSeenTutorial, waveNumber, status, activeTelegraphType]);

  useEffect(() => {
    if (!onboardingCue) return;
    const timer = window.setTimeout(() => setOnboardingCue(null), 3200);
    return () => window.clearTimeout(timer);
  }, [onboardingCue]);

  // Single-mount imperative rAF loop (`[]` deps — zero reactive teardown/restart churn)
  useEffect(() => {
    if (!rendererRef.current) {
      rendererRef.current = new CombatCanvasRenderer();
    }
    const renderer = rendererRef.current;
    recordRafMount();

    const unsubscribe = subscribeCombatEvents((events) => {
      renderer.ingestEvents(events);
    });

    let resizeObserver: ResizeObserver | null = null;
    const canvasEl = canvasRef.current;
    if (canvasEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (document.hidden) return;
        const latest = useGameStore.getState();
        renderer.render(
          canvasEl,
          getLiveCombatState(latest.combat),
          latest.isCombatPaused,
          BIOMES_BY_ID[latest.biomeId]?.palette,
          {
            biomeId: latest.biomeId,
            reducedMotion: latest.settings.reducedMotion,
            highContrastTelegraphs: latest.settings.highContrastTelegraphs,
          },
        );
      });
      resizeObserver.observe(canvasEl);
    }

    let rafId = 0;
    let lastTimeMs = performance.now();

    const frame = (nowMs: number) => {
      // Skip all simulation & canvas drawing while tab is hidden; clamp dt <= 0.05s on resume
      if (document.hidden) {
        lastTimeMs = nowMs;
        rafId = window.requestAnimationFrame(frame);
        return;
      }

      const dt = Math.min(Math.max((nowMs - lastTimeMs) / 1000, 0), 0.05);
      lastTimeMs = nowMs;

      const storeState = useGameStore.getState();
      if (storeState.screen === 'playing') {
        const liveBefore = getLiveCombatState(storeState.combat);
        const isLivePhase =
          liveBefore.status === 'fighting' || liveBefore.status === 'wave_outro';
        if (!storeState.isCombatPaused && isLivePhase) {
          if (!renderer.isInHitstop()) {
            storeState.stepCombat(dt);
          }
          const liveAfter = getLiveCombatState(useGameStore.getState().combat);
          renderer.updateVfx(
            dt,
            liveAfter.status === 'fighting' &&
              (liveAfter.enemy?.phase === 'approaching' || !liveAfter.enemy),
          );
        } else {
          renderer.updateVfx(dt, false);
        }

        const canvas = canvasRef.current;
        if (canvas) {
          const latest = useGameStore.getState();
          renderer.render(
            canvas,
            getLiveCombatState(latest.combat),
            latest.isCombatPaused,
            BIOMES_BY_ID[latest.biomeId]?.palette,
            {
              biomeId: latest.biomeId,
              reducedMotion: latest.settings.reducedMotion,
              highContrastTelegraphs: latest.settings.highContrastTelegraphs,
            },
          );
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      recordRafUnmount();
      resizeObserver?.disconnect();
      unsubscribe();
    };
  }, []);

  // Desktop keyboard bindings (custom keybinds + ergonomic secondary aliases + blur safety)
  useEffect(() => {
    const isBoundElsewhere = (kb: KeybindMap, currentAction: keyof KeybindMap, alias: string) =>
      (Object.keys(kb) as (keyof KeybindMap)[]).some(
        (act) => act !== currentAction && kb[act].toLowerCase() === alias.toLowerCase(),
      );

    const isAttackKey = (event: KeyboardEvent, kb: KeybindMap) => {
      if (matchesKeybind(event, kb.attack)) return true;
      const lower = event.key.toLowerCase();
      return (
        (lower === 'j' && !isBoundElsewhere(kb, 'attack', 'j')) ||
        (lower === 'd' && !isBoundElsewhere(kb, 'attack', 'd'))
      );
    };

    const isDefendKey = (event: KeyboardEvent, kb: KeybindMap) => {
      if (matchesKeybind(event, kb.defend)) return true;
      const lower = event.key.toLowerCase();
      return (
        (lower === 'a' && !isBoundElsewhere(kb, 'defend', 'a')) ||
        (lower === 'k' && !isBoundElsewhere(kb, 'defend', 'k'))
      );
    };

    const isSpecialKey = (event: KeyboardEvent, kb: KeybindMap) => {
      if (matchesKeybind(event, kb.special)) return true;
      const lower = event.key.toLowerCase();
      return (
        (event.key === '1' && !isBoundElsewhere(kb, 'special', '1')) ||
        (lower === 'l' && !isBoundElsewhere(kb, 'special', 'l'))
      );
    };

    const isUltimateKey = (event: KeyboardEvent, kb: KeybindMap) => {
      if (matchesKeybind(event, kb.ultimate)) return true;
      const lower = event.key.toLowerCase();
      return (
        (event.key === '2' && !isBoundElsewhere(kb, 'ultimate', '2')) ||
        (lower === 'u' && !isBoundElsewhere(kb, 'ultimate', 'u'))
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const state = useGameStore.getState();
      if (state.isSettingsOpen) {
        return;
      }

      const key = event.key;
      const kb = state.settings.keybinds;
      const inActiveCombat =
        state.combat.status === 'fighting' || state.combat.status === 'wave_outro';

      if (matchesKeybind(event, kb.backpack)) {
        if (inActiveCombat) {
          return;
        }
        event.preventDefault();
        if (!event.repeat) {
          state.toggleBag();
        }
        return;
      }

      // Scoped Tab handling: preserve native focus navigation inside modals & BackpackDrawer;
      // only toggle bag on Tab if between waves with no modal/drawer open
      if (key === 'Tab') {
        if (!inActiveCombat && !state.isBagOpen && !state.isRoadForkOpen && !event.repeat) {
          const targetEl = event.target as HTMLElement | null;
          const insideDialog = targetEl?.closest?.('[role="dialog"], .backpack-drawer') !== null;
          if (!insideDialog) {
            event.preventDefault();
            state.toggleBag(true);
          }
        }
        return;
      }

      if (state.isBagOpen || state.isCombatPaused || state.combat.status !== 'fighting') {
        return;
      }

      // Attack (strictly discrete tap — ignores key repeat; holding does not auto-swing)
      if (isAttackKey(event, kb)) {
        event.preventDefault();
        if (!event.repeat) {
          state.combatAttack();
        }
        return;
      }

      // Defend (Hold Block / Fresh Tap Dodge)
      if (isDefendKey(event, kb)) {
        event.preventDefault();
        if (!event.repeat) {
          state.pressDefend();
        }
        return;
      }

      // Special (strictly discrete)
      if (isSpecialKey(event, kb)) {
        event.preventDefault();
        if (!event.repeat) {
          state.combatSpecial();
        }
        return;
      }

      // Ultimate (strictly discrete)
      if (isUltimateKey(event, kb)) {
        event.preventDefault();
        if (!event.repeat) {
          state.combatUltimate();
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const state = useGameStore.getState();
      const kb = state.settings.keybinds;
      if (isDefendKey(event, kb)) {
        state.releaseDefend();
      }
    };

    const handleBlurOrHide = () => {
      useGameStore.getState().clearHeldCombatInputs();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        useGameStore.getState().clearHeldCombatInputs();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlurOrHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlurOrHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
  const showOvertime = isOvertime && status === 'fighting';
  const waveProgressPct = showOvertime ? 100 : waveProgressBucket;
  const bossHpPct = Math.min(100, Math.max(0, (bossHp / Math.max(1, bossMaxHp)) * 100));
  const hpPct = Math.min(100, Math.max(0, (playerHp / Math.max(1, playerMaxHp)) * 100));
  const shieldPct = Math.min(100, Math.max(0, (playerShield / Math.max(1, playerMaxHp)) * 100));

  // Delayed shining-gold damage ghost bars (instant on heal/reset or under reducedMotion)
  const [playerGhostPct, setPlayerGhostPct] = useState(hpPct);
  const [bossGhostPct, setBossGhostPct] = useState(bossHpPct);

  useEffect(() => {
    if (reducedMotion || hpPct >= playerGhostPct) {
      setPlayerGhostPct(hpPct);
      return;
    }
    const timer = window.setTimeout(() => setPlayerGhostPct(hpPct), 150);
    return () => window.clearTimeout(timer);
  }, [hpPct, playerGhostPct, reducedMotion]);

  useEffect(() => {
    if (reducedMotion || (!isBossWave && !isMidBossWave) || bossHpPct >= bossGhostPct) {
      setBossGhostPct(bossHpPct);
      return;
    }
    const timer = window.setTimeout(() => setBossGhostPct(bossHpPct), 150);
    return () => window.clearTimeout(timer);
  }, [bossHpPct, bossGhostPct, isBossWave, isMidBossWave, reducedMotion]);

  const showResultOverlay =
    !isBagOpen &&
    !isRoadForkOpen &&
    !showRunSummary &&
    (status === 'defeated' || (status === 'wave_clear' && !hasAliveEnemy));
  const showDesktopBetweenWavesCta =
    isBagOpen && !isRoadForkOpen && (status === 'wave_clear' || status === 'defeated');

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
            {isBossWave || isMidBossWave ? (
              <div
                className="boss-bar-row"
                role="status"
                aria-label={isMidBossWave ? 'Mid-Boss Champion status' : 'Boss fight status'}
              >
                <span
                  className={`boss-fight-badge ${
                    isMidBossWave ? 'boss-fight-badge--champion' : ''
                  }`}
                >
                  {isMidBossWave
                    ? `★ CHAMPION • W${waveNumber}/${biome.wavesPerRun}`
                    : `BOSS FIGHT${bossEnraged ? ' • ENRAGED' : ''}`}
                </span>
                <div className="boss-hp-track">
                  <div
                    className="boss-hp-ghost"
                    style={{ width: `${Math.max(bossHpPct, bossGhostPct)}%` }}
                    aria-hidden="true"
                  />
                  <div
                    className={`boss-hp-fill ${bossEnraged ? 'boss-hp-fill--enraged' : ''}`}
                    style={{ width: `${bossHpPct}%` }}
                  />
                  <span className="boss-hp-label">
                    {bossName} • {bossHp}/{bossMaxHp}
                  </span>
                </div>
                <AudioToggleButton />
                <button
                  type="button"
                  className="hud-settings-btn"
                  onClick={() => openSettings(true)}
                  aria-label="Open Settings"
                  title="Settings & Keybinds"
                >
                  ⚙
                </button>
                <button
                  type="button"
                  className="hud-menu-btn"
                  onClick={() => returnToTitle()}
                  title="Return to Road Select"
                >
                  Menu
                </button>
              </div>
            ) : (
              <div className="wave-bar-row">
                <span className="wave-badge">
                  {waveNumber >= ENDLESS_START_WAVE
                    ? `ENDLESS • W${waveNumber}`
                    : `${biome.name.toUpperCase()} • W${waveNumber}/${biome.wavesPerRun}`}
                  {ascensionLevel > 0 ? ` • A${ascensionLevel}` : ''}
                </span>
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
                  <span className="wave-timer-text">{remainingTenthSec.toFixed(1)}s</span>
                )}
                <span className="wave-ko-pill">KO {enemiesDefeated}</span>
                <AudioToggleButton />
                <button
                  type="button"
                  className="hud-settings-btn"
                  onClick={() => openSettings(true)}
                  aria-label="Open Settings"
                  title="Settings & Keybinds"
                >
                  ⚙
                </button>
                <button
                  type="button"
                  className="hud-menu-btn"
                  onClick={() => returnToTitle()}
                  title="Return to Road Select"
                >
                  Menu
                </button>
              </div>
            )}

            <div className="player-vitals-row">
              <div className="hp-bar-shell" aria-label="Player health and shield">
                <div
                  className="hp-bar-ghost"
                  style={{ width: `${Math.max(hpPct, playerGhostPct)}%` }}
                  aria-hidden="true"
                />
                <div className="hp-bar-fill" style={{ width: `${hpPct}%` }} />
                {playerShield > 0 && (
                  <div className="shield-bar-fill" style={{ width: `${shieldPct}%` }} />
                )}
                <span className="hp-bar-label">
                  HP {playerHp}/{playerMaxHp}
                  {playerShield > 0 ? ` (+${playerShield} SHD)` : ''}
                </span>
              </div>

              <div className="loadout-stat-pills" aria-label="Active loadout stats">
                <span className="hud-stat-pill">ATK {totalAttackDamage}</span>
                <span className="hud-stat-pill">CRIT {critChancePct}%</span>
                <span className="hud-stat-pill">DEF {totalDefendWindowMs}ms</span>
              </div>
            </div>

            <CompanionBar />

            {onboardingCue && (
              <div
                className={`onboarding-cue onboarding-cue--${onboardingCue}`}
                role="status"
              >
                <span>
                  {onboardingCue === 'block_only'
                    ? 'Tip: HOLD Defend to Block incoming cyan attacks!'
                    : 'Tip: TAP Defend late to Dodge crimson unblockables!'}
                </span>
                <button
                  type="button"
                  className="onboarding-cue-dismiss"
                  onClick={() => setOnboardingCue(null)}
                  aria-label="Dismiss tip"
                >
                  ×
                </button>
              </div>
            )}

            {isCombatPaused && !isBagOpen && status === 'fighting' && (
              <div className="combat-paused-badge">PAUSED</div>
            )}
          </div>
        </div>

        {/* Floating Left/Right Thumb Clusters & Center Bag Pill */}
        <CombatHUD />

        {/* Desktop Beside-Drawer Next Wave / Retry CTA */}
        {showDesktopBetweenWavesCta && (
          <div className="desktop-wave-cta-panel" role="region" aria-label="Wave progression">
            <p className="desktop-wave-cta-kicker">
              {status === 'wave_clear'
                ? `Wave ${waveNumber} Cleared`
                : `Defeated on Wave ${waveNumber}`}
            </p>
            <p className="desktop-wave-cta-sub">
              {selectedRoadChoiceTitle
                ? `Path locked: ${selectedRoadChoiceTitle}. Launch when ready.`
                : 'Merge loot & arrange your pack, then launch back into combat at full HP.'}
            </p>
            {status === 'wave_clear' ? (
              <button
                type="button"
                className="desktop-wave-cta-btn"
                onClick={() => requestStartNextWave()}
              >
                Start Wave {waveNumber + 1} ▸
              </button>
            ) : (
              <button
                type="button"
                className="desktop-wave-cta-btn desktop-wave-cta-btn--retry"
                onClick={() => restartWave()}
              >
                Retry Wave {waveNumber} ↻
              </button>
            )}
          </div>
        )}

        {/* Minimal Wave Clear / Defeat Overlay (when Backpack is closed) */}
        {showResultOverlay && (
          <div className="wave-result-overlay" role="dialog" aria-label="Wave status">
            <div className={`wave-result-card wave-result-card--${status}`}>
              <h2 className="wave-result-title">
                {status === 'wave_clear'
                  ? `Wave ${waveNumber} Cleared!`
                  : `Defeated on Wave ${waveNumber}`}
              </h2>
              <p className="wave-result-sub">
                Enemies Defeated: {enemiesDefeated} • Loadout ATK {totalAttackDamage}
              </p>
              <div className="wave-result-actions">
                <button
                  type="button"
                  className="wave-result-btn wave-result-btn--secondary"
                  onClick={() => toggleBag(true)}
                >
                  {status === 'defeated' ? 'Manage Bag First' : 'Open Backpack'}
                </button>
                {status === 'wave_clear' ? (
                  <button
                    type="button"
                    className="wave-result-btn wave-result-btn--primary"
                    onClick={() => requestStartNextWave()}
                  >
                    Start Wave {waveNumber + 1} ▸
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="wave-result-btn wave-result-btn--primary"
                      onClick={() => restartWave()}
                    >
                      Retry Wave ↻
                    </button>
                    <button
                      type="button"
                      className="wave-result-btn wave-result-btn--danger"
                      onClick={() => endRunToSummary()}
                    >
                      End Run
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
