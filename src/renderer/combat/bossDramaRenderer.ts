import { ENDLESS_START_WAVE, type ActiveEnemy, type CombatState } from '../../engine';
import {
  BOSS_DRAMA_TUNING,
  getEnemyScreenAnchor,
  getRefScale,
  ROAD_PERSPECTIVE,
} from './constants';
import type { BossDramaState, RenderedEnemyBounds } from './types';

export function createBossDramaState(): BossDramaState {
  return {
    seenEnemyInstanceId: null,
    bossIntroActive: false,
    bossIntroElapsedSec: 0,
    bossIntroName: '',
    bossIntroKicker: 'ROAD BOSS',
    prevEnraged: false,
    enrageArenaActive: false,
    enrageBurstActive: false,
    enrageBurstElapsedSec: 0,
    enrageCrestActive: false,
    enrageCrestElapsedSec: 0,
    enrageEmberAccumSec: 0,
    enrageEmberSideParity: false,
    championArrivalActive: false,
    championArrivalElapsedSec: 0,
  };
}

export function resetBossDramaState(state: BossDramaState): void {
  state.seenEnemyInstanceId = null;
  state.bossIntroActive = false;
  state.bossIntroElapsedSec = 0;
  state.bossIntroName = '';
  state.bossIntroKicker = 'ROAD BOSS';
  state.prevEnraged = false;
  state.enrageArenaActive = false;
  state.enrageBurstActive = false;
  state.enrageBurstElapsedSec = 0;
  state.enrageCrestActive = false;
  state.enrageCrestElapsedSec = 0;
  state.enrageEmberAccumSec = 0;
  state.enrageEmberSideParity = false;
  state.championArrivalActive = false;
  state.championArrivalElapsedSec = 0;
}

/**
 * Identifies non-Boss Champions / Wave 5 Mid-Bosses / Elite Ambush Champions read-only
 * from `ActiveEnemy` without matching standard foes or full Road Bosses.
 */
export function isChampionEnemy(enemy: ActiveEnemy | null): boolean {
  if (!enemy || enemy.isBoss) return false;
  if (enemy.isMidBoss) return true;
  const lower = enemy.name.toLowerCase();
  return lower.includes('champion') || lower.includes('elite');
}

export interface BossDramaSyncResult {
  triggeredBossIntro: boolean;
  triggeredEnrage: boolean;
  triggeredChampion: boolean;
}

/**
 * Observes live `CombatState` read-only and triggers one-shot Boss Intro, Phase 2 Enrage,
 * and Champion arrival states cleanly once per unique enemy spawn / enrage transition.
 */
export function syncBossDramaState(
  state: BossDramaState,
  combat: CombatState,
): BossDramaSyncResult {
  const result: BossDramaSyncResult = {
    triggeredBossIntro: false,
    triggeredEnrage: false,
    triggeredChampion: false,
  };

  const enemy = combat.enemy;
  if (!enemy || enemy.hp <= 0 || combat.status !== 'fighting') {
    if (!enemy) {
      state.seenEnemyInstanceId = null;
    }
    state.bossIntroActive = false;
    state.enrageArenaActive = false;
    state.enrageBurstActive = false;
    state.enrageCrestActive = false;
    state.prevEnraged = false;
    state.championArrivalActive = false;
    return result;
  }

  // Detect newly spawned unique enemy (scoped by waveNumber so Endless Wave 15+ bosses re-trigger cleanly)
  const spawnKey = `${combat.waveNumber}:${enemy.instanceId}`;
  if (spawnKey !== state.seenEnemyInstanceId) {
    state.seenEnemyInstanceId = spawnKey;
    state.enrageBurstActive = false;
    state.enrageBurstElapsedSec = 0;
    state.enrageCrestActive = false;
    state.enrageCrestElapsedSec = 0;
    state.prevEnraged = enemy.isBoss && enemy.isEnraged;
    state.enrageArenaActive = enemy.isBoss && enemy.isEnraged;

    if (enemy.isBoss) {
      state.bossIntroActive = true;
      state.bossIntroElapsedSec = 0;
      state.bossIntroName = enemy.name.toUpperCase();
      state.bossIntroKicker =
        combat.waveNumber >= ENDLESS_START_WAVE ? 'ENDLESS BOSS' : 'ROAD BOSS';
      state.championArrivalActive = false;
      result.triggeredBossIntro = true;
    } else if (isChampionEnemy(enemy)) {
      state.bossIntroActive = false;
      state.championArrivalActive = true;
      state.championArrivalElapsedSec = 0;
      result.triggeredChampion = true;
    } else {
      state.bossIntroActive = false;
      state.championArrivalActive = false;
    }
    return result;
  }

  // Detect exact Phase 2 Enrage transition (!prevEnraged && enemy.isEnraged)
  if (enemy.isBoss && enemy.isEnraged && !state.prevEnraged) {
    state.prevEnraged = true;
    state.enrageArenaActive = true;
    state.enrageBurstActive = true;
    state.enrageBurstElapsedSec = 0;
    state.enrageCrestActive = true;
    state.enrageCrestElapsedSec = 0;
    result.triggeredEnrage = true;
  } else if (!enemy.isBoss || !enemy.isEnraged) {
    state.enrageArenaActive = false;
    state.prevEnraged = false;
  }

  return result;
}

export function advanceBossDramaTimers(
  state: BossDramaState,
  vfxDt: number,
  reducedMotion: boolean,
): { spawnEnrageEmber: boolean; emberSide: 'left' | 'right' } {
  if (state.bossIntroActive) {
    state.bossIntroElapsedSec += vfxDt;
    if (state.bossIntroElapsedSec >= BOSS_DRAMA_TUNING.bossIntroDurationSec) {
      state.bossIntroActive = false;
    }
  }

  if (state.enrageBurstActive) {
    state.enrageBurstElapsedSec += vfxDt;
    if (state.enrageBurstElapsedSec >= BOSS_DRAMA_TUNING.enrageBurstDurationSec) {
      state.enrageBurstActive = false;
    }
  }

  if (state.enrageCrestActive) {
    state.enrageCrestElapsedSec += vfxDt;
    if (state.enrageCrestElapsedSec >= BOSS_DRAMA_TUNING.enrageCrestDurationSec) {
      state.enrageCrestActive = false;
    }
  }

  if (state.championArrivalActive) {
    state.championArrivalElapsedSec += vfxDt;
    if (state.championArrivalElapsedSec >= BOSS_DRAMA_TUNING.championArrivalDurationSec) {
      state.championArrivalActive = false;
    }
  }

  if (state.enrageArenaActive && !reducedMotion) {
    state.enrageEmberAccumSec += vfxDt;
    if (state.enrageEmberAccumSec >= BOSS_DRAMA_TUNING.enrageEmberIntervalSec) {
      state.enrageEmberAccumSec = 0;
      state.enrageEmberSideParity = !state.enrageEmberSideParity;
      return {
        spawnEnrageEmber: true,
        emberSide: state.enrageEmberSideParity ? 'left' : 'right',
      };
    }
  } else {
    state.enrageEmberAccumSec = 0;
  }

  return { spawnEnrageEmber: false, emberSide: 'left' };
}

/**
 * Returns `0..1` landing settle squash pulse during the first `360ms` of a Road Boss arrival
 * (always `0` under `reducedMotion: true`).
 */
export function getBossArrivalSettleRatio(
  state: Readonly<BossDramaState>,
  reducedMotion: boolean,
): number {
  if (reducedMotion || !state.bossIntroActive) return 0;
  const t = state.bossIntroElapsedSec / BOSS_DRAMA_TUNING.bossIntroSettleDurationSec;
  if (t < 0 || t >= 1) return 0;
  return Math.sin(t * Math.PI) * (1 - t * 0.35);
}

/**
 * Draws Boss Intro horizon dimming (`<= 0.28` alpha) and persistent Phase 2 Enrage
 * crimson-obsidian sky/horizon tint (`<= 0.14` alpha) using pure stepped `fillRect`
 * bands (zero per-frame gradients, zero shadow-blur). Drawn BEFORE enemy & telegraph.
 */
export function drawBossArenaAtmosphere(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: Readonly<BossDramaState>,
): void {
  const horizonY = h * ROAD_PERSPECTIVE.horizonYFrac;

  // 1. Boss Intro brisk horizon atmospheric dim (peaks at ~200ms, eases back to 0 by 950ms)
  if (state.bossIntroActive) {
    const t = state.bossIntroElapsedSec / BOSS_DRAMA_TUNING.bossIntroDurationSec;
    if (t >= 0 && t < 1) {
      const env = t < 0.22 ? t / 0.22 : Math.max(0, 1 - (t - 0.22) / 0.78);
      const alpha = BOSS_DRAMA_TUNING.bossIntroHorizonMaxAlpha * env;
      if (alpha > 0.005) {
        ctx.save();
        ctx.fillStyle = '#08050e';
        ctx.globalAlpha = alpha;
        ctx.fillRect(-16, -16, w + 32, horizonY + 16);
        ctx.globalAlpha = alpha * 0.45;
        ctx.fillRect(-16, horizonY, w + 32, h * 0.12);
        ctx.restore();
      }
    }
  }

  // 2. Persistent Phase 2 Enrage restrained crimson-obsidian sky & horizon tint
  if (state.enrageArenaActive) {
    const maxAlpha = BOSS_DRAMA_TUNING.enrageSkyMaxAlpha;
    ctx.save();
    ctx.fillStyle = '#4c0519';
    ctx.globalAlpha = maxAlpha;
    ctx.fillRect(-16, -16, w + 32, horizonY * 0.68 + 16);

    ctx.fillStyle = '#7f1d1d';
    ctx.globalAlpha = maxAlpha * 0.72;
    ctx.fillRect(-16, horizonY * 0.68, w + 32, horizonY * 0.34);

    ctx.fillStyle = '#9f1239';
    ctx.globalAlpha = maxAlpha * 0.35;
    ctx.fillRect(-16, horizonY, w + 32, h * 0.08);
    ctx.restore();
  }
}

function drawDiamondFinial(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

function drawPerspectiveOctagonSigil(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotRad: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rotRad + (i * Math.PI) / 4;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draws grounded sigils, Boss Intro / Enrage ground shock-rings, and On-Road Champion
 * halos & gilded pedestal rings strictly BEHIND the enemy sprite and BEFORE `drawTelegraphOverlay`.
 */
export function drawBehindEnemyDrama(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  enemy: ActiveEnemy | null,
  state: Readonly<BossDramaState>,
  clockSec: number,
  reducedMotion: boolean,
): void {
  if (!enemy || enemy.hp <= 0) return;

  const anchor = getEnemyScreenAnchor(w, h, enemy.distance);
  const ex = anchor.x;
  const footY = anchor.footY;
  const scale = anchor.scale;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Boss Intro Arrival Ground Dust Ring (0..360ms)
  if (enemy.isBoss && state.bossIntroActive) {
    const t = state.bossIntroElapsedSec / BOSS_DRAMA_TUNING.bossIntroSettleDurationSec;
    if (t >= 0 && t < 1) {
      const fade = Math.max(0, 1 - t);
      const rx = (44 + (reducedMotion ? 36 : t * 88)) * scale;
      const ry = rx * 0.27;

      ctx.strokeStyle = '#08050e';
      ctx.globalAlpha = fade * 0.85;
      ctx.lineWidth = 6.5 * scale;
      ctx.beginPath();
      ctx.ellipse(ex, footY + 5 * scale, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#f5c84c';
      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = 2.6 * scale;
      ctx.stroke();
    }
  }

  // 2. Persistent Phase 2 Enrage Boss Ground Octagonal Rune Sigil (behind Boss sprite)
  if (enemy.isBoss && state.enrageArenaActive) {
    const rx = 74 * scale;
    const ry = 20 * scale;
    const rot = reducedMotion ? Math.PI / 8 : clockSec * 0.65;
    const sigilY = footY + 5 * scale;

    // Outer obsidian-framed crimson octagonal rune ring
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = 6.2 * scale;
    drawPerspectiveOctagonSigil(ctx, ex, sigilY, rx, ry, rot);
    ctx.stroke();

    ctx.strokeStyle = '#fb7185';
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();

    // Inner counter-angled gold rune octagon
    ctx.strokeStyle = '#f5c84c';
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 1.6 * scale;
    drawPerspectiveOctagonSigil(ctx, ex, sigilY, rx * 0.72, ry * 0.72, -rot * 0.85);
    ctx.stroke();

    // 4 cardinal outer rune spokes
    ctx.strokeStyle = '#ffe793';
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2;
      ctx.moveTo(ex + Math.cos(a) * rx * 0.74, sigilY + Math.sin(a) * ry * 0.74);
      ctx.lineTo(ex + Math.cos(a) * rx * 1.12, sigilY + Math.sin(a) * ry * 1.12);
    }
    ctx.stroke();
  }

  // 3. One-Shot Phase 2 Enrage Transition Double Crimson-Gold Shockwave Rings (0..560ms)
  if (enemy.isBoss && state.enrageBurstActive) {
    const t = state.enrageBurstElapsedSec / BOSS_DRAMA_TUNING.enrageBurstDurationSec;
    if (t >= 0 && t < 1) {
      for (let ring = 0; ring < 2; ring++) {
        const delay = ring * 0.14;
        if (t < delay) continue;
        const u = Math.min(1, (t - delay) / (1 - delay));
        const fade = Math.max(0, 1 - u);
        const rx = (48 + (reducedMotion ? 44 + ring * 22 : u * (132 - ring * 22))) * scale;
        const ry = rx * 0.27;

        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = fade * 0.88;
        ctx.lineWidth = (7.5 - ring * 1.5) * scale;
        ctx.beginPath();
        ctx.ellipse(ex, footY + 5 * scale, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ring === 0 ? '#fb7185' : '#f5c84c';
        ctx.globalAlpha = fade * 0.96;
        ctx.lineWidth = (3.4 - ring * 0.8) * scale;
        ctx.stroke();
      }
    }
  }

  // 4. On-Road Visual Champion Identity (Wave 5 Mid-Bosses & Elite Champions ONLY — not regular mobs or Bosses)
  if (isChampionEnemy(enemy)) {
    const pedRx = 54 * scale;
    const pedRy = 15 * scale;
    const pedY = footY + 4 * scale;

    // 4a. Grounded Elite Pedestal Ring (under contact shadow)
    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 5.4 * scale;
    ctx.beginPath();
    ctx.ellipse(ex, pedY, pedRx, pedRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#f5c84c';
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2.2 * scale;
    ctx.stroke();

    // 4b. Gilded Hovering Rune Halo behind upper silhouette
    const floatY = reducedMotion ? 0 : Math.sin(clockSec * 2.8) * 2.0 * scale;
    const haloCy = footY - 102 * scale + floatY;
    const haloR = 54 * scale;
    const startA = Math.PI * 1.12;
    const endA = Math.PI * 1.88;

    ctx.strokeStyle = '#08050e';
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = 6.2 * scale;
    ctx.beginPath();
    ctx.arc(ex, haloCy, haloR, startA, endA);
    ctx.stroke();

    ctx.strokeStyle = '#f5c84c';
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 2.4 * scale;
    ctx.stroke();

    ctx.strokeStyle = '#ffe793';
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.arc(ex, haloCy, haloR - 5.5 * scale, startA + 0.14, endA - 0.14);
    ctx.stroke();

    // 3 crisp diamond crest points along the Champion halo arc
    for (let i = 0; i < 3; i++) {
      const a = startA + ((endA - startA) * i) / 2;
      const dx = ex + Math.cos(a) * haloR;
      const dy = haloCy + Math.sin(a) * haloR;
      const r = (i === 1 ? 4.8 : 3.6) * scale;

      ctx.fillStyle = '#08050e';
      ctx.globalAlpha = 0.88;
      drawDiamondFinial(ctx, dx, dy, r + 1.5 * scale);
      ctx.fill();

      ctx.fillStyle = i === 1 ? '#fffbeb' : '#ffe793';
      ctx.globalAlpha = 0.96;
      drawDiamondFinial(ctx, dx, dy, r);
      ctx.fill();
    }

    // 4c. Brief Champion Arrival gold dust ring flare (0..320ms)
    if (state.championArrivalActive) {
      const t = state.championArrivalElapsedSec / BOSS_DRAMA_TUNING.championArrivalDurationSec;
      if (t >= 0 && t < 1) {
        const fade = Math.max(0, 1 - t);
        const rx = (38 + (reducedMotion ? 26 : t * 62)) * scale;
        const ry = rx * 0.27;
        ctx.strokeStyle = '#08050e';
        ctx.globalAlpha = fade * 0.8;
        ctx.lineWidth = 5 * scale;
        ctx.beginPath();
        ctx.ellipse(ex, pedY, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffe793';
        ctx.globalAlpha = fade * 0.92;
        ctx.lineWidth = 2.2 * scale;
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

/**
 * Draws the sculpted Obsidian & Gold Road Boss Intro Title Crest or Phase 2 Enrage Crest
 * in a safe upper-sky corridor clear of both the Enemy HP Bar and Bottom HUD Console.
 * Immediately suppresses/yields if the enemy has an active telegraph or `activeMove` so
 * it NEVER overlaps a strike-apex reticle. Drawn strictly BEFORE `drawTelegraphOverlay`.
 */
export function drawBossDramaCrest(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  enemy: ActiveEnemy | null,
  enemyBounds: Readonly<RenderedEnemyBounds>,
  state: Readonly<BossDramaState>,
  reducedMotion: boolean,
): void {
  // Yield immediately whenever an active enemy telegraph / move is underway
  if (enemy && (enemy.phase === 'telegraph' || enemy.activeMove !== null)) {
    return;
  }

  let mode: 'intro' | 'enrage' | null = null;
  let alpha = 0;
  let slideScale = 1;
  let kicker = '';
  let headline = '';

  if (state.enrageCrestActive) {
    const t = state.enrageCrestElapsedSec;
    const dur = BOSS_DRAMA_TUNING.enrageCrestDurationSec;
    if (t >= 0 && t < dur) {
      mode = 'enrage';
      const inAlpha = Math.min(1, t / 0.12);
      const outAlpha = Math.min(1, (dur - t) / 0.18);
      alpha = Math.min(inAlpha, outAlpha);
      slideScale = reducedMotion ? 1 : 0.92 + 0.08 * inAlpha;
      kicker = 'PHASE II';
      headline = 'ENRAGED';
    }
  } else if (state.bossIntroActive) {
    const t = state.bossIntroElapsedSec;
    if (t >= BOSS_DRAMA_TUNING.bossIntroTitleStartSec && t <= BOSS_DRAMA_TUNING.bossIntroTitleEndSec) {
      mode = 'intro';
      const sinceStart = t - BOSS_DRAMA_TUNING.bossIntroTitleStartSec;
      const untilEnd = BOSS_DRAMA_TUNING.bossIntroTitleEndSec - t;
      const inAlpha = Math.min(1, sinceStart / BOSS_DRAMA_TUNING.bossIntroTitleFadeInSec);
      const outAlpha = Math.min(1, untilEnd / BOSS_DRAMA_TUNING.bossIntroTitleFadeOutSec);
      alpha = Math.min(inAlpha, outAlpha);
      slideScale = reducedMotion ? 1 : 0.9 + 0.1 * inAlpha;
      kicker = state.bossIntroKicker;
      headline = state.bossIntroName;
    }
  }

  if (!mode || alpha <= 0.01) return;

  const refScale = getRefScale(h);
  const cx = w * 0.5;
  const crestW = Math.min(w - 32, Math.max(220, 278 * refScale));
  const crestH = Math.max(46, 52 * refScale);
  // Safe sky band strictly below top bar (~54px) and clear above Enemy HP bar
  const maxSafeBottom = enemyBounds.valid ? enemyBounds.hpBarTopY - 22 * refScale : h * 0.28;
  const crestY = Math.max(58 * refScale, Math.min(h * 0.125, maxSafeBottom - crestH));
  const isEnrage = mode === 'enrage';

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, crestY + crestH * 0.5);
  ctx.scale(slideScale, slideScale);

  const halfW = crestW * 0.5;
  const halfH = crestH * 0.5;

  // Outer #08050e bevel frame
  ctx.fillStyle = '#08050e';
  ctx.beginPath();
  ctx.roundRect(-halfW - 3, -halfH - 2, crestW + 6, crestH + 6, 11);
  ctx.fill();

  // Sculpted obsidian (or obsidian-crimson) inner slab
  ctx.fillStyle = isEnrage ? '#1d0816' : '#0f0a1b';
  ctx.strokeStyle = isEnrage ? '#fb7185' : '#f5c84c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-halfW, -halfH, crestW, crestH, 9);
  ctx.fill();
  ctx.stroke();

  // Crisp top specular gold/crimson hairline
  ctx.strokeStyle = isEnrage ? '#ffe793' : '#ffe793';
  ctx.globalAlpha = alpha * 0.45;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-halfW + 14, -halfH + 2.5);
  ctx.lineTo(halfW - 14, -halfH + 2.5);
  ctx.stroke();
  ctx.globalAlpha = alpha;

  // Small diamond flank finials
  const finialR = 5 * refScale;
  for (let side = -1; side <= 1; side += 2) {
    const fx = side * (halfW - 14 * refScale);
    ctx.fillStyle = '#08050e';
    drawDiamondFinial(ctx, fx, 0, finialR + 1.6);
    ctx.fill();
    ctx.fillStyle = isEnrage ? '#fb7185' : '#ffe793';
    drawDiamondFinial(ctx, fx, 0, finialR);
    ctx.fill();
  }

  // Kicker label (12px gold bold) & Boss Name (18px crisp white with hard #08050e drop-shadow)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const kickerFontPx = Math.max(12, Math.round(12 * refScale));
  const titleFontPx = Math.max(17, Math.min(19, Math.round(18 * refScale)));

  ctx.font = `900 ${kickerFontPx}px system-ui, sans-serif`;
  ctx.fillStyle = '#08050e';
  ctx.fillText(kicker, 0, -halfH * 0.42 + 1.5);
  ctx.fillStyle = isEnrage ? '#fb7185' : '#f5c84c';
  ctx.fillText(kicker, 0, -halfH * 0.42);

  ctx.font = `900 ${titleFontPx}px system-ui, sans-serif`;
  ctx.fillStyle = '#08050e';
  ctx.fillText(headline, 0, halfH * 0.32 + 2);
  ctx.fillStyle = isEnrage ? '#ffe793' : '#f8f4ff';
  ctx.fillText(headline, 0, halfH * 0.32);

  ctx.restore();
}
