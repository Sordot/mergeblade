import { memo, useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { sfx } from '../audio/sfx';
import { BIOMES_BY_ID } from '../data/biomes';
import { HERO_CLASSES_BY_ID } from '../data/classes';
import {
  ENDLESS_START_WAVE,
  MAX_CHARGE,
  PERFECT_DEFEND_MAX_WINDOW_SEC,
  PERFECT_DEFEND_WINDOW_SEC,
  type WeaponVisualArchetype,
} from '../engine';
import { useGameStore } from '../store/gameStore';
import { formatKeybindLabel } from '../store/persistence';
import { AudioToggleButton } from './AudioToggleButton';
import { CompanionBar } from './CompanionBar';
import { PlayerStatsPane } from './PlayerStatsPane';

const WEAPON_LABELS = {
  sword: 'SWORD',
  axe: 'AXE',
  dagger: 'DAGGER',
  warhammer: 'HAMMER',
  greatsword: 'GREATSWORD',
  arcane_staff: 'STAFF',
  unarmed: 'FIST',
} as const;

const WEAPON_SPECIAL_TITLES: Readonly<Record<WeaponVisualArchetype, string>> = {
  dagger: 'Twin Cross-Rend — Rapid 2.2x X-slash & poise break',
  sword: 'Crescent Wave — Empowered 2.2x sweeping slash & poise break',
  axe: 'Hooking Rend — Heavy 2.2x cleaving chop & poise break',
  warhammer: 'Earth Shock — Crushing 2.2x vertical slam & poise break',
  greatsword: 'Obsidian Cleave — Massive 2.2x molten cleave & poise break',
  arcane_staff: 'Tri-Rune Barrage — Converging 2.2x arcane burst & poise break',
  unarmed: 'Iron Impact — Heavy 2.2x gauntlet strike & poise break',
};

function formatWaveClock(remainingWholeSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingWholeSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export const CombatHUD = memo(function CombatHUD() {
  // Primitive discrete selectors (0ms immediate) + quantized continuous buckets (~12-15Hz max)
  const {
    biomeId,
    ascensionLevel,
    waveNumber,
    isMidBossWave,
    isBossWave,
    bossEnraged,
    remainingWholeSec,
    isOvertime,
    status,
    playerHp,
    playerMaxHp,
    playerShield,
    isCombatPaused,
    isManualPaused,
    isMobileStatsOpen,
    isBagOpen,
    inMelee,
    attackCdRatio,
    isPunishActive,
    punishMultiplier,
    defendHeld,
    defendOnCooldown,
    defenseStreak,
    isAttackCommitted,
    isTelegraphing,
    isTelegraphFeinting,
    isSweetSpot,
    isHeavyTelegraph,
    specialCharge,
    ultimateCharge,
    weaponArchetype,
    heroClassId,
    trayCount,
    keybinds,
    highContrastTelegraphs,
    reducedMotion,
  } = useGameStore(
    useShallow((state) => {
      const { combat } = state;
      const { player, loadout, enemy } = combat;
      const rawCdRatio =
        loadout.attackCooldownSec > 0
          ? Math.min(1, player.attackCooldownRemainingSec / loadout.attackCooldownSec)
          : 0;
      const quantizedCdRatio = rawCdRatio <= 0 ? 0 : Math.ceil(rawCdRatio * 8) / 8;

      const remaining = Math.max(0, combat.waveDurationSec - combat.waveElapsedSec);

      const telegraphActive = enemy !== null && enemy.phase === 'telegraph';
      const telegraphFeinting = telegraphActive && enemy.feintRemainingSec > 0;
      const remainingTelegraphSec = telegraphActive
        ? Math.max(0, enemy.phaseDurationSec - enemy.phaseElapsedSec)
        : Infinity;
      const perfectWindow = Math.min(
        PERFECT_DEFEND_MAX_WINDOW_SEC,
        PERFECT_DEFEND_WINDOW_SEC +
          loadout.blockWindowBonusSec +
          player.companionBlockWindowBonusSec,
      );
      const sweetSpotActive =
        telegraphActive && !telegraphFeinting && remainingTelegraphSec <= perfectWindow;

      return {
        biomeId: state.biomeId,
        ascensionLevel: state.ascensionLevel,
        waveNumber: combat.waveNumber,
        isMidBossWave: combat.isMidBossWave,
        isBossWave: combat.isBossWave,
        bossEnraged: Boolean(enemy?.isEnraged),
        remainingWholeSec: Math.ceil(remaining),
        isOvertime: combat.isOvertime,
        status: combat.status,
        playerHp: player.hp,
        playerMaxHp: player.maxHp,
        playerShield: player.shield,
        isCombatPaused: state.isCombatPaused,
        isManualPaused: state.isManualPaused,
        isMobileStatsOpen: state.isMobileStatsOpen,
        isBagOpen: state.isBagOpen,
        inMelee: enemy !== null && enemy.distance <= 0.001,
        attackCdRatio: quantizedCdRatio,
        isPunishActive: player.punishWindowRemainingSec > 0,
        punishMultiplier: loadout.punishDamageMultiplier,
        defendHeld: player.defendHeld,
        defendOnCooldown: player.defendCooldownRemainingSec > 0 && !player.defendHeld,
        defenseStreak: player.defenseStreak,
        isAttackCommitted: player.attackCommitRemainingSec > 0,
        isTelegraphing: telegraphActive,
        isTelegraphFeinting: telegraphFeinting,
        isSweetSpot: sweetSpotActive,
        isHeavyTelegraph: telegraphActive && Boolean(enemy.activeMove?.heavyImpact),
        specialCharge: player.specialCharge,
        ultimateCharge: player.ultimateCharge,
        weaponArchetype: loadout.weaponArchetype,
        heroClassId: loadout.heroClassId ?? state.selectedClassId,
        trayCount: state.lootTray.length,
        keybinds: state.settings.keybinds,
        highContrastTelegraphs: state.settings.highContrastTelegraphs,
        reducedMotion: state.settings.reducedMotion,
      };
    }),
  );

  const toggleBag = useGameStore((state) => state.toggleBag);
  const toggleManualPause = useGameStore((state) => state.toggleManualPause);
  const toggleMobileStats = useGameStore((state) => state.toggleMobileStats);
  const pressDefend = useGameStore((state) => state.pressDefend);
  const releaseDefend = useGameStore((state) => state.releaseDefend);
  const combatAttack = useGameStore((state) => state.combatAttack);
  const combatSpecial = useGameStore((state) => state.combatSpecial);
  const combatUltimate = useGameStore((state) => state.combatUltimate);

  const biome = BIOMES_BY_ID[biomeId] ?? BIOMES_BY_ID.twilight_road;
  const activeHeroClass = HERO_CLASSES_BY_ID[heroClassId] ?? HERO_CLASSES_BY_ID.vanguard;
  const hpPct = Math.min(100, Math.max(0, (playerHp / Math.max(1, playerMaxHp)) * 100));
  const shieldPct = Math.min(100, Math.max(0, (playerShield / Math.max(1, playerMaxHp)) * 100));
  const isLowHp = hpPct > 0 && hpPct <= 30;

  // Delayed shining-gold damage ghost bar (instant on heal/reset or under reducedMotion)
  const [playerGhostPct, setPlayerGhostPct] = useState(hpPct);
  useEffect(() => {
    if (reducedMotion || hpPct >= playerGhostPct) {
      setPlayerGhostPct(hpPct);
      return;
    }
    const timer = window.setTimeout(() => setPlayerGhostPct(hpPct), 150);
    return () => window.clearTimeout(timer);
  }, [hpPct, playerGhostPct, reducedMotion]);

  const controlsLocked = isCombatPaused || status !== 'fighting';
  const isBagLocked = status === 'fighting' || status === 'wave_outro';
  const defendDisabled =
    controlsLocked || (!defendHeld && (defendOnCooldown || isAttackCommitted));
  const attackDisabled = controlsLocked || defendHeld;

  const specialReady =
    !controlsLocked && !defendHeld && inMelee && specialCharge >= MAX_CHARGE;
  const ultimateReady =
    !controlsLocked && !defendHeld && inMelee && ultimateCharge >= MAX_CHARGE;

  const handleActionPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    action: () => void,
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    action();
  };

  let defendTitle = 'DEFEND';
  let defendSubLabel = 'TAP';
  if (defendHeld) {
    defendSubLabel = 'GUARD';
  } else if (isAttackCommitted) {
    defendSubLabel = 'SWING';
  } else if (defendOnCooldown) {
    defendSubLabel = 'WAIT';
  } else if (isSweetSpot) {
    defendTitle = 'DEFEND!';
    defendSubLabel = highContrastTelegraphs ? '◆ NOW!' : 'NOW!';
  } else if (isTelegraphFeinting) {
    defendSubLabel = 'HOLD...';
  } else if (isTelegraphing) {
    defendSubLabel = isHeavyTelegraph ? 'HEAVY' : 'READY';
  }

  const specialChargeDeg = Math.round(Math.min(100, specialCharge) * 3.6);
  const ultimateChargeDeg = Math.round(Math.min(100, ultimateCharge) * 3.6);
  const attackCdDeg = Math.round(attackCdRatio * 360);

  const showOvertime = isOvertime && status === 'fighting';
  const waveCrestLabel =
    waveNumber >= ENDLESS_START_WAVE
      ? `ENDLESS • W${waveNumber}`
      : `WAVE ${waveNumber} / ${biome.wavesPerRun}`;

  let timerDisplay = formatWaveClock(remainingWholeSec);
  let timerModifier = '';
  if (isBossWave) {
    timerDisplay = bossEnraged ? 'BOSS • ENRAGED' : 'BOSS DUEL';
    timerModifier = 'console-timer-pill--boss';
  } else if (isMidBossWave) {
    timerDisplay = 'CHAMPION DUEL';
    timerModifier = 'console-timer-pill--champion';
  } else if (showOvertime) {
    timerDisplay = 'OVERTIME';
    timerModifier = 'console-timer-pill--overtime';
  }

  return (
    <>
      {/* Minimal Top Corner Bar: Wave Crest (Top-Left) & Bag / Pause / Audio Slabs (Top-Right) */}
      <header className="combat-top-bar" aria-label="Wave status and quick controls">
        <div className="hud-top-left">
          <div className="hud-wave-crest" role="status">
            <span className="hud-wave-crest-text">
              {waveCrestLabel}
              {ascensionLevel > 0 ? ` • A${ascensionLevel}` : ''}
            </span>
            {isBossWave && (
              <span className="hud-wave-tag hud-wave-tag--boss">
                {bossEnraged ? 'ENRAGED' : 'BOSS'}
              </span>
            )}
            {!isBossWave && isMidBossWave && (
              <span className="hud-wave-tag hud-wave-tag--champion">CHAMPION</span>
            )}
          </div>

          <button
            type="button"
            className={`menu-btn-obsidian hud-corner-slab hud-mobile-stats-btn ${
              isMobileStatsOpen ? 'menu-btn-obsidian--gilded' : ''
            }`}
            onClick={() => {
              sfx.playUiSlabClick('tab');
              toggleMobileStats();
            }}
            aria-expanded={isMobileStatsOpen}
            aria-label="Toggle player stats"
          >
            STATS
          </button>
        </div>

        <div className="hud-top-right">
          <button
            type="button"
            className={`menu-btn-obsidian hud-corner-slab hud-bag-slab ${
              !isBagLocked ? 'menu-btn-obsidian--gilded' : ''
            }`}
            disabled={isBagLocked}
            onClick={() => toggleBag()}
            aria-expanded={isBagOpen}
            title={
              isBagLocked
                ? 'Backpack unlocks between waves'
                : isBagOpen
                  ? 'Close Backpack'
                  : 'Open Backpack'
            }
          >
            <span>{isBagOpen ? 'CLOSE' : 'BAG'}</span>
            {!isBagLocked && trayCount > 0 && (
              <span className="hud-bag-count-pip">{trayCount}</span>
            )}
            {!isBagLocked && (
              <kbd className="keycap-badge keycap-badge--inline">
                {formatKeybindLabel(keybinds.backpack)}
              </kbd>
            )}
          </button>

          <button
            type="button"
            className={`menu-btn-obsidian hud-corner-slab hud-icon-slab ${
              isManualPaused ? 'menu-btn-obsidian--gilded' : ''
            }`}
            onClick={() => {
              sfx.playUiSlabClick('secondary');
              toggleManualPause();
            }}
            aria-pressed={isManualPaused}
            aria-label={isManualPaused ? 'Resume game' : 'Pause menu'}
            title={isManualPaused ? 'Resume Game' : 'Pause & Menu'}
          >
            {isManualPaused ? (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
              </svg>
            )}
          </button>

          <AudioToggleButton variant="menu" />
        </div>
      </header>

      {/* Desktop Persistent Chunky Player Stats Dock (>= 1100px, single source of truth) */}
      <div className="desktop-stats-dock">
        <PlayerStatsPane variant="desktop" />
      </div>

      {/* Mobile / Narrow Tablet (< 1100px) Tap-Outside Dismissible Stats Popover */}
      {isMobileStatsOpen && !isBagOpen && (
        <div
          className="mobile-stats-popover-backdrop"
          onClick={() => toggleMobileStats(false)}
          role="presentation"
        >
          <div
            className="mobile-stats-popover-anchor"
            onClick={(e) => e.stopPropagation()}
          >
            <PlayerStatsPane
              variant="popover"
              onClose={() => toggleMobileStats(false)}
            />
          </div>
        </div>
      )}

      {/* Unified Bottom Combat Dock: Flanking Thumb Clusters + Bottom-Centered HUD Console */}
      <footer
        className={`combat-bottom-dock ${isBagOpen ? 'combat-bottom-dock--bag-open' : ''}`}
        aria-label="Combat HUD and controls"
      >
        <div className="combat-bottom-inner">
          {/* Left Action Cluster: Defend + Ultimate */}
          <div
            className="hud-action-cluster hud-action-cluster--left"
            role="group"
            aria-label="Defend and Ultimate controls"
          >
            <button
              type="button"
              className={[
                'thumb-btn',
                'thumb-btn--primary',
                'thumb-btn--defend',
                defendHeld ? 'thumb-btn--defend-active' : '',
                !defendHeld && isSweetSpot ? 'thumb-btn--telegraph-sweetspot' : '',
                !defendHeld && !isSweetSpot && isTelegraphing
                  ? isHeavyTelegraph
                    ? 'thumb-btn--telegraph-heavy'
                    : 'thumb-btn--telegraph-charge'
                  : '',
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
              <span className="thumb-btn-title">{defendTitle}</span>
              <span className="thumb-btn-sub">{defendSubLabel}</span>
            </button>

            <button
              type="button"
              className={`thumb-btn thumb-btn--satellite thumb-btn--ultimate ${
                ultimateReady ? 'thumb-btn--ultimate-ready' : ''
              }`}
              disabled={!ultimateReady}
              title={`${activeHeroClass.ultimate.name} — ${activeHeroClass.ultimate.description}`}
              onPointerDown={(e) => handleActionPointerDown(e, () => combatUltimate())}
            >
              <span
                className="thumb-btn-charge-fill thumb-btn-charge-fill--ultimate"
                style={{ height: `${Math.min(100, ultimateCharge)}%` }}
                aria-hidden="true"
              />
              {!ultimateReady && ultimateCharge > 0 && (
                <span
                  className="thumb-btn-radial-sweep"
                  style={{
                    background: `conic-gradient(rgba(245, 200, 76, 0.42) ${ultimateChargeDeg}deg, transparent ${ultimateChargeDeg}deg)`,
                  }}
                  aria-hidden="true"
                />
              )}
              <kbd className="keycap-badge keycap-badge--sm">
                {formatKeybindLabel(keybinds.ultimate)}
              </kbd>
              <span className="thumb-btn-title thumb-btn-title--sm">ULT</span>
              <span className="thumb-btn-sub">
                {ultimateReady ? 'READY' : `${ultimateCharge}%`}
              </span>
            </button>
          </div>

          {/* Bottom-Centered Obsidian & Gold HUD Console (Timer/Streak Cap + 24px HP Bar + Companion Cradle) */}
          <div className="hud-center-console" role="region" aria-label="Player vitals and companions">
            <div className="console-top-cap">
              <span className={`console-timer-pill ${timerModifier}`} role="timer">
                {timerDisplay}
              </span>
              {defenseStreak > 0 && status === 'fighting' && (
                <span
                  key={defenseStreak}
                  className={`defense-streak-badge ${
                    defenseStreak >= 5
                      ? 'defense-streak-badge--untouchable'
                      : defenseStreak >= 3
                        ? 'defense-streak-badge--streak'
                        : ''
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  {defenseStreak >= 5
                    ? `${defenseStreak}x UNTOUCHABLE`
                    : `${defenseStreak}x STREAK`}
                </span>
              )}
            </div>

            <div className="console-hp-trough" aria-label="Player health and shield">
              <div
                className="hp-bar-ghost"
                style={{ width: `${Math.max(hpPct, playerGhostPct)}%` }}
                aria-hidden="true"
              />
              <div
                className={`hp-bar-fill ${isLowHp ? 'hp-bar-fill--low' : ''}`}
                style={{ width: `${hpPct}%` }}
              />
              {playerShield > 0 && (
                <div className="shield-bar-fill" style={{ width: `${shieldPct}%` }} />
              )}
              <div className="hp-bar-readout">
                <span className="hp-bar-label">
                  {playerHp} / {playerMaxHp} HP
                </span>
                {playerShield > 0 && (
                  <span className="hp-shield-badge">+{playerShield} SHD</span>
                )}
              </div>
            </div>

            <CompanionBar />
          </div>

          {/* Right Action Cluster: Special + Attack */}
          <div
            className="hud-action-cluster hud-action-cluster--right"
            role="group"
            aria-label="Special and Attack controls"
          >
            <button
              type="button"
              className={`thumb-btn thumb-btn--satellite thumb-btn--special ${
                specialReady ? 'thumb-btn--special-ready' : ''
              }`}
              disabled={!specialReady}
              title={WEAPON_SPECIAL_TITLES[weaponArchetype]}
              onPointerDown={(e) => handleActionPointerDown(e, () => combatSpecial())}
            >
              <span
                className="thumb-btn-charge-fill thumb-btn-charge-fill--special"
                style={{ height: `${Math.min(100, specialCharge)}%` }}
                aria-hidden="true"
              />
              {!specialReady && specialCharge > 0 && (
                <span
                  className="thumb-btn-radial-sweep"
                  style={{
                    background: `conic-gradient(rgba(96, 165, 250, 0.36) ${specialChargeDeg}deg, transparent ${specialChargeDeg}deg)`,
                  }}
                  aria-hidden="true"
                />
              )}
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
              className={[
                'thumb-btn',
                'thumb-btn--primary',
                'thumb-btn--attack',
                isPunishActive && !attackDisabled ? 'thumb-btn--punish-ready' : '',
                attackCdRatio > 0 ? 'thumb-btn--cooling' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              disabled={attackDisabled}
              onPointerDown={(e) => handleActionPointerDown(e, () => combatAttack())}
            >
              {attackCdRatio > 0 && (
                <span
                  className="thumb-btn-radial-sweep"
                  style={{
                    background: `conic-gradient(rgba(8, 5, 14, 0.72) ${attackCdDeg}deg, transparent ${attackCdDeg}deg)`,
                  }}
                  aria-hidden="true"
                />
              )}
              <kbd className="keycap-badge">{formatKeybindLabel(keybinds.attack)}</kbd>
              <span className="thumb-btn-title">ATTACK</span>
              <span className="thumb-btn-sub">
                {isPunishActive
                  ? `x${punishMultiplier.toFixed(2)}`
                  : WEAPON_LABELS[weaponArchetype]}
              </span>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
});
