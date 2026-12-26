import { useEffect, useMemo, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { vibrateChestBurst, vibrateLight } from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { getRarityIndex, type Rarity } from '../engine';
import { useGameStore } from '../store/gameStore';

type ChestStage = 'drop' | 'rattle' | 'burst';

const SPARK_VECTORS = [
  { sx: '-72px', sy: '-54px', delay: '0ms' },
  { sx: '-46px', sy: '-84px', delay: '30ms' },
  { sx: '0px', sy: '-92px', delay: '15ms' },
  { sx: '46px', sy: '-84px', delay: '45ms' },
  { sx: '74px', sy: '-52px', delay: '20ms' },
  { sx: '-82px', sy: '-16px', delay: '60ms' },
  { sx: '82px', sy: '-16px', delay: '50ms' },
  { sx: '24px', sy: '-68px', delay: '70ms' },
] as const;

export function ChestRevealOverlay() {
  const pendingChestReveal = useGameStore((state) => state.pendingChestReveal);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const collectChestRewards = useGameStore((state) => state.collectChestRewards);
  const [stage, setStage] = useState<ChestStage>('drop');

  const highestRarity: Rarity = useMemo(() => {
    if (!pendingChestReveal || pendingChestReveal.items.length === 0) return 'common';
    let best: Rarity = 'common';
    for (const item of pendingChestReveal.items) {
      if (getRarityIndex(item.rarity) > getRarityIndex(best)) {
        best = item.rarity;
      }
    }
    return best;
  }, [pendingChestReveal]);

  const isHighRarity =
    highestRarity === 'rare' ||
    highestRarity === 'epic' ||
    highestRarity === 'legendary' ||
    Boolean(pendingChestReveal && pendingChestReveal.companionBoxCount > 0);

  // Stage 1 -> Stage 2 -> Stage 3 automatic cadence (instant burst under reducedMotion)
  useEffect(() => {
    if (!pendingChestReveal) {
      setStage('drop');
      return;
    }
    if (reducedMotion) {
      setStage('burst');
      return;
    }
    setStage('drop');
    const rattleTimer = window.setTimeout(() => {
      setStage((curr) => (curr === 'drop' ? 'rattle' : curr));
    }, 280);
    const burstTimer = window.setTimeout(() => {
      setStage('burst');
    }, 760);

    return () => {
      window.clearTimeout(rattleTimer);
      window.clearTimeout(burstTimer);
    };
  }, [pendingChestReveal, reducedMotion]);

  // Synchronize Web Audio & mobile haptics to stage transitions
  useEffect(() => {
    if (!pendingChestReveal) return;
    if (stage === 'rattle') {
      sfx.playChestRattle();
      vibrateLight();
    } else if (stage === 'burst') {
      sfx.playChestBurst(highestRarity);
      vibrateChestBurst(isHighRarity);
    }
  }, [stage, pendingChestReveal, highestRarity, isHighRarity]);

  // Always skippable: 1st Space/Enter bursts immediately, 2nd collects to tray
  useEffect(() => {
    if (!pendingChestReveal) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (stage !== 'burst') {
          setStage('burst');
        } else {
          collectChestRewards();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [pendingChestReveal, stage, collectChestRewards]);

  if (!pendingChestReveal) return null;

  const opened = stage === 'burst';
  const chestSpriteUrl = spriteAtlas.getEnvSpriteUrl(opened ? 'chest_open' : 'chest_closed');

  const handleAdvanceOrCollect = () => {
    if (!opened) {
      setStage('burst');
    } else {
      collectChestRewards();
    }
  };

  return (
    <div
      className="chest-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Wave clear reward chest"
      onClick={handleAdvanceOrCollect}
    >
      <div
        className={[
          'chest-card',
          `chest-card--${stage}`,
          opened && isHighRarity ? 'chest-card--high-rarity' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => {
          e.stopPropagation();
          if (!opened) {
            setStage('burst');
          }
        }}
      >
        {/* Obsidian Pedestal Stage with Sprite, Rays, Dust Ring & Gold Sparks */}
        <div className="chest-stage-pedestal" aria-hidden="true">
          {stage === 'drop' && <span className="chest-dust-ring" />}
          {stage === 'rattle' && <span className="chest-keyhole-glow" />}
          {opened && (
            <>
              <span className="chest-light-rays" />
              {SPARK_VECTORS.map((spark, idx) => (
                <span
                  key={idx}
                  className="chest-burst-spark"
                  style={
                    {
                      '--sx': spark.sx,
                      '--sy': spark.sy,
                      animationDelay: spark.delay,
                    } as React.CSSProperties
                  }
                />
              ))}
            </>
          )}

          <div className={`chest-sprite-wrap chest-sprite-wrap--${stage}`}>
            {chestSpriteUrl ? (
              <img
                src={chestSpriteUrl}
                alt=""
                className="chest-pixel-sprite"
                draggable={false}
              />
            ) : (
              <span className="chest-emblem">{opened ? '✨📦✨' : '🎁'}</span>
            )}
          </div>
          <span className="chest-pedestal-shadow" />
        </div>

        <h2 className="chest-title">
          {opened
            ? `Wave ${pendingChestReveal.waveNumber} Spoils!`
            : `Wave ${pendingChestReveal.waveNumber} Obsidian Chest`}
        </h2>
        <p className="chest-sub">
          {opened
            ? `${pendingChestReveal.items.length} item${pendingChestReveal.items.length === 1 ? '' : 's'} forged into your Loot Tray`
            : stage === 'rattle'
              ? 'Gold veins surging... tap or press Space to burst!'
              : 'Tap or press Space to skip ahead'}
        </p>

        {opened && (
          <div className="chest-items-row">
            {pendingChestReveal.items.map((item, idx) => {
              const iconUrl = spriteAtlas.getItemIconUrl(item.archetype);
              const isFlareRarity =
                item.rarity === 'rare' || item.rarity === 'epic' || item.rarity === 'legendary';
              return (
                <div
                  key={item.instanceId}
                  className={[
                    'chest-item-tile',
                    `rarity--${item.rarity}`,
                    isFlareRarity ? `chest-item-tile--flare-${item.rarity}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ animationDelay: reducedMotion ? '0ms' : `${idx * 140}ms` }}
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
                className="chest-item-tile rarity--legendary chest-item-tile--flare-legendary"
                style={{
                  animationDelay: reducedMotion
                    ? '0ms'
                    : `${pendingChestReveal.items.length * 140}ms`,
                }}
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
            handleAdvanceOrCollect();
          }}
        >
          {opened ? 'Collect to Tray ▸' : 'Burst Open Now ▸'}
        </button>
      </div>
    </div>
  );
}
