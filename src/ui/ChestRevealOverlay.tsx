import { useEffect, useMemo, useRef, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { vibrateChestBurst, vibrateLight } from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { canMergeItems, getRarityIndex, type ItemInstance, type Rarity } from '../engine';
import { useGameStore } from '../store/gameStore';

type ChestStage = 'drop' | 'rattle' | 'burst';

interface SparkSpec {
  readonly sx: string;
  readonly sy: string;
  readonly delay: string;
  readonly diamond?: boolean;
  readonly accent?: boolean;
}

const SPARK_VECTORS: readonly SparkSpec[] = [
  { sx: '-74px', sy: '-52px', delay: '0ms', diamond: true },
  { sx: '-44px', sy: '-86px', delay: '25ms', accent: true },
  { sx: '0px', sy: '-98px', delay: '10ms', diamond: true },
  { sx: '46px', sy: '-86px', delay: '35ms', accent: true },
  { sx: '76px', sy: '-52px', delay: '18ms', diamond: true },
  { sx: '-86px', sy: '-16px', delay: '48ms', accent: true },
  { sx: '86px', sy: '-16px', delay: '42ms', accent: true },
  { sx: '24px', sy: '-70px', delay: '55ms' },
  // Extra sparks unlocked at Rare+
  { sx: '-64px', sy: '-76px', delay: '20ms', diamond: true, accent: true },
  { sx: '64px', sy: '-76px', delay: '28ms', diamond: true, accent: true },
  { sx: '-26px', sy: '-94px', delay: '40ms' },
  { sx: '28px', sy: '-94px', delay: '46ms' },
  // Extra sparks unlocked at Epic+
  { sx: '-96px', sy: '-38px', delay: '32ms', diamond: true },
  { sx: '96px', sy: '-38px', delay: '36ms', diamond: true },
  { sx: '-54px', sy: '-30px', delay: '60ms', accent: true },
  { sx: '54px', sy: '-30px', delay: '64ms', accent: true },
  // Extra supernova sparks unlocked at Legendary
  { sx: '-18px', sy: '-112px', delay: '15ms', diamond: true },
  { sx: '18px', sy: '-112px', delay: '22ms', diamond: true },
  { sx: '-82px', sy: '-66px', delay: '52ms', diamond: true, accent: true },
  { sx: '82px', sy: '-66px', delay: '56ms', diamond: true, accent: true },
] as const;

const PEAK_RARITY_THEME: Readonly<
  Record<Rarity, { accent: string; halo: string; label: string; sparkCount: number }>
> = {
  common: {
    accent: '#cbd5e1',
    halo: 'rgba(148, 163, 184, 0.3)',
    label: 'OBSIDIAN SPOILS',
    sparkCount: 8,
  },
  uncommon: {
    accent: '#4ade80',
    halo: 'rgba(34, 197, 94, 0.36)',
    label: 'EMERALD SPOILS',
    sparkCount: 10,
  },
  rare: {
    accent: '#60a5fa',
    halo: 'rgba(59, 130, 246, 0.48)',
    label: '★ RARE SPOILS ★',
    sparkCount: 12,
  },
  epic: {
    accent: '#c084fc',
    halo: 'rgba(168, 85, 247, 0.58)',
    label: '✦ EPIC SPOILS ✦',
    sparkCount: 16,
  },
  legendary: {
    accent: '#ffe793',
    halo: 'rgba(245, 200, 76, 0.72)',
    label: '✧ LEGENDARY SPOILS ✧',
    sparkCount: 20,
  },
};

function buildChestItemStatTags(item: ItemInstance): string[] {
  const parts: string[] = [];
  if (item.stats.damage) parts.push(`+${item.stats.damage} ATK`);
  if (item.stats.maxHp) parts.push(`+${item.stats.maxHp} HP`);
  if (item.stats.armor) parts.push(`+${item.stats.armor} ARM`);
  if (parts.length < 2 && item.stats.critChance) {
    parts.push(`+${Math.round(item.stats.critChance * 100)}% CRIT`);
  }
  if (parts.length < 2 && (item.stats.blockWindow || item.stats.dodgeWindow)) {
    const ms = Math.round(((item.stats.blockWindow ?? 0) + (item.stats.dodgeWindow ?? 0)) * 1000);
    if (ms > 0) parts.push(`+${ms}ms DEF`);
  }
  if (parts.length === 0) {
    return [item.category === 'relic' ? 'SYNERGY RELIC' : item.category.toUpperCase()];
  }
  return parts.slice(0, 2);
}

export function ChestRevealOverlay() {
  const pendingChestReveal = useGameStore((state) => state.pendingChestReveal);
  const grid = useGameStore((state) => state.grid);
  const lootTray = useGameStore((state) => state.lootTray);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const collectChestRewards = useGameStore((state) => state.collectChestRewards);

  const [stage, setStage] = useState<ChestStage>('drop');
  const [fastSkipped, setFastSkipped] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const claimTimerRef = useRef<number | null>(null);

  const highestRarity: Rarity = useMemo(() => {
    if (!pendingChestReveal) return 'common';
    let best: Rarity = pendingChestReveal.companionBoxCount > 0 ? 'rare' : 'common';
    for (const item of pendingChestReveal.items) {
      if (getRarityIndex(item.rarity) > getRarityIndex(best)) {
        best = item.rarity;
      }
    }
    return best;
  }, [pendingChestReveal]);

  // Precompute which dropped items already have a mergeable twin in the 7x7 Grid, Loot Tray, or sibling drops
  const mergeReadyIds = useMemo(() => {
    const ready = new Set<string>();
    if (!pendingChestReveal) return ready;
    const gridItems = Object.values(grid.items);
    const drops = pendingChestReveal.items;

    for (let i = 0; i < drops.length; i++) {
      const candidate = drops[i];
      const matchesGrid = gridItems.some((placed) => canMergeItems(candidate, placed));
      const matchesTray = lootTray.some((trayItem) => canMergeItems(candidate, trayItem));
      const matchesSibling = drops.some(
        (other, j) => i !== j && canMergeItems(candidate, other),
      );
      if (matchesGrid || matchesTray || matchesSibling) {
        ready.add(candidate.instanceId);
      }
    }
    return ready;
  }, [pendingChestReveal, grid, lootTray]);

  const rarityRank = getRarityIndex(highestRarity);
  const isHighRarity = rarityRank >= 2; // rare, epic, legendary

  useEffect(() => {
    return () => {
      if (claimTimerRef.current !== null) {
        window.clearTimeout(claimTimerRef.current);
      }
    };
  }, []);

  // Stage 1 (drop) -> Stage 1b (pressure rattle) -> Stage 2/3 (burst & card fan)
  useEffect(() => {
    if (claimTimerRef.current !== null) {
      window.clearTimeout(claimTimerRef.current);
      claimTimerRef.current = null;
    }
    setIsClaiming(false);
    setFastSkipped(false);

    if (!pendingChestReveal) {
      setStage('drop');
      return;
    }
    if (reducedMotion) {
      setStage('burst');
      return;
    }

    setStage('drop');
    const rattleDelayMs = 220;
    // Slightly richer pressure build on Rare/Epic/Legendary while keeping total sequence brisk (~0.9s - 1.25s)
    const burstDelayMs = isHighRarity ? 760 : 620;

    const rattleTimer = window.setTimeout(() => {
      setStage((curr) => (curr === 'drop' ? 'rattle' : curr));
    }, rattleDelayMs);
    const burstTimer = window.setTimeout(() => {
      setStage('burst');
    }, burstDelayMs);

    return () => {
      window.clearTimeout(rattleTimer);
      window.clearTimeout(burstTimer);
    };
  }, [pendingChestReveal, reducedMotion, isHighRarity]);

  // Synchronize tiered Web Audio & mobile haptics to stage transitions
  useEffect(() => {
    if (!pendingChestReveal) return;
    if (stage === 'drop' && !reducedMotion) {
      sfx.playChestDrop();
    } else if (stage === 'rattle') {
      sfx.playChestRattle(highestRarity);
      vibrateLight();
    } else if (stage === 'burst') {
      sfx.playChestBurst(highestRarity);
      vibrateChestBurst(isHighRarity);
    }
  }, [stage, pendingChestReveal, highestRarity, isHighRarity, reducedMotion]);

  const commitClaimNow = () => {
    if (claimTimerRef.current !== null) {
      window.clearTimeout(claimTimerRef.current);
      claimTimerRef.current = null;
    }
    setIsClaiming(false);
    collectChestRewards();
  };

  const triggerClaim = () => {
    if (isClaiming) {
      // Second tap/press during brief exit swoop commits immediately (zero input lock)
      commitClaimNow();
      return;
    }
    sfx.playChestClaim();
    if (reducedMotion) {
      collectChestRewards();
      return;
    }
    setIsClaiming(true);
    claimTimerRef.current = window.setTimeout(() => {
      claimTimerRef.current = null;
      collectChestRewards();
    }, 125);
  };

  const handleAdvanceOrCollect = () => {
    if (stage !== 'burst') {
      setFastSkipped(true);
      setStage('burst');
    } else {
      triggerClaim();
    }
  };

  // Always skippable: 1st Space/Enter bursts immediately with zero card delay, 2nd claims to bag
  useEffect(() => {
    if (!pendingChestReveal) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (stage !== 'burst') {
          setFastSkipped(true);
          setStage('burst');
        } else {
          triggerClaim();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  if (!pendingChestReveal) return null;

  const opened = stage === 'burst';
  const chestSpriteUrl = spriteAtlas.getEnvSpriteUrl(opened ? 'chest_open' : 'chest_closed');
  const peakTheme = PEAK_RARITY_THEME[highestRarity];
  const activeSparks = SPARK_VECTORS.slice(0, peakTheme.sparkCount);
  const totalCards =
    pendingChestReveal.items.length + (pendingChestReveal.companionBoxCount > 0 ? 1 : 0);

  return (
    <div
      className={[
        'chest-overlay',
        isClaiming ? 'chest-overlay--claiming' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      role="dialog"
      aria-modal="true"
      aria-label="Wave clear reward chest"
      onClick={handleAdvanceOrCollect}
    >
      <div
        className={[
          'chest-card',
          `chest-card--${stage}`,
          `chest-card--peak-${highestRarity}`,
          opened && isHighRarity ? 'chest-card--high-rarity' : '',
          isClaiming ? 'chest-card--claiming' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          {
            '--chest-peak-accent': peakTheme.accent,
            '--chest-peak-halo': peakTheme.halo,
          } as React.CSSProperties
        }
        onClick={(e) => {
          e.stopPropagation();
          if (!opened) {
            setFastSkipped(true);
            setStage('burst');
          }
        }}
      >
        {/* Top Kicker Row: Wave Spoils Tier + Bonus Scrap Pill */}
        <div className="chest-kicker-row">
          <span className={`chest-tier-kicker chest-tier-kicker--${highestRarity}`}>
            {opened ? peakTheme.label : `WAVE ${pendingChestReveal.waveNumber} VAULT`}
          </span>
          {pendingChestReveal.scrapReward > 0 && (
            <span className="chest-scrap-pill">+{pendingChestReveal.scrapReward} SCRAP</span>
          )}
        </div>

        {/* Obsidian Pedestal Stage with Pressure Seam Cracks, Shatter Ring, Rays & Sparks */}
        <div className="chest-stage-pedestal" aria-hidden="true">
          {stage === 'drop' && <span className="chest-dust-ring" />}

          {stage === 'rattle' && (
            <>
              <span className="chest-keyhole-glow" />
              <svg
                className="chest-seam-cracks-svg"
                viewBox="0 0 96 96"
                fill="none"
              >
                {/* Glowing lid-seam & lock pressure fissures tinted by peak contained rarity */}
                <path
                  d="M18 46 L34 44 L48 47 L63 43 L78 46"
                  stroke="var(--chest-peak-accent)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M34 44 L29 33 M48 47 L48 59 M63 43 L68 32"
                  stroke="#ffe793"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="48" cy="47" r="4" fill="#fffbeb" />
              </svg>
            </>
          )}

          {opened && (
            <>
              {highestRarity === 'legendary' && <span className="chest-supernova-flash" />}
              <span className="chest-shatter-ring" />
              {rarityRank >= 2 && <span className="chest-light-rays" />}
              {rarityRank >= 3 && (
                <span className="chest-light-rays chest-light-rays--counter" />
              )}
              {activeSparks.map((spark, idx) => (
                <span
                  key={idx}
                  className={[
                    'chest-burst-spark',
                    spark.diamond ? 'chest-burst-spark--diamond' : '',
                    spark.accent ? 'chest-burst-spark--accent' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      '--sx': spark.sx,
                      '--sy': spark.sy,
                      animationDelay: fastSkipped || reducedMotion ? '0ms' : spark.delay,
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
            ? `${pendingChestReveal.items.length} item${pendingChestReveal.items.length === 1 ? '' : 's'} ready for your Loot Tray`
            : stage === 'rattle'
              ? 'Pressure surging — tap or press Space to burst!'
              : 'Tap anywhere or press Space to open instantly'}
        </p>

        {opened && (
          <div className="chest-items-row">
            {pendingChestReveal.items.map((item, idx) => {
              const iconUrl = spriteAtlas.getItemIconUrl(item.archetype);
              const isFlareRarity =
                item.rarity === 'rare' || item.rarity === 'epic' || item.rarity === 'legendary';
              const hasFoilShimmer = item.rarity === 'epic' || item.rarity === 'legendary';
              const isMergeReady = mergeReadyIds.has(item.instanceId);
              const fanOffset = (idx - (totalCards - 1) / 2) * 3.5;
              const statTags = buildChestItemStatTags(item);

              return (
                <div
                  key={item.instanceId}
                  className={[
                    'chest-item-tile',
                    `rarity--${item.rarity}`,
                    isFlareRarity ? `chest-item-tile--flare-${item.rarity}` : '',
                    isMergeReady ? 'chest-item-tile--merge-ready' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      '--card-fan-deg': `${fanOffset}deg`,
                      animationDelay:
                        fastSkipped || reducedMotion ? '0ms' : `${idx * 85}ms`,
                    } as React.CSSProperties
                  }
                >
                  {hasFoilShimmer && (
                    <span
                      className={`chest-item-foil chest-item-foil--${item.rarity}`}
                      aria-hidden="true"
                    />
                  )}
                  {isMergeReady && (
                    <span className="chest-merge-ready-badge" title="Matching twin ready to merge!">
                      ✦ MERGE
                    </span>
                  )}
                  <div className="chest-item-icon-socket">
                    {iconUrl && (
                      <img src={iconUrl} alt="" className="chest-item-icon" draggable={false} />
                    )}
                  </div>
                  <span className="chest-item-name">{item.name}</span>
                  <div className="chest-item-stats">
                    {statTags.map((tag) => (
                      <span key={tag} className="chest-item-stat">
                        {tag}
                      </span>
                    ))}
                  </div>
                  <span className="chest-item-rarity">{item.rarity}</span>
                </div>
              );
            })}

            {pendingChestReveal.companionBoxCount > 0 && (
              <div
                className="chest-item-tile chest-item-tile--companion-bonus rarity--legendary chest-item-tile--flare-legendary"
                style={
                  {
                    '--card-fan-deg': `${((totalCards - 1) / 2) * 3.5}deg`,
                    animationDelay:
                      fastSkipped || reducedMotion
                        ? '0ms'
                        : `${pendingChestReveal.items.length * 85}ms`,
                  } as React.CSSProperties
                }
              >
                <span className="chest-item-foil chest-item-foil--legendary" aria-hidden="true" />
                <span className="chest-merge-ready-badge chest-merge-ready-badge--soul">
                  ★ SUMMON
                </span>
                <div className="chest-item-icon-socket">
                  {spriteAtlas.getEnvSpriteUrl('companion_box_closed') ? (
                    <img
                      src={spriteAtlas.getEnvSpriteUrl('companion_box_closed')!}
                      alt=""
                      className="chest-item-icon"
                      draggable={false}
                    />
                  ) : (
                    <span className="chest-box-badge" aria-hidden="true">
                      🐾
                    </span>
                  )}
                </div>
                <span className="chest-item-name">
                  Companion Box
                  {pendingChestReveal.companionBoxCount > 1
                    ? ` ×${pendingChestReveal.companionBoxCount}`
                    : ''}
                </span>
                <div className="chest-item-stats">
                  <span className="chest-item-stat">ALLY RECRUIT</span>
                </div>
                <span className="chest-item-rarity">MILESTONE</span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="menu-btn-primary chest-collect-btn"
          onClick={(e) => {
            e.stopPropagation();
            handleAdvanceOrCollect();
          }}
        >
          {opened ? 'CLAIM TO BAG ▸' : 'BURST OPEN NOW ▸'}
        </button>
      </div>
    </div>
  );
}
