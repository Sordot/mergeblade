import { sfx } from './sfx';

export type BgmState = 'menu' | 'backpack' | 'combat' | 'boss';

export interface BgmSettings {
  volume: number;
  muted: boolean;
  masterMuted: boolean;
}

const DEFAULT_BGM_VOLUME = 0.45;
const DUCK_LINEAR_GAIN = Math.pow(10, -8 / 20); // -8 dB (~0.398)

// D-minor dark-fantasy frequencies (Hz)
const NOTE = {
  A1: 55.0,
  Bb1: 58.27,
  C2: 65.41,
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  Bb2: 116.54,
  C3: 130.81,
  D3: 146.83,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  A5: 880.0,
} as const;

const MENU_BELLS: readonly (number | null)[] = [
  NOTE.D5,
  null,
  null,
  NOTE.A5,
  null,
  NOTE.E5,
  null,
  null,
  NOTE.F5,
  null,
  NOTE.C5,
  null,
  NOTE.D5,
  null,
  null,
  null,
];

const BACKPACK_PULSE: readonly (number | null)[] = [
  NOTE.D3,
  null,
  NOTE.A2,
  null,
  NOTE.F3,
  null,
  NOTE.A2,
  null,
  NOTE.G3,
  null,
  NOTE.F3,
  null,
  NOTE.A2,
  null,
  null,
  null,
];

const COMBAT_OSTINATO: readonly number[] = [
  NOTE.D2,
  NOTE.D2,
  NOTE.F2,
  NOTE.D2,
  NOTE.G2,
  NOTE.F2,
  NOTE.A2,
  NOTE.F2,
  NOTE.D2,
  NOTE.D2,
  NOTE.Bb2,
  NOTE.A2,
  NOTE.G2,
  NOTE.F2,
  NOTE.E2,
  NOTE.C2,
];

const BOSS_OSTINATO: readonly number[] = [
  NOTE.D2,
  NOTE.D2,
  NOTE.A2,
  NOTE.D2,
  NOTE.Bb1,
  NOTE.Bb1,
  NOTE.F2,
  NOTE.Bb1,
  NOTE.C2,
  NOTE.C2,
  NOTE.G2,
  NOTE.C2,
  NOTE.A1,
  NOTE.Bb1,
  NOTE.C2,
  NOTE.A2,
];

function clampBgmVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BGM_VOLUME;
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

/**
 * Zero-asset Web Audio adaptive procedural BGM engine routed through the shared
 * `DynamicsCompressorNode` master bus in `sfx.ts`. Smoothly cross-fades across
 * `menu`, `backpack`, `combat`, and `boss` states, ducks `-8 dB` on fanfares,
 * suspends cleanly on hidden tabs, and safely no-ops in headless/Node tests.
 */
class AdaptiveObsidianBgmEngine {
  private state: BgmState = 'menu';
  private bossEnraged = false;
  private settings: BgmSettings = {
    volume: DEFAULT_BGM_VOLUME,
    muted: false,
    masterMuted: false,
  };
  private unlocked = false;
  private hiddenSuspended = false;
  private duckUntilMs = 0;

  // Persistent synth nodes (allocated lazily after first user gesture)
  private boundCtx: AudioContext | null = null;
  private musicBusGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private padGain: GainNode | null = null;
  private padOscRoot: OscillatorNode | null = null;
  private padOscFifth: OscillatorNode | null = null;

  // Lookahead step scheduler
  private schedulerId: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private stepIndex = 0;

  constructor() {
    // Automatically duck BGM whenever sfx plays a chest burst, fusion chord, or stinger
    sfx.onFanfareDuck((durationSec) => {
      this.duck(durationSec);
    });
  }

  public getState(): BgmState {
    return this.state;
  }

  public isBossEnraged(): boolean {
    return this.bossEnraged;
  }

  public getSettings(): BgmSettings {
    return { ...this.settings };
  }

  public isEffectivelyMuted(): boolean {
    return (
      this.settings.muted ||
      this.settings.masterMuted ||
      this.settings.volume <= 0 ||
      this.hiddenSuspended
    );
  }

  public isDucked(): boolean {
    return Date.now() < this.duckUntilMs;
  }

  public isSchedulerActive(): boolean {
    return this.schedulerId !== null;
  }

  public unlock(): void {
    this.unlocked = true;
    sfx.unlock();
    this.syncPlaybackGraph();
  }

  public setState(nextState: BgmState, options?: { bossEnraged?: boolean }): void {
    const nextEnraged =
      nextState === 'boss' ? Boolean(options?.bossEnraged) : false;
    if (this.state === nextState && this.bossEnraged === nextEnraged) {
      return;
    }
    this.state = nextState;
    this.bossEnraged = nextEnraged;
    this.morphDroneLayer();
  }

  public applySettings(next: {
    volume?: number;
    muted?: boolean;
    masterMuted?: boolean;
  }): BgmSettings {
    this.settings = {
      volume:
        next.volume !== undefined ? clampBgmVolume(next.volume) : this.settings.volume,
      muted: next.muted !== undefined ? Boolean(next.muted) : this.settings.muted,
      masterMuted:
        next.masterMuted !== undefined
          ? Boolean(next.masterMuted)
          : this.settings.masterMuted,
    };
    this.syncPlaybackGraph();
    return this.getSettings();
  }

  public setHiddenSuspended(hidden: boolean): void {
    const nextHidden = Boolean(hidden);
    if (this.hiddenSuspended === nextHidden) return;
    this.hiddenSuspended = nextHidden;
    this.syncPlaybackGraph();
  }

  public duck(durationSec: number = 0.9): void {
    const clampedSec = Math.max(0.2, Math.min(2.5, durationSec));
    this.duckUntilMs = Math.max(this.duckUntilMs, Date.now() + Math.round(clampedSec * 1000));

    if (!this.boundCtx || !this.duckGain) return;
    try {
      const now = this.boundCtx.currentTime;
      const g = this.duckGain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(DUCK_LINEAR_GAIN, now + 0.035);
      g.setValueAtTime(DUCK_LINEAR_GAIN, now + clampedSec * 0.55);
      g.linearRampToValueAtTime(1.0, now + clampedSec + 0.35);
    } catch {
      // Safe no-op in partial Web Audio mocks
    }
  }

  private ensureGraph(): AudioContext | null {
    if (!this.unlocked) return null;
    const ctx = sfx.getSharedContext();
    if (!ctx) return null;

    if (this.boundCtx === ctx && this.musicBusGain) {
      return ctx;
    }

    try {
      const masterDest = sfx.getMasterDestination(ctx);
      const duckGain = ctx.createGain();
      duckGain.gain.setValueAtTime(1.0, ctx.currentTime);

      const musicBusGain = ctx.createGain();
      musicBusGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(250, ctx.currentTime);
      padFilter.Q.setValueAtTime(0.9, ctx.currentTime);

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.09, ctx.currentTime);

      const oscRoot = ctx.createOscillator();
      oscRoot.type = 'triangle';
      oscRoot.frequency.setValueAtTime(NOTE.D2, ctx.currentTime);
      oscRoot.detune.setValueAtTime(-5, ctx.currentTime);

      const oscFifth = ctx.createOscillator();
      oscFifth.type = 'sine';
      oscFifth.frequency.setValueAtTime(NOTE.A2, ctx.currentTime);
      oscFifth.detune.setValueAtTime(6, ctx.currentTime);

      oscRoot.connect(padFilter);
      oscFifth.connect(padFilter);
      padFilter.connect(padGain);
      padGain.connect(musicBusGain);
      musicBusGain.connect(duckGain);
      duckGain.connect(masterDest);

      oscRoot.start();
      oscFifth.start();

      this.boundCtx = ctx;
      this.duckGain = duckGain;
      this.musicBusGain = musicBusGain;
      this.padFilter = padFilter;
      this.padGain = padGain;
      this.padOscRoot = oscRoot;
      this.padOscFifth = oscFifth;
      this.nextNoteTime = ctx.currentTime + 0.06;

      this.morphDroneLayer();
      return ctx;
    } catch {
      return null;
    }
  }

  private syncPlaybackGraph(): void {
    if (!this.unlocked) return;

    if (this.isEffectivelyMuted()) {
      this.stopScheduler();
      if (this.boundCtx && this.musicBusGain) {
        try {
          const now = this.boundCtx.currentTime;
          this.musicBusGain.gain.cancelScheduledValues(now);
          this.musicBusGain.gain.setTargetAtTime(0.0001, now, 0.08);
        } catch {
          // Ignore headless edge cases
        }
      }
      return;
    }

    const ctx = this.ensureGraph();
    if (!ctx || !this.musicBusGain) return;

    try {
      const now = ctx.currentTime;
      const targetGain = Math.max(0.0001, this.settings.volume * 0.42);
      this.musicBusGain.gain.cancelScheduledValues(now);
      this.musicBusGain.gain.setTargetAtTime(targetGain, now, 0.16);
    } catch {
      // Ignore headless edge cases
    }

    this.morphDroneLayer();
    this.startScheduler();
  }

  private morphDroneLayer(): void {
    if (
      !this.boundCtx ||
      !this.padFilter ||
      !this.padGain ||
      !this.padOscRoot ||
      !this.padOscFifth
    ) {
      return;
    }
    try {
      const now = this.boundCtx.currentTime;
      const cutoff =
        this.state === 'boss'
          ? this.bossEnraged
            ? 680
            : 560
          : this.state === 'combat'
            ? 440
            : this.state === 'backpack'
              ? 310
              : 235;
      const droneLevel =
        this.state === 'boss'
          ? 0.13
          : this.state === 'combat'
            ? 0.1
            : this.state === 'backpack'
              ? 0.085
              : 0.11;
      this.padOscRoot.type = this.state === 'boss' ? 'sawtooth' : 'triangle';
      this.padOscFifth.detune.setTargetAtTime(this.bossEnraged ? 12 : 6, now, 0.28);
      this.padFilter.frequency.setTargetAtTime(cutoff, now, 0.28);
      this.padGain.gain.setTargetAtTime(droneLevel, now, 0.28);
    } catch {
      // Ignore headless edge cases
    }
  }

  private getStepDurationSec(): number {
    switch (this.state) {
      case 'menu':
        return 0.42; // Spacious ambient ~71 BPM 8th notes
      case 'backpack':
        return 0.28; // Calm focused puzzle pulse (~107 BPM 8ths)
      case 'combat':
        return 0.22; // Driving road battle ostinato (~136 BPM 8ths)
      case 'boss':
        return this.bossEnraged ? 0.17 : 0.19; // Escalated Boss tempo
    }
  }

  private startScheduler(): void {
    if (this.schedulerId !== null || typeof window === 'undefined') return;
    if (this.boundCtx) {
      this.nextNoteTime = Math.max(this.nextNoteTime, this.boundCtx.currentTime + 0.04);
    }
    this.schedulerId = setInterval(() => {
      this.tickScheduler();
    }, 110);
  }

  private stopScheduler(): void {
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private tickScheduler(): void {
    if (this.isEffectivelyMuted() || !this.boundCtx || !this.musicBusGain) {
      return;
    }
    const ctx = this.boundCtx;
    if (ctx.state !== 'running') return;

    const lookahead = 0.26;
    if (this.nextNoteTime < ctx.currentTime - 0.1) {
      this.nextNoteTime = ctx.currentTime + 0.03;
    }

    while (this.nextNoteTime < ctx.currentTime + lookahead) {
      this.scheduleStep(ctx, this.stepIndex, this.nextNoteTime);
      this.nextNoteTime += this.getStepDurationSec();
      this.stepIndex = (this.stepIndex + 1) % 16;
    }
  }

  private scheduleStep(ctx: AudioContext, step: number, time: number): void {
    if (!this.musicBusGain) return;

    if (this.state === 'menu') {
      const bellFreq = MENU_BELLS[step];
      if (bellFreq) {
        this.scheduleVoice(ctx, time, 0.72, bellFreq, 'sine', 0.075, 1600);
      }
      return;
    }

    if (this.state === 'backpack') {
      const pulseFreq = BACKPACK_PULSE[step];
      if (pulseFreq) {
        this.scheduleVoice(ctx, time, 0.22, pulseFreq, 'triangle', 0.11, 680);
      }
      return;
    }

    if (this.state === 'combat') {
      const bassFreq = COMBAT_OSTINATO[step];
      this.scheduleVoice(ctx, time, 0.19, bassFreq, 'sawtooth', 0.16, 480);
      if (step % 4 === 0) {
        // Low tom/kick pulse on downbeats
        this.scheduleDrumThump(ctx, time, 96, 44, 0.14, 0.19);
      } else if (step % 2 === 1) {
        // Crisp off-beat rhythmic tick
        this.scheduleVoice(ctx, time, 0.05, NOTE.A3, 'triangle', 0.045, 920);
      }
      return;
    }

    // Boss state: deeper brass-sawtooth bass + accented harmony + driving percussion
    const bossFreq = BOSS_OSTINATO[step];
    this.scheduleVoice(
      ctx,
      time,
      0.18,
      bossFreq,
      'sawtooth',
      this.bossEnraged ? 0.21 : 0.18,
      this.bossEnraged ? 760 : 620,
    );
    if (step % 2 === 0) {
      this.scheduleDrumThump(ctx, time, 112, 46, 0.14, this.bossEnraged ? 0.22 : 0.19);
    }
    if (step === 0 || step === 8 || (this.bossEnraged && (step === 4 || step === 12))) {
      // Dark brass fifth swell
      this.scheduleVoice(ctx, time, 0.34, bossFreq * 3, 'sawtooth', 0.1, 860);
    }
  }

  private scheduleVoice(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    freq: number,
    type: OscillatorType,
    peakGain: number,
    cutoffHz: number,
  ): void {
    if (!this.musicBusGain) return;
    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicBusGain);

      osc.onended = () => {
        try {
          osc.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          // Ignore already disconnected nodes
        }
      };

      osc.start(startTime);
      osc.stop(startTime + durationSec + 0.02);
    } catch {
      // Ignore partial Web Audio mock environments
    }
  }

  private scheduleDrumThump(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    peakGain: number,
  ): void {
    if (!this.musicBusGain) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + durationSec);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

      osc.connect(gain);
      gain.connect(this.musicBusGain);

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore already disconnected nodes
        }
      };

      osc.start(startTime);
      osc.stop(startTime + durationSec + 0.02);
    } catch {
      // Ignore partial Web Audio mock environments
    }
  }
}

export const bgm = new AdaptiveObsidianBgmEngine();
