import type {
  CombatEvent,
  ItemCategory,
  Rarity,
  RoadChoiceKind,
  WeaponVisualArchetype,
} from '../engine';

export type UiSlabClickVariant = 'primary' | 'secondary' | 'tab' | 'close';

function normalizeItemCategory(category?: ItemCategory | string): ItemCategory {
  if (category === 'armor' || category === 'relic') return category;
  return 'weapon';
}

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

export const MAX_CONCURRENT_SFX_VOICES = 12;

type NoiseFlavor = 'white' | 'pink';
type VoicePriority = 0 | 1 | 2 | 3;

interface TrackedSfxVoice {
  priority: VoicePriority;
  stopAndCleanup: () => void;
}

// Cycling non-repeating offsets in [-1, 1] for organic anti-fatigue micro-variance
const JITTER_OFFSETS = [-0.82, 0.54, -0.31, 0.91, -0.58, 0.24, 0.73, -0.95, 0.12, -0.44] as const;

/**
 * Mastered zero-dependency Web Audio procedural SFX synthesizer routed through
 * a shared `DynamicsCompressorNode` soft limiter with pooled white/pink noise
 * buffers, a strict 12-voice concurrency cap with explicit `onended` node
 * disconnection, anti-fatigue pitch/filter jitter, and pentatonic `defenseStreak` progression.
 */
export class ProceduralSfxEngine {
  private ctx: AudioContext | null = null;
  private masterBusInput: AudioNode | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private readonly activeVoices: TrackedSfxVoice[] = [];
  private settings: AudioSettings = loadAudioSettings();
  private readonly listeners = new Set<SettingsListener>();
  private readonly duckListeners = new Set<FanfareDuckListener>();
  private jitterCursor = 0;
  private fallbackStreak = 0;
  private lastTrackedStreak = 0;
  private pendingSignatureStrike = false;
  private pendingGuardOutcome = false;
  private lastGuardRaiseMs = 0;
  private lastRotateAudioSec = -1;
  private lastCompanionCastAudioSec = -1;
  private readonly companionLevels = new Map<string, number>();

  public setCompanionLevel(instanceId: string, level: number): void {
    if (!instanceId) return;
    this.companionLevels.set(instanceId, Math.max(1, Math.min(3, Math.floor(level))));
  }

  public getActiveVoiceCount(): number {
    return this.activeVoices.length;
  }

  public getMaxConcurrentVoices(): number {
    return MAX_CONCURRENT_SFX_VOICES;
  }

  public hasCachedNoiseBuffers(): { white: boolean; pink: boolean } {
    return {
      white: this.whiteNoiseBuffer !== null,
      pink: this.pinkNoiseBuffer !== null,
    };
  }

  /**
   * Test-only injector for deterministic verification of noise-buffer reuse
   * and strict 12-voice eviction against a mock AudioContext.
   */
  public bindContextForTest(mockCtx: AudioContext | null): void {
    this.clearAllVoices();
    this.ctx = mockCtx;
    this.masterBusInput = mockCtx ? mockCtx.destination : null;
    this.whiteNoiseBuffer = null;
    this.pinkNoiseBuffer = null;
    this.lastRotateAudioSec = -1;
    this.lastCompanionCastAudioSec = -1;
    if (mockCtx) {
      this.initNoiseBuffers(mockCtx);
    }
  }

  private clearAllVoices(): void {
    while (this.activeVoices.length > 0) {
      const voice = this.activeVoices.pop();
      voice?.stopAndCleanup();
    }
  }

  private reserveVoiceSlot(priority: VoicePriority): boolean {
    if (this.activeVoices.length < MAX_CONCURRENT_SFX_VOICES) {
      return true;
    }
    // Lowest-priority ambient casts (priority 0) yield gracefully whenever pool is busy
    if (priority === 0) {
      return false;
    }
    // Evict oldest lowest-priority voice (<= incoming priority)
    let evictIdx = -1;
    let lowestPrio: VoicePriority = priority;
    for (let i = 0; i < this.activeVoices.length; i++) {
      const v = this.activeVoices[i];
      if (v.priority <= lowestPrio) {
        if (evictIdx === -1 || v.priority < this.activeVoices[evictIdx].priority) {
          evictIdx = i;
          lowestPrio = v.priority;
        }
      }
    }
    if (evictIdx === -1) {
      return false;
    }
    const [evicted] = this.activeVoices.splice(evictIdx, 1);
    evicted.stopAndCleanup();
    return true;
  }

  private registerVoice(
    priority: VoicePriority,
    sourceNode: OscillatorNode | AudioBufferSourceNode,
    nodesToDisconnect: AudioNode[],
  ): void {
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      const idx = this.activeVoices.indexOf(entry);
      if (idx >= 0) {
        this.activeVoices.splice(idx, 1);
      }
      for (let i = 0; i < nodesToDisconnect.length; i++) {
        try {
          nodesToDisconnect[i].disconnect();
        } catch {
          // Ignore already-disconnected nodes
        }
      }
    };

    const entry: TrackedSfxVoice = {
      priority,
      stopAndCleanup: () => {
        try {
          sourceNode.stop();
        } catch {
          // Ignore if already stopped
        }
        cleanup();
      },
    };

    sourceNode.onended = cleanup;
    this.activeVoices.push(entry);
  }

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

      // Pre-generate shared reusable white & pink noise buffers once on AudioContext init
      this.initNoiseBuffers(ctx);

      return ctx;
    } catch {
      return null;
    }
  }

  private initNoiseBuffers(ctx: AudioContext): void {
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.35));
      if (!this.whiteNoiseBuffer) {
        const white = ctx.createBuffer(1, length, ctx.sampleRate);
        const wData = white.getChannelData(0);
        for (let i = 0; i < length; i++) {
          wData[i] = Math.random() * 2 - 1;
        }
        this.whiteNoiseBuffer = white;
      }
      if (!this.pinkNoiseBuffer) {
        const pink = ctx.createBuffer(1, length, ctx.sampleRate);
        const pData = pink.getChannelData(0);
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          pData[i] = Math.max(
            -1,
            Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11),
          );
          b6 = white * 0.115926;
        }
        this.pinkNoiseBuffer = pink;
      }
    } catch {
      // Safe fallback in partial Web Audio mocks
    }
  }

  private getNoiseBuffer(ctx: AudioContext, flavor: NoiseFlavor = 'white'): AudioBuffer | null {
    if (!this.whiteNoiseBuffer || !this.pinkNoiseBuffer) {
      this.initNoiseBuffers(ctx);
    }
    return flavor === 'pink' ? this.pinkNoiseBuffer : this.whiteNoiseBuffer;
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
    priority: VoicePriority = 2,
  ): void {
    if (!this.reserveVoiceSlot(priority)) return;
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
    this.registerVoice(priority, osc, [osc, gain]);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  private playFilteredTone(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    startFreq: number,
    endFreq: number,
    type: OscillatorType,
    filterType: BiquadFilterType,
    filterFreq: number,
    q: number,
    peakGain: number,
    priority: VoicePriority = 2,
  ): void {
    if (!this.reserveVoiceSlot(priority)) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), startTime + durationSec);
    }

    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, filterFreq), startTime);
    filter.Q.setValueAtTime(q, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.getMasterDestination(ctx));
    this.registerVoice(priority, osc, [osc, filter, gain]);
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
    flavor: NoiseFlavor = 'white',
    priority: VoicePriority = 2,
    endFrequency?: number,
  ): void {
    const buffer = this.getNoiseBuffer(ctx, flavor);
    if (!buffer) return;
    if (!this.reserveVoiceSlot(priority)) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    const safeStart = Math.max(40, frequency);
    filter.frequency.setValueAtTime(safeStart, startTime);
    if (endFrequency !== undefined && endFrequency !== frequency) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFrequency),
        startTime + durationSec,
      );
    }
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getMasterDestination(ctx));
    this.registerVoice(priority, src, [src, filter, gain]);
    src.start(startTime);
    src.stop(startTime + durationSec + 0.02);
  }

  public playAttack(
    kind: 'basic' | 'special' | 'ultimate',
    crit: boolean,
    punish: boolean,
    weaponArchetype: WeaponVisualArchetype = 'sword',
    defenseStreak: number = 0,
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
        this.playFilteredNoise(ctx, now, 0.06, 'highpass', 2400 * pitchBoost * filterJitter, 1.3, 0.13 * master, 'white', 1);
        this.playTone(ctx, now, 0.055, 680 * pitchBoost, 410 * pitchBoost, 'triangle', 0.1 * master, 1);
      } else if (weaponArchetype === 'axe') {
        this.playFilteredNoise(ctx, now, 0.11, 'bandpass', 1150 * pitchBoost * filterJitter, 1.2, 0.16 * master, 'white', 1);
        this.playTone(ctx, now, 0.11, 310 * pitchBoost, 145 * pitchBoost, 'sawtooth', 0.12 * master, 1);
      } else if (weaponArchetype === 'warhammer') {
        this.playFilteredNoise(ctx, now, 0.13, 'lowpass', 720 * pitchBoost * filterJitter, 1.0, 0.19 * master, 'pink', 1);
        this.playTone(ctx, now, 0.15, 175 * pitchBoost, 68, 'sawtooth', 0.18 * master, 1);
        this.playTone(ctx, now + 0.015, 0.12, 420 * pitchBoost, 260, 'triangle', 0.09 * master, 1);
      } else if (weaponArchetype === 'greatsword') {
        this.playFilteredNoise(ctx, now, 0.15, 'bandpass', 920 * pitchBoost * filterJitter, 1.1, 0.2 * master, 'pink', 1);
        this.playTone(ctx, now, 0.17, 210 * pitchBoost, 84, 'sawtooth', 0.18 * master, 1);
        this.playTone(ctx, now + 0.02, 0.16, 520 * pitchBoost, 340, 'triangle', 0.11 * master, 1);
      } else if (weaponArchetype === 'arcane_staff') {
        this.playTone(ctx, now, 0.14, 240 * pitchBoost, 105, 'triangle', 0.15 * master, 1);
        this.playTone(ctx, now, 0.18, 880 * pitchBoost, 1320 * pitchBoost, 'sine', 0.12 * master, 1);
        this.playFilteredNoise(ctx, now, 0.1, 'highpass', 2100 * pitchBoost * filterJitter, 1.5, 0.11 * master, 'white', 1);
      } else {
        this.playFilteredNoise(ctx, now, 0.09, 'highpass', 1600 * pitchBoost * filterJitter, 1.1, 0.14 * master, 'white', 1);
        this.playTone(ctx, now, 0.085, 420 * pitchBoost, 220 * pitchBoost, 'triangle', 0.11 * master, 1);
      }

      // Empowered streak counter bite: subtle bright metallic harmonic glint on Crit/Punish at 3x+ streak
      if (defenseStreak >= 3 && (crit || punish)) {
        const glintPitch = defenseStreak >= 5 ? 1.12 : 1.0;
        this.playTone(
          ctx,
          now + 0.01,
          0.075,
          1318.51 * glintPitch,
          1760 * glintPitch,
          'sine',
          (defenseStreak >= 5 ? 0.095 : 0.075) * master,
          1,
        );
      }
    });
  }

  /**
   * Harmonic threshold accent played once when entering `3x STREAK` (`tier = 1`)
   * or `5x+ UNTOUCHABLE` (`tier = 2`), tucked cleanly behind the parry clash.
   */
  public playStreakMilestone(tier: 1 | 2): void {
    this.withActiveContext((ctx, now, master) => {
      if (tier === 1) {
        // Crisp rising golden 2-note fifth shimmer (~160ms)
        this.playTone(ctx, now + 0.035, 0.11, 783.99, 783.99, 'sine', 0.085 * master, 2);
        this.playTone(ctx, now + 0.075, 0.12, 1174.66, 1174.66, 'triangle', 0.09 * master, 2);
      } else {
        // Radiant dark-fantasy 3-note octave-fifth chord swell (~240ms)
        this.playTone(ctx, now + 0.03, 0.21, 587.33, 587.33, 'triangle', 0.095 * master, 3);
        this.playTone(ctx, now + 0.06, 0.2, 880.0, 880.0, 'sine', 0.1 * master, 3);
        this.playTone(ctx, now + 0.09, 0.19, 1174.66, 1179.0, 'sine', 0.105 * master, 3);
      }
    });
  }

  /**
   * Restrained descending muted steel/obsidian dampener (~140ms) triggered strictly
   * when dropping from a `>= 3` Defense Streak back to `0`.
   */
  public playStreakBreak(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.03);
      this.playFilteredNoise(ctx, now, 0.12, 'lowpass', 620 * j, 1.1, 0.085 * master, 'pink', 2);
      this.playTone(ctx, now, 0.14, 280 * j, 130 * j, 'triangle', 0.095 * master, 2);
    });
  }

  /**
   * Vanguard Ultimate (*Bastion Knockdown*): deep sub-bass anvil-earth impact +
   * obsidian poise-shatter crack + ringing stun bell overtone, with -8 dB BGM ducking.
   */
  public playUltimateVanguard(): void {
    this.emitFanfareDuck(0.66);
    this.withActiveContext((ctx, now, master) => {
      // Sub-bass anvil-earth impact
      this.playTone(ctx, now, 0.32, 96, 38, 'sine', 0.24 * master, 3);
      this.playTone(ctx, now, 0.24, 164, 58, 'sawtooth', 0.2 * master, 3);
      // Obsidian poise-shatter crack
      this.playFilteredNoise(ctx, now, 0.16, 'bandpass', 780, 1.3, 0.22 * master, 'pink', 3);
      // Ringing stun bell overtone
      this.playTone(ctx, now + 0.045, 0.34, 880, 876, 'sine', 0.12 * master, 3);
      this.playTone(ctx, now + 0.075, 0.3, 1318.51, 1314, 'triangle', 0.095 * master, 2);
    });
  }

  /**
   * Skirmisher Ultimate (*Shadow Flurry*) cast opener: tight shadowy veil whoosh
   * with -8 dB BGM ducking before the 5 rapid blade slashes slice through.
   */
  public playUltimateSkirmisherCast(): void {
    this.emitFanfareDuck(0.64);
    this.withActiveContext((ctx, now, master) => {
      this.playFilteredNoise(ctx, now, 0.18, 'bandpass', 920, 1.5, 0.18 * master, 'pink', 3);
      this.playTone(ctx, now, 0.16, 220, 130.81, 'triangle', 0.15 * master, 3);
    });
  }

  /**
   * Per-hit Skirmisher Shadow Flurry slash & bleed-nick transient (`hitIndex = 0..4`),
   * climbing smoothly in pitch up to the 5th horizontal finisher.
   */
  public playFlurrySlash(hitIndex: number = 0): void {
    this.withActiveContext((ctx, now, master) => {
      const clampedIdx = Math.max(0, Math.min(4, Math.floor(hitIndex)));
      const isFinisher = clampedIdx >= 4;
      const pitch = 1 + clampedIdx * 0.095;
      const prio: 1 | 2 | 3 = isFinisher ? 3 : 2;

      this.playFilteredNoise(
        ctx,
        now,
        isFinisher ? 0.09 : 0.055,
        'highpass',
        2550 * pitch,
        1.6,
        (isFinisher ? 0.18 : 0.13) * master,
        'white',
        prio,
      );
      this.playTone(
        ctx,
        now,
        isFinisher ? 0.11 : 0.062,
        740 * pitch,
        (isFinisher ? 360 : 460) * pitch,
        isFinisher ? 'sawtooth' : 'triangle',
        (isFinisher ? 0.16 : 0.115) * master,
        prio,
      );
    });
  }

  /**
   * Runesmith Ultimate (*Gilded Lightning Strike*): crisp high-voltage rune-lock chime ->
   * sharp bandpass thunderclap crackle + resonant electric hum tail, with -8 dB BGM ducking.
   */
  public playUltimateRunesmith(): void {
    this.emitFanfareDuck(0.68);
    this.withActiveContext((ctx, now, master) => {
      // High-voltage rune-lock chime
      this.playTone(ctx, now, 0.09, 1174.66, 1760, 'sine', 0.14 * master, 3);
      // Thunderclap crackle + low thunder boom
      this.playFilteredNoise(ctx, now + 0.035, 0.22, 'bandpass', 1420, 1.4, 0.23 * master, 'white', 3);
      this.playFilteredNoise(ctx, now + 0.04, 0.26, 'lowpass', 380, 1.0, 0.2 * master, 'pink', 3);
      // Resonant electric hum tail
      this.playTone(ctx, now + 0.04, 0.3, 146.83, 73.42, 'sawtooth', 0.18 * master, 3);
    });
  }

  /**
   * Archetype-tuned empowered Weapon Special strike across all 6 weapon families.
   */
  public playWeaponSpecial(weaponIdOrArchetype: string = 'sword'): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.03);
      const arch: WeaponVisualArchetype =
        weaponIdOrArchetype === 'rogue_dagger' || weaponIdOrArchetype === 'dagger'
          ? 'dagger'
          : weaponIdOrArchetype === 'woodcutter_axe' ||
              weaponIdOrArchetype === 'war_cleaver' ||
              weaponIdOrArchetype === 'axe'
            ? 'axe'
            : weaponIdOrArchetype === 'iron_warhammer' || weaponIdOrArchetype === 'warhammer'
              ? 'warhammer'
              : weaponIdOrArchetype === 'obsidian_greatsword' ||
                  weaponIdOrArchetype === 'greatsword'
                ? 'greatsword'
                : weaponIdOrArchetype === 'arcane_staff'
                  ? 'arcane_staff'
                  : 'sword';

      switch (arch) {
        case 'dagger':
          // Rapid twin high-metallic cross-rend
          this.playFilteredNoise(ctx, now, 0.075, 'highpass', 2600 * j, 1.5, 0.16 * master, 'white', 2);
          this.playTone(ctx, now, 0.08, 820 * j, 520 * j, 'triangle', 0.13 * master, 2);
          this.playTone(ctx, now + 0.045, 0.09, 980 * j, 620 * j, 'triangle', 0.14 * master, 2);
          break;
        case 'axe':
          // Heavy biting rend crunch
          this.playFilteredNoise(ctx, now, 0.15, 'bandpass', 980 * j, 1.3, 0.21 * master, 'pink', 2);
          this.playTone(ctx, now, 0.17, 290 * j, 118, 'sawtooth', 0.19 * master, 2);
          break;
        case 'warhammer':
          // Seismic anvil ground slam
          this.playFilteredNoise(ctx, now, 0.18, 'lowpass', 540 * j, 1.0, 0.23 * master, 'pink', 2);
          this.playTone(ctx, now, 0.21, 150 * j, 48, 'sine', 0.22 * master, 2);
          this.playTone(ctx, now + 0.02, 0.16, 520 * j, 310, 'triangle', 0.12 * master, 2);
          break;
        case 'greatsword':
          // Massive molten broad-cleave roar
          this.playFilteredNoise(ctx, now, 0.19, 'bandpass', 820 * j, 1.1, 0.23 * master, 'pink', 2);
          this.playTone(ctx, now, 0.22, 220 * j, 72, 'sawtooth', 0.21 * master, 2);
          this.playTone(ctx, now + 0.025, 0.18, 660 * j, 440, 'triangle', 0.13 * master, 2);
          break;
        case 'arcane_staff':
          // Tri-harmonic converging rune snap
          this.playTone(ctx, now, 0.18, 523.25 * j, 783.99 * j, 'triangle', 0.14 * master, 2);
          this.playTone(ctx, now + 0.03, 0.19, 783.99 * j, 1174.66 * j, 'sine', 0.14 * master, 2);
          this.playFilteredNoise(ctx, now + 0.04, 0.12, 'highpass', 2200 * j, 1.6, 0.13 * master, 'white', 2);
          break;
        case 'sword':
        default:
          // Empowered steel-gold crescent wave
          this.playFilteredNoise(ctx, now, 0.14, 'bandpass', 1550 * j, 1.6, 0.19 * master, 'white', 2);
          this.playTone(ctx, now, 0.16, 440 * j, 220, 'sawtooth', 0.16 * master, 2);
          this.playTone(ctx, now + 0.02, 0.15, 880 * j, 1046.5 * j, 'sine', 0.11 * master, 2);
          break;
      }
    });
  }

  public playHeavyStagger(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.11, 135 * j, 62, 'sine', 0.14 * master);
    });
  }

  /**
   * Short, tight metallic-and-leather draw flick (~55ms, low volume, priority 1)
   * when raising defensive guard so rapid combo taps stay crisp and non-fatiguing.
   */
  public playGuardRaise(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playFilteredNoise(
        ctx,
        now,
        0.042,
        'bandpass',
        1850 * j,
        2.2,
        0.075 * master,
        'white',
        1,
      );
      this.playTone(ctx, now, 0.055, 390 * j, 640 * j, 'triangle', 0.068 * master, 1);
    });
  }

  public playBlock(
    perfect: boolean,
    defenseStreak: number = 1,
    heavyImpact: boolean = false,
  ): void {
    this.withActiveContext((ctx, now, master) => {
      if (perfect) {
        const mult = getStreakPitchMultiplier(defenseStreak);
        const root = 587.33 * mult;
        // Crisp steel-on-steel clash transient + resonant parry ring + shimmering gold overtone
        this.playFilteredNoise(
          ctx,
          now,
          0.045,
          'highpass',
          2650 * this.nextJitter(0.03),
          1.6,
          0.11 * master,
          'white',
          3,
        );
        this.playTone(ctx, now, 0.32, root, root, 'sine', 0.19 * master, 3);
        this.playTone(ctx, now, 0.26, root * 1.5, root * 1.498, 'triangle', 0.15 * master, 3);
        this.playTone(ctx, now + 0.02, 0.34, root * 2.0, root * 1.996, 'sine', 0.1 * master, 3);
      } else {
        // Distinctly heavier, duller iron-plate brace thud (deeper strain on heavyImpact)
        const j = this.nextJitter(0.045);
        const bodyFreq = heavyImpact ? 132 * j : 158 * j;
        const filterCutoff = heavyImpact ? 340 * j : 440 * j;
        this.playTone(ctx, now, 0.135, bodyFreq, 64, 'triangle', (heavyImpact ? 0.24 : 0.21) * master, 2);
        this.playFilteredNoise(
          ctx,
          now,
          0.095,
          'lowpass',
          filterCutoff,
          1.1,
          (heavyImpact ? 0.21 : 0.16) * master,
          'pink',
          2,
        );
        this.playTone(
          ctx,
          now + 0.008,
          0.055,
          (heavyImpact ? 255 : 310) * j,
          185 * j,
          'triangle',
          0.075 * master,
          2,
        );
      }
    });
  }

  public playDodge(perfect: boolean, defenseStreak: number = 1): void {
    this.withActiveContext((ctx, now, master) => {
      const mult = perfect ? getStreakPitchMultiplier(defenseStreak) : this.nextJitter(0.04);
      const prio: 1 | 2 | 3 = perfect ? 3 : 2;
      this.playFilteredNoise(
        ctx,
        now,
        0.13,
        'highpass',
        (perfect ? 2350 : 1850) * this.nextJitter(0.04),
        1.4,
        0.17 * master,
        'white',
        prio,
      );
      this.playTone(
        ctx,
        now,
        0.13,
        (perfect ? 440 : 360) * mult,
        (perfect ? 880 : 640) * mult,
        'sine',
        0.14 * master,
        prio,
      );
    });
  }

  /**
   * Crisp brittle obsidian fracture transient layered over heavy impact when an
   * expired/whiffed or crushed guard shatters.
   */
  public playGuardShatter(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.03);
      // Brittle obsidian fracture crack
      this.playFilteredNoise(ctx, now, 0.09, 'highpass', 2150 * j, 1.8, 0.17 * master, 'white', 3);
      this.playTone(ctx, now, 0.095, 1180 * j, 340 * j, 'triangle', 0.13 * master, 3);
      // Heavy body shatter thud
      this.playFilteredNoise(ctx, now, 0.2, 'lowpass', 520 * j, 0.9, 0.25 * master, 'pink', 3);
      this.playTone(ctx, now, 0.25, 165 * j, 52, 'sawtooth', 0.23 * master, 3);
    });
  }

  public playGuardCrush(): void {
    this.playGuardShatter();
  }

  public playPlayerHit(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.15, 145 * j, 62, 'sawtooth', 0.18 * master, 2);
      this.playFilteredNoise(ctx, now, 0.1, 'lowpass', 480 * j, 1.0, 0.14 * master, 'pink', 2);
    });
  }

  /**
   * Grounded metallic/obsidian wind-up draw on telegraph start
   * (deeper resonant iron/brass swell on `heavyImpact` threats).
   */
  public playTelegraph(heavyImpact: boolean = false): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.03);
      if (!heavyImpact) {
        this.playTone(ctx, now, 0.13, 210 * j, 305 * j, 'triangle', 0.095 * master, 3);
        this.playFilteredNoise(ctx, now, 0.085, 'bandpass', 640 * j, 2.4, 0.065 * master, 'pink', 3);
      } else {
        this.playTone(ctx, now, 0.16, 155 * j, 232 * j, 'sawtooth', 0.11 * master, 3);
        this.playTone(ctx, now + 0.035, 0.13, 310 * j, 420 * j, 'triangle', 0.09 * master, 3);
        this.playFilteredNoise(ctx, now, 0.11, 'bandpass', 480 * j, 1.8, 0.075 * master, 'pink', 2);
      }
    });
  }

  /**
   * Crisp subtle tension catch click when an enemy pauses mid-telegraph for a feint.
   */
  public playFeintClick(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      this.playTone(ctx, now, 0.055, 880 * j, 540 * j, 'triangle', 0.09 * master, 3);
      this.playFilteredNoise(ctx, now, 0.038, 'bandpass', 1480 * j, 3.0, 0.065 * master, 'white', 2);
    });
  }

  /**
   * Clean, musical high shining-gold glint chime timed right as the `0.28s` Perfect Defend
   * sweet-spot window snaps open (routed gently through master DynamicsCompressorNode).
   */
  public playSweetSpotGlint(heavyImpact: boolean = false): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.02);
      const root = (heavyImpact ? 1046.5 : 1174.66) * j;
      this.playTone(ctx, now, 0.13, root, root * 1.002, 'sine', 0.105 * master, 3);
      this.playTone(ctx, now + 0.018, 0.15, root * 1.5, root * 1.498, 'triangle', 0.075 * master, 3);
    });
  }

  /**
   * Deep resonant dark-brass/sub-bass charge swell for Boss `'signature'` smash/spell telegraphs.
   * Layered beneath the metallic wind-up draw so rhythmic Defend cues stay crystal clear.
   */
  public playBossSignatureTelegraph(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.44, 73.42, 110.0, 'sawtooth', 0.14 * master, 3);
      this.playTone(ctx, now + 0.03, 0.4, 146.83, 220.0, 'triangle', 0.1 * master, 3);
      this.playFilteredNoise(ctx, now, 0.34, 'lowpass', 340, 1.4, 0.1 * master, 'pink', 2);
    });
  }

  /**
   * Heavy sub-boom + metallic/crystalline shimmer for Boss `'signature'` strike impacts.
   */
  public playBossSignatureImpact(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.32, 112, 40, 'sine', 0.24 * master, 3);
      this.playFilteredNoise(ctx, now, 0.24, 'bandpass', 520, 1.1, 0.2 * master, 'pink', 3);
      this.playTone(ctx, now + 0.02, 0.28, 740, 1180, 'triangle', 0.09 * master, 2);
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

  /**
   * Pixelated obsidian-ash crumble & gold-shard chime on enemy KO, escalated
   * across `'standard'`, `'champion'`, and `'boss'` tiers via pooled noise buffers.
   */
  public playEnemyDissolve(tier: 'standard' | 'champion' | 'boss' = 'standard'): void {
    if (tier === 'boss') {
      this.emitFanfareDuck(0.45);
    }
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      if (tier === 'boss') {
        // Weighty obsidian monolith shatter + radiant dual-octave gold overtone tail
        this.playTone(ctx, now, 0.3, 108 * j, 38, 'sine', 0.24 * master, 3);
        this.playFilteredNoise(ctx, now, 0.26, 'bandpass', 560 * j, 1.15, 0.2 * master, 'pink', 3);
        this.playTone(ctx, now + 0.03, 0.28, 587.33, 584, 'triangle', 0.13 * master, 3);
        this.playTone(ctx, now + 0.065, 0.32, 880, 876, 'sine', 0.125 * master, 3);
        this.playTone(ctx, now + 0.1, 0.3, 1318.51, 1312, 'sine', 0.1 * master, 2);
      } else if (tier === 'champion') {
        // Deeper resonant obsidian shatter + burnished-gold fifth overtone tail
        this.playTone(ctx, now, 0.22, 132 * j, 46, 'sine', 0.22 * master, 2);
        this.playFilteredNoise(ctx, now, 0.2, 'bandpass', 640 * j, 1.25, 0.17 * master, 'pink', 2);
        this.playTone(ctx, now + 0.025, 0.21, 783.99 * j, 778 * j, 'triangle', 0.115 * master, 2);
        this.playTone(ctx, now + 0.055, 0.23, 1174.66 * j, 1168 * j, 'sine', 0.1 * master, 2);
      } else {
        // Crisp dark-obsidian ash-crumble sweep + subtle metallic gold glint
        this.playTone(ctx, now, 0.16, 152 * j, 54, 'sine', 0.21 * master, 2);
        this.playFilteredNoise(ctx, now, 0.14, 'bandpass', 720 * j, 1.35, 0.14 * master, 'pink', 2);
        this.playTone(ctx, now + 0.018, 0.11, 880 * j, 660 * j, 'triangle', 0.075 * master, 1);
      }
    });
  }

  public playEnemyDefeated(): void {
    this.playEnemyDissolve('standard');
  }

  /**
   * Ultra-subtle, low-volume brisk forward road-rush & grounded footstep cue (~140ms,
   * priority 1) played on mid-wave enemy-advance transitions without listener fatigue.
   */
  public playRoadAdvance(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.045);
      this.playFilteredNoise(ctx, now, 0.135, 'lowpass', 460 * j, 0.95, 0.068 * master, 'pink', 1);
      this.playTone(ctx, now + 0.015, 0.075, 118 * j, 64, 'sine', 0.055 * master, 1);
    });
  }

  /**
   * Event-matched dark-fantasy audio signature when selecting one of the 4 Road Fork encounters.
   */
  public playRoadForkSelect(kind: RoadChoiceKind): void {
    if (kind === 'blood_shrine') {
      this.emitFanfareDuck(0.45);
    }
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.025);
      switch (kind) {
        case 'elite_ambush':
          // Crossed-steel blade draw scrape + low war-drum challenge pulse (~260ms)
          this.playFilteredNoise(ctx, now, 0.11, 'highpass', 2150 * j, 1.7, 0.15 * master, 'white', 2);
          this.playTone(ctx, now, 0.24, 116.54 * j, 58.27, 'sawtooth', 0.18 * master, 2);
          this.playTone(ctx, now + 0.03, 0.2, 587.33 * j, 698.46 * j, 'triangle', 0.13 * master, 2);
          break;
        case 'blood_shrine':
          // Deep sacrificial altar pulse + crimson minor pact chord (~300ms)
          this.playTone(ctx, now, 0.28, 98 * j, 49, 'sine', 0.21 * master, 3);
          this.playTone(ctx, now + 0.025, 0.26, 440, 438, 'triangle', 0.14 * master, 3);
          this.playTone(ctx, now + 0.06, 0.26, 523.25, 521, 'sine', 0.135 * master, 3);
          this.playTone(ctx, now + 0.1, 0.24, 1046.5, 1042, 'sine', 0.1 * master, 2);
          break;
        case 'wandering_tinker':
          // Roadside hammer-on-anvil ping + bright brass/cyan gear chime (~240ms)
          this.playFilteredNoise(ctx, now, 0.08, 'bandpass', 1880 * j, 2.1, 0.15 * master, 'white', 2);
          this.playTone(ctx, now, 0.16, 880 * j, 872 * j, 'triangle', 0.14 * master, 2);
          this.playTone(ctx, now + 0.055, 0.18, 1174.66 * j, 1318.51 * j, 'sine', 0.13 * master, 2);
          break;
        case 'standard':
        default:
          // Grounded waystone settle + warm golden lantern fifth (~200ms)
          this.playTone(ctx, now, 0.14, 148 * j, 68, 'sine', 0.15 * master, 2);
          this.playTone(ctx, now + 0.02, 0.16, 523.25 * j, 523.25 * j, 'triangle', 0.115 * master, 2);
          this.playTone(ctx, now + 0.06, 0.16, 783.99 * j, 783.99 * j, 'sine', 0.11 * master, 2);
          break;
      }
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

  /**
   * Deep resonant dark-fantasy low-brass/obsidian warhorn fifth (110 Hz + 165 Hz) +
   * grounded anvil boom on Road Boss spawn, with smooth -8 dB BGM ducking (~0.75s).
   */
  public playBossIntro(): void {
    this.emitFanfareDuck(0.75);
    this.withActiveContext((ctx, now, master) => {
      // Grounded anvil arrival boom
      this.playTone(ctx, now, 0.36, 78, 36, 'sine', 0.22 * master, 3);
      this.playFilteredNoise(ctx, now, 0.22, 'lowpass', 320, 1.0, 0.16 * master, 'pink', 3);
      // Resonant obsidian warhorn fifth (110 Hz + 165 Hz)
      this.playTone(ctx, now + 0.03, 0.58, 110, 108.5, 'sawtooth', 0.16 * master, 3);
      this.playTone(ctx, now + 0.05, 0.54, 165, 163.5, 'triangle', 0.14 * master, 3);
    });
  }

  /**
   * Rising tension obsidian gong + jagged crimson power-swell (~420ms) on Boss Phase 2
   * Enrage, paired with -8 dB BGM ducking (~0.65s).
   */
  public playBossEnrage(): void {
    this.emitFanfareDuck(0.65);
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.42, 92, 146.83, 'sawtooth', 0.21 * master, 3);
      this.playTone(ctx, now + 0.035, 0.38, 184, 277.18, 'triangle', 0.17 * master, 3);
      this.playFilteredNoise(ctx, now, 0.32, 'bandpass', 780, 1.2, 0.18 * master, 'pink', 3);
    });
  }

  public playBossEnraged(): void {
    this.playBossEnrage();
  }

  /**
   * Brisk, noble 2-note burnished-gold steel chime (~220ms, no heavy BGM duck)
   * announcing Wave 5 Mid-Bosses & Elite Ambush Champions.
   */
  public playChampionAppear(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.025);
      this.playTone(ctx, now, 0.16, 587.33 * j, 587.33 * j, 'triangle', 0.115 * master, 2);
      this.playTone(ctx, now + 0.065, 0.18, 880 * j, 880 * j, 'sine', 0.125 * master, 2);
      this.playFilteredNoise(ctx, now, 0.055, 'highpass', 2200 * j, 1.6, 0.065 * master, 'white', 1);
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

  /**
   * Material-aware inventory pickup cue (`~55–80ms`, light crisp gain):
   * Weapon = steel draw clink, Armor = damped iron/leather lift, Relic = crystalline sparkle.
   */
  public playItemPickup(category?: ItemCategory): void {
    this.withActiveContext((ctx, now, master) => {
      const mat = normalizeItemCategory(category);
      const j = this.nextJitter(0.045);

      if (mat === 'armor') {
        this.playFilteredNoise(ctx, now, 0.075, 'lowpass', 420 * j, 1.0, 0.088 * master, 'pink', 1);
        this.playFilteredTone(
          ctx,
          now,
          0.078,
          165 * j,
          210 * j,
          'triangle',
          'lowpass',
          520 * j,
          0.9,
          0.092 * master,
          1,
        );
      } else if (mat === 'relic') {
        this.playTone(ctx, now, 0.068, 1320 * j, 1332 * j, 'sine', 0.068 * master, 1);
        this.playTone(ctx, now + 0.014, 0.062, 1980 * j, 2005 * j, 'sine', 0.052 * master, 1);
      } else {
        this.playFilteredNoise(
          ctx,
          now,
          0.055,
          'bandpass',
          2450 * j,
          2.2,
          0.068 * master,
          'white',
          1,
        );
        this.playTone(ctx, now, 0.072, 980 * j, 1240 * j, 'triangle', 0.072 * master, 1);
      }
    });
  }

  /**
   * Material-aware item rotation mechanical tick (`~38–48ms`) throttled to `55ms` min spacing
   * so rapid `R` key tapping stays crisp and non-fatiguing.
   */
  public playItemRotate(category?: ItemCategory): void {
    this.withActiveContext((ctx, now, master) => {
      if (
        this.lastRotateAudioSec >= 0 &&
        now >= this.lastRotateAudioSec &&
        now - this.lastRotateAudioSec < 0.055
      ) {
        return;
      }
      this.lastRotateAudioSec = now;

      const mat = normalizeItemCategory(category);
      const j = this.nextJitter(0.05);

      if (mat === 'armor') {
        this.playFilteredTone(
          ctx,
          now,
          0.046,
          340 * j,
          210 * j,
          'triangle',
          'lowpass',
          680 * j,
          1.0,
          0.092 * master,
          1,
        );
      } else if (mat === 'relic') {
        this.playTone(ctx, now, 0.044, 1760 * j, 1820 * j, 'sine', 0.068 * master, 1);
      } else {
        this.playTone(ctx, now, 0.042, 1650 * j, 1320 * j, 'triangle', 0.078 * master, 1);
        this.playFilteredNoise(
          ctx,
          now,
          0.028,
          'bandpass',
          2600 * j,
          2.8,
          0.045 * master,
          'white',
          1,
        );
      }
    });
  }

  /**
   * Material-aware tactile socket placement (`~70–95ms`):
   * Weapon = steel lock-in, Armor = weighty lowpass plate thud, Relic = resonant crystal lock
   * (with an optional airy cyan fifth sparkle when `hasSynergy` is true).
   */
  public playItemPlace(category?: ItemCategory, hasSynergy: boolean = false): void {
    this.withActiveContext((ctx, now, master) => {
      const mat = normalizeItemCategory(category);
      const j = this.nextJitter(0.04);

      if (mat === 'armor') {
        this.playFilteredTone(
          ctx,
          now,
          0.092,
          148 * j,
          78,
          'triangle',
          'lowpass',
          360 * j,
          1.0,
          0.15 * master,
          2,
        );
        this.playFilteredNoise(
          ctx,
          now + 0.006,
          0.062,
          'lowpass',
          460 * j,
          1.2,
          0.095 * master,
          'pink',
          1,
        );
      } else if (mat === 'relic') {
        this.playTone(ctx, now, 0.085, 880 * j, 884 * j, 'sine', 0.095 * master, 2);
        this.playTone(ctx, now + 0.014, 0.082, 1320 * j, 1328 * j, 'triangle', 0.076 * master, 2);
      } else {
        this.playTone(ctx, now, 0.075, 260 * j, 140 * j, 'triangle', 0.125 * master, 2);
        this.playTone(ctx, now + 0.01, 0.08, 1850 * j, 1810 * j, 'sine', 0.072 * master, 2);
      }

      if (hasSynergy) {
        this.playTone(ctx, now + 0.026, 0.085, 1760 * j, 1775 * j, 'sine', 0.056 * master, 1);
      }
    });
  }

  /**
   * Restrained dull obsidian-knock double-tap rejection thud (`~65ms`) for invalid drops.
   */
  public playItemInvalidDrop(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      this.playFilteredTone(
        ctx,
        now,
        0.036,
        135 * j,
        98,
        'triangle',
        'lowpass',
        380 * j,
        1.0,
        0.095 * master,
        2,
      );
      this.playFilteredTone(
        ctx,
        now + 0.032,
        0.038,
        112 * j,
        88,
        'sine',
        'lowpass',
        320 * j,
        1.0,
        0.082 * master,
        2,
      );
    });
  }

  /**
   * Tactile grinding scrap crunch (`~165ms`): two-stage segmented pooled-noise crush decaying
   * into a bright scrap-coin tumble, shaded deeper for armor and brighter for relics.
   */
  public playItemSalvage(category?: ItemCategory): void {
    this.withActiveContext((ctx, now, master) => {
      const mat = normalizeItemCategory(category);
      const shade = mat === 'armor' ? 0.84 : mat === 'relic' ? 1.18 : 1.0;
      const j = this.nextJitter(0.04);

      this.playFilteredNoise(
        ctx,
        now,
        0.052,
        'bandpass',
        1150 * shade * j,
        1.8,
        0.135 * master,
        'pink',
        2,
      );
      this.playFilteredNoise(
        ctx,
        now + 0.042,
        0.055,
        'highpass',
        2400 * shade * j,
        1.6,
        0.105 * master,
        'white',
        2,
      );
      this.playTone(ctx, now + 0.082, 0.075, 1480 * j, 1520 * j, 'sine', 0.09 * master, 2);
      this.playTone(ctx, now + 0.118, 0.072, 1975 * j, 2010 * j, 'triangle', 0.082 * master, 1);
    });
  }

  /**
   * Subtle, atmospheric leather-clasp & obsidian drawer latch for user-triggered Bag open/close
   * (~0.45-0.55x of combat SFX gain, never fired on initial mount).
   */
  public playBagToggle(isOpen: boolean): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      if (isOpen) {
        // Leather-clasp unlatch click + rising lowpass obsidian drawer slide (~115ms)
        this.playTone(ctx, now, 0.032, 680 * j, 520 * j, 'triangle', 0.058 * master, 1);
        this.playFilteredNoise(
          ctx,
          now + 0.015,
          0.1,
          'lowpass',
          280 * j,
          0.9,
          0.072 * master,
          'pink',
          1,
          720 * j,
        );
      } else {
        // Soft descending drawer tuck + muted obsidian latch shut (~95ms)
        this.playFilteredNoise(
          ctx,
          now,
          0.072,
          'lowpass',
          640 * j,
          0.9,
          0.064 * master,
          'pink',
          1,
          240 * j,
        );
        this.playFilteredTone(
          ctx,
          now + 0.052,
          0.044,
          420 * j,
          260 * j,
          'triangle',
          'lowpass',
          520 * j,
          0.9,
          0.068 * master,
          1,
        );
      }
    });
  }

  /**
   * Chunky sculpted obsidian slab button click across primary, secondary, tab, and close controls.
   */
  public playUiSlabClick(variant: UiSlabClickVariant = 'secondary'): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      if (variant === 'primary') {
        this.playTone(ctx, now, 0.058, 210 * j, 92, 'triangle', 0.105 * master, 1);
        this.playTone(ctx, now, 0.022, 1150 * j, 860 * j, 'sine', 0.055 * master, 1);
        this.playTone(ctx, now + 0.008, 0.05, 315 * j, 310 * j, 'sine', 0.04 * master, 1);
      } else if (variant === 'tab') {
        this.playTone(ctx, now, 0.04, 320 * j, 190 * j, 'triangle', 0.068 * master, 1);
      } else if (variant === 'close') {
        this.playTone(ctx, now, 0.048, 190 * j, 105, 'triangle', 0.072 * master, 1);
      } else {
        this.playTone(ctx, now, 0.045, 250 * j, 130, 'triangle', 0.082 * master, 1);
        this.playTone(ctx, now, 0.02, 1350 * j, 1080 * j, 'sine', 0.044 * master, 1);
      }
    });
  }

  public playHoverTick(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.055);
      this.playTone(ctx, now, 0.028, 620 * j, 740 * j, 'sine', 0.045 * master, 1);
    });
  }

  public playGridSnap(): void {
    this.playItemRotate('weapon');
  }

  public playSocketSettle(): void {
    this.playItemPlace('weapon', false);
  }

  public playInvalidDrop(): void {
    this.playItemInvalidDrop();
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
    if (rarity === 'rare') {
      this.emitFanfareDuck(0.65);
    } else if (rarity === 'epic') {
      this.emitFanfareDuck(0.88);
    } else if (rarity === 'legendary') {
      this.emitFanfareDuck(1.12);
    }

    this.withActiveContext((ctx, now, master) => {
      const semitones = RARITY_CHIME_SEMITONES[rarity] ?? 0;
      const pitchMult = Math.pow(2, semitones / 12);
      const anvilMult = Math.pow(2, semitones / 24);
      const j = this.nextJitter(0.025);

      // Beat 1: Molten obsidian anvil-strike transient (low forge thump + metallic hammer ping)
      this.playTone(ctx, now, 0.11, 142 * anvilMult, 58, 'sine', 0.17 * master, 2);
      this.playFilteredNoise(
        ctx,
        now,
        0.08,
        'bandpass',
        1820 * anvilMult * j,
        2.1,
        0.15 * master,
        'white',
        2,
      );
      this.playTone(ctx, now + 0.006, 0.15, 720 * anvilMult * j, 710 * anvilMult, 'triangle', 0.13 * master, 2);

      // Beat 2: Rising crystalline harmonic chord scaled by forged rarity tier
      const root = 440 * pitchMult;
      this.playTone(ctx, now + 0.04, 0.22, root, root, 'triangle', 0.155 * master, 3);
      this.playTone(ctx, now + 0.095, 0.28, root * 1.5, root * 1.5, 'sine', 0.15 * master, 3);

      if (rarity === 'rare' || rarity === 'epic' || rarity === 'legendary') {
        this.playTone(ctx, now + 0.068, 0.26, root * 1.25, root * 1.25, 'sine', 0.145 * master, 3);
      }
      if (rarity === 'epic' || rarity === 'legendary') {
        this.playTone(
          ctx,
          now + 0.145,
          0.38,
          root * 2.0,
          root * 2.004,
          'triangle',
          0.15 * master,
          3,
        );
      }
      if (rarity === 'legendary') {
        this.playTone(
          ctx,
          now + 0.195,
          0.46,
          root * 2.5,
          root * 2.506,
          'sine',
          0.135 * master,
          3,
        );
      }
    });
  }

  public playChestDrop(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.035);
      this.playTone(ctx, now, 0.14, 118 * j, 44, 'sine', 0.2 * master, 2);
      this.playFilteredNoise(ctx, now, 0.1, 'lowpass', 440 * j, 1.1, 0.14 * master, 'pink', 2);
      this.playTone(ctx, now + 0.03, 0.055, 960 * j, 740 * j, 'triangle', 0.07 * master, 1);
    });
  }

  public playChestRattle(highestRarity: Rarity = 'common'): void {
    this.withActiveContext((ctx, now, master) => {
      const semitones = RARITY_CHIME_SEMITONES[highestRarity] ?? 0;
      const pitchMult = Math.pow(2, semitones / 24);
      // Pressurized obsidian-iron creak + accelerating latch ticks
      this.playTone(ctx, now, 0.44, 195 * pitchMult, 620 * pitchMult, 'sine', 0.11 * master, 2);
      this.playFilteredNoise(ctx, now + 0.05, 0.07, 'bandpass', 1150 * pitchMult, 2.4, 0.075 * master, 'white', 1);
      this.playTone(ctx, now + 0.08, 0.06, 510 * pitchMult, 640 * pitchMult, 'triangle', 0.085 * master, 2);
      this.playTone(ctx, now + 0.2, 0.06, 650 * pitchMult, 810 * pitchMult, 'triangle', 0.095 * master, 2);
      this.playTone(ctx, now + 0.31, 0.07, 810 * pitchMult, 1020 * pitchMult, 'triangle', 0.11 * master, 2);
      if (highestRarity === 'rare' || highestRarity === 'epic' || highestRarity === 'legendary') {
        this.playTone(ctx, now + 0.14, 0.34, 440 * pitchMult, 880 * pitchMult, 'sine', 0.085 * master, 2);
      }
    });
  }

  public playChestBurst(highestRarity: Rarity = 'common'): void {
    const duckSec =
      highestRarity === 'legendary'
        ? 1.35
        : highestRarity === 'epic'
          ? 1.15
          : highestRarity === 'rare'
            ? 0.95
            : highestRarity === 'uncommon'
              ? 0.7
              : 0.58;
    this.emitFanfareDuck(duckSec);
    this.withActiveContext((ctx, now, master) => {
      // Tactile latch-pop transient
      this.playFilteredNoise(ctx, now, 0.1, 'bandpass', 1720, 1.6, 0.15 * master, 'white', 2);
      this.playTone(ctx, now, 0.12, 290, 660, 'triangle', 0.16 * master, 3);

      if (highestRarity === 'common') {
        this.playTone(ctx, now + 0.055, 0.2, 587.33, 587.33, 'triangle', 0.14 * master, 2);
        this.playTone(ctx, now + 0.115, 0.26, 880.0, 880.0, 'sine', 0.14 * master, 2);
        return;
      }

      if (highestRarity === 'uncommon') {
        const notes = [587.33, 739.99, 880.0];
        notes.forEach((freq, idx) => {
          this.playTone(
            ctx,
            now + 0.05 + idx * 0.055,
            0.26 + idx * 0.04,
            freq,
            freq,
            idx === 1 ? 'triangle' : 'sine',
            0.145 * master,
            2,
          );
        });
        return;
      }

      if (highestRarity === 'rare') {
        const notes = [587.33, 739.99, 880.0, 1174.66];
        notes.forEach((freq, idx) => {
          this.playTone(
            ctx,
            now + 0.045 + idx * 0.06,
            0.34 + idx * 0.04,
            freq,
            freq,
            idx % 2 === 0 ? 'triangle' : 'sine',
            0.15 * master,
            3,
          );
        });
        return;
      }

      if (highestRarity === 'epic') {
        this.playTone(ctx, now, 0.24, 96, 48, 'sine', 0.19 * master, 3);
        const notes = [659.25, 830.61, 987.77, 1244.51, 1318.51];
        notes.forEach((freq, idx) => {
          this.playTone(
            ctx,
            now + 0.04 + idx * 0.058,
            0.38 + idx * 0.035,
            freq,
            freq * 1.003,
            idx % 2 === 0 ? 'triangle' : 'sine',
            0.155 * master,
            3,
          );
        });
        return;
      }

      // Legendary supernova fanfare: sub-bass vault boom + radiant 6-note golden cathedral chord
      this.playTone(ctx, now, 0.3, 110, 42, 'sine', 0.22 * master, 3);
      this.playFilteredNoise(ctx, now + 0.02, 0.18, 'highpass', 2400, 1.4, 0.13 * master, 'white', 2);
      const fanfare = [739.99, 932.33, 1108.73, 1479.98, 1864.66, 2217.46];
      fanfare.forEach((freq, idx) => {
        this.playTone(
          ctx,
          now + 0.04 + idx * 0.062,
          0.44 + idx * 0.03,
          freq,
          freq * 1.004,
          idx % 2 === 0 ? 'triangle' : 'sine',
          (idx >= 4 ? 0.125 : 0.16) * master,
          3,
        );
      });
    });
  }

  public playChestClaim(): void {
    this.withActiveContext((ctx, now, master) => {
      const j = this.nextJitter(0.04);
      this.playTone(ctx, now, 0.09, 340 * j, 580 * j, 'triangle', 0.13 * master, 2);
      this.playTone(ctx, now + 0.04, 0.12, 1174.66 * j, 1396.91 * j, 'sine', 0.1 * master, 2);
    });
  }

  /**
   * Soft, de-clashed companion battlefield cast cue (`priority: 0`, zero BGM ducking,
   * `140ms` anti-cluster throttle, `-5.5 dB` volume pull-back, warm lowpass `<= 2200 Hz`,
   * zero sub-220 Hz thumps, `<= 125ms` envelope) so 1–3 companions enrich texture without
   * competing against weapon swings, telegraphs, or Perfect Defend clashes.
   */
  public playCompanionCast(
    role: 'attack' | 'defend' | 'heal',
    level: number = 1,
  ): void {
    this.withActiveContext((ctx, now, master) => {
      if (
        this.lastCompanionCastAudioSec >= 0 &&
        now >= this.lastCompanionCastAudioSec &&
        now - this.lastCompanionCastAudioSec < 0.14
      ) {
        return;
      }
      this.lastCompanionCastAudioSec = now;

      const clampedLv = Math.max(1, Math.min(3, Math.floor(level)));
      const starSemitones = clampedLv >= 3 ? 4 : clampedLv === 2 ? 2 : 0;
      const starMult = Math.pow(2, starSemitones / 12) * this.nextJitter(0.03);

      if (role === 'attack') {
        // Soft muted dart (~88ms, lowpass <= 2100 Hz)
        this.playFilteredNoise(
          ctx,
          now,
          0.052,
          'lowpass',
          1950,
          0.9,
          0.032 * master,
          'pink',
          0,
        );
        this.playFilteredTone(
          ctx,
          now,
          0.082,
          520 * starMult,
          780 * starMult,
          'triangle',
          'lowpass',
          2100,
          0.85,
          0.038 * master,
          0,
        );
      } else if (role === 'defend') {
        // Warm low-volume cyan hum-chime (~110ms, lowpass <= 2150 Hz)
        const root = 440 * starMult;
        this.playFilteredTone(
          ctx,
          now,
          0.098,
          root,
          root,
          'sine',
          'lowpass',
          2000,
          0.8,
          0.036 * master,
          0,
        );
        this.playFilteredTone(
          ctx,
          now + 0.018,
          0.092,
          root * 1.5,
          root * 1.5,
          'triangle',
          'lowpass',
          2150,
          0.8,
          0.032 * master,
          0,
        );
      } else {
        // Gentle warm emerald bell (~125ms, lowpass <= 2200 Hz)
        const root = 493.88 * starMult;
        this.playFilteredTone(
          ctx,
          now,
          0.09,
          root,
          root,
          'sine',
          'lowpass',
          2100,
          0.8,
          0.036 * master,
          0,
        );
        this.playFilteredTone(
          ctx,
          now + 0.035,
          0.09,
          root * 1.5,
          root * 1.503,
          'sine',
          'lowpass',
          2200,
          0.8,
          0.036 * master,
          0,
        );
      }
    });
  }

  public playCompanionUnsealSwell(role: 'attack' | 'defend' | 'heal' = 'attack'): void {
    this.withActiveContext((ctx, now, master) => {
      const baseFreq = role === 'defend' ? 293.66 : role === 'heal' ? 329.63 : 261.63;
      // Mystical low-to-high resonant arcane rune swell + subtle crystalline shimmer
      this.playTone(ctx, now, 0.48, baseFreq * 0.5, baseFreq, 'sine', 0.12 * master, 2);
      this.playTone(ctx, now + 0.06, 0.42, baseFreq, baseFreq * 1.5, 'triangle', 0.1 * master, 2);
      this.playTone(ctx, now + 0.18, 0.3, baseFreq * 2.0, baseFreq * 3.0, 'sine', 0.085 * master, 2);
      this.playFilteredNoise(ctx, now + 0.04, 0.36, 'bandpass', 1420, 2.8, 0.065 * master, 'pink', 1);
    });
  }

  public playCompanionRattle(): void {
    this.playCompanionUnsealSwell('attack');
  }

  public playCompanionSummon(
    rarity: Rarity = 'common',
    role: 'attack' | 'defend' | 'heal' = 'attack',
  ): void {
    this.emitFanfareDuck(0.95);
    this.withActiveContext((ctx, now, master) => {
      const semitones = RARITY_CHIME_SEMITONES[rarity] ?? 0;
      const rarityMult = Math.pow(2, semitones / 24);
      const roleRoot = (role === 'defend' ? 523.25 : role === 'heal' ? 587.33 : 493.88) * rarityMult;

      // Seal-shatter crystalline chime + radiant summoning harp arpeggio
      this.playFilteredNoise(ctx, now, 0.12, 'highpass', 2200, 1.8, 0.12 * master, 'white', 2);
      const arp = [roleRoot, roleRoot * 1.25, roleRoot * 1.5, roleRoot * 2.0];
      arp.forEach((freq, idx) => {
        this.playTone(
          ctx,
          now + idx * 0.06,
          0.34 + idx * 0.03,
          freq,
          freq * 1.003,
          idx % 2 === 0 ? 'sine' : 'triangle',
          0.145 * master,
          3,
        );
      });
    });
  }

  public playCompanionFusion(newLevel: number = 2): void {
    const isMaxStar = newLevel >= 3;
    this.emitFanfareDuck(isMaxStar ? 1.28 : 1.02);
    this.withActiveContext((ctx, now, master) => {
      // Twin-crest convergence whoosh + triumphant harmonic star-ignition triad
      this.playTone(ctx, now, 0.22, 130.81, 65.41, 'sine', 0.18 * master, 3);
      this.playFilteredNoise(ctx, now, 0.14, 'bandpass', 1950, 1.9, 0.13 * master, 'white', 2);
      const notes = isMaxStar
        ? [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0]
        : [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, idx) => {
        this.playTone(
          ctx,
          now + 0.03 + idx * 0.06,
          0.38 + idx * 0.025,
          freq,
          freq * 1.006,
          idx % 2 === 0 ? 'triangle' : 'sine',
          (idx >= 4 ? 0.135 : 0.155) * master,
          3,
        );
      });
    });
  }

  public playSalvageClink(): void {
    this.playItemSalvage();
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
    const hasRichSpecial = events.some((e) => e.type === 'special_cast');
    const hasRichUltimate = events.some((e) => e.type === 'ultimate_cast');

    for (const event of events) {
      switch (event.type) {
        case 'player_attack':
          if (event.hit) {
            if (event.kind === 'special' && hasRichSpecial) break;
            if (event.kind === 'ultimate' && hasRichUltimate) break;
            this.playAttack(
              event.kind,
              event.crit,
              Boolean(event.isPunish),
              event.weaponArchetype,
              explicitDefenseStreak ?? this.lastTrackedStreak,
            );
          }
          break;
        case 'special_cast':
          this.playWeaponSpecial(event.weaponId || event.weaponArchetype);
          break;
        case 'ultimate_cast':
          if (event.heroClassId === 'vanguard') {
            this.playUltimateVanguard();
          } else if (event.heroClassId === 'skirmisher') {
            this.playUltimateSkirmisherCast();
          } else {
            this.playUltimateRunesmith();
          }
          break;
        case 'flurry_hit':
          this.playFlurrySlash(event.hitIndex);
          break;
        case 'player_defend_start':
          this.pendingGuardOutcome = true;
          this.lastGuardRaiseMs = Date.now();
          this.playGuardRaise();
          break;
        case 'enemy_damaged':
          if (event.staggerAddedSec && event.staggerAddedSec >= 0.08) {
            this.playHeavyStagger();
          }
          break;
        case 'companion_action': {
          const level = this.companionLevels.get(event.action.companionInstanceId) ?? 1;
          this.playCompanionCast(event.action.type, level);
          break;
        }
        case 'player_blocked': {
          this.pendingGuardOutcome = false;
          const prevTracked = this.lastTrackedStreak;
          if (event.perfect) {
            this.fallbackStreak += 1;
            const nextStreak = explicitDefenseStreak ?? this.fallbackStreak;
            this.lastTrackedStreak = nextStreak;
            this.playBlock(true, nextStreak, Boolean(event.heavyImpact));
            if (prevTracked < 3 && nextStreak >= 3) {
              this.playStreakMilestone(1);
            } else if (prevTracked < 5 && nextStreak >= 5) {
              this.playStreakMilestone(2);
            }
          } else {
            this.fallbackStreak = 0;
            this.lastTrackedStreak = 0;
            this.playBlock(false, 0, Boolean(event.heavyImpact));
            if (prevTracked >= 3) {
              this.playStreakBreak();
            }
          }
          if (this.pendingSignatureStrike) {
            this.pendingSignatureStrike = false;
            this.playBossSignatureImpact();
          }
          break;
        }
        case 'combo_defended':
          this.playComboDefended();
          break;
        case 'counter_reflected': {
          const hadHighStreak = this.lastTrackedStreak >= 3;
          this.fallbackStreak = 0;
          this.lastTrackedStreak = 0;
          this.playCounterReflected();
          if (hadHighStreak) {
            this.playStreakBreak();
          }
          break;
        }
        case 'counter_shattered':
          this.playArmorCracked();
          break;
        case 'player_hit': {
          const hadHighStreak = this.lastTrackedStreak >= 3;
          this.fallbackStreak = 0;
          this.lastTrackedStreak = 0;
          const isGuardShatter =
            this.pendingGuardOutcome && Date.now() - this.lastGuardRaiseMs <= 850;
          this.pendingGuardOutcome = false;
          if (isGuardShatter) {
            this.playGuardShatter();
          } else {
            this.playPlayerHit();
          }
          if (hadHighStreak) {
            this.playStreakBreak();
          }
          if (this.pendingSignatureStrike) {
            this.pendingSignatureStrike = false;
            this.playBossSignatureImpact();
          }
          break;
        }
        case 'player_defeated':
          this.fallbackStreak = 0;
          this.lastTrackedStreak = 0;
          this.pendingSignatureStrike = false;
          this.pendingGuardOutcome = false;
          this.playDefeatStinger();
          break;
        case 'enemy_telegraph_start':
          this.pendingSignatureStrike = event.animVariant === 'signature';
          if (this.pendingSignatureStrike) {
            this.playBossSignatureTelegraph();
          }
          this.playTelegraph(Boolean(event.heavyImpact));
          break;
        case 'enemy_feint_start':
          this.playFeintClick();
          break;
        case 'enemy_window_open':
          this.playSweetSpotGlint(Boolean(event.heavyImpact));
          break;
        case 'armor_cracked':
          this.playArmorCracked();
          break;
        case 'enemy_defeated': {
          this.pendingSignatureStrike = false;
          this.pendingGuardOutcome = false;
          const koTier: 'standard' | 'champion' | 'boss' = event.archetype.endsWith('_boss')
            ? 'boss'
            : /champion|elite/i.test(event.enemyName)
              ? 'champion'
              : 'standard';
          this.playEnemyDissolve(koTier);
          break;
        }
        case 'wave_outro_start':
          this.pendingGuardOutcome = false;
          this.playWaveOutro();
          break;
        case 'boss_enraged':
          this.playBossEnraged();
          break;
        case 'run_victory':
          this.pendingGuardOutcome = false;
          this.playRunVictory();
          break;
        default:
          break;
      }
    }
  }
}

export const sfx = new ProceduralSfxEngine();
