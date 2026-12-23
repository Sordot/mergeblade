import { calculateCompanionEffectivePower } from '../engine';
import { useGameStore } from '../store/gameStore';

const ROLE_LABELS = {
  attack: 'ATK',
  defend: 'DEF',
  heal: 'HEAL',
} as const;

export function CompanionBar() {
  const companionEntries = useGameStore((state) => state.companions.companions);

  return (
    <section className="companion-bar" aria-label="Active companions">
      <div className="companion-bar-label">
        <span>Companions</span>
        <span>{companionEntries.length} Active</span>
      </div>

      <div className="companion-strip">
        {companionEntries.length === 0 ? (
          <div className="companion-empty">Open a Companion Box to recruit allies</div>
        ) : (
          companionEntries.map(({ companion }) => {
            const effectivePower = calculateCompanionEffectivePower(companion);
            return (
              <div
                key={companion.instanceId}
                className={`companion-pill companion-pill--${companion.rarity}`}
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
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
