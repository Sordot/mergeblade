import { useEffect, useState } from 'react';
import { ENEMY_SPRITE_MANIFEST, spriteAtlas } from '../assets/sprites';
import { sfx } from '../audio/sfx';
import { BIOMES_BY_ID } from '../data/biomes';
import { HERO_CLASSES, HERO_CLASSES_BY_ID } from '../data/classes';
import { ALL_ENEMIES } from '../data/enemies';
import { STARTER_ARMOR, STARTER_ITEMS, STARTER_RELICS, STARTER_WEAPONS } from '../data/items';
import {
  MASTERY_FEATS,
  UI_THEMES,
  getShapeDimensions,
  getWeaponTempoProfile,
  type ItemDefinition,
} from '../engine';
import { useGameStore } from '../store/gameStore';

export type CodexTab = 'gear' | 'bestiary' | 'history' | 'feats';

interface CodexModalProps {
  open: boolean;
  initialTab?: CodexTab;
  onClose: () => void;
}

const SET_BONUS_REFERENCE = [
  { name: '2× Flame', members: 'Ember Stone, Cinder Shard', effect: 'Burn ticks 20% faster (0.40s)' },
  { name: '2× Frost', members: 'Frost Hook, Chrono Prism', effect: '+0.15x Punish Multiplier' },
  { name: '2× Storm', members: 'Storm Sigil, Chrono Prism', effect: '+8% Crit & +10% Shock chance' },
  { name: '2× Blood', members: 'Reaper Hook', effect: '+3 Bleed DMG/stack & +6% Crit' },
  {
    name: '2× Bastion',
    members: 'Armor, Bastion Idol, Titan Core',
    effect: '+10% Max HP',
  },
  { name: '2× Vanguard', members: 'Any 2+ Weapons', effect: '+7.2% Weapon ATK' },
] as const;

function ShapeMiniGrid({ item }: { item: ItemDefinition }) {
  const { rows, cols } = getShapeDimensions(item.shape);
  const occupied = new Set(item.shape.map(([r, c]) => `${r},${c}`));
  return (
    <div
      className="codex-shape-grid"
      style={{
        gridTemplateColumns: `repeat(${cols}, 8px)`,
        gridTemplateRows: `repeat(${rows}, 8px)`,
      }}
      aria-hidden="true"
    >
      {Array.from({ length: rows * cols }, (_, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const filled = occupied.has(`${r},${c}`);
        return (
          <span
            key={`${r}-${c}`}
            className={`codex-shape-cell ${filled ? 'codex-shape-cell--filled' : ''}`}
          />
        );
      })}
    </div>
  );
}

export function CodexModal({ open, initialTab = 'gear', onClose }: CodexModalProps) {
  const meta = useGameStore((state) => state.meta);
  const [tab, setTab] = useState<CodexTab>(initialTab);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const discoveredItems = new Set(meta.discoveredItemIds);
  const discoveredEnemies = new Set(meta.discoveredEnemyIds);
  const unlockedFeats = new Set(meta.unlockedFeatIds);

  const renderGearGroup = (title: string, items: readonly ItemDefinition[]) => (
    <div className="codex-group">
      <h3 className="codex-group-title">{title}</h3>
      <div className="codex-gear-grid">
        {items.map((item) => {
          const isSeen = discoveredItems.has(item.id);
          const iconUrl = spriteAtlas.getItemIconUrl(item.archetype);
          return (
            <div
              key={item.id}
              className={`codex-item-card ${!isSeen ? 'codex-item-card--locked' : ''}`}
            >
              <div className="codex-item-head">
                <div className="codex-item-icon-wrap">
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt={isSeen ? item.name : 'Undiscovered item'}
                      className={`codex-item-icon ${!isSeen ? 'codex-silhouette' : ''}`}
                    />
                  ) : (
                    <span className="codex-icon-fallback">?</span>
                  )}
                </div>
                <div className="codex-item-title-col">
                  <span className="codex-item-name">{isSeen ? item.name : '???'}</span>
                  <span className="codex-item-cat">{item.category.toUpperCase()}</span>
                </div>
                <ShapeMiniGrid item={item} />
              </div>

              {isSeen ? (
                <>
                  {item.category === 'weapon' &&
                    (() => {
                      const tempo = getWeaponTempoProfile(item);
                      const baseDmg = item.baseStats.damage ?? 0;
                      const dps = Math.round((baseDmg / tempo.attackCooldownSec) * 10) / 10;
                      return (
                        <div className="inspector-stats-row">
                          <span className="stat-chip">
                            {tempo.attackCooldownSec.toFixed(2)}s • {tempo.speedLabel}
                          </span>
                          <span className="stat-chip">
                            ATK {baseDmg} ({dps} DPS)
                          </span>
                          {tempo.staggerSec > 0 && (
                            <span className="stat-chip">
                              +{tempo.staggerSec.toFixed(2)}s Stagger (Boss +
                              {(tempo.staggerSec * 0.5).toFixed(2)}s)
                            </span>
                          )}
                          {tempo.chargeGainMultiplier > 1 && (
                            <span className="affix-chip">
                              +{Math.round((tempo.chargeGainMultiplier - 1) * 100)}% Charge
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  <p className="codex-item-desc">{item.description ?? 'Standard combat equipment.'}</p>
                </>
              ) : (
                <p className="codex-item-desc codex-item-desc--muted">
                  Loot, equip, or forge this piece in a run to record it.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Mergeblade Codex and Run History"
      onClick={() => {
        sfx.playUiSlabClick('close');
        onClose();
      }}
    >
      <div className="codex-modal-card" onClick={(e) => e.stopPropagation()}>
        <header className="camp-modal-header">
          <div>
            <h2 className="camp-modal-title">📖 Road Codex</h2>
            <p className="camp-modal-sub">
              Gear {discoveredItems.size}/{STARTER_ITEMS.length} • Bestiary{' '}
              {discoveredEnemies.size}/{ALL_ENEMIES.length} • Feats {unlockedFeats.size}/
              {MASTERY_FEATS.length} • History {meta.runHistory.length}/10
            </p>
          </div>
          <button
            type="button"
            className="camp-close-btn"
            onClick={() => {
              sfx.playUiSlabClick('close');
              onClose();
            }}
            aria-label="Close Codex"
          >
            ×
          </button>
        </header>

        <div className="obsidian-divider" aria-hidden="true" />

        <div className="drawer-tab-bar" role="tablist" aria-label="Codex sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gear'}
            className={`drawer-tab-btn ${tab === 'gear' ? 'drawer-tab-btn--active' : ''}`}
            onClick={() => {
              if (tab !== 'gear') {
                sfx.playUiSlabClick('tab');
                setTab('gear');
              }
            }}
          >
            Gear & Sets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bestiary'}
            className={`drawer-tab-btn ${tab === 'bestiary' ? 'drawer-tab-btn--active' : ''}`}
            onClick={() => {
              if (tab !== 'bestiary') {
                sfx.playUiSlabClick('tab');
                setTab('bestiary');
              }
            }}
          >
            Bestiary
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={`drawer-tab-btn ${tab === 'history' ? 'drawer-tab-btn--active' : ''}`}
            onClick={() => {
              if (tab !== 'history') {
                sfx.playUiSlabClick('tab');
                setTab('history');
              }
            }}
          >
            Run History
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'feats'}
            className={`drawer-tab-btn ${tab === 'feats' ? 'drawer-tab-btn--active' : ''}`}
            onClick={() => {
              if (tab !== 'feats') {
                sfx.playUiSlabClick('tab');
                setTab('feats');
              }
            }}
          >
            Feats ({unlockedFeats.size}/{MASTERY_FEATS.length})
          </button>
        </div>

        <div className="codex-body">
          {tab === 'gear' && (
            <div className="codex-section-stack">
              {renderGearGroup('Weapons (1×2 & 1×3)', STARTER_WEAPONS)}
              {renderGearGroup('Armor (1×2)', STARTER_ARMOR)}
              {renderGearGroup('Polyomino Synergy Relics', STARTER_RELICS)}

              <div className="codex-group">
                <h3 className="codex-group-title">Hero Class Ultimates</h3>
                <div className="codex-sets-list">
                  {HERO_CLASSES.map((hc) => (
                    <div key={hc.id} className="codex-set-row">
                      <span className="codex-set-name">⚡ {hc.name}</span>
                      <span className="codex-set-members">{hc.ultimate.name}</span>
                      <span className="codex-set-effect">{hc.ultimate.description}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="codex-group">
                <h3 className="codex-group-title">2-Piece Archetype Set Bonuses</h3>
                <div className="codex-sets-list">
                  {SET_BONUS_REFERENCE.map((setBonus) => (
                    <div key={setBonus.name} className="codex-set-row">
                      <span className="codex-set-name">★ {setBonus.name}</span>
                      <span className="codex-set-members">{setBonus.members}</span>
                      <span className="codex-set-effect">{setBonus.effect}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'bestiary' && (
            <div className="codex-bestiary-list">
              {ALL_ENEMIES.map((enemy) => {
                const isSeen = discoveredEnemies.has(enemy.id);
                const sheetUrl = ENEMY_SPRITE_MANIFEST[enemy.archetype]?.sheetUrl;

                return (
                  <div
                    key={enemy.id}
                    className={`codex-enemy-card ${enemy.isBoss ? 'codex-enemy-card--boss' : ''} ${
                      !isSeen ? 'codex-item-card--locked' : ''
                    }`}
                  >
                    <div className="codex-enemy-top">
                      <div
                        className={`codex-enemy-sprite ${!isSeen ? 'codex-silhouette' : ''}`}
                        style={
                          sheetUrl
                            ? { backgroundImage: `url(${sheetUrl})` }
                            : undefined
                        }
                        aria-hidden="true"
                      />
                      <div className="codex-enemy-info">
                        <div className="codex-enemy-name-row">
                          <h3 className="codex-enemy-name">{isSeen ? enemy.name : '???'}</h3>
                          {enemy.isBoss && <span className="codex-tag codex-tag--boss">BOSS</span>}
                          {enemy.isArmored && (
                            <span className="codex-tag codex-tag--armor">ARMORED</span>
                          )}
                        </div>
                        {isSeen ? (
                          <p className="codex-enemy-stats">
                            Base HP {enemy.maxHp} • Base ATK {enemy.attackDamage} • Approach{' '}
                            {enemy.approachDurationSec.toFixed(2)}s
                          </p>
                        ) : (
                          <p className="codex-enemy-stats">
                            Encounter this foe on the road to reveal its attack patterns.
                          </p>
                        )}
                      </div>
                    </div>

                    {isSeen && (
                      <div className="codex-move-list">
                        {enemy.approachShot && (
                          <div className="codex-move-row">
                            <span className="codex-move-name">
                              {enemy.approachShot.move.name}
                            </span>
                            <div className="codex-move-tags">
                              <span className="codex-move-meta">
                                {enemy.approachShot.move.telegraphSec.toFixed(2)}s •{' '}
                                {enemy.approachShot.move.damageMultiplier}×
                              </span>
                              <span className="codex-tag codex-tag--mode">RANGED</span>
                              {enemy.approachShot.move.telegraphSec <= 0.78 && (
                                <span className="codex-move-pill codex-move-pill--fast">FAST</span>
                              )}
                              {enemy.approachShot.move.heavyImpact && (
                                <span className="codex-move-pill codex-move-pill--heavy">
                                  HEAVY
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                        {enemy.moves.map((move) => (
                          <div key={move.id} className="codex-move-row">
                            <span className="codex-move-name">{move.name}</span>
                            <div className="codex-move-tags">
                              <span className="codex-move-meta">
                                {move.telegraphSec.toFixed(2)}s • {move.damageMultiplier}×
                              </span>
                              {move.telegraphSec <= 0.78 && (
                                <span className="codex-move-pill codex-move-pill--fast">FAST</span>
                              )}
                              {move.heavyImpact && (
                                <span className="codex-move-pill codex-move-pill--heavy">
                                  HEAVY
                                </span>
                              )}
                              {move.animVariant === 'signature' && (
                                <span className="codex-tag codex-tag--boss">SIGNATURE</span>
                              )}
                              {move.followUpMoveId && (
                                <span className="codex-tag codex-tag--mode">COMBO</span>
                              )}
                              {move.counterStanceSec && (
                                <span className="codex-tag codex-tag--armor">COUNTER</span>
                              )}
                              {move.feintPauseSec && (
                                <span className="codex-tag codex-tag--feint">FEINT</span>
                              )}
                              {move.enragedOnly && (
                                <span className="codex-tag codex-tag--boss">PHASE 2</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'history' && (
            <div className="codex-history-list">
              {meta.runHistory.length === 0 ? (
                <p className="codex-empty-msg">
                  No completed runs recorded yet. Embark on a road to log your history!
                </p>
              ) : (
                meta.runHistory.map((entry) => {
                  const biome = BIOMES_BY_ID[entry.biomeId]?.name ?? entry.biomeId;
                  const heroClass = HERO_CLASSES_BY_ID[entry.classId]?.name ?? entry.classId;
                  const dateLabel = entry.dateIso.slice(0, 10);
                  return (
                    <div
                      key={entry.id}
                      className={`codex-history-row ${
                        entry.victory ? 'codex-history-row--victory' : ''
                      }`}
                    >
                      <div className="codex-history-top">
                        <span className="codex-history-title">
                          {heroClass} • {biome}
                          {entry.ascensionLevel > 0 ? ` (A${entry.ascensionLevel})` : ''}
                        </span>
                        <div className="codex-history-badges">
                          <span className="codex-tag codex-tag--mode">
                            {entry.mode.toUpperCase()}
                          </span>
                          <span
                            className={`codex-tag ${
                              entry.victory ? 'codex-tag--victory' : 'codex-tag--defeat'
                            }`}
                          >
                            {entry.victory ? 'VICTORY' : `WAVE ${entry.waveReached}`}
                          </span>
                        </div>
                      </div>
                      <div className="codex-history-sub">
                        <span>{dateLabel}</span>
                        <span>🛡 {entry.perfectParries + entry.perfectDodges} Perfect Defends</span>
                        <span className={`summary-rarity--${entry.highestRarity}`}>
                          {entry.highestRarity.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'feats' && (
            <div className="codex-section-stack">
              <div className="feats-theme-milestones">
                <div className="codex-feats-progress-bar-wrap">
                  <div className="codex-feats-progress-head">
                    <span>Mastery Progress</span>
                    <span className="codex-feats-progress-label">
                      {unlockedFeats.size} / {MASTERY_FEATS.length} Feats
                    </span>
                  </div>
                  <div className="codex-feats-progress-track" aria-hidden="true">
                    <div
                      className="codex-feats-progress-fill"
                      style={{
                        width: `${Math.round((unlockedFeats.size / Math.max(1, MASTERY_FEATS.length)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                {UI_THEMES.filter((t) => t.requiredFeats > 0).map((theme) => {
                  const unlocked = unlockedFeats.size >= theme.requiredFeats;
                  return (
                    <span
                      key={theme.id}
                      className={`feat-milestone-pill ${
                        unlocked ? 'feat-milestone-pill--unlocked' : ''
                      }`}
                    >
                      {unlocked ? '✓' : '🔒'} {theme.requiredFeats} Feats: {theme.name} Theme
                    </span>
                  );
                })}
              </div>

              <div className="codex-feats-grid">
                {MASTERY_FEATS.map((feat) => {
                  const earned = unlockedFeats.has(feat.id);
                  return (
                    <div
                      key={feat.id}
                      className={`codex-feat-card ${
                        earned ? 'codex-feat-card--unlocked' : 'codex-item-card--locked'
                      }`}
                    >
                      <span className="codex-feat-icon" aria-hidden="true">
                        {feat.icon}
                      </span>
                      <div className="codex-feat-info">
                        <div className="codex-feat-head">
                          <span className="codex-item-name">{feat.name}</span>
                          <span
                            className={`codex-tag ${
                              earned ? 'codex-tag--victory' : 'codex-tag--armor'
                            }`}
                          >
                            {earned ? 'UNLOCKED' : 'LOCKED'}
                          </span>
                        </div>
                        <p className="codex-item-desc">{feat.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
