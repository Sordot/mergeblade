import type { EnemyAttackAnimVariant } from '../../engine';

export interface SpriteApexAnchor {
  /** Pixel X in 64x64 sprite frame space (0..63). */
  px: number;
  /** Pixel Y in 64x64 sprite frame space (0..63). */
  py: number;
}

export interface SpriteRectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportClampBounds {
  width: number;
  height: number;
  /** Safe top Y below the Enemy HP / Status bar so overhead weapons never collide with HUD. */
  hudSafeTopY?: number;
}

export interface ResolvedStrikeApex {
  x: number;
  y: number;
  px: number;
  py: number;
  clamped: boolean;
}

export const SPRITE_FRAME_SIZE_PX = 64;

export const DEFAULT_STRIKE_APEX_ANCHOR: Readonly<SpriteApexAnchor> = {
  px: 32,
  py: 24,
} as const;

/**
 * Pixel-verified strike-apex coordinates in 64x64 frame space extracted directly
 * from peak telegraph gleam frame 6 (x = 384..447) across all 15 enemy & Road Boss sheets.
 */
export const ENEMY_STRIKE_APEX_ANCHORS: Readonly<Record<string, SpriteApexAnchor>> = {
  // Biome 1 — Twilight Road & Starter Trio
  road_bandit: { px: 58, py: 7 }, // Raised right-hand curved scimitar gleam starburst
  dire_boar: { px: 47, py: 36 }, // Lowered ivory gore-tusk tip gleam starburst
  iron_brute: { px: 31, py: 7 }, // Overhead spiked war-maul head gleam starburst
  bone_slinger: { px: 10, py: 27 }, // Nocked cyan bone-arrow tip gleam starburst

  // Biome 2–5 Advanced Standard Enemies
  plague_alchemist: { px: 51, py: 14 }, // Raised bubbling emerald acid flask gleam starburst
  shieldbearer: { px: 28, py: 23 }, // Couched spear point gleam starburst
  shadow_stalker: { px: 58, py: 12 }, // Right crescent shadow-blade tip gleam starburst
  frost_revenant: { px: 32, py: 12 }, // Crossed crystalline ice-saber intersection flash
  magma_sentinel: { px: 36, py: 7 }, // Raised volcanic warhammer head gleam starburst
  valkyrie_lancer: { px: 18, py: 21 }, // Couched obsidian-gold lance tip gleam starburst

  // 5 Wave-10 Road Bosses
  iron_warlord: { px: 45, py: 5 }, // Raised rune-etched war-cleaver blade gleam starburst
  mire_hydra_boss: { px: 32, py: 13 }, // Lead central hydra head venom-fang gleam starburst
  cinder_behemoth: { px: 32, py: 30 }, // Superheated magma core slam gleam starburst
  glacier_sovereign_boss: { px: 42, py: 6 }, // Raised glacial halberd blade gleam starburst
  obsidian_warden: { px: 37, py: 6 }, // Raised gold-veined obsidian greatsword gleam starburst
} as const;

/**
 * Per-move strike-apex overrides (`enemyId:moveId`) for moves whose visual impact
 * originates from a distinct secondary weapon, shield face, foot, or flank head.
 */
export const MOVE_STRIKE_APEX_OVERRIDES: Readonly<Record<string, SpriteApexAnchor>> = {
  'road_bandit:backhand_feint': { px: 7, py: 9 }, // Off-hand curved scimitar tip (primary)
  'dire_boar:shoulder_ram': { px: 32, py: 34 }, // Rearing tusk/hoof charge apex (alt f14)
  'iron_brute:sweeping_maul': { px: 47, py: 22 }, // Side-sweeping maul head arc (primary)
  'bone_slinger:bone_kick': { px: 18, py: 41 }, // Cocked skeletal boot kick starburst (alt f14)
  'plague_alchemist:toxic_lash': { px: 13, py: 15 }, // Brass staff emerald orb head (primary)
  'shieldbearer:shield_bash': { px: 31, py: 35 }, // Braced gilded kite shield boss starburst (alt f14)
  'shieldbearer:phalanx_brace': { px: 31, py: 35 }, // Braced gilded kite shield boss starburst (alt f14)
  'shadow_stalker:shadow_cut_2': { px: 6, py: 13 }, // Off-hand crescent blade follow-up (primary)
  'frost_revenant:ice_lance': { px: 52, py: 17 }, // Hovering crystalline frost spear tip (alt f14)
  'magma_sentinel:volcanic_brace': { px: 32, py: 8 }, // Overhead molten hammer & furnace ribs (alt f14)
  'iron_warlord:earthshaker_wave': { px: 32, py: 5 }, // Overhead blazing cleaver apex (signature f19)
  'mire_hydra_boss:mire_tail_whip': { px: 52, py: 20 }, // Coiled spiked mossy tail tip (alt f14)
  'mire_hydra_boss:acid_deluge': { px: 32, py: 11 }, // Tri-head central flared venom jaw (signature f19)
  'cinder_behemoth:cinder_sweep': { px: 51, py: 11 }, // Raised right magma-forged fist (primary)
  'cinder_behemoth:magma_counter_roar': { px: 32, py: 31 }, // Basalt forearm X-brace flash (alt f14)
  'obsidian_warden:citadel_aegis_slam': { px: 32, py: 26 }, // Vertical obsidian-gold ward blade (alt f14)
} as const;

/**
 * Variant-keyed strike-apex anchors (`enemyId:alt` / `enemyId:signature`) matching
 * peak frames 14 (`telegraph_alt`) and 19 (`telegraph_sig`) across expanded sheets.
 */
export const VARIANT_STRIKE_APEX_ANCHORS: Readonly<Record<string, SpriteApexAnchor>> = {
  // 10 Standard Enemies — peak frame 14 (telegraph_alt)
  'road_bandit:alt': { px: 14, py: 40 }, // Leveled twin horizontal blades gold starburst
  'dire_boar:alt': { px: 32, py: 34 }, // Rearing tusk/hoof charge apex starburst
  'iron_brute:alt': { px: 32, py: 6 }, // Two-handed overhead war-maul starburst
  'bone_slinger:alt': { px: 18, py: 41 }, // Cocked skeletal boot kick cyan starburst
  'plague_alchemist:alt': { px: 44, py: 8 }, // Hoisted glowing emerald acid flask starburst
  'shieldbearer:alt': { px: 31, py: 35 }, // Braced gilded kite shield gold boss starburst
  'shadow_stalker:alt': { px: 32, py: 36 }, // Shadow-smoke crouched ambush blades starburst
  'frost_revenant:alt': { px: 52, py: 17 }, // Hovering crystalline frost spear tip starburst
  'magma_sentinel:alt': { px: 32, py: 8 }, // Overhead molten hammer & flaring furnace ribs
  'valkyrie_lancer:alt': { px: 32, py: 12 }, // Spread obsidian-gold wings soaring dive apex

  // 5 Road Bosses — peak frame 14 (telegraph_alt) & frame 19 (telegraph_sig)
  'iron_warlord:alt': { px: 26, py: 34 }, // Braced tower shield gold-boss starburst
  'iron_warlord:signature': { px: 32, py: 5 }, // Two-handed overhead blazing cleaver apex
  'mire_hydra_boss:alt': { px: 52, py: 20 }, // Coiled spiked mossy tail tip starburst
  'mire_hydra_boss:signature': { px: 32, py: 11 }, // Tri-head central flared venom jaw apex
  'cinder_behemoth:alt': { px: 32, py: 31 }, // Locked basalt forearm X-brace flash
  'cinder_behemoth:signature': { px: 32, py: 28 }, // Blinding furnace chest core + raised twin fists
  'glacier_sovereign_boss:alt': { px: 8, py: 30 }, // Couched crystalline halberd tip starburst
  'glacier_sovereign_boss:signature': { px: 32, py: 8 }, // Levitating Absolute Zero crown halo apex
  'obsidian_warden:alt': { px: 32, py: 26 }, // Vertical obsidian-gold ward blade center
  'obsidian_warden:signature': { px: 32, py: 5 }, // Levitating eclipse halo + raised greatsword tip
} as const;

/**
 * Resolves the raw `(px, py)` 64x64 sprite anchor for an enemy + optional move ID & animVariant,
 * checking move override -> variant anchor -> enemy default -> `{ px: 32, py: 24 }`.
 */
export function getStrikeApexAnchor(
  enemyId: string,
  moveId?: string | null,
  animVariant?: EnemyAttackAnimVariant | null,
): SpriteApexAnchor {
  if (moveId) {
    const override = MOVE_STRIKE_APEX_OVERRIDES[`${enemyId}:${moveId}`];
    if (override) return override;
  }
  if (animVariant && animVariant !== 'primary') {
    const variantAnchor = VARIANT_STRIKE_APEX_ANCHORS[`${enemyId}:${animVariant}`];
    if (variantAnchor) return variantAnchor;
  }
  return ENEMY_STRIKE_APEX_ANCHORS[enemyId] ?? DEFAULT_STRIKE_APEX_ANCHOR;
}

/**
 * Converts a 64x64 sprite strike-apex coordinate into live screen-space `(x, y)`
 * inside `spriteRect` and applies safe viewport/HUD edge clamping.
 * Pass a reusable `out` object in hot draw loops to guarantee zero per-frame allocations.
 */
export function resolveEnemyStrikeApex(
  enemyId: string,
  moveId: string | null | undefined,
  spriteRect: SpriteRectBounds,
  viewportBounds: ViewportClampBounds,
  ringRadiusPx: number,
  out?: ResolvedStrikeApex,
  animVariant?: EnemyAttackAnimVariant | null,
): ResolvedStrikeApex {
  const anchor = getStrikeApexAnchor(enemyId, moveId, animVariant);
  const rawX = spriteRect.x + ((anchor.px + 0.5) / SPRITE_FRAME_SIZE_PX) * spriteRect.width;
  const rawY = spriteRect.y + ((anchor.py + 0.5) / SPRITE_FRAME_SIZE_PX) * spriteRect.height;

  const margin = Math.max(8, ringRadiusPx + 8);
  const minX = Math.min(viewportBounds.width * 0.5, margin);
  const maxX = Math.max(minX, viewportBounds.width - margin);

  const hudFloor = viewportBounds.hudSafeTopY ?? 0;
  const minY = Math.min(viewportBounds.height * 0.5, Math.max(margin, hudFloor + margin));
  const maxY = Math.max(minY, viewportBounds.height - margin);

  const clampedX = Math.max(minX, Math.min(maxX, rawX));
  const clampedY = Math.max(minY, Math.min(maxY, rawY));
  const clamped = Math.abs(clampedX - rawX) > 0.01 || Math.abs(clampedY - rawY) > 0.01;

  if (out) {
    out.x = clampedX;
    out.y = clampedY;
    out.px = anchor.px;
    out.py = anchor.py;
    out.clamped = clamped;
    return out;
  }

  return {
    x: clampedX,
    y: clampedY,
    px: anchor.px,
    py: anchor.py,
    clamped,
  };
}
