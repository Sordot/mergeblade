import { Suspense, lazy, useEffect } from 'react';
import { spriteAtlas } from './assets/sprites';
import { playCombatHaptics } from './audio/haptics';
import { sfx } from './audio/sfx';
import { isUiThemeUnlocked } from './engine';
import { subscribeCombatEvents, useGameStore } from './store/gameStore';
import { BackpackDrawer } from './ui/BackpackDrawer';
import { ChestRevealOverlay } from './ui/ChestRevealOverlay';
import { CombatViewport } from './ui/CombatViewport';
import { RunSummaryModal } from './ui/RunSummaryModal';
import { SandboxToolbar } from './ui/SandboxToolbar';
import { TitleScreen } from './ui/TitleScreen';

const LazySettingsModal = lazy(() =>
  import('./ui/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);

export function App() {
  const screen = useGameStore((state) => state.screen);
  const isSettingsOpen = useGameStore((state) => state.isSettingsOpen);
  const devModeEnabled = useGameStore((state) => state.devModeEnabled);
  const toastMessage = useGameStore((state) => state.toastMessage);
  const clearToast = useGameStore((state) => state.clearToast);
  const meta = useGameStore((state) => state.meta);
  const uiTheme = useGameStore((state) => state.settings.uiTheme);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const effectiveTheme = isUiThemeUnlocked(meta, uiTheme) ? uiTheme : 'twilight_slate';

  useEffect(() => {
    void spriteAtlas.preloadAll();

    const unlockAudio = () => {
      sfx.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    const unsubscribeAudio = subscribeCombatEvents((events) => {
      sfx.playCombatEvents(events);
      playCombatHaptics(events);
    });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      unsubscribeAudio();
    };
  }, []);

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
        {devModeEnabled && screen === 'playing' && <SandboxToolbar />}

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
              <BackpackDrawer />
              <ChestRevealOverlay />
              <RunSummaryModal />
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
