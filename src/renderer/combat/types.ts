import type { BiomeId, EnemyArchetype } from '../../engine';

export interface CanvasRenderOptions {
  biomeId?: BiomeId;
  reducedMotion?: boolean;
  highContrastTelegraphs?: boolean;
}

export interface AmbientParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  phase: number;
}

export type FloatingTextLane =
  | 'damage_right'
  | 'tick_left'
  | 'sustain_left'
  | 'player_hit_right';

export type FloatingTextTier = 'major' | 'crit' | 'standard' | 'micro';

export interface FloatingText {
  text: string;
  lane: FloatingTextLane;
  tier: FloatingTextTier;
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  gravityYNorm: number;
  color: string;
  elapsed: number;
  duration: number;
  coalesceKey?: string;
  coalescePrefix?: string;
  coalesceSuffix?: string;
  numericValue?: number;
}

export interface VerdictBanner {
  text: string;
  color: string;
  borderColor: string;
  bgColor: string;
  priority: 1 | 2 | 3;
  elapsed: number;
  duration: number;
}

export interface FloatingTextState {
  floatingTexts: FloatingText[];
  verdictBanner: VerdictBanner | null;
  damageRightSlot: number;
}

export interface HitParticle {
  xNorm: number;
  yNorm: number;
  vxNorm: number;
  vyNorm: number;
  size: number;
  color: string;
  elapsed: number;
  duration: number;
}

export type WeaponAnimKind = 'idle' | 'basic' | 'special' | 'ultimate' | 'block' | 'dodge';

export interface WeaponAnimState {
  kind: WeaponAnimKind;
  elapsed: number;
  duration: number;
}

export interface ScreenFlashState {
  color: string;
  style: 'vignette' | 'edge';
  elapsed: number;
  duration: number;
  maxAlpha: number;
}

export interface DyingEnemyVfx {
  archetype: EnemyArchetype;
  isBoss: boolean;
  elapsed: number;
  duration: number;
}

export interface CameraMotionOffset {
  tx: number;
  ty: number;
  scale: number;
  rot: number;
}

export interface EnemyScreenAnchor {
  x: number;
  footY: number;
  scale: number;
}

export interface EnemyGhostHpState {
  enemyId: string | null;
  ghostHpRatio: number;
  lastHpRatio: number;
  holdSec: number;
}

/**
 * Reusable zero-allocation struct populated by `drawEnemy` each frame with the
 * exact screen-space sprite bounding box and overhead HP/status HUD bottom edge.
 */
export interface RenderedEnemyBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  scale: number;
  hudBottomY: number;
  hpBarTopY: number;
  valid: boolean;
}

/**
 * Reusable zero-allocation state for Boss `'signature'` smash/spell impact VFX overlays.
 */
export interface BossSignatureVfxState {
  active: boolean;
  archetype: EnemyArchetype;
  elapsed: number;
  duration: number;
}
