import { spriteAtlas } from '../../assets/sprites';
import type { Rarity, WeaponVisualArchetype } from '../../engine';
import { getRefScale, RARITY_GLOW, WEAPON_FEEL_PROFILES } from './constants';
import type { WeaponAnimState } from './types';

export interface DrawWeaponParams {
  archetype: WeaponVisualArchetype;
  rarity: Rarity | null;
  isDefendActive: boolean;
  isMarching: boolean;
  bobClock: number;
  weaponAnim: WeaponAnimState;
  weaponAnimPunish: boolean;
}

export function drawWeaponViewmodel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  params: DrawWeaponParams,
): void {
  const {
    archetype,
    rarity,
    isDefendActive,
    isMarching,
    bobClock,
    weaponAnim,
    weaponAnimPunish,
  } = params;
  const cx = w * 0.5;
  const refScale = getRefScale(h);
  // Raise & subtly center weapon on narrow portrait viewports so it clears the right-thumb cluster
  const isMobilePortrait = w < 768;
  const baseX = isMobilePortrait
    ? cx + Math.min(w * 0.18, h * 0.22)
    : cx + Math.min(w * 0.26, h * 0.26);
  const baseY = isMobilePortrait ? h * 0.76 : h * 0.87;
  const bobX = Math.cos(bobClock) * (isMarching ? 7 : 2) * refScale;
  const bobY = Math.abs(Math.sin(bobClock)) * (isMarching ? 9 : 2.5) * refScale;

  let offsetX = bobX;
  let offsetY = bobY;
  let angle = -0.22;
  let slashArcAlpha = 0;
  let slashArcColor = '#e2e8f0';

  const t = weaponAnim.duration > 0 ? Math.min(1, weaponAnim.elapsed / weaponAnim.duration) : 0;
  const feelProfile = WEAPON_FEEL_PROFILES[archetype];

  if (
    weaponAnim.kind === 'basic' ||
    weaponAnim.kind === 'special' ||
    weaponAnim.kind === 'ultimate'
  ) {
    const swing = Math.sin(t * Math.PI);
    const reach =
      (weaponAnim.kind === 'ultimate' ? 1.45 : weaponAnim.kind === 'special' ? 1.2 : 1.0) *
      (feelProfile.slashStyle === 'flick'
        ? 0.85
        : feelProfile.slashStyle === 'cleave'
          ? 1.16
          : 1.0);
    if (feelProfile.slashStyle === 'crush') {
      // Heavy overhead vertical hammer crush
      offsetX -= swing * 66 * reach * refScale;
      offsetY -= Math.sin(Math.min(1, t * 1.4) * Math.PI) * 72 * reach * refScale - t * 34 * refScale;
      angle = -0.15 - swing * 1.65;
    } else {
      offsetX -= swing * 96 * reach * refScale;
      offsetY -= swing * 48 * reach * refScale;
      angle = -0.22 - swing * (feelProfile.slashStyle === 'flick' ? 1.05 : 1.42);
    }
    slashArcAlpha = (1 - t) * 0.88;
    slashArcColor = weaponAnimPunish
      ? '#fde047'
      : weaponAnim.kind === 'ultimate'
        ? '#fde047'
        : weaponAnim.kind === 'special'
          ? '#60a5fa'
          : feelProfile.slashStyle === 'arcane'
            ? '#d8b4fe'
            : archetype === 'greatsword'
              ? '#f5c84c'
              : '#f8fafc';
  } else if (isDefendActive || weaponAnim.kind === 'block') {
    // Raise weapon horizontally into centered defensive guard stance
    offsetX = cx - baseX;
    offsetY = -h * 0.08;
    angle = -1.42;
  } else if (weaponAnim.kind === 'dodge') {
    // Swift lateral evade weave
    const weave = Math.sin(t * Math.PI);
    offsetX += weave * 46 * refScale;
    offsetY += weave * 18 * refScale;
    angle = 0.25 * weave;
  }

  // Draw distinct per-weapon slash trail / crush shockwave / arcane crescent (zero shadowBlur)
  if (slashArcAlpha > 0.02) {
    const arcR = Math.min(w * 0.3, h * 0.2) * (feelProfile.slashStyle === 'cleave' ? 1.12 : 1);
    const halfSpan = Math.PI * 0.43 * feelProfile.slashArcSpan;
    const centerAngle = Math.PI * 1.35;
    const startAngle = centerAngle - halfSpan + t * 0.14 * Math.PI;
    const endAngle = centerAngle + halfSpan - (1 - t) * 0.18 * Math.PI;
    const baseW =
      (weaponAnim.kind === 'ultimate'
        ? Math.max(12, feelProfile.slashArcWidth * 1.25)
        : weaponAnimPunish
          ? Math.max(9, feelProfile.slashArcWidth * 1.12)
          : feelProfile.slashArcWidth) * refScale;

    ctx.save();
    ctx.lineCap = 'round';

    if (feelProfile.slashStyle === 'crush') {
      // Heavy vertical smash streak + expanding radial ground shock-dust ring
      const strikeY = h * 0.56;
      ctx.strokeStyle = slashArcColor;
      ctx.globalAlpha = slashArcAlpha * 0.4;
      ctx.lineWidth = baseW * 1.9;
      ctx.beginPath();
      ctx.moveTo(cx + 12 * refScale, h * 0.28);
      ctx.lineTo(cx, strikeY);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = slashArcAlpha * 0.85;
      ctx.lineWidth = Math.max(2, baseW * 0.42);
      ctx.beginPath();
      ctx.moveTo(cx + 12 * refScale, h * 0.28);
      ctx.lineTo(cx, strikeY);
      ctx.stroke();

      // Radial shock-dust ring expanding beneath impact
      const dustR = (26 + t * 72) * refScale;
      ctx.strokeStyle = weaponAnimPunish ? '#ffe793' : '#e2e8f0';
      ctx.globalAlpha = slashArcAlpha * 0.65;
      ctx.lineWidth = Math.max(1.8, (5.5 - t * 3.5) * refScale);
      ctx.beginPath();
      ctx.ellipse(cx, h * 0.64, dustR, dustR * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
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

      // Bright razor leading edge (molten gold core on arcane staff)
      ctx.strokeStyle = feelProfile.slashStyle === 'arcane' ? '#ffe793' : '#ffffff';
      ctx.globalAlpha = slashArcAlpha * 0.88;
      ctx.lineWidth = Math.max(1.6, baseW * 0.36);
      ctx.beginPath();
      ctx.arc(cx, h * 0.52, arcR + baseW * 0.22, startAngle + 0.14, endAngle);
      ctx.stroke();

      // Shimmering violet-gold spark motes along the Runic Staff arcane crescent
      if (feelProfile.slashStyle === 'arcane') {
        for (let i = 0; i < 5; i++) {
          const frac = i / 4;
          const a = startAngle + (endAngle - startAngle) * frac;
          const sx = cx + Math.cos(a) * (arcR + (i % 2 === 0 ? 7 : -6) * refScale);
          const sy = h * 0.52 + Math.sin(a) * (arcR + (i % 2 === 0 ? 7 : -6) * refScale);
          ctx.fillStyle = i % 2 === 0 ? '#ffe793' : '#d8b4fe';
          ctx.globalAlpha = slashArcAlpha * 0.95;
          ctx.beginPath();
          ctx.arc(sx, sy, (2.4 + (1 - t) * 1.8) * refScale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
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
    const drawSize =
      archetype === 'unarmed'
        ? 116
        : archetype === 'greatsword' || archetype === 'arcane_staff'
          ? 166
          : 148;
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

    case 'greatsword': {
      // Broad obsidian two-handed blade with glowing gold rune fuller
      ctx.fillStyle = '#24163b';
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(-11, -126);
      ctx.lineTo(0, -148);
      ctx.lineTo(11, -126);
      ctx.lineTo(13, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-3, -124, 6, 114);
      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-32, -5, 64, 10);
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-6, 5, 12, 34);
      break;
    }

    case 'arcane_staff': {
      // Obsidian warstaff with violet-gold orb crown
      ctx.fillStyle = '#24163b';
      ctx.fillRect(-5, -110, 10, 140);
      ctx.fillStyle = '#f5c84c';
      ctx.fillRect(-16, -116, 32, 8);
      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, -130, 18, Math.PI * 0.15, Math.PI * 0.85, true);
      ctx.stroke();
      ctx.fillStyle = '#a855f7';
      ctx.beginPath();
      ctx.arc(0, -132, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe793';
      ctx.beginPath();
      ctx.arc(-3, -135, 4, 0, Math.PI * 2);
      ctx.fill();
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
