import { sfx } from '../audio/sfx';
import { CAMP_UPGRADE_DEFINITIONS, getCampUpgradeCost } from '../engine';
import { useGameStore } from '../store/gameStore';

interface CampModalProps {
  open: boolean;
  onClose: () => void;
}

export function CampModal({ open, onClose }: CampModalProps) {
  const meta = useGameStore((state) => state.meta);
  const buyCampUpgrade = useGameStore((state) => state.buyCampUpgrade);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Camp Upgrades"
      onClick={() => {
        sfx.playUiSlabClick('close');
        onClose();
      }}
    >
      <div className="camp-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="camp-modal-header">
          <div>
            <h2 className="camp-modal-title">⛺ Camp Upgrades</h2>
            <p className="camp-modal-sub">
              Spend Ascension Keys earned from Road Bosses for permanent perks.
            </p>
          </div>
          <div className="camp-modal-header-right">
            <span className="ascension-key-pill" aria-label="Available Ascension Keys">
              🗝 {meta.ascensionKeys} Key{meta.ascensionKeys === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="camp-close-btn"
              onClick={() => {
                sfx.playUiSlabClick('close');
                onClose();
              }}
              aria-label="Close Camp Upgrades"
            >
              ×
            </button>
          </div>
        </div>

        <div className="obsidian-divider" aria-hidden="true" />

        <div className="camp-upgrade-list">
          {CAMP_UPGRADE_DEFINITIONS.map((upgrade) => {
            const level = meta.campUpgrades[upgrade.id] ?? 0;
            const cost = getCampUpgradeCost(upgrade.id, level);
            const isMaxed = cost === null;
            const canAfford = cost !== null && meta.ascensionKeys >= cost;
            const currentEffect = level > 0 ? upgrade.effectLabels[level - 1] : 'None yet';
            const nextEffect = !isMaxed ? upgrade.effectLabels[level] : 'MAXED';

            return (
              <div key={upgrade.id} className="camp-upgrade-row">
                <div className="camp-upgrade-info">
                  <div className="camp-upgrade-title-line">
                    <h3 className="camp-upgrade-name">{upgrade.name}</h3>
                    <span className="camp-level-pill">
                      Lv.{level}/{upgrade.maxLevel}
                    </span>
                    <div className="camp-pips-row" aria-hidden="true">
                      {Array.from({ length: upgrade.maxLevel }, (_, idx) => (
                        <span
                          key={idx}
                          className={`camp-pip ${idx < level ? 'camp-pip--filled' : ''}`}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="camp-upgrade-desc">{upgrade.description}</p>
                  <div className="camp-upgrade-effects">
                    <span className="camp-effect-current">Current: {currentEffect}</span>
                    {!isMaxed && <span className="camp-effect-next">Next: {nextEffect}</span>}
                  </div>
                </div>

                <button
                  type="button"
                  className={`camp-buy-btn ${isMaxed ? 'camp-buy-btn--maxed' : ''}`}
                  disabled={isMaxed || !canAfford}
                  onClick={() => buyCampUpgrade(upgrade.id)}
                >
                  {isMaxed ? '✓ MAXED' : `🗝 ${cost} Buy`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
