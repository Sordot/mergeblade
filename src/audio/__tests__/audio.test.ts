import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '../../engine';
import {
  playCombatHaptics,
  vibrateBossEnrage,
  vibrateChestBurst,
  vibrateDefendSuccess,
  vibrateGuardCrush,
  vibrateLight,
  vibrateMergeSuccess,
} from '../haptics';
import { sfx } from '../sfx';

describe('Procedural Web Audio SFX & Mobile Haptics (Headless Safety)', () => {
  it('toggles mute and volume settings cleanly and notifies subscribers', () => {
    let notified = 0;
    const unsub = sfx.subscribe(() => {
      notified += 1;
    });

    const muted = sfx.setMuted(true);
    expect(muted.muted).toBe(true);
    expect(sfx.isMuted()).toBe(true);

    const unmuted = sfx.setVolume(0.8);
    expect(unmuted.muted).toBe(false);
    expect(unmuted.volume).toBe(0.8);
    expect(sfx.isMuted()).toBe(false);

    const toggled = sfx.toggleMuted();
    expect(toggled.muted).toBe(true);

    const cycled = sfx.cycleVolume();
    expect(cycled.muted).toBe(false);
    expect(notified).toBeGreaterThanOrEqual(4);

    unsub();
  });

  it('safely no-ops all combat and UI audio & haptic calls in Node/headless environments without throwing', () => {
    sfx.setMuted(false);
    sfx.setVolume(0.7);

    const sampleEvents: CombatEvent[] = [
      {
        type: 'player_attack',
        kind: 'basic',
        hit: true,
        damage: 24,
        crit: true,
        isPunish: true,
        weaponArchetype: 'sword',
      },
      {
        type: 'player_blocked',
        perfect: true,
        rawDamage: 20,
        damageTaken: 0,
        mitigatedDamage: 20,
        counterDamage: 0,
        punishWindowSec: 1.5,
      },
      { type: 'player_dodged', perfect: true, evadedDamage: 24 },
      {
        type: 'guard_crushed',
        damage: 24,
        shieldAbsorbed: 0,
        hpDamage: 24,
        moveName: 'Gore Charge',
      },
      {
        type: 'enemy_telegraph_start',
        enemyInstanceId: 'e1',
        enemyName: 'Road Bandit',
        moveId: 'quick_slash',
        moveName: 'Quick Slash',
        defenseType: 'block_only',
        telegraphSec: 0.68,
        durationSec: 0.68,
      },
      {
        type: 'enemy_telegraph_start',
        enemyInstanceId: 'e1',
        enemyName: 'Dire Boar',
        moveId: 'gore_charge',
        moveName: 'Gore Charge',
        defenseType: 'dodge_only',
        telegraphSec: 0.65,
        durationSec: 0.65,
      },
      { type: 'armor_cracked', enemyInstanceId: 'e2', enemyName: 'Shieldbearer', by: 'parry' },
      { type: 'boss_enraged', enemyInstanceId: 'b1', enemyName: 'Iron Warlord' },
      { type: 'enemy_defeated', enemyInstanceId: 'b1', enemyName: 'Iron Warlord', archetype: 'warlord_boss' },
      { type: 'wave_outro_start', waveNumber: 5, enemiesDefeated: 1, durationSec: 1.2 },
      { type: 'run_victory', waveNumber: 5, enemiesDefeated: 1 },
    ];

    expect(() => {
      sfx.unlock();
      sfx.playCombatEvents(sampleEvents);
      sfx.playGridSnap();
      sfx.playMergeChime('common');
      sfx.playMergeChime('legendary');
      sfx.playSalvageClink();
      sfx.playChestPop();
      sfx.playChestRattle();
      sfx.playChestBurst('legendary');
      sfx.playCompanionRattle();
      sfx.playCompanionFusion();
      playCombatHaptics(sampleEvents);
    }).not.toThrow();

    expect(vibrateLight()).toBe(false);
    expect(vibrateDefendSuccess()).toBe(false);
    expect(vibrateMergeSuccess()).toBe(false);
    expect(vibrateChestBurst(true)).toBe(false);
    expect(vibrateGuardCrush()).toBe(false);
    expect(vibrateBossEnrage()).toBe(false);
  });
});
