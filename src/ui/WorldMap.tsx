import { memo, useMemo } from 'react';
import { ENEMY_SPRITE_MANIFEST } from '../assets/sprites';
import { sfx } from '../audio/sfx';
import { BIOMES, BIOMES_BY_ID } from '../data/biomes';
import { ENEMIES_BY_ID } from '../data/enemies';
import {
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

const BIOME_LOOT_FOCUS_LINE: Readonly<Record<BiomeId, string>> = {
  twilight_road: 'Balanced Drops • 10 Waves',
  blighted_mire: '+20% Relics • 10 Waves',
  ashen_wastes: '+20% Weapons • 10 Waves',
  frostspire_keep: '+20% Armor & +15% Scrap • 10 Waves',
  iron_citadel: '+10% Epic+ Odds • 10 Waves',
};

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
  const bossDef = ENEMIES_BY_ID[activeBiome.bossId];
  const bossSheetUrl = bossDef ? ENEMY_SPRITE_MANIFEST[bossDef.archetype]?.sheetUrl : null;

  return (
    <div className="world-map-shell" role="region" aria-label="5-Biome World Road Map">
      {/* Connected 5-Biome Road Rail */}
      <div className="world-road-rail-wrap">
        <div className="world-road-nodes" role="list">
          {BIOMES.map((biome, idx) => {
            const unlocked = unlockedSet.has(biome.id);
            const isSelected = activeBiome.id === biome.id;
            const highestCleared = meta.highestAscensionByBiome[biome.id] ?? -1;
            const prevUnlocked = idx > 0 && unlockedSet.has(BIOMES[idx - 1].id) && unlocked;

            return (
              <div key={biome.id} className="world-node-slot" role="listitem">
                {idx > 0 && (
                  <span
                    className={`world-road-segment ${
                      prevUnlocked ? 'world-road-segment--lit' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className={[
                    'world-map-node',
                    unlocked ? 'world-map-node--unlocked' : 'world-map-node--locked',
                    isSelected ? 'world-map-node--selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={!unlocked}
                  onClick={() => {
                    if (unlocked) {
                      if (!isSelected) sfx.playUiSlabClick('tab');
                      onSelectBiome(biome.id);
                    }
                  }}
                  aria-pressed={isSelected}
                  title={
                    unlocked
                      ? `${biome.name} — ${BIOME_LOOT_FOCUS_LINE[biome.id]}`
                      : `Clear ${BIOMES_BY_ID[biome.unlockRequiresBiomeId ?? 'twilight_road']?.name ?? 'previous road'} to unlock`
                  }
                >
                  <span className="world-node-name">{biome.name}</span>
                  <span
                    className={`world-node-tier ${
                      highestCleared >= 0 ? 'world-node-tier--cleared' : ''
                    }`}
                  >
                    {!unlocked
                      ? 'LOCKED'
                      : highestCleared >= 0
                        ? `A${highestCleared}`
                        : `ROAD ${idx + 1}`}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Uncluttered Biome Brief Card */}
      <div
        key={activeBiome.id}
        className="biome-brief-card"
        style={{ '--biome-accent': activeBiome.palette.accentColor } as React.CSSProperties}
      >
        <div className="biome-brief-portrait-socket">
          <div
            className="biome-brief-boss-sprite"
            style={bossSheetUrl ? { backgroundImage: `url(${bossSheetUrl})` } : undefined}
            role="img"
            aria-label={bossDef ? `Boss: ${bossDef.name}` : 'Road Boss'}
          />
        </div>

        <div className="biome-brief-info">
          <h3 className="biome-brief-title">{activeBiome.name}</h3>
          <p className="biome-brief-boss-line">
            BOSS: {(bossDef?.name ?? 'Road Boss').toUpperCase()}
          </p>
          <p className="biome-brief-focus">{BIOME_LOOT_FOCUS_LINE[activeBiome.id]}</p>
        </div>

        <div className="biome-asc-stepper" role="group" aria-label="Ascension level selector">
          <span className="biome-asc-label">ASCENSION</span>
          <div className="biome-asc-controls">
            <button
              type="button"
              className="menu-btn-obsidian biome-asc-btn"
              disabled={chosenAsc <= 0}
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                onAdjustAscension(activeBiome.id, -1);
              }}
              aria-label={`Decrease ${activeBiome.name} Ascension`}
            >
              −
            </button>
            <span className="biome-asc-value">A{chosenAsc}</span>
            <button
              type="button"
              className="menu-btn-obsidian biome-asc-btn"
              disabled={chosenAsc >= maxAsc}
              onClick={() => {
                sfx.playUiSlabClick('secondary');
                onAdjustAscension(activeBiome.id, 1);
              }}
              aria-label={`Increase ${activeBiome.name} Ascension`}
            >
              +
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
