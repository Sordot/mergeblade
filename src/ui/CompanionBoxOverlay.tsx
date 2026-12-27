import { useEffect, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { vibrateChestBurst, vibrateLight, vibrateMergeSuccess } from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { COMPANIONS_BY_ID } from '../data/items';
import { scaleShieldGain } from '../engine';
import { useGameStore } from '../store/gameStore';

type CompanionRevealStage = 'drop' | 'rattle' | 'burst' | 'fusion';

const ROLE_LABELS = {
  attack: 'ATK',
  defend: 'DEF',
  heal: 'HEAL',
} as const;

const ROLE_SYNERGY_DESC = {
  attack: '+25% bonus DMG & Burn/Shock during active Parry Punish windows.',
  defend: 'Grants bonus Shield whenever you land a Perfect Parry.',
  heal: 'Reduces heal cooldown by 0.75s whenever you land a Perfect Dodge.',
} as const;

const SPARK_VECTORS = [
  { sx: '-76px', sy: '-48px', delay: '0ms', violet: true },
  { sx: '-44px', sy: '-84px', delay: '30ms', violet: false },
  { sx: '0px', sy: '-92px', delay: '15ms', violet: false },
  { sx: '46px', sy: '-82px', delay: '40ms', violet: true },
  { sx: '78px', sy: '-46px', delay: '20ms', violet: false },
  { sx: '-84px', sy: '-10px', delay: '55ms', violet: true },
  { sx: '84px', sy: '-10px', delay: '45ms', violet: true },
  { sx: '0px', sy: '-58px', delay: '65ms', violet: false },
] as const;

export function CompanionBoxOverlay() {
  const reveal = useGameStore((state) => state.pendingCompanionReveal);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const dismissCompanionReveal = useGameStore((state) => state.dismissCompanionReveal);
  const [stage, setStage] = useState<CompanionRevealStage>('drop');

  useEffect(() => {
    if (!reveal) {
      setStage('drop');
      return;
    }
    if (reducedMotion) {
      setStage(reveal.wasFused ? 'fusion' : 'burst');
      return;
    }

    setStage('drop');
    const rattleTimer = window.setTimeout(() => {
      setStage((curr) => (curr === 'drop' ? 'rattle' : curr));
    }, 260);
    const burstTimer = window.setTimeout(() => {
      setStage((curr) => (curr === 'drop' || curr === 'rattle' ? 'burst' : curr));
    }, 720);
    const fusionTimer = reveal.wasFused
      ? window.setTimeout(() => {
          setStage('fusion');
        }, 1360)
      : null;

    return () => {
      window.clearTimeout(rattleTimer);
      window.clearTimeout(burstTimer);
      if (fusionTimer !== null) window.clearTimeout(fusionTimer);
    };
  }, [reveal, reducedMotion]);

  // Synchronize Web Audio & haptics with reveal / fusion beats
  useEffect(() => {
    if (!reveal) return;
    if (stage === 'rattle') {
      sfx.playCompanionRattle();
      vibrateLight();
    } else if (stage === 'burst') {
      sfx.playChestBurst(reveal.companion.rarity);
      vibrateChestBurst(
        reveal.companion.rarity === 'rare' ||
          reveal.companion.rarity === 'epic' ||
          reveal.companion.rarity === 'legendary',
      );
    } else if (stage === 'fusion') {
      sfx.playCompanionFusion();
      vibrateMergeSuccess();
    }
  }, [stage, reveal]);

  // Keyboard skip / collect via Space or Enter
  useEffect(() => {
    if (!reveal) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        const finalStage: CompanionRevealStage = reveal.wasFused ? 'fusion' : 'burst';
        if (stage !== finalStage) {
          setStage(finalStage);
        } else {
          dismissCompanionReveal();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [reveal, stage, dismissCompanionReveal]);

  if (!reveal) return null;

  const { companion, wasFused, previousLevel, newLevel, previousPower, newPower, promotedRarity } =
    reveal;
  const finalStage: CompanionRevealStage = wasFused ? 'fusion' : 'burst';
  const opened = stage === 'burst' || stage === 'fusion';
  const inFusionBeat = stage === 'fusion';
  const boxSpriteUrl = spriteAtlas.getEnvSpriteUrl(
    opened ? 'companion_box_open' : 'companion_box_closed',
  );
  const petIconUrl = spriteAtlas.getCompanionIconUrl(companion.id);
  const templateDesc = COMPANIONS_BY_ID[companion.id]?.description;

  const handleAdvanceOrClose = () => {
    if (stage !== finalStage) {
      setStage(finalStage);
    } else {
      dismissCompanionReveal();
    }
  };

  return (
    <div
      className="chest-overlay companion-box-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Companion Box Reveal"
      onClick={handleAdvanceOrClose}
    >
      <div
        className={[
          'chest-card',
          'companion-box-card',
          `chest-card--${stage}`,
          inFusionBeat ? 'companion-box-card--fusion' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => {
          e.stopPropagation();
          if (stage !== finalStage) {
            setStage(finalStage);
          }
        }}
      >
        {inFusionBeat ? (
          /* Companion Fusion Celebration Stage */
          <div className="companion-fusion-stage">
            <span className="companion-fusion-flash" aria-hidden="true" />
            <div className="companion-fusion-converge" aria-hidden="true">
              {petIconUrl && (
                <>
                  <img
                    src={petIconUrl}
                    alt=""
                    className="companion-fusion-ghost companion-fusion-ghost--left"
                    draggable={false}
                  />
                  <img
                    src={petIconUrl}
                    alt=""
                    className="companion-fusion-ghost companion-fusion-ghost--right"
                    draggable={false}
                  />
                </>
              )}
              <div className={`companion-reveal-portrait-frame rarity--${companion.rarity}`}>
                {petIconUrl && (
                  <img
                    src={petIconUrl}
                    alt={companion.name}
                    className="companion-reveal-portrait"
                    draggable={false}
                  />
                )}
              </div>
            </div>

            <span className="companion-fusion-kicker">✦ FUSION COMPLETE! ✦</span>
            <h2 className="chest-title">{companion.name}</h2>

            <div className="companion-fusion-stars" aria-label={`Upgraded from level ${previousLevel} to level ${newLevel}`}>
              <span className="fusion-stars-old">{'★'.repeat(previousLevel)}</span>
              <span className="fusion-arrow">→</span>
              <span className="fusion-stars-new">{'★'.repeat(newLevel)}</span>
            </div>

            <div className="companion-fusion-deltas">
              <span className="fusion-delta-pill">
                LV.{previousLevel} → LV.{newLevel}
              </span>
              <span className="fusion-delta-pill fusion-delta-pill--gold">
                {companion.type === 'defend'
                  ? `SHIELD ${scaleShieldGain(previousPower)} → ${scaleShieldGain(newPower)} • +35%`
                  : `POWER ${previousPower} → ${newPower} • +35%`}
              </span>
              {promotedRarity && (
                <span className={`rarity-tag rarity--${companion.rarity}`}>
                  PROMOTED: {companion.rarity.toUpperCase()}
                </span>
              )}
            </div>

            <p className="companion-synergy-note">{ROLE_SYNERGY_DESC[companion.type]}</p>
          </div>
        ) : (
          /* 3-Stage Summoning Crate Drop -> Rattle -> Burst Reveal */
          <>
            <div className="chest-stage-pedestal" aria-hidden="true">
              {stage === 'drop' && <span className="chest-dust-ring companion-dust-ring" />}
              {stage === 'rattle' && <span className="chest-keyhole-glow companion-rune-glow" />}
              {opened && (
                <>
                  <span className="chest-light-rays companion-light-rays" />
                  {SPARK_VECTORS.map((spark, idx) => (
                    <span
                      key={idx}
                      className={`chest-burst-spark ${
                        spark.violet ? 'chest-burst-spark--violet' : ''
                      }`}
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
                {boxSpriteUrl ? (
                  <img
                    src={boxSpriteUrl}
                    alt=""
                    className="chest-pixel-sprite"
                    draggable={false}
                  />
                ) : (
                  <span className="chest-emblem">🐾</span>
                )}
              </div>
              <span className="chest-pedestal-shadow" />
            </div>

            <h2 className="chest-title">
              {opened
                ? wasFused
                  ? 'Duplicate Drawn — Fusing!'
                  : 'Companion Summoned!'
                : 'Obsidian Companion Box'}
            </h2>
            <p className="chest-sub">
              {opened
                ? wasFused
                  ? `${companion.name} resonates with your ally...`
                  : templateDesc ?? 'Ready to fight beside you on the road!'
                : 'Tap or press Space to burst open'}
            </p>

            {opened && (
              <div className={`companion-reveal-card rarity--${companion.rarity}`}>
                <div className="companion-reveal-top">
                  <div className="companion-reveal-portrait-sm">
                    {petIconUrl && (
                      <img
                        src={petIconUrl}
                        alt={companion.name}
                        className="companion-reveal-portrait"
                        draggable={false}
                      />
                    )}
                  </div>
                  <div className="companion-reveal-meta">
                    <div className="companion-reveal-name-row">
                      <span className="companion-reveal-name">{companion.name}</span>
                      <span className={`companion-role-badge companion-role-badge--${companion.type}`}>
                        {ROLE_LABELS[companion.type]}
                      </span>
                    </div>
                    <div className="companion-reveal-stats">
                      <span className={`rarity-tag rarity--${companion.rarity}`}>
                        {companion.rarity}
                      </span>
                      <span className="stat-chip">
                        {companion.type === 'defend'
                          ? `SHD ${scaleShieldGain(newPower)}`
                          : `PWR ${newPower}`}
                      </span>
                      <span className="stat-chip">{companion.cooldownSec.toFixed(1)}s CD</span>
                    </div>
                  </div>
                </div>
                <p className="companion-synergy-note">⚡ {ROLE_SYNERGY_DESC[companion.type]}</p>
              </div>
            )}
          </>
        )}

        <button
          type="button"
          className="chest-collect-btn"
          onClick={(e) => {
            e.stopPropagation();
            handleAdvanceOrClose();
          }}
        >
          {stage === finalStage
            ? wasFused
              ? 'Awesome! Return to Bag ▸'
              : 'Welcome Ally ▸'
            : wasFused && opened
              ? 'Fuse Now! ✦'
              : 'Open Crate ▸'}
        </button>
      </div>
    </div>
  );
}
