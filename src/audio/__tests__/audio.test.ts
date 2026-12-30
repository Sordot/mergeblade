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
      sfx.playGuardRaise();
      sfx.playBlock(true, 3);
      sfx.playBlock(false, 0, false);
      sfx.playBlock(false, 0, true);
      sfx.playGuardShatter();
      sfx.playStreakMilestone(1);
      sfx.playStreakMilestone(2);
      sfx.playStreakBreak();
      sfx.playAttack('basic', true, true, 'sword', 5);
      sfx.playUltimateVanguard();
      sfx.playUltimateSkirmisherCast();
      for (let i = 0; i < 5; i++) sfx.playFlurrySlash(i);
      sfx.playUltimateRunesmith();
      for (const w of ['dagger', 'sword', 'axe', 'warhammer', 'greatsword', 'arcane_staff'] as const) {
        sfx.playWeaponSpecial(w);
      }
      sfx.playBossIntro();
      sfx.playBossEnrage();
      sfx.playChampionAppear();
      sfx.playCombatEvents(sampleEvents, 4);
      sfx.playHoverTick();
      sfx.playGridSnap();
      sfx.playSocketSettle();
      sfx.playInvalidDrop();
      sfx.playItemPickup('weapon');
      sfx.playItemPickup('armor');
      sfx.playItemPickup('relic');
      sfx.playItemRotate('weapon');
      sfx.playItemRotate('armor');
      sfx.playItemRotate('relic');
      sfx.playItemPlace('weapon', false);
      sfx.playItemPlace('armor', true);
      sfx.playItemPlace('relic', true);
      sfx.playItemInvalidDrop();
      sfx.playItemSalvage('weapon');
      sfx.playItemSalvage('armor');
      sfx.playItemSalvage('relic');
      sfx.playBagToggle(true);
      sfx.playBagToggle(false);
      sfx.playUiSlabClick('primary');
      sfx.playUiSlabClick('secondary');
      sfx.playUiSlabClick('tab');
      sfx.playUiSlabClick('close');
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

  it('differentiates playGuardRaise, Perfect Defend steel chime, Early Block plate thud (std/heavy), and Guard Shatter while obeying voice cap & buffer reuse', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
      disconnected: boolean;
    }> = [];
    const filterLog: Array<{ type: BiquadFilterType; freq: number }> = [];

    const makeParam = (onSet?: (v: number) => void) => ({
      value: 1,
      setValueAtTime: (v: number) => {
        if (onSet) onSet(v);
      },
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
      createBiquadFilter: () => {
        const entry: { type: BiquadFilterType; freq: number } = { type: 'lowpass', freq: 0 };
        filterLog.push(entry);
        return {
          get type() {
            return entry.type;
          },
          set type(v: BiquadFilterType) {
            entry.type = v;
          },
          frequency: makeParam((f) => {
            entry.freq = f;
          }),
          Q: makeParam(),
          connect: () => {},
          disconnect: () => {},
        };
      },
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
    } as unknown as AudioContext;

    const clashSfx = new ProceduralSfxEngine();
    clashSfx.setMuted(false);
    clashSfx.setVolume(0.75);
    clashSfx.bindContextForTest(mockCtx);

    const flushVoices = () => {
      for (const n of createdNodes) {
        if (n.onended) n.onended();
      }
    };

    // 1. Guard raise: short low-priority bandpass draw flick (2 voices)
    filterLog.length = 0;
    clashSfx.playGuardRaise();
    expect(clashSfx.getActiveVoiceCount()).toBe(2);
    expect(filterLog[0]?.type).toBe('bandpass');
    flushVoices();

    // 2. Perfect Defend: bright highpass steel clash + 3-partial ringing chord (4 voices)
    filterLog.length = 0;
    clashSfx.playBlock(true, 3, false);
    expect(clashSfx.getActiveVoiceCount()).toBe(4);
    expect(filterLog[0]?.type).toBe('highpass');
    expect(filterLog[0]?.freq).toBeGreaterThan(2000);
    flushVoices();

    // 3. Early Block (standard vs heavy): lowpass duller iron-plate thud (deeper cutoff on heavyImpact)
    filterLog.length = 0;
    clashSfx.playBlock(false, 0, false);
    const stdCutoff = filterLog[0]?.freq ?? 0;
    expect(filterLog[0]?.type).toBe('lowpass');
    flushVoices();

    filterLog.length = 0;
    clashSfx.playBlock(false, 0, true);
    const heavyCutoff = filterLog[0]?.freq ?? 0;
    expect(filterLog[0]?.type).toBe('lowpass');
    expect(heavyCutoff).toBeLessThan(stdCutoff);
    flushVoices();

    // 4. Guard Shatter via combat event stream (player_defend_start followed by raw player_hit)
    filterLog.length = 0;
    clashSfx.playCombatEvents([
      { type: 'player_defend_start' },
      { type: 'player_hit', rawDamage: 24, mitigatedDamage: 4, shieldAbsorbed: 0, hpDamage: 20 },
    ]);
    expect(filterLog.some((f) => f.type === 'highpass' && f.freq > 1800)).toBe(true);
    expect(filterLog.some((f) => f.type === 'lowpass' && f.freq < 650)).toBe(true);
    expect(clashSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // 5. Stress burst across all defend cues never exceeds 12 voices or allocates extra buffers
    for (let i = 0; i < 8; i++) {
      clashSfx.playGuardRaise();
      clashSfx.playBlock(i % 2 === 0, i + 1, i % 3 === 0);
      clashSfx.playGuardShatter();
      expect(clashSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    }
    expect(createdBuffers).toHaveLength(2);

    flushVoices();
    expect(clashSfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
  });

  it('plays streak milestones (3x & 5x), streak-empowered counter bite, and 3x+ streak-break dampener while respecting voice cap & buffer reuse', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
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

    const streakSfx = new ProceduralSfxEngine();
    streakSfx.setMuted(false);
    streakSfx.setVolume(0.75);
    streakSfx.bindContextForTest(mockCtx);

    const flushVoices = () => {
      for (const n of createdNodes) {
        if (n.onended) n.onended();
      }
    };

    // 1. Milestone Tier 1 (2 voices) & Tier 2 (3 voices)
    streakSfx.playStreakMilestone(1);
    expect(streakSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    streakSfx.playStreakMilestone(2);
    expect(streakSfx.getActiveVoiceCount()).toBe(3);
    flushVoices();

    // 2. Empowered counterattack adds +1 metallic glint voice at streak >= 3 on Crit/Punish
    streakSfx.playAttack('basic', true, false, 'sword', 0);
    const baseVoices = streakSfx.getActiveVoiceCount();
    flushVoices();

    streakSfx.playAttack('basic', true, false, 'sword', 5);
    expect(streakSfx.getActiveVoiceCount()).toBe(baseVoices + 1);
    flushVoices();

    // 3. Streak break dampener (2 voices)
    streakSfx.playStreakBreak();
    expect(streakSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    // 4. Event-driven progression through 1 -> 3 (milestone 1) -> 5 (milestone 2) -> raw hit (break)
    const perfectEvent: CombatEvent = {
      type: 'player_blocked',
      perfect: true,
      rawDamage: 20,
      damageTaken: 0,
      mitigatedDamage: 20,
      counterDamage: 0,
      punishWindowSec: 1.5,
    };
    for (let s = 1; s <= 5; s++) {
      streakSfx.playCombatEvents([perfectEvent], s);
      expect(streakSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
      flushVoices();
    }
    streakSfx.playCombatEvents(
      [{ type: 'player_hit', rawDamage: 20, mitigatedDamage: 2, shieldAbsorbed: 0, hpDamage: 18 }],
      0,
    );
    expect(streakSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    expect(createdBuffers).toHaveLength(2);

    flushVoices();
    expect(streakSfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
  });

  it('plays all 3 Class Ultimates (with -8 dB fanfare ducking), 5 pitch-climbing Flurry slashes, and 6 Weapon Specials within the 12-voice cap & 2-buffer pool', () => {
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

    const abilitySfx = new ProceduralSfxEngine();
    abilitySfx.setMuted(false);
    abilitySfx.setVolume(0.8);
    abilitySfx.bindContextForTest(mockCtx);
    const unsubDuck = abilitySfx.onFanfareDuck((sec) => duckDurations.push(sec));

    // Fire all 3 Class Ultimates via playCombatEvents + all 5 Flurry slashes + all 6 Weapon Specials
    abilitySfx.playCombatEvents([
      {
        type: 'ultimate_cast',
        heroClassId: 'vanguard',
        abilityName: 'Bastion Knockdown',
        weaponArchetype: 'sword',
        damage: 90,
        crit: false,
        isPunish: false,
        shieldGain: 7,
      },
      {
        type: 'ultimate_cast',
        heroClassId: 'skirmisher',
        abilityName: 'Shadow Flurry',
        weaponArchetype: 'dagger',
        damage: 32,
        crit: true,
        isPunish: false,
        shieldGain: 5,
      },
      {
        type: 'ultimate_cast',
        heroClassId: 'runesmith',
        abilityName: 'Lightning Strike',
        weaponArchetype: 'warhammer',
        damage: 112,
        crit: false,
        isPunish: false,
        shieldGain: 5,
      },
    ]);
    expect(duckDurations).toHaveLength(3);
    expect(abilitySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    for (let hitIdx = 0; hitIdx < 5; hitIdx++) {
      abilitySfx.playFlurrySlash(hitIdx);
      expect(abilitySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    }

    for (const w of [
      'rogue_dagger',
      'iron_sword',
      'woodcutter_axe',
      'iron_warhammer',
      'obsidian_greatsword',
      'arcane_staff',
    ]) {
      abilitySfx.playWeaponSpecial(w);
      expect(abilitySfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    }

    expect(createdBuffers).toHaveLength(2);
    for (const n of createdNodes) {
      if (n.onended) n.onended();
    }
    expect(abilitySfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
    unsubDuck();
  });

  it('plays playBossIntro, playBossEnrage (with -8 dB BGM ducking), and playChampionAppear within voice cap & 2-buffer pool', () => {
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

    const bossSfx = new ProceduralSfxEngine();
    bossSfx.setMuted(false);
    bossSfx.setVolume(0.8);
    bossSfx.bindContextForTest(mockCtx);
    const unsubDuck = bossSfx.onFanfareDuck((sec) => duckDurations.push(sec));

    // Boss Intro ducks BGM (~0.75s) and fires warhorn fifth + anvil boom
    bossSfx.playBossIntro();
    expect(duckDurations).toEqual([0.75]);
    expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Boss Enrage ducks BGM (~0.65s) and fires rising gong + crimson swell
    bossSfx.playBossEnrage();
    expect(duckDurations).toEqual([0.75, 0.65]);
    expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Champion Appear fires light 2-note burnished-gold chime without heavy BGM duck
    bossSfx.playChampionAppear();
    expect(duckDurations).toEqual([0.75, 0.65]);
    expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Tiered KO Dissolve & Mid-Wave Road Advance cues stay within 12-voice cap & 2 pooled buffers
    bossSfx.playEnemyDissolve('standard');
    bossSfx.playEnemyDissolve('champion');
    bossSfx.playRoadAdvance();
    expect(duckDurations).toEqual([0.75, 0.65]);
    bossSfx.playCombatEvents([
      {
        type: 'enemy_defeated',
        enemyInstanceId: 'warlord_boss_1',
        enemyName: 'Iron Warlord',
        archetype: 'warlord_boss',
      },
    ]);
    expect(duckDurations).toEqual([0.75, 0.65, 0.45]);
    expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);

    // Parry-safe Companion battlefield casts (all 3 roles x levels 1..3) cause 0 BGM ducking & obey 12-voice cap
    for (const role of ['attack', 'defend', 'heal'] as const) {
      for (const level of [1, 2, 3] as const) {
        bossSfx.playCompanionCast(role, level);
        expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
      }
    }
    bossSfx.setCompanionLevel('fox_lv3', 3);
    bossSfx.playCombatEvents([
      {
        type: 'companion_action',
        action: {
          type: 'attack',
          companionId: 'ember_fox',
          companionInstanceId: 'fox_lv3',
          companionName: 'Ember Fox',
          triggeredAtSec: 2.0,
          reason: 'interval',
          damage: 18,
        },
      },
    ]);
    expect(duckDurations).toEqual([0.75, 0.65, 0.45]);

    // Road Fork encounter selection cues (4 kinds; blood_shrine applies subtle 0.45s ritual duck)
    for (const kind of ['standard', 'elite_ambush', 'wandering_tinker', 'blood_shrine'] as const) {
      bossSfx.playRoadForkSelect(kind);
      expect(bossSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
    }
    expect(duckDurations).toEqual([0.75, 0.65, 0.45, 0.45]);

    expect(createdBuffers).toHaveLength(2);
    for (const n of createdNodes) {
      if (n.onended) n.onended();
    }
    expect(bossSfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
    unsubDuck();
  });

  it('plays material-aware inventory SFX (pickup, rotate, place, invalid drop, salvage), bag open/close latch, and obsidian slab clicks within voice cap & 2-buffer pool', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
      disconnected: boolean;
    }> = [];
    const filterLog: Array<{
      type: BiquadFilterType;
      startFreq: number;
      endFreq: number | null;
    }> = [];

    const makeParam = (onSet?: (v: number) => void, onExp?: (v: number) => void) => ({
      value: 1,
      setValueAtTime: (v: number) => {
        if (onSet) onSet(v);
      },
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: (v: number) => {
        if (onExp) onExp(v);
      },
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
      createBiquadFilter: () => {
        const entry: { type: BiquadFilterType; startFreq: number; endFreq: number | null } = {
          type: 'lowpass',
          startFreq: 0,
          endFreq: null,
        };
        filterLog.push(entry);
        return {
          get type() {
            return entry.type;
          },
          set type(v: BiquadFilterType) {
            entry.type = v;
          },
          frequency: makeParam(
            (v) => {
              entry.startFreq = v;
            },
            (v) => {
              entry.endFreq = v;
            },
          ),
          Q: makeParam(),
          connect: () => {},
          disconnect: () => {},
        };
      },
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
        disconnect: () => {},
      }),
    };

    const invSfx = new ProceduralSfxEngine();
    invSfx.setMuted(false);
    invSfx.setVolume(0.75);
    invSfx.bindContextForTest(mockCtx as unknown as AudioContext);

    const flushVoices = () => {
      for (const n of createdNodes) {
        if (n.onended) n.onended();
      }
    };

    // 1. Material-aware Pickup across weapon / armor / relic
    for (const cat of ['weapon', 'armor', 'relic'] as const) {
      invSfx.playItemPickup(cat);
      expect(invSfx.getActiveVoiceCount()).toBe(2);
      flushVoices();
    }

    // 2. Material-aware Rotate with 55ms min spacing throttle
    mockCtx.currentTime = 1.0;
    invSfx.playItemRotate('weapon');
    expect(invSfx.getActiveVoiceCount()).toBe(2);
    // Immediate repeat within 55ms is throttled cleanly
    mockCtx.currentTime = 1.02;
    invSfx.playItemRotate('armor');
    expect(invSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    // After >= 55ms elapsed, rotate fires for armor & relic
    mockCtx.currentTime = 1.08;
    invSfx.playItemRotate('armor');
    expect(invSfx.getActiveVoiceCount()).toBe(1);
    flushVoices();

    mockCtx.currentTime = 1.15;
    invSfx.playItemRotate('relic');
    expect(invSfx.getActiveVoiceCount()).toBe(1);
    flushVoices();

    // 3. Material-aware Place (with and without hasSynergy cyan fifth sparkle)
    for (const cat of ['weapon', 'armor', 'relic'] as const) {
      invSfx.playItemPlace(cat, false);
      const baseVoices = invSfx.getActiveVoiceCount();
      expect(baseVoices).toBe(2);
      flushVoices();

      invSfx.playItemPlace(cat, true);
      expect(invSfx.getActiveVoiceCount()).toBe(baseVoices + 1);
      flushVoices();
    }

    // 4. Invalid drop double tap & Salvage grinding crunch + coin tumble
    invSfx.playItemInvalidDrop();
    expect(invSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    for (const cat of ['weapon', 'armor', 'relic'] as const) {
      invSfx.playItemSalvage(cat);
      expect(invSfx.getActiveVoiceCount()).toBe(4);
      flushVoices();
    }

    // 5. Bag open/close drawer latch sweeps (rising 280->720 Hz open, descending 640->240 Hz close)
    filterLog.length = 0;
    invSfx.playBagToggle(true);
    expect(invSfx.getActiveVoiceCount()).toBe(2);
    expect(filterLog.some((f) => f.type === 'lowpass' && f.endFreq !== null && f.endFreq > f.startFreq)).toBe(true);
    flushVoices();

    filterLog.length = 0;
    invSfx.playBagToggle(false);
    expect(invSfx.getActiveVoiceCount()).toBe(2);
    expect(filterLog.some((f) => f.type === 'lowpass' && f.endFreq !== null && f.endFreq < f.startFreq)).toBe(true);
    flushVoices();

    // 6. Obsidian slab UI clicks across all 4 variants & mute compliance
    for (const variant of ['primary', 'secondary', 'tab', 'close'] as const) {
      invSfx.playUiSlabClick(variant);
      expect(invSfx.getActiveVoiceCount()).toBeGreaterThanOrEqual(1);
      expect(invSfx.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX_VOICES);
      flushVoices();
    }

    invSfx.setMuted(true);
    invSfx.playBagToggle(true);
    invSfx.playUiSlabClick('primary');
    invSfx.playItemPickup('relic');
    expect(invSfx.getActiveVoiceCount()).toBe(0);

    // Zero extra noise buffers allocated beyond the initial white + pink pair
    expect(createdBuffers).toHaveLength(2);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
  });

  it('tucks playCompanionCast below player combat gain with lowpass <= 2400 Hz, 140ms anti-cluster throttle, and lowest priority yielding', () => {
    const createdBuffers: unknown[] = [];
    const createdNodes: Array<{
      onended?: (() => void) | null;
      disconnected: boolean;
    }> = [];
    const peakGains: number[] = [];
    const oscStartFreqs: number[] = [];
    const filterLog: Array<{ type: BiquadFilterType; freq: number }> = [];

    const makeParam = (onLinear?: (v: number) => void, onSet?: (v: number) => void) => ({
      value: 1,
      setValueAtTime: (v: number) => {
        if (onSet) onSet(v);
      },
      linearRampToValueAtTime: (v: number) => {
        if (onLinear) onLinear(v);
      },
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
          frequency: makeParam(undefined, (f) => oscStartFreqs.push(f)),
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
      createBiquadFilter: () => {
        const entry: { type: BiquadFilterType; freq: number } = { type: 'lowpass', freq: 0 };
        filterLog.push(entry);
        return {
          get type() {
            return entry.type;
          },
          set type(v: BiquadFilterType) {
            entry.type = v;
          },
          frequency: makeParam(undefined, (f) => {
            entry.freq = f;
          }),
          Q: makeParam(),
          connect: () => {},
          disconnect: () => {},
        };
      },
      createGain: () => ({
        gain: makeParam((v) => peakGains.push(v)),
        connect: () => {},
        disconnect: () => {},
      }),
    };

    const mixSfx = new ProceduralSfxEngine();
    mixSfx.setMuted(false);
    mixSfx.setVolume(1.0);
    mixSfx.bindContextForTest(mockCtx as unknown as AudioContext);

    const flushVoices = () => {
      for (const n of createdNodes) {
        if (n.onended) n.onended();
      }
    };

    // Baseline player attack & Perfect Defend peak gains
    peakGains.length = 0;
    mixSfx.playAttack('basic', false, false, 'sword');
    const playerAttackPeak = Math.max(...peakGains);
    flushVoices();

    peakGains.length = 0;
    mixSfx.playBlock(true, 1, false);
    const perfectParryPeak = Math.max(...peakGains);
    flushVoices();

    // Test all 3 companion roles x star levels 1..3 spaced >= 140ms apart
    peakGains.length = 0;
    oscStartFreqs.length = 0;
    filterLog.length = 0;
    let t = 1.0;
    for (const role of ['attack', 'defend', 'heal'] as const) {
      for (const level of [1, 2, 3] as const) {
        mockCtx.currentTime = t;
        mixSfx.playCompanionCast(role, level);
        expect(mixSfx.getActiveVoiceCount()).toBe(2);
        flushVoices();
        t += 0.2;
      }
    }

    const companionPeak = Math.max(...peakGains);
    expect(companionPeak).toBeLessThan(playerAttackPeak * 0.45);
    expect(companionPeak).toBeLessThan(perfectParryPeak * 0.35);
    expect(companionPeak).toBeLessThanOrEqual(0.045);

    // Every companion cast voice routes through lowpass <= 2400 Hz and avoids sub-220 Hz thumps
    expect(filterLog.length).toBeGreaterThan(0);
    expect(filterLog.every((f) => f.type === 'lowpass' && f.freq <= 2400)).toBe(true);
    expect(oscStartFreqs.every((f) => f >= 220)).toBe(true);

    // Anti-cluster throttle (140ms): 3 simultaneous companion procs only emit 1 cast (2 voices)
    mockCtx.currentTime = 5.0;
    mixSfx.playCompanionCast('attack', 1);
    mockCtx.currentTime = 5.02;
    mixSfx.playCompanionCast('defend', 2);
    mockCtx.currentTime = 5.1;
    mixSfx.playCompanionCast('heal', 3);
    expect(mixSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    // Once >= 140ms passes, next companion cast plays cleanly
    mockCtx.currentTime = 5.16;
    mixSfx.playCompanionCast('heal', 3);
    expect(mixSfx.getActiveVoiceCount()).toBe(2);
    flushVoices();

    // Lowest priority (priority: 0): yields gracefully when all 12 voice slots are filled by combat voices
    for (let i = 0; i < 6; i++) {
      mixSfx.playAttack('basic', false, false, 'sword');
    }
    expect(mixSfx.getActiveVoiceCount()).toBe(MAX_CONCURRENT_SFX_VOICES);
    const nodesBeforeYield = createdNodes.length;
    mockCtx.currentTime = 6.0;
    mixSfx.playCompanionCast('attack', 3);
    expect(createdNodes.length).toBe(nodesBeforeYield);
    expect(mixSfx.getActiveVoiceCount()).toBe(MAX_CONCURRENT_SFX_VOICES);

    expect(createdBuffers).toHaveLength(2);
    flushVoices();
    expect(mixSfx.getActiveVoiceCount()).toBe(0);
    expect(createdNodes.every((n) => n.disconnected)).toBe(true);
  });
});
