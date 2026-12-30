import { sfx } from '../../audio/sfx';
import { clearPlayerHeldInputs } from '../../engine';
import { getLiveCombatState, setLiveCombatState } from '../liveCombat';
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
      const cleared = clearPlayerHeldInputs(getLiveCombatState(state.combat));
      setLiveCombatState(cleared, true);
      set({
        screen: 'title',
        showRunSummary: false,
        isBagOpen: false,
        isMobileStatsOpen: false,
        previewLoadoutDelta: null,
        isRoadForkOpen: false,
        isCombatPaused: true,
        pendingChestReveal: null,
        combat: cleared,
      });
    },

    setDevMode: (enabled) => set({ devModeEnabled: Boolean(enabled) }),

    openSettings: (open) =>
      set((state) => {
        const nextOpen = open !== undefined ? open : !state.isSettingsOpen;
        const live = getLiveCombatState(state.combat);
        const nextCombat = nextOpen ? clearPlayerHeldInputs(live) : live;
        setLiveCombatState(nextCombat, true);
        return {
          isSettingsOpen: nextOpen,
          isMobileStatsOpen: nextOpen ? false : state.isMobileStatsOpen,
          isCombatPaused: nextOpen || state.isBagOpen || state.isManualPaused,
          combat: nextCombat,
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
        const live = getLiveCombatState(state.combat);
        const inActiveCombat = live.status === 'fighting' || live.status === 'wave_outro';

        // Between-waves-only backpack rule: reject opening the bag during active combat
        if (nextBagOpen && inActiveCombat) {
          return state;
        }
        if (nextBagOpen === state.isBagOpen) {
          return state;
        }

        const nextCombat = nextBagOpen ? clearPlayerHeldInputs(live) : live;
        setLiveCombatState(nextCombat, true);
        sfx.playBagToggle(nextBagOpen);
        return {
          isBagOpen: nextBagOpen,
          isMobileStatsOpen: false,
          previewLoadoutDelta: nextBagOpen ? state.previewLoadoutDelta : null,
          isRoadForkOpen: nextBagOpen ? false : state.isRoadForkOpen,
          isCombatPaused: nextBagOpen || state.isManualPaused || state.isSettingsOpen,
          combat: nextCombat,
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
          isMobileStatsOpen: false,
          previewLoadoutDelta: null,
          isRoadForkOpen: true,
          isCombatPaused: true,
          combat: clearPlayerHeldInputs(state.combat),
        });
        return;
      }

      set({ isMobileStatsOpen: false, previewLoadoutDelta: null });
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
        const live = getLiveCombatState(state.combat);
        const nextCombat = nextPaused ? clearPlayerHeldInputs(live) : live;
        setLiveCombatState(nextCombat, true);
        return {
          isManualPaused: nextManualPaused,
          isMobileStatsOpen: nextManualPaused ? false : state.isMobileStatsOpen,
          isCombatPaused: nextPaused,
          combat: nextCombat,
        };
      }),

    toggleMobileStats: (open) =>
      set((state) => ({
        isMobileStatsOpen: open !== undefined ? open : !state.isMobileStatsOpen,
      })),

    setPreviewLoadoutDelta: (delta) =>
      set((state) => (state.previewLoadoutDelta === delta ? state : { previewLoadoutDelta: delta })),

    selectItem: (selection) => set({ selectedItem: selection }),

    triggerInvalidShake: (source, instanceId) => {
      sfx.playItemInvalidDrop();
      set((state) => ({
        lastInvalidShake: {
          source,
          instanceId,
          seq: (state.lastInvalidShake?.seq ?? 0) + 1,
        },
      }));
    },

    clearLastMergeEffect: () => set({ lastMergeEffect: null, activeMergeEffects: [] }),

    dismissMergeEffect: (effectId) =>
      set((state) => {
        const remaining = state.activeMergeEffects.filter((fx) => fx.id !== effectId);
        return {
          activeMergeEffects: remaining,
          lastMergeEffect:
            state.lastMergeEffect?.id === effectId
              ? (remaining[remaining.length - 1] ?? null)
              : state.lastMergeEffect,
        };
      }),

    clearLastPlacedEffect: () => set({ lastPlacedEffect: null }),

    dismissCompanionReveal: () =>
      set((state) => {
        const reveal = state.pendingCompanionReveal;
        return {
          pendingCompanionReveal: null,
          lastCompanionFuse: reveal
            ? {
                instanceId: reveal.companion.instanceId,
                newLevel: reveal.newLevel,
                wasFused: reveal.wasFused,
                role: reveal.companion.type,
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
