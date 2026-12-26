# Mergeblade — Architecture & Combat Reference

## 1. Module Boundaries

Mergeblade enforces a strict unidirectional architecture keeping the simulation 100% deterministic, testable, and decoupled from browser/UI runtimes:

```text
src/
├── engine/      # 100% pure TypeScript simulation (ZERO DOM, React, Canvas, Audio, LocalStorage, or Zustand imports)
│   ├── types.ts       # Shared domain models (GridState, EnemyMove, BiomeDefinition, MetaProfile, CombatEvent)
│   ├── shapes.ts      # Polyomino definitions (1x1, 1x2, L, T, hook) and 90° clockwise rotation math
│   ├── items.ts       # Item stat rarity scaling (scaleStats) and instance factory (createItemInstance)
│   ├── grid.ts        # 7x7 placement, movement, findFirstFit, and orthogonal adjacency lookup
│   ├── merge.ts       # Same-archetype/same-rarity merging and Epic+/Legendary bonus affix rolls
│   ├── loadout.ts     # Spatial build aggregator: synergies, diminishing returns, weapon weights, hard caps
│   ├── companion.ts   # Passive attack/defend/heal companion timers and gacha rolls
│   ├── combat.ts      # 5-helper combat state machine, armored poise, Boss Phase 2 enrage, wave flow
│   ├── rewards.ts     # Deterministic wave-clear & Boss reward generator with Ascension/Camp modifiers
│   ├── forge.ts       # Pure Scrap salvage values, targeted crafting, Epic+ affix rerolls, Companion Boxes
│   └── meta.ts        # Permanent MetaProfile, Ascension Keys, 4 Camp Upgrades, Ascension scaling
├── data/        # Static catalogs (items.ts, enemies.ts, biomes.ts)
├── assets/      # Typed SpriteAtlas manifest & async preloader (36 Aseprite PNG/JSON assets)
├── audio/       # Zero-dependency procedural Web Audio synthesizer (sfx.ts) & mobile haptics (haptics.ts)
├── store/       # Zustand bridge (gameStore.ts), versioned localStorage persistence (persistence.ts), pub/sub VFX bus
├── renderer/    # Imperative Canvas 2D renderer (combatCanvas.ts) with biome palettes, Boss VFX & cached context
└── ui/          # React 19 views (TitleScreen, CampModal, RunSummaryModal, CombatViewport, CombatHUD, BackpackDrawer, ChestRevealOverlay, gated SandboxToolbar)
scripts/
└── probe.ts     # Standalone 4-policy 60fps deterministic Wave 1 balance & pacing benchmark
```

### Core Invariants
- **`src/engine/` Purity:** Zero imports of `react`, `zustand`, `window`, `document`, `localStorage`, Web Audio, or Canvas APIs. All randomness takes an injectable `rng: () => number`.
- **Single Source of Truth (`gameStore.ts`):** Every grid, merge, salvage, clear, or companion mutation flows through `deriveAndSyncCombat(grid, companions, combat)` so `combat.loadout` and `combat.companions` never drift from top-level state.
- **Transient Event Bus:** Canvas VFX (`CombatCanvasRenderer`) and procedural audio/haptics (`sfx.ts`, `haptics.ts`) subscribe directly to `subscribeCombatEvents` rather than storing ephemeral particle or sound triggers in Zustand.
- **HUD Render Throttling:** `CombatViewport`, `CombatHUD`, and `CompanionBar` use primitive selectors + `useShallow` with ~10–15Hz quantized numeric display buckets while keeping all discrete combat cues (`telegraphType`, `defendHeld`, `guardCrush`, `punish`, `bossEnraged`, HP/shield deltas) 0ms immediate.

---

## 2. Combat Simulation, Biomes & Road Bosses

`tickCombat(state, dt, rng)` clamps `dt <= 0.1s` and orchestrates five focused pure phase helpers:
1. `advancePlayerTimers` — cooldowns, swing commitment, guard crush stagger, punish timer, defend hold age, and unified hold-to-attack.
2. `advanceCompanions` — ticks active companions; `attack` pets hold ready and only fire when `activeEnemy.distance <= 0.15`.
3. `advanceEnemy` — `approachDurationSec` traversal (`1.0 -> 0.0`), `firstIdleSec` arrival danger, deterministic weighted move selection (with opener guarantee, anti-streak guard, and Boss Phase 2 `enragedOnly` moves), exact `feintPauseSec` freezing, and recovery/stagger.
4. `resolveEnemyStrike` — exact sub-frame strike impact timing (`impactHoldAgeSec = defendHoldElapsedBeforeTick + subFrameOffsetSec`).
5. `advanceWaveFlow` — `0.25s` inter-spawn gap, `25s` wave timer, `23s` spawn cutoff, Finish-the-Fight overtime, Boss no-cutoff rule, and `1.2s` `wave_outro -> wave_clear | run_victory`.

| Mechanic / Parameter | Value | Rule Summary |
| :--- | :--- | :--- |
| Wave Duration | `25.0s` (Waves 1–4) | Enters Finish-the-Fight overtime if an enemy is alive at `25.0s`. |
| Spawn Cutoff | `23.0s` (`-2.0s`) | Halts all new enemy spawns (including on-kill respawns) once `>= 23.0s`. |
| Inter-Spawn Delay | `0.25s` | Crisp gap between a kill and the next enemy stepping onto the road. |
| Wave-End Outro Beat | `1.2s` | Emits `wave_outro_start` (hitstop + banner) before transitioning to `wave_clear` (or `run_victory` on Wave 5 Boss kill). |
| Between-Waves Backpack | Locked in combat | `toggleBag(true)` rejected during `'fighting'` and `'wave_outro'`. Next wave resets HP to `maxHp` and `shield = 0`. |
| Primary Attack Commit | `0.16s` (`0.24s` Spec) | Locks out `pressPlayerDefend` during active swing; leaves `0.19s` safe cancelable recovery inside `0.35s` cooldown. |
| Hold-to-Attack Parity | Engine-owned | `setPlayerAttackHeld(true/false)` fires identically on mobile touch and desktop keyboard. |
| `block_only` — Perfect Parry | `<= 0.18s + bonus` (cap `0.33s`) | `100%` mitigation, `+0.45s` enemy recovery stagger, cracks Armor Poise, `1.5s` Punish Window (`1.5x+` player dmg), `0s` defend cd. |
| `block_only` — Normal Block | `> parry window` | `85%` mitigation (`15%` chip to shield then HP), `0.12s` post-block cooldown. |
| `dodge_only` — Tight Dodge | `<= 0.20s + bonus` (cap `0.25s`) | `100%` evasion (`<= 0.10s` Perfect Dodge grants higher charge & `0s` cd; Clean Dodge `0.15s` cd), clears `defendHeld`. |
| `dodge_only` — Guard Crush | `> dodge window` | Holding Guard early shatters stance: `100%` damage, `defendHeld = false`, `0.35s` stagger lockout (`guard_crushed`). |
| Armor Poise (`isArmored`) | `0.6x` normal ATK | Shieldbearers & Obsidian Warden take 40% less basic attack damage until cracked by Perfect Parry, Special, or Ultimate (`armor_cracked`). |
| Wave 5 Road Bosses | No 25s cutoff | Single Boss per Biome (`Iron Warlord`, `Cinder Behemoth`, `Obsidian Warden`). At `<= 50% HP`, triggers Enraged Phase 2 (`0.88x` telegraph speed + signature move). Killing awards `+1 Ascension Key` & `run_victory`. |

### Biome Roads (`src/data/biomes.ts`)
1. **Twilight Road** (Unlocked by default) — Balanced moonlit highway; Boss: **Iron Warlord**.
2. **Ashen Wastes** (Unlocks after clearing Twilight Road) — Scorched magma flats; Boss: **Cinder Behemoth**.
3. **Iron Citadel** (Unlocks after clearing Ashen Wastes) — Armored amethyst fortress bridge; Boss: **Obsidian Warden**.

---

## 3. Spatial Build Economy, Scrap Forge & Meta-Progression

### Polyomino Synergies (`src/engine/loadout.ts`)
- **Tiered Weapon Stacking:** Primary weapon `100%` ATK, 1st off-hand `25%`, 3rd+ `10%`.
- **1x1 Diminishing Returns:** `1x1` relics contribute `100%` (copies 1–2), `50%` (copies 3–4), `25%` (copies 5+).
- **Orthogonal Adjacency Synergies (`getOrthogonallyAdjacentItems`):**
  - **Flame Relics (`1x1`):** `+10%` weapon bonus DMG when adjacent to any Weapon.
  - **Frost Hook (`L`):** `+0.15x` Punish Multiplier per adjacent Weapon or Armor (cap `+0.60x`).
  - **Bastion Idol (`L`):** `+15%` Armor & Max HP per adjacent Armor piece.
  - **Storm Sigil (`T`):** `+6%` Crit Chance per adjacent Weapon.
  - **Reaper Hook (`hook`):** `+12%` Weapon DMG per adjacent Weapon and `+15%` Armor & Max HP per adjacent Armor.
- **Hard Defensive Caps:** `blockWindowBonusSec <= 0.15s`, `dodgeWindowBonusSec <= 0.05s`, `critChance <= 0.75`, `armorMitigation <= 0.60`.

### Scrap Forge (`src/engine/forge.ts`)
- **Salvage Values:** `common: 10`, `uncommon: 25`, `rare: 60`, `epic: 140`, `legendary: 320` Scrap (scaled upward by Ascension).
- **Actions:** `Forge Weapon / Armor / Relic` (`35` base Scrap), `Reroll Epic+/Legendary Affix` (`45` base Scrap, guaranteed different affix), `Buy Companion Box` (`80` base Scrap) — all discounted by the Camp **Master Anvil** upgrade.

### Meta-Progression & Versioned Persistence (`src/engine/meta.ts`, `src/store/persistence.ts`)
- **Meta Save (`mergeblade_meta_v1`):** Stores `ascensionKeys`, `unlockedBiomeIds`, `highestAscensionByBiome`, `campUpgrades` (`starting_scrap`, `extra_loot_choice`, `companion_capacity`, `forge_discount`), `hasSeenTutorial`, and `lifetimeStats`.
- **Mid-Run Auto-Save (`mergeblade_run_v1`):** Snapshots the run at every between-waves phase (`wave_clear`) and on between-waves bag mutations so players can tap **Resume Run** after closing or refreshing. Clears on `run_victory` or abandoning a run.
- **Ascension Levels (`getAscensionModifiers`):** Each level adds `+15%` enemy HP and `+10%` enemy ATK while boosting rare/epic drop odds (`+8%`/level, cap `+40%`) and Scrap rewards (`+15%`/level).

---

## 4. Screen Flow, Onboarding & Dev Sandbox Gating

- **Normal Player Flow:** Boots into `TitleScreen` (Resume Run if saved, Biome Road Selector with Ascension stepper, Camp Upgrades modal, Start Run). First-run Wave 1 displays lightweight dismissible onboarding cues (`HOLD Defend to Block`, `TAP Defend late to Dodge`, and `Drag matching gear together to Merge!`). Victory or Defeat → End Run opens `RunSummaryModal`.
- **Dev Playtesting Flow:** `SandboxToolbar` is hidden by default in production. Enable it either by visiting `?dev=1` in the URL or toggling the **Dev Tools** switch on `TitleScreen`.

---

## 5. Running the 60fps 4-Policy Balance Probe

`scripts/probe.ts` lives outside `src/` (excluded from the production bundle) and runs 4 deterministic 60fps Wave 1 policies against starter gear (`Iron Sword` + `Bastion Idol` + `Ember Fox`):

```powershell
node -e "const esbuild = require('esbuild'); const out = esbuild.buildSync({ entryPoints: ['scripts/probe.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }); eval(out.outputFiles[0].text);"
```
