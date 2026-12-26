import { useEffect } from 'react';
import { spriteAtlas } from './assets/sprites';
import { playCombatHaptics } from './audio/haptics';
import { sfx } from './audio/sfx';
import { subscribeCombatEvents, useGameStore } from './store/gameStore';
import { BackpackDrawer } from './ui/BackpackDrawer';
import { ChestRevealOverlay } from './ui/ChestRevealOverlay';
import { CombatViewport } from './ui/CombatViewport';
import { RunSummaryModal } from './ui/RunSummaryModal';
import { SandboxToolbar } from './ui/SandboxToolbar';
import { SettingsModal } from './ui/SettingsModal';
import { TitleScreen } from './ui/TitleScreen';
import './ui/styles.css';

export function App() {
  const screen = useGameStore((state) => state.screen);
  const devModeEnabled = useGameStore((state) => state.devModeEnabled);
  const toastMessage = useGameStore((state) => state.toastMessage);
  const clearToast = useGameStore((state) => state.clearToast);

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
    <div className="app-viewport">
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
          <SettingsModal />
        </div>
      </main>
    </div>
  );
}

export default App;
