import { useEffect, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { sfx } from '../audio/sfx';
import { useGameStore } from '../store/gameStore';

export function ChestRevealOverlay() {
  const pendingChestReveal = useGameStore((state) => state.pendingChestReveal);
  const collectChestRewards = useGameStore((state) => state.collectChestRewards);
  const [opened, setOpened] = useState(false);

  // Auto-pop chest open after 0.6s for snappy zero-friction pacing
  useEffect(() => {
    if (!pendingChestReveal) {
      setOpened(false);
      return;
    }
    setOpened(false);
    const timer = window.setTimeout(() => setOpened(true), 600);
    return () => window.clearTimeout(timer);
  }, [pendingChestReveal]);

  useEffect(() => {
    if (opened && pendingChestReveal) {
      sfx.playChestPop();
    }
  }, [opened, pendingChestReveal]);

  // Allow instant skip/collect via Space or Enter
  useEffect(() => {
    if (!pendingChestReveal) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!opened) {
          setOpened(true);
        } else {
          collectChestRewards();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [pendingChestReveal, opened, collectChestRewards]);

  if (!pendingChestReveal) return null;

  return (
    <div
      className="chest-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Wave clear reward chest"
      onClick={() => {
        if (!opened) {
          setOpened(true);
        } else {
          collectChestRewards();
        }
      }}
    >
      <div
        className={`chest-card ${opened ? 'chest-card--opened' : 'chest-card--closed'}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!opened) {
            setOpened(true);
          }
        }}
      >
        <div className="chest-emblem" aria-hidden="true">
          {opened ? '✨📦✨' : '🎁'}
        </div>
        <h2 className="chest-title">
          {opened
            ? `Wave ${pendingChestReveal.waveNumber} Spoils!`
            : `Wave ${pendingChestReveal.waveNumber} Clear Chest`}
        </h2>
        <p className="chest-sub">
          {opened
            ? `${pendingChestReveal.items.length} item${pendingChestReveal.items.length === 1 ? '' : 's'} ready in your Loot Tray`
            : 'Tap or press Space to burst open!'}
        </p>

        {opened && (
          <div className="chest-items-row">
            {pendingChestReveal.items.map((item, idx) => {
              const iconUrl = spriteAtlas.getItemIconUrl(item.archetype);
              return (
                <div
                  key={item.instanceId}
                  className={`chest-item-tile rarity--${item.rarity}`}
                  style={{ animationDelay: `${idx * 65}ms` }}
                >
                  {iconUrl && (
                    <img src={iconUrl} alt="" className="chest-item-icon" draggable={false} />
                  )}
                  <span className="chest-item-name">{item.name}</span>
                  <span className="chest-item-rarity">{item.rarity}</span>
                </div>
              );
            })}
            {pendingChestReveal.companionBoxCount > 0 && (
              <div
                className="chest-item-tile rarity--legendary"
                style={{ animationDelay: `${pendingChestReveal.items.length * 65}ms` }}
              >
                <span className="chest-box-badge" aria-hidden="true">
                  🐾
                </span>
                <span className="chest-item-name">Companion Box</span>
                <span className="chest-item-rarity">bonus</span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="chest-collect-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (!opened) {
              setOpened(true);
            } else {
              collectChestRewards();
            }
          }}
        >
          {opened ? 'Collect to Tray ▸' : 'Open Chest'}
        </button>
      </div>
    </div>
  );
}
