import { Suspense, lazy, useEffect } from 'react';
import { spriteAtlas } from './assets/sprites';
import { bgm, type BgmState } from './audio/bgm';
import { playCombatHaptics } from './audio/haptics';
import { sfx } from './audio/sfx';
import { isUiThemeUnlocked } from './engine';
import { subscribeCombatEvents, useGameStore } from './store/gameStore';
import { BackpackDrawer } from './ui/BackpackDrawer';
import { CombatViewport } from './ui/CombatViewport';
import { RoadForkBar } from './ui/RoadForkBar';
import { TitleScreen } from './ui/TitleScreen';

const LazySettingsModal = lazy(() =>
  import('./ui/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const LazyRunSummaryModal = lazy(() =>
  import('./ui/RunSummaryModal').then((m) => ({ default: m.RunSummaryModal })),
);
const LazyCompanionBoxOverlay = lazy(() =>
  import('./ui/CompanionBoxOverlay').then((m) => ({ default: m.CompanionBoxOverlay })),
);
const LazyChestRevealOverlay = lazy(() =>
  import('./ui/ChestRevealOverlay').then((m) => ({ default: m.ChestRevealOverlay })),
);
const LazySandboxToolbar = lazy(() =>
  import('./ui/SandboxToolbar').then((m) => ({ default: m.SandboxToolbar })),
);

export function App() {
  const screen = useGameStore((state) => state.screen);
  const isSettingsOpen = useGameStore((state) => state.isSettingsOpen);
  const showRunSummary = useGameStore((state) => state.showRunSummary);
  const isBagOpen = useGameStore((state) => state.isBagOpen);
  const isRoadForkOpen = useGameStore((state) => state.isRoadForkOpen);
  const combatStatus = useGameStore((state) => state.combat.status);
  const isBossWave = useGameStore((state) => state.combat.isBossWave);
  const bossEnraged = useGameStore((state) => Boolean(state.combat.enemy?.isEnraged));
  const hasChestReveal = useGameStore((state) => state.pendingChestReveal !== null);
  const hasCompanionReveal = useGameStore((state) => state.pendingCompanionReveal !== null);
  const devModeEnabled = useGameStore((state) => state.devModeEnabled);
  const toastMessage = useGameStore((state) => state.toastMessage);
  const clearToast = useGameStore((state) => state.clearToast);
  const meta = useGameStore((state) => state.meta);
  const uiTheme = useGameStore((state) => state.settings.uiTheme);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const bgmVolume = useGameStore((state) => state.settings.bgmVolume);
  const bgmMuted = useGameStore((state) => state.settings.bgmMuted);
  const masterMuted = useGameStore((state) => state.settings.muted);
  const effectiveTheme = isUiThemeUnlocked(meta, uiTheme) ? uiTheme : 'twilight_slate';

  useEffect(() => {
    void spriteAtlas.preloadAll();

    const unlockAudio = () => {
      sfx.unlock();
      bgm.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    const handleVisibility = () => {
      bgm.setHiddenSuspended(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const unsubscribeAudio = subscribeCombatEvents((events) => {
      const streak = useGameStore.getState().combat.player.defenseStreak;
      sfx.playCombatEvents(events, streak);
      playCombatHaptics(events);
    });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubscribeAudio();
    };
  }, []);

  useEffect(() => {
    bgm.applySettings({
      volume: bgmVolume,
      muted: bgmMuted,
      masterMuted,
    });
  }, [bgmVolume, bgmMuted, masterMuted]);

  useEffect(() => {
    let targetState: BgmState = 'menu';
    if (screen === 'title' || showRunSummary) {
      targetState = 'menu';
    } else if (isBagOpen || isRoadForkOpen || combatStatus === 'wave_clear') {
      targetState = 'backpack';
    } else if (isBossWave && (combatStatus === 'fighting' || combatStatus === 'wave_outro')) {
      targetState = 'boss';
    } else {
      targetState = 'combat';
    }
    bgm.setState(targetState, { bossEnraged });
  }, [screen, showRunSummary, isBagOpen, isRoadForkOpen, combatStatus, isBossWave, bossEnraged]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => {
      clearToast();
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  return (
    <div
      className="app-viewport"
      data-theme={effectiveTheme}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <main className="app-shell">
        {devModeEnabled && screen === 'playing' && (
          <Suspense fallback={null}>
            <LazySandboxToolbar />
          </Suspense>
        )}

        <div className="stage-shell">
          {toastMessage && (
            <div className="toast-banner" role="status" aria-live="polite">
              <span>{toastMessage}</span>
              <button
                type="button"
                className="toast-dismiss"
                onClick={clearToast}
                aria-label="Dismiss notification"
              >
                ×
              </button>
            </div>
          )}

          {screen === 'title' ? (
            <TitleScreen />
          ) : (
            <>
              <CombatViewport />
              <RoadForkBar />
              <BackpackDrawer />
              {hasChestReveal && (
                <Suspense fallback={null}>
                  <LazyChestRevealOverlay />
                </Suspense>
              )}
              {hasCompanionReveal && (
                <Suspense fallback={null}>
                  <LazyCompanionBoxOverlay />
                </Suspense>
              )}
              {showRunSummary && (
                <Suspense fallback={null}>
                  <LazyRunSummaryModal />
                </Suspense>
              )}
            </>
          )}

          {isSettingsOpen && (
            <Suspense fallback={null}>
              <LazySettingsModal />
            </Suspense>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
