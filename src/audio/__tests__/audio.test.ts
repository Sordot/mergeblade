import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '../../engine';
import { bgm } from '../bgm';
import {
  playCombatHaptics,
  vibrateBossEnrage,
  vibrateChestBurst,
  vibrateDefendSuccess,
  vibrateGuardCrush,
  vibrateLight,
  vibrateMergeSuccess,
} from '../haptics';
import {
  getStreakPitchMultiplier,
  MAX_CONCURRENT_SFX_VOICES,
  ProceduralSfxEngine,
  sfx,
} from '../sfx';

describe('Procedural Web Audio SFX, Adaptive Obsidian BGM & Mobile Haptics (Headless Safety)', () => {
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

  it('steps defenseStreak up a dark pentatonic pitch ladder across streaks 1 -> 6+ and caps cleanly', () => {
    const p1 = getStreakPitchMultiplier(1);
    const p2 = getStreakPitchMultiplier(2);
    const p3 = getStreakPitchMultiplier(3);
    const p4 = getStreakPitchMultiplier(4);
    const p5 = getStreakPitchMultiplier(5);
    const p6 = getStreakPitchMultiplier(6);
    const p9 = getStreakPitchMultiplier(9);

    expect(p1).toBeCloseTo(1.0, 4);
    expect(p2).toBeGreaterThan(p1);
    expect(p3).toBeGreaterThan(p2);
    expect(p4).toBeGreaterThan(p3);
    expect(p5).toBeGreaterThan(p4);
    expect(p6).toBeCloseTo(2.0, 4); // +12 semitones octave cap at streak 6+
    expect(p9).toBeCloseTo(p6, 4);
  });

  it('transitions adaptive BGM states, triggers fanfare ducking, suspends on hidden tabs, and no-ops safely in Node', () => {
    expect(() => {
      bgm.unlock();
      bgm.applySettings({ volume: 0.55, muted: false, masterMuted: false });
    }).not.toThrow();

    expect(bgm.getSettings()).toEqual({
      volume: 0.55,
      muted: false,
      masterMuted: false,
    });
    expect(bgm.isEffectivelyMuted()).toBe(false);

    bgm.setState('menu');
    expect(bgm.getState()).toBe('menu');
    expect(bgm.isBossEnraged()).toBe(false);

    bgm.setState('backpack');
    expect(bgm.getState()).toBe('backpack');

    bgm.setState('combat');
    expect(bgm.getState()).toBe('combat');

    bgm.setState('boss', { bossEnraged: true });
    expect(bgm.getState()).toBe('boss');
    expect(bgm.isBossEnraged()).toBe(true);

    // Fanfare triggers automatic BGM ducking
    sfx.playChestBurst('legendary');
    expect(bgm.isDucked()).toBe(true);

    // Tab visibility hide suspends effective playback cleanly
    bgm.setHiddenSuspended(true);
    expect(bgm.isEffectivelyMuted()).toBe(true);
    bgm.setHiddenSuspended(false);
    expect(bgm.isEffectivelyMuted()).toBe(false);

    // Independent music mute vs master mute
    bgm.applySettings({ muted: true });
    expect(bgm.isEffectivelyMuted()).toBe(true);
    bgm.applySettings({ muted: false, masterMuted: true });
    expect(bgm.isEffectivelyMuted()).toBe(true);
    bgm.applySettings({ muted: false, masterMuted: false, volume: 0.45 });
    expect(bgm.isEffectivelyMuted()).toBe(false);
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
      {
        type: 'player_blocked',
        perfect: false,
        earlyBlock: true,
        heavyImpact: true,
        rawDamage: 24,
        damageTaken: 17,
        mitigatedDamage: 7,
        counterDamage: 0,
      },
      {
        type: 'enemy_telegraph_start',
        enemyInstanceId: 'e1',
        enemyName: 'Road Bandit',
        moveId: 'quick_slash',
        moveName: 'Quick Slash',
        defenseType: 'timed_defend',
        telegraphSec: 0.68,
        durationSec: 0.68,
      },
      {
        type: 'enemy_feint_start',
        moveId: 'backhand_feint',
        moveName: 'Backhand Feint',
        feintPauseSec: 0.2,
      },
      {
        type: 'enemy_window_open',
        moveId: 'gore_charge',
        moveName: 'Gore Charge',
        windowSec: 0.28,
        heavyImpact: true,
      },
      {
        type: 'enemy_telegraph_start',
        enemyInstanceId: 'e1',
        enemyName: 'Dire Boar',
        moveId: 'gore_charge',
        moveName: 'Gore Charge',
        defenseType: 'timed_defend',
        heavyImpact: true,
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
      sfx.playCombatEvents(sampleEvents, 4);
      sfx.playHoverTick();
      sfx.playGridSnap();
      sfx.playSocketSettle();
      sfx.playInvalidDrop();
      sfx.playAnvilStrike();
      sfx.playMergeChime('common');
      sfx.playMergeChime('uncommon');
      sfx.playMergeChime('rare');
      sfx.playMergeChime('epic');
      sfx.playMergeChime('legendary');
      sfx.playSalvageClink();
      sfx.playChestDrop();
      sfx.playChestPop();
      sfx.playChestRattle('common');
      sfx.playChestRattle('epic');
      sfx.playChestBurst('common');
      sfx.playChestBurst('rare');
      sfx.playChestBurst('legendary');
      sfx.playChestClaim();
      sfx.playCompanionRattle();
      sfx.playCompanionUnsealSwell('defend');
      sfx.playCompanionUnsealSwell('heal');
      sfx.playCompanionSummon('epic', 'defend');
      sfx.playCompanionFusion(2);
      sfx.playCompanionFusion(3);
      sfx.playDefeatStinger();
      playCombatHaptics(sampleEvents);
    }).not.toThrow();

    expect(vibrateLight()).toBe(false);
    expect(vibrateDefendSuccess()).toBe(false);
    expect(vibrateMergeSuccess()).toBe(false);
    expect(vibrateChestBurst(true)).toBe(false);
    expect(vibrateGuardCrush()).toBe(false);
    expect(vibrateBossEnrage()).toBe(false);
  });

  it('pools white & pink noise buffers once, enforces the 12-voice cap with node disconnection, and halts BGM scheduler when muted/hidden', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
      stopped: boolean;
      disconnected: boolean;
    }> = [];

    const makeParam = () => ({
      value: 1,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
      setTargetAtTime: () => {},
    });

    const mockCtx = {
      sampleRate: 44100,
      currentTime: 0,
      state: 'running',
      destination: { connect: () => {}, disconnect: () => {} },
      resume: () => Promise.resolve(),
      createBuffer: (_channels: number, length: number) => {
        const data = new Float32Array(length);
        const buf = { getChannelData: () => data };
        createdBuffers.push(buf);
        return buf;
      },
      createOscillator: () => {
        const node = {
          type: 'sine',
          frequency: makeParam(),
          detune: makeParam(),
          onended: null as (() => void) | null,
          stopped: false,
          disconnected: false,
          connect: () => {},
          disconnect: () => {
            node.disconnected = true;
          },
          start: () => {},
          stop: () => {
            node.stopped = true;
          },
        };
        createdNodes.push(node);
        return node;
      },
      createBufferSource: () => {
        const node = {
          buffer: null,
          onended: null as (() => void) | null,
          stopped: false,
          disconnected: false,
          connect: () => {},
          disconnect: () => {
            node.disconnected = true;
          },
          start: () => {},
          stop: () => {
            node.stopped = true;
          },
        };
        createdNodes.push(node);
        return node;
      },
      createBiquadFilter: () => ({
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
    } as unknown as AudioContext;

    const testSfx = new ProceduralSfxEngine();
    testSfx.setMuted(false);
    testSfx.setVolume(0.7);
    testSfx.bindContextForTest(mockCtx);

    // Reusable white + pink noise buffers allocated exactly once
    expect(testSfx.hasCachedNoiseBuffers()).toEqual({ white: true, pink: true });
    expect(createdBuffers).toHaveLength(2);

    // Rapid burst of 20 overlapping weapon impacts must never exceed MAX_CONCURRENT_SFX_VOICES (12)
    expect(MAX_CONCURRENT_SFX_VOICES).toBe(12);
    for (let i = 0; i < 20; i++) {
      testSfx.playAttack('basic', false, false, i % 2 === 0 ? 'warhammer' : 'sword');
      expect(testSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    }
    expect(testSfx.getActiveVoiceCount()).toBe(MAX_CONCURRENT_SFX_VOICES);
    expect(createdBuffers).toHaveLength(2);

    // High-priority Guard Crush evicts lowest-priority voices cleanly without breaching the cap
    testSfx.playGuardCrush();
    expect(testSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Firing onended removes every tracked voice and disconnects all source nodes
    for (const n of createdNodes) {
      if (n.onended) n.onended();
    }
    expect(testSfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);

    // BGM scheduler remains cleanly stopped when muted, volume=0, or hidden
    bgm.applySettings({ muted: true });
    expect(bgm.isSchedulerActive()).toBe(false);
    bgm.applySettings({ muted: false, volume: 0 });
    expect(bgm.isSchedulerActive()).toBe(false);
    bgm.applySettings({ muted: false, volume: 0.45 });
    bgm.setHiddenSuspended(true);
    expect(bgm.isSchedulerActive()).toBe(false);
    bgm.setHiddenSuspended(false);
  });

  it('enforces the 12-voice cap, single buffer pool, and fanfare ducking across tiered chest, merge, and companion ceremonies', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
      disconnected: boolean;
    }> = [];
    const duckDurations: number[] = [];

    const makeParam = () => ({
      value: 1,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
      setTargetAtTime: () => {},
    });

    const mockCtx = {
      sampleRate: 44100,
      currentTime: 0,
      state: 'running',
      destination: { connect: () => {}, disconnect: () => {} },
      resume: () => Promise.resolve(),
      createBuffer: (_channels: number, length: number) => {
        const data = new Float32Array(length);
        const buf = { getChannelData: () => data };
        createdBuffers.push(buf);
        return buf;
      },
      createOscillator: () => {
        const node = {
          type: 'sine',
          frequency: makeParam(),
          detune: makeParam(),
          onended: null as (() => void) | null,
          disconnected: false,
          connect: () => {},
          disconnect: () => {
            node.disconnected = true;
          },
          start: () => {},
          stop: () => {},
        };
        createdNodes.push(node);
        return node;
      },
      createBufferSource: () => {
        const node = {
          buffer: null,
          onended: null as (() => void) | null,
          disconnected: false,
          connect: () => {},
          disconnect: () => {
            node.disconnected = true;
          },
          start: () => {},
          stop: () => {},
        };
        createdNodes.push(node);
        return node;
      },
      createBiquadFilter: () => ({
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
    } as unknown as AudioContext;

    const ceremonySfx = new ProceduralSfxEngine();
    ceremonySfx.setMuted(false);
    ceremonySfx.setVolume(0.8);
    ceremonySfx.bindContextForTest(mockCtx);
    const unsubDuck = ceremonySfx.onFanfareDuck((sec) => duckDurations.push(sec));

    // Fire stacked chest drop -> rattle -> legendary burst -> rapid merges -> companion summon & 3-star fusion
    ceremonySfx.playChestDrop();
    ceremonySfx.playChestRattle('legendary');
    ceremonySfx.playChestBurst('legendary');
    expect(ceremonySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    ceremonySfx.playMergeChime('uncommon');
    ceremonySfx.playMergeChime('rare');
    ceremonySfx.playMergeChime('epic');
    ceremonySfx.playMergeChime('legendary');
    expect(ceremonySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    ceremonySfx.playCompanionUnsealSwell('heal');
    ceremonySfx.playCompanionSummon('epic', 'heal');
    ceremonySfx.playCompanionFusion(3);
    ceremonySfx.playChestClaim();
    expect(ceremonySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Zero extra noise buffers allocated beyond the initial white + pink pair
    expect(createdBuffers).toHaveLength(2);
    // Fanfare ducking fired for legendary chest burst, rare/epic/legendary merges, summon, and 3-star fusion
    expect(duckDurations.length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...duckDurations)).toBeGreaterThanOrEqual(1.28);

    for (const n of createdNodes) {
      if (n.onended) n.onended();
    }
    expect(ceremonySfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
    unsubDuck();
  });
});
