import { memo } from 'react';
import { BIOMES_BY_ID } from '../data/biomes';
import { ENEMIES_BY_ID } from '../data/enemies';
import { ENDLESS_START_WAVE, MID_BOSS_WAVE, WAVES_PER_BIOME } from '../engine';
import { useGameStore } from '../store/gameStore';

interface RouteNode {
  key: string;
  label: string;
  kind: 'wave' | 'midboss' | 'boss';
  state: 'done' | 'current' | 'upcoming';
  title?: string;
}

/**
 * Compact single-row horizontal in-run progression bar inside BackpackDrawer:
 * - Standard/Daily (10 waves): 1 · 2 · 3 · 4 · ★5 · 6 · 7 · 8 · 9 · 💀10
 * - Endless (Wave 11+): rolling 5-wave segment ending at next Boss milestone (11..15, 16..20, ...)
 */
export const RouteStrip = memo(function RouteStrip() {
  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const status = useGameStore((state) => state.combat.status);
  const biomeId = useGameStore((state) => state.biomeId);
  const isEndlessMode = useGameStore((state) => state.isEndlessMode);

  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
  const midBossName = ENEMIES_BY_ID[biome.midBossEnemyId]?.name ?? 'Champion';
  const bossName = ENEMIES_BY_ID[biome.bossId]?.name ?? 'Road Boss';
  const nextWave = status === 'wave_clear' ? waveNumber + 1 : waveNumber;
  const isEndlessSegment = isEndlessMode || nextWave >= ENDLESS_START_WAVE;

  const nodes: RouteNode[] = [];

  if (!isEndlessSegment) {
    for (let w = 1; w <= WAVES_PER_BIOME; w++) {
      const isMidBoss = w === MID_BOSS_WAVE;
      const isBoss = w === WAVES_PER_BIOME;
      const done = w <= waveNumber && (status === 'wave_clear' || w < waveNumber);
      const current = w === nextWave;
      nodes.push({
        key: `w_${w}`,
        label: isBoss ? `💀${w}` : isMidBoss ? `★${w}` : `${w}`,
        kind: isBoss ? 'boss' : isMidBoss ? 'midboss' : 'wave',
        state: done ? 'done' : current ? 'current' : 'upcoming',
        title: isBoss
          ? `Wave ${WAVES_PER_BIOME} Road Boss: ${bossName}`
          : isMidBoss
            ? `Wave ${MID_BOSS_WAVE} Mid-Boss: ${midBossName} Champion`
            : `Wave ${w}`,
      });
    }
  } else {
    const segmentStart = Math.floor((nextWave - 1) / 5) * 5 + 1;
    const segmentEnd = segmentStart + 4;
    for (let w = segmentStart; w <= segmentEnd; w++) {
      const isBoss = w % 5 === 0;
      const done = w <= waveNumber && (status === 'wave_clear' || w < waveNumber);
      const current = w === nextWave;
      nodes.push({
        key: `ew_${w}`,
        label: isBoss ? `💀${w}` : `W${w}`,
        kind: isBoss ? 'boss' : 'wave',
        state: done ? 'done' : current ? 'current' : 'upcoming',
        title: isBoss ? `Endless Boss Wave ${w}` : `Endless Wave ${w}`,
      });
    }
  }

  return (
    <div className="route-strip" role="navigation" aria-label="In-run route progression">
      {nodes.map((node, idx) => (
        <div key={node.key} className="route-strip-item">
          <span
            className={`route-node route-node--${node.kind} route-node--${node.state}`}
            title={node.title}
          >
            {node.label}
          </span>
          {idx < nodes.length - 1 && (
            <span
              className={`route-connector ${
                node.state === 'done' ? 'route-connector--done' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </div>
      ))}
    </div>
  );
});
