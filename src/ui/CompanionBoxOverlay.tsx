import { useEffect, useRef, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import { vibrateChestBurst, vibrateLight, vibrateMergeSuccess } from '../audio/haptics';
import { sfx } from '../audio/sfx';
import { COMPANIONS_BY_ID } from '../data/items';
import { MAX_COMPANION_LEVEL, scaleShieldGain, type Companion } from '../engine';
import { useGameStore } from '../store/gameStore';

type CompanionCeremonyStage = 'seal' | 'summon' | 'fusion';

const ROLE_THEME: Readonly<
  Record<
    Companion['type'],
    {
      label: string;
      accent: string;
      halo: string;
      synergyDesc: string;
    }
  >
> = {
  attack: {
    label: 'ATTACK ALLY',
    accent: '#fb7185',
    halo: 'rgba(251, 113, 133, 0.48)',
    synergyDesc: '+25% bonus DMG & Burn/Shock procs during active Punish windows.',
  },
  defend: {
    label: 'DEFEND ALLY',
    accent: '#38bdf8',
    halo: 'rgba(56, 189, 248, 0.48)',
    synergyDesc: 'Grants bonus Shield whenever you nail a Perfect Defend.',
  },
  heal: {
    label: 'HEAL ALLY',
    accent: '#34d399',
    halo: 'rgba(52, 211, 153, 0.48)',
    synergyDesc: 'Hastens heal cooldown by 0.75s whenever you nail a Perfect Defend.',
  },
};

const SOUL_WISP_VECTORS = [
  { sx: '-78px', sy: '-52px', delay: '0ms', roleTinted: true },
  { sx: '-46px', sy: '-88px', delay: '24ms', roleTinted: false },
  { sx: '0px', sy: '-98px', delay: '12ms', roleTinted: true },
  { sx: '46px', sy: '-88px', delay: '32ms', roleTinted: false },
  { sx: '78px', sy: '-52px', delay: '18ms', roleTinted: true },
  { sx: '-88px', sy: '-14px', delay: '44ms', roleTinted: false },
  { sx: '88px', sy: '-14px', delay: '38ms', roleTinted: false },
  { sx: '-60px', sy: '28px', delay: '50ms', roleTinted: true },
  { sx: '60px', sy: '28px', delay: '54ms', roleTinted: true },
  { sx: '-26px', sy: '-72px', delay: '28ms', roleTinted: false },
  { sx: '26px', sy: '-72px', delay: '34ms', roleTinted: false },
  { sx: '0px', sy: '-60px', delay: '48ms', roleTinted: true },
] as const;

function formatCompanionPrimaryStat(
  type: Companion['type'],
  rawPower: number,
): string {
  if (type === 'defend') {
    return `SHIELD ${scaleShieldGain(rawPower)}`;
  }
  if (type === 'heal') {
    return `HEAL ${rawPower}`;
  }
  return `ATK ${rawPower}`;
}

export function CompanionBoxOverlay() {
  const reveal = useGameStore((state) => state.pendingCompanionReveal);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);
  const dismissCompanionReveal = useGameStore((state) => state.dismissCompanionReveal);

  const [stage, setStage] = useState<CompanionCeremonyStage>('seal');
  const [fastSkipped, setFastSkipped] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    setFastSkipped(false);

    if (!reveal) {
      setStage('seal');
      return;
    }

    const targetFinalStage: CompanionCeremonyStage = reveal.wasFused ? 'fusion' : 'summon';
    if (reducedMotion) {
      setStage(targetFinalStage);
      return;
    }

    setStage('seal');
    // Snappy arcane rune unsealing (~580ms) straight into tailored Recruitment or Star-Up Fusion ceremony
    const unsealDelayMs = reveal.wasFused ? 560 : 620;
    const unsealTimer = window.setTimeout(() => {
      setStage(targetFinalStage);
    }, unsealDelayMs);

    return () => {
      window.clearTimeout(unsealTimer);
    };
  }, [reveal, reducedMotion]);

  // Synchronize bespoke arcane Web Audio & mobile haptics to ceremony beats
  useEffect(() => {
    if (!reveal) return;
    const role = reveal.companion.type;
    if (stage === 'seal') {
      sfx.playCompanionUnsealSwell(role);
      vibrateLight();
    } else if (stage === 'summon') {
      sfx.playCompanionSummon(reveal.companion.rarity, role);
      vibrateChestBurst(
        reveal.companion.rarity === 'rare' ||
          reveal.companion.rarity === 'epic' ||
          reveal.companion.rarity === 'legendary',
      );
    } else if (stage === 'fusion') {
      sfx.playCompanionFusion(reveal.newLevel);
      vibrateMergeSuccess();
    }
  }, [stage, reveal]);

  const commitDismissNow = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    dismissCompanionReveal();
  };

  const triggerDismiss = () => {
    if (isClosing) {
      commitDismissNow();
      return;
    }
    sfx.playChestClaim();
    if (reducedMotion) {
      dismissCompanionReveal();
      return;
    }
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      dismissCompanionReveal();
    }, 120);
  };

  const finalStage: CompanionCeremonyStage = reveal?.wasFused ? 'fusion' : 'summon';

  const handleAdvanceOrClose = () => {
    if (!reveal) return;
    if (stage !== finalStage) {
      setFastSkipped(true);
      setStage(finalStage);
    } else {
      triggerDismiss();
    }
  };

  // Instant Space / Enter fast-forward or dismiss
  useEffect(() => {
    if (!reveal) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (stage !== finalStage) {
          setFastSkipped(true);
          setStage(finalStage);
        } else {
          triggerDismiss();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  if (!reveal) return null;

  const {
    companion,
    wasFused,
    previousLevel,
    newLevel,
    previousPower,
    newPower,
    promotedRarity,
  } = reveal;
  const roleTheme = ROLE_THEME[companion.type];
  const unsealed = stage !== 'seal';
  const isMaxStar = newLevel >= MAX_COMPANION_LEVEL;
  const boxSpriteUrl = spriteAtlas.getEnvSpriteUrl(
    unsealed ? 'companion_box_open' : 'companion_box_closed',
  );
  const petIconUrl = spriteAtlas.getCompanionIconUrl(companion.id);
  const templateDesc = COMPANIONS_BY_ID[companion.id]?.description;

  return (
    <div
      className={[
        'chest-overlay',
        'companion-box-overlay',
        isClosing ? 'chest-overlay--claiming' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      role="dialog"
      aria-modal="true"
      aria-label="Companion Soul-Seal Summoning"
      onClick={handleAdvanceOrClose}
    >
      <div
        className={[
          'chest-card',
          'companion-box-card',
          `companion-box-card--${stage}`,
          stage === 'fusion' ? 'companion-box-card--fusion' : '',
          isMaxStar && stage === 'fusion' ? 'companion-box-card--max-star' : '',
          isClosing ? 'chest-card--claiming' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          {
            '--soul-role-accent': roleTheme.accent,
            '--soul-role-halo': roleTheme.halo,
          } as React.CSSProperties
        }
        onClick={(e) => {
          e.stopPropagation();
          if (stage !== finalStage) {
            setFastSkipped(true);
            setStage(finalStage);
          }
        }}
      >
        {/* Top Kicker Row: Arcane Summoning / Star-Up Tier + Role Emblem */}
        <div className="chest-kicker-row">
          <span className="companion-soul-kicker">
            {stage === 'seal'
              ? '✦ SOUL-SEAL RESONATING ✦'
              : stage === 'fusion'
                ? isMaxStar
                  ? '✧ ★★★ MAX STAR ASCENSION! ✧'
                  : '✦ STAR-UP FUSION! ✦'
                : '✦ ALLY SUMMONED! ✦'}
          </span>
          {unsealed && (
            <span
              className={`companion-ceremony-role-pill companion-ceremony-role-pill--${companion.type}`}
            >
              {roleTheme.label}
            </span>
          )}
        </div>

        {stage === 'seal' && (
          /* Stage 1: Levitating Soul-Sealed Reliquary + Counter-Rotating Geometric Rune Rings */
          <>
            <div className="soul-seal-stage" aria-hidden="true">
              <svg className="soul-sigil-svg soul-sigil-svg--outer" viewBox="0 0 160 160" fill="none">
                <circle
                  cx="80"
                  cy="80"
                  r="68"
                  stroke="var(--soul-role-accent)"
                  strokeWidth="1.6"
                  strokeDasharray="10 6"
                  opacity="0.78"
                />
                <polygon
                  points="80,16 125,35 144,80 125,125 80,144 35,125 16,80 35,35"
                  stroke="#ffe793"
                  strokeWidth="1.5"
                  opacity="0.72"
                />
              </svg>
              <svg className="soul-sigil-svg soul-sigil-svg--inner" viewBox="0 0 120 120" fill="none">
                <rect
                  x="22"
                  y="22"
                  width="76"
                  height="76"
                  stroke="#ffe793"
                  strokeWidth="1.6"
                  opacity="0.82"
                />
                <rect
                  x="22"
                  y="22"
                  width="76"
                  height="76"
                  transform="rotate(45 60 60)"
                  stroke="var(--soul-role-accent)"
                  strokeWidth="1.6"
                  opacity="0.88"
                />
              </svg>

              <span className="soul-levitation-aura" />

              <div className="soul-box-levitate-wrap">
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

            <h2 className="chest-title">Obsidian Soul Reliquary</h2>
            <p className="chest-sub">
              Arcane runes unsealing — tap anywhere or press Space to unveil!
            </p>
          </>
        )}

        {stage === 'summon' && (
          /* Payoff A: Radiant Summoning Pillar & New Companion Altar Showcase */
          <div className="companion-summon-stage">
            <div className="companion-summon-altar-wrap" aria-hidden="true">
              <span className="soul-summon-pillar" />
              <span className="soul-shatter-ring" />
              {SOUL_WISP_VECTORS.map((wisp, idx) => (
                <span
                  key={idx}
                  className={[
                    'chest-burst-spark',
                    'chest-burst-spark--diamond',
                    wisp.roleTinted ? 'soul-wisp--role' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      '--sx': wisp.sx,
                      '--sy': wisp.sy,
                      animationDelay: fastSkipped || reducedMotion ? '0ms' : wisp.delay,
                    } as React.CSSProperties
                  }
                />
              ))}

              <div
                className={`companion-summon-altar rarity--${companion.rarity}`}
              >
                {petIconUrl ? (
                  <img
                    src={petIconUrl}
                    alt=""
                    className="companion-altar-sprite"
                    draggable={false}
                  />
                ) : (
                  <span className="chest-emblem">🐾</span>
                )}
                <span className="companion-altar-star-tag">★ LV.1</span>
              </div>
            </div>

            <h2 className="chest-title">{companion.name}</h2>

            <div className="companion-summon-chips">
              <span className={`companion-rarity-pill rarity--${companion.rarity}`}>
                {companion.rarity.toUpperCase()}
              </span>
              <span className="companion-stat-pill">
                {formatCompanionPrimaryStat(companion.type, newPower)}
              </span>
              <span className="companion-stat-pill">
                {companion.cooldownSec.toFixed(1)}s CD
              </span>
            </div>

            {templateDesc && <p className="companion-ability-desc">{templateDesc}</p>}

            <div className="companion-synergy-box">
              <span className="companion-synergy-note">⚡ {roleTheme.synergyDesc}</span>
            </div>
          </div>
        )}

        {stage === 'fusion' && (
          /* Payoff B: Duplicate Twin-Crest Convergence & ★ -> ★★ -> ★★★ Star-Up Ceremony */
          <div className="companion-fusion-stage">
            <div className="companion-fusion-converge" aria-hidden="true">
              <span className="companion-fusion-flash" />
              <span className="soul-shatter-ring soul-shatter-ring--gold" />
              {SOUL_WISP_VECTORS.map((wisp, idx) => (
                <span
                  key={idx}
                  className={[
                    'chest-burst-spark',
                    'chest-burst-spark--diamond',
                    idx % 2 === 0 ? 'soul-wisp--role' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      '--sx': wisp.sx,
                      '--sy': wisp.sy,
                      animationDelay: fastSkipped || reducedMotion ? '0ms' : wisp.delay,
                    } as React.CSSProperties
                  }
                />
              ))}

              {petIconUrl && !reducedMotion && !fastSkipped && (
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

              <div
                className={[
                  'companion-reveal-portrait-frame',
                  `rarity--${companion.rarity}`,
                  isMaxStar ? 'companion-reveal-portrait-frame--max' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {petIconUrl && (
                  <img
                    src={petIconUrl}
                    alt={companion.name}
                    className="companion-altar-sprite"
                    draggable={false}
                  />
                )}
              </div>
            </div>

            <h2 className="chest-title">{companion.name}</h2>

            {/* 3-Socket Star Pip Progression Illuminating the Newly Ignited Star */}
            <div
              className="companion-star-ceremony-row"
              aria-label={`Upgraded from ${previousLevel} stars to ${newLevel} stars`}
            >
              {[1, 2, 3].map((starIdx) => {
                const isEarned = starIdx <= newLevel;
                const isNewlyIgnited = starIdx > previousLevel && starIdx <= newLevel;
                return (
                  <span
                    key={starIdx}
                    className={[
                      'fusion-star-pip',
                      isEarned ? 'fusion-star-pip--lit' : 'fusion-star-pip--empty',
                      isNewlyIgnited ? 'fusion-star-pip--ignited' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    ★
                  </span>
                );
              })}
              {isMaxStar && <span className="fusion-max-crown-pill">MAX!</span>}
            </div>

            <div className="companion-fusion-deltas">
              <span className="fusion-delta-pill">
                LV.{previousLevel} → LV.{newLevel}
              </span>
              <span className="fusion-delta-pill fusion-delta-pill--gold">
                {formatCompanionPrimaryStat(companion.type, previousPower)} →{' '}
                {companion.type === 'defend' ? scaleShieldGain(newPower) : newPower} (+35%)
              </span>
              {promotedRarity && (
                <span className={`companion-rarity-pill rarity--${companion.rarity}`}>
                  PROMOTED: {companion.rarity.toUpperCase()}
                </span>
              )}
            </div>

            <div className="companion-synergy-box">
              <span className="companion-synergy-note">⚡ {roleTheme.synergyDesc}</span>
            </div>
          </div>
        )}

        <button
          type="button"
          className="menu-btn-primary chest-collect-btn"
          onClick={(e) => {
            e.stopPropagation();
            handleAdvanceOrClose();
          }}
        >
          {stage === finalStage
            ? wasFused
              ? isMaxStar
                ? 'ASCENDED! RETURN TO BAG ▸'
                : 'FUSION COMPLETE! RETURN ▸'
              : 'WELCOME ALLY ▸'
            : 'UNSEAL NOW ▸'}
        </button>
      </div>
    </div>
  );
}
