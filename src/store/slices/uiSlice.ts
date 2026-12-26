import { sfx } from '../../audio/sfx';
import { clearPlayerHeldInputs } from '../../engine';
import {
  DEFAULT_KEYBINDS,
  normalizeKeybindToken,
  saveUserSettings,
  type KeybindAction,
  type UserSettings,
} from '../persistence';
import {
  applyRuntimeSettings,
  type StoreGet,
  type StoreSet,
  type UiSliceActions,
} from './types';

export function createUiSlice(set: StoreSet, get: StoreGet): UiSliceActions {
  return {
    returnToTitle: () => {
      const state = get();
      set({
        screen: 'title',
        showRunSummary: false,
        isBagOpen: false,
        isRoadForkOpen: false,
        isCombatPaused: true,
        pendingChestReveal: null,
        combat: clearPlayerHeldInputs(state.combat),
      });
    },

    setDevMode: (enabled) => set({ devModeEnabled: Boolean(enabled) }),

    openSettings: (open) =>
      set((state) => {
        const nextOpen = open !== undefined ? open : !state.isSettingsOpen;
        return {
          isSettingsOpen: nextOpen,
          isCombatPaused: nextOpen || state.isBagOpen || state.isManualPaused,
          combat: nextOpen ? clearPlayerHeldInputs(state.combat) : state.combat,
        };
      }),

    updateSettings: (patch) =>
      set((state) => {
        const nextSettings: UserSettings = {
          ...state.settings,
          ...patch,
          version: state.settings.version,
          keybinds: state.settings.keybinds,
        };
        saveUserSettings(nextSettings);
        applyRuntimeSettings(nextSettings);
        return { settings: nextSettings };
      }),

    setKeybind: (action, rawKey) => {
      const normalized = normalizeKeybindToken(rawKey);
      if (!normalized) return false;
      const state = get();
      const nextKeybinds = { ...state.settings.keybinds };
      const previousKeyForAction = nextKeybinds[action];

      // Swap gracefully if another action already uses this key so no key is duplicated
      for (const key of Object.keys(nextKeybinds) as KeybindAction[]) {
        if (key !== action && nextKeybinds[key] === normalized) {
          nextKeybinds[key] = previousKeyForAction;
        }
      }
      nextKeybinds[action] = normalized;

      const nextSettings: UserSettings = {
        ...state.settings,
        keybinds: nextKeybinds,
      };
      saveUserSettings(nextSettings);
      set({ settings: nextSettings });
      return true;
    },

    resetKeybinds: () =>
      set((state) => {
        const nextSettings: UserSettings = {
          ...state.settings,
          keybinds: { ...DEFAULT_KEYBINDS },
        };
        saveUserSettings(nextSettings);
        return {
          settings: nextSettings,
          toastMessage: 'Keybinds reset to defaults.',
        };
      }),

    setToastMessage: (message) => set({ toastMessage: message }),

    toggleBag: (open) =>
      set((state) => {
        const nextBagOpen = open !== undefined ? open : !state.isBagOpen;
        const inActiveCombat =
          state.combat.status === 'fighting' || state.combat.status === 'wave_outro';

        // Between-waves-only backpack rule: reject opening the bag during active combat
        if (nextBagOpen && inActiveCombat) {
          return state;
        }

        return {
          isBagOpen: nextBagOpen,
          isRoadForkOpen: nextBagOpen ? false : state.isRoadForkOpen,
          isCombatPaused: nextBagOpen || state.isManualPaused || state.isSettingsOpen,
          combat: nextBagOpen ? clearPlayerHeldInputs(state.combat) : state.combat,
        };
      }),

    requestStartNextWave: () => {
      const state = get();
      if (state.combat.status !== 'wave_clear') {
        return;
      }

      if (state.roadChoices.length > 0 && !state.selectedRoadChoice) {
        set({
          isBagOpen: false,
          isRoadForkOpen: true,
          isCombatPaused: true,
          combat: clearPlayerHeldInputs(state.combat),
        });
        return;
      }

      state.startNextWave();
    },

    closeRoadFork: (openBag = false) =>
      set((state) => ({
        isRoadForkOpen: false,
        isBagOpen: openBag && state.combat.status === 'wave_clear' ? true : state.isBagOpen,
        isCombatPaused:
          (openBag && state.combat.status === 'wave_clear') ||
          state.isBagOpen ||
          state.isManualPaused ||
          state.isSettingsOpen,
      })),

    toggleManualPause: (paused) =>
      set((state) => {
        const nextManualPaused = paused !== undefined ? paused : !state.isManualPaused;
        const nextPaused = state.isBagOpen || nextManualPaused || state.isSettingsOpen;
        return {
          isManualPaused: nextManualPaused,
          isCombatPaused: nextPaused,
          combat: nextPaused ? clearPlayerHeldInputs(state.combat) : state.combat,
        };
      }),

    selectItem: (selection) => set({ selectedItem: selection }),

    triggerInvalidShake: (source, instanceId) => {
      sfx.playInvalidDrop();
      set((state) => ({
        lastInvalidShake: {
          source,
          instanceId,
          seq: (state.lastInvalidShake?.seq ?? 0) + 1,
        },
      }));
    },

    clearLastMergeEffect: () => set({ lastMergeEffect: null }),

    clearLastPlacedEffect: () => set({ lastPlacedEffect: null }),

    dismissCompanionReveal: () =>
      set((state) => {
        const reveal = state.pendingCompanionReveal;
        return {
          pendingCompanionReveal: null,
          lastCompanionFuse: reveal?.wasFused
            ? {
                instanceId: reveal.companion.instanceId,
                newLevel: reveal.newLevel,
                timestamp: Date.now(),
              }
            : state.lastCompanionFuse,
        };
      }),

    clearLastCompanionFuse: () => set({ lastCompanionFuse: null }),

    clearToast: () => set({ toastMessage: null }),

    collectChestRewards: () =>
      set((state) => ({
        pendingChestReveal: null,
        isBagOpen: state.combat.status === 'wave_clear' ? true : state.isBagOpen,
      })),
  };
}
