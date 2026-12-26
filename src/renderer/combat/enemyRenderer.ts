import { spriteAtlas, type EnemySpriteTag } from '../../assets/sprites';
import type { ActiveEnemy } from '../../engine';
import { getEnemyScreenAnchor, getRefScale, TIMING_TUNING } from './constants';
import { drawEnemyStatusMicroParticles } from './particles';
import type { DyingEnemyVfx, EnemyGhostHpState } from './types';

export interface DrawEnemyParams {
  enemy: ActiveEnemy;
  bobClock: number;
  enemyFlashRemainingSec: number;
  ghostHp: EnemyGhostHpState;
  isPunishActive: boolean;
  punishMultiplier: number;
  reducedMotion: boolean;
  highContrast: boolean;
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
    ghostHp,
    isPunishActive,
    punishMultiplier,
    reducedMotion,
    highContrast,
  } = params;
  const { x, footY, scale } = getEnemyScreenAnchor(w, h, enemy.distance);
  const refScale = getRefScale(h);
  const strideBob =
    enemy.phase === 'approaching' ? Math.abs(Math.sin(bobClock * 1.4)) * 7 * scale : 0;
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
    const enragePulse = 0.5 + 0.5 * Math.sin(bobClock * 16);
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

  // Subtle golden shimmer aura behind enemy while Perfect Parry Punish is active
  if (isPunishActive && enemy.distance <= 0.01) {
    const shimmerPulse = 0.5 + 0.5 * Math.sin(bobClock * 14);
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

  const flash = enemyFlashRemainingSec > 0;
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
      frameIndex = iTag.from + (Math.floor(bobClock * 0.75) % span);
    }

    const rect = enemySprite.frames[frameIndex] ?? enemySprite.frames[0];
    const spriteDrawSize = enemy.isBoss ? 182 : 156;
    const feintJitterX =
      tag === 'telegraph' && enemy.feintRemainingSec > 0
        ? Math.sin(bobClock * 42) * 3.5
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

  // Subtle status-effect micro-particles orbiting/rising around afflicted enemies
  drawEnemyStatusMicroParticles(ctx, ex, ey, scale, enemy, bobClock, reducedMotion);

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
    const pillW = Math.max(
      highContrast ? 34 : 26,
      Math.round((highContrast ? 38 : 30) * refScale),
    );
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

export function drawDyingEnemySprite(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vfx: DyingEnemyVfx,
): void {
  const enemySprite = spriteAtlas.getEnemySprite(vfx.archetype);
  if (!enemySprite) return;

  const progress = Math.min(1, vfx.elapsed / Math.max(0.01, vfx.duration));
  const { x, footY, scale } = getEnemyScreenAnchor(w, h, progress * 0.14);
  const deathFrameIdx = enemySprite.tags.death.from;
  const rect =
    enemySprite.frames[deathFrameIdx] ?? enemySprite.frames[enemySprite.frames.length - 1];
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
