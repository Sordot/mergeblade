import { memo, useMemo } from 'react';
import { ENEMY_SPRITE_MANIFEST } from '../assets/sprites';
import { BIOMES, BIOMES_BY_ID } from '../data/biomes';
import { ENEMIES_BY_ID } from '../data/enemies';
import {
  getAscensionModifiers,
  getMaxUnlockedAscension,
  type BiomeId,
  type MetaProfile,
} from '../engine';

interface WorldMapProps {
  meta: MetaProfile;
  selectedBiomeId: BiomeId;
  ascensionByBiome: Record<BiomeId, number>;
  onSelectBiome: (biomeId: BiomeId) => void;
  onAdjustAscension: (biomeId: BiomeId, delta: number) => void;
}

const BIOME_ICONS: Readonly<Record<BiomeId, string>> = {
  twilight_road: '🌙',
  blighted_mire: '☠️',
  ashen_wastes: '🔥',
  frostspire_keep: '❄️',
  iron_citadel: '🏰',
};

// Winding horizontal scenic road coordinates (viewBox 0 0 800 130)
const NODE_POSITIONS: readonly { x: number; y: number }[] = [
  { x: 75, y: 82 },
  { x: 238, y: 42 },
  { x: 400, y: 86 },
  { x: 562, y: 42 },
  { x: 725, y: 78 },
];

export const WorldMap = memo(function WorldMap({
  meta,
  selectedBiomeId,
  ascensionByBiome,
  onSelectBiome,
  onAdjustAscension,
}: WorldMapProps) {
  const unlockedSet = useMemo(() => new Set(meta.unlockedBiomeIds), [meta.unlockedBiomeIds]);
  const activeBiome = BIOMES_BY_ID[selectedBiomeId] ?? BIOMES[0];
  const maxAsc = getMaxUnlockedAscension(meta, activeBiome.id);
  const chosenAsc = Math.min(maxAsc, ascensionByBiome[activeBiome.id] ?? 0);
  const ascMods = getAscensionModifiers(chosenAsc);
  const bossDef = ENEMIES_BY_ID[activeBiome.bossId];
  const bossSheetUrl = bossDef ? ENEMY_SPRITE_MANIFEST[bossDef.archetype]?.sheetUrl : null;
  const standardFoes = activeBiome.standardEnemyIds
    .map((id) => ENEMIES_BY_ID[id])
    .filter((def): def is NonNullable<typeof def> => Boolean(def));

  return (
    <div className="world-map-shell" role="region" aria-label="5-Biome World Road Map">
      {/* Winding 5-Biome Road Path */}
      <div className="world-map-track">
        <svg
          className="world-map-svg"
          viewBox="0 0 800 130"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="goldVeinRoad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#a6741b" />
              <stop offset="48%" stopColor="#ffe793" />
              <stop offset="100%" stopColor="#f5c84c" />
            </linearGradient>
          </defs>
          {BIOMES.slice(0, -1).map((biome, idx) => {
            const p1 = NODE_POSITIONS[idx];
            const p2 = NODE_POSITIONS[idx + 1];
            const nextBiome = BIOMES[idx + 1];
            const segmentLit = unlockedSet.has(biome.id) && unlockedSet.has(nextBiome.id);
            const midX = (p1.x + p2.x) * 0.5;
            const pathD = `M ${p1.x} ${p1.y} C ${midX} ${p1.y}, ${midX} ${p2.y}, ${p2.x} ${p2.y}`;
            return (
              <g key={`${biome.id}-${nextBiome.id}`}>
                {segmentLit ? (
                  <>
                    <path
                      d={pathD}
                      fill="none"
                      stroke="rgba(245, 200, 76, 0.25)"
                      strokeWidth={11}
                      strokeLinecap="round"
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke="url(#goldVeinRoad)"
                      strokeWidth={4.5}
                      strokeLinecap="round"
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#fff7d6"
                      strokeWidth={1.35}
                      strokeLinecap="round"
                      opacity={0.85}
                    />
                  </>
                ) : (
                  <path
                    d={pathD}
                    fill="none"
                    stroke="rgba(147, 94, 232, 0.34)"
                    strokeWidth={3}
                    strokeDasharray="7 7"
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })}
        </svg>

        <div className="world-map-nodes">
          {BIOMES.map((biome, idx) => {
            const unlocked = unlockedSet.has(biome.id);
            const isSelected = activeBiome.id === biome.id;
            const highestCleared = meta.highestAscensionByBiome[biome.id] ?? -1;
            const isTopRow = idx % 2 === 1;

            return (
              <button
                key={biome.id}
                type="button"
                className={[
                  'world-map-node',
                  isTopRow ? 'world-map-node--upper' : 'world-map-node--lower',
                  unlocked ? 'world-map-node--unlocked' : 'world-map-node--locked',
                  isSelected ? 'world-map-node--selected' : '',
                  highestCleared >= 0 ? 'world-map-node--cleared' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ '--node-accent': biome.palette.accentColor } as React.CSSProperties}
                disabled={!unlocked}
                onClick={() => {
                  if (unlocked) onSelectBiome(biome.id);
                }}
                aria-pressed={isSelected}
                title={
                  unlocked
                    ? `${biome.name} — ${biome.lootBias.label}`
                    : `Clear ${BIOMES_BY_ID[biome.unlockRequiresBiomeId ?? 'twilight_road']?.name ?? 'previous road'} to unlock`
                }
              >
                <span className="world-node-disc" aria-hidden="true">
                  {unlocked ? BIOME_ICONS[biome.id] : '🔒'}
                </span>
                <span className="world-node-name">{biome.name}</span>
                {highestCleared >= 0 ? (
                  <span className="world-node-crown">👑 A{highestCleared}</span>
                ) : unlocked ? (
                  <span className="world-node-step">Biome {idx + 1}</span>
                ) : (
                  <span className="world-node-step">Locked</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Attached Compact Biome Brief Card */}
      <div
        key={activeBiome.id}
        className="biome-brief-card"
        style={{ borderLeftColor: activeBiome.palette.accentColor }}
      >
        <div className="biome-brief-boss-col">
          <div
            className="biome-brief-boss-sprite"
            style={bossSheetUrl ? { backgroundImage: `url(${bossSheetUrl})` } : undefined}
            aria-label={bossDef ? `Wave 10 Boss: ${bossDef.name}` : 'Wave 10 Boss'}
          />
          <span className="biome-brief-boss-tag">W10 BOSS</span>
          <span className="biome-brief-boss-name">{bossDef?.name ?? 'Road Boss'}</span>
        </div>

        <div className="biome-brief-main">
          <div className="biome-brief-header">
            <div>
              <h3 className="biome-brief-title">{activeBiome.name}</h3>
              <p className="biome-brief-sub">{activeBiome.subtitle}</p>
            </div>
            <span
              className="biome-bias-pill"
              style={{ borderColor: activeBiome.palette.accentColor }}
            >
              ✦ {activeBiome.lootBias.label}
            </span>
          </div>

          <div className="biome-roster-chips" aria-label="Biome enemy roster">
            {standardFoes.map((foe) => (
              <span key={foe.id} className="biome-roster-chip">
                {foe.name}
                {foe.isArmored ? ' 🛡' : ''}
                {foe.approachShot ? ' 🏹' : ''}
              </span>
            ))}
          </div>

          <div className="biome-brief-footer">
            <div className="ascension-stepper biome-brief-stepper">
              <span className="ascension-stepper-label">
                Ascension {chosenAsc}
                {maxAsc > 0 ? ` / ${maxAsc}` : ''}
              </span>
              <div className="ascension-stepper-btns">
                <button
                  type="button"
                  className="stepper-btn"
                  disabled={chosenAsc <= 0}
                  onClick={() => onAdjustAscension(activeBiome.id, -1)}
                  aria-label={`Decrease ${activeBiome.name} Ascension`}
                >
                  −
                </button>
                <button
                  type="button"
                  className="stepper-btn"
                  disabled={chosenAsc >= maxAsc}
                  onClick={() => onAdjustAscension(activeBiome.id, 1)}
                  aria-label={`Increase ${activeBiome.name} Ascension`}
                >
                  +
                </button>
              </div>
            </div>

            {chosenAsc > 0 ? (
              <span className="biome-asc-inline">
                HP ×{ascMods.enemyHpMultiplier} • ATK ×{ascMods.enemyDamageMultiplier} • Loot +
                {Math.round(ascMods.rarityBoost * 100)}% • Scrap ×{ascMods.scrapRewardMultiplier}
              </span>
            ) : (
              <span className="biome-asc-inline biome-asc-inline--base">
                Standard Scaling • Enemy HP ×{activeBiome.hpMultiplier} • ATK ×
                {activeBiome.damageMultiplier}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
