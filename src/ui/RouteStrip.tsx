import { BIOMES_BY_ID } from '../data/biomes';
import { ENEMIES_BY_ID } from '../data/enemies';
import { useGameStore } from '../store/gameStore';

interface RouteNode {
  key: string;
  label: string;
  kind: 'wave' | 'fork' | 'boss';
  state: 'done' | 'current' | 'upcoming';
  title?: string;
}

/**
 * Compact horizontal in-run progression bar displayed at the top of BackpackDrawer:
 * - Standard/Daily: W1 — Fork — W2 — Fork — W3 — Fork — W4 — BOSS
 * - Endless (Wave 6+): rolling 5-wave segment ending at next Boss milestone (W6..W10, W11..W15, ...)
 */
export function RouteStrip() {
  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const status = useGameStore((state) => state.combat.status);
  const biomeId = useGameStore((state) => state.biomeId);
  const isEndlessMode = useGameStore((state) => state.isEndlessMode);

  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
  const bossName = ENEMIES_BY_ID[biome.bossId]?.name ?? 'Road Boss';
  const nextWave = status === 'wave_clear' ? waveNumber + 1 : waveNumber;
  const isEndlessSegment = isEndlessMode || nextWave >= 6;

  const nodes: RouteNode[] = [];

  if (!isEndlessSegment) {
    for (let w = 1; w <= 5; w++) {
      const isBoss = w === 5;
      const done = w <= waveNumber && status === 'wave_clear';
      const current = w === nextWave;
      nodes.push({
        key: `w_${w}`,
        label: isBoss ? '💀 BOSS' : `W${w}`,
        kind: isBoss ? 'boss' : 'wave',
        state: done ? 'done' : current ? 'current' : 'upcoming',
        title: isBoss ? `Wave 5 Boss: ${bossName}` : `Wave ${w}`,
      });

      if (w >= 1 && w <= 3) {
        const forkWave = w + 1;
        const forkDone = forkWave <= waveNumber && status === 'wave_clear';
        const forkCurrent = status === 'wave_clear' && nextWave === forkWave;
        nodes.push({
          key: `fork_${forkWave}`,
          label: 'Fork',
          kind: 'fork',
          state: forkDone ? 'done' : forkCurrent ? 'current' : 'upcoming',
          title: `Road Fork before Wave ${forkWave}`,
        });
      }
    }
  } else {
    const segmentStart = Math.floor((nextWave - 1) / 5) * 5 + 1;
    const segmentEnd = segmentStart + 4;
    for (let w = segmentStart; w <= segmentEnd; w++) {
      const isBoss = w % 5 === 0;
      const done = w <= waveNumber && status === 'wave_clear';
      const current = w === nextWave;
      nodes.push({
        key: `ew_${w}`,
        label: isBoss ? `💀 W${w}` : `W${w}`,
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
            {node.state === 'done' && node.kind !== 'fork' ? `✓ ${node.label}` : node.label}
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
}
