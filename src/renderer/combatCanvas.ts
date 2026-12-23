import type {
  ActiveEnemy,
  CombatEvent,
  CombatState,
  Rarity,
  WeaponVisualArchetype,
} from '../engine';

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
  private hitstopRemainingSec = 0;
  private shakeElapsed = 0;
  private shakeDuration = 0;
  private shakeMagnitude = 0;
  private enemyFlashRemainingSec = 0;
  private bobClock = 0;
  private weaponAnim: WeaponAnimState = { kind: 'idle', elapsed: 0, duration: 0.01 };
  private screenFlash: ScreenFlashState | null = null;
  private floatingTexts: FloatingText[] = [];
  private particles: HitParticle[] = [];

  public resetVfx(): void {
    this.hitstopRemainingSec = 0;
    this.shakeElapsed = 0;
    this.shakeDuration = 0;
    this.shakeMagnitude = 0;
    this.enemyFlashRemainingSec = 0;
    this.weaponAnim = { kind: 'idle', elapsed: 0, duration: 0.01 };
    this.screenFlash = null;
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

          if (event.hit) {
            this.enemyFlashRemainingSec = 0.11;
            const jitterX = (Math.random() - 0.5) * 0.14;
            if (event.kind === 'ultimate') {
              this.triggerHitstop(0.06);
              this.triggerShake(9, 0.28);
              this.spawnBurst(0.5, 0.47, '#fbbf24', 18);
              this.spawnText(`ULT -${event.damage}!`, 0.5 + jitterX, 0.4, '#fde047', 1.3);
            } else if (event.kind === 'special') {
              this.triggerHitstop(0.05);
              this.triggerShake(6.5, 0.22);
              this.spawnBurst(0.5, 0.47, '#60a5fa', 12);
              this.spawnText(`SPECIAL -${event.damage}!`, 0.5 + jitterX, 0.41, '#93c5fd', 1.18);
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

        case 'player_blocked': {
          this.weaponAnim = { kind: 'block', elapsed: 0, duration: 0.26 };
          this.triggerShake(event.perfect ? 6 : 3.5, 0.18);
          if (event.perfect) {
            this.triggerHitstop(0.05);
          }
          this.screenFlash = {
            color: event.perfect ? '#fde047' : '#38bdf8',
            style: 'edge',
            elapsed: 0,
            duration: 0.28,
            maxAlpha: 0.52,
          };
          this.spawnBurst(0.5, 0.55, event.perfect ? '#fde047' : '#38bdf8', 12);
          this.spawnText(
            event.perfect ? 'PERFECT BLOCK!' : 'BLOCKED!',
            0.5,
            0.35,
            event.perfect ? '#fde047' : '#7dd3fc',
            event.perfect ? 1.24 : 1.08,
          );
          if (event.counterDamage > 0) {
            this.enemyFlashRemainingSec = 0.12;
            this.spawnText(`COUNTER -${event.counterDamage}`, 0.54, 0.44, '#fbbf24', 1.02);
          }
          break;
        }

        case 'player_dodged': {
          this.weaponAnim = { kind: 'dodge', elapsed: 0, duration: 0.28 };
          if (event.perfect) {
            this.triggerHitstop(0.042);
          }
          this.screenFlash = {
            color: '#38bdf8',
            style: 'edge',
            elapsed: 0,
            duration: 0.25,
            maxAlpha: 0.45,
          };
          this.spawnText(
            event.perfect ? 'PERFECT DODGE!' : 'DODGE!',
            0.5,
            0.35,
            '#67e8f9',
            event.perfect ? 1.24 : 1.08,
          );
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

        case 'wave_clear': {
          this.screenFlash = {
            color: '#fbbf24',
            style: 'edge',
            elapsed: 0,
            duration: 0.45,
            maxAlpha: 0.45,
          };
          this.spawnText('WAVE CLEAR!', 0.5, 0.36, '#fde047', 1.35);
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

    if (isMarching) {
      this.bobClock += safeDt * 7.2;
    } else {
      this.bobClock += safeDt * 1.8;
    }

    if (this.enemyFlashRemainingSec > 0) {
      this.enemyFlashRemainingSec = Math.max(0, this.enemyFlashRemainingSec - safeDt);
    }

    if (this.shakeDuration > 0) {
      this.shakeElapsed += safeDt;
      if (this.shakeElapsed >= this.shakeDuration) {
        this.shakeDuration = 0;
        this.shakeMagnitude = 0;
      }
    }

    if (this.weaponAnim.kind !== 'idle') {
      this.weaponAnim.elapsed += safeDt;
      if (this.weaponAnim.elapsed >= this.weaponAnim.duration) {
        this.weaponAnim = { kind: 'idle', elapsed: 0, duration: 0.01 };
      }
    }

    if (this.screenFlash) {
      this.screenFlash.elapsed += safeDt;
      if (this.screenFlash.elapsed >= this.screenFlash.duration) {
        this.screenFlash = null;
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.elapsed += safeDt;
      ft.yNorm += ft.vyNorm * safeDt;
      if (ft.elapsed >= ft.duration) {
        this.floatingTexts.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.elapsed += safeDt;
      p.xNorm += p.vxNorm * safeDt;
      p.yNorm += p.vyNorm * safeDt;
      p.vyNorm += 0.55 * safeDt;
      if (p.elapsed >= p.duration) {
        this.particles.splice(i, 1);
      }
    }
  }

  public render(canvas: HTMLCanvasElement, combat: CombatState, isPaused: boolean): void {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backingW = Math.round(cssW * dpr);
    const backingH = Math.round(cssH * dpr);

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Apply decaying camera screen shake
    const { shakeX, shakeY } = this.computeShakeOffset();
    ctx.translate(shakeX, shakeY);

    // 1. Sky, moon & distant mountain horizon
    this.drawSkyAndHorizon(ctx, cssW, cssH);

    // 2. First-person perspective road with scrolling dashes & roadside pillars
    this.drawPerspectiveRoad(ctx, cssW, cssH, combat.roadScrollDistance);

    // 3. Active enemy scaled along perspective road
    if (combat.enemy) {
      this.drawEnemy(ctx, cssW, cssH, combat.enemy);

      // 4. High-contrast Block / Dodge telegraph ring & badge
      if (combat.enemy.phase === 'telegraph') {
        this.drawTelegraphOverlay(ctx, cssW, cssH, combat.enemy);
      }
    }

    // 5. First-person foreground weapon rig
    this.drawWeaponViewmodel(
      ctx,
      cssW,
      cssH,
      combat.loadout.weaponArchetype,
      combat.loadout.weaponRarity,
      combat.player.defendActiveRemainingSec > 0,
      combat.enemy?.phase === 'approaching',
    );

    // 6. Particles, floating combat text & edge/vignette flashes
    this.drawParticles(ctx, cssW, cssH);
    this.drawFloatingTexts(ctx, cssW, cssH);
    this.drawScreenFlash(ctx, cssW, cssH);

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

  private computeShakeOffset(): { shakeX: number; shakeY: number } {
    if (this.shakeDuration <= 0 || this.shakeMagnitude <= 0) {
      return { shakeX: 0, shakeY: 0 };
    }
    const t = Math.min(1, this.shakeElapsed / this.shakeDuration);
    const decay = (1 - t) * (1 - t);
    const amp = this.shakeMagnitude * decay;
    return {
      shakeX: Math.sin(this.shakeElapsed * 68) * amp,
      shakeY: Math.cos(this.shakeElapsed * 53) * amp * 0.75,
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

  private drawSkyAndHorizon(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const horizonY = h * 0.36;
    const refScale = this.getRefScale(h);
    const cx = w * 0.5;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, '#070b16');
    skyGrad.addColorStop(0.55, '#111c36');
    skyGrad.addColorStop(1, '#26314c');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-16, -16, w + 32, horizonY + 20);

    // Moon glow anchored proportionally near upper-right horizon
    const moonX = cx + Math.min(w * 0.34, h * 0.38);
    const moonY = h * 0.16;
    const moonGlowR = 64 * refScale;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 4 * refScale, moonX, moonY, moonGlowR);
    moonGlow.addColorStop(0, 'rgba(226, 232, 240, 0.38)');
    moonGlow.addColorStop(0.45, 'rgba(96, 165, 250, 0.14)');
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
    ctx.fillStyle = '#0d1527';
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

    // Ground plane
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    groundGrad.addColorStop(0, '#131926');
    groundGrad.addColorStop(0.5, '#0f141e');
    groundGrad.addColorStop(1, '#080b12');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-16, horizonY, w + 32, h - horizonY + 20);
  }

  private drawPerspectiveRoad(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scrollDistance: number,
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
    roadGrad.addColorStop(0, '#1e2638');
    roadGrad.addColorStop(0.45, '#252d3f');
    roadGrad.addColorStop(1, '#181e2c');

    ctx.fillStyle = roadGrad;
    ctx.beginPath();
    ctx.moveTo(cx - topHalfW, horizonY);
    ctx.lineTo(cx + topHalfW, horizonY);
    ctx.lineTo(cx + bottomHalfW, bottomY);
    ctx.lineTo(cx - bottomHalfW, bottomY);
    ctx.closePath();
    ctx.fill();

    // Crisp road edges
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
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
      ctx.fillStyle = `rgba(226, 232, 240, ${0.08 + perspT * 0.24})`;
      ctx.fillRect(cx - dashW * 0.5, y, dashW, dashLen);

      // Roadside stone ruin pillars / wayposts
      const pillarH = (10 + perspT * 58) * refScale;
      const pillarW = (4 + perspT * 18) * refScale;
      const margin = (10 + perspT * 30) * refScale;
      ctx.fillStyle = `rgba(15, 23, 42, ${0.45 + perspT * 0.5})`;

      // Left & right pillars
      ctx.fillRect(cx - halfW - margin - pillarW, y - pillarH, pillarW, pillarH);
      ctx.fillRect(cx + halfW + margin, y - pillarH, pillarW, pillarH);

      // Expanded widescreen outer pine/monolith silhouettes visible on tablets & desktops
      const outerOffset = halfW + margin + pillarW + (36 + perspT * 110) * refScale;
      if (outerOffset < w * 0.55) {
        const treeH = (16 + perspT * 84) * refScale;
        const treeW = (8 + perspT * 30) * refScale;
        ctx.fillStyle = `rgba(9, 15, 29, ${0.45 + perspT * 0.45})`;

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

      // Subtle warm torch / rune highlight on every second pair
      if (i % 2 === 0 && perspT > 0.12) {
        const glowR = (2 + perspT * 6) * refScale;
        ctx.fillStyle = `rgba(251, 191, 36, ${0.25 + perspT * 0.45})`;
        ctx.beginPath();
        ctx.arc(
          cx - halfW - margin - pillarW * 0.5,
          y - pillarH + glowR,
          glowR * 0.55,
          0,
          Math.PI * 2,
        );
        ctx.arc(
          cx + halfW + margin + pillarW * 0.5,
          y - pillarH + glowR,
          glowR * 0.55,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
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
  ): void {
    const { x, footY, scale } = this.getEnemyScreenAnchor(w, h, enemy.distance);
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

    // Distinct stylized placeholder silhouettes per archetype
    switch (enemy.archetype) {
      case 'bandit':
        this.drawBanditSilhouette(ctx, flash, isStaggered);
        break;
      case 'boar':
        this.drawBoarSilhouette(ctx, flash, isStaggered);
        break;
      case 'brute':
        this.drawBruteSilhouette(ctx, flash, isStaggered);
        break;
    }

    ctx.restore();

    // Overhead enemy nameplate & HP bar
    const barW = Math.max(66, 124 * scale);
    const barH = Math.max(5, 8 * scale);
    const barX = ex - barW * 0.5;
    const barY = ey - 128 * scale;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);

    const hpRatio = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp)));
    ctx.fillStyle = hpRatio > 0.35 ? '#ef4444' : '#f97316';
    ctx.fillRect(barX, barY, barW * hpRatio, barH);

    ctx.font = `700 ${Math.max(9, Math.round(12 * scale))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(enemy.name, ex, barY - 6);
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

  private drawTelegraphOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    enemy: ActiveEnemy,
  ): void {
    const { x, footY, scale } = this.getEnemyScreenAnchor(w, h, enemy.distance);
    const refScale = this.getRefScale(h);
    const centerY = footY - 58 * scale;
    const progress = Math.min(1, enemy.phaseElapsedSec / Math.max(0.01, enemy.phaseDurationSec));
    const isBlock = enemy.currentDefenseType === 'block';
    const isPerfectZone = progress >= 0.78;

    const ringColor = isBlock ? '#38bdf8' : '#fb7185';
    const accentColor = isBlock ? '#fde047' : '#fb923c';
    const targetRadius = 32 * refScale;
    const outerRadius = targetRadius + (1 - progress) * 44 * refScale;

    ctx.save();

    // Inner static impact ring
    ctx.strokeStyle = isPerfectZone ? '#ffffff' : accentColor;
    ctx.lineWidth = (isPerfectZone ? 4 : 2.5) * refScale;
    ctx.beginPath();
    ctx.arc(x, centerY, targetRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Shrinking timing ring
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 4 * refScale;
    ctx.beginPath();
    ctx.arc(x, centerY, outerRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Translucent danger pulse fill
    ctx.fillStyle = isBlock
      ? `rgba(56, 189, 248, ${0.12 + progress * 0.22})`
      : `rgba(251, 113, 133, ${0.14 + progress * 0.24})`;
    ctx.beginPath();
    ctx.arc(x, centerY, targetRadius, 0, Math.PI * 2);
    ctx.fill();

    // Crisp high-contrast label badge
    const badgeLabel = isBlock ? 'SHIELD • BLOCK' : 'EVADE • DODGE';
    const badgeW = 132 * refScale;
    const badgeH = 24 * refScale;
    const badgeX = x - badgeW * 0.5;
    const badgeY = centerY + targetRadius + 12 * refScale;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.strokeStyle = isPerfectZone ? '#ffffff' : ringColor;
    ctx.lineWidth = 2 * refScale;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.font = `800 ${Math.round(11 * refScale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isPerfectZone ? '#ffffff' : accentColor;
    ctx.fillText(badgeLabel, x, badgeY + badgeH * 0.5);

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
    const baseX = cx + Math.min(w * 0.26, h * 0.26);
    const baseY = h * 0.87;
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
      slashArcColor =
        this.weaponAnim.kind === 'ultimate'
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

    // Draw crescent slash arc on attack swings (height-scaled for widescreen parity)
    if (slashArcAlpha > 0.02) {
      ctx.save();
      ctx.strokeStyle = slashArcColor;
      ctx.globalAlpha = slashArcAlpha;
      ctx.lineWidth = (this.weaponAnim.kind === 'ultimate' ? 10 : 6) * refScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, Math.min(w * 0.3, h * 0.2), Math.PI * 0.95, Math.PI * 1.75);
      ctx.stroke();
      ctx.restore();
    }

    const glowColor = rarity ? RARITY_GLOW[rarity] : '#94a3b8';

    ctx.save();
    ctx.translate(baseX + offsetX, baseY + offsetY);
    ctx.rotate(angle);
    ctx.scale(refScale, refScale);

    ctx.shadowColor = glowColor;
    ctx.shadowBlur = rarity && rarity !== 'common' ? 14 : 4;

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

  private drawScreenFlash(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.screenFlash) return;
    const progress = Math.min(1, this.screenFlash.elapsed / this.screenFlash.duration);
    const alpha = this.screenFlash.maxAlpha * (1 - progress);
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
