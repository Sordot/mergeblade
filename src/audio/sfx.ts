import type { CombatEvent, Rarity, WeaponVisualArchetype } from '../engine';

const AUDIO_STORAGE_KEY = 'mergeblade_audio_v1';

export interface AudioSettings {
  muted: boolean;
  volume: number;
}

type SettingsListener = (settings: AudioSettings) => void;

const RARITY_CHIME_SEMITONES: Readonly<Record<Rarity, number>> = {
  common: 0,
  uncommon: 2,
  rare: 5,
  epic: 9,
  legendary: 12,
};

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

/**
 * Zero-dependency Web Audio procedural SFX synthesizer with safe headless/Node
 * no-op fallbacks and first-gesture AudioContext unlock.
 */
class ProceduralSfxEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings = loadAudioSettings();
  private readonly listeners = new Set<SettingsListener>();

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

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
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
    gain.connect(ctx.destination);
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
    filter.frequency.setValueAtTime(frequency, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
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
      const pitchBoost = (crit ? 1.24 : 1) * (punish ? 1.18 : 1);
      if (kind === 'ultimate') {
        this.playFilteredNoise(ctx, now, 0.2, 'bandpass', 1100 * pitchBoost, 1.4, 0.24 * master);
        this.playTone(ctx, now, 0.26, 280 * pitchBoost, 110, 'sawtooth', 0.22 * master);
        this.playTone(ctx, now + 0.04, 0.24, 560 * pitchBoost, 840 * pitchBoost, 'triangle', 0.16 * master);
      } else if (kind === 'special') {
        this.playFilteredNoise(ctx, now, 0.14, 'bandpass', 1450 * pitchBoost, 1.8, 0.2 * master);
        this.playTone(ctx, now, 0.17, 360 * pitchBoost, 190, 'sawtooth', 0.16 * master);
      } else if (weaponArchetype === 'dagger') {
        // Quick high-frequency metallic flick
        this.playFilteredNoise(ctx, now, 0.06, 'highpass', 2400 * pitchBoost, 1.3, 0.13 * master);
        this.playTone(ctx, now, 0.055, 680 * pitchBoost, 410 * pitchBoost, 'triangle', 0.1 * master);
      } else if (weaponArchetype === 'axe') {
        // Chunky medium-heavy chopping cleave
        this.playFilteredNoise(ctx, now, 0.11, 'bandpass', 1150 * pitchBoost, 1.2, 0.16 * master);
        this.playTone(ctx, now, 0.11, 310 * pitchBoost, 145 * pitchBoost, 'sawtooth', 0.12 * master);
      } else if (weaponArchetype === 'warhammer') {
        // Deep resonant crushing thud + iron ring
        this.playFilteredNoise(ctx, now, 0.13, 'lowpass', 720 * pitchBoost, 1.0, 0.19 * master);
        this.playTone(ctx, now, 0.15, 175 * pitchBoost, 68, 'sawtooth', 0.18 * master);
        this.playTone(ctx, now + 0.015, 0.12, 420 * pitchBoost, 260, 'triangle', 0.09 * master);
      } else if (weaponArchetype === 'greatsword') {
        // Massive heavy obsidian cleave + steel overtone
        this.playFilteredNoise(ctx, now, 0.15, 'bandpass', 920 * pitchBoost, 1.1, 0.2 * master);
        this.playTone(ctx, now, 0.17, 210 * pitchBoost, 84, 'sawtooth', 0.18 * master);
        this.playTone(ctx, now + 0.02, 0.16, 520 * pitchBoost, 340, 'triangle', 0.11 * master);
      } else if (weaponArchetype === 'arcane_staff') {
        // Crystalline chime-boom
        this.playTone(ctx, now, 0.14, 240 * pitchBoost, 105, 'triangle', 0.15 * master);
        this.playTone(ctx, now, 0.18, 880 * pitchBoost, 1320 * pitchBoost, 'sine', 0.12 * master);
        this.playFilteredNoise(ctx, now, 0.1, 'highpass', 2100 * pitchBoost, 1.5, 0.11 * master);
      } else {
        this.playFilteredNoise(ctx, now, 0.09, 'highpass', 1600 * pitchBoost, 1.1, 0.14 * master);
        this.playTone(ctx, now, 0.085, 420 * pitchBoost, 220 * pitchBoost, 'triangle', 0.11 * master);
      }
    });
  }

  public playHeavyStagger(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.11, 135, 62, 'sine', 0.14 * master);
    });
  }

  public playBlock(perfect: boolean): void {
    this.withActiveContext((ctx, now, master) => {
      if (perfect) {
        // Bright harmonic parry bell ring
        this.playTone(ctx, now, 0.34, 880, 880, 'sine', 0.2 * master);
        this.playTone(ctx, now, 0.28, 1320, 1318, 'triangle', 0.16 * master);
        this.playTone(ctx, now + 0.02, 0.36, 1760, 1756, 'sine', 0.11 * master);
      } else {
        // Dull metallic shield thud
        this.playTone(ctx, now, 0.13, 185, 82, 'triangle', 0.2 * master);
        this.playFilteredNoise(ctx, now, 0.08, 'lowpass', 720, 1.2, 0.12 * master);
      }
    });
  }

  public playDodge(perfect: boolean): void {
    this.withActiveContext((ctx, now, master) => {
      this.playFilteredNoise(ctx, now, 0.13, 'highpass', perfect ? 2400 : 1850, 1.4, 0.18 * master);
      this.playTone(ctx, now, 0.12, perfect ? 520 : 380, perfect ? 1040 : 680, 'sine', 0.14 * master);
    });
  }

  public playGuardCrush(): void {
    this.withActiveContext((ctx, now, master) => {
      // Low crunchy shatter
      this.playFilteredNoise(ctx, now, 0.24, 'bandpass', 640, 0.9, 0.28 * master);
      this.playTone(ctx, now, 0.28, 170, 52, 'sawtooth', 0.24 * master);
      this.playTone(ctx, now + 0.03, 0.18, 920, 260, 'square', 0.1 * master);
    });
  }

  public playPlayerHit(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.15, 145, 62, 'sawtooth', 0.18 * master);
      this.playFilteredNoise(ctx, now, 0.1, 'lowpass', 480, 1.0, 0.14 * master);
    });
  }

  public playTelegraph(defenseType: 'block_only' | 'dodge_only'): void {
    this.withActiveContext((ctx, now, master) => {
      if (defenseType === 'block_only') {
        // Subtle low steel readiness cue
        this.playTone(ctx, now, 0.11, 240, 290, 'triangle', 0.085 * master);
      } else {
        // Sharp high warning ping for unblockable dodge_only
        this.playTone(ctx, now, 0.13, 980, 1280, 'sine', 0.12 * master);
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
      // Bright double harmonic mastery chime
      this.playTone(ctx, now, 0.22, 880, 880, 'sine', 0.17 * master);
      this.playTone(ctx, now + 0.06, 0.28, 1318.5, 1318.5, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.11, 0.32, 1760, 1760, 'sine', 0.14 * master);
    });
  }

  public playCounterReflected(): void {
    this.withActiveContext((ctx, now, master) => {
      // Sharp metallic recoil clang
      this.playTone(ctx, now, 0.18, 620, 210, 'sawtooth', 0.22 * master);
      this.playTone(ctx, now + 0.02, 0.2, 940, 480, 'square', 0.12 * master);
      this.playFilteredNoise(ctx, now, 0.12, 'bandpass', 1350, 1.6, 0.18 * master);
    });
  }

  public playEnemyDefeated(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.16, 150, 55, 'sine', 0.22 * master);
      this.playFilteredNoise(ctx, now, 0.11, 'lowpass', 620, 1.1, 0.13 * master);
    });
  }

  public playWaveOutro(): void {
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
    this.withActiveContext((ctx, now, master) => {
      const fanfare = [523.25, 659.25, 783.99, 1046.5];
      fanfare.forEach((freq, idx) => {
        this.playTone(ctx, now + idx * 0.085, 0.38, freq, freq, 'triangle', 0.16 * master);
      });
    });
  }

  public playGridSnap(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.055, 320, 480, 'triangle', 0.11 * master);
    });
  }

  public playMergeChime(rarity: Rarity): void {
    this.withActiveContext((ctx, now, master) => {
      const semitones = RARITY_CHIME_SEMITONES[rarity] ?? 0;
      const root = 440 * Math.pow(2, semitones / 12);
      // Ascending molten-gold forge chord (root -> major 3rd -> 5th -> octave shimmer on Epic+)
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
      // Rising anticipation shimmer sweep + subtle obsidian clasp clicks
      this.playTone(ctx, now, 0.42, 220, 680, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.08, 0.06, 520, 640, 'triangle', 0.08 * master);
      this.playTone(ctx, now + 0.2, 0.06, 640, 780, 'triangle', 0.09 * master);
      this.playTone(ctx, now + 0.32, 0.06, 780, 960, 'triangle', 0.11 * master);
    });
  }

  public playChestBurst(highestRarity: Rarity = 'common'): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.12, 340, 720, 'triangle', 0.16 * master);
      this.playTone(ctx, now + 0.06, 0.24, 659.25, 659.25, 'sine', 0.15 * master);
      this.playTone(ctx, now + 0.12, 0.32, 987.77, 987.77, 'sine', 0.15 * master);
      if (
        highestRarity === 'rare' ||
        highestRarity === 'epic' ||
        highestRarity === 'legendary'
      ) {
        const chordBoost = highestRarity === 'legendary' ? 1.25 : highestRarity === 'epic' ? 1.12 : 1.0;
        this.playTone(ctx, now + 0.17, 0.4, 1318.5 * chordBoost, 1318.5 * chordBoost, 'triangle', 0.14 * master);
        this.playTone(ctx, now + 0.22, 0.46, 1567.98 * chordBoost, 1567.98 * chordBoost, 'sine', 0.12 * master);
      }
    });
  }

  public playCompanionRattle(): void {
    this.withActiveContext((ctx, now, master) => {
      // Arcane violet-gold rising summoning chime
      this.playTone(ctx, now, 0.44, 310, 860, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.1, 0.12, 587.33, 783.99, 'triangle', 0.09 * master);
      this.playTone(ctx, now + 0.24, 0.14, 783.99, 1046.5, 'sine', 0.1 * master);
    });
  }

  public playCompanionFusion(): void {
    this.withActiveContext((ctx, now, master) => {
      // Ascending celebratory harmonic fusion arpeggio + octave shimmer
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
      this.playTone(ctx, now, 0.09, 1180, 1480, 'sine', 0.11 * master);
      this.playTone(ctx, now + 0.045, 0.11, 1620, 1920, 'triangle', 0.1 * master);
    });
  }

  public playChestPop(): void {
    this.withActiveContext((ctx, now, master) => {
      this.playTone(ctx, now, 0.1, 340, 620, 'triangle', 0.14 * master);
      this.playTone(ctx, now + 0.07, 0.22, 659.25, 659.25, 'sine', 0.13 * master);
      this.playTone(ctx, now + 0.13, 0.28, 987.77, 987.77, 'sine', 0.14 * master);
    });
  }

  public playCombatEvents(events: readonly CombatEvent[]): void {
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
        case 'player_blocked':
          this.playBlock(event.perfect);
          break;
        case 'player_dodged':
          this.playDodge(event.perfect);
          break;
        case 'guard_crushed':
          this.playGuardCrush();
          break;
        case 'combo_defended':
          this.playComboDefended();
          break;
        case 'counter_reflected':
          this.playCounterReflected();
          break;
        case 'counter_shattered':
          this.playArmorCracked();
          break;
        case 'player_hit':
          this.playPlayerHit();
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
