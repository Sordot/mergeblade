import type { CombatEvent, Rarity, WeaponVisualArchetype } from '../engine';

const AUDIO_STORAGE_KEY = 'mergeblade_audio_v1';

export interface AudioSettings {
  muted: boolean;
  volume: number;
}

type SettingsListener = (settings: AudioSettings) => void;
type FanfareDuckListener = (durationSec: number) => void;

const RARITY_CHIME_SEMITONES: Readonly<Record<Rarity, number>> = {
  common: 0,
  uncommon: 2,
  rare: 5,
  epic: 9,
  legendary: 12,
};

// Dark minor pentatonic intervals across consecutive defenseStreak 1 -> 6+
export const DEFENSE_STREAK_PENTATONIC_SEMITONES: readonly number[] = [
  0, // Streak 1: Root
  3, // Streak 2: Minor 3rd
  5, // Streak 3: Perfect 4th
  7, // Streak 4: Perfect 5th
  10, // Streak 5: Minor 7th
  12, // Streak 6+: Octave
] as const;

export function getStreakPitchMultiplier(streak: number): number {
  const safeIdx = Math.max(
    0,
    Math.min(
      DEFENSE_STREAK_PENTATONIC_SEMITONES.length - 1,
      Math.floor(streak) - 1,
    ),
  );
  const semitones = DEFENSE_STREAK_PENTATONIC_SEMITONES[safeIdx] ?? 0;
  return Math.pow(2, semitones / 12);
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.7;
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

function loadAudioSettings(): AudioSettings {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return { muted: false, volume: 0.7 };
  }
  try {
    const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return { muted: false, volume: 0.7 };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: Boolean(parsed.muted),
      volume: typeof parsed.volume === 'number' ? clampVolume(parsed.volume) : 0.7,
    };
  } catch {
    return { muted: false, volume: 0.7 };
  }
}

function saveAudioSettings(settings: AudioSettings): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

type AudioContextCtor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

// Cycling non-repeating offsets in [-1, 1] for organic anti-fatigue micro-variance
const JITTER_OFFSETS = [-0.82, 0.54, -0.31, 0.91, -0.58, 0.24, 0.73, -0.95, 0.12, -0.44] as const;

/**
 * Mastered zero-dependency Web Audio procedural SFX synthesizer routed through
 * a shared `DynamicsCompressorNode` soft limiter with anti-fatigue pitch/filter
 * jitter, pentatonic `defenseStreak` harmonic progression, and headless fallbacks.
 */
class ProceduralSfxEngine {
  private ctx: AudioContext | null = null;
  private masterBusInput: AudioNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings = loadAudioSettings();
  private readonly listeners = new Set<SettingsListener>();
  private readonly duckListeners = new Set<FanfareDuckListener>();
  private jitterCursor = 0;
  private fallbackStreak = 0;

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public isMuted(): boolean {
    return this.settings.muted || this.settings.volume <= 0;
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onFanfareDuck(listener: FanfareDuckListener): () => void {
    this.duckListeners.add(listener);
    return () => {
      this.duckListeners.delete(listener);
    };
  }

  private emitFanfareDuck(durationSec: number = 0.9): void {
    for (const listener of this.duckListeners) {
      listener(durationSec);
    }
  }

  private nextJitter(spread: number = 0.05): number {
    const offset = JITTER_OFFSETS[this.jitterCursor % JITTER_OFFSETS.length];
    this.jitterCursor = (this.jitterCursor + 1) % JITTER_OFFSETS.length;
    return 1 + offset * spread;
  }

  private notify(): void {
    saveAudioSettings(this.settings);
    const snap = this.getSettings();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public setMuted(muted: boolean): AudioSettings {
    this.settings = { ...this.settings, muted: Boolean(muted) };
    this.notify();
    return this.getSettings();
  }

  public toggleMuted(): AudioSettings {
    return this.setMuted(!this.settings.muted);
  }

  public setVolume(volume: number): AudioSettings {
    const nextVol = clampVolume(volume);
    this.settings = {
      muted: nextVol <= 0 ? true : false,
      volume: nextVol <= 0 ? this.settings.volume : nextVol,
    };
    this.notify();
    return this.getSettings();
  }

  public applySettings(next: { volume: number; muted: boolean }): AudioSettings {
    const clampedVol = clampVolume(next.volume);
    const nextMuted = Boolean(next.muted);
    if (this.settings.volume === clampedVol && this.settings.muted === nextMuted) {
      return this.getSettings();
    }
    this.settings = {
      volume: clampedVol,
      muted: nextMuted,
    };
    this.notify();
    return this.getSettings();
  }

  public cycleVolume(): AudioSettings {
    if (this.settings.muted) {
      this.settings = { muted: false, volume: 0.45 };
    } else if (this.settings.volume < 0.6) {
      this.settings = { muted: false, volume: 0.85 };
    } else {
      this.settings = { ...this.settings, muted: true };
    }
    this.notify();
    return this.getSettings();
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  /**
   * Exposes the shared AudioContext so `bgm.ts` routes through the exact same
   * DynamicsCompressorNode limiter without opening a second hardware context.
   */
  public getSharedContext(): AudioContext | null {
    return this.ensureContext();
  }

  public getMasterDestination(ctx: AudioContext): AudioNode {
    if (this.masterBusInput && this.ctx === ctx) {
      return this.masterBusInput;
    }
    return ctx.destination;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;

      // Master DynamicsCompressorNode soft limiter -> master GainNode -> destination
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.setValueAtTime(-14, ctx.currentTime);
        comp.knee.setValueAtTime(12, ctx.currentTime);
        comp.ratio.setValueAtTime(10, ctx.currentTime);
        comp.attack.setValueAtTime(0.003, ctx.currentTime);
        comp.release.setValueAtTime(0.12, ctx.currentTime);

        const outGain = ctx.createGain();
        outGain.gain.setValueAtTime(0.92, ctx.currentTime);

        comp.connect(outGain);
        outGain.connect(ctx.destination);
        this.masterBusInput = comp;
      } else {
        this.masterBusInput = ctx.destination;
      }

      return ctx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) return this.noiseBuffer;
    try {
      const length = Math.floor(ctx.sampleRate * 0.25);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  private withActiveContext(fn: (ctx: AudioContext, now: number, master: number) => void): void {
    if (this.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    try {
      fn(ctx, ctx.currentTime, this.settings.volume);
    } catch {
      // Never allow audio synthesis edge cases to interrupt gameplay
    }
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    startFreq: number,
    endFreq: number,
    type: OscillatorType,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), startTime + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.getMasterDestination(ctx));
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  private playFilteredNoise(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    filterType: BiquadFilterType,
    frequency: number,
    q: number,
    peakGain: number,
  ): void {
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, frequency), startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getMasterDestination(ctx));
    src.start(startTime);
    src.stop(startTime + durationSec + 0.02);
  }

  public playAttack(
    kind: 'basic' | 'special' | 'ultimate',
    crit: boolean,
    punish: boolean,
    weaponArchetype: WeaponVisualArchetype = 'sword',
  ): void {
    this.withActiveContext((ctx, now, master) => {
      const jitter = kind === 'basic' ? this.nextJitter(0.05) : this.nextJitter(0.025);
      const filterJitter = this.nextJitter(0.055);
      const pitchBoost = (crit ? 1.24 : 1) * (punish ? 1.18 : 1) * jitter;

      if (kind === 'ultimate') {
        this.playFilteredNoise(ctx, now, 0.2, 'bandpass', 1100 * pitchBoost * filterJitter, 1.4, 0.24 * master);
        this.playTone(ctx, now, 0.26, 280 * pitchBoost, 110, 'sawtooth', 0.22 * master);
        this.playTone(ctx, now + 0.04, 0.24, 560 * pitchBoost, 840 * pitchBoost, 'triangle', 0.16 * master);
      } else if (kind === 'special') {
        this.playFilteredNoise(ctx, now, 0.14, 'bandpass', 1450 * pitchBoost * filterJitter, 1.8, 0.2 * master);
        this.playTone(ctx, now, 0.17, 360 * pitchBoost, 190, 'sawtooth', 0.16 * master);
      } else if (weaponArchetype === 'dagger') {
        this.playFilteredNoise(ctx, now, 0.06, 'highpass', 2400 * pitchBoost * filterJitter, 1.3, 0.13 * master);
        this.playTone(ctx, now, 0.055, 680 * pitchBoost, 410 * pitchBoost, 'triangle', 0.1 * master);
      } else if (weaponArchetype === 'axe') {
        this.playFilteredNoise(ctx, now, 0.11, 'bandpass', 1150 * pitchBoost * filterJitter, 1.2, 0.16 * master);
        this.playTone(ctx, now, 0.11, 310 * pitchBoost, 145 * pitchBoost, 'sawtooth', 0.12 * master);
      } else if (weaponArchetype === 'warhammer') {
        this.playFilteredNoise(ctx, now, 0.13, 'lowpass', 720 * pitchBoost * filterJitter, 1.0, 0.19 * master);
        this.playTone(ctx, now, 0.15, 175 * pitchBoost, 68, 'sawtooth', 0.18 * master);
        this.playTone(ctx, now + 0.015, 0.12, 420 * pitchBoost, 260, 'triangle', 0.09 * master);
      } else if (weaponArchetype === 'greatsword') {
        this.playFilteredNoise(ctx, now, 0.15, 'bandpass', 920 * pitchBoost * filterJitter, 1.1, 0.2 * master);
        this.playTone(ctx, now, 0.17, 210 * pitchBoost, 84, 'sawtooth', 0.18 * master);
        this.playTone(ctx, now + 0.02, 0.16, 520 * pitchBoost, 340, 'triangle', 0.11 * master);
      } else if (weaponArchetype === 'arcane_staff') {
        this.playTone(ctx, now, 0.14, 240 * pitchBoost, 105, 'triangle', 0.15 * master);
        this.playTone(ctx, now, 0.18, 880 * pitchBoost, 1320 * pitchBoost, 'sine', 0.12 * master);
        this.playFilteredNoise(ctx, now, 0.1, 'highpass', 2100 * pitchBoost * filterJitter, 1.5, 0.11 * master);
      } else {
        this.playFilteredNoise(ctx, now, 0.09, 'highpass', 1600 * pitchBoost * filterJitter, 1.1, 0.14 * master);
        this.playTone(ctx, now, 0.085, 420 * pitchBoost, 220 * pitchBoost, 'triangle', 0.11 * master);
      }
    });
  }

  public playHeavyStagger(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.11, 135 * j, 62, 'sine', 0.14 * master);
    });
  }

  public playBlock(perfect: boolean, defenseStreak: number = 1): void {
    this.withActiveContext((ctx, now, master) => {
      if (perfect) {
        // Dark pentatonic pitch ladder across consecutive defense streaks (1 -> 6+)
        const mult = getStreakPitchMultiplier(defenseStreak);
        const root = 587.33 * mult; // D5 pentatonic ladder (587 -> 1174 Hz, leaves 1500+ Hz dodge warning clear)
        this.playTone(ctx, now, 0.32, root, root, 'sine', 0.19 * master);
        this.playTone(ctx, now, 0.26, root * 1.5, root * 1.498, 'triangle', 0.15 * master);
        this.playTone(ctx, now + 0.02, 0.34, root * 2.0, root * 1.996, 'sine', 0.09 * master);
      } else {
        const j = this.nextJitter(0.045);
        this.playTone(ctx, now, 0.13, 185 * j, 82, 'triangle', 0.2 * master);
        this.playFilteredNoise(ctx, now, 0.08, 'lowpass', 720 * j, 1.2, 0.12 * master);
      }
    });
  }

  public playDodge(perfect: boolean, defenseStreak: number = 1): void {
    this.withActiveContext((ctx, now, master) => {
      const mult = perfect ? getStreakPitchMultiplier(defenseStreak) : this.nextJitter(0.04);
      this.playFilteredNoise(
        ctx,
        now,
        0.13,
        'highpass',
        (perfect ? 2350 : 1850) * this.nextJitter(0.04),
        1.4,
        0.17 * master,
      );
      this.playTone(
        ctx,
        now,
        0.13,
        (perfect ? 440 : 360) * mult,
        (perfect ? 880 : 640) * mult,
        'sine',
        0.14 * master,
      );
    });
  }

  public playGuardCrush(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playFilteredNoise(ctx, now, 0.24, 'bandpass', 640, 0.9, 0.28 * master);
      this.playTone(ctx, now, 0.28, 170, 52, 'sawtooth', 0.24 * master);
      this.playTone(ctx, now + 0.03, 0.18, 920, 260, 'square', 0.1 * master);
    });
  }

  public playPlayerHit(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.15, 145 * j, 62, 'sawtooth', 0.18 * master);
      this.playFilteredNoise(ctx, now, 0.1, 'lowpass', 480 * j, 1.0, 0.14 * master);
    });
  }

  public playTelegraph(defenseType: 'block_only' | 'dodge_only'): void {
    this.withActiveContext((ctx, now, master) => {
      if (defenseType === 'block_only') {
        // Warm resonant low-mid metallic shield-brace draw
        this.playTone(ctx, now, 0.13, 196, 262, 'triangle', 0.1 * master);
        this.playFilteredNoise(ctx, now, 0.09, 'bandpass', 460, 2.2, 0.07 * master);
      } else {
        // High crystalline crimson double-ping warning for dodge_only unblockables
        this.playTone(ctx, now, 0.1, 1244.5, 1568, 'sine', 0.125 * master);
        this.playTone(ctx, now + 0.048, 0.11, 1568, 1975.5, 'sine', 0.115 * master);
      }
    });
  }

  public playArmorCracked(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playFilteredNoise(ctx, now, 0.15, 'highpass', 1800, 1.5, 0.2 * master);
      this.playTone(ctx, now, 0.2, 680, 340, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.03, 0.22, 1140, 1420, 'sine', 0.14 * master);
    });
  }

  public playComboDefended(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.22, 880, 880, 'sine', 0.17 * master);
      this.playTone(ctx, now + 0.06, 0.28, 1318.5, 1318.5, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.11, 0.32, 1760, 1760, 'sine', 0.14 * master);
    });
  }

  public playCounterReflected(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.18, 620, 210, 'sawtooth', 0.22 * master);
      this.playTone(ctx, now + 0.02, 0.2, 940, 480, 'square', 0.12 * master);
      this.playFilteredNoise(ctx, now, 0.12, 'bandpass', 1350, 1.6, 0.18 * master);
    });
  }

  public playEnemyDefeated(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.16, 150 * j, 55, 'sine', 0.22 * master);
      this.playFilteredNoise(ctx, now, 0.11, 'lowpass', 620 * j, 1.1, 0.13 * master);
    });
  }

  public playWaveOutro(): void {
    this.emitFanfareDuck(0.85);
    this.withActiveContext((ctx, now, master) => {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((freq, idx) => {
        this.playTone(ctx, now + idx * 0.07, 0.28, freq, freq, 'triangle', 0.13 * master);
      });
    });
  }

  public playBossEnraged(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.52, 92, 68, 'sawtooth', 0.22 * master);
      this.playTone(ctx, now + 0.04, 0.48, 138, 102, 'triangle', 0.18 * master);
      this.playFilteredNoise(ctx, now, 0.35, 'lowpass', 360, 0.8, 0.16 * master);
    });
  }

  public playRunVictory(): void {
    this.emitFanfareDuck(1.1);
    this.withActiveContext((ctx, now, master) => {
      const fanfare = [523.25, 659.25, 783.99, 1046.5];
      fanfare.forEach((freq, idx) => {
        this.playTone(ctx, now + idx * 0.085, 0.38, freq, freq, 'triangle', 0.16 * master);
      });
    });
  }

  public playDefeatStinger(): void {
    this.emitFanfareDuck(0.95);
    this.withActiveContext((ctx, now, master) => {
      const notes = [293.66, 261.63, 220.0, 146.83];
      notes.forEach((freq, idx) => {
        this.playTone(ctx, now + idx * 0.09, 0.34, freq, freq * 0.98, 'triangle', 0.15 * master);
      });
    });
  }

  public playHoverTick(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.055);
      this.playTone(ctx, now, 0.028, 620 * j, 740 * j, 'sine', 0.045 * master);
    });
  }

  public playGridSnap(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.055);
      this.playTone(ctx, now, 0.055, 320 * j, 480 * j, 'triangle', 0.11 * master);
    });
  }

  public playSocketSettle(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.05);
      this.playTone(ctx, now, 0.075, 165 * j, 78, 'sine', 0.14 * master);
      this.playTone(ctx, now + 0.012, 0.045, 520 * j, 680 * j, 'triangle', 0.08 * master);
    });
  }

  public playInvalidDrop(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.08, 138 * j, 86, 'triangle', 0.13 * master);
      this.playTone(ctx, now + 0.05, 0.07, 112 * j, 72, 'sine', 0.11 * master);
    });
  }

  public playAnvilStrike(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.045);
      this.playFilteredNoise(ctx, now, 0.09, 'bandpass', 1750 * j, 2.0, 0.16 * master);
      this.playTone(ctx, now, 0.18, 740 * j, 732 * j, 'triangle', 0.15 * master);
      this.playTone(ctx, now + 0.01, 0.24, 1480 * j, 1468 * j, 'sine', 0.11 * master);
    });
  }

  public playMergeChime(rarity: Rarity): void {
    if (rarity === 'epic' || rarity === 'legendary') {
      this.emitFanfareDuck(0.8);
    }
    this.withActiveContext((ctx, now, master) => {
      const semitones = RARITY_CHIME_SEMITONES[rarity] ?? 0;
      const root = 440 * Math.pow(2, semitones / 12);
      this.playTone(ctx, now, 0.22, root, root, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.055, 0.28, root * 1.25, root * 1.25, 'sine', 0.15 * master);
      this.playTone(ctx, now + 0.11, 0.34, root * 1.5, root * 1.5, 'sine', 0.16 * master);
      if (rarity === 'epic' || rarity === 'legendary') {
        this.playTone(ctx, now + 0.165, 0.42, root * 2.0, root * 2.0, 'triangle', 0.15 * master);
      }
    });
  }

  public playChestRattle(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.42, 220, 680, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.08, 0.06, 520, 640, 'triangle', 0.08 * master);
      this.playTone(ctx, now + 0.2, 0.06, 640, 780, 'triangle', 0.09 * master);
      this.playTone(ctx, now + 0.32, 0.06, 780, 960, 'triangle', 0.11 * master);
    });
  }

  public playChestBurst(highestRarity: Rarity = 'common'): void {
    this.emitFanfareDuck(0.9);
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.12, 340, 720, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.06, 0.24, 659.25, 659.25, 'sine', 0.15 * master);
      this.playTone(ctx, now + 0.12, 0.32, 987.77, 987.77, 'sine', 0.15 * master);
      if (
        highestRarity === 'rare' ||
        highestRarity === 'epic' ||
        highestRarity === 'legendary'
      ) {
        const chordBoost =
          highestRarity === 'legendary' ? 1.25 : highestRarity === 'epic' ? 1.12 : 1.0;
        this.playTone(
          ctx,
          now + 0.17,
          0.4,
          1318.5 * chordBoost,
          1318.5 * chordBoost,
          'triangle',
          0.14 * master,
        );
        this.playTone(
          ctx,
          now + 0.22,
          0.46,
          1567.98 * chordBoost,
          1567.98 * chordBoost,
          'sine',
          0.12 * master,
        );
      }
    });
  }

  public playCompanionRattle(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.44, 310, 860, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.1, 0.12, 587.33, 783.99, 'triangle', 0.09 * master);
      this.playTone(ctx, now + 0.24, 0.14, 783.99, 1046.5, 'sine', 0.1 * master);
    });
  }

  public playCompanionFusion(): void {
    this.emitFanfareDuck(0.95);
    this.withActiveContext((ctx, now, master) => {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, idx) => {
        this.playTone(
          ctx,
          now + idx * 0.065,
          0.36,
          freq,
          freq * 1.01,
          idx % 2 === 0 ? 'triangle' : 'sine',
          0.15 * master,
        );
      });
    });
  }

  public playSalvageClink(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.055);
      this.playTone(ctx, now, 0.09, 1180 * j, 1480 * j, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.045, 0.11, 1620 * j, 1920 * j, 'triangle', 0.1 * master);
    });
  }

  public playChestPop(): void {
    this.emitFanfareDuck(0.8);
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.1, 340, 620, 'triangle', 0.14 * master);
      this.playTone(ctx, now + 0.07, 0.22, 659.25, 659.25, 'sine', 0.13 * master);
      this.playTone(ctx, now + 0.13, 0.28, 987.77, 987.77, 'sine', 0.14 * master);
    });
  }

  public playCombatEvents(events: readonly CombatEvent[], explicitDefenseStreak?: number): void {
    for (const event of events) {
      switch (event.type) {
        case 'player_attack':
          if (event.hit) {
            this.playAttack(event.kind, event.crit, Boolean(event.isPunish), event.weaponArchetype);
          }
          break;
        case 'enemy_damaged':
          if (event.staggerAddedSec && event.staggerAddedSec >= 0.08) {
            this.playHeavyStagger();
          }
          break;
        case 'player_blocked': {
          this.fallbackStreak += 1;
          const streak = explicitDefenseStreak ?? this.fallbackStreak;
          this.playBlock(event.perfect, streak);
          break;
        }
        case 'player_dodged': {
          this.fallbackStreak += 1;
          const streak = explicitDefenseStreak ?? this.fallbackStreak;
          this.playDodge(event.perfect, streak);
          break;
        }
        case 'guard_crushed':
          this.fallbackStreak = 0;
          this.playGuardCrush();
          break;
        case 'combo_defended':
          this.playComboDefended();
          break;
        case 'counter_reflected':
          this.fallbackStreak = 0;
          this.playCounterReflected();
          break;
        case 'counter_shattered':
          this.playArmorCracked();
          break;
        case 'player_hit':
          this.fallbackStreak = 0;
          this.playPlayerHit();
          break;
        case 'player_defeated':
          this.fallbackStreak = 0;
          this.playDefeatStinger();
          break;
        case 'enemy_telegraph_start':
          this.playTelegraph(event.defenseType);
          break;
        case 'armor_cracked':
          this.playArmorCracked();
          break;
        case 'enemy_defeated':
          this.playEnemyDefeated();
          break;
        case 'wave_outro_start':
          this.playWaveOutro();
          break;
        case 'boss_enraged':
          this.playBossEnraged();
          break;
        case 'run_victory':
          this.playRunVictory();
          break;
        default:
          break;
      }
    }
  }
}

export const sfx = new ProceduralSfxEngine();
