import {
  spriteAtlas,
  type EnemySpriteTag,
  type SpriteTagRange,
} from '../../assets/sprites';
import type { ActiveEnemy, EnemyAttackAnimVariant } from '../../engine';
import {
  getEnemyScreenAnchor,
  getFeelConfig,
  getRefScale,
  TELEGRAPH_TUNING,
  TIMING_TUNING,
} from './constants';
import type {
  BossSignatureVfxState,
  EnemyGhostHpState,
  RenderedEnemyBounds,
} from './types';

const STATUS_PILL_SCRATCH = [
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
  { text: '', bg: '', border: '', fg: '', width: 30 },
];

export interface DrawEnemyParams {
  enemy: ActiveEnemy;
  bobClock: number;
  enemyFlashRemainingSec: number;
  enemyHitAnimRemainingSec: number;
  enemyRecoilRemainingSec: number;
  enemyRecoilStrength?: number;
  enemyStrikeAnimRemainingSec: number;
  enemyStrikeAnimVariant?: EnemyAttackAnimVariant;
  enemyStaggerAnimRemainingSec: number;
  knockdownSquashRemainingSec?: number;
  bossArrivalSettleRatio?: number;
  /** Damped directional recoil release offset (px) fired on visual micro hit-stop exit. */
  hitStopReleaseSnapPx?: number;
  entranceStrideScaleMult?: number;
  entranceStrideDepthOffsetY?: number;
  entranceStrideAlpha?: number;
  blockWindowBonusSec: number;
  ghostHp: EnemyGhostHpState;
  isPunishActive: boolean;
  punishMultiplier: number;
  reducedMotion: boolean;
  highContrast: boolean;
  /** Optional reusable struct populated in-place with exact rendered sprite bounds & HUD ceiling. */
  outBounds?: RenderedEnemyBounds;
  /** Optional reusable snapshot populated in-place with last rendered sprite frame index & footY. */
  outRenderSample?: { frameIndex: number; footY: number };
}

export interface EnemyAnimSelectionInput {
  enemy: Pick<
    ActiveEnemy,
    | 'distance'
    | 'phase'
    | 'phaseElapsedSec'
    | 'phaseDurationSec'
    | 'feintRemainingSec'
    | 'counterStanceRemainingSec'
    | 'approachDurationSec'
    | 'currentDefenseType'
  > & {
    activeMove?: Pick<NonNullable<ActiveEnemy['activeMove']>, 'animVariant'> | null;
  };
  tags: Readonly<Record<EnemySpriteTag, SpriteTagRange>>;
  bobClock: number;
  enemyHitAnimRemainingSec: number;
  enemyStrikeAnimRemainingSec: number;
  enemyStrikeAnimVariant?: EnemyAttackAnimVariant;
  enemyStaggerAnimRemainingSec: number;
  isPunishActive: boolean;
  sweetSpotSec: number;
}

/**
 * Pure, deterministic 12/17/22-frame state machine mapping live combat state and
 * hitstop-synced renderer timers to the exact sprite tag (`primary` / `alt` / `signature`)
 * and frame index.
 */
export function selectEnemySpriteFrame(input: EnemyAnimSelectionInput): {
  tag: EnemySpriteTag;
  frameIndex: number;
} {
  const {
    enemy,
    tags,
    bobClock,
    enemyHitAnimRemainingSec,
    enemyStrikeAnimRemainingSec,
    enemyStrikeAnimVariant = 'primary',
    enemyStaggerAnimRemainingSec,
    isPunishActive,
    sweetSpotSec,
  } = input;

  if (enemyHitAnimRemainingSec > 0) {
    return { tag: 'hit', frameIndex: tags.hit.from };
  }

  if (enemyStrikeAnimRemainingSec > 0) {
    const strikeTagName: EnemySpriteTag =
      enemyStrikeAnimVariant === 'signature'
        ? 'strike_sig'
        : enemyStrikeAnimVariant === 'alt'
          ? 'strike_alt'
          : 'strike';
    const sTag = tags[strikeTagName] ?? tags.strike;
    const splitSec =
      enemyStrikeAnimVariant === 'signature'
        ? TIMING_TUNING.enemySignatureStrikeFollowSplitSec
        : TIMING_TUNING.enemyStrikeFollowSplitSec;
    const frameIndex = enemyStrikeAnimRemainingSec > splitSec ? sTag.from : sTag.to;
    return { tag: strikeTagName, frameIndex };
  }

  if (enemy.counterStanceRemainingSec > 0) {
    return { tag: 'telegraph', frameIndex: tags.telegraph.from };
  }

  const inStaggerState =
    enemy.phase === 'staggered' ||
    enemyStaggerAnimRemainingSec > 0 ||
    (isPunishActive && (enemy.phase === 'recover' || enemy.phase === 'idle'));
  if (inStaggerState) {
    return { tag: 'stagger', frameIndex: tags.stagger.from };
  }

  if (enemy.phase === 'telegraph') {
    const moveVariant = enemy.activeMove?.animVariant ?? 'primary';
    const telegraphTagName: EnemySpriteTag =
      moveVariant === 'signature'
        ? 'telegraph_sig'
        : moveVariant === 'alt'
          ? 'telegraph_alt'
          : 'telegraph';
    const tTag = tags[telegraphTagName] ?? tags.telegraph;
    const midFrame = Math.min(tTag.to, tTag.from + 1);
    const duration = Math.max(0.01, enemy.phaseDurationSec);
    const progress = enemy.phaseElapsedSec / duration;
    const remainingSec = Math.max(0, duration - enemy.phaseElapsedSec);

    if (enemy.feintRemainingSec > 0) {
      return { tag: telegraphTagName, frameIndex: midFrame };
    }
    if (progress >= 0.78 || remainingSec <= sweetSpotSec) {
      return { tag: telegraphTagName, frameIndex: tTag.to };
    }
    if (progress < 0.45) {
      return { tag: telegraphTagName, frameIndex: tTag.from };
    }
    return { tag: telegraphTagName, frameIndex: midFrame };
  }

  if (enemy.distance > 0 && enemy.phase === 'approaching') {
    const aTag = tags.approach;
    const span = Math.max(1, aTag.to - aTag.from + 1);
    const approachCadence = Math.max(
      0.75,
      Math.min(1.85, 0.95 / Math.max(0.35, enemy.approachDurationSec)),
    );
    return {
      tag: 'approach',
      frameIndex: aTag.from + (Math.floor(bobClock * approachCadence) % span),
    };
  }

  const iTag = tags.idle;
  const iSpan = Math.max(1, iTag.to - iTag.from + 1);
  return {
    tag: 'idle',
    frameIndex: iTag.from + (Math.floor(bobClock * 0.75) % iSpan),
  };
}

function isLeapingStriker(archetype: ActiveEnemy['archetype']): boolean {
  return archetype === 'boar' || archetype === 'stalker' || archetype === 'valkyrie_lancer';
}

function drawGroundedContactShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alphaScale: number = 1,
): void {
  // 3 concentric translucent dark-obsidian ellipses (zero ctx.shadowBlur)
  ctx.fillStyle = `rgba(8, 5, 14, ${(0.2 * alphaScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.28, ry * 1.24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(8, 5, 14, ${(0.36 * alphaScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.94, ry * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(4, 2, 10, ${(0.56 * alphaScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.62, ry * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawEnemy(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  params: DrawEnemyParams,
): void {
  const {
    enemy,
    bobClock,
    enemyFlashRemainingSec,
    enemyHitAnimRemainingSec,
    enemyRecoilRemainingSec,
    enemyRecoilStrength = 1,
    enemyStrikeAnimRemainingSec,
    enemyStrikeAnimVariant = 'primary',
    enemyStaggerAnimRemainingSec,
    knockdownSquashRemainingSec = 0,
    bossArrivalSettleRatio = 0,
    hitStopReleaseSnapPx = 0,
    entranceStrideScaleMult = 1,
    entranceStrideDepthOffsetY = 0,
    entranceStrideAlpha = 1,
    blockWindowBonusSec,
    ghostHp,
    isPunishActive,
    punishMultiplier,
    reducedMotion,
    highContrast,
    outBounds,
    outRenderSample,
  } = params;
  const anchor = getEnemyScreenAnchor(w, h, enemy.distance);
  const x = anchor.x;
  const footY = anchor.footY + entranceStrideDepthOffsetY;
  const scale = anchor.scale * entranceStrideScaleMult;
  const refScale = getRefScale(h);
  const feel = getFeelConfig();
  const strideCadence = Math.max(
    1.0,
    Math.min(2.1, 1.25 / Math.max(0.35, enemy.approachDurationSec)),
  );
  // Grounded vertical approach step bob (2.2px, zero horizontal sway)
  const strideBob =
    !reducedMotion && enemy.distance > 0 && enemy.phase === 'approaching'
      ? Math.abs(Math.sin(bobClock * strideCadence)) * 2.2 * scale
      : 0;
  // Crisp forward strike lunge on attack execution; zero drift during telegraph wind-up
  const strikeLungeY =
    !reducedMotion && enemyStrikeAnimRemainingSec > 0
      ? (enemyStrikeAnimRemainingSec / TIMING_TUNING.enemyStrikeAnimSec) * 5.0 * scale
      : 0;

  // Single-pulse directional micro-recoil (zero back-and-forth horizontal oscillation)
  const recoilScale = reducedMotion ? 0 : feel.enemyRecoilScale;
  const recoilLinear =
    recoilScale > 0 && enemyRecoilRemainingSec > 0
      ? Math.min(1, enemyRecoilRemainingSec / TIMING_TUNING.enemyRecoilDurationSec)
      : 0;
  // Smooth ease-out pulse (peaks cleanly at impact, decays smoothly to 0 over 85ms)
  const recoilT = recoilLinear * recoilLinear;
  const knockdownT =
    !reducedMotion && knockdownSquashRemainingSec > 0
      ? Math.min(1, knockdownSquashRemainingSec / 0.22)
      : 0;
  const arrivalT = !reducedMotion && bossArrivalSettleRatio > 0 ? bossArrivalSettleRatio : 0;
  const releaseSnap =
    !reducedMotion && hitStopReleaseSnapPx > 0 && recoilScale > 0
      ? hitStopReleaseSnapPx * recoilScale
      : 0;
  const recoilDy =
    (-2.3 * enemyRecoilStrength * recoilT +
      7.5 * knockdownT +
      6.5 * arrivalT -
      releaseSnap * 0.72) *
    scale *
    recoilScale;
  const recoilDx =
    (Math.min(1.0, 0.75 * recoilScale) * recoilT + releaseSnap * 0.75) * scale;
  const recoilScaleX = 1 + (0.03 * recoilT + 0.09 * knockdownT + 0.07 * arrivalT) * recoilScale;
  const recoilScaleY = 1 - (0.04 * recoilT + 0.12 * knockdownT + 0.09 * arrivalT) * recoilScale;

  const ex = x + recoilDx;
  const ey = footY - strideBob + strikeLungeY + recoilDy;

  // Enraged Boss fiery crimson aura behind sprite in Phase 2 (zero-allocation layered circles)
  if (enemy.isEnraged) {
    const enragePulse = 0.5 + 0.5 * Math.sin(bobClock * 16);
    const auraCy = ey - 64 * scale;
    const outerR = 94 * scale;
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.11 + enragePulse * 0.06).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, auraCy, outerR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(249, 115, 22, ${(0.16 + enragePulse * 0.09).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, auraCy, outerR * 0.68, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.24 + enragePulse * 0.12).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, auraCy, outerR * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle golden shimmer aura behind enemy while Perfect Parry Punish is active (zero-allocation)
  if (isPunishActive && enemy.hp > 0 && enemy.distance <= 0.01) {
    const shimmerPulse = 0.5 + 0.5 * Math.sin(bobClock * 14);
    const auraCy = ey - 56 * scale;
    const outerR = 82 * scale;
    ctx.fillStyle = `rgba(251, 191, 36, ${(0.1 + shimmerPulse * 0.06).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, auraCy, outerR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.2 + shimmerPulse * 0.11).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ex, auraCy, outerR * 0.58, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grounded 3-layer contact shadow scaled by perspective, lunge/knockback & leap compression
  const leapCompress =
    enemyStrikeAnimRemainingSec > 0 && isLeapingStriker(enemy.archetype) ? 0.8 : 1.0;
  const strideCompress = 1 - Math.min(0.12, strideBob / Math.max(12, 60 * scale));
  const shadowRx = (enemy.isBoss ? 58 : 46) * scale * leapCompress * strideCompress;
  const shadowRy = (enemy.isBoss ? 15.5 : 12.5) * scale * leapCompress * strideCompress;
  drawGroundedContactShadow(
    ctx,
    ex,
    footY + 4 * scale + strikeLungeY * 0.55 + recoilDy * 0.35,
    shadowRx,
    shadowRy,
    entranceStrideAlpha,
  );

  // Boss Signature Telegraph Charge-Up Ground Sigil Ring (zero shadowBlur, zero allocations)
  if (
    enemy.isBoss &&
    enemy.phase === 'telegraph' &&
    enemy.activeMove?.animVariant === 'signature'
  ) {
    const prog = Math.min(1, enemy.phaseElapsedSec / Math.max(0.01, enemy.phaseDurationSec));
    const sigColor =
      enemy.archetype === 'mire_hydra_boss'
        ? '#34d399'
        : enemy.archetype === 'behemoth_boss'
          ? '#fb923c'
          : enemy.archetype === 'glacier_sovereign_boss'
            ? '#67e8f9'
            : enemy.archetype === 'warden_boss'
              ? '#c084fc'
              : '#f5c84c';
    const sigRx = (68 + (reducedMotion ? 0 : Math.sin(bobClock * 18) * 4)) * scale;
    const sigRy = 18 * scale;
    const sigY = footY + 4 * scale;

    ctx.save();
    ctx.strokeStyle = sigColor;
    ctx.globalAlpha = 0.25 + prog * 0.55;
    ctx.lineWidth = (2.2 + prog * 1.4) * scale;
    ctx.beginPath();
    ctx.ellipse(ex, sigY, sigRx, sigRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffe793';
    ctx.globalAlpha = 0.2 + prog * 0.45;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.ellipse(ex, sigY, sigRx * (0.68 + prog * 0.14), sigRy * 0.68, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(ex, ey);
  ctx.scale(scale * recoilScaleX, scale * recoilScaleY);
  if (entranceStrideAlpha < 0.999) {
    ctx.globalAlpha = Math.max(0, Math.min(1, entranceStrideAlpha));
  }

  const flash = enemyFlashRemainingSec > 0;
  const isStaggered =
    enemy.phase === 'staggered' ||
    enemyStaggerAnimRemainingSec > 0 ||
    (isPunishActive && (enemy.phase === 'recover' || enemy.phase === 'idle'));
  const enemySprite = spriteAtlas.getEnemySprite(enemy.archetype);
  const spriteDrawSize = enemy.isBoss ? 182 : enemy.isMidBoss ? 168 : 156;
  let feintJitterX = 0;
  let renderedFrameIndex = 0;

  if (enemySprite) {
    const sweetSpotSec = Math.min(
      TELEGRAPH_TUNING.sweetSpotDefendMaxSec,
      TELEGRAPH_TUNING.sweetSpotDefendSec + blockWindowBonusSec,
    );
    const { tag, frameIndex } = selectEnemySpriteFrame({
      enemy,
      tags: enemySprite.tags,
      bobClock,
      enemyHitAnimRemainingSec,
      enemyStrikeAnimRemainingSec,
      enemyStrikeAnimVariant,
      enemyStaggerAnimRemainingSec,
      isPunishActive,
      sweetSpotSec,
    });
    renderedFrameIndex = frameIndex;

    const rect = enemySprite.frames[frameIndex] ?? enemySprite.frames[0];
    const isTelegraphTag =
      tag === 'telegraph' || tag === 'telegraph_alt' || tag === 'telegraph_sig';
    // Subtle <= 1.0px tension tremor on feint pause only; rock-steady on all other telegraph frames
    const feintAmp = Math.min(1.0, TELEGRAPH_TUNING.feintShudderAmp * feel.feintShudderScale);
    feintJitterX =
      !reducedMotion && isTelegraphTag && enemy.feintRemainingSec > 0 && feintAmp > 0
        ? Math.sin(bobClock * 34) * feintAmp
        : 0;

    ctx.imageSmoothingEnabled = false;
    if (enemy.phase === 'staggered') {
      ctx.globalAlpha = 0.88 * entranceStrideAlpha;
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
    if (flash && enemyFlashRemainingSec > 0.04) {
      const flashAlpha =
        (reducedMotion ? 0.25 : 0.62) * (enemyFlashRemainingSec / TIMING_TUNING.enemyFlashHitSec);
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
        drawBanditSilhouette(ctx, flash, isStaggered);
        break;
      case 'boar':
      case 'mire_hydra_boss':
        drawBoarSilhouette(ctx, flash, isStaggered);
        break;
      case 'brute':
      case 'shieldbearer':
      case 'magma_sentinel':
      case 'warlord_boss':
      case 'behemoth_boss':
      case 'glacier_sovereign_boss':
      case 'warden_boss':
        drawBruteSilhouette(ctx, flash, isStaggered);
        break;
    }
  }

  ctx.restore();

  if (outRenderSample) {
    outRenderSample.frameIndex = renderedFrameIndex;
    outRenderSample.footY = footY;
  }

  // Reflective Counter-Stance amber jagged aura + clear HOLD FIRE banner (zero shadowBlur)
  if (enemy.counterStanceRemainingSec > 0 && enemy.hp > 0) {
    ctx.save();
    const pulse = 0.55 + 0.45 * Math.sin(bobClock * 18);
    const auraR = (enemy.isBoss ? 72 : 56) * scale;
    const auraY = ey - (enemy.isBoss ? 68 : 54) * scale;
    const spikes = 12;

    ctx.strokeStyle = `rgba(245, 158, 11, ${0.32 + pulse * 0.25})`;
    ctx.lineWidth = 7 * scale;
    ctx.beginPath();
    for (let i = 0; i <= spikes * 2; i++) {
      const angle = (i / (spikes * 2)) * Math.PI * 2 + bobClock * 1.4;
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

  // Overhead enemy nameplate & obsidian-framed HP bar cleanly lifted above tall overhead weapons
  const barW = Math.max(
    enemy.isBoss ? 108 : enemy.isMidBoss ? 86 : 66,
    (enemy.isBoss ? 168 : enemy.isMidBoss ? 148 : 124) * scale,
  );
  const barH = Math.max(5, (enemy.isBoss ? 10 : enemy.isMidBoss ? 9 : 8) * scale);
  const barX = ex - barW * 0.5;
  const barY = Math.max(
    54 * refScale,
    ey - (enemy.isBoss ? 226 : enemy.isMidBoss ? 210 : 196) * scale,
  );

  ctx.fillStyle = 'rgba(11, 7, 20, 0.9)';
  ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
  ctx.strokeStyle =
    enemy.isBoss || enemy.isMidBoss
      ? 'rgba(245, 200, 76, 0.78)'
      : 'rgba(147, 94, 232, 0.45)';
  ctx.lineWidth = enemy.isMidBoss ? 1.5 : 1;
  ctx.strokeRect(barX - 2, barY - 2, barW + 4, barH + 4);

  const hpRatio = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp)));
  if (ghostHp.enemyId !== enemy.instanceId || reducedMotion) {
    ghostHp.enemyId = enemy.instanceId;
    ghostHp.ghostHpRatio = hpRatio;
    ghostHp.lastHpRatio = hpRatio;
    ghostHp.holdSec = 0;
  } else {
    if (hpRatio < ghostHp.lastHpRatio - 0.001) {
      // Fresh damage hit: hold the ghost bar briefly before draining
      ghostHp.holdSec = TIMING_TUNING.enemyGhostHoldSec;
    } else if (hpRatio > ghostHp.ghostHpRatio) {
      ghostHp.ghostHpRatio = hpRatio;
    }
    ghostHp.lastHpRatio = hpRatio;
  }
  const clampedGhostRatio = Math.max(hpRatio, Math.min(1, ghostHp.ghostHpRatio));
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

  ctx.font = `700 ${Math.max(9, Math.round((enemy.isBoss || enemy.isMidBoss ? 13 : 12) * scale))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = enemy.isBoss || enemy.isMidBoss ? '#fde047' : '#f8fafc';
  const championPrefix = enemy.isMidBoss ? '★ CHAMPION • ' : '';
  const statusSuffix = enemy.isEnraged
    ? ' • ENRAGED'
    : enemy.armorIntact
      ? ' • ARMORED'
      : '';
  ctx.fillText(`${championPrefix}${enemy.name}${statusSuffix}`, ex, barY - 6);

  // Compact elemental & Ultimate debuff status pills beneath enemy HP bar (zero per-frame array churn)
  const st = enemy.statuses;
  let hudBottomY = barY + barH;
  if (
    enemy.stunRemainingSec > 0 ||
    enemy.sunderRemainingSec > 0 ||
    st.burnStacks > 0 ||
    st.chillRemainingSec > 0 ||
    st.bleedStacks > 0 ||
    st.shockStacks > 0
  ) {
    let pillCount = 0;
    const minElemW = Math.max(
      highContrast ? 36 : 28,
      Math.round((highContrast ? 40 : 32) * refScale),
    );
    const wideDebuffW = Math.max(60, Math.round(68 * refScale));

    if (enemy.stunRemainingSec > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? 'STUNNED' : '★ STUNNED';
      slot.bg = 'rgba(120, 53, 15, 0.96)';
      slot.border = '#f5c84c';
      slot.fg = '#ffe793';
      slot.width = wideDebuffW;
    }
    if (enemy.sunderRemainingSec > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? 'SND+25%' : '⚡ SUNDER';
      slot.bg = 'rgba(12, 54, 82, 0.96)';
      slot.border = '#38bdf8';
      slot.fg = '#ffe793';
      slot.width = wideDebuffW;
    }
    if (st.bleedStacks > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? `BLEED ×${st.bleedStacks}` : `🩸 ×${st.bleedStacks}`;
      slot.bg = 'rgba(136, 19, 55, 0.95)';
      slot.border = '#fb7185';
      slot.fg = '#fecdd3';
      slot.width = highContrast ? wideDebuffW : Math.max(42, Math.round(46 * refScale));
    }
    if (st.burnStacks > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? `BRN${st.burnStacks}` : `🔥${st.burnStacks}`;
      slot.bg = 'rgba(154, 52, 18, 0.94)';
      slot.border = '#fb923c';
      slot.fg = '#fed7aa';
      slot.width = minElemW;
    }
    if (st.chillRemainingSec > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? 'CHL' : '❄️';
      slot.bg = 'rgba(14, 116, 144, 0.94)';
      slot.border = '#67e8f9';
      slot.fg = '#cffafe';
      slot.width = minElemW;
    }
    if (st.shockStacks > 0) {
      const slot = STATUS_PILL_SCRATCH[pillCount++];
      slot.text = highContrast ? `SHK${st.shockStacks}` : `⚡${st.shockStacks}`;
      slot.bg = 'rgba(30, 58, 138, 0.94)';
      slot.border = '#fde047';
      slot.fg = '#fef08a';
      slot.width = minElemW;
    }

    const pillH = Math.max(14, Math.round(16 * refScale));
    const gap = 4 * refScale;
    let totalW = (pillCount - 1) * gap;
    for (let i = 0; i < pillCount; i++) {
      totalW += STATUS_PILL_SCRATCH[i].width;
    }
    let cursorX = ex - totalW * 0.5;
    const pillY = barY + barH + 5;
    hudBottomY = pillY + pillH;

    ctx.save();
    ctx.font = `800 ${Math.max(9, Math.round(10 * refScale))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < pillCount; i++) {
      const pill = STATUS_PILL_SCRATCH[i];
      ctx.fillStyle = pill.bg;
      ctx.strokeStyle = pill.border;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(cursorX, pillY, pill.width, pillH, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pill.fg;
      ctx.fillText(pill.text, cursorX + pill.width * 0.5, pillY + pillH * 0.5);
      cursorX += pill.width + gap;
    }
    ctx.restore();
  }

  // Expose exact drawn sprite bounds & HUD ceiling into reusable struct (zero allocations)
  if (outBounds) {
    outBounds.x = ex + (-spriteDrawSize * 0.5 + feintJitterX) * scale;
    outBounds.y = ey + (-spriteDrawSize + 10) * scale;
    outBounds.width = spriteDrawSize * scale;
    outBounds.height = spriteDrawSize * scale;
    outBounds.centerX = ex;
    outBounds.scale = scale;
    outBounds.hpBarTopY = barY;
    outBounds.hudBottomY = hudBottomY;
    outBounds.valid = true;
  }

  // Crisp PUNISH pill above enemy HP bar during Perfect Parry window (lightweight multi-stroke glow)
  if (isPunishActive && enemy.hp > 0) {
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

/**
 * Stateless, zero-shadowBlur, zero-allocation Boss `'signature'` strike impact overlay
 * rendered for 280ms when a Road Boss unleashes its 3rd signature smash or spell.
 */
export function drawBossSignatureImpactVfx(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vfx: BossSignatureVfxState,
  reducedMotion: boolean,
): void {
  if (!vfx.active || vfx.duration <= 0) return;
  const t = Math.min(1, Math.max(0, vfx.elapsed / vfx.duration));
  const alpha = (1 - t) * (reducedMotion ? 0.5 : 0.92);
  if (alpha <= 0.02) return;

  const refScale = getRefScale(h);
  const cx = w * 0.5;
  const roadFootY = h * 0.69;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (vfx.archetype) {
    case 'warlord_boss': {
      // Expanding gold-crimson jagged earth-crack shockwave arcs across the road
      const r = (48 + t * 190) * refScale;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = (7 - t * 4) * refScale;
      ctx.beginPath();
      ctx.ellipse(cx, roadFootY + 8 * refScale, r, r * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffe793';
      ctx.lineWidth = (3.4 - t * 2) * refScale;
      ctx.beginPath();
      ctx.ellipse(cx, roadFootY + 8 * refScale, r * 0.82, r * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (!reducedMotion) {
        ctx.strokeStyle = '#f5c84c';
        ctx.lineWidth = 2.6 * refScale;
        for (let i = -2; i <= 2; i++) {
          const sx = cx + i * 26 * refScale;
          const ex = cx + i * (58 + t * 45) * refScale;
          const ey = roadFootY + (44 + t * 90) * refScale;
          ctx.beginPath();
          ctx.moveTo(sx, roadFootY);
          ctx.lineTo((sx + ex) * 0.5 + (i % 2 === 0 ? 10 : -10) * refScale, (roadFootY + ey) * 0.5);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      }
      break;
    }

    case 'mire_hydra_boss': {
      // Tri-lane emerald-amber venomous acid spray streaks
      const reach = (0.35 + t * 0.65) * h * 0.42;
      for (let lane = -1; lane <= 1; lane++) {
        const startX = cx + lane * 26 * refScale;
        const endX = cx + lane * (115 + t * 50) * refScale;
        const startY = roadFootY - 76 * refScale;
        const endY = startY + reach;
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = (12 - t * 6) * refScale;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = '#bef264';
        ctx.lineWidth = (4.5 - t * 2.5) * refScale;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }
      break;
    }

    case 'behemoth_boss': {
      // Three erupting molten-gold/orange basalt magma columns along road flanks
      const colH = (110 + (1 - Math.abs(t - 0.35)) * 120) * refScale;
      const colW = (24 - t * 10) * refScale;
      for (let i = -1; i <= 1; i++) {
        const x = cx + i * 96 * refScale;
        const baseY = roadFootY + (i === 0 ? 18 : 6) * refScale;
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(x - colW * 0.65, baseY - colH, colW * 1.3, colH);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(x - colW * 0.28, baseY - colH * 0.92, colW * 0.56, colH * 0.92);
      }
      break;
    }

    case 'glacier_sovereign_boss': {
      // Converging jagged pale-cyan crystal ice spears shattering downward
      for (let i = -2; i <= 2; i++) {
        const topX = cx + i * 74 * refScale;
        const tipX = cx + i * 32 * refScale;
        const topY = roadFootY - (190 - t * 55) * refScale;
        const tipY = roadFootY + (14 + t * 52) * refScale;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(topX - 9 * refScale, topY);
        ctx.lineTo(topX + 9 * refScale, topY);
        ctx.lineTo(tipX, tipY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.moveTo(topX - 3.5 * refScale, topY + 6 * refScale);
        ctx.lineTo(topX + 3.5 * refScale, topY + 6 * refScale);
        ctx.lineTo(tipX, tipY - 8 * refScale);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'warden_boss': {
      // Towering vertical purplish-obsidian & shining-gold judgment beam down road centerline
      const beamW = (46 - t * 24) * refScale;
      ctx.fillStyle = 'rgba(139, 92, 246, 0.55)';
      ctx.fillRect(cx - beamW * 0.85, 0, beamW * 1.7, roadFootY + 75 * refScale);
      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(cx - beamW * 0.42, 0, beamW * 0.84, roadFootY + 75 * refScale);
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(cx - beamW * 0.16, 0, beamW * 0.32, roadFootY + 75 * refScale);

      // Radial gold impact ring at road base
      const ringR = (32 + t * 150) * refScale;
      ctx.strokeStyle = '#ffe793';
      ctx.lineWidth = (4 - t * 2.5) * refScale;
      ctx.beginPath();
      ctx.ellipse(cx, roadFootY + 10 * refScale, ringR, ringR * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    default:
      break;
  }

  ctx.restore();
}

function drawBanditSilhouette(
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

function drawBoarSilhouette(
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

function drawBruteSilhouette(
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
