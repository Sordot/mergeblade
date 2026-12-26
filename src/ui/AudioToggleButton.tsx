import { useEffect, useState } from 'react';
import { sfx, type AudioSettings } from '../audio/sfx';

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
    ? 'Audio Muted (click to cycle volume)'
    : `Audio Volume ${Math.round(settings.volume * 100)}% (click to cycle or mute)`;

  return (
    <button
      type="button"
      className={`audio-toggle-btn ${settings.muted ? 'audio-toggle-btn--muted' : ''}`}
      onClick={() => {
        sfx.unlock();
        sfx.cycleVolume();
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
