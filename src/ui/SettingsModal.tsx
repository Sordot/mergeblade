import { useEffect, useState } from 'react';
import { bgm } from '../audio/bgm';
import { sfx } from '../audio/sfx';
import { UI_THEMES, isUiThemeUnlocked, type UiThemeId } from '../engine';
import { useGameStore } from '../store/gameStore';
import {
  exportSaveBundle,
  formatKeybindLabel,
  type KeybindAction,
} from '../store/persistence';

const THEME_SWATCHES: Readonly<Record<UiThemeId, [string, string, string]>> = {
  twilight_slate: ['#110b1c', '#2a1d44', '#f5c84c'],
  gilded_forge: ['#19100b', '#3f2818', '#fbbf24'],
  obsidian_citadel: ['#12081c', '#3a1a52', '#f43f5e'],
};

const KEYBIND_ROWS: readonly { action: KeybindAction; label: string; hint: string }[] = [
  { action: 'attack', label: 'Attack (Tap)', hint: 'Discrete melee strike (65ms buffer)' },
  { action: 'defend', label: 'Defend (Tap)', hint: 'Time your tap on the golden gleam to Perfect Defend' },
  { action: 'special', label: 'Special Skill', hint: 'Heavy weapon strike (100% charge)' },
  { action: 'ultimate', label: 'Ultimate Burst', hint: 'Finisher & armor breaker' },
  { action: 'backpack', label: 'Toggle Backpack', hint: 'Open/close bag between waves' },
];

export function SettingsModal() {
  const isSettingsOpen = useGameStore((state) => state.isSettingsOpen);
  const settings = useGameStore((state) => state.settings);
  const meta = useGameStore((state) => state.meta);
  const openSettings = useGameStore((state) => state.openSettings);
  const updateSettings = useGameStore((state) => state.updateSettings);
  const setKeybind = useGameStore((state) => state.setKeybind);
  const resetKeybinds = useGameStore((state) => state.resetKeybinds);
  const importSaveData = useGameStore((state) => state.importSaveData);
  const resetAllProgress = useGameStore((state) => state.resetAllProgress);
  const setToastMessage = useGameStore((state) => state.setToastMessage);

  const [listeningAction, setListeningAction] = useState<KeybindAction | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Reset transient UI sub-states when modal closes
  useEffect(() => {
    if (!isSettingsOpen) {
      setListeningAction(null);
      setExportJson(null);
      setImportOpen(false);
      setImportDraft('');
      setImportError(null);
      setConfirmReset(false);
    }
  }, [isSettingsOpen]);

  // Capture custom desktop keybind presses when remapping
  useEffect(() => {
    if (!isSettingsOpen || !listeningAction) return;

    const handleCapture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setListeningAction(null);
        return;
      }

      const rawToken = event.code === 'Space' ? 'Space' : event.key;
      const ok = setKeybind(listeningAction, rawToken);
      if (ok) {
        sfx.playUiSlabClick('primary');
        setListeningAction(null);
      } else {
        setToastMessage('That key cannot be bound — try a letter, number, Space, Shift, or Arrow key.');
      }
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [isSettingsOpen, listeningAction, setKeybind, setToastMessage]);

  // Close modal with Escape when not actively listening for a keybind
  useEffect(() => {
    if (!isSettingsOpen || listeningAction) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        openSettings(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isSettingsOpen, listeningAction, openSettings]);

  if (!isSettingsOpen) {
    return null;
  }

  const handleExportSave = async () => {
    const json = exportSaveBundle(meta, settings);
    setExportJson(json);
    setImportOpen(false);
    setImportError(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json);
        setToastMessage('Save JSON copied to clipboard!');
      } else {
        setToastMessage('Save JSON generated below — copy to back up.');
      }
    } catch {
      setToastMessage('Save JSON generated below — copy to back up.');
    }
  };

  const handleApplyImport = () => {
    const res = importSaveData(importDraft);
    if (!res.ok) {
      setImportError(res.error ?? 'Could not import save data.');
      return;
    }
    sfx.playMergeChime('epic');
    setImportError(null);
    setImportDraft('');
    setImportOpen(false);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Accessibility"
      onClick={() => {
        sfx.playUiSlabClick('close');
        openSettings(false);
      }}
    >
      <div className="settings-modal-card" onClick={(e) => e.stopPropagation()}>
        <header className="camp-modal-header">
          <div>
            <h2 className="camp-modal-title">⚙ Settings & Accessibility</h2>
            <p className="camp-modal-sub">
              Customize readability, haptics, audio, desktop keybinds, and local saves.
            </p>
          </div>
          <button
            type="button"
            className="camp-close-btn"
            onClick={() => {
              sfx.playUiSlabClick('close');
              openSettings(false);
            }}
            aria-label="Close Settings"
          >
            ×
          </button>
        </header>

        <div className="obsidian-divider" aria-hidden="true" />

        {/* Accessibility & Audio */}
        <section className="settings-section" aria-label="Accessibility and Audio">
          <h3 className="settings-section-title">Accessibility & Audio</h3>

          <label className="settings-toggle-row">
            <div>
              <span className="settings-row-label">Reduced Motion</span>
              <span className="settings-row-desc">
                Softens screen shake, hit flashes, and reduces weather particle density.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => {
                sfx.playUiSlabClick('tab');
                updateSettings({ reducedMotion: e.target.checked });
              }}
            />
          </label>

          <label className="settings-toggle-row">
            <div>
              <span className="settings-row-label">High-Contrast Telegraphs</span>
              <span className="settings-row-desc">
                Adds crisp obsidian backing, thicker reticle geometry, and text status tags
                (BRN/CHL/BLD/SHK).
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.highContrastTelegraphs}
              onChange={(e) => {
                sfx.playUiSlabClick('tab');
                updateSettings({ highContrastTelegraphs: e.target.checked });
              }}
            />
          </label>

          <label className="settings-toggle-row">
            <div>
              <span className="settings-row-label">Mobile Haptics</span>
              <span className="settings-row-desc">
                Tactile vibration feedback on hits, Perfect Defends, and Boss enrages.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.hapticsEnabled}
              onChange={(e) => {
                sfx.playUiSlabClick('tab');
                updateSettings({ hapticsEnabled: e.target.checked });
              }}
            />
          </label>

          <div className="settings-audio-row">
            <label className="settings-mute-check">
              <input
                type="checkbox"
                checked={settings.muted}
                onChange={(e) => {
                  sfx.unlock();
                  bgm.unlock();
                  updateSettings({ muted: e.target.checked });
                }}
              />
              <span>Mute SFX</span>
            </label>

            <div className="settings-volume-wrap">
              <span className="settings-row-label">
                SFX Volume: {Math.round(settings.sfxVolume * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.sfxVolume * 100)}
                onChange={(e) => {
                  sfx.unlock();
                  bgm.unlock();
                  const vol = Number(e.target.value) / 100;
                  updateSettings({
                    sfxVolume: vol,
                    muted: vol <= 0 ? true : settings.muted && vol <= 0,
                  });
                }}
                aria-label="SFX Volume"
              />
            </div>
          </div>

          <div className="settings-audio-row">
            <label className="settings-mute-check">
              <input
                type="checkbox"
                checked={settings.bgmMuted}
                onChange={(e) => {
                  sfx.unlock();
                  bgm.unlock();
                  updateSettings({ bgmMuted: e.target.checked });
                }}
              />
              <span>Mute Music</span>
            </label>

            <div className="settings-volume-wrap">
              <span className="settings-row-label">
                Music Volume: {Math.round(settings.bgmVolume * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.bgmVolume * 100)}
                onChange={(e) => {
                  sfx.unlock();
                  bgm.unlock();
                  const vol = Number(e.target.value) / 100;
                  updateSettings({
                    bgmVolume: vol,
                    bgmMuted: vol <= 0 ? true : false,
                  });
                }}
                aria-label="Music Volume"
              />
            </div>
          </div>
        </section>

        {/* Unlockable Cosmetic UI Themes (Zero Power Creep) */}
        <section className="settings-section" aria-label="Cosmetic UI Themes">
          <div className="settings-section-head">
            <h3 className="settings-section-title">Cosmetic UI Theme</h3>
            <span className="settings-row-desc">
              {meta.unlockedFeatIds.length}/8 Mastery Feats Unlocked
            </span>
          </div>
          <div className="theme-selector-grid">
            {UI_THEMES.map((theme) => {
              const unlocked = isUiThemeUnlocked(meta, theme.id);
              const active = settings.uiTheme === theme.id;
              const swatches = THEME_SWATCHES[theme.id];
              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={!unlocked}
                  className={`theme-option-btn ${active ? 'theme-option-btn--active' : ''} ${
                    !unlocked ? 'theme-option-btn--locked' : ''
                  }`}
                  onClick={() => {
                    updateSettings({ uiTheme: theme.id });
                    sfx.playUiSlabClick('tab');
                  }}
                >
                  <span className="theme-swatch-row" aria-hidden="true">
                    {swatches.map((color, idx) => (
                      <span
                        key={idx}
                        className="theme-swatch-dot"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                  <span className="theme-option-name">{theme.name}</span>
                  <span className="theme-option-meta">
                    {unlocked
                      ? active
                        ? theme.requiredFeats === 0
                          ? 'Active • Default'
                          : 'Active'
                        : theme.requiredFeats === 0
                          ? 'Default'
                          : 'Unlocked'
                      : `🔒 ${theme.requiredFeats} Feats`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Custom Desktop Keybinds */}
        <section className="settings-section" aria-label="Desktop Keybinds">
          <div className="settings-section-head">
            <h3 className="settings-section-title">Desktop Keybinds</h3>
            <button
              type="button"
              className="settings-small-btn"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                setListeningAction(null);
                resetKeybinds();
              }}
            >
              Reset Defaults
            </button>
          </div>

          <div className="keybind-list">
            {KEYBIND_ROWS.map((row) => {
              const isListening = listeningAction === row.action;
              return (
                <div key={row.action} className="keybind-row">
                  <div>
                    <span className="settings-row-label">{row.label}</span>
                    <span className="settings-row-desc">{row.hint}</span>
                  </div>
                  <button
                    type="button"
                    className={`keybind-btn ${isListening ? 'keybind-btn--listening' : ''}`}
                    onClick={() => {
                      sfx.playUiSlabClick('secondary');
                      setListeningAction(isListening ? null : row.action);
                    }}
                  >
                    {isListening
                      ? 'Press a key...'
                      : formatKeybindLabel(settings.keybinds[row.action])}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Save Management */}
        <section className="settings-section" aria-label="Save Data Management">
          <h3 className="settings-section-title">Save Data</h3>

          <div className="settings-save-actions">
            <button
              type="button"
              className="settings-action-btn"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                void handleExportSave();
              }}
            >
              Export Save JSON
            </button>
            <button
              type="button"
              className="settings-action-btn"
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                setImportOpen((prev) => !prev);
                setExportJson(null);
                setImportError(null);
              }}
            >
              {importOpen ? 'Cancel Import' : 'Import Save JSON'}
            </button>
          </div>

          {exportJson && (
            <div className="settings-save-box">
              <textarea
                className="settings-save-textarea"
                readOnly
                value={exportJson}
                rows={4}
                aria-label="Exported save JSON"
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>
          )}

          {importOpen && (
            <div className="settings-save-box">
              <textarea
                className="settings-save-textarea"
                placeholder="Paste exported Mergeblade save JSON here..."
                value={importDraft}
                onChange={(e) => {
                  setImportDraft(e.target.value);
                  setImportError(null);
                }}
                rows={4}
                aria-label="Paste save JSON to import"
              />
              {importError && <p className="settings-error-text">{importError}</p>}
              <button
                type="button"
                className="settings-apply-btn"
                onClick={handleApplyImport}
                disabled={!importDraft.trim()}
              >
                Validate & Apply Import
              </button>
            </div>
          )}

          <div className="settings-danger-zone">
            {!confirmReset ? (
              <button
                type="button"
                className="settings-danger-btn"
                onClick={() => {
                  sfx.playUiSlabClick('secondary');
                  setConfirmReset(true);
                }}
              >
                Reset All Progress...
              </button>
            ) : (
              <div className="settings-confirm-row">
                <span className="settings-danger-label">
                  Erase all Ascension Keys, unlocks, and Daily history?
                </span>
                <div className="settings-confirm-btns">
                  <button
                    type="button"
                    className="settings-small-btn"
                    onClick={() => {
                      sfx.playUiSlabClick('close');
                      setConfirmReset(false);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="settings-danger-btn settings-danger-btn--confirm"
                    onClick={() => {
                      sfx.playUiSlabClick('secondary');
                      resetAllProgress();
                      setConfirmReset(false);
                    }}
                  >
                    Confirm Reset
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
