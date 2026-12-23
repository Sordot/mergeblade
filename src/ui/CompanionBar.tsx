import { calculateCompanionEffectivePower } from '../engine';
import { useGameStore } from '../store/gameStore';

const ROLE_LABELS = {
  attack: 'ATK',
  defend: 'DEF',
  heal: 'HEAL',
} as const;

export function CompanionBar() {
  const companionEntries = useGameStore((state) => state.combat.companions.companions);
  const elapsedSec = useGameStore((state) => state.combat.companions.elapsedSec);

  return (
    <section className="companion-bar" aria-label="Active companions">
      <div className="companion-strip">
        {companionEntries.length === 0 ? (
          <div className="companion-empty">Open a Companion Box to recruit allies</div>
        ) : (
          companionEntries.map(({ companion, cooldownRemainingSec, lastTriggeredAtSec }) => {
            const effectivePower = calculateCompanionEffectivePower(companion);
            const readinessPct = Math.min(
              100,
              Math.max(
                0,
                ((companion.cooldownSec - cooldownRemainingSec) /
                  Math.max(0.01, companion.cooldownSec)) *
                  100,
              ),
            );
            const justTriggered =
              lastTriggeredAtSec !== null && Math.abs(elapsedSec - lastTriggeredAtSec) < 0.35;

            return (
              <div
                key={companion.instanceId}
                className={[
                  'companion-pill',
                  `companion-pill--${companion.rarity}`,
                  justTriggered ? 'companion-pill--pulse' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={`${companion.name} — ${companion.rarity} Lv.${companion.level} (${effectivePower} power / ${companion.cooldownSec}s)`}
              >
                <span className={`companion-role-badge companion-role-badge--${companion.type}`}>
                  {ROLE_LABELS[companion.type]}
                </span>
                <div className="companion-meta">
                  <span className="companion-name">{companion.name}</span>
                  <span className="companion-stats">
                    Lv.{companion.level} • PWR {effectivePower}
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
