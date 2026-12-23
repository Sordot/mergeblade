import type { PointerEvent as ReactPointerEvent } from 'react';
import { MAX_CHARGE } from '../engine';
import { useGameStore } from '../store/gameStore';

const WEAPON_LABELS = {
  sword: 'Sword',
  axe: 'Axe',
  dagger: 'Dagger',
  unarmed: 'Fist',
} as const;

export function CombatHUD() {
  const player = useGameStore((state) => state.combat.player);
  const loadout = useGameStore((state) => state.combat.loadout);
  const enemy = useGameStore((state) => state.combat.enemy);
  const status = useGameStore((state) => state.combat.status);
  const isCombatPaused = useGameStore((state) => state.isCombatPaused);
  const isBagOpen = useGameStore((state) => state.isBagOpen);
  const gridItemsCount = useGameStore((state) => Object.keys(state.grid.items).length);
  const trayCount = useGameStore((state) => state.lootTray.length);

  const toggleBag = useGameStore((state) => state.toggleBag);
  const combatAttack = useGameStore((state) => state.combatAttack);
  const combatDefend = useGameStore((state) => state.combatDefend);
  const combatSpecial = useGameStore((state) => state.combatSpecial);
  const combatUltimate = useGameStore((state) => state.combatUltimate);

  const controlsLocked = isCombatPaused || status !== 'fighting';
  const inMelee = enemy !== null && enemy.distance <= 0.001;

  const attackCdRatio =
    loadout.attackCooldownSec > 0
      ? Math.min(1, player.attackCooldownRemainingSec / loadout.attackCooldownSec)
      : 0;

  const defendActive = player.defendActiveRemainingSec > 0;
  const defendOnCooldown = player.defendCooldownRemainingSec > 0 && !defendActive;
  const enemyTelegraphing = enemy?.phase === 'telegraph';
  const telegraphType = enemyTelegraphing ? enemy.currentDefenseType : null;

  const specialReady = !controlsLocked && inMelee && player.specialCharge >= MAX_CHARGE;
  const ultimateReady = !controlsLocked && inMelee && player.ultimateCharge >= MAX_CHARGE;

  const handleActionPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    action: () => void,
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    action();
  };

  let defendSubLabel = 'Block / Dodge';
  if (defendActive) {
    defendSubLabel = 'GUARDING!';
  } else if (telegraphType === 'block') {
    defendSubLabel = 'BLOCK!';
  } else if (telegraphType === 'dodge') {
    defendSubLabel = 'DODGE!';
  } else if (defendOnCooldown) {
    defendSubLabel = 'Recover';
  }

  return (
    <footer className="combat-hud-overlay" aria-label="Combat thumb clusters">
      <div className="combat-hud-inner">
        {/* Bottom-Left: Dedicated Left-Thumb Defense Anchor */}
        <div className="hud-defense-zone" role="group" aria-label="Defense control">
          <button
            type="button"
            className={[
              'thumb-btn',
              'thumb-btn--primary',
              'thumb-btn--defend',
              defendActive ? 'thumb-btn--defend-active' : '',
              telegraphType === 'block' ? 'thumb-btn--telegraph-block' : '',
              telegraphType === 'dodge' ? 'thumb-btn--telegraph-dodge' : '',
              defendOnCooldown ? 'thumb-btn--cooling' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            disabled={controlsLocked || defendOnCooldown}
            onPointerDown={(e) => handleActionPointerDown(e, () => combatDefend())}
          >
            <kbd className="keycap-badge">SHIFT</kbd>
            <span className="thumb-btn-title">DEFEND</span>
            <span className="thumb-btn-sub">{defendSubLabel}</span>
          </button>
        </div>

        {/* Bottom-Center: Compact Backpack Toggle Pill */}
        <div className="hud-bag-zone">
          <button
            type="button"
            className="bag-pill-btn"
            onClick={() => toggleBag()}
            aria-expanded={isBagOpen}
          >
            <span className="bag-pill-label">{isBagOpen ? 'Resume' : 'Backpack'}</span>
            <span className="bag-pill-counts">
              {gridItemsCount} • {trayCount}
            </span>
            <kbd className="keycap-badge keycap-badge--inline">B</kbd>
          </button>
        </div>

        {/* Bottom-Right: Right-Thumb Offense Cluster (Special/Ultimate arc above Attack) */}
        <div className="hud-offense-zone" role="group" aria-label="Offense controls">
          <div className="hud-skill-arc">
            <button
              type="button"
              className={`thumb-btn thumb-btn--satellite thumb-btn--special ${
                specialReady ? 'thumb-btn--special-ready' : ''
              }`}
              disabled={!specialReady}
              onPointerDown={(e) => handleActionPointerDown(e, () => combatSpecial())}
            >
              <span
                className="thumb-btn-charge-fill thumb-btn-charge-fill--special"
                style={{ height: `${Math.min(100, player.specialCharge)}%` }}
                aria-hidden="true"
              />
              <kbd className="keycap-badge keycap-badge--sm">E</kbd>
              <span className="thumb-btn-title thumb-btn-title--sm">SPEC</span>
              <span className="thumb-btn-sub">
                {specialReady ? 'READY' : `${player.specialCharge}%`}
              </span>
            </button>

            <button
              type="button"
              className={`thumb-btn thumb-btn--satellite thumb-btn--ultimate ${
                ultimateReady ? 'thumb-btn--ultimate-ready' : ''
              }`}
              disabled={!ultimateReady}
              onPointerDown={(e) => handleActionPointerDown(e, () => combatUltimate())}
            >
              <span
                className="thumb-btn-charge-fill thumb-btn-charge-fill--ultimate"
                style={{ height: `${Math.min(100, player.ultimateCharge)}%` }}
                aria-hidden="true"
              />
              <kbd className="keycap-badge keycap-badge--sm">Q</kbd>
              <span className="thumb-btn-title thumb-btn-title--sm">ULT</span>
              <span className="thumb-btn-sub">
                {ultimateReady ? 'READY' : `${player.ultimateCharge}%`}
              </span>
            </button>
          </div>

          <button
            type="button"
            className={`thumb-btn thumb-btn--primary thumb-btn--attack ${
              attackCdRatio > 0 ? 'thumb-btn--cooling' : ''
            }`}
            disabled={controlsLocked}
            onPointerDown={(e) => handleActionPointerDown(e, () => combatAttack())}
          >
            <span
              className="thumb-btn-sweep"
              style={{ transform: `scaleY(${attackCdRatio})` }}
              aria-hidden="true"
            />
            <kbd className="keycap-badge">SPACE</kbd>
            <span className="thumb-btn-title">ATTACK</span>
            <span className="thumb-btn-sub">{WEAPON_LABELS[loadout.weaponArchetype]}</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
