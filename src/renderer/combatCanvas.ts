import { spriteAtlas, type EnemySpriteTag } from '../assets/sprites';
import type {
  ActiveEnemy,
  BiomeId,
  BiomePalette,
  CombatEvent,
  CombatState,
  EnemyArchetype,
  Rarity,
  WeaponVisualArchetype,
} from '../engine';

export interface CanvasRenderOptions {
  biomeId?: BiomeId;
  reducedMotion?: boolean;
  highContrastTelegraphs?: boolean;
}

interface AmbientParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  phase: number;
}

const DEFAULT_BIOME_PALETTE: BiomePalette = {
  skyTop: '#070b16',
  skyMid: '#111c36',
  skyBottom: '#26314c',
  mountainColor: '#0d1527',
  groundTop: '#131926',
  groundBottom: '#080b12',
  roadColor: '#252d3f',
  roadEdgeColor: 'rgba(148, 163, 184, 0.34)',
  laneColor: 'rgba(226, 232, 240, 0.22)',
  accentColor: '#fbbf24',
};

interface FloatingText {
  text: string;
  xNorm: number;
  yNorm: number;
  vyNorm: number;
  color: string;
  scale: number;
  elapsed: number;
  duration: number;
}

interface HitParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  color: string;
  elapsed: number;
  duration: number;
}

type WeaponAnimKind = 'idle' | 'basic' | 'special' | 'ultimate' | 'block' | 'dodge';

interface WeaponAnimState {
  kind: WeaponAnimKind;
  elapsed: number;
  duration: number;
}

interface ScreenFlashState {
  color: string;
  style: 'vignette' | 'edge';
  elapsed: number;
  duration: number;
  maxAlpha: number;
}

interface DyingEnemyVfx {
  archetype: EnemyArchetype;
  elapsed: number;
  duration: number;
}

const RARITY_GLOW: Record<Rarity, string> = {
  common: '#cbd5e1',
  uncommon: '#34d399',
  rare: '#60a5fa',
  epic: '#c084fc',
  legendary: '#fbbf24',
};

/**
 * Pure Canvas 2D renderer for the first-person road perspective, enemy silhouettes,
 * high-contrast Block/Dodge telegraphs, foreground weapon viewmodel, and combat VFX.
 *
 * All draw helpers are decoupled from simulation state so Slice 0.4 can swap in
 * exported Aseprite sprite sheets cleanly.
 */
export class CombatCanvasRenderer {
  private cachedCanvas: HTMLCanvasElement | null = null;
  private cachedCtx: CanvasRenderingContext2D | null = null;
  private hitstopRemainingSec = 0;
  private outroSlowMoRemainingSec = 0;
  private shakeElapsed = 0;
  private shakeDuration = 0;
  private shakeMagnitude = 0;
  private enemyFlashRemainingSec = 0;
  private bobClock = 0;
  private weaponAnim: WeaponAnimState = { kind: 'idle', elapsed: 0, duration: 0.01 };
  private weaponAnimPunish = false;
  private screenFlash: ScreenFlashState | null = null;
  private dyingEnemy: DyingEnemyVfx | null = null;
  private enemyGhostEnemyId: string | null = null;
  private enemyGhostHpRatio = 1;
  private enemyLastHpRatio = 1;
  private enemyGhostHoldSec = 0;
  private floatingTexts: FloatingText[] = [];
  private particles: HitParticle[] = [];
  private readonly ambientParticles: AmbientParticle[] = Array.from({ length: 26 }, (_, i) => {
    const seed = (i * 9301 + 49297) % 233280;
    const r1 = seed / 233280;
    const r2 = ((seed * 7 + 131) % 233280) / 233280;
    return {
      xNorm: r1,
      yNorm: 0.14 + r2 * 0.72,
      vxNorm: (r1 - 0.5) * 0.045,
      vyNorm: -0.025 - r2 * 0.05,
      size: 1.4 + (i % 3) * 0.85,
      phase: i * 0.73,
    };
  });

  public resetVfx(): void {
    this.hitstopRemainingSec = 0;
    this.outroSlowMoRemainingSec = 0;
    this.shakeElapsed = 0;
    this.shakeDuration = 0;
    this.shakeMagnitude = 0;
    this.enemyFlashRemainingSec = 0;
    this.weaponAnim = { kind: 'idle', elapsed: 0, duration: 0.01 };
    this.screenFlash = null;
    this.dyingEnemy = null;
    this.enemyGhostEnemyId = null;
    this.enemyGhostHpRatio = 1;
    this.enemyLastHpRatio = 1;
    this.enemyGhostHoldSec = 0;
    this.floatingTexts = [];
    this.particles = [];
  }

  public isInHitstop(): boolean {
    return this.hitstopRemainingSec > 0;
  }

  public ingestEvents(events: readonly CombatEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'player_attack': {
          const animDuration =
            event.kind === 'ultimate' ? 0.36 : event.kind === 'special' ? 0.28 : 0.2;
          this.weaponAnim = { kind: event.kind, elapsed: 0, duration: animDuration };
          this.weaponAnimPunish = Boolean(event.isPunish);

          if (event.hit) {
            this.enemyFlashRemainingSec = 0.11;
            const jitterX = (Math.random() - 0.5) * 0.14;
            if (event.kind === 'ultimate') {
              this.triggerHitstop(0.06);
              this.triggerShake(9, 0.28);
              this.spawnBurst(0.5, 0.47, '#fbbf24', 18);
              this.spawnText(
                event.isPunish ? `PUNISH ULT -${event.damage}!` : `ULT -${event.damage}!`,
                0.5 + jitterX,
                0.4,
                '#fde047',
                1.32,
              );
            } else if (event.kind === 'special') {
              this.triggerHitstop(0.05);
              this.triggerShake(6.5, 0.22);
              this.spawnBurst(0.5, 0.47, event.isPunish ? '#fde047' : '#60a5fa', 14);
              this.spawnText(
                event.isPunish ? `PUNISH SPEC -${event.damage}!` : `SPECIAL -${event.damage}!`,
                0.5 + jitterX,
                0.41,
                event.isPunish ? '#fde047' : '#93c5fd',
                event.isPunish ? 1.26 : 1.18,
              );
            } else if (event.isPunish) {
              this.triggerHitstop(0.044);
              this.triggerShake(5.2, 0.16);
              this.spawnBurst(0.5, 0.48, '#fde047', 12);
              this.spawnText(
                event.crit ? `PUNISH CRIT -${event.damage}!` : `PUNISH -${event.damage}!`,
                0.5 + jitterX,
                0.41,
                '#fde047',
                1.2,
              );
            } else if (event.crit) {
              this.triggerHitstop(0.048);
              this.triggerShake(5.5, 0.18);
              this.spawnBurst(0.5, 0.48, '#fde047', 10);
              this.spawnText(`CRIT -${event.damage}!`, 0.5 + jitterX, 0.42, '#fde047', 1.15);
            } else {
              this.triggerShake(2.2, 0.1);
              this.spawnBurst(0.5, 0.48, '#e2e8f0', 5);
              this.spawnText(`-${event.damage}`, 0.5 + jitterX, 0.44, '#f8fafc', 1.0);
            }
          }
          break;
        }

        case 'player_defend_start': {
          this.weaponAnim = { kind: 'block', elapsed: 0, duration: 0.18 };
          break;
        }

        case 'player_blocked': {
          this.weaponAnim = { kind: 'block', elapsed: 0, duration: 0.26 };
          this.triggerShake(event.perfect ? 6.5 : 3.5, 0.2);
          if (event.perfect) {
            this.triggerHitstop(0.055);
          }
          this.screenFlash = {
            color: event.perfect ? '#fde047' : '#38bdf8',
            style: 'edge',
            elapsed: 0,
            duration: event.perfect ? 0.34 : 0.26,
            maxAlpha: event.perfect ? 0.58 : 0.46,
          };
          this.spawnBurst(0.5, 0.55, event.perfect ? '#fde047' : '#38bdf8', event.perfect ? 18 : 10);
          this.spawnText(
            event.perfect ? 'PERFECT PARRY!' : 'BLOCKED!',
            0.5,
            0.35,
            event.perfect ? '#fde047' : '#7dd3fc',
            event.perfect ? 1.28 : 1.08,
          );
          if (event.perfect && event.punishWindowSec) {
            this.spawnText('PUNISH x1.5!', 0.5, 0.43, '#fef08a', 1.08);
          }
          break;
        }

        case 'player_dodged': {
          this.weaponAnim = { kind: 'dodge', elapsed: 0, duration: 0.28 };
          if (event.perfect) {
            this.triggerHitstop(0.044);
          }
          this.screenFlash = {
            color: '#fb7185',
            style: 'edge',
            elapsed: 0,
            duration: 0.25,
            maxAlpha: 0.44,
          };
          this.spawnBurst(0.5, 0.52, event.perfect ? '#fef08a' : '#67e8f9', 10);
          this.spawnText(
            event.perfect ? 'PERFECT DODGE!' : 'CLEAN DODGE!',
            0.5,
            0.35,
            event.perfect ? '#fde047' : '#67e8f9',
            event.perfect ? 1.24 : 1.08,
          );
          break;
        }

        case 'guard_crushed': {
          this.triggerHitstop(0.065);
          this.triggerShake(11, 0.34);
          this.screenFlash = {
            color: '#ef4444',
            style: 'vignette',
            elapsed: 0,
            duration: 0.42,
            maxAlpha: 0.72,
          };
          this.spawnBurst(0.5, 0.56, '#f87171', 20);
          this.spawnBurst(0.5, 0.56, '#fbbf24', 12);
          this.spawnText('GUARD CRUSH!', 0.5, 0.36, '#f87171', 1.32);
          const dmgLabel =
            event.hpDamage > 0
              ? `-${event.hpDamage} HP`
              : `SHIELD -${event.shieldAbsorbed}`;
          this.spawnText(dmgLabel, 0.5, 0.64, '#fca5a5', 1.15);
          break;
        }

        case 'combo_defended': {
          this.triggerHitstop(0.05);
          this.screenFlash = {
            color: '#f5c84c',
            style: 'edge',
            elapsed: 0,
            duration: 0.36,
            maxAlpha: 0.56,
          };
          this.spawnBurst(0.5, 0.46, '#ffe793', 22);
          this.spawnBurst(0.5, 0.46, '#38bdf8', 14);
          this.spawnText('COMBO MASTER!', 0.5, 0.3, '#ffe793', 1.3);
          break;
        }

        case 'counter_reflected': {
          this.triggerHitstop(0.055);
          this.triggerShake(9.5, 0.28);
          this.screenFlash = {
            color: '#f59e0b',
            style: 'vignette',
            elapsed: 0,
            duration: 0.36,
            maxAlpha: 0.62,
          };
          this.spawnBurst(0.5, 0.52, '#f59e0b', 16);
          this.spawnBurst(0.5, 0.52, '#ef4444', 10);
          this.spawnText(`REFLECTED -${event.reflectedDamage}!`, 0.5, 0.38, '#fbbf24', 1.22);
          break;
        }

        case 'counter_shattered': {
          this.triggerHitstop(0.06);
          this.triggerShake(8, 0.24);
          this.screenFlash = {
            color: '#ffe793',
            style: 'edge',
            elapsed: 0,
            duration: 0.38,
            maxAlpha: 0.58,
          };
          this.spawnBurst(0.5, 0.45, '#ffe793', 22);
          this.spawnBurst(0.5, 0.45, '#f5c84c', 16);
          this.spawnText('COUNTER BROKEN!', 0.5, 0.32, '#ffe793', 1.28);
          break;
        }

        case 'player_hit': {
          this.triggerShake(8, 0.24);
          this.screenFlash = {
            color: '#ef4444',
            style: 'vignette',
            elapsed: 0,
            duration: 0.32,
            maxAlpha: 0.58,
          };
          const label =
            event.hpDamage > 0
              ? `-${event.hpDamage} HP`
              : `SHIELD -${event.shieldAbsorbed}`;
          this.spawnText(
            label,
            0.5,
            0.66,
            event.hpDamage > 0 ? '#f87171' : '#93c5fd',
            1.12,
          );
          break;
        }

        case 'enemy_defeated': {
          this.triggerHitstop(0.06);
          this.triggerShake(7.5, 0.26);
          this.dyingEnemy = {
            archetype: event.archetype,
            elapsed: 0,
            duration: 0.36,
          };
          this.spawnBurst(0.5, 0.46, '#fbbf24', 20);
          this.spawnText(`${event.enemyName} KO!`, 0.5, 0.34, '#fde68a', 1.2);
          break;
        }

        case 'companion_action': {
          const { action } = event;
          if (action.type === 'attack') {
            this.enemyFlashRemainingSec = 0.08;
            this.spawnBurst(0.52, 0.46, '#f87171', 6);
            this.spawnText(`PET -${action.damage}`, 0.34, 0.42, '#fca5a5', 0.92);
          } else if (action.type === 'defend') {
            this.spawnText(`+${action.shieldAmount} SHIELD`, 0.32, 0.58, '#93c5fd', 0.92);
          } else if (action.type === 'heal') {
            this.spawnText(`+${action.healAmount} HP`, 0.68, 0.6, '#6ee7b7', 0.96);
          }
          break;
        }

        case 'status_tick': {
          const jitterX = (Math.random() - 0.5) * 0.16;
          if (event.status === 'burn') {
            this.spawnBurst(0.5, 0.45, '#fb923c', 5);
            this.spawnText(`🔥 -${event.damage}`, 0.56 + jitterX, 0.43, '#fb923c', 0.92);
          } else if (event.status === 'bleed') {
            this.spawnBurst(0.5, 0.48, '#f43f5e', 7);
            this.spawnText(`🩸 -${event.damage}`, 0.44 + jitterX, 0.46, '#fb7185', 1.0);
          } else if (event.status === 'shock') {
            this.triggerHitstop(0.036);
            this.triggerShake(4.8, 0.16);
            this.spawnBurst(0.5, 0.44, '#38bdf8', 14);
            this.spawnBurst(0.5, 0.44, '#fde047', 10);
            this.spawnText(`⚡ SHOCK -${event.damage}!`, 0.5, 0.36, '#7dd3fc', 1.18);
          }
          break;
        }

        case 'wave_outro_start': {
          this.triggerHitstop(0.085);
          this.outroSlowMoRemainingSec = 0.42;
          this.triggerShake(8.5, 0.3);
          this.screenFlash = {
            color: '#fbbf24',
            style: 'edge',
            elapsed: 0,
            duration: 0.65,
            maxAlpha: 0.56,
          };
          this.spawnBurst(0.5, 0.46, '#fde047', 26);
          this.spawnBurst(0.5, 0.48, '#fb923c', 16);
          break;
        }

        case 'armor_cracked': {
          this.triggerHitstop(0.055);
          this.triggerShake(7.5, 0.24);
          this.spawnBurst(0.5, 0.45, '#38bdf8', 16);
          this.spawnBurst(0.5, 0.45, '#fde047', 10);
          this.spawnText('ARMOR CRACKED!', 0.5, 0.32, '#7dd3fc', 1.24);
          break;
        }

        case 'boss_enraged': {
          this.triggerHitstop(0.075);
          this.triggerShake(11, 0.38);
          this.screenFlash = {
            color: '#ef4444',
            style: 'edge',
            elapsed: 0,
            duration: 0.55,
            maxAlpha: 0.62,
          };
          this.spawnBurst(0.5, 0.46, '#ef4444', 22);
          this.spawnBurst(0.5, 0.46, '#fbbf24', 14);
          this.spawnText('BOSS ENRAGED!', 0.5, 0.3, '#f87171', 1.38);
          break;
        }

        case 'wave_clear':
        case 'run_victory': {
          this.screenFlash = {
            color: '#fbbf24',
            style: 'edge',
            elapsed: 0,
            duration: 0.45,
            maxAlpha: 0.42,
          };
          break;
        }

        default:
          break;
      }
    }
  }

  public updateVfx(dt: number, isMarching: boolean): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);

    if (this.hitstopRemainingSec > 0) {
      this.hitstopRemainingSec = Math.max(0, this.hitstopRemainingSec - safeDt);
      return;
    }

    let vfxDt = safeDt;
    if (this.outroSlowMoRemainingSec > 0) {
      this.outroSlowMoRemainingSec = Math.max(0, this.outroSlowMoRemainingSec - safeDt);
      vfxDt = safeDt * 0.45;
    }

    if (isMarching) {
      this.bobClock += vfxDt * 7.2;
    } else {
      this.bobClock += vfxDt * 1.8;
    }

    if (this.enemyFlashRemainingSec > 0) {
      this.enemyFlashRemainingSec = Math.max(0, this.enemyFlashRemainingSec - safeDt);
    }

    if (this.enemyGhostHoldSec > 0) {
      this.enemyGhostHoldSec = Math.max(0, this.enemyGhostHoldSec - safeDt);
    } else if (this.enemyGhostHpRatio > this.enemyLastHpRatio) {
      this.enemyGhostHpRatio = Math.max(
        this.enemyLastHpRatio,
        this.enemyGhostHpRatio - safeDt * 0.85,
      );
    }

    if (this.shakeDuration > 0) {
      this.shakeElapsed += safeDt;
      if (this.shakeElapsed >= this.shakeDuration) {
        this.shakeDuration = 0;
        this.shakeMagnitude = 0;
      }
    }

    if (this.weaponAnim.kind !== 'idle') {
      this.weaponAnim.elapsed += vfxDt;
      if (this.weaponAnim.elapsed >= this.weaponAnim.duration) {
        this.weaponAnim = { kind: 'idle', elapsed: 0, duration: 0.01 };
        this.weaponAnimPunish = false;
      }
    }

    // Advance ambient biome weather particle pool in-place (zero GC pressure)
    for (const ap of this.ambientParticles) {
      ap.xNorm += ap.vxNorm * vfxDt;
      ap.yNorm += ap.vyNorm * vfxDt;
      ap.phase += vfxDt * 3.1;
      if (ap.yNorm < 0.08) {
        ap.yNorm = 0.88;
        ap.xNorm = (ap.xNorm + 0.37) % 1;
      } else if (ap.yNorm > 0.92) {
        ap.yNorm = 0.12;
      }
      if (ap.xNorm < 0) ap.xNorm += 1;
      if (ap.xNorm > 1) ap.xNorm -= 1;
    }

    if (this.screenFlash) {
      this.screenFlash.elapsed += safeDt;
      if (this.screenFlash.elapsed >= this.screenFlash.duration) {
        this.screenFlash = null;
      }
    }

    if (this.dyingEnemy) {
      this.dyingEnemy.elapsed += vfxDt;
      if (this.dyingEnemy.elapsed >= this.dyingEnemy.duration) {
        this.dyingEnemy = null;
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.elapsed += vfxDt;
      ft.yNorm += ft.vyNorm * vfxDt;
      if (ft.elapsed >= ft.duration) {
        this.floatingTexts.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.elapsed += vfxDt;
      p.xNorm += p.vxNorm * vfxDt;
      p.yNorm += p.vyNorm * vfxDt;
      p.vyNorm += 0.55 * vfxDt;
      if (p.elapsed >= p.duration) {
        this.particles.splice(i, 1);
      }
    }
  }

  public render(
    canvas: HTMLCanvasElement,
    combat: CombatState,
    isPaused: boolean,
    biomePalette?: BiomePalette,
    options?: CanvasRenderOptions,
  ): void {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const palette = biomePalette ?? DEFAULT_BIOME_PALETTE;
    const biomeId: BiomeId = options?.biomeId ?? 'twilight_road';
    const reducedMotion = Boolean(options?.reducedMotion);
    const highContrast = Boolean(options?.highContrastTelegraphs);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backingW = Math.round(cssW * dpr);
    const backingH = Math.round(cssH * dpr);

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    if (this.cachedCanvas !== canvas) {
      this.cachedCanvas = canvas;
      this.cachedCtx = canvas.getContext('2d');
    }
    const ctx = this.cachedCtx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Apply decaying camera screen shake + dynamic combat camera lunge/sway/recoil
    const { shakeX, shakeY } = this.computeShakeOffset(reducedMotion);
    const cam = this.computeCameraMotion(cssH, reducedMotion);
    ctx.translate(cssW * 0.5 + shakeX + cam.tx, cssH * 0.5 + shakeY + cam.ty);
    if (cam.rot !== 0) ctx.rotate(cam.rot);
    if (cam.scale !== 1) ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cssW * 0.5, -cssH * 0.5);

    // 1. Sky, moon, distant horizon & 0.35x parallax silhouettes
    this.drawSkyAndHorizon(ctx, cssW, cssH, palette, biomeId, combat.roadScrollDistance);

    // 2. First-person perspective road with scrolling dashes & 5-biome roadside props
    this.drawPerspectiveRoad(ctx, cssW, cssH, combat.roadScrollDistance, palette, biomeId);

    // 2b. Ambient biome weather particles (fireflies / rising embers / citadel sparks)
    this.drawBiomeWeather(ctx, cssW, cssH, biomeId, palette, reducedMotion);

    // 3. Dying enemy knockback/collapse sprite (during brief post-KO fade)
    if (this.dyingEnemy) {
      this.drawDyingEnemySprite(ctx, cssW, cssH, this.dyingEnemy);
    }

    // 3b. Active enemy scaled along perspective road
    if (combat.enemy) {
      this.drawEnemy(
        ctx,
        cssW,
        cssH,
        combat.enemy,
        combat.player.punishWindowRemainingSec > 0,
        combat.loadout.punishDamageMultiplier,
        reducedMotion,
        highContrast,
      );

      // 4. High-contrast Block-Only / Dodge-Only telegraph emblems, rings & move label
      if (combat.enemy.phase === 'telegraph') {
        this.drawTelegraphOverlay(ctx, cssW, cssH, combat.enemy, highContrast);
      }
    }

    // 5. First-person foreground weapon rig & tapered slash trail
    this.drawWeaponViewmodel(
      ctx,
      cssW,
      cssH,
      combat.loadout.weaponArchetype,
      combat.loadout.weaponRarity,
      combat.player.defendHeld,
      combat.enemy?.phase === 'approaching',
    );

    // 6. Particles, floating combat text & edge/vignette flashes
    this.drawParticles(ctx, cssW, cssH);
    this.drawFloatingTexts(ctx, cssW, cssH);
    this.drawScreenFlash(ctx, cssW, cssH, reducedMotion);

    // 7. Bold celebratory WAVE CLEAR! outro banner during the 1.2s outro beat
    if (combat.status === 'wave_outro') {
      this.drawWaveOutroBanner(ctx, cssW, cssH, combat);
    }

    // Subtle dim overlay when paused (e.g. backpack open or manual pause)
    if (isPaused && combat.status === 'fighting') {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.25)';
      ctx.fillRect(-16, -16, cssW + 32, cssH + 32);
    }

    ctx.restore();
  }

  private triggerHitstop(durationSec: number): void {
    this.hitstopRemainingSec = Math.max(this.hitstopRemainingSec, durationSec);
  }

  private triggerShake(magnitude: number, duration: number): void {
    if (magnitude >= this.shakeMagnitude || this.shakeDuration === 0) {
      this.shakeMagnitude = magnitude;
      this.shakeDuration = duration;
      this.shakeElapsed = 0;
    }
  }

  private computeShakeOffset(reducedMotion: boolean): { shakeX: number; shakeY: number } {
    if (this.shakeDuration <= 0 || this.shakeMagnitude <= 0) {
      return { shakeX: 0, shakeY: 0 };
    }
    const t = Math.min(1, this.shakeElapsed / this.shakeDuration);
    const decay = (1 - t) * (1 - t);
    const motionScale = reducedMotion ? 0.25 : 1;
    const amp = this.shakeMagnitude * decay * motionScale;
    return {
      shakeX: Math.sin(this.shakeElapsed * 68) * amp,
      shakeY: Math.cos(this.shakeElapsed * 53) * amp * 0.75,
    };
  }

  private computeCameraMotion(
    h: number,
    reducedMotion: boolean,
  ): { tx: number; ty: number; scale: number; rot: number } {
    if (reducedMotion || this.weaponAnim.kind === 'idle' || this.weaponAnim.duration <= 0) {
      return { tx: 0, ty: 0, scale: 1, rot: 0 };
    }
    const t = Math.min(1, this.weaponAnim.elapsed / this.weaponAnim.duration);
    const arc = Math.sin(t * Math.PI);
    const refScale = this.getRefScale(h);

    if (
      this.weaponAnim.kind === 'basic' ||
      this.weaponAnim.kind === 'special' ||
      this.weaponAnim.kind === 'ultimate'
    ) {
      const strength =
        this.weaponAnim.kind === 'ultimate'
          ? 1.0
          : this.weaponAnim.kind === 'special'
            ? 0.75
            : 0.42;
      return {
        tx: 0,
        ty: -6.5 * strength * arc * refScale,
        scale: 1 + 0.042 * strength * arc,
        rot: 0,
      };
    }

    if (this.weaponAnim.kind === 'dodge') {
      return {
        tx: -16 * arc * refScale,
        ty: 3 * arc * refScale,
        scale: 1,
        rot: -0.022 * arc,
      };
    }

    // Block / Parry bracing recoil
    return {
      tx: 0,
      ty: 5.5 * arc * refScale,
      scale: 1 - 0.016 * arc,
      rot: 0,
    };
  }

  private spawnText(
    text: string,
    xNorm: number,
    yNorm: number,
    color: string,
    scale: number,
  ): void {
    this.floatingTexts.push({
      text,
      xNorm,
      yNorm,
      vyNorm: -0.14,
      color,
      scale,
      elapsed: 0,
      duration: 0.85,
    });
  }

  private spawnBurst(xNorm: number, yNorm: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 0.12 + Math.random() * 0.24;
      this.particles.push({
        xNorm,
        yNorm,
        vxNorm: Math.cos(angle) * speed,
        vyNorm: Math.sin(angle) * speed - 0.08,
        size: 2.2 + Math.random() * 2.8,
        color,
        elapsed: 0,
        duration: 0.34 + Math.random() * 0.22,
      });
    }
  }

  /**
   * Computes a viewport-height-based reference scale (capped cleanly for large displays)
   * so enemy size, road perspective, telegraph rings, and weapon rig preserve strict
   * gameplay parity across phones, tablets, and widescreen desktop monitors.
   */
  private getRefScale(h: number): number {
    return Math.min(1.45, Math.max(0.75, h / 640));
  }

  private drawSkyAndHorizon(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: BiomePalette,
    biomeId: BiomeId,
    scrollDistance: number,
  ): void {
    const horizonY = h * 0.36;
    const refScale = this.getRefScale(h);
    const cx = w * 0.5;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, palette.skyTop);
    skyGrad.addColorStop(0.55, palette.skyMid);
    skyGrad.addColorStop(1, palette.skyBottom);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-16, -16, w + 32, horizonY + 20);

    // Moon / celestial disc anchored proportionally near upper-right horizon
    const moonX = cx + Math.min(w * 0.34, h * 0.38);
    const moonY = h * 0.16;
    const moonGlowR = 64 * refScale;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 4 * refScale, moonX, moonY, moonGlowR);
    moonGlow.addColorStop(0, 'rgba(226, 232, 240, 0.38)');
    moonGlow.addColorStop(0.45, `${palette.accentColor}26`);
    moonGlow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonGlowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 13 * refScale, 0, Math.PI * 2);
    ctx.fill();

    // Distant jagged mountain range spanning full viewport width
    ctx.fillStyle = palette.mountainColor;
    ctx.beginPath();
    ctx.moveTo(-16, horizonY);
    const peaks = [
      [0.08, 0.06],
      [0.19, 0.03],
      [0.31, 0.085],
      [0.44, 0.04],
      [0.56, 0.09],
      [0.7, 0.035],
      [0.83, 0.075],
      [0.94, 0.045],
    ];
    for (const [xFrac, yFrac] of peaks) {
      ctx.lineTo(w * xFrac, horizonY - h * yFrac);
    }
    ctx.lineTo(w + 16, horizonY);
    ctx.closePath();
    ctx.fill();

    // 0.35x parallax midground biome silhouettes (treeline / volcanic spires / citadel buttresses)
    const parallaxPhase = (scrollDistance * 0.35) % 1;
    ctx.save();
    ctx.fillStyle = palette.groundBottom;
    ctx.globalAlpha = 0.72;
    const silhouetteCount = 6;
    for (let i = 0; i < silhouetteCount; i++) {
      const slot = (i + parallaxPhase) / silhouetteCount;
      const spread = (0.14 + slot * 0.42) * w;
      const hFrac = 0.03 + slot * 0.055;
      const silH = h * hFrac;
      const silW = (10 + slot * 26) * refScale;

      for (const dir of [-1, 1]) {
        const sx = cx + dir * spread;
        ctx.beginPath();
        if (biomeId === 'iron_citadel') {
          // Pointed citadel tower spires
          ctx.moveTo(sx - silW * 0.45, horizonY);
          ctx.lineTo(sx - silW * 0.45, horizonY - silH * 0.72);
          ctx.lineTo(sx, horizonY - silH * 1.15);
          ctx.lineTo(sx + silW * 0.45, horizonY - silH * 0.72);
          ctx.lineTo(sx + silW * 0.45, horizonY);
        } else if (biomeId === 'ashen_wastes') {
          // Jagged basalt crags
          ctx.moveTo(sx - silW * 0.6, horizonY);
          ctx.lineTo(sx - silW * 0.15, horizonY - silH * 1.1);
          ctx.lineTo(sx + silW * 0.25, horizonY - silH * 0.65);
          ctx.lineTo(sx + silW * 0.6, horizonY);
        } else {
          // Pine & ruin treeline
          ctx.moveTo(sx - silW * 0.5, horizonY);
          ctx.lineTo(sx, horizonY - silH);
          ctx.lineTo(sx + silW * 0.5, horizonY);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // Ground plane
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    groundGrad.addColorStop(0, palette.groundTop);
    groundGrad.addColorStop(0.55, palette.groundTop);
    groundGrad.addColorStop(1, palette.groundBottom);
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-16, horizonY, w + 32, h - horizonY + 20);
  }

  private drawBiomeWeather(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    biomeId: BiomeId,
    palette: BiomePalette,
    reducedMotion: boolean,
  ): void {
    const refScale = this.getRefScale(h);
    const count = reducedMotion ? 8 : this.ambientParticles.length;
    ctx.save();
    for (let i = 0; i < count; i++) {
      const p = this.ambientParticles[i];
      const sway = Math.sin(p.phase) * (biomeId === 'twilight_road' ? 14 : 6) * refScale;
      const px = p.xNorm * w + sway;
      const py = p.yNorm * h;
      const twinkle = 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase * 1.4));

      ctx.globalAlpha = reducedMotion ? twinkle * 0.5 : twinkle;
      if (biomeId === 'blighted_mire') {
        // Drifting toxic emerald & violet swamp spores
        ctx.fillStyle = i % 3 === 0 ? '#c084fc' : '#34d399';
        ctx.beginPath();
        ctx.arc(px + Math.cos(p.phase) * 6 * refScale, py, p.size * 1.2 * refScale, 0, Math.PI * 2);
        ctx.fill();
      } else if (biomeId === 'ashen_wastes') {
        ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#fde047';
        ctx.fillRect(px, py, p.size * 1.3 * refScale, p.size * 1.8 * refScale);
      } else if (biomeId === 'frostspire_keep') {
        // Diagonal driving snow streaks
        ctx.strokeStyle = i % 2 === 0 ? '#e0f2fe' : '#7dd3fc';
        ctx.lineWidth = Math.max(1.2, p.size * 0.7 * refScale);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 6 * refScale, py + 7 * refScale);
        ctx.stroke();
      } else if (biomeId === 'iron_citadel') {
        ctx.fillStyle = i % 2 === 0 ? '#d8b4fe' : '#94a3b8';
        ctx.fillRect(px, py, p.size * 0.9 * refScale, p.size * 2.4 * refScale);
      } else {
        ctx.fillStyle = i % 3 === 0 ? '#7dd3fc' : palette.accentColor;
        ctx.beginPath();
        ctx.arc(px, py, p.size * refScale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawPerspectiveRoad(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scrollDistance: number,
    palette: BiomePalette,
    biomeId: BiomeId,
  ): void {
    const cx = w * 0.5;
    const horizonY = h * 0.36;
    const bottomY = h + 8;
    const refScale = this.getRefScale(h);

    // Height-proportional road width prevents widescreen stretching and expands side scenery
    const topHalfW = Math.min(w * 0.11, h * 0.055);
    const bottomHalfW = Math.min(w * 0.62, h * 0.36);

    // Road trapezoid body
    const roadGrad = ctx.createLinearGradient(0, horizonY, 0, bottomY);
    roadGrad.addColorStop(0, palette.groundTop);
    roadGrad.addColorStop(0.45, palette.roadColor);
    roadGrad.addColorStop(1, palette.groundBottom);

    ctx.fillStyle = roadGrad;
    ctx.beginPath();
    ctx.moveTo(cx - topHalfW, horizonY);
    ctx.lineTo(cx + topHalfW, horizonY);
    ctx.lineTo(cx + bottomHalfW, bottomY);
    ctx.lineTo(cx - bottomHalfW, bottomY);
    ctx.closePath();
    ctx.fill();

    // Crisp road edges
    ctx.strokeStyle = palette.roadEdgeColor;
    ctx.lineWidth = Math.max(1.5, 2 * refScale);
    ctx.beginPath();
    ctx.moveTo(cx - topHalfW, horizonY);
    ctx.lineTo(cx - bottomHalfW, bottomY);
    ctx.moveTo(cx + topHalfW, horizonY);
    ctx.lineTo(cx + bottomHalfW, bottomY);
    ctx.stroke();

    // Scrolling perspective lane markers, roadside pillars & wider atmospheric silhouettes
    const segmentCount = 7;
    const phase = (scrollDistance * 2.2) % 1;

    for (let i = 0; i < segmentCount; i++) {
      const linearT = (i + phase) / segmentCount;
      const perspT = Math.pow(linearT, 2.2);
      const y = horizonY + (bottomY - horizonY) * perspT;
      const halfW = topHalfW + (bottomHalfW - topHalfW) * perspT;

      // Dashed center road stone marker
      const dashLen = (4 + perspT * 24) * refScale;
      const dashW = (1.5 + perspT * 5) * refScale;
      ctx.fillStyle = palette.laneColor;
      ctx.fillRect(cx - dashW * 0.5, y, dashW, dashLen);

      // Biome-specific roadside silhouette props (zero shadowBlur)
      const pillarH = (12 + perspT * 62) * refScale;
      const pillarW = (4 + perspT * 18) * refScale;
      const margin = (10 + perspT * 30) * refScale;
      const leftX = cx - halfW - margin - pillarW * 0.5;
      const rightX = cx + halfW + margin + pillarW * 0.5;
      this.drawBiomeRoadsideProp(ctx, leftX, y, pillarW, pillarH, perspT, biomeId, palette, -1, i % 2 === 0);
      this.drawBiomeRoadsideProp(ctx, rightX, y, pillarW, pillarH, perspT, biomeId, palette, 1, i % 2 === 0);

      // Expanded widescreen outer pine/monolith silhouettes visible on tablets & desktops
      const outerOffset = halfW + margin + pillarW + (36 + perspT * 110) * refScale;
      if (outerOffset < w * 0.55) {
        const treeH = (16 + perspT * 84) * refScale;
        const treeW = (8 + perspT * 30) * refScale;
        ctx.fillStyle = palette.mountainColor;

        // Left outer silhouette
        ctx.beginPath();
        ctx.moveTo(cx - outerOffset, y - treeH);
        ctx.lineTo(cx - outerOffset - treeW * 0.5, y);
        ctx.lineTo(cx - outerOffset + treeW * 0.5, y);
        ctx.closePath();
        ctx.fill();

        // Right outer silhouette
        ctx.beginPath();
        ctx.moveTo(cx + outerOffset, y - treeH);
        ctx.lineTo(cx + outerOffset - treeW * 0.5, y);
        ctx.lineTo(cx + outerOffset + treeW * 0.5, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawBiomeRoadsideProp(
    ctx: CanvasRenderingContext2D,
    px: number,
    baseY: number,
    propW: number,
    propH: number,
    perspT: number,
    biomeId: BiomeId,
    palette: BiomePalette,
    side: -1 | 1,
    hasAccent: boolean,
  ): void {
    const alpha = 0.48 + perspT * 0.48;
    ctx.save();
    ctx.globalAlpha = alpha;

    if (biomeId === 'blighted_mire') {
      // Twisted gnarled swamp roots & glowing toxic spore bulbs
      ctx.strokeStyle = '#141c1a';
      ctx.lineWidth = Math.max(2, propW * 0.42);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, baseY);
      ctx.quadraticCurveTo(px - side * propW * 0.7, baseY - propH * 0.48, px + side * propW * 0.35, baseY - propH * 0.92);
      ctx.stroke();

      if (hasAccent && perspT > 0.1) {
        const bulbR = Math.max(2, propW * 0.32);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.32)';
        ctx.beginPath();
        ctx.arc(px + side * propW * 0.35, baseY - propH * 0.92, bulbR * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6ee7b7';
        ctx.beginPath();
        ctx.arc(px + side * propW * 0.35, baseY - propH * 0.92, bulbR, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (biomeId === 'ashen_wastes') {
      // Jagged basalt volcanic spires with glowing orange-gold magma fissures
      ctx.fillStyle = '#180d0b';
      ctx.beginPath();
      ctx.moveTo(px - propW * 0.62, baseY);
      ctx.lineTo(px - propW * 0.25, baseY - propH * 0.65);
      ctx.lineTo(px + side * propW * 0.15, baseY - propH * 1.12);
      ctx.lineTo(px + propW * 0.58, baseY - propH * 0.45);
      ctx.lineTo(px + propW * 0.65, baseY);
      ctx.closePath();
      ctx.fill();

      if (hasAccent && perspT > 0.12) {
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = Math.max(1, propW * 0.12);
        ctx.beginPath();
        ctx.moveTo(px, baseY - propH * 0.15);
        ctx.lineTo(px - side * propW * 0.12, baseY - propH * 0.55);
        ctx.lineTo(px + side * propW * 0.08, baseY - propH * 0.88);
        ctx.stroke();
      }
    } else if (biomeId === 'frostspire_keep') {
      // Faceted glacial crystal obelisks with bright ice-cyan edge glints
      ctx.fillStyle = '#10243b';
      ctx.beginPath();
      ctx.moveTo(px - propW * 0.52, baseY);
      ctx.lineTo(px - propW * 0.34, baseY - propH * 0.78);
      ctx.lineTo(px, baseY - propH * 1.14);
      ctx.lineTo(px + propW * 0.34, baseY - propH * 0.78);
      ctx.lineTo(px + propW * 0.52, baseY);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = hasAccent ? '#7dd3fc' : 'rgba(186, 230, 253, 0.5)';
      ctx.lineWidth = Math.max(1, propW * 0.11);
      ctx.beginPath();
      ctx.moveTo(px, baseY - propH * 1.12);
      ctx.lineTo(px, baseY - propH * 0.15);
      ctx.stroke();
    } else if (biomeId === 'iron_citadel') {
      // Obsidian fortress pillars draped with dark-violet & shining gold-trimmed war banners
      ctx.fillStyle = '#120a1e';
      ctx.fillRect(px - propW * 0.48, baseY - propH, propW * 0.96, propH);
      if (hasAccent && perspT > 0.12) {
        const bannerW = propW * 0.68;
        const bannerH = propH * 0.54;
        const bannerY = baseY - propH * 0.88;
        ctx.fillStyle = '#2e154c';
        ctx.beginPath();
        ctx.moveTo(px - bannerW * 0.5, bannerY);
        ctx.lineTo(px + bannerW * 0.5, bannerY);
        ctx.lineTo(px + bannerW * 0.5, bannerY + bannerH * 0.78);
        ctx.lineTo(px, bannerY + bannerH);
        ctx.lineTo(px - bannerW * 0.5, bannerY + bannerH * 0.78);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#f5c84c';
        ctx.lineWidth = Math.max(1, propW * 0.1);
        ctx.stroke();
      }
    } else {
      // Twilight Road: obsidian lantern posts topped with warm gold-lit lanterns
      const postW = Math.max(2, propW * 0.34);
      ctx.fillStyle = '#110b1c';
      ctx.fillRect(px - postW * 0.5, baseY - propH, postW, propH);
      // Horizontal lantern crossbar extending roadward
      const armLen = propW * 0.72;
      const armX = side < 0 ? px : px - armLen;
      ctx.fillRect(armX, baseY - propH * 0.92, armLen, Math.max(1.5, postW * 0.45));

      if (hasAccent && perspT > 0.1) {
        const lx = side < 0 ? px + armLen * 0.85 : px - armLen * 0.85;
        const ly = baseY - propH * 0.82;
        const glowR = Math.max(2.5, propW * 0.42);
        ctx.fillStyle = 'rgba(245, 200, 76, 0.28)';
        ctx.beginPath();
        ctx.arc(lx, ly, glowR * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = palette.accentColor || '#ffe793';
        ctx.beginPath();
        ctx.arc(lx, ly, glowR * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private getEnemyScreenAnchor(w: number, h: number, distance: number) {
    const horizonY = h * 0.36;
    const meleeFootY = h * 0.69;
    const progress = 1 - Math.min(1, Math.max(0, distance));
    const persp = Math.pow(progress, 1.45);
    const footY = horizonY + 14 + (meleeFootY - (horizonY + 14)) * persp;
    const scale = (0.26 + persp * 0.74) * this.getRefScale(h);
    return { x: w * 0.5, footY, scale };
  }

  private drawEnemy(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    enemy: ActiveEnemy,
    isPunishActive: boolean,
    punishMultiplier: number,
    reducedMotion: boolean,
    highContrast: boolean,
  ): void {
    const { x, footY, scale } = this.getEnemyScreenAnchor(w, h, enemy.distance);
    const refScale = this.getRefScale(h);
    const strideBob =
      enemy.phase === 'approaching' ? Math.abs(Math.sin(this.bobClock * 1.4)) * 7 * scale : 0;
    const staggerOffset =
      enemy.phase === 'staggered' ? Math.sin(enemy.phaseElapsedSec * 36) * 8 * scale : 0;
    const telegraphLean =
      enemy.phase === 'telegraph'
        ? Math.sin((enemy.phaseElapsedSec / Math.max(0.01, enemy.phaseDurationSec)) * Math.PI) *
          8 *
          scale
        : 0;

    const ex = x + staggerOffset;
    const ey = footY - strideBob + telegraphLean;

    // Enraged Boss fiery crimson aura behind sprite in Phase 2
    if (enemy.isEnraged) {
      const enragePulse = 0.5 + 0.5 * Math.sin(this.bobClock * 16);
      const enrageGrad = ctx.createRadialGradient(
        ex,
        ey - 64 * scale,
        14 * scale,
        ex,
        ey - 64 * scale,
        96 * scale,
      );
      enrageGrad.addColorStop(0, `rgba(239, 68, 68, ${0.34 + enragePulse * 0.18})`);
      enrageGrad.addColorStop(0.55, `rgba(249, 115, 22, ${0.18 + enragePulse * 0.12})`);
      enrageGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = enrageGrad;
      ctx.beginPath();
      ctx.arc(ex, ey - 64 * scale, 96 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle golden shimmer aura behind enemy while Perfect Parry Punish x1.5 is active
    if (isPunishActive && enemy.distance <= 0.01) {
      const shimmerPulse = 0.5 + 0.5 * Math.sin(this.bobClock * 14);
      const auraGrad = ctx.createRadialGradient(
        ex,
        ey - 56 * scale,
        12 * scale,
        ex,
        ey - 56 * scale,
        84 * scale,
      );
      auraGrad.addColorStop(0, `rgba(253, 224, 71, ${0.26 + shimmerPulse * 0.16})`);
      auraGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(ex, ey - 56 * scale, 84 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ground contact shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.beginPath();
    ctx.ellipse(ex, footY + 4 * scale, 48 * scale, 13 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(ex, ey);
    ctx.scale(scale, scale);

    const flash = this.enemyFlashRemainingSec > 0;
    const isStaggered = enemy.phase === 'staggered';
    const enemySprite = spriteAtlas.getEnemySprite(enemy.archetype);

    if (enemySprite) {
      let tag: EnemySpriteTag = 'idle';
      let frameIndex = enemySprite.tags.idle.from;

      if (flash) {
        tag = 'hit';
        frameIndex = enemySprite.tags.hit.from;
      } else if (enemy.phase === 'telegraph') {
        tag = 'telegraph';
        const tTag = enemySprite.tags.telegraph;
        const progress = enemy.phaseElapsedSec / Math.max(0.01, enemy.phaseDurationSec);
        frameIndex = progress >= 0.48 || enemy.feintRemainingSec > 0 ? tTag.to : tTag.from;
      } else {
        const iTag = enemySprite.tags.idle;
        const span = Math.max(1, iTag.to - iTag.from + 1);
        frameIndex = iTag.from + (Math.floor(this.bobClock * 0.75) % span);
      }

      const rect = enemySprite.frames[frameIndex] ?? enemySprite.frames[0];
      const spriteDrawSize = enemy.isBoss ? 182 : 156;
      const feintJitterX =
        tag === 'telegraph' && enemy.feintRemainingSec > 0
          ? Math.sin(this.bobClock * 42) * 3.5
          : 0;

      ctx.imageSmoothingEnabled = false;
      if (isStaggered) {
        ctx.globalAlpha = 0.84;
      }
      ctx.drawImage(
        enemySprite.image,
        rect.x,
        rect.y,
        rect.w,
        rect.h,
        -spriteDrawSize * 0.5 + feintJitterX,
        -spriteDrawSize + 10,
        spriteDrawSize,
        spriteDrawSize,
      );

      // Brief 1–2 frame high-contrast hit-flash overlay on damaged enemy sprites (no shadowBlur)
      if (flash && this.enemyFlashRemainingSec > 0.04) {
        const flashAlpha = (reducedMotion ? 0.25 : 0.62) * (this.enemyFlashRemainingSec / 0.11);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.7, flashAlpha);
        ctx.drawImage(
          enemySprite.image,
          rect.x,
          rect.y,
          rect.w,
          rect.h,
          -spriteDrawSize * 0.5 + feintJitterX,
          -spriteDrawSize + 10,
          spriteDrawSize,
          spriteDrawSize,
        );
        ctx.restore();
      }
    } else {
      // Graceful procedural silhouette fallback while sprites preload
      switch (enemy.archetype) {
        case 'bandit':
        case 'stalker':
        case 'bone_slinger':
        case 'plague_alchemist':
        case 'frost_revenant':
        case 'valkyrie_lancer':
          this.drawBanditSilhouette(ctx, flash, isStaggered);
          break;
        case 'boar':
        case 'mire_hydra_boss':
          this.drawBoarSilhouette(ctx, flash, isStaggered);
          break;
        case 'brute':
        case 'shieldbearer':
        case 'magma_sentinel':
        case 'warlord_boss':
        case 'behemoth_boss':
        case 'glacier_sovereign_boss':
        case 'warden_boss':
          this.drawBruteSilhouette(ctx, flash, isStaggered);
          break;
      }
    }

    ctx.restore();

    // Subtle status-effect micro-particles orbiting/rising around afflicted enemies
    this.drawEnemyStatusMicroParticles(ctx, ex, ey, scale, enemy, reducedMotion);

    // Reflective Counter-Stance amber jagged aura + clear HOLD FIRE banner (zero shadowBlur)
    if (enemy.counterStanceRemainingSec > 0 && enemy.hp > 0) {
      ctx.save();
      const pulse = 0.55 + 0.45 * Math.sin(this.bobClock * 18);
      const auraR = (enemy.isBoss ? 72 : 56) * scale;
      const auraY = ey - (enemy.isBoss ? 68 : 54) * scale;
      const spikes = 12;

      ctx.strokeStyle = `rgba(245, 158, 11, ${0.32 + pulse * 0.25})`;
      ctx.lineWidth = 7 * scale;
      ctx.beginPath();
      for (let i = 0; i <= spikes * 2; i++) {
        const angle = (i / (spikes * 2)) * Math.PI * 2 + this.bobClock * 1.4;
        const r = i % 2 === 0 ? auraR * 1.12 : auraR * 0.92;
        const px = ex + Math.cos(angle) * r;
        const py = auraY + Math.sin(angle) * r * 1.1;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4 * scale;
      ctx.stroke();

      const bannerW = 192 * Math.max(0.85, scale);
      const bannerH = 22 * Math.max(0.85, scale);
      const bannerY = ey - (enemy.isBoss ? 172 : 152) * scale;
      ctx.fillStyle = 'rgba(120, 53, 15, 0.95)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(ex - bannerW * 0.5, bannerY, bannerW, bannerH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.font = `900 ${Math.max(9, Math.round(10 * Math.max(0.85, scale)))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('COUNTER STANCE — HOLD FIRE!', ex, bannerY + bannerH * 0.5);
      ctx.restore();
    }

    // Overhead enemy nameplate & obsidian-framed HP bar with delayed gold ghost drain
    const barW = Math.max(enemy.isBoss ? 108 : 66, (enemy.isBoss ? 168 : 124) * scale);
    const barH = Math.max(5, (enemy.isBoss ? 10 : 8) * scale);
    const barX = ex - barW * 0.5;
    const barY = ey - (enemy.isBoss ? 148 : 128) * scale;

    ctx.fillStyle = 'rgba(11, 7, 20, 0.9)';
    ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
    ctx.strokeStyle = enemy.isBoss ? 'rgba(245, 200, 76, 0.72)' : 'rgba(147, 94, 232, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX - 2, barY - 2, barW + 4, barH + 4);

    const hpRatio = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp)));
    if (this.enemyGhostEnemyId !== enemy.instanceId || reducedMotion) {
      this.enemyGhostEnemyId = enemy.instanceId;
      this.enemyGhostHpRatio = hpRatio;
      this.enemyLastHpRatio = hpRatio;
      this.enemyGhostHoldSec = 0;
    } else {
      if (hpRatio < this.enemyLastHpRatio - 0.001) {
        // Fresh damage hit: hold the ghost bar briefly before draining
        this.enemyGhostHoldSec = 0.16;
      } else if (hpRatio > this.enemyGhostHpRatio) {
        this.enemyGhostHpRatio = hpRatio;
      }
      this.enemyLastHpRatio = hpRatio;
    }
    const clampedGhostRatio = Math.max(hpRatio, Math.min(1, this.enemyGhostHpRatio));
    if (clampedGhostRatio > hpRatio + 0.004) {
      ctx.fillStyle = '#ffe793';
      ctx.fillRect(barX, barY, barW * clampedGhostRatio, barH);
    }

    ctx.fillStyle = isPunishActive
      ? '#f5c84c'
      : enemy.isEnraged
        ? '#dc2626'
        : enemy.armorIntact
          ? '#38bdf8'
          : hpRatio > 0.35
            ? '#ef4444'
            : '#f97316';
    ctx.fillRect(barX, barY, barW * hpRatio, barH);

    // Boss 50% Phase 2 enrage tick mark
    if (enemy.isBoss && !enemy.isEnraged) {
      ctx.fillStyle = '#fde047';
      ctx.fillRect(barX + barW * 0.5 - 1, barY - 1, 2, barH + 2);
    }

    ctx.font = `700 ${Math.max(9, Math.round((enemy.isBoss ? 13 : 12) * scale))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = enemy.isBoss ? '#fde047' : '#f8fafc';
    const statusSuffix = enemy.isEnraged
      ? ' • ENRAGED'
      : enemy.armorIntact
        ? ' • ARMORED'
        : '';
    ctx.fillText(`${enemy.name}${statusSuffix}`, ex, barY - 6);

    // Compact elemental status pills directly beneath enemy HP bar
    const statusPills: { text: string; bg: string; border: string; fg: string }[] = [];
    if (enemy.statuses.burnStacks > 0) {
      statusPills.push({
        text: highContrast ? `BRN${enemy.statuses.burnStacks}` : `🔥${enemy.statuses.burnStacks}`,
        bg: 'rgba(154, 52, 18, 0.94)',
        border: '#fb923c',
        fg: '#fed7aa',
      });
    }
    if (enemy.statuses.chillRemainingSec > 0) {
      statusPills.push({
        text: highContrast ? 'CHL' : '❄️',
        bg: 'rgba(14, 116, 144, 0.94)',
        border: '#67e8f9',
        fg: '#cffafe',
      });
    }
    if (enemy.statuses.bleedStacks > 0) {
      statusPills.push({
        text: highContrast ? `BLD${enemy.statuses.bleedStacks}` : `🩸${enemy.statuses.bleedStacks}`,
        bg: 'rgba(136, 19, 55, 0.94)',
        border: '#fb7185',
        fg: '#fecdd3',
      });
    }
    if (enemy.statuses.shockStacks > 0) {
      statusPills.push({
        text: highContrast ? `SHK${enemy.statuses.shockStacks}` : `⚡${enemy.statuses.shockStacks}`,
        bg: 'rgba(30, 58, 138, 0.94)',
        border: '#fde047',
        fg: '#fef08a',
      });
    }

    if (statusPills.length > 0) {
      const pillH = Math.max(14, Math.round(16 * refScale));
      const pillW = Math.max(highContrast ? 34 : 26, Math.round((highContrast ? 38 : 30) * refScale));
      const gap = 4 * refScale;
      const totalW = statusPills.length * pillW + (statusPills.length - 1) * gap;
      let cursorX = ex - totalW * 0.5;
      const pillY = barY + barH + 5;

      ctx.save();
      ctx.font = `800 ${Math.max(9, Math.round(10 * refScale))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const pill of statusPills) {
        ctx.fillStyle = pill.bg;
        ctx.strokeStyle = pill.border;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(cursorX, pillY, pillW, pillH, 999);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pill.fg;
        ctx.fillText(pill.text, cursorX + pillW * 0.5, pillY + pillH * 0.5);
        cursorX += pillW + gap;
      }
      ctx.restore();
    }

    // Crisp PUNISH pill above enemy HP bar during Perfect Parry window (lightweight multi-stroke glow)
    if (isPunishActive) {
      const pillW = 104 * refScale;
      const pillH = 20 * refScale;
      const pillX = ex - pillW * 0.5;
      const pillY = barY - 38 * refScale;

      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.34)';
      ctx.lineWidth = 5 * refScale;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 999);
      ctx.stroke();

      ctx.fillStyle = 'rgba(120, 53, 15, 0.94)';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.8 * refScale;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.font = `900 ${Math.round(10 * refScale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      ctx.fillText(`PUNISH x${punishMultiplier.toFixed(2)}!`, ex, pillY + pillH * 0.5);
      ctx.restore();
    }
  }

  private drawEnemyStatusMicroParticles(
    ctx: CanvasRenderingContext2D,
    ex: number,
    ey: number,
    scale: number,
    enemy: ActiveEnemy,
    reducedMotion: boolean,
  ): void {
    const { burnStacks, chillRemainingSec, bleedStacks, shockStacks } = enemy.statuses;
    if (burnStacks <= 0 && chillRemainingSec <= 0 && bleedStacks <= 0 && shockStacks <= 0) {
      return;
    }

    const t = this.bobClock;
    ctx.save();

    if (burnStacks > 0) {
      const n = reducedMotion ? 2 : Math.min(6, 2 + burnStacks);
      for (let i = 0; i < n; i++) {
        const phase = (t * 0.55 + i * 0.37) % 1;
        const px = ex + Math.sin(t * 2.1 + i * 2.3) * 32 * scale;
        const py = ey - (18 + phase * 94) * scale;
        ctx.globalAlpha = (1 - phase) * 0.85;
        ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#fde047';
        ctx.fillRect(px, py, 3 * scale, 3 * scale);
      }
    }

    if (chillRemainingSec > 0) {
      const n = reducedMotion ? 2 : 4;
      for (let i = 0; i < n; i++) {
        const ang = t * 0.7 + i * 1.57;
        const px = ex + Math.cos(ang) * 42 * scale;
        const py = ey - (52 + Math.sin(ang * 1.5) * 26) * scale;
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = '#a5f3fc';
        ctx.fillRect(px - 2 * scale, py - 2 * scale, 4 * scale, 4 * scale);
      }
    }

    if (bleedStacks > 0) {
      const n = reducedMotion ? 2 : Math.min(5, 1 + bleedStacks);
      for (let i = 0; i < n; i++) {
        const phase = (t * 0.65 + i * 0.43) % 1;
        const px = ex + Math.cos(i * 1.9) * 28 * scale;
        const py = ey - (78 - phase * 68) * scale;
        ctx.globalAlpha = (1 - phase) * 0.85;
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(px, py, 2.5 * scale, 4.5 * scale);
      }
    }

    if (shockStacks > 0) {
      const n = reducedMotion ? 1 : Math.min(3, shockStacks);
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = Math.max(1.2, 1.8 * scale);
      ctx.globalAlpha = 0.82;
      for (let i = 0; i < n; i++) {
        const baseAng = t * 2.4 + i * 2.1;
        const sx = ex + Math.cos(baseAng) * 34 * scale;
        const sy = ey - (58 + Math.sin(baseAng) * 28) * scale;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 7 * scale, sy - 6 * scale);
        ctx.lineTo(sx + 3 * scale, sy - 13 * scale);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawDyingEnemySprite(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    vfx: DyingEnemyVfx,
  ): void {
    const enemySprite = spriteAtlas.getEnemySprite(vfx.archetype);
    if (!enemySprite) return;

    const progress = Math.min(1, vfx.elapsed / Math.max(0.01, vfx.duration));
    const { x, footY, scale } = this.getEnemyScreenAnchor(w, h, progress * 0.14);
    const deathFrameIdx = enemySprite.tags.death.from;
    const rect = enemySprite.frames[deathFrameIdx] ?? enemySprite.frames[enemySprite.frames.length - 1];
    const spriteDrawSize = 156;

    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - progress);
    ctx.translate(x, footY - progress * 10 * scale);
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      enemySprite.image,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      -spriteDrawSize * 0.5,
      -spriteDrawSize + 10,
      spriteDrawSize,
      spriteDrawSize,
    );
    ctx.restore();
  }

  private drawBanditSilhouette(
    ctx: CanvasRenderingContext2D,
    flash: boolean,
    staggered: boolean,
  ): void {
    const primary = flash ? '#ffffff' : staggered ? '#64748b' : '#334155';
    const cloak = flash ? '#ffffff' : '#1e293b';

    // Cloak torso
    ctx.fillStyle = cloak;
    ctx.beginPath();
    ctx.moveTo(-34, 0);
    ctx.lineTo(-24, -76);
    ctx.lineTo(24, -76);
    ctx.lineTo(34, 0);
    ctx.closePath();
    ctx.fill();

    // Hood & head
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.arc(0, -88, 18, 0, Math.PI * 2);
    ctx.fill();

    // Crimson scarf band & eyes
    if (!flash) {
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(-16, -78, 32, 7);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(-8, -91, 5, 3);
      ctx.fillRect(3, -91, 5, 3);
    }

    // Raised curved bandit blade
    ctx.strokeStyle = flash ? '#ffffff' : '#cbd5e1';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, -56);
    ctx.quadraticCurveTo(54, -84, 34, -112);
    ctx.stroke();
  }

  private drawBoarSilhouette(
    ctx: CanvasRenderingContext2D,
    flash: boolean,
    staggered: boolean,
  ): void {
    const body = flash ? '#ffffff' : staggered ? '#78716c' : '#451a03';
    const ridge = flash ? '#ffffff' : '#7c2d12';

    // Hulking low body
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, -40, 48, 34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bristled spine crest
    ctx.fillStyle = ridge;
    ctx.beginPath();
    ctx.moveTo(-26, -68);
    ctx.lineTo(-10, -86);
    ctx.lineTo(6, -72);
    ctx.lineTo(20, -84);
    ctx.lineTo(30, -64);
    ctx.closePath();
    ctx.fill();

    // Snout & glowing eyes
    if (!flash) {
      ctx.fillStyle = '#292524';
      ctx.beginPath();
      ctx.ellipse(0, -30, 18, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(-16, -48, 4.5, 0, Math.PI * 2);
      ctx.arc(16, -48, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Twin curved ivory tusks
    ctx.strokeStyle = flash ? '#ffffff' : '#fef3c7';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-16, -24);
    ctx.quadraticCurveTo(-38, -28, -32, -52);
    ctx.moveTo(16, -24);
    ctx.quadraticCurveTo(38, -28, 32, -52);
    ctx.stroke();
  }

  private drawBruteSilhouette(
    ctx: CanvasRenderingContext2D,
    flash: boolean,
    staggered: boolean,
  ): void {
    const plate = flash ? '#ffffff' : staggered ? '#64748b' : '#374151';
    const trim = flash ? '#ffffff' : '#9ca3af';

    // Massive armored pauldrons & torso
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(-48, -94, 96, 94, 14);
    ctx.fill();

    // Shoulder plates
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.arc(-44, -80, 18, 0, Math.PI * 2);
    ctx.arc(44, -80, 18, 0, Math.PI * 2);
    ctx.fill();

    // Horned iron helm
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(-20, -118, 40, 28, 8);
    ctx.fill();

    ctx.strokeStyle = trim;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-18, -108);
    ctx.lineTo(-36, -124);
    ctx.moveTo(18, -108);
    ctx.lineTo(36, -124);
    ctx.stroke();

    if (!flash) {
      ctx.fillStyle = '#f97316';
      ctx.fillRect(-11, -106, 22, 4);
    }

    // Heavy spiked maul
    ctx.fillStyle = flash ? '#ffffff' : '#1f2937';
    ctx.fillRect(46, -116, 12, 92);
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.roundRect(34, -128, 36, 24, 6);
    ctx.fill();
  }

  private drawShieldLockEmblem(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    refScale: number,
    isFeinting: boolean,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(refScale, refScale);

    // Shield polygon (cyan fill + crisp gold border)
    ctx.fillStyle = isFeinting ? 'rgba(245, 158, 11, 0.92)' : 'rgba(14, 116, 144, 0.92)';
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(12, -9);
    ctx.lineTo(10, 4);
    ctx.lineTo(0, 14);
    ctx.lineTo(-10, 4);
    ctx.lineTo(-12, -9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner lock emblem
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -3.5, 3.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.roundRect(-4.5, -3.5, 9, 7.5, 1.5);
    ctx.fill();

    ctx.restore();
  }

  private drawShatteredShieldEmblem(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    refScale: number,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(refScale, refScale);

    // Left shattered half
    ctx.fillStyle = 'rgba(153, 27, 27, 0.94)';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-2, -14);
    ctx.lineTo(-12, -9);
    ctx.lineTo(-10, 4);
    ctx.lineTo(-2, 13);
    ctx.lineTo(-4, 2);
    ctx.lineTo(-1, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right shattered half (slightly offset outward to read as broken/unblockable)
    ctx.beginPath();
    ctx.moveTo(3, -13);
    ctx.lineTo(13, -8);
    ctx.lineTo(11, 5);
    ctx.lineTo(3, 14);
    ctx.lineTo(1, 3);
    ctx.lineTo(4, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright crimson-white crack slash through center
    ctx.strokeStyle = '#fecdd3';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-7, -12);
    ctx.lineTo(1, -2);
    ctx.lineTo(-2, 3);
    ctx.lineTo(8, 13);
    ctx.stroke();

    ctx.restore();
  }

  private drawTelegraphOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    enemy: ActiveEnemy,
    highContrast: boolean,
  ): void {
    const { x, footY, scale } = this.getEnemyScreenAnchor(w, h, enemy.distance);
    const refScale = this.getRefScale(h);
    const centerY = footY - 58 * scale;
    const duration = Math.max(0.01, enemy.phaseDurationSec);
    const progress = Math.min(1, enemy.phaseElapsedSec / duration);
    const remainingSec = Math.max(0, duration - enemy.phaseElapsedSec);
    const isBlockOnly = enemy.currentDefenseType === 'block_only';
    const isFeinting = enemy.feintRemainingSec > 0;
    const isSweetSpot =
      !isFeinting && (isBlockOnly ? remainingSec <= 0.18 : remainingSec <= 0.2);

    // Subtle horizontal shudder + amber flash while a heavy move holds its mid-telegraph feint
    const feintPulse = isFeinting ? 0.5 + 0.5 * Math.sin(this.bobClock * 26) : 0;
    const feintShudderX = isFeinting ? Math.sin(this.bobClock * 42) * 3.5 * refScale : 0;
    const drawX = x + feintShudderX;

    const ringColor = isFeinting ? '#f59e0b' : isBlockOnly ? '#38bdf8' : '#f43f5e';
    const accentColor = isFeinting ? '#fef08a' : isBlockOnly ? '#fde047' : '#fda4af';
    const targetRadius = 32 * refScale;
    const outerRadius = targetRadius + (1 - progress) * 46 * refScale;

    ctx.save();

    // Inner core ring: lightweight multi-stroke glow replaces costly shadowBlur on mobile GPUs
    if (isSweetSpot) {
      ctx.strokeStyle = isBlockOnly ? 'rgba(253, 224, 71, 0.38)' : 'rgba(251, 113, 133, 0.42)';
      ctx.lineWidth = 9 * refScale;
      ctx.beginPath();
      ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = isSweetSpot ? '#ffffff' : isBlockOnly ? '#fde047' : '#fb7185';
    ctx.lineWidth = (isSweetSpot ? 4.2 : isFeinting ? 3.2 : 2.8) * refScale;
    ctx.beginPath();
    ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Contracting outer ring: solid thick cyan for block_only, sharp dashed crimson for dodge_only
    if (isFeinting) {
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.26 + feintPulse * 0.24})`;
      ctx.lineWidth = 11 * refScale;
      ctx.beginPath();
      ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = isFeinting && feintPulse > 0.55 ? '#fef08a' : ringColor;
    ctx.lineWidth =
      (highContrast ? 1.35 : 1) * (isFeinting ? 5.0 : isBlockOnly ? 4.6 : 4.2) * refScale;
    if (!isBlockOnly) {
      ctx.setLineDash([10 * refScale, 6 * refScale]);
    }
    ctx.beginPath();
    ctx.arc(drawX, centerY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent danger pulse fill
    ctx.fillStyle = isFeinting
      ? `rgba(245, 158, 11, ${0.18 + feintPulse * 0.22})`
      : isBlockOnly
        ? `rgba(56, 189, 248, ${0.12 + progress * 0.22})`
        : `rgba(244, 63, 94, ${0.15 + progress * 0.28})`;
    ctx.beginPath();
    ctx.arc(drawX, centerY, targetRadius, 0, Math.PI * 2);
    ctx.fill();

    // Unmistakable defense emblem centered inside/above the ring
    if (isBlockOnly) {
      this.drawShieldLockEmblem(ctx, drawX, centerY, refScale * 1.05, isFeinting);
    } else {
      this.drawShatteredShieldEmblem(ctx, drawX, centerY, refScale * 1.08);
    }

    // Combo chain or mid-approach ranged shot sub-tag above the telegraph ring
    if (enemy.isFiringApproachShot || enemy.comboStep === 1 || enemy.comboStep === 2) {
      const topLabel = enemy.isFiringApproachShot
        ? 'INCOMING SHOT'
        : `COMBO ${enemy.comboStep}/2`;
      const topW = (enemy.isFiringApproachShot ? 116 : 92) * refScale;
      const topH = 18 * refScale;
      const topY = centerY - targetRadius - topH - 10 * refScale;

      ctx.fillStyle = enemy.isFiringApproachShot
        ? 'rgba(120, 53, 15, 0.95)'
        : 'rgba(88, 28, 135, 0.95)';
      ctx.strokeStyle = enemy.isFiringApproachShot ? '#fbbf24' : '#e879f9';
      ctx.lineWidth = 1.8 * refScale;
      ctx.beginPath();
      ctx.roundRect(drawX - topW * 0.5, topY, topW, topH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.font = `900 ${Math.round(9.5 * refScale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = enemy.isFiringApproachShot ? '#fef08a' : '#f5d0fe';
      ctx.fillText(topLabel, drawX, topY + topH * 0.5);

      // Speeding projectile streak approaching camera during mid-approach ranged shots
      if (enemy.isFiringApproachShot && progress > 0.25) {
        const travel = Math.min(1, (progress - 0.25) / 0.75);
        const startY = centerY;
        const endY = h * 0.78;
        const projY = startY + (endY - startY) * travel;
        const projTailY = Math.max(startY, projY - 36 * refScale * (0.4 + travel));
        ctx.strokeStyle = isBlockOnly ? '#7dd3fc' : '#fda4af';
        ctx.lineWidth = (3 + travel * 4) * refScale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(drawX, projTailY);
        ctx.lineTo(drawX, projY);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(drawX, projY, (3.5 + travel * 3.5) * refScale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp explicit instruction badge (colorblind/high-contrast adds geometric ■ HOLD vs ▲ TAP markers)
    const badgeLabel = highContrast
      ? isBlockOnly
        ? '■ BLOCK • HOLD'
        : '▲ DODGE • LATE TAP'
      : isBlockOnly
        ? 'BLOCK ONLY • HOLD'
        : 'DODGE ONLY • LATE TAP';
    const badgeW = (isBlockOnly ? 152 : 172) * refScale;
    const badgeH = 24 * refScale;
    const badgeX = drawX - badgeW * 0.5;
    const badgeY = centerY + targetRadius + 12 * refScale;

    ctx.fillStyle = isBlockOnly ? 'rgba(8, 30, 48, 0.94)' : 'rgba(54, 10, 18, 0.94)';
    ctx.strokeStyle = isSweetSpot ? '#ffffff' : ringColor;
    ctx.lineWidth = 2 * refScale;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${Math.round(10.5 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isSweetSpot ? '#ffffff' : accentColor;
    ctx.fillText(badgeLabel, drawX, badgeY + badgeH * 0.5);

    // Move identity label directly beneath the defense badge
    const moveName = enemy.activeMove?.name;
    if (moveName) {
      const moveLabel = moveName.toUpperCase();
      const moveY = badgeY + badgeH + 12 * refScale;
      ctx.font = `800 ${Math.round(10 * refScale)}px system-ui, sans-serif`;
      ctx.lineWidth = 3.2 * refScale;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.strokeText(moveLabel, drawX, moveY);
      ctx.fillStyle = isFeinting ? '#fde047' : '#e2e8f0';
      ctx.fillText(moveLabel, drawX, moveY);
    }

    ctx.restore();
  }

  private drawWeaponViewmodel(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    archetype: WeaponVisualArchetype,
    rarity: Rarity | null,
    isDefendActive: boolean,
    isMarching: boolean,
  ): void {
    const cx = w * 0.5;
    const refScale = this.getRefScale(h);
    // Raise & subtly center weapon on narrow portrait viewports so it clears the right-thumb cluster
    const isMobilePortrait = w < 768;
    const baseX = isMobilePortrait
      ? cx + Math.min(w * 0.18, h * 0.22)
      : cx + Math.min(w * 0.26, h * 0.26);
    const baseY = isMobilePortrait ? h * 0.76 : h * 0.87;
    const bobX = Math.cos(this.bobClock) * (isMarching ? 7 : 2) * refScale;
    const bobY = Math.abs(Math.sin(this.bobClock)) * (isMarching ? 9 : 2.5) * refScale;

    let offsetX = bobX;
    let offsetY = bobY;
    let angle = -0.22;
    let slashArcAlpha = 0;
    let slashArcColor = '#e2e8f0';

    const t =
      this.weaponAnim.duration > 0
        ? Math.min(1, this.weaponAnim.elapsed / this.weaponAnim.duration)
        : 0;

    if (
      this.weaponAnim.kind === 'basic' ||
      this.weaponAnim.kind === 'special' ||
      this.weaponAnim.kind === 'ultimate'
    ) {
      const swing = Math.sin(t * Math.PI);
      const reach =
        this.weaponAnim.kind === 'ultimate' ? 1.45 : this.weaponAnim.kind === 'special' ? 1.2 : 1.0;
      offsetX -= swing * 96 * reach * refScale;
      offsetY -= swing * 48 * reach * refScale;
      angle = -0.22 - swing * 1.35;
      slashArcAlpha = (1 - t) * 0.85;
      slashArcColor = this.weaponAnimPunish
        ? '#fde047'
        : this.weaponAnim.kind === 'ultimate'
          ? '#fde047'
          : this.weaponAnim.kind === 'special'
            ? '#60a5fa'
            : '#f8fafc';
    } else if (isDefendActive || this.weaponAnim.kind === 'block') {
      // Raise weapon horizontally into centered defensive guard stance
      offsetX = cx - baseX;
      offsetY = -h * 0.08;
      angle = -1.42;
    } else if (this.weaponAnim.kind === 'dodge') {
      // Swift lateral evade weave
      const weave = Math.sin(t * Math.PI);
      offsetX += weave * 46 * refScale;
      offsetY += weave * 18 * refScale;
      angle = 0.25 * weave;
    }

    // Draw crisp tapered multi-stroke weapon slash trail (gold on Punish hits, zero shadowBlur)
    if (slashArcAlpha > 0.02) {
      const arcR = Math.min(w * 0.3, h * 0.2);
      const startAngle = Math.PI * (0.92 + t * 0.14);
      const endAngle = Math.PI * (1.78 - (1 - t) * 0.18);
      const baseW = (this.weaponAnim.kind === 'ultimate' ? 12 : this.weaponAnimPunish ? 9 : 6.5) * refScale;

      ctx.save();
      ctx.lineCap = 'round';
      // Wide translucent outer sweep
      ctx.strokeStyle = slashArcColor;
      ctx.globalAlpha = slashArcAlpha * 0.36;
      ctx.lineWidth = baseW * 2.1;
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, arcR, startAngle, endAngle);
      ctx.stroke();

      // Crisp inner ribbon
      ctx.globalAlpha = slashArcAlpha * 0.9;
      ctx.lineWidth = baseW;
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, arcR, startAngle + 0.06, endAngle);
      ctx.stroke();

      // Bright razor leading edge
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = slashArcAlpha * 0.85;
      ctx.lineWidth = Math.max(1.6, baseW * 0.35);
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, arcR + baseW * 0.22, startAngle + 0.14, endAngle);
      ctx.stroke();
      ctx.restore();
    }

    const glowColor = rarity ? RARITY_GLOW[rarity] : '#94a3b8';

    ctx.save();
    ctx.translate(baseX + offsetX, baseY + offsetY);
    ctx.rotate(angle);
    ctx.scale(refScale, refScale);

    // Lightweight translucent rarity aura behind weapon instead of costly shadowBlur
    if (rarity && rarity !== 'common') {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.ellipse(0, -56, 20, 62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const weaponSprite = spriteAtlas.getWeaponSprite(archetype);
    if (weaponSprite) {
      const drawSize = archetype === 'unarmed' ? 116 : 148;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        weaponSprite.image,
        -drawSize * 0.5,
        -drawSize + 24,
        drawSize,
        drawSize,
      );
      ctx.restore();
      return;
    }

    switch (archetype) {
      case 'sword': {
        // Steel blade
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(-7, 0);
        ctx.lineTo(-5, -108);
        ctx.lineTo(0, -124);
        ctx.lineTo(5, -108);
        ctx.lineTo(7, 0);
        ctx.closePath();
        ctx.fill();

        // Rarity fuller highlight
        ctx.fillStyle = glowColor;
        ctx.fillRect(-2, -102, 4, 88);

        // Crossguard & leather grip
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-22, -4, 44, 8);
        ctx.fillStyle = '#451a03';
        ctx.fillRect(-5, 4, 10, 26);
        break;
      }

      case 'axe': {
        // Oak haft
        ctx.fillStyle = '#78350f';
        ctx.fillRect(-5, -108, 10, 134);

        // Double-bevel crescent battle axe head
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(-6, -72);
        ctx.quadraticCurveTo(-44, -92, -32, -124);
        ctx.lineTo(-6, -110);
        ctx.lineTo(6, -110);
        ctx.lineTo(32, -124);
        ctx.quadraticCurveTo(44, -92, 6, -72);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = glowColor;
        ctx.lineWidth = 3;
        ctx.stroke();
        break;
      }

      case 'dagger': {
        // Twin-edge curved dagger
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.quadraticCurveTo(-12, -52, 2, -88);
        ctx.quadraticCurveTo(10, -48, 6, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = glowColor;
        ctx.fillRect(-14, -3, 28, 6);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-4, 3, 8, 22);
        break;
      }

      case 'warhammer': {
        // Heavy steel-bound haft
        ctx.fillStyle = '#5c3a24';
        ctx.fillRect(-6, -104, 12, 130);

        // Massive double-faced iron hammerhead
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.roundRect(-34, -124, 68, 30, 5);
        ctx.fill();
        ctx.strokeStyle = glowColor;
        ctx.lineWidth = 3;
        ctx.stroke();

        // Gold center collar
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-8, -126, 16, 34);
        break;
      }

      case 'unarmed': {
        // Armored iron gauntlet
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.roundRect(-22, -52, 44, 52, 12);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Knuckle rivets
        ctx.fillStyle = '#e2e8f0';
        for (let i = -12; i <= 12; i += 8) {
          ctx.beginPath();
          ctx.arc(i, -42, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const cx = w * 0.5;
    const laneSpan = Math.min(w, h * 0.72);
    const refScale = this.getRefScale(h);

    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.elapsed / p.duration);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(cx + (p.xNorm - 0.5) * laneSpan, p.yNorm * h, p.size * refScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const cx = w * 0.5;
    const laneSpan = Math.min(w, h * 0.72);
    const refScale = this.getRefScale(h);

    for (const ft of this.floatingTexts) {
      const progress = Math.min(1, ft.elapsed / ft.duration);
      const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `900 ${Math.round(15 * ft.scale * refScale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4 * refScale;
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
      const drawX = cx + (ft.xNorm - 0.5) * laneSpan;
      const drawY = ft.yNorm * h;
      ctx.strokeText(ft.text, drawX, drawY);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, drawX, drawY);
      ctx.restore();
    }
  }

  private drawWaveOutroBanner(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    combat: CombatState,
  ): void {
    const refScale = this.getRefScale(h);
    const totalSec = 1.2;
    const elapsed = Math.max(0, totalSec - combat.outroRemainingSec);
    const progress = Math.min(1, elapsed / totalSec);

    // Snappy elastic pop-in during the first 0.2s, steady hold, subtle fade at tail
    const popT = Math.min(1, elapsed / 0.18);
    const bannerScale = 0.8 + 0.2 * (1 - Math.pow(1 - popT, 3));
    const alpha = progress > 0.88 ? Math.max(0.2, 1 - (progress - 0.88) / 0.12) : 1;

    const cy = h * 0.44;
    const ribbonH = 88 * refScale;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w * 0.5, cy);
    ctx.scale(bannerScale, bannerScale);

    // Full-width dramatic translucent dark-gold ribbon
    const ribbonGrad = ctx.createLinearGradient(-w * 0.48, 0, w * 0.48, 0);
    ribbonGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
    ribbonGrad.addColorStop(0.18, 'rgba(15, 23, 42, 0.86)');
    ribbonGrad.addColorStop(0.5, 'rgba(30, 22, 10, 0.94)');
    ribbonGrad.addColorStop(0.82, 'rgba(15, 23, 42, 0.86)');
    ribbonGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');

    ctx.fillStyle = ribbonGrad;
    ctx.fillRect(-w * 0.5, -ribbonH * 0.5, w, ribbonH);

    // Crisp gold accent lines top & bottom
    const lineGrad = ctx.createLinearGradient(-w * 0.36, 0, w * 0.36, 0);
    lineGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
    lineGrad.addColorStop(0.25, '#fbbf24');
    lineGrad.addColorStop(0.5, '#fef08a');
    lineGrad.addColorStop(0.75, '#fbbf24');
    lineGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');

    ctx.fillStyle = lineGrad;
    ctx.fillRect(-w * 0.4, -ribbonH * 0.5, w * 0.8, 2.5 * refScale);
    ctx.fillRect(-w * 0.4, ribbonH * 0.5 - 2.5 * refScale, w * 0.8, 2.5 * refScale);

    // Bold title with lightweight double-stroke gold glow (no shadowBlur)
    const headline = combat.isBossWave ? 'BOSS DEFEATED!' : 'WAVE CLEAR!';
    const subline = combat.isBossWave
      ? 'ROAD CONQUERED • +1 ASCENSION KEY'
      : `WAVE ${combat.waveNumber} COMPLETE • COLLECTING LOOT`;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(32 * refScale)}px system-ui, sans-serif`;
    ctx.lineWidth = 10 * refScale;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.3)';
    ctx.strokeText(headline, 0, -9 * refScale);
    ctx.lineWidth = 6 * refScale;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.94)';
    ctx.strokeText(headline, 0, -9 * refScale);
    ctx.fillStyle = '#fde047';
    ctx.fillText(headline, 0, -9 * refScale);

    // Sublabel
    ctx.font = `800 ${Math.round(12 * refScale)}px system-ui, sans-serif`;
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(subline, 0, 21 * refScale);

    ctx.restore();
  }

  private drawScreenFlash(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    reducedMotion: boolean,
  ): void {
    if (!this.screenFlash) return;
    const progress = Math.min(1, this.screenFlash.elapsed / this.screenFlash.duration);
    const alpha = this.screenFlash.maxAlpha * (1 - progress) * (reducedMotion ? 0.35 : 1);
    if (alpha <= 0.01) return;

    ctx.save();
    if (this.screenFlash.style === 'vignette') {
      const grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        w * 0.22,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.72,
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, this.screenFlash.color);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grad;
      ctx.fillRect(-16, -16, w + 32, h + 32);
    } else {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = this.screenFlash.color;
      ctx.lineWidth = 14;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    }
    ctx.restore();
  }
}
