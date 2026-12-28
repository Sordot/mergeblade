import { useEffect, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  MAX_COMPANION_LEVEL,
  calculateCompanionEffectivePower,
  calculateDefendCompanionShield,
} from '../engine';
import { useGameStore, type CompanionFuseFlash } from '../store/gameStore';

const ROLE_LABELS = {
  attack: 'ATK',
  defend: 'DEF',
  heal: 'HEAL',
} as const;

export function CompanionBar() {
  // Stable roster metadata reference (only changes when recruiting/leveling companions)
  const roster = useGameStore((state) => state.companions.companions);
  const lastCompanionFuse = useGameStore((state) => state.lastCompanionFuse);
  const clearLastCompanionFuse = useGameStore((state) => state.clearLastCompanionFuse);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);

  const [activeFuse, setActiveFuse] = useState<CompanionFuseFlash | null>(null);

  useEffect(() => {
    if (!lastCompanionFuse) return;
    setActiveFuse(lastCompanionFuse);
    const timer = window.setTimeout(
      () => {
        setActiveFuse((curr) =>
          curr?.timestamp === lastCompanionFuse.timestamp ? null : curr,
        );
        clearLastCompanionFuse();
      },
      reducedMotion ? 520 : 1350,
    );
    return () => window.clearTimeout(timer);
  }, [lastCompanionFuse, reducedMotion, clearLastCompanionFuse]);

  // Primitive quantized signature (~10-15Hz bar steps + immediate trigger pulse toggle)
  const progressSignature = useGameStore((state) => {
    const { companions, elapsedSec } = state.combat.companions;
    return companions
      .map(({ companion, cooldownRemainingSec, lastTriggeredAtSec }) => {
        const rawPct =
          ((companion.cooldownSec - cooldownRemainingSec) / Math.max(0.01, companion.cooldownSec)) *
          100;
        const bucketPct = Math.min(100, Math.max(0, Math.round(rawPct / 5) * 5));
        const pulse =
          lastTriggeredAtSec !== null && Math.abs(elapsedSec - lastTriggeredAtSec) < 0.35 ? 1 : 0;
        return `${bucketPct}:${pulse}`;
      })
      .join('|');
  });

  const progressParts = progressSignature ? progressSignature.split('|') : [];

  return (
    <section className="companion-bar" aria-label="Active companions">
      <div className="companion-strip">
        {roster.length === 0 ? (
          <div className="companion-empty">Open a Companion Box to recruit allies</div>
        ) : (
          roster.map(({ companion }, idx) => {
            const effectivePower = calculateCompanionEffectivePower(companion);
            const displayStatLabel =
              companion.type === 'defend'
                ? `SHD ${calculateDefendCompanionShield(companion)}`
                : companion.type === 'heal'
                  ? `HEAL ${effectivePower}`
                  : `PWR ${effectivePower}`;
            const [pctStr = '0', pulseStr = '0'] = (progressParts[idx] ?? '0:0').split(':');
            const readinessPct = Number(pctStr);
            const justTriggered = pulseStr === '1';
            const activeCelebration =
              activeFuse?.instanceId === companion.instanceId ? activeFuse : null;
            const justFused = Boolean(activeCelebration?.wasFused);
            const justArrived = Boolean(activeCelebration && !activeCelebration.wasFused);

            return (
              <div
                key={companion.instanceId}
                className={[
                  'companion-pill',
                  `companion-pill--${companion.rarity}`,
                  justTriggered ? 'companion-pill--pulse' : '',
                  justFused ? 'companion-pill--fused-celebration' : '',
                  justArrived ? `companion-pill--arrived companion-pill--arrived-${companion.type}` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={`${companion.name} — ${companion.rarity} Lv.${companion.level} (${displayStatLabel} / ${companion.cooldownSec}s)`}
              >
                {activeCelebration && (
                  <span
                    className={[
                      'companion-fuse-float',
                      justArrived ? 'companion-fuse-float--arrival' : '',
                      activeCelebration.newLevel >= MAX_COMPANION_LEVEL && justFused
                        ? 'companion-fuse-float--max'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-live="polite"
                  >
                    {justFused
                      ? activeCelebration.newLevel >= MAX_COMPANION_LEVEL
                        ? '★★★ MAX!'
                        : `${'★'.repeat(activeCelebration.newLevel)} LV.${activeCelebration.newLevel}!`
                      : '✦ NEW ALLY!'}
                  </span>
                )}
                {spriteAtlas.getCompanionIconUrl(companion.id) ? (
                  <img
                    src={spriteAtlas.getCompanionIconUrl(companion.id)!}
                    alt=""
                    className={`companion-portrait companion-portrait--${companion.type}`}
                    draggable={false}
                  />
                ) : (
                  <span className={`companion-role-badge companion-role-badge--${companion.type}`}>
                    {ROLE_LABELS[companion.type]}
                  </span>
                )}
                <div className="companion-meta">
                  <div className="companion-name-row">
                    <span className="companion-name">{companion.name}</span>
                    <span
                      className={`companion-stars ${companion.level >= 2 ? 'companion-stars--fused' : ''}`}
                      aria-label={`Level ${companion.level}`}
                    >
                      {'★'.repeat(Math.max(1, Math.min(3, companion.level)))}
                    </span>
                  </div>
                  <span className="companion-stats">
                    Lv.{companion.level} • {displayStatLabel}
                  </span>
                  <div className="companion-cd-track" aria-hidden="true">
                    <div
                      className={`companion-cd-fill companion-cd-fill--${companion.type}`}
                      style={{ width: `${readinessPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
