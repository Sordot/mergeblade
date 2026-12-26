import { useEffect, useState } from 'react';
import { bgm } from '../audio/bgm';
import { sfx, type AudioSettings } from '../audio/sfx';
import { useGameStore } from '../store/gameStore';

export function AudioToggleButton() {
  const [settings, setSettings] = useState<AudioSettings>(() => sfx.getSettings());

  useEffect(() => {
    return sfx.subscribe((next) => setSettings(next));
  }, []);

  const icon = settings.muted
    ? '🔇'
    : settings.volume >= 0.7
      ? '🔊'
      : '🔉';
  const label = settings.muted
    ? 'Master Audio Muted (click to cycle volume)'
    : `Master Audio ${Math.round(settings.volume * 100)}% (click to cycle or mute)`;

  return (
    <button
      type="button"
      className={`audio-toggle-btn ${settings.muted ? 'audio-toggle-btn--muted' : ''}`}
      onClick={() => {
        sfx.unlock();
        bgm.unlock();
        const next = sfx.cycleVolume();
        useGameStore.getState().updateSettings({
          sfxVolume: next.volume,
          muted: next.muted,
        });
      }}
      aria-label={label}
      title={label}
    >
      <span aria-hidden="true">{icon}</span>
      <span className="audio-toggle-vol">
        {settings.muted ? 'OFF' : `${Math.round(settings.volume * 100)}%`}
      </span>
    </button>
  );
}
