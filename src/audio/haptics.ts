import type { CombatEvent } from '../engine';

let hapticsEnabled = true;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = Boolean(enabled);
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

function safeVibrate(pattern: number | number[]): boolean {
  if (!hapticsEnabled) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
  }
}

/** Light 10ms pulse on primary Attack / Grid snap. */
export function vibrateLight(): boolean {
  return safeVibrate(10);
}

/** Crisp 25ms pulse on Perfect Parry / Dodge / Armor Crack. */
export function vibrateDefendSuccess(): boolean {
  return safeVibrate(25);
}

/** Heavy multi-beat rattle on Guard Crush. */
export function vibrateGuardCrush(): boolean {
  return safeVibrate([30, 20, 40]);
}

/** Deep rumble cue on Boss Enrage. */
export function vibrateBossEnrage(): boolean {
  return safeVibrate([40, 25, 45]);
}

export function playCombatHaptics(events: readonly CombatEvent[]): void {
  for (const event of events) {
    switch (event.type) {
      case 'player_attack':
        if (event.hit) {
          vibrateLight();
        }
        break;
      case 'player_blocked':
        if (event.perfect) {
          vibrateDefendSuccess();
        } else {
          vibrateLight();
        }
        break;
      case 'player_dodged':
        vibrateDefendSuccess();
        break;
      case 'guard_crushed':
        vibrateGuardCrush();
        break;
      case 'armor_cracked':
        vibrateDefendSuccess();
        break;
      case 'boss_enraged':
        vibrateBossEnrage();
        break;
      default:
        break;
    }
  }
}
