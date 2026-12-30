import { memo, useEffect, useRef, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import {
  MAX_COMPANION_LEVEL,
  calculateCompanionEffectivePower,
  calculateDefendCompanionShield,
  getCampBonuses,
} from '../engine';
import { useGameStore, type CompanionFuseFlash } from '../store/gameStore';

const ROLE_LABELS = {
  attack: 'ATK',
  defend: 'DEF',
  heal: 'HEAL',
} as const;

export const CompanionBar = memo(function CompanionBar() {
  // Stable roster metadata reference (only changes when recruiting/leveling companions)
  const roster = useGameStore((state) => state.companions.companions);
  const maxCompanions = useGameStore((state) => getCampBonuses(state.meta).maxCompanions);
  const lastCompanionFuse = useGameStore((state) => state.lastCompanionFuse);
  const clearLastCompanionFuse = useGameStore((state) => state.clearLastCompanionFuse);
  const reducedMotion = useGameStore((state) => state.settings.reducedMotion);

  const [activeFuse, setActiveFuse] = useState<CompanionFuseFlash | null>(null);
  const [castingMap, setCastingMap] = useState<Record<string, boolean>>({});
  const prevTriggersRef = useRef<Record<string, number>>({});
  const castTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = castTimersRef.current;
    return () => {
      for (const key of Object.keys(timers)) {
        window.clearTimeout(timers[key]);
      }
    };
  }, []);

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

  // Primitive quantized signature (~10-15Hz bar steps + discrete triggerCount counter)
  const progressSignature = useGameStore((state) => {
    const { companions } = state.combat.companions;
    return companions
      .map(({ companion, cooldownRemainingSec, triggerCount }) => {
        const rawPct =
          ((companion.cooldownSec - cooldownRemainingSec) / Math.max(0.01, companion.cooldownSec)) *
          100;
        const bucketPct = Math.min(100, Math.max(0, Math.round(rawPct / 5) * 5));
        return `${companion.instanceId}:${bucketPct}:${triggerCount}`;
      })
      .join('|');
  });

  useEffect(() => {
    if (!progressSignature) return;
    const parts = progressSignature.split('|');
    const prevMap = prevTriggersRef.current;
    const firedIds: string[] = [];

    for (let i = 0; i < parts.length; i++) {
      const [instId = '', , trigStr = '0'] = parts[i].split(':');
      if (!instId) continue;
      const trig = Number(trigStr) || 0;
      const prev = prevMap[instId];
      if (prev === undefined || trig < prev) {
        prevMap[instId] = trig;
      } else if (trig > prev) {
        prevMap[instId] = trig;
        firedIds.push(instId);
      }
    }

    if (firedIds.length === 0) return;

    setCastingMap((curr) => {
      const next = { ...curr };
      for (const id of firedIds) {
        next[id] = true;
      }
      return next;
    });

    for (const id of firedIds) {
      if (castTimersRef.current[id] !== undefined) {
        window.clearTimeout(castTimersRef.current[id]);
      }
      castTimersRef.current[id] = window.setTimeout(() => {
        delete castTimersRef.current[id];
        setCastingMap((curr) => {
          if (!curr[id]) return curr;
          const next = { ...curr };
          delete next[id];
          return next;
        });
      }, 220);
    }
  }, [progressSignature]);

  if (roster.length === 0) {
    return null;
  }

  const progressParts = progressSignature ? progressSignature.split('|') : [];
  const slotCount = Math.min(3, Math.max(roster.length, maxCompanions));
  const emptySlotCount = Math.max(0, slotCount - roster.length);

  return (
    <section className="companion-cradle" aria-label="Active companions">
      <div className="companion-cradle-grid">
        {roster.map(({ companion }, idx) => {
          const effectivePower = calculateCompanionEffectivePower(companion);
          const displayStatLabel =
            companion.type === 'defend'
              ? `SHD ${calculateDefendCompanionShield(companion)}`
              : companion.type === 'heal'
                ? `HL ${effectivePower}`
                : `ATK ${effectivePower}`;
          const [, pctStr = '0'] = (progressParts[idx] ?? ':0:0').split(':');
          const readinessPct = Number(pctStr);
          const activeCelebration =
            activeFuse?.instanceId === companion.instanceId ? activeFuse : null;
          const justFused = Boolean(activeCelebration?.wasFused);
          const justArrived = Boolean(activeCelebration && !activeCelebration.wasFused);
          const isCasting = Boolean(castingMap[companion.instanceId]) && !justFused && !justArrived;
          const portraitUrl = spriteAtlas.getCompanionIconUrl(companion.id);

          return (
            <div
              key={companion.instanceId}
              className={[
                'companion-slot',
                `companion-slot--${companion.rarity}`,
                isCasting
                  ? `companion-slot--casting companion-slot--casting-${companion.type}`
                  : '',
                justFused ? 'companion-slot--fused-celebration' : '',
                justArrived
                  ? `companion-slot--arrived companion-slot--arrived-${companion.type}`
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`${companion.name} — ${companion.rarity.toUpperCase()} Lv.${companion.level} (${displayStatLabel} / ${companion.cooldownSec}s)`}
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

              <div className="companion-slot-top">
                {portraitUrl ? (
                  <img
                    src={portraitUrl}
                    alt=""
                    className={`companion-portrait companion-portrait--${companion.type}`}
                    draggable={false}
                  />
                ) : (
                  <span className={`companion-role-badge companion-role-badge--${companion.type}`}>
                    {ROLE_LABELS[companion.type]}
                  </span>
                )}
                <div className="companion-slot-info">
                  <span
                    className={`companion-stars ${
                      companion.level >= 2 ? 'companion-stars--fused' : ''
                    }`}
                    aria-label={`Level ${companion.level}`}
                  >
                    {'★'.repeat(Math.max(1, Math.min(3, companion.level)))}
                  </span>
                  <span className={`companion-stat-tag companion-stat-tag--${companion.type}`}>
                    {displayStatLabel}
                  </span>
                </div>
              </div>

              <div className="companion-cd-track" aria-hidden="true">
                <div
                  className={`companion-cd-fill companion-cd-fill--${companion.type}`}
                  style={{ width: `${readinessPct}%` }}
                />
              </div>
            </div>
          );
        })}

        {Array.from({ length: emptySlotCount }, (_, idx) => (
          <div
            key={`empty_slot_${idx}`}
            className="companion-slot companion-slot--empty"
            aria-hidden="true"
            title="Empty companion slot"
          >
            <span className="companion-empty-rune">◇</span>
          </div>
        ))}
      </div>
    </section>
  );
});
