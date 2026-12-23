import { useEffect } from 'react';
import { useGameStore } from './store/gameStore';
import { BackpackDrawer } from './ui/BackpackDrawer';
import { CombatViewport } from './ui/CombatViewport';
import { SandboxToolbar } from './ui/SandboxToolbar';
import './ui/styles.css';

export function App() {
  const toastMessage = useGameStore((state) => state.toastMessage);
  const clearToast = useGameStore((state) => state.clearToast);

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
        <SandboxToolbar />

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

          <CombatViewport />
          <BackpackDrawer />
        </div>
      </main>
    </div>
  );
}

export default App;
