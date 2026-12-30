import { sfx } from '../audio/sfx';
import type {
  BiomeId,
  BiomePalette,
  CombatEvent,
  CombatState,
  EnemyArchetype,
  EnemyAttackAnimVariant,
  Rarity,
  WeaponVisualArchetype,
} from '../engine';
import {
  createAbilityVfxState,
  drawAbilityVfxOverlay,
  drawEnemyUltimateDebuffVisuals,
  resetAbilityVfxState,
  triggerFlurrySlashVfx,
  triggerUltimateCastVfx,
  triggerWeaponSpecialVfx,
  updateAbilityVfxState,
  type AbilityVfxState,
} from './combat/abilityVfxRenderer';
import {
  advanceBossDramaTimers,
  createBossDramaState,
  drawBehindEnemyDrama,
  drawBossArenaAtmosphere,
  drawBossDramaCrest,
  getBossArrivalSettleRatio,
  resetBossDramaState,
  syncBossDramaState,
} from './combat/bossDramaRenderer';
import {
  advanceCompanionCasts,
  createCompanionCastPool,
  drawCompanionCasts,
  resetCompanionCastPool,
  spawnCompanionCast,
} from './combat/companionVfxRenderer';
import {
  CAMERA_TUNING,
  DEFAULT_BIOME_PALETTE,
  getEnemyScreenAnchor,
  getFeelConfig,
  getRefScale,
  GUARD_CLASH_TUNING,
  HITSTOP_COOLDOWN_SEC,
  HITSTOP_TUNING,
  MAX_BACKING_DPR,
  SHAKE_TUNING,
  TIMING_TUNING,
  WEAPON_FEEL_PROFILES,
} from './combat/constants';
import {
  advanceKoDissolve,
  advanceRoadAdvance,
  captureKoDissolveSnapshot,
  createKoDissolveState,
  createRoadAdvanceState,
  drawKoDissolveGhost,
  drawRoadAdvanceSpeedLines,
  getEnemyEntranceStrideTransform,
  resetKoDissolveState,
  resetRoadAdvanceState,
  resolveEnemyKoTier,
  syncRoadAdvanceOnFrame,
} from './combat/elementalVfxRenderer';
import {
  drawBossSignatureImpactVfx,
  drawEnemy,
} from './combat/enemyRenderer';
import {
  createFloatingTextState,
  drawFloatingTexts,
  drawScreenFlash,
  drawVerdictBanner,
  drawWaveOutroBanner,
  invalidateFloatingTextCaches,
  resetFloatingTextState,
  setVerdictBanner,
  spawnCoalescedFlankTick,
  spawnDamageNumber,
  updateFloatingTextState,
} from './combat/floatingText';
import {
  createAmbientParticlePool,
  createHitParticlePool,
  drawBiomeWeather,
  drawHitParticles,
  resetHitParticlePool,
  spawnBleedDroplets,
  spawnBurstParticles,
  spawnCompanionCradleParticles,
  spawnEnrageMarginEmber,
  spawnForegroundClashSparks,
  spawnKoObsidianScatter,
  spawnStreakEdgeMote,
  spawnWeaponTipMote,
  updateAmbientParticles,
  updateHitParticles,
  type HitParticlePool,
} from './combat/particles';
import {
  recordCanvasDrawSample,
  recordFrameSample,
  recordHitstopFrozenMs,
} from './combat/perfStats';
import { drawPerspectiveRoad, drawSkyAndHorizon } from './combat/roadRenderer';
import {
  advanceStreakMomentum,
  createStreakMomentumState,
  drawStreakMomentumFrame,
  resetStreakMomentumState,
  syncStreakMomentum,
} from './combat/streakMomentum';
import {
  drawApexParryFlare,
  drawTelegraphOverlay,
  type ApexParryFlareState,
  type ApexScreenSnapshot,
} from './combat/telegraphRenderer';
import type {
  AmbientParticle,
  BossDramaState,
  BossSignatureVfxState,
  CameraMotionOffset,
  CanvasRenderOptions,
  CompanionCastPool,
  EnemyGhostHpState,
  EnemyKoTier,
  ForegroundGuardState,
  KoDissolveState,
  RenderedEnemyBounds,
  RoadAdvanceState,
  ScreenFlashState,
  StreakMomentumState,
  WeaponAnimState,
} from './combat/types';
import {
  createForegroundGuardState,
  drawWeaponViewmodel,
  resetForegroundGuardState,
  resolveRaritySheenProfile,
} from './combat/weaponRenderer';

export type { CanvasRenderOptions } from './combat/types';

/**
 * Orchestrates the first-person Canvas 2D combat view: DPR/resize, cached context,
 * combat event ingestion, VFX timing, camera motion, and delegation to focused
 * rendering modules under `src/renderer/combat/`.
 */
export class CombatCanvasRenderer {
  private cachedCanvas: HTMLCanvasElement | null = null;
  private cachedCtx: CanvasRenderingContext2D | null = null;
  private hitstopRemainingSec = 0;
  private hitstopCooldownRemainingSec = 0;
  private outroSlowMoRemainingSec = 0;
  private shakeElapsed = 0;
  private shakeDuration = 0;
  private shakeMagnitude = 0;
  private enemyFlashRemainingSec = 0;
  private enemyHitAnimRemainingSec = 0;
  private enemyRecoilRemainingSec = 0;
  private enemyRecoilStrength = 1;
  private enemyStrikeAnimRemainingSec = 0;
  private lastEnemyTelegraphAnimVariant: EnemyAttackAnimVariant = 'primary';
  private lastEnemyStrikeAnimVariant: EnemyAttackAnimVariant = 'primary';
  private activeEnemyArchetype: EnemyArchetype | null = null;
  private activeEnemyBleeding = false;
  private enemyStaggerAnimRemainingSec = 0;
  private readonly bossSignatureVfx: BossSignatureVfxState = {
    active: false,
    archetype: 'warlord_boss',
    elapsed: 0,
    duration: TIMING_TUNING.bossSignatureVfxDurationSec,
  };
  private readonly abilityVfx: AbilityVfxState = createAbilityVfxState();
  private bobClock = 0;
  private sheenClockSec = 0;
  private weaponAnim: WeaponAnimState = { kind: 'idle', elapsed: 0, duration: 0.01 };
  private weaponAnimPunish = false;
  private weaponAnimCrit = false;
  private weaponAnimHit = false;
  private swingCounter = 0;
  private epicMoteAccumSec = 0;
  private lastWeaponArchetype: WeaponVisualArchetype = 'sword';
  private lastEquippedRarity: Rarity | null = null;
  private lastDefenseStreak = 0;
  private streakEdgeMoteParity = false;
  private guardBrokenGraceSec = 0;
  private wasDefendHeldLastFrame = false;
  private readonly foregroundGuard: ForegroundGuardState = createForegroundGuardState();
  private readonly streakMomentum: StreakMomentumState = createStreakMomentumState();
  private readonly bossDrama: BossDramaState = createBossDramaState();
  private readonly koDissolve: KoDissolveState = createKoDissolveState();
  private readonly roadAdvance: RoadAdvanceState = createRoadAdvanceState();
  private readonly companionCasts: CompanionCastPool = createCompanionCastPool();
  private readonly companionRosterSlots = [
    { instanceId: '', level: 1 },
    { instanceId: '', level: 1 },
    { instanceId: '', level: 1 },
  ];
  private companionRosterCount = 1;
  private readonly lastEnemyRenderSample = { frameIndex: 0, footY: 0 };
  private hasLiveEnemySnapshot = false;
  private lastLiveEnemyTier: EnemyKoTier = 'standard';
  private lastLiveEnemyX = 0;
  private lastLiveEnemyY = 0;
  private lastLiveEnemySize = 156;
  private lastLiveEnemyScale = 1;
  private reducedMotionActive = false;
  private screenFlash: ScreenFlashState | null = null;
  private enemyGhostHp: EnemyGhostHpState = {
    enemyId: null,
    ghostHpRatio: 1,
    lastHpRatio: 1,
    holdSec: 0,
  };
  private readonly floatingTextState = createFloatingTextState();
  private readonly particles: HitParticlePool = createHitParticlePool();
  private readonly ambientParticles: AmbientParticle[] = createAmbientParticlePool();
  private readonly renderedEnemyBounds: RenderedEnemyBounds = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    centerX: 0,
    scale: 1,
    hudBottomY: 0,
    hpBarTopY: 0,
    valid: false,
  };
  private readonly lastStrikeApex: ApexScreenSnapshot = {
    x: 0,
    y: 0,
    xNorm: 0.5,
    yNorm: 0.52,
    valid: false,
  };
  private readonly apexParryFlare: ApexParryFlareState = {
    active: false,
    x: 0,
    y: 0,
    perfect: true,
    heavy: false,
    elapsed: 0,
    duration: 0.22,
  };
  private lastViewportW = 640;
  private lastViewportH = 640;

  public resetVfx(): void {
    this.hitstopRemainingSec = 0;
    this.hitstopCooldownRemainingSec = 0;
    this.outroSlowMoRemainingSec = 0;
    this.shakeElapsed = 0;
    this.shakeDuration = 0;
    this.shakeMagnitude = 0;
    this.enemyFlashRemainingSec = 0;
    this.enemyHitAnimRemainingSec = 0;
    this.enemyRecoilRemainingSec = 0;
    this.enemyRecoilStrength = 1;
    this.enemyStrikeAnimRemainingSec = 0;
    this.lastEnemyTelegraphAnimVariant = 'primary';
    this.lastEnemyStrikeAnimVariant = 'primary';
    this.enemyStaggerAnimRemainingSec = 0;
    this.bossSignatureVfx.active = false;
    this.bossSignatureVfx.elapsed = 0;
    this.activeEnemyBleeding = false;
    this.hasLiveEnemySnapshot = false;
    resetAbilityVfxState(this.abilityVfx);
    resetKoDissolveState(this.koDissolve);
    resetRoadAdvanceState(this.roadAdvance);
    resetCompanionCastPool(this.companionCasts);
    this.lastStrikeApex.valid = false;
    this.apexParryFlare.active = false;
    this.apexParryFlare.elapsed = 0;
    this.weaponAnim = { kind: 'idle', elapsed: 0, duration: 0.01 };
    this.weaponAnimPunish = false;
    this.weaponAnimCrit = false;
    this.weaponAnimHit = false;
    this.swingCounter = 0;
    this.epicMoteAccumSec = 0;
    this.lastDefenseStreak = 0;
    this.streakEdgeMoteParity = false;
    this.guardBrokenGraceSec = 0;
    this.wasDefendHeldLastFrame = false;
    resetForegroundGuardState(this.foregroundGuard);
    resetStreakMomentumState(this.streakMomentum);
    resetBossDramaState(this.bossDrama);
    this.screenFlash = null;
    this.enemyGhostHp = {
      enemyId: null,
      ghostHpRatio: 1,
      lastHpRatio: 1,
      holdSec: 0,
    };
    resetFloatingTextState(this.floatingTextState);
    resetHitParticlePool(this.particles);
  }

  public isInHitstop(): boolean {
    return this.hitstopRemainingSec > 0;
  }

  public ingestEvents(events: readonly CombatEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'player_attack': {
          const profile = WEAPON_FEEL_PROFILES[event.weaponArchetype];
          const animDuration =
            event.kind === 'ultimate'
              ? Math.max(0.36, profile.swingDurationSec + 0.06)
              : event.kind === 'special'
                ? Math.max(0.28, profile.swingDurationSec)
                : profile.swingDurationSec;
          this.weaponAnim = { kind: event.kind, elapsed: 0, duration: animDuration };
          this.weaponAnimPunish = Boolean(event.isPunish);
          this.weaponAnimCrit = Boolean(event.crit);
          this.weaponAnimHit = Boolean(event.hit);
          this.swingCounter += 1;
          this.lastWeaponArchetype = event.weaponArchetype;
          const sheenBonus = resolveRaritySheenProfile(this.lastEquippedRarity).hitBurstBonus;

          if (event.hit) {
            this.enemyFlashRemainingSec = TIMING_TUNING.enemyFlashHitSec;
            this.enemyHitAnimRemainingSec = TIMING_TUNING.enemyHitAnimSec;
            this.enemyRecoilRemainingSec = TIMING_TUNING.enemyRecoilDurationSec;
            this.enemyRecoilStrength =
              event.kind === 'ultimate' || event.kind === 'special' || event.isPunish || event.crit
                ? 1.25
                : 1.0;
            const normalHitstopSec = profile.hitstopMs / 1000;
            const critHitstopSec = profile.critHitstopMs / 1000;
            const shakeScale = profile.cameraShakeScale;

            if (event.kind === 'ultimate') {
              // Class-specific ultimate_cast / flurry_hit events drive floating numbers & bursts
              const hasRichUlt = events.some(
                (e) => e.type === 'ultimate_cast' || e.type === 'flurry_hit',
              );
              if (!hasRichUlt) {
                this.triggerHitstop(Math.max(HITSTOP_TUNING.ultimate, critHitstopSec));
                this.triggerShake(
                  SHAKE_TUNING.ultimateBasePx * shakeScale,
                  SHAKE_TUNING.majorDurationSec,
                );
                spawnBurstParticles(this.particles, 0.5, 0.47, '#fbbf24', 14);
                spawnDamageNumber(
                  this.floatingTextState,
                  `⚡ ${event.damage}!`,
                  '#ffe793',
                  'major',
                );
              }
            } else if (event.kind === 'special') {
              this.triggerHitstop(Math.max(HITSTOP_TUNING.special, critHitstopSec));
              this.triggerShake(
                SHAKE_TUNING.specialBasePx * shakeScale,
                SHAKE_TUNING.normalDurationSec,
              );
              if (!events.some((e) => e.type === 'special_cast')) {
                triggerWeaponSpecialVfx(this.abilityVfx, event.weaponArchetype, event.crit);
              }
              spawnBurstParticles(
                this.particles,
                0.5,
                0.47,
                event.isPunish
                  ? '#fde047'
                  : event.weaponArchetype === 'arcane_staff'
                    ? '#c084fc'
                    : event.weaponArchetype === 'dagger'
                      ? '#34d399'
                      : '#f5c84c',
                12,
              );
              spawnDamageNumber(
                this.floatingTextState,
                `⚡ ${event.damage}!`,
                event.isPunish ? '#f5c84c' : '#ffe793',
                'major',
              );
            } else if (event.isPunish) {
              this.triggerHitstop(Math.max(HITSTOP_TUNING.punish, critHitstopSec));
              this.triggerShake(
                SHAKE_TUNING.critPunishBasePx * shakeScale,
                SHAKE_TUNING.normalDurationSec,
              );
              spawnBurstParticles(this.particles, 0.5, 0.48, '#fde047', 10);
              spawnDamageNumber(
                this.floatingTextState,
                `⚡ ${event.damage}!`,
                '#f5c84c',
                'major',
              );
            } else if (event.crit) {
              this.triggerHitstop(Math.max(HITSTOP_TUNING.crit, critHitstopSec));
              this.triggerShake(
                SHAKE_TUNING.critPunishBasePx * shakeScale,
                SHAKE_TUNING.normalDurationSec,
              );
              spawnBurstParticles(
                this.particles,
                0.5,
                0.48,
                '#fde047',
                8 + sheenBonus,
              );
              if (this.lastEquippedRarity === 'legendary') {
                spawnBurstParticles(this.particles, 0.5, 0.48, '#fffbeb', 4);
              }
              spawnDamageNumber(
                this.floatingTextState,
                `★ ${event.damage}!`,
                '#ffe793',
                'crit',
              );
            } else {
              if (normalHitstopSec > 0) {
                this.triggerHitstop(normalHitstopSec);
              }
              if (profile.normalShakePx > 0) {
                this.triggerShake(profile.normalShakePx, SHAKE_TUNING.normalDurationSec);
              }
              const burstColor =
                this.lastEquippedRarity === 'legendary'
                  ? '#ffe793'
                  : this.lastEquippedRarity === 'epic'
                    ? '#d8b4fe'
                    : event.weaponArchetype === 'arcane_staff'
                      ? '#d8b4fe'
                      : event.weaponArchetype === 'greatsword'
                        ? '#ffe793'
                        : '#e2e8f0';
              spawnBurstParticles(
                this.particles,
                0.5,
                0.48,
                burstColor,
                (event.weaponArchetype === 'dagger'
                  ? 3
                  : event.weaponArchetype === 'greatsword'
                    ? 8
                    : 5) + sheenBonus,
              );
              spawnDamageNumber(this.floatingTextState, `-${event.damage}`, '#ffffff', 'standard');
            }

            if (event.weaponArchetype === 'arcane_staff') {
              spawnBurstParticles(this.particles, 0.5, 0.45, '#c084fc', 5);
            } else if (event.weaponArchetype === 'warhammer') {
              spawnBurstParticles(this.particles, 0.5, 0.54, '#cbd5e1', 5);
            }

            // Streak-empowered gold hit sparks (+3 at 3x, +6 at 5x+) inside fixed particle pool
            if (this.lastDefenseStreak >= 3) {
              const streakSparkCount = this.lastDefenseStreak >= 5 ? 6 : 3;
              spawnBurstParticles(this.particles, 0.5, 0.47, '#ffe793', streakSparkCount);
            }
          }
          break;
        }

        case 'special_cast': {
          triggerWeaponSpecialVfx(this.abilityVfx, event.weaponArchetype, event.isCrit);
          break;
        }

        case 'ultimate_cast': {
          triggerUltimateCastVfx(this.abilityVfx, event.heroClassId);
          if (event.heroClassId === 'vanguard') {
            this.triggerHitstop(HITSTOP_TUNING.ultimate, true);
            this.triggerShake(SHAKE_TUNING.ultimateBasePx * 1.2, 0.11);
            spawnBurstParticles(this.particles, 0.5, 0.58, '#ffe793', 10);
            spawnBurstParticles(this.particles, 0.5, 0.6, '#94a3b8', 7);
            spawnDamageNumber(
              this.floatingTextState,
              `★ ${event.damage}!`,
              '#ffe793',
              'major',
            );
            setVerdictBanner(
              this.floatingTextState,
              'BASTION KNOCKDOWN!',
              '#ffe793',
              '#f5c84c',
              'rgba(68, 43, 9, 0.88)',
              2,
              0.76,
            );
          } else if (event.heroClassId === 'skirmisher') {
            setVerdictBanner(
              this.floatingTextState,
              'SHADOW FLURRY!',
              '#f5d0fe',
              '#c084fc',
              'rgba(46, 16, 101, 0.88)',
              2,
              0.74,
            );
          } else if (event.heroClassId === 'runesmith') {
            this.triggerHitstop(HITSTOP_TUNING.ultimate, true);
            this.triggerShake(SHAKE_TUNING.ultimateBasePx, SHAKE_TUNING.majorDurationSec);
            spawnBurstParticles(this.particles, 0.5, 0.46, '#38bdf8', 9);
            spawnBurstParticles(this.particles, 0.5, 0.48, '#ffe793', 7);
            spawnDamageNumber(
              this.floatingTextState,
              `⚡ ${event.damage}!`,
              '#67e8f9',
              'major',
            );
            setVerdictBanner(
              this.floatingTextState,
              'LIGHTNING SUNDER!',
              '#ffe793',
              '#38bdf8',
              'rgba(12, 54, 82, 0.9)',
              2,
              0.76,
            );
          }
          break;
        }

        case 'flurry_hit': {
          triggerFlurrySlashVfx(this.abilityVfx, event.hitIndex, event.crit);
          this.enemyFlashRemainingSec = 0.065;
          this.enemyHitAnimRemainingSec = 0.065;
          this.enemyRecoilRemainingSec = 0.065;
          this.enemyRecoilStrength = event.hitIndex >= 4 ? 1.2 : 0.72;
          if (event.hitIndex >= 4) {
            this.triggerHitstop(HITSTOP_TUNING.crit);
            this.triggerShake(SHAKE_TUNING.critPunishBasePx, SHAKE_TUNING.normalDurationSec);
          }
          spawnBleedDroplets(this.particles, 0.5, 0.48, 6, false);
          spawnDamageNumber(
            this.floatingTextState,
            `🩸 -${event.damage}`,
            event.crit ? '#ffe793' : '#fda4af',
            event.hitIndex >= 4 || event.crit ? 'crit' : 'standard',
          );
          break;
        }

        case 'enemy_damaged': {
          if (event.staggerAddedSec && event.staggerAddedSec > 0) {
            this.enemyStaggerAnimRemainingSec = Math.max(
              this.enemyStaggerAnimRemainingSec,
              TIMING_TUNING.enemyWeaponStaggerAnimSec,
            );
            spawnBurstParticles(this.particles, 0.5, 0.52, '#f5c84c', 6);
          }
          break;
        }

        case 'player_defend_start': {
          this.weaponAnim = { kind: 'block', elapsed: 0, duration: 0.18 };
          this.foregroundGuard.active = true;
          this.foregroundGuard.raiseElapsedSec = 0;
          this.foregroundGuard.decayRatio = 0;
          this.foregroundGuard.inWhiffDip = false;
          // Instant 2-hit combo re-snap when raising guard again within 0.85s of a Defend
          if (this.foregroundGuard.sinceLastDefendSec <= GUARD_CLASH_TUNING.comboReSnapWindowSec) {
            this.foregroundGuard.comboParity = this.foregroundGuard.comboParity === 0 ? 1 : 0;
            this.foregroundGuard.comboReSnapRemainingSec = GUARD_CLASH_TUNING.comboReSnapDurationSec;
          }
          break;
        }

        case 'enemy_telegraph_start': {
          this.lastEnemyTelegraphAnimVariant = event.animVariant ?? 'primary';
          if (event.animVariant === 'signature') {
            const sigColor =
              this.activeEnemyArchetype === 'mire_hydra_boss'
                ? '#34d399'
                : this.activeEnemyArchetype === 'behemoth_boss'
                  ? '#fb923c'
                  : this.activeEnemyArchetype === 'glacier_sovereign_boss'
                    ? '#67e8f9'
                    : this.activeEnemyArchetype === 'warden_boss'
                      ? '#c084fc'
                      : '#f5c84c';
            spawnBurstParticles(this.particles, 0.5, 0.44, sigColor, 10);
          }
          break;
        }

        case 'player_blocked': {
          this.latchEnemyStrikeAnim();
          this.guardBrokenGraceSec = 0;
          const isComboFollowUp =
            this.foregroundGuard.sinceLastDefendSec <= GUARD_CLASH_TUNING.comboReSnapWindowSec;
          if (isComboFollowUp) {
            this.foregroundGuard.comboParity = this.foregroundGuard.comboParity === 0 ? 1 : 0;
            this.foregroundGuard.comboReSnapRemainingSec =
              GUARD_CLASH_TUNING.comboReSnapDurationSec;
          }
          this.foregroundGuard.sinceLastDefendSec = 0;
          this.foregroundGuard.clashHeavy = Boolean(event.heavyImpact);
          this.foregroundGuard.clashElapsedSec = 0;

          if (event.perfect) {
            const nextStreak = this.lastDefenseStreak + 1;
            this.lastDefenseStreak = nextStreak;
            this.foregroundGuard.clashKind = 'perfect';
            this.foregroundGuard.clashDurationSec = GUARD_CLASH_TUNING.perfectClashDurationSec;
            this.foregroundGuard.clashStreak = nextStreak;
          } else {
            this.lastDefenseStreak = 0;
            this.foregroundGuard.clashKind = 'early_block';
            this.foregroundGuard.clashDurationSec = GUARD_CLASH_TUNING.earlyBlockDurationSec;
            this.foregroundGuard.clashStreak = 0;
          }

          this.weaponAnim = { kind: 'block', elapsed: 0, duration: 0.22 };
          this.triggerShake(
            event.perfect ? SHAKE_TUNING.perfectParryPx : SHAKE_TUNING.normalBlockPx,
            event.perfect ? SHAKE_TUNING.impactDurationSec : SHAKE_TUNING.normalDurationSec,
          );
          if (event.perfect) {
            this.triggerHitstop(HITSTOP_TUNING.perfectParry, true);
          }
          this.screenFlash = {
            color: event.perfect ? '#fde047' : '#94a3b8',
            style: 'edge',
            elapsed: 0,
            duration: event.perfect ? 0.34 : 0.24,
            maxAlpha: event.perfect ? 0.56 : 0.36,
          };

          const burstXNorm = this.lastStrikeApex.valid ? this.lastStrikeApex.xNorm : 0.5;
          const burstYNorm = this.lastStrikeApex.valid ? this.lastStrikeApex.yNorm : 0.52;
          const flareX = this.lastStrikeApex.valid
            ? this.lastStrikeApex.x
            : this.lastViewportW * 0.5;
          const flareY = this.lastStrikeApex.valid
            ? this.lastStrikeApex.y
            : this.lastViewportH * 0.52;

          this.apexParryFlare.active = true;
          this.apexParryFlare.x = flareX;
          this.apexParryFlare.y = flareY;
          this.apexParryFlare.perfect = event.perfect;
          this.apexParryFlare.heavy = Boolean(event.heavyImpact);
          this.apexParryFlare.elapsed = 0;
          this.apexParryFlare.duration = event.perfect ? 0.22 : 0.15;

          const paritySign = this.foregroundGuard.comboParity === 1 ? 1 : -1;
          if (event.perfect) {
            spawnBurstParticles(this.particles, burstXNorm, burstYNorm, '#fde047', 12);
            if (!this.reducedMotionActive) {
              const fgCount =
                this.foregroundGuard.clashStreak >= GUARD_CLASH_TUNING.streakBoostThreshold
                  ? 16
                  : 12;
              spawnForegroundClashSparks(this.particles, 0.52, 0.72, 'perfect', fgCount, {
                paritySign,
              });
            }
          } else {
            spawnBurstParticles(this.particles, burstXNorm, burstYNorm, '#cbd5e1', 6);
            if (!this.reducedMotionActive) {
              spawnForegroundClashSparks(
                this.particles,
                0.52,
                0.73,
                'early_block',
                event.heavyImpact ? 7 : 6,
                { heavy: Boolean(event.heavyImpact), paritySign },
              );
            }
          }

          setVerdictBanner(
            this.floatingTextState,
            event.perfect ? 'PERFECT!' : 'EARLY BLOCK',
            event.perfect ? '#ffe793' : '#e2e8f0',
            event.perfect ? '#f5c84c' : '#94a3b8',
            event.perfect ? 'rgba(68, 43, 9, 0.78)' : 'rgba(22, 16, 36, 0.78)',
            event.perfect ? 2 : 1,
            event.perfect ? 0.74 : 0.58,
          );
          if (!event.perfect && event.damageTaken > 0) {
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'player_hit_right',
              'player_hp',
              '-',
              '',
              event.damageTaken,
              '#fb7185',
              'standard',
            );
          }
          break;
        }

        case 'combo_defended': {
          this.triggerHitstop(HITSTOP_TUNING.comboDefended);
          this.screenFlash = {
            color: '#f5c84c',
            style: 'edge',
            elapsed: 0,
            duration: 0.36,
            maxAlpha: 0.56,
          };
          spawnBurstParticles(this.particles, 0.5, 0.46, '#ffe793', 22);
          spawnBurstParticles(this.particles, 0.5, 0.46, '#38bdf8', 14);
          setVerdictBanner(
            this.floatingTextState,
            'COMBO MASTER!',
            '#ffe793',
            '#f5c84c',
            'rgba(68, 43, 9, 0.94)',
            2,
            0.78,
          );
          break;
        }

        case 'counter_reflected': {
          this.triggerHitstop(HITSTOP_TUNING.counterReflected);
          this.triggerShake(SHAKE_TUNING.counterReflectedPx, SHAKE_TUNING.impactDurationSec);
          this.screenFlash = {
            color: '#f59e0b',
            style: 'vignette',
            elapsed: 0,
            duration: 0.36,
            maxAlpha: 0.62,
          };
          spawnBurstParticles(this.particles, 0.5, 0.52, '#f59e0b', 16);
          spawnBurstParticles(this.particles, 0.5, 0.52, '#ef4444', 10);
          setVerdictBanner(
            this.floatingTextState,
            `COUNTER! -${event.reflectedDamage}`,
            '#ffe793',
            '#f59e0b',
            'rgba(88, 36, 10, 0.95)',
            3,
            0.74,
          );
          break;
        }

        case 'counter_shattered': {
          this.enemyStaggerAnimRemainingSec = Math.max(
            this.enemyStaggerAnimRemainingSec,
            TIMING_TUNING.enemyBreakStaggerAnimSec,
          );
          this.triggerHitstop(HITSTOP_TUNING.counterShattered);
          this.triggerShake(SHAKE_TUNING.counterShatteredPx, SHAKE_TUNING.impactDurationSec);
          this.screenFlash = {
            color: '#ffe793',
            style: 'edge',
            elapsed: 0,
            duration: 0.38,
            maxAlpha: 0.58,
          };
          spawnBurstParticles(this.particles, 0.5, 0.45, '#ffe793', 22);
          spawnBurstParticles(this.particles, 0.5, 0.45, '#f5c84c', 16);
          setVerdictBanner(
            this.floatingTextState,
            'COUNTER SHATTER!',
            '#ffe793',
            '#f5c84c',
            'rgba(68, 43, 9, 0.74)',
            2,
            0.74,
          );
          break;
        }

        case 'player_hit': {
          this.latchEnemyStrikeAnim();
          this.lastDefenseStreak = 0;
          const hadGuardAttempt =
            this.foregroundGuard.inWhiffDip ||
            this.foregroundGuard.active ||
            this.guardBrokenGraceSec > 0;
          this.guardBrokenGraceSec = 0;
          this.foregroundGuard.active = false;
          if (hadGuardAttempt) {
            this.foregroundGuard.clashKind = 'guard_shatter';
            this.foregroundGuard.clashElapsedSec = 0;
            this.foregroundGuard.clashDurationSec = GUARD_CLASH_TUNING.guardShatterDropDurationSec;
            this.foregroundGuard.clashHeavy = true;
            this.foregroundGuard.clashStreak = 0;
            if (!this.reducedMotionActive) {
              spawnForegroundClashSparks(this.particles, 0.52, 0.74, 'guard_shatter', 8);
            }
          }
          this.triggerShake(SHAKE_TUNING.playerHitPx, SHAKE_TUNING.impactDurationSec);
          this.screenFlash = {
            color: '#ef4444',
            style: 'vignette',
            elapsed: 0,
            duration: 0.32,
            maxAlpha: 0.58,
          };
          if (event.hpDamage > 0) {
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'player_hit_right',
              'player_hp',
              '-',
              '',
              event.hpDamage,
              '#fb7185',
              'standard',
            );
          }
          if (event.shieldAbsorbed > 0) {
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'player_hit_right',
              'player_shd',
              'SHD -',
              '',
              event.shieldAbsorbed,
              '#67e8f9',
              'micro',
            );
          }
          break;
        }

        case 'enemy_defeated': {
          const koTier = resolveEnemyKoTier(
            event.archetype,
            event.enemyName,
            event.archetype.endsWith('_boss'),
            this.lastLiveEnemyTier === 'champion',
          );
          const isBossArchetype = koTier === 'boss';
          this.triggerHitstop(
            isBossArchetype ? HITSTOP_TUNING.bossDefeated : HITSTOP_TUNING.enemyDefeated,
            isBossArchetype,
          );
          this.triggerShake(
            isBossArchetype ? SHAKE_TUNING.bossDefeatedPx : SHAKE_TUNING.enemyDefeatedPx,
            SHAKE_TUNING.impactDurationSec,
          );
          this.enemyHitAnimRemainingSec = 0;
          this.enemyRecoilRemainingSec = 0;
          this.enemyStrikeAnimRemainingSec = 0;
          this.enemyStaggerAnimRemainingSec = 0;
          captureKoDissolveSnapshot(this.koDissolve, {
            archetype: event.archetype,
            tier: koTier,
            frameIndex: this.lastEnemyRenderSample.frameIndex,
            x: this.lastLiveEnemyX,
            y: this.lastLiveEnemyY,
            size: this.lastLiveEnemySize,
            footY: this.lastEnemyRenderSample.footY,
            scale: this.lastLiveEnemyScale,
            viewportW: this.lastViewportW,
            viewportH: this.lastViewportH,
            hasLiveSnapshot:
              this.hasLiveEnemySnapshot && this.activeEnemyArchetype === event.archetype,
            reducedMotion: this.reducedMotionActive,
          });
          this.hasLiveEnemySnapshot = false;
          spawnKoObsidianScatter(
            this.particles,
            0.5,
            0.5,
            koTier,
            this.reducedMotionActive,
          );
          setVerdictBanner(
            this.floatingTextState,
            `${event.enemyName.toUpperCase()} KO!`,
            '#ffe793',
            '#f5c84c',
            'rgba(26, 17, 43, 0.94)',
            2,
            0.72,
          );
          break;
        }

        case 'companion_action': {
          const { action } = event;
          let slotIndex = 0;
          let level = 1;
          for (let i = 0; i < this.companionRosterCount; i++) {
            if (this.companionRosterSlots[i].instanceId === action.companionInstanceId) {
              slotIndex = i;
              level = this.companionRosterSlots[i].level;
              break;
            }
          }
          const fallbackAnchor = getEnemyScreenAnchor(
            this.lastViewportW,
            this.lastViewportH,
            0,
          );
          const targetX = this.renderedEnemyBounds.valid
            ? this.renderedEnemyBounds.centerX
            : fallbackAnchor.x;
          const targetY = this.renderedEnemyBounds.valid
            ? this.renderedEnemyBounds.y + this.renderedEnemyBounds.height * 0.46
            : fallbackAnchor.footY - 72 * fallbackAnchor.scale;

          const castSlot = spawnCompanionCast(this.companionCasts, {
            role: action.type,
            level,
            slotIndex,
            slotCount: this.companionRosterCount,
            viewportW: this.lastViewportW,
            viewportH: this.lastViewportH,
            targetX,
            targetY,
            reducedMotion: this.reducedMotionActive,
          });

          if (action.type === 'attack') {
            // Subtle hit-flash + floating damage + arcing crimson-gold lance bolt
            this.enemyFlashRemainingSec = TIMING_TUNING.enemyFlashCompanionSec;
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'tick_left',
              'pet_atk',
              '🐾 -',
              '',
              action.damage,
              '#fda4af',
              'micro',
            );
          } else if (action.type === 'defend') {
            if (!this.reducedMotionActive) {
              const laneSpan = Math.max(1, Math.min(this.lastViewportW, this.lastViewportH * 0.72));
              const xNorm = 0.5 + (castSlot.startX - this.lastViewportW * 0.5) / laneSpan;
              const yNorm = castSlot.startY / Math.max(1, this.lastViewportH);
              spawnCompanionCradleParticles(
                this.particles,
                xNorm,
                yNorm,
                'defend',
                castSlot.level,
              );
            }
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'sustain_left',
              'sustain_shd',
              '+',
              ' SHD',
              action.shieldAmount,
              '#67e8f9',
              'micro',
            );
          } else if (action.type === 'heal') {
            if (!this.reducedMotionActive) {
              const laneSpan = Math.max(1, Math.min(this.lastViewportW, this.lastViewportH * 0.72));
              const xNorm = 0.5 + (castSlot.startX - this.lastViewportW * 0.5) / laneSpan;
              const yNorm = castSlot.startY / Math.max(1, this.lastViewportH);
              spawnCompanionCradleParticles(
                this.particles,
                xNorm,
                yNorm,
                'heal',
                castSlot.level,
              );
            }
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'sustain_left',
              'sustain_hp',
              '+',
              ' HP',
              action.healAmount,
              '#4ade80',
              'micro',
            );
          }
          break;
        }

        case 'status_tick': {
          if (event.status === 'burn') {
            spawnBurstParticles(this.particles, 0.5, 0.45, '#fb923c', 4);
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'tick_left',
              'status_burn',
              '🔥 -',
              '',
              event.damage,
              '#fb923c',
              'micro',
            );
          } else if (event.status === 'bleed') {
            spawnBurstParticles(this.particles, 0.5, 0.48, '#f43f5e', 5);
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'tick_left',
              'status_bleed',
              '🩸 -',
              '',
              event.damage,
              '#fb7185',
              'micro',
            );
          } else if (event.status === 'shock') {
            this.triggerHitstop(HITSTOP_TUNING.shockDischarge);
            this.triggerShake(SHAKE_TUNING.shockDischargePx, SHAKE_TUNING.normalDurationSec);
            spawnBurstParticles(this.particles, 0.5, 0.44, '#38bdf8', 9);
            spawnBurstParticles(this.particles, 0.5, 0.44, '#fde047', 6);
            spawnCoalescedFlankTick(
              this.floatingTextState,
              'tick_left',
              'status_shock',
              '⚡ -',
              '',
              event.damage,
              '#67e8f9',
              'standard',
            );
          }
          break;
        }

        case 'wave_outro_start': {
          this.triggerHitstop(HITSTOP_TUNING.waveOutro);
          this.outroSlowMoRemainingSec = TIMING_TUNING.outroSlowMoSec;
          this.triggerShake(SHAKE_TUNING.waveOutroPx, SHAKE_TUNING.majorDurationSec);
          this.screenFlash = {
            color: '#fbbf24',
            style: 'edge',
            elapsed: 0,
            duration: 0.65,
            maxAlpha: 0.56,
          };
          spawnBurstParticles(this.particles, 0.5, 0.46, '#fde047', 18);
          spawnBurstParticles(this.particles, 0.5, 0.48, '#fb923c', 12);
          break;
        }

        case 'armor_cracked': {
          this.enemyStaggerAnimRemainingSec = Math.max(
            this.enemyStaggerAnimRemainingSec,
            TIMING_TUNING.enemyBreakStaggerAnimSec,
          );
          this.triggerHitstop(HITSTOP_TUNING.armorCracked);
          this.triggerShake(SHAKE_TUNING.armorCrackedPx, SHAKE_TUNING.impactDurationSec);
          spawnBurstParticles(this.particles, 0.5, 0.45, '#38bdf8', 12);
          spawnBurstParticles(this.particles, 0.5, 0.45, '#fde047', 8);
          setVerdictBanner(
            this.floatingTextState,
            'ARMOR CRACKED!',
            '#67e8f9',
            '#38bdf8',
            'rgba(12, 34, 58, 0.94)',
            2,
            0.76,
          );
          break;
        }

        case 'boss_enraged': {
          this.triggerHitstop(HITSTOP_TUNING.bossEnraged);
          this.triggerShake(SHAKE_TUNING.bossEnragedPx, SHAKE_TUNING.majorDurationSec);
          this.screenFlash = {
            color: '#ef4444',
            style: 'edge',
            elapsed: 0,
            duration: 0.55,
            maxAlpha: 0.62,
          };
          spawnBurstParticles(this.particles, 0.5, 0.46, '#ef4444', 16);
          spawnBurstParticles(this.particles, 0.5, 0.46, '#fbbf24', 10);
          setVerdictBanner(
            this.floatingTextState,
            'BOSS ENRAGED!',
            '#fb7185',
            '#ef4444',
            'rgba(69, 10, 18, 0.96)',
            3,
            0.8,
          );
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
    const safeDt = Math.min(Math.max(dt, 0), TIMING_TUNING.maxVfxDt);

    if (this.hitstopRemainingSec > 0) {
      const consumedSec = Math.min(this.hitstopRemainingSec, safeDt);
      this.hitstopRemainingSec = Math.max(0, this.hitstopRemainingSec - safeDt);
      recordHitstopFrozenMs(consumedSec * 1000);
      return;
    }

    if (this.hitstopCooldownRemainingSec > 0) {
      this.hitstopCooldownRemainingSec = Math.max(0, this.hitstopCooldownRemainingSec - safeDt);
    }

    let vfxDt = safeDt;
    if (this.outroSlowMoRemainingSec > 0) {
      this.outroSlowMoRemainingSec = Math.max(0, this.outroSlowMoRemainingSec - safeDt);
      vfxDt = safeDt * TIMING_TUNING.outroSlowMoScale;
    }

    this.bobClock +=
      vfxDt * (isMarching ? TIMING_TUNING.bobSpeedMarching : TIMING_TUNING.bobSpeedIdle);
    this.sheenClockSec += vfxDt;

    if (this.enemyFlashRemainingSec > 0) {
      this.enemyFlashRemainingSec = Math.max(0, this.enemyFlashRemainingSec - safeDt);
    }
    if (this.enemyHitAnimRemainingSec > 0) {
      this.enemyHitAnimRemainingSec = Math.max(0, this.enemyHitAnimRemainingSec - vfxDt);
    }
    if (this.enemyRecoilRemainingSec > 0) {
      this.enemyRecoilRemainingSec = Math.max(0, this.enemyRecoilRemainingSec - vfxDt);
    }
    if (this.enemyStrikeAnimRemainingSec > 0) {
      this.enemyStrikeAnimRemainingSec = Math.max(0, this.enemyStrikeAnimRemainingSec - vfxDt);
    }
    if (this.enemyStaggerAnimRemainingSec > 0) {
      this.enemyStaggerAnimRemainingSec = Math.max(0, this.enemyStaggerAnimRemainingSec - vfxDt);
    }

    if (this.enemyGhostHp.holdSec > 0) {
      this.enemyGhostHp.holdSec = Math.max(0, this.enemyGhostHp.holdSec - safeDt);
    } else if (this.enemyGhostHp.ghostHpRatio > this.enemyGhostHp.lastHpRatio) {
      this.enemyGhostHp.ghostHpRatio = Math.max(
        this.enemyGhostHp.lastHpRatio,
        this.enemyGhostHp.ghostHpRatio - safeDt * TIMING_TUNING.enemyGhostDrainRate,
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
        this.weaponAnimCrit = false;
        this.weaponAnimHit = false;
      }
    }

    if (!this.reducedMotionActive) {
      updateAmbientParticles(this.ambientParticles, vfxDt);
      const sheen = resolveRaritySheenProfile(this.lastEquippedRarity);
      if (sheen.emitsTipMote) {
        this.epicMoteAccumSec += vfxDt;
        const moteInterval = sheen.rarity === 'legendary' ? 0.72 : 0.98;
        if (this.epicMoteAccumSec >= moteInterval) {
          this.epicMoteAccumSec = 0;
          spawnWeaponTipMote(
            this.particles,
            0.73,
            0.67,
            sheen.rarity === 'legendary' ? '#ffe793' : '#d8b4fe',
          );
        }
      } else {
        this.epicMoteAccumSec = 0;
      }
    }

    if (this.screenFlash) {
      this.screenFlash.elapsed += safeDt;
      if (this.screenFlash.elapsed >= this.screenFlash.duration) {
        this.screenFlash = null;
      }
    }

    advanceKoDissolve(this.koDissolve, vfxDt);
    advanceRoadAdvance(this.roadAdvance, vfxDt, this.reducedMotionActive);
    advanceCompanionCasts(
      this.companionCasts,
      vfxDt,
      this.particles,
      this.lastViewportW,
      this.lastViewportH,
      this.reducedMotionActive,
    );

    if (this.bossSignatureVfx.active) {
      this.bossSignatureVfx.elapsed += vfxDt;
      if (this.bossSignatureVfx.elapsed >= this.bossSignatureVfx.duration) {
        this.bossSignatureVfx.active = false;
      }
    }

    if (this.apexParryFlare.active) {
      this.apexParryFlare.elapsed += vfxDt;
      if (this.apexParryFlare.elapsed >= this.apexParryFlare.duration) {
        this.apexParryFlare.active = false;
      }
    }

    // Advance foreground guard raise, combo window & clash payoff timers
    this.foregroundGuard.sinceLastDefendSec = Math.min(
      10,
      this.foregroundGuard.sinceLastDefendSec + vfxDt,
    );
    if (this.foregroundGuard.active) {
      this.foregroundGuard.raiseElapsedSec += vfxDt;
    }
    if (this.foregroundGuard.comboReSnapRemainingSec > 0) {
      this.foregroundGuard.comboReSnapRemainingSec = Math.max(
        0,
        this.foregroundGuard.comboReSnapRemainingSec - vfxDt,
      );
    }
    if (this.guardBrokenGraceSec > 0) {
      this.guardBrokenGraceSec = Math.max(0, this.guardBrokenGraceSec - vfxDt);
    }
    if (this.foregroundGuard.clashKind !== 'none') {
      this.foregroundGuard.clashElapsedSec += vfxDt;
      if (this.foregroundGuard.clashElapsedSec >= this.foregroundGuard.clashDurationSec) {
        this.foregroundGuard.clashKind = 'none';
        this.foregroundGuard.clashElapsedSec = 0;
        this.foregroundGuard.clashDurationSec = 0;
      }
    }

    updateAbilityVfxState(
      this.abilityVfx,
      vfxDt,
      this.activeEnemyBleeding,
      this.reducedMotionActive,
    );

    if (advanceStreakMomentum(this.streakMomentum, vfxDt, this.reducedMotionActive)) {
      this.streakEdgeMoteParity = !this.streakEdgeMoteParity;
      spawnStreakEdgeMote(this.particles, this.streakEdgeMoteParity ? 'left' : 'right');
    }

    const dramaStep = advanceBossDramaTimers(this.bossDrama, vfxDt, this.reducedMotionActive);
    if (dramaStep.spawnEnrageEmber) {
      spawnEnrageMarginEmber(this.particles, dramaStep.emberSide);
    }

    updateFloatingTextState(this.floatingTextState, vfxDt, this.reducedMotionActive);
    updateHitParticles(this.particles, vfxDt);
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
    this.lastViewportW = cssW;
    this.lastViewportH = cssH;

    const palette = biomePalette ?? DEFAULT_BIOME_PALETTE;
    const biomeId: BiomeId = options?.biomeId ?? 'twilight_road';
    const reducedMotion = Boolean(options?.reducedMotion);
    this.reducedMotionActive = reducedMotion;
    const highContrast = Boolean(options?.highContrastTelegraphs);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_BACKING_DPR);
    const backingW = Math.round(cssW * dpr);
    const backingH = Math.round(cssH * dpr);

    const drawStartMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : 0;
    if (drawStartMs > 0) {
      recordFrameSample(drawStartMs);
    }

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
      invalidateFloatingTextCaches();
    }

    if (this.cachedCanvas !== canvas) {
      this.cachedCanvas = canvas;
      this.cachedCtx = canvas.getContext('2d');
    }
    const ctx = this.cachedCtx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Apply clamped exponential-decay camera screen shake + gentler camera lunge/sway/recoil
    const { shakeX, shakeY } = this.computeShakeOffset(cssW, reducedMotion);
    const cam = this.computeCameraMotion(cssH, reducedMotion);
    ctx.translate(cssW * 0.5 + shakeX + cam.tx, cssH * 0.5 + shakeY + cam.ty);
    if (cam.rot !== 0) ctx.rotate(cam.rot);
    if (cam.scale !== 1) ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cssW * 0.5, -cssH * 0.5);

    // Sync mid-wave road-advance surge & next-enemy depth stride-in (read-only)
    const triggeredRoadAdvance = syncRoadAdvanceOnFrame(this.roadAdvance, combat);
    if (triggeredRoadAdvance) {
      sfx.playRoadAdvance();
      if (!reducedMotion && combat.enemy && !combat.enemy.isBoss) {
        spawnBurstParticles(this.particles, 0.5, 0.65, '#94a3b8', 5);
      }
    }

    // Sync Boss Intro, Phase 2 Enrage Arena & Champion arrival states read-only from live combat
    const dramaSync = syncBossDramaState(this.bossDrama, combat);
    if (dramaSync.triggeredBossIntro) {
      sfx.playBossIntro();
      if (!reducedMotion) {
        spawnBurstParticles(this.particles, 0.5, 0.64, '#f5c84c', 6);
        spawnBurstParticles(this.particles, 0.5, 0.65, '#94a3b8', 6);
      }
    } else if (dramaSync.triggeredChampion) {
      sfx.playChampionAppear();
      if (!reducedMotion) {
        spawnBurstParticles(this.particles, 0.5, 0.64, '#ffe793', 6);
      }
    }
    if (dramaSync.triggeredEnrage) {
      this.triggerShake(SHAKE_TUNING.bossEnragedPx, 0.12);
      if (!reducedMotion) {
        spawnBurstParticles(this.particles, 0.5, 0.62, '#fb7185', 9);
        spawnBurstParticles(this.particles, 0.5, 0.62, '#f5c84c', 7);
      }
    }

    // 1. Handcrafted pixel-art biome vista (or fallback) & horizon ground plane
    const backdropSwayPx = reducedMotion
      ? 0
      : cam.tx + shakeX * 0.45 + Math.sin(this.bobClock * 0.65) * 2.8;
    const effectiveRoadScroll =
      reducedMotion || combat.enemy?.isBoss
        ? combat.roadScrollDistance
        : combat.roadScrollDistance + this.roadAdvance.extraScrollDistance;
    drawSkyAndHorizon(
      ctx,
      cssW,
      cssH,
      palette,
      biomeId,
      effectiveRoadScroll,
      backdropSwayPx,
      reducedMotion,
    );

    // 1b. Boss Intro horizon dim & persistent Phase 2 Enrage crimson-obsidian sky tint
    drawBossArenaAtmosphere(ctx, cssW, cssH, this.bossDrama);

    // 2. First-person perspective road with scrolling dashes & 5-biome roadside props
    drawPerspectiveRoad(
      ctx,
      cssW,
      cssH,
      effectiveRoadScroll,
      palette,
      biomeId,
      this.bossDrama.enrageArenaActive,
    );

    // 2a. Subtle outer-10% edge forward speed-lines during peak 180ms of mid-wave road advance
    drawRoadAdvanceSpeedLines(ctx, cssW, cssH, this.roadAdvance, reducedMotion);

    // 2b. Ambient biome weather particles (fireflies / rising embers / citadel sparks)
    drawBiomeWeather(ctx, cssW, cssH, this.ambientParticles, biomeId, palette, reducedMotion);

    // 3. Pixelated integer strip-slice obsidian-dissolve KO ghost (decoupled from next enemy)
    if (this.koDissolve.active) {
      drawKoDissolveGhost(ctx, this.koDissolve, reducedMotion);
    }

    // Sync read-only companion slot indices & star levels (zero allocations)
    const liveCompanions = combat.companions.companions;
    this.companionRosterCount = Math.max(1, Math.min(3, liveCompanions.length));
    for (let i = 0; i < 3; i++) {
      const entry = liveCompanions[i];
      if (entry) {
        this.companionRosterSlots[i].instanceId = entry.companion.instanceId;
        this.companionRosterSlots[i].level = entry.companion.level;
        sfx.setCompanionLevel(entry.companion.instanceId, entry.companion.level);
      } else {
        this.companionRosterSlots[i].instanceId = '';
        this.companionRosterSlots[i].level = 1;
      }
    }

    // 3b. Active enemy scaled along perspective road
    this.renderedEnemyBounds.valid = false;
    this.activeEnemyArchetype = combat.enemy ? combat.enemy.archetype : null;
    this.activeEnemyBleeding = Boolean(
      combat.enemy && combat.enemy.hp > 0 && combat.enemy.statuses.bleedStacks > 0,
    );
    this.lastEquippedRarity = combat.loadout.weaponRarity;
    this.lastDefenseStreak = combat.player.defenseStreak;
    syncStreakMomentum(this.streakMomentum, combat.player.defenseStreak);

    // Sync read-only foreground guard stance, anti-turtle expiry decay & whiff recovery dip
    const defendHeld = combat.player.defendHeld;
    if (defendHeld && !this.wasDefendHeldLastFrame) {
      this.foregroundGuard.raiseElapsedSec = 0;
    } else if (!defendHeld && this.wasDefendHeldLastFrame && this.foregroundGuard.clashKind === 'none') {
      // Guard dropped/expired without blocking — hold brief grace so immediate hit triggers Ward Shatter
      this.guardBrokenGraceSec = 0.45;
    }
    this.wasDefendHeldLastFrame = defendHeld;
    this.foregroundGuard.active = defendHeld;
    if (defendHeld) {
      const decayStartSec = GUARD_CLASH_TUNING.maxStanceSec - GUARD_CLASH_TUNING.decayLeadSec;
      const overSec = Math.max(0, combat.player.defendHoldElapsedSec - decayStartSec);
      this.foregroundGuard.decayRatio = Math.min(1, overSec / GUARD_CLASH_TUNING.decayLeadSec);
      this.foregroundGuard.inWhiffDip = false;
    } else {
      this.foregroundGuard.decayRatio = 0;
      this.foregroundGuard.inWhiffDip =
        combat.player.defendCooldownRemainingSec > 0 || combat.player.guardCrushRemainingSec > 0;
      if (this.foregroundGuard.inWhiffDip) {
        this.guardBrokenGraceSec = Math.max(this.guardBrokenGraceSec, 0.25);
      }
    }

    const effectiveBlockBonusSec =
      combat.loadout.blockWindowBonusSec + combat.player.companionBlockWindowBonusSec;
    const isLivePunishActive =
      Boolean(combat.enemy && combat.enemy.hp > 0) && combat.player.punishWindowRemainingSec > 0;

    if (combat.enemy) {
      const stride = getEnemyEntranceStrideTransform(
        this.roadAdvance,
        combat.enemy.isBoss,
        cssH,
        reducedMotion,
      );

      // 3a. Ground sigils, Champion gilded halo/pedestal & Boss arrival/enrage rings (BEHIND sprite)
      drawBehindEnemyDrama(
        ctx,
        cssW,
        cssH,
        combat.enemy,
        this.bossDrama,
        this.sheenClockSec,
        reducedMotion,
      );

      drawEnemy(ctx, cssW, cssH, {
        enemy: combat.enemy,
        bobClock: this.bobClock,
        enemyFlashRemainingSec: this.enemyFlashRemainingSec,
        enemyHitAnimRemainingSec: this.enemyHitAnimRemainingSec,
        enemyRecoilRemainingSec: this.enemyRecoilRemainingSec,
        enemyRecoilStrength: this.enemyRecoilStrength,
        enemyStrikeAnimRemainingSec: this.enemyStrikeAnimRemainingSec,
        enemyStrikeAnimVariant: this.lastEnemyStrikeAnimVariant,
        enemyStaggerAnimRemainingSec: this.enemyStaggerAnimRemainingSec,
        knockdownSquashRemainingSec: this.abilityVfx.knockdownSquashRemainingSec,
        bossArrivalSettleRatio: getBossArrivalSettleRatio(this.bossDrama, reducedMotion),
        entranceStrideScaleMult: stride.scaleMult,
        entranceStrideDepthOffsetY: stride.depthOffsetY,
        entranceStrideAlpha: stride.alpha,
        blockWindowBonusSec: effectiveBlockBonusSec,
        ghostHp: this.enemyGhostHp,
        isPunishActive: isLivePunishActive,
        punishMultiplier: combat.loadout.punishDamageMultiplier,
        reducedMotion,
        highContrast,
        outBounds: this.renderedEnemyBounds,
        outRenderSample: this.lastEnemyRenderSample,
      });

      if (this.renderedEnemyBounds.valid) {
        this.hasLiveEnemySnapshot = true;
        this.lastLiveEnemyTier = resolveEnemyKoTier(
          combat.enemy.archetype,
          combat.enemy.name,
          combat.enemy.isBoss,
          combat.enemy.isMidBoss,
        );
        this.lastLiveEnemyX = this.renderedEnemyBounds.x;
        this.lastLiveEnemyY = this.renderedEnemyBounds.y;
        this.lastLiveEnemySize = this.renderedEnemyBounds.width;
        this.lastLiveEnemyScale = this.renderedEnemyBounds.scale;
      }
    } else {
      this.lastStrikeApex.valid = false;
      this.hasLiveEnemySnapshot = false;
    }

    // 3c. Persistent enemy Stun halo & Runesmith Sunder crackle + Boss signature impact VFX
    if (combat.enemy && (combat.enemy.stunRemainingSec > 0 || combat.enemy.sunderRemainingSec > 0)) {
      drawEnemyUltimateDebuffVisuals(
        ctx,
        cssW,
        cssH,
        combat.enemy,
        this.renderedEnemyBounds,
        this.sheenClockSec,
        reducedMotion,
      );
    }
    if (this.bossSignatureVfx.active) {
      drawBossSignatureImpactVfx(ctx, cssW, cssH, this.bossSignatureVfx, reducedMotion);
    }

    // 3d. Bespoke Class Ultimate & Weapon Special overlays (drawn strictly BEFORE drawTelegraphOverlay)
    drawAbilityVfxOverlay(
      ctx,
      cssW,
      cssH,
      this.abilityVfx,
      combat.enemy,
      this.renderedEnemyBounds,
      reducedMotion,
    );

    // 3e. Role-coded bottom-cradle Companion battlefield casts (drawn strictly BEFORE drawTelegraphOverlay)
    drawCompanionCasts(ctx, cssW, cssH, this.companionCasts, reducedMotion);

    // 4. First-person foreground weapon rig, bespoke slash/arcane trails & rarity sheen
    // Drawn strictly BEFORE drawTelegraphOverlay so swings never occlude incoming Defend reticles
    const enemyTargetX = this.renderedEnemyBounds.valid
      ? this.renderedEnemyBounds.centerX
      : cssW * 0.5;
    const enemyTargetY = this.renderedEnemyBounds.valid
      ? this.renderedEnemyBounds.y + this.renderedEnemyBounds.height * 0.48
      : cssH * 0.5;
    drawWeaponViewmodel(ctx, cssW, cssH, {
      archetype: combat.loadout.weaponArchetype,
      rarity: combat.loadout.weaponRarity,
      isDefendActive: combat.player.defendHeld,
      isMarching: combat.enemy?.phase === 'approaching',
      bobClock: this.bobClock,
      sheenClockSec: this.sheenClockSec,
      weaponAnim: this.weaponAnim,
      weaponAnimPunish: this.weaponAnimPunish,
      isPunishWindowActive: isLivePunishActive || this.weaponAnimPunish,
      swingCount: this.swingCounter,
      isCrit: this.weaponAnimCrit,
      didHit: this.weaponAnimHit,
      reducedMotion,
      enemyTargetX,
      enemyTargetY,
      guardState: this.foregroundGuard,
      defenseStreak: combat.player.defenseStreak,
    });

    // 4b. Outer-corner Obsidian & Gold Defense Streak momentum framing (3x / 5x+ & 280ms cool-down)
    // Drawn strictly BEFORE drawTelegraphOverlay & confined to outer <= 12% edges
    drawStreakMomentumFrame(
      ctx,
      cssW,
      cssH,
      this.streakMomentum,
      this.sheenClockSec,
      reducedMotion,
    );

    // 4c. Sculpted Boss Intro / Phase 2 Enrage title crest (safe sky band; yields immediately on telegraph)
    drawBossDramaCrest(
      ctx,
      cssW,
      cssH,
      combat.enemy,
      this.renderedEnemyBounds,
      this.bossDrama,
      reducedMotion,
    );

    // 5. Obsidian-Gold Blade-Lock strike-apex attack indicator (sole on-canvas telegraph cue)
    if (combat.enemy && combat.enemy.phase === 'telegraph') {
      drawTelegraphOverlay(ctx, cssW, cssH, combat.enemy, {
        bobClock: this.bobClock,
        highContrast,
        reducedMotion,
        blockWindowBonusSec: effectiveBlockBonusSec,
        enemyBounds: this.renderedEnemyBounds,
        outApex: this.lastStrikeApex,
      });
    }

    // 5b. Stateless zero-blur strike-apex Parry Starburst / Early Block steel glint
    if (this.apexParryFlare.active) {
      drawApexParryFlare(ctx, cssH, this.apexParryFlare, reducedMotion);
    }

    // 6. Particles, zoned floating combat text, single verdict banner & edge/vignette flashes
    drawHitParticles(ctx, cssW, cssH, this.particles);
    drawFloatingTexts(ctx, cssW, cssH, this.floatingTextState, reducedMotion);
    drawVerdictBanner(ctx, cssW, cssH, this.floatingTextState, reducedMotion);
    drawScreenFlash(ctx, cssW, cssH, this.screenFlash, reducedMotion);

    // 7. Bold celebratory WAVE CLEAR! outro banner during the 1.2s outro beat
    if (combat.status === 'wave_outro') {
      drawWaveOutroBanner(ctx, cssW, cssH, combat);
    }

    // Subtle dim overlay when paused (e.g. backpack open or manual pause)
    if (isPaused && combat.status === 'fighting') {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.25)';
      ctx.fillRect(-16, -16, cssW + 32, cssH + 32);
    }

    ctx.restore();

    if (drawStartMs > 0) {
      recordCanvasDrawSample(
        performance.now() - drawStartMs,
        this.particles.activeCount,
        this.floatingTextState.floatingTexts.length,
      );
    }
  }

  private latchEnemyStrikeAnim(): void {
    const variant = this.lastEnemyTelegraphAnimVariant;
    this.lastEnemyStrikeAnimVariant = variant;
    this.enemyStrikeAnimRemainingSec =
      variant === 'signature'
        ? TIMING_TUNING.enemySignatureStrikeAnimSec
        : TIMING_TUNING.enemyStrikeAnimSec;

    if (variant === 'signature' && this.activeEnemyArchetype) {
      this.triggerShake(SHAKE_TUNING.bossSignatureImpactPx, SHAKE_TUNING.majorDurationSec);
      this.bossSignatureVfx.active = true;
      this.bossSignatureVfx.archetype = this.activeEnemyArchetype;
      this.bossSignatureVfx.elapsed = 0;
      this.bossSignatureVfx.duration = TIMING_TUNING.bossSignatureVfxDurationSec;
      const burstColor =
        this.activeEnemyArchetype === 'mire_hydra_boss'
          ? '#34d399'
          : this.activeEnemyArchetype === 'behemoth_boss'
            ? '#fb923c'
            : this.activeEnemyArchetype === 'glacier_sovereign_boss'
              ? '#67e8f9'
              : this.activeEnemyArchetype === 'warden_boss'
                ? '#f5c84c'
                : '#fde047';
      spawnBurstParticles(this.particles, 0.5, 0.54, burstColor, 14);
    }
  }

  private triggerHitstop(durationSec: number, bypassCooldown: boolean = false): void {
    if (!bypassCooldown && this.hitstopCooldownRemainingSec > 0) {
      return;
    }
    const feel = getFeelConfig();
    const motionFactor = this.reducedMotionActive ? 0.3 : 1;
    const scaled = durationSec * feel.hitstopScale * motionFactor;
    if (scaled <= 0.001) return;
    this.hitstopRemainingSec = Math.max(this.hitstopRemainingSec, scaled);
    this.hitstopCooldownRemainingSec = HITSTOP_COOLDOWN_SEC;
  }

  private triggerShake(magnitude: number, duration: number): void {
    if (magnitude <= 0 || duration <= 0) return;
    // Non-stacking max-clamp against current decaying amplitude with strict desktop ceiling
    let currentAmp = 0;
    if (this.shakeDuration > 0 && this.shakeMagnitude > 0) {
      const prevT = Math.min(1, this.shakeElapsed / this.shakeDuration);
      currentAmp = this.shakeMagnitude * Math.exp(-SHAKE_TUNING.expDecayRate * prevT) * (1 - prevT);
    }
    const nextMag = Math.min(SHAKE_TUNING.maxDesktopPx, Math.max(currentAmp, magnitude));
    if (nextMag > currentAmp + 0.05 || this.shakeDuration === 0) {
      this.shakeMagnitude = nextMag;
      this.shakeDuration = Math.min(SHAKE_TUNING.majorDurationSec, Math.max(0.06, duration));
      this.shakeElapsed = 0;
    }
  }

  private computeShakeOffset(
    viewportWidth: number,
    reducedMotion: boolean,
  ): { shakeX: number; shakeY: number } {
    if (this.shakeDuration <= 0 || this.shakeMagnitude <= 0) {
      return { shakeX: 0, shakeY: 0 };
    }
    const feel = getFeelConfig();
    const t = Math.min(1, this.shakeElapsed / this.shakeDuration);
    const decay = Math.exp(-SHAKE_TUNING.expDecayRate * t) * (1 - t);
    const motionScale = reducedMotion ? CAMERA_TUNING.reducedMotionShakeScale : 1;
    const hardCap =
      viewportWidth < SHAKE_TUNING.portraitBreakpointPx
        ? SHAKE_TUNING.maxPortraitPx
        : SHAKE_TUNING.maxDesktopPx;
    const clampedPeak = Math.min(hardCap, this.shakeMagnitude * feel.cameraShakeScale);
    const amp = clampedPeak * decay * motionScale;
    return {
      shakeX: Math.sin(this.shakeElapsed * CAMERA_TUNING.shakeFreqX) * amp,
      shakeY:
        Math.cos(this.shakeElapsed * CAMERA_TUNING.shakeFreqY) * amp * CAMERA_TUNING.shakeYRatio,
    };
  }

  private computeCameraMotion(h: number, reducedMotion: boolean): CameraMotionOffset {
    if (reducedMotion || this.weaponAnim.kind === 'idle' || this.weaponAnim.duration <= 0) {
      return { tx: 0, ty: 0, scale: 1, rot: 0 };
    }
    const feel = getFeelConfig();
    if (feel.cameraMotionScale <= 0.001) {
      return { tx: 0, ty: 0, scale: 1, rot: 0 };
    }
    const t = Math.min(1, this.weaponAnim.elapsed / this.weaponAnim.duration);
    const arc = Math.sin(t * Math.PI);
    const refScale = getRefScale(h);
    const globalMotion = feel.cameraMotionScale;

    if (
      this.weaponAnim.kind === 'basic' ||
      this.weaponAnim.kind === 'special' ||
      this.weaponAnim.kind === 'ultimate'
    ) {
      const weaponLungeScale = WEAPON_FEEL_PROFILES[this.lastWeaponArchetype].cameraLungeScale;
      const strength =
        (this.weaponAnim.kind === 'ultimate'
          ? CAMERA_TUNING.attackStrengthUltimate
          : this.weaponAnim.kind === 'special'
            ? CAMERA_TUNING.attackStrengthSpecial
            : CAMERA_TUNING.attackStrengthBasic) *
        weaponLungeScale *
        globalMotion;
      return {
        tx: 0,
        ty: CAMERA_TUNING.attackLungeY * strength * arc * refScale,
        scale: 1 + CAMERA_TUNING.attackZoomScale * strength * arc,
        rot: 0,
      };
    }

    if (this.weaponAnim.kind === 'dodge') {
      return {
        tx: CAMERA_TUNING.dodgeSwayX * arc * refScale * globalMotion,
        ty: CAMERA_TUNING.dodgeSwayY * arc * refScale * globalMotion,
        scale: 1,
        rot: CAMERA_TUNING.dodgeTiltRad * arc * globalMotion,
      };
    }

    // Block / Parry bracing recoil
    return {
      tx: 0,
      ty: CAMERA_TUNING.blockRecoilY * arc * refScale * globalMotion,
      scale: 1 - CAMERA_TUNING.blockShrinkScale * arc * globalMotion,
      rot: 0,
    };
  }
}
