import type { PointerEvent as ReactPointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { MAX_CHARGE } from '../engine';
import { useGameStore } from '../store/gameStore';
import { formatKeybindLabel } from '../store/persistence';

const WEAPON_LABELS = {
  sword: 'Sword',
  axe: 'Axe',
  dagger: 'Dagger',
  warhammer: 'Hammer',
  unarmed: 'Fist',
} as const;

export function CombatHUD() {
  // Primitive discrete selectors (0ms immediate) + quantized continuous cooldown sweep (~15Hz)
  const {
    status,
    isCombatPaused,
    isBagOpen,
    inMelee,
    attackCdRatio,
    isGuardCrushed,
    isPunishActive,
    punishMultiplier,
    defendHeld,
    defendOnCooldown,
    isAttackCommitted,
    attackHeld,
    telegraphType,
    specialCharge,
    ultimateCharge,
    weaponArchetype,
    gridItemsCount,
    trayCount,
    keybinds,
    highContrastTelegraphs,
  } = useGameStore(
    useShallow((state) => {
      const { combat } = state;
      const { player, loadout, enemy } = combat;
      const rawCdRatio =
        loadout.attackCooldownSec > 0
          ? Math.min(1, player.attackCooldownRemainingSec / loadout.attackCooldownSec)
          : 0;
      // Quantize continuous attack cooldown sweep to ~15Hz buckets (zero re-renders when idle at 0)
      const quantizedCdRatio = rawCdRatio <= 0 ? 0 : Math.ceil(rawCdRatio * 8) / 8;

      return {
        status: combat.status,
        isCombatPaused: state.isCombatPaused,
        isBagOpen: state.isBagOpen,
        inMelee: enemy !== null && enemy.distance <= 0.001,
        attackCdRatio: quantizedCdRatio,
        isGuardCrushed: player.guardCrushRemainingSec > 0,
        isPunishActive: player.punishWindowRemainingSec > 0,
        punishMultiplier: loadout.punishDamageMultiplier,
        defendHeld: player.defendHeld,
        defendOnCooldown: player.defendCooldownRemainingSec > 0 && !player.defendHeld,
        isAttackCommitted: player.attackCommitRemainingSec > 0,
        attackHeld: player.attackHeld,
        telegraphType: enemy?.phase === 'telegraph' ? enemy.currentDefenseType : null,
        specialCharge: player.specialCharge,
        ultimateCharge: player.ultimateCharge,
        weaponArchetype: loadout.weaponArchetype,
        gridItemsCount: Object.keys(state.grid.items).length,
        trayCount: state.lootTray.length,
        keybinds: state.settings.keybinds,
        highContrastTelegraphs: state.settings.highContrastTelegraphs,
      };
    }),
  );

  const toggleBag = useGameStore((state) => state.toggleBag);
  const pressDefend = useGameStore((state) => state.pressDefend);
  const releaseDefend = useGameStore((state) => state.releaseDefend);
  const setAttackHeld = useGameStore((state) => state.setAttackHeld);
  const combatSpecial = useGameStore((state) => state.combatSpecial);
  const combatUltimate = useGameStore((state) => state.combatUltimate);

  const controlsLocked = isCombatPaused || status !== 'fighting';
  const isBagLocked = status === 'fighting' || status === 'wave_outro';
  const defendDisabled =
    controlsLocked || isGuardCrushed || (!defendHeld && (defendOnCooldown || isAttackCommitted));
  const attackDisabled = controlsLocked || isGuardCrushed || defendHeld;

  const specialReady =
    !controlsLocked && !isGuardCrushed && !defendHeld && inMelee && specialCharge >= MAX_CHARGE;
  const ultimateReady =
    !controlsLocked && !isGuardCrushed && !defendHeld && inMelee && ultimateCharge >= MAX_CHARGE;

  const handleActionPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    action: () => void,
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    action();
  };

  let defendSubLabel = 'Block / Dodge';
  if (isGuardCrushed) {
    defendSubLabel = 'CRUSHED';
  } else if (defendHeld) {
    defendSubLabel = 'GUARDING';
  } else if (telegraphType === 'block_only') {
    defendSubLabel = highContrastTelegraphs ? '■ HOLD BLOCK' : 'HOLD BLOCK';
  } else if (telegraphType === 'dodge_only') {
    defendSubLabel = highContrastTelegraphs ? '▲ TAP DODGE!' : 'TAP DODGE!';
  } else if (isAttackCommitted) {
    defendSubLabel = 'SWINGING';
  } else if (defendOnCooldown) {
    defendSubLabel = 'RECOVER';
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
              isGuardCrushed ? 'thumb-btn--crushed' : '',
              defendHeld ? 'thumb-btn--defend-active' : '',
              !isGuardCrushed && telegraphType === 'block_only' ? 'thumb-btn--telegraph-block' : '',
              !isGuardCrushed && telegraphType === 'dodge_only' ? 'thumb-btn--telegraph-dodge' : '',
              highContrastTelegraphs ? 'thumb-btn--high-contrast' : '',
              defendOnCooldown || isAttackCommitted ? 'thumb-btn--cooling' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            disabled={defendDisabled}
            onPointerDown={(e) => handleActionPointerDown(e, () => pressDefend())}
            onPointerUp={() => releaseDefend()}
            onPointerCancel={() => releaseDefend()}
            onPointerLeave={() => releaseDefend()}
          >
            <kbd className="keycap-badge">{formatKeybindLabel(keybinds.defend)}</kbd>
            <span className="thumb-btn-title">DEFEND</span>
            <span className="thumb-btn-sub">{defendSubLabel}</span>
          </button>
        </div>

        {/* Bottom-Center: Read-Only Bag Lock Chip in Combat, Interactive Backpack Pill Between Waves */}
        <div className="hud-bag-zone">
          {isBagLocked ? (
            <div className="bag-locked-chip" role="status" aria-label="Backpack locked during combat">
              <span className="bag-locked-icon" aria-hidden="true">
                🔒
              </span>
              <span className="bag-locked-text">
                {status === 'wave_outro' ? 'WAVE CLEARING...' : 'BAG LOCKED IN COMBAT'}
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="bag-pill-btn"
              onClick={() => toggleBag()}
              aria-expanded={isBagOpen}
            >
              <span className="bag-pill-label">{isBagOpen ? 'Hide Bag' : 'Open Backpack'}</span>
              <span className="bag-pill-counts">
                {gridItemsCount} • {trayCount}
              </span>
              <kbd className="keycap-badge keycap-badge--inline">
                {formatKeybindLabel(keybinds.backpack)}
              </kbd>
            </button>
          )}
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
                style={{ height: `${Math.min(100, specialCharge)}%` }}
                aria-hidden="true"
              />
              <kbd className="keycap-badge keycap-badge--sm">
                {formatKeybindLabel(keybinds.special)}
              </kbd>
              <span className="thumb-btn-title thumb-btn-title--sm">SPEC</span>
              <span className="thumb-btn-sub">
                {specialReady ? 'READY' : `${specialCharge}%`}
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
                style={{ height: `${Math.min(100, ultimateCharge)}%` }}
                aria-hidden="true"
              />
              <kbd className="keycap-badge keycap-badge--sm">
                {formatKeybindLabel(keybinds.ultimate)}
              </kbd>
              <span className="thumb-btn-title thumb-btn-title--sm">ULT</span>
              <span className="thumb-btn-sub">
                {ultimateReady ? 'READY' : `${ultimateCharge}%`}
              </span>
            </button>
          </div>

          <button
            type="button"
            className={[
              'thumb-btn',
              'thumb-btn--primary',
              'thumb-btn--attack',
              attackHeld ? 'thumb-btn--attack-held' : '',
              isPunishActive && !attackDisabled ? 'thumb-btn--punish-ready' : '',
              attackCdRatio > 0 ? 'thumb-btn--cooling' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            disabled={attackDisabled}
            onPointerDown={(e) => handleActionPointerDown(e, () => setAttackHeld(true))}
            onPointerUp={() => setAttackHeld(false)}
            onPointerCancel={() => setAttackHeld(false)}
            onPointerLeave={() => setAttackHeld(false)}
          >
            <span
              className="thumb-btn-sweep"
              style={{ transform: `scaleY(${attackCdRatio})` }}
              aria-hidden="true"
            />
            <kbd className="keycap-badge">{formatKeybindLabel(keybinds.attack)}</kbd>
            <span className="thumb-btn-title">ATTACK</span>
            <span className="thumb-btn-sub">
              {isPunishActive ? `PUNISH x${punishMultiplier.toFixed(2)}` : WEAPON_LABELS[weaponArchetype]}
            </span>
          </button>
        </div>
      </div>
    </footer>
  );
}
