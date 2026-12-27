import { useEffect, useState } from 'react';
import { bgm } from '../audio/bgm';
import { sfx, type AudioSettings } from '../audio/sfx';
import { useGameStore } from '../store/gameStore';

interface AudioToggleButtonProps {
  variant?: 'hud' | 'menu';
}

export function AudioToggleButton({ variant = 'hud' }: AudioToggleButtonProps) {
  const [settings, setSettings] = useState<AudioSettings>(() => sfx.getSettings());

  useEffect(() => {
    return sfx.subscribe((next) => setSettings(next));
  }, []);

  const handleClick = () => {
    sfx.unlock();
    bgm.unlock();
    const next = sfx.cycleVolume();
    useGameStore.getState().updateSettings({
      sfxVolume: next.volume,
      muted: next.muted,
    });
  };

  const label = settings.muted
    ? 'Master Audio Muted (click to cycle volume)'
    : `Master Audio ${Math.round(settings.volume * 100)}% (click to cycle or mute)`;

  if (variant === 'menu') {
    return (
      <button
        type="button"
        className={`menu-btn-obsidian menu-audio-slab ${
          settings.muted ? 'menu-audio-slab--muted' : ''
        }`}
        onClick={handleClick}
        aria-label={label}
        title={label}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" />
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          {settings.muted ? (
            <>
              <line x1="22" y1="9" x2="16" y2="15" />
              <line x1="16" y1="9" x2="22" y2="15" />
            </>
          ) : (
            <>
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              {settings.volume >= 0.7 && <path d="M19.1 5a9.8 9.8 0 0 1 0 14" />}
            </>
          )}
        </svg>
      </button>
    );
  }

  const icon = settings.muted ? '🔇' : settings.volume >= 0.7 ? '🔊' : '🔉';

  return (
    <button
      type="button"
      className={`audio-toggle-btn ${settings.muted ? 'audio-toggle-btn--muted' : ''}`}
      onClick={handleClick}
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
