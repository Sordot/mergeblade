# Mergeblade — Architecture & Combat Reference

## 1. Module Boundaries

Mergeblade enforces a strict unidirectional architecture keeping the simulation 100% deterministic, testable, and decoupled from browser/UI runtimes:

```text
public/
├── manifest.webmanifest  # Installable PWA manifest (standalone, obsidian #0b0712 theme, 192px & 512px maskable icons)
├── sw.js                 # Production Service Worker (mergeblade-offline-v9) precaching app shell + all 75 sprite/icon assets (78 URLs)
└── assets/               # 75 Aseprite pixel-art PNG/JSON assets (10 17-frame 1088x64 standard foes, 5 22-frame 1408x64 Road Bosses, 5 320x160 biome vistas, 5 48x64 roadside props, 2 obsidian chests, 2 companion boxes, 7 foreground weapons, items, companions, icons)
src/
├── engine/      # 100% pure TypeScript simulation (ZERO DOM, React, Canvas, Audio, LocalStorage, or Zustand imports)
│   ├── types.ts       # Shared domain models (GridState, EnemyMove, EnemyStatusState, RoadChoice, DailyChallengeConfig, MetaProfile, CombatEvent)
│   ├── shapes.ts      # Polyomino definitions (1x1, 1x2, L, T, hook, Z, 2x2) and 90° clockwise rotation math
│   ├── items.ts       # Item stat rarity scaling (scaleStats) and instance factory (createItemInstance)
│   ├── grid.ts        # 7x7 placement, movement, findFirstFit, single-target swap, and orthogonal adjacency lookup
│   ├── merge.ts       # Same-archetype/same-rarity merging and Epic+/Legendary core & elemental status affix rolls
│   ├── loadout.ts     # Spatial build aggregator: synergies, bidirectional getItemSynergyInfo, 2-piece Set Bonuses, status profile, weapon weights, hard caps, previewLoadoutDelta
│   ├── companion.ts   # Passive attack/defend/heal companion timers, duplicate fusion (Lv 1–3), and gacha rolls
│   ├── combat.ts      # 5-helper combat state machine, armored poise, combos, approach shots, counter-stance, defenseStreak, Boss Phase 2 enrage
│   ├── rewards.ts     # Deterministic wave-clear & Boss reward generator with Grid-Aware Smart Loot (60% Slot-1 twin channel + 1-wave pity, 2.0x grid discovery affinity, Legendary exclusion) & Biome/Ascension/Camp/Road/Daily modifiers
│   ├── forge.ts       # Pure Scrap salvage values, Smart Scrap Forge targeted crafting (55% merge-twin affinity + 1.8x category bias), Epic+ affix rerolls, Companion Boxes
│   ├── roadEvents.ts  # Deterministic between-waves Road Forks & Shrines (Waves 2–4 & Endless non-boss waves)
│   ├── daily.ts       # Mulberry32 seeded PRNG, Daily Road config + 4 mutators, spoiler-free share string formatter
│   ├── feats.ts       # 8 zero-power-creep Mastery Feats & unlockable cosmetic UI theme milestones (Obsidian & Gold default)
│   └── meta.ts        # Permanent MetaProfile, Ascension Keys, Camp Upgrades, Class unlocks, Codex discoveries, 10-run history
├── data/        # Static catalogs (items.ts, enemies.ts, biomes.ts with 5 Biomes & Endless Wave 6+ scaling, classes.ts)
├── assets/      # Typed SpriteAtlas manifest & async HTMLImageElement preloader (9-tag 17f 1088x64 standard foes, 11-tag 22f 1408x64 Road Bosses, 5 320x160 biome vistas + 5 48x64 roadside props, chests/companion boxes + procedural fallbacks; zero createImageBitmap)
├── audio/       # Mastered Web Audio engine: DynamicsCompressorNode soft limiter + anti-fatigue jitter + pentatonic defenseStreak ladder (sfx.ts), 4-state adaptive procedural Obsidian BGM with -8 dB fanfare ducking (bgm.ts), & mobile haptics (haptics.ts)
├── store/       # Sliced Zustand bridge + decoupled live combat ref + versioned localStorage persistence & Save Export/Import
│   ├── gameStore.ts           # Store composition + shared deriveAndSyncCombat single source of truth
│   ├── liveCombat.ts          # Imperative 60fps combat ref, discrete-vs-12Hz commit gating, and commits/sec ring buffer
│   ├── persistence.ts         # Versioned localStorage (meta, run, settings) & validated Save Export/Import
│   └── slices/
│       ├── types.ts           # Shared GameState/GameActions types, combat-event pub/sub, Daily RNG streams & state hydration helpers
│       ├── combatSlice.ts     # Tick loop, wave/Boss/Endless transitions, press/release defend, attack hold, input safety
│       ├── backpackSlice.ts   # Grid place/move/rotate/swap/merge, loot tray, auto-pack, Scrap Forge, Road Forks, companion boxes/fusion
│       ├── metaSlice.ts       # Run start/resume/end, Hero Class selection/unlock, Daily Road, Camp Upgrades, Feats, Codex discovery
│       └── uiSlice.ts         # Screen routing, modals, toasts, merge/fusion transient VFX state, cell-quantized previewLoadoutDelta & mobile stats popover toggles, Settings & Dev Tools toggle
├── renderer/    # Imperative Canvas 2D renderer (zero ctx.shadowBlur across all modules)
│   ├── combatCanvas.ts        # Thin orchestrator: DPR/resize, cached 2D ctx, event ingestion, VFX clock, camera shake/lunge/sway/recoil, pre-telegraph weapon viewmodel draw order
│   └── combat/
│       ├── constants.ts       # Centralized feel/visual tuning (camera amplitudes, hitstop, telegraph rings, floating-text zones, perspective anchors)
│       ├── types.ts           # Shared renderer runtime types (FloatingTextState, VerdictBanner, AmbientParticle, HitParticle, WeaponAnimState)
│       ├── roadRenderer.ts    # Pixel-art 320x160 biome vistas (nearest-neighbor horizon-anchored cover-crop, ±8px camera-linked parallax), 5 data-driven `BiomeRoadProfile` procedural road surfaces & curbs (obsidian flagstones, bog-oak timber causeway, cracked volcanic basalt with outer magma veins, frosted keep flagstones with snow-drift curbs, riveted obsidian-iron Citadel plates with burnished dark-gold inlay rails), low-luminance central combat corridor + stepped horizon fog blend (zero `createLinearGradient` / `createRadialGradient`), & scrolling 48x64 mirrored roadside props with procedural fallbacks
│       ├── particles.ts       # Fixed-pool dampened background ambient biome weather (11 pool / 9 dense-biome cap, 0.16–0.34 alpha, <= 2.5px, 0.35x center-corridor softening, 0 under reducedMotion), full-strength combat impact bursts, tiered obsidian-ash & gold-ember KO scatter bursts, lower-foreground Defend clash sparks (`yNorm >= 0.62`), outer-margin `5x+` streak gold dust motes, and Epic/Legendary weapon-tip motes
│       ├── elementalVfxRenderer.ts # Pixelated `8`/`10`-band integer horizontal strip-slice obsidian KO dissolve (`0` OffscreenCanvas / getImageData) and `340ms` mid-wave road-scroll surge + `240ms` enemy depth stride-in (`0.76x -> 1.0x`, deferring scale bounce cleanly to Boss Intro arrival settles; drawn strictly before `drawTelegraphOverlay`; elemental statuses stay strictly on the compact pills beneath the Enemy HP bar for clean sprite silhouettes)
│       ├── streakMomentum.ts  # Two-tier outer-corner (`<= 12%` margins) Obsidian & Gold Defense Streak momentum framing (`3x STREAK` burnished brackets & `5x+ UNTOUCHABLE` double-filigree + 4-pt diamonds), `280ms` desaturated slate break cool-down, zero per-frame gradients, drawn strictly before `drawTelegraphOverlay`
│       ├── abilityVfxRenderer.ts # Zero-blur, zero-allocation Class Ultimate & Weapon Special canvas choreography (Vanguard Bastion Knockdown perspective shockwaves + 3-star orbiting Stun halo, Skirmisher Shadow Flurry corner veil + 5 alternating crimson-violet cross-slashes & Bleed drips, Runesmith Gilded Lightning sky octagon seal + jagged forked bolt & Sunder perimeter crackle, plus 6 bespoke Weapon Specials; drawn strictly before `drawTelegraphOverlay`)
│       ├── companionVfxRenderer.ts # Pre-allocated 6-slot companion battlefield cast ring buffer launching deterministic bottom-cradle (`0` DOM rect calls) `★ -> ★★★` casts onto the canvas: Attack crimson-gold arcing lance bolts (twin mirrored converging bolts at `★★★`) + X-star burst, Defend lower-foreground (`y >= h * 0.64`) electric-cyan hexagonal ward arches, and Heal lower-foreground (`y >= h * 0.66`) rising emerald-gold restorative rune cascades & console rim gleam (drawn strictly before `drawTelegraphOverlay`)
│       ├── bossDramaRenderer.ts # Read-only Road Boss `0.95s` intro choreography (horizon dim, arrival settle dust ring, safe sky-band Obsidian & Gold title crest yielding immediately on telegraphs), Phase 2 Enrage Arena transformation (double crimson-gold shockwaves, persistent `<= 0.14` crimson-obsidian sky tint, perspective octagonal Boss ground sigil & sparse outer-12% embers with stationary road/biome), and On-Road Champion Identity (behind-sprite gilded rune halo, gold pedestal ring & `320ms` arrival flare)
│       ├── enemyRenderer.ts   # Variant-aware 17f/22f state-driven sprite playback (primary/alt/signature telegraph & strike, 200ms Boss signature follow-through), Boss signature rune sigil + stateless impact VFX, 3-layer grounded contact shadows, knockdown & Boss arrival squash, hit-flash, auras, delayed gold HP ghost bar, elemental & Ultimate debuff status pills (`STUNNED`, `SUNDER`, `BLEED ×N`, `BURN`, `CHILL`, `SHOCK`)
│       ├── telegraphAnchors.ts # Pixel-verified 64x64 frame-6 (primary), frame-14 (alt), & frame-19 (Boss signature) strike-apex coordinates for all 15 enemies/bosses + per-move overrides & viewport/HUD clamping
│       ├── telegraphRenderer.ts # Sole on-canvas Obsidian-Gold Blade-Lock strike-apex reticle (5-biome sharpened #08050e keylines, 4 converging gold jaws -> amber feint clamp -> blazing white-gold 4-pt starburst at <= 0.28s + crimson-gold Heavy/Signature spurs, zero-text Hit-1 combo outer echo & twin diamond pips, zero overhead wait/defend pill), stateless Apex Parry Starburst & dev apex debug crosshair
│       ├── weaponRenderer.ts  # 6 bespoke first-person weapon viewmodel motion profiles + archetype-matched 65ms guard raises (twin-parry daggers, cross-guard blades, haft-brace axe/warhammer, geometric rune-ward arcane staff), stance expiry decay/whiff dip, 0.85s 2-hit combo re-snap, lower-canvas (`y >= h * 0.58`) three-tier foreground clash payoffs, `3x`/`5x+` streak-empowered gold rim & white speed-arc counter trails, 5-tier rarity specular sheen sweeps, active Punish white-gold overdrive, & Crit cross-flare (drawn strictly before drawTelegraphOverlay; zero shadowBlur)
│       └── floatingText.ts    # 3-zone spatial text manager, hard 2px obsidian drop shadows, elastic pop-in physics, ballistic arcs, 180ms tick coalescing, chamfered obsidian Verdict Pills & Wave Outro banner
└── ui/          # React 19 views + modular Obsidian & Gold design system (`src/ui/styles/{tokens,primitives,title,combat,backpack,modals}.css`)
                 # TitleScreen (+ ambient TitleBackdropCanvas + WorldMap), lazy-split modals/overlays (CodexModal, CampModal, SettingsModal, RunSummaryModal, ChestRevealOverlay, CompanionBoxOverlay, SandboxToolbar),
                 # CombatViewport/CombatHUD (slimmed top corner Wave Crest & 44x44 Bag/Pause/Audio slabs + unified Bottom-Centered HUD Console housing Wave Timer/Defense Streak cap, 24px HP/Shield trough with delayed gold ghost bar, & docked 3-slot CompanionBar with `220ms` compositor-only role-tinted `.companion-slot--casting` launch recoil, flanked by symmetric thumb action slabs),
                 # Dedicated single-source PlayerStatsPane (persistent left dock on >= 1100px desktop across combat & bag, tap-outside STATS popover / inline collapsible drawer bar on < 1100px mobile, with live emerald/crimson drag stat-delta tiles & conditional Set Bonus tags),
                 # Center-stage RoadForkBar, zero-scroll BackpackDrawer/BackpackGrid (+ RouteStrip, vivid rarity polyominoes, Focus-Mode Two-Tier SVG synergy beams with single-beam hover multiplier inspection & target socket guidance, Obsidian Slab hover tooltips, Multi-Slot Molten-Anvil Merge Alchemy VFX)
scripts/
├── probe.ts            # Standalone 60fps balance probe (Wave 1 5-policy + `--full` 6-Weapon, 5-Biome x A0/A2 Bosses, 3-Class Wave 1 & Endless Wave 10/15/20 Boss suite)
├── run-probe.cjs       # Esbuild runner wired to `npm run probe`
├── bench-perf.ts       # Repeatable micro-benchmark suite (combat hot loop, packed grid loadout/preview, Zustand commit rate)
├── run-bench.cjs       # Esbuild runner wired to `npm run bench`
├── probe-assets.cjs    # Dev server + 79-URL HTTP 200 + 1088x64/1408x64 enemy & 320x160/48x64 biome asset contract + SW precache verifier wired to `npm run probe:assets`
└── check-boundaries.mjs # Automated `src/engine/` purity & zero-`ctx.shadowBlur` guard wired into `npm run verify`
```

### Core Invariants
- **`src/engine/` Purity:** Zero imports of `react`, `zustand`, `window`, `document`, `localStorage`, Web Audio, or Canvas APIs. All randomness takes an injectable `rng: () => number`.
- **Single Source of Truth (`gameStore.ts`):** Every grid, merge, salvage, clear, or companion mutation flows through `deriveAndSyncCombat(grid, companions, combat, dailyMutator)` so `combat.loadout` and `combat.companions` never drift from top-level state.
- **Transient Event Bus:** Canvas VFX (`CombatCanvasRenderer`) and procedural audio/haptics (`sfx.ts`, `haptics.ts`) subscribe directly to `subscribeCombatEvents` rather than storing ephemeral particle or sound triggers in Zustand.
- **HUD Render Throttling & GPU Hygiene:** `CombatViewport`, `CombatHUD`, and `CompanionBar` use primitive selectors + `useShallow` with ~10–15Hz quantized numeric display buckets while keeping all discrete combat cues (`telegraphType`, `defendHeld`, `guardCrush`, `punish`, `bossEnraged`, HP/shield deltas) 0ms immediate. `CombatCanvasRenderer` caches its 2D context once and uses **zero** `ctx.shadowBlur` calls.

---

## 2. Combat Simulation, Status Effects, Biomes, Road Bosses & Endless Mode

`tickCombat(state, dt, rng)` clamps `dt <= 0.1s` and orchestrates five focused pure phase helpers:
1. `advancePlayerTimers` — cooldowns, swing commitment, guard crush stagger, punish timer, defend hold age, and unified hold-to-attack.
2. `advanceCompanions` — ticks active companions; `attack` pets hold ready and only fire when `activeEnemy.distance <= 0.15`.
3. `advanceEnemy` — ticks elemental status DoTs/decays, Boss Enrage Guard countdown, `approachDurationSec` traversal (`1.0 -> 0.0`), `firstIdleSec` arrival danger, deterministic multi-attack pattern cycling (`'deck'` shuffle-bag with full-kit traversal & seam anti-repeat guard for all 10 standard foes; `'scripted_cycle'` authored Phase 1 → Phase 2 rotations for all 5 Road Bosses & Wave 5 Mid-Boss Champions), exact `feintPauseSec` freezing, and recovery/stagger.
4. `resolveEnemyStrike` — exact sub-frame strike impact timing (`impactHoldAgeSec = defendHoldElapsedBeforeTick + subFrameOffsetSec`), Bleed post-strike proc, and active Defend/Heal companion Parry/Dodge synergies.
5. `advanceWaveFlow` — `0.25s` inter-spawn gap, `25s` wave timer, `23s` spawn cutoff, Finish-the-Fight overtime, Boss no-cutoff rule, and `1.2s` `wave_outro -> wave_clear | run_victory`.

| Mechanic / Parameter | Value | Rule Summary |
| :--- | :--- | :--- |
| Wave Duration | `20.0s` (W1–4) / `22.0s` (W6+) | Enters Finish-the-Fight overtime if an enemy is alive at timer expiry. Wave 5 Mid-Boss & Wave 10/Endless Bosses have no timer cutoff. |
| Spawn Cutoff | `-2.0s` (`18s` / `20s`) | Halts all new enemy spawns (including on-kill respawns) inside the final `2.0s` of a timed wave. |
| Wave-End Outro Beat | `1.2s` | Emits `wave_outro_start` (hitstop + banner) before transitioning to `wave_clear` (or `run_victory` on Wave 10 Road Boss kill). |
| Tap-Only Attack & Commit | `0.15s–0.32s` (`0.24s+` Spec) | Holding Attack never auto-swings (`triggerPlayerAttack` fires strictly on discrete press/tap). Tight **`65ms` Attack tap buffer** queues tail-end rhythmic taps while ignoring frantic mashing (`> 65ms`). Tight **`45ms` Defend micro-buffer** catches tail-end guard presses while rejecting early mid-swing commits (`> 45ms`). |
|Heavy Weapon Stagger | `0.10s–0.25s` (Mid 75%, Boss 50%) | Heavy hits extend enemy `recover`/`idle` cleanly without stunlocking (per-cycle cap: **`0.45s` standard / `0.30s` Mid-Boss / `0.22s` Boss**; never cancels Boss/Mid-Boss telegraphs or feints/combos; 1× `0.06s` Punish pushback on standard foes). |
| Unified Timed Defend — Perfect Defend (`Slice 4.14`) | `<= 0.28s + bonus` (cap `0.43s`) | Single-goal timed Defend across all moves: `100%` damage negation, `+0.45s` enemy recovery stagger, cracks Armor Poise, triggers Defend companion shield bonus (`÷5`) & Heal companion `-0.75s` CD haste, increments `defenseStreak`, opens `1.5s` Punish Window (`1.5x+` dmg, clearing immediately on enemy kill), and resets Defend recovery to `0ms`. |
| Unified Timed Defend — Early Block (`Slice 4.14`) | `0.28s < age <= 0.48s` | Forgiving early-press cushion: mitigates **`60%`** of standard strikes (`40%` chip further reduced by Armor) or **`30%`** on `heavyImpact` / Boss `signature` strikes. Does not open Punish or increment `defenseStreak`; resets Defend recovery to `0ms` for instant 2-hit combo flow. |
| Anti-Turtle Guard Expiry & Whiff (`Slice 4.14`) | `0.50s` stance cap / `0.26s` whiff CD | Holding Defend continuously past **`0.50s`** automatically exhausts/drops the stance into `0.26s` whiff recovery (preventing permanent early turtling; `Early Guard Turtle` takes full unblocked hits and dies on Wave 1). Releasing Defend early with no strike incurs `0.26s` whiff recovery. |
| Armor Poise (`isArmored`) | `0.6x` normal ATK | Shieldbearers, Mid-Boss Champions & Armored Bosses take 40% less basic attack damage until cracked by Perfect Parry, Special, Ultimate, or **2 Warhammer hits** (`armor_cracked`). |
| Shield Economy & Cap (`Slice 4.7`) | `÷ 5` (`0.20×`, min `1`), Cap `50%` Max HP | Global `scaleShieldGain(raw)` cuts Defend companion shields (interval/telegraph/Parry bonus) by `5×` (`min 1`); Ultimate shield reduced `25% -> 5%` Max HP (`ULTIMATE_SHIELD_HP_RATIO = 0.05`). |
| Multi-Attack Pattern Cycling (`Slice 4.6`) | `deck` (std) / `scripted_cycle` (Boss/Champ) | All 10 standard foes have `>= 3` primary moves cycled through a seeded shuffle-bag (full-kit traversal before refill, zero seam repeats). All 5 Road Bosses have `5` moves on authored `phase1Cycle` → `phase2Cycle` (`<= 50% HP`) rotations; Wave 5 Champions run authored `scripted_cycle`. |
| Wave 5 Mid-Boss Champion | No timer cutoff | Spawns a reinforced armored biome Champion (`isMidBoss: true`, `7.5%` single-hit cap, `2.68 × 10.8` base HP scale) halfway through every 10-wave biome. Clearing triggers `wave_clear` with guaranteed **Rare+** loot + **Companion Box** milestone. |
| Wave 10 Road Boss Durability (`Slice 4.7`) | `3×` Boss HP & `5×` Boss ATK | 5 Biome Road Bosses (`Iron Warlord` 73,500 HP / 220 ATK, `Mire Hydra` 69,000 HP / 240 ATK, `Cinder Behemoth` 76,500 HP / 280 ATK, `Glacier Sovereign` 76,500 HP / 300 ATK Armored, `Obsidian Warden` 91,500 HP / 340 ATK Armored). Single hits capped at `4.5%` Boss max HP; at `<= 50% HP` triggers **Phase 2 Enrage** (`0.5s` Enrage Guard, refreshed Armored Poise, `0.88x` telegraph speed, Phase 2 scripted rotation). Clearing Wave 10 awards `run_victory` + 1 Ascension Key and unlocks Endless Road (Wave 11+). |
| Per-Wave Enemy HP Scaling (`Slice 4.7`) | `3×` per-wave HP slope | Wave 1 remains `1.0x` base; Waves 2–4 scale `+0.42/wave` (up from `+0.14`); Waves 6–9 scale `[2.95, 3.64, 4.36, 5.20]` (3× deltas above `1.0`); standalone `getWaveEnemyDefinitions` scales `+0.54/wave`. |
| 2-Hit Combo Chains | `followUpDelaySec` `0.36–0.44s` | Chained moves skip idle into `COMBO 2/2`. Defending both hits grants **Combo Mastery** (`+15` Special, `+10` Ultimate, `+0.5s` Punish Window, `combo_defended`). Special/Ultimate stagger cancels pending follow-ups. |
| Mid-Approach Ranged Shots | `triggerDistance: 0.55` | Enemies with `approachShot` (e.g., *Bone Slinger*) pause mid-road to fire a telegraphed `INCOMING SHOT` before closing to melee. |
| Counter-Stance | `counterStanceSec: 0.9–1.1s` | Basic Attacks into an active Counter-Stance (*Shieldbearer*, *Magma Sentinel*, *Cinder Behemoth*, *Glacier Sovereign*, *Obsidian Warden*) deal `25%` damage, reflect `35%` enemy base ATK (`counter_reflected`), and reset `defenseStreak = 0`. Special/Ultimate shatters Counter-Stance (`counter_shattered`) + `0.5s` stagger. |
| Endless Road Mode | Wave `11+` | Controlled linear HP growth (`1 + 0.36 * (wave - 10)`) anchored cleanly to Wave 9/10 scaled HP (strictly finite through Wave 20+) with `1.12^(wave - 10)` ATK escalation. Endless Bosses (`Wave 15, 20, 25...`) gain stacking Enrage Haste (`>= 0.78x` floor), shorter recovery gaps, and dual Armored Poise refreshes at `66%` and `33%` HP. |

### Elemental Status Effects (`src/engine/combat.ts`)
- **Burn (`flame_relic` / `burnChance`):** Stacks up to `5`, ticks every `0.50s` (`0.40s` with `2× Flame`), decays after `3.5s`.
- **Chill (`frost_relic` / `chrono_prism` / `chillChance`):** Lasts `4.0s`; slows enemy recovery & idle by `+15%` and extends non-boss telegraphs by `+8%` (Bosses remain full speed).
- **Bleed (`blood_relic` / `bleedChance` / Skirmisher *Shadow Flurry*):** Applied on Crits, Punish hits, or every strike of *Shadow Flurry* (max `5` stacks, `5.0s` duration); ticks periodic DOT every `1.0s` AND procs bonus burst damage whenever the enemy finishes a strike or takes a Special/Ultimate.
- **Shock (`storm_relic` / `chrono_prism` / `shockChance`):** Accumulates up to `3` stacks (`4.5s` duration); at `3` stacks discharges lightning for `0.6x` ATK damage + `+10` Special charge.
- **Class Ultimates (`triggerPlayerUltimate`, `5%` Max HP shield):**
  - **Vanguard — *Bastion Knockdown*:** `3.8×` ATK heavy smash that breaks Armor Poise, unconditionally interrupts active wind-ups/feints/queued combos, opens the `1.5s` Punish Window, and inflicts **Knockdown Stun** (`2.2s` on standard/Champion foes, `1.4s` on Road Bosses; `★ STUNNED` gold pill + 3-star orbiting halo).
  - **Skirmisher — *Shadow Flurry*:** Deterministic `5`-hit rapid flurry resolved sequentially over `~0.48s` (`0.12s` cadence, stopping cleanly on early KO); every strike (`0.84×` ATK, Crit/Punish eligible) applies `+1` stack of Bleed (`🩸 ×N` crimson pill).
  - **Runesmith — *Lightning Strike*:** `3.5×` ATK sky-bolt applying a `6.0s` **Sunder** debuff (`⚡ SUNDER` cyan-gold pill): **`+25%` incoming damage** across attacks, Specials, companions, and DOTs, plus **`+35%` time between enemy attacks** (slowing `idle`/`recover` without altering active `telegraph` wind-up speed).

---

## 3. Spatial Build Economy, Daily Road, Companions & Persistence

### Polyomino Synergies, Weapon Tempo & 2-Piece Set Bonuses (`src/engine/loadout.ts`)
- **Polyomino Shapes (`src/engine/shapes.ts`):** `1x1`, `1x2`, `1x3` (heavy two-handed weapons), `L`, `T`, `hook`, `Z` (`chrono_prism`), and `2x2` (`titan_core`).
- **Weapon Tempo, Weight & Specialties (`src/data/items.ts`, Slice 4.7 `-10%` item damage):**
  - **Rogue Dagger (`1x2`):** `0.42s` swing / `0.15s` commit / `14` base ATK / `0s` stagger — nimble deliberate strikes for weaving hits & status procs.
  - **Iron Sword / Knight Broadsword (`1x2`):** `0.56s` swing / `0.20s` commit / `19–20` base ATK / `0s` stagger — balanced baseline (Unarmed also uses `0.56s` / `0.20s`).
  - **Woodcutter Axe / War Cleaver (`1x2`):** `0.68s` swing / `0.24s` commit / `24–25` base ATK / `+0.10s` stagger.
  - **Iron Warhammer (`1x2`):** `0.80s` swing / `0.28s` commit / `31` base ATK / `+0.18s` stagger; shatters Armored Poise in 2 hits without needing a Parry.
  - **Runic Staff (`1x3`):** `0.85s` swing / `0.29s` commit / `32` base ATK / `+0.20s` stagger; **`1.30x` Special/Ult charge gain** and `+5%` elemental trigger chance per adjacent elemental Relic.
  - **Obsidian Greatsword (`1x3`):** `0.92s` swing / `0.32s` commit / `37` base ATK / `+0.25s` stagger — massive single-hit Punish cleave.
  - **Duelist Buckler (`1x2`):** `+60ms` Parry window (capped at `150ms`) + `+15%` Punish damage.
- **Orthogonal Adjacency Synergies** (capped at `+80%` Weapon DMG / `+75%` Armor & HP):
  - `flame_relic` (`1x1`): `+9%` weapon DMG adj. Weapon (diminishing returns past 2 copies).
  - `frost_relic` (`L`): `+0.15x` Punish DMG per adj. Weapon/Armor.
  - `bastion_relic` (`L`): `+15%` Armor & Max HP per adj. Armor.
  - `storm_relic` (`T`): `+6%` Crit Chance per adj. Weapon.
  - `blood_relic` (`hook`) & `titan_core` (`2x2`): `+10.8%` Weapon DMG per adj. Weapon, `+15%` Armor & HP per adj. Armor.
  - `chrono_prism` (`Z`): `+0.15x` Punish & `+4%` Crit per adj. Weapon/Armor.
- **2-Piece Archetype Set Bonuses:** `2× Flame` (20% faster Burn), `2× Frost` (`+0.15x` Punish), `2× Storm` (`+8%` Crit & `+10%` Shock), `2× Blood` (`+3` Bleed DMG & `+6%` Crit), `2× Bastion` (`+10%` Max HP), `2× Vanguard` (`+7.2%` Weapon ATK).

### Seeded Daily Road (`src/engine/daily.ts`)
- Deterministic Mulberry32 PRNG (`createSeededRng`) keyed by `YYYY-MM-DD` selects Biome, Ascension (`0–2`), and 1 of 4 mutators (*Glass Cannon*, *Elemental Surge*, *Relic Surge*, *Iron Tempo*).
- Dedicated per-wave RNG streams (`combat`, `rewards`, `roads`, `forge`, `companion`, `merge`) guarantee identical Daily runs across players without any backend server.
- `formatDailyShareText` builds a spoiler-free share block persisted in `MetaProfile.dailyHistory`.

### Companion Fusion, Road Forks & 10-Wave Re-Curved Economy
- **Companion Fusion (`Lv.1 -> Lv.3`):** Duplicate pulls fuse (`+35%` power/level) with active Parry/Dodge/Punish combat triggers. Milestone Companion Boxes drop on **Wave 5 Mid-Boss**, **Wave 8**, **Wave 10 Road Boss**, and every 5th Endless Boss (`15`, `20`, `25`...).
- **Road Forks (`src/engine/roadEvents.ts`):** Offered before Waves **`2, 3, 4, 6, 7, 8, 9`** and Endless non-multiple-of-5 waves (`Standard Road`, `Elite Ambush`, `Blood Shrine`, `Wandering Tinker`).
- **10-Wave Grid-Aware Smart Loot & Scrap Forge (`src/engine/rewards.ts`, `src/engine/forge.ts`):** Standard waves drop `2` tight items + moderate wave-scaled Scrap (`12–30` Scrap base, plus `+20` Mid-Boss / `+35` Boss bonus), Wave 4 & Wave 5 Mid-Boss guarantee **Rare+** gear, and Wave 5/10 milestones drop `3` base items. Wave rewards inspect `grid.items` (`getMergeTwinCandidates`, excluding max-tier `legendary` items and unmerged `lootTray` duplicates): **Slot 1** runs a deterministic **`60%` Smart Merge-Twin Channel** (**`100%` hard pity** when `wavesWithoutMergeTwin >= 1`, persisted in `mergeblade_run_v1`) emitting an exact `(definitionId, rarity)` mergeable twin weighted toward weapons (`1.35x`), armor (`1.10x`), and wave-ceiling tiers (`1.25x`), while **Slots 2+** roll from the full biome-flavored catalog (with an armor-starvation guard when the grid has `0` armor) applying a **`2.0x` discovery affinity** toward non-Legendary grid `definitionId`s. Salvage yields `10/25/60/140/320` Scrap (scaled by Ascension/Biome/Class); Scrap Forge crafts (`35` Scrap) apply a **`55%` Smart Twin Affinity** (preferring items within the wave's natural forge tier ceiling, or matching `definitionId` at forged rarity) and **`1.8x`** category grid bias, alongside Epic+ Affix Rerolls (`45`) and Companion Boxes (`80`).

### Hero Classes (`src/data/classes.ts`), Backpack UX, Codex & Mastery Feats
- **Playable Hero Classes:**
  - **Vanguard (Unlocked):** `Iron Sword` + `Bastion Idol` + `Ember Fox`; *Iron Guard* (`+10%` Max HP, `+50ms` Perfect Defend window -> `0.33s`, respecting the `150ms` bonus cap); Ultimate: *Bastion Knockdown*.
  - **Skirmisher (Unlocked):** `Rogue Dagger` + `Storm Sigil` + `Thunder Hawk`; *Shadowstep* (`+8%` base Crit Chance, `+20%` Special charge on Perfect Defend); Ultimate: *Shadow Flurry*.
  - **Runesmith (Twilight Road clear or 1 Key):** `Iron Warhammer` + `Ember Stone` + `Moss Sprite`; *Master Crafter* (`+25` starting Scrap, `+15%` salvage Scrap); Ultimate: *Lightning Strike*.
- **Obsidian & Gold Modular Design System (`src/ui/styles/`):** Split cleanly into six deterministic stylesheets (`tokens.css`, `primitives.css`, `title.css`, `combat.css`, `backpack.css`, `modals.css`) built on purplish-black obsidian surfaces (`#08050e`–`#2a1d44`) and shining gold veins (`#a6741b`–`#ffe793`) using razor-sharp inline SVG data-URI fracture motifs, strict `tabular-nums` across all live numeric readouts, unified accessible `:focus-visible` shining-gold focus rings, 4-side mobile safe-area insets, and choreographed compositor modal/biome entrance transitions. All foil shimmers, gold sweeps, chest/merge animations, drag tilt, and camera motion degrade cleanly under `[data-reduced-motion='true']`.
- **Backpack UX, Obsidian Slab Tooltips & Focus-Mode Synergy Guidance (`src/ui/backpackVisualHelpers.ts`, `src/ui/BackpackDrawer.tsx`, `src/ui/BackpackGrid.tsx`, `src/ui/LootTray.tsx`, `src/ui/ItemInspector.tsx`):** Enforces a strict 1:1 visual language across tooltips, inspector, and the 7×7 grid: **Vivid Rarity** = item identity, **Shining Gold (`✦`)** = merge opportunity, and **Electric Cyan (`⚡`)** = adjacency synergy. Hovering an item renders a chunky `>= 12px` Obsidian Slab tooltip (`3px` rarity top edge, `36×36` icon socket, rotated polyomino mini-grid, structured `DMG`/`SPD`/`DPS`/`HP`/`ARM`/proc stat cells, set progress, cyan synergy rule box, and live Loot Tray Merge/Synergy board-context bars) dismissing immediately on `pointerdown`. On the 7×7 grid, resting synergies draw as calm carved obsidian filaments (`0.44` core opacity); focusing a grid item dims unrelated beams (`0.15`) while illuminating connected electric-cyan-to-gold beams with directional dash flow and `<= 3` midpoint bonus chips; hovering a Loot Tray item highlights Shining-Gold **`✦ MERGE`** twins, Electric-Cyan **`⚡`** compatible partners, and fit-validated empty adjacent cyan target sockets (`synergyTargetCells`). Preserves velocity-driven `rAF` drag tilt (`±4.5deg`), `120ms` settle thumps, `110ms` `90°` spins, `180ms` invalid-drop micro-shakes, and `240ms` Scrap Forge anvil flashes.
- **Reward & Progression Ceremonies (`ChestRevealOverlay.tsx`, `BackpackGrid.tsx`, `CompanionBoxOverlay.tsx`, `CompanionBar.tsx`):**
  - **Loot Chest Opening Choreography:** 3-stage peak-rarity-tinted reveal (`drop` gravity squash + iron thud -> `rattle` with glowing SVG lid-seam pressure fissures -> rarity-escalated `burst` shatter ring, counter-rotating sunbeams on Rare+, Legendary supernova flash, staggered arc-fan item cards with live `canMergeItems` **`✦ MERGE`** twin glints, and instant tap/Space fast-skip + bag-swoop claim exit).
  - **7×7 Grid Merge Alchemy:** Non-blocking bounded ring (`activeMergeEffects`, up to `4` overlapping chain-merges) driving exact polyomino-footprint seam crucible flashes, centroid anvil shock-rings + rarity spark sprays, temporary white-gold surge across connected SVG synergy beams, board-rim flares on Rare+, and chunky `>= 12px` floating tier/stat callouts (`0ms` input lock).
  - **Companion Soul-Seal & Star-Up Fusion:** Levitating reliquary over counter-rotating geometric SVG rune sigils + role-tinted aura (**Attack** crimson-gold, **Defend** cyan-gold, **Heal** emerald-gold), splitting into either a radiant summoning pillar for new allies or a twin-crest convergence + 3-socket `★ → ★★ → ★★★ MAX!` star-ignition ceremony, followed by arrival/fusion celebrations in `CompanionBar.tsx`.
- **Multi-Attack 17f / 22f Enemy Animation Pipeline & Boss Signature VFX (`src/assets/sprites.ts`, `src/renderer/combat/enemyRenderer.ts`, `src/audio/sfx.ts`):** All 10 standard enemies use `1088×64` strips (`17 × 64×64`, 9 tags: base 7 + `telegraph_alt` 12–14, `strike_alt` 15–16) and all 5 Road Bosses use `1408×64` strips (`22 × 64×64`, 11 tags adding `telegraph_sig` 17–19, `strike_sig` 20–21), preserving frames `0–11` in place so `CodexModal` and `WorldMap` `auto 64px` portraits stay pixel-perfect. Moves carry a pure `animVariant?: 'primary' | 'alt' | 'signature'` tag; Boss `signature` telegraphs draw a pulsing ground rune sigil + converging motes + low Web Audio swell (`playBossSignatureTelegraph`), and impacts trigger a `200ms` strike hold, `280ms` stateless zero-`shadowBlur` biome-themed shockwave/spell VFX, and sub-bass chord (`playBossSignatureImpact`), all simplifying cleanly under Reduced Motion.
- **Mastered Audio & Adaptive Procedural BGM (`src/audio/sfx.ts`, `src/audio/bgm.ts`):** All SFX and BGM voices route through a shared `DynamicsCompressorNode` soft limiter (`-14 dB` threshold, `10:1` ratio) to prevent clipping during stacked combat bursts. Repetitive cues apply `±4%–6%` pitch/filter jitter; unified rhythmic Defend audio pairs a crisp `55ms` metallic-and-leather `playGuardRaise` flick with distinct timing-quality clash feedback — a resonant steel-on-steel Perfect Defend chime climbing a 6-step dark minor pentatonic `defenseStreak` ladder, harmonic `playStreakMilestone(1 | 2)` accents at `3x` and `5x`, streak-empowered Crit/Punish metallic counter bite, a restrained lowpass `playStreakBreak` dampener when losing a `>= 3` streak, a heavier lowpass-filtered iron-plate Early Block thud (deeper on `heavyImpact`), and a brittle obsidian `playGuardShatter` crack on broken/expired guards — alongside metallic telegraph draws, tension `playFeintClick` catches, musical `playSweetSpotGlint` window-open chimes, airy parry-safe `playCompanionCast('attack' | 'defend' | 'heal', level)` cues (`priority: 1`, `0` BGM ducking, `+2/+4` semitone star-level shimmer), tiered obsidian-crumble `playEnemyDissolve('standard' | 'champion' | 'boss')` KO bursts, subtle `playRoadAdvance` forward rush cues, and dramatic Boss/Champion stingers (`playBossIntro` obsidian warhorn fifth, `playBossEnrage` rising crimson gong, `playChampionAppear` burnished-gold 2-note chime). `bgm.ts` synthesizes a zero-asset D-minor adaptive score cross-fading smoothly across `menu`, `backpack`, `combat`, and `boss` (intensifying on `boss_enraged`), ducking `-8 dB` on fanfares and suspending cleanly when `document.hidden`.
- **Codex, Run History & Mastery Feats (`src/engine/feats.ts`, `src/ui/CodexModal.tsx`):** Auto-records `discoveredItemIds`, `discoveredEnemyIds`, and the 10 most recent runs (`runHistory`) in `mergeblade_meta_v1`. Eight zero-power-creep **Mastery Feats** unlock alternate cosmetic themes (**Obsidian & Gold** default, **Gilded Forge** at 2 Feats, **Abyssal Crown** at 5 Feats — preserving backwards-compatible saved theme IDs).
- **Build Snapshot, Vendor & Lazy Modal Splitting (`vite.config.ts`, `src/App.tsx`, `src/ui/TitleScreen.tsx`, `src/ui/RunSummaryModal.tsx`):** Stable vendor libraries (`react`, `react-dom`, `scheduler`, `zustand`) are split into a dedicated `vendor` chunk via Rollup `manualChunks`, while secondary modals/overlays (`CodexModal`, `CampModal`, `SettingsModal`, `RunSummaryModal`, `ChestRevealOverlay`, `CompanionBoxOverlay`, `SandboxToolbar`) load lazily via `React.lazy` + `<Suspense>` to keep the main application bundle far below Vite's 500 kB warning limit. `RunSummaryModal` features 550ms ease-out rolling stat counters (instant under Reduced Motion) and a gold-veined 7×7 grid mini-map.

### Persistence, Accessibility & PWA Offline Caching
- **`localStorage` Keys (`src/store/persistence.ts`):**
  - `mergeblade_meta_v1`: Permanent `MetaProfile` (Ascension Keys, unlocked Biomes with 5-biome backwards-compatible cascade, Camp Upgrades, `dailyHistory`, `highestEndlessWave`, `hasSeenTutorial`).
  - `mergeblade_run_v1`: Between-waves Resume Run snapshot (grid, tray, companions, Scrap, Road Forks, Endless/Daily state).
  - `mergeblade_settings_v1`: `UserSettings` (`reducedMotion`, `highContrastTelegraphs`, `hapticsEnabled`, `sfxVolume`, `muted`, `bgmVolume`, `bgmMuted`, `uiTheme`, custom `keybinds`) plus schema-validated Save Export/Import JSON.
- **Accessibility:** Reduced Motion disables/snaps gold sweeps, foil shimmers, chest/merge VFX, drag tilt/shakes, camera motion, rolling counters, and weather density; High-Contrast Telegraphs adds geometric shapes (`■ HOLD` / `▲ TAP`), `1.35x` thicker rings, and text status pills (`BRN`/`CHL`/`BLD`/`SHK`); custom desktop keybinds dynamically update all HUD keycap badges.
- **PWA (`public/manifest.webmanifest`, `public/sw.js`, `src/main.tsx`):** Obsidian `#0b0712` theme/background colors; Service Worker (`mergeblade-offline-v9`) registered in production builds only (`import.meta.env.PROD`). Precaches app shell + all 75 sprites/icons in `public/assets/` (78 URLs total; 79 probed including `/sw.js`) using cache-first for `/assets/` (including hashed production JS/CSS chunks) and network-first with cached fallback for navigations.
- **Dev-Only Live Feel Tuner (`?dev=1` -> `SandboxToolbar.tsx`, `src/renderer/combat/constants.ts`):** Exposes real-time sliders for hitstop scale, camera lunge/sway, camera shake, telegraph ring ease-in exponent (`1.22` default), feint shudder, and window-open peak flash opacity, plus 6 instant weapon-swap buttons (`Dagger`..`Greatsword`), `Reset Defaults`, and `Copy JSON` export straight back into `constants.ts` (strictly isolated inside `src/renderer/`, keeping `src/engine/` pure).

---

## 4. Performance Architecture (Slices 4.3a – 4.3c)

Mergeblade prioritizes steady 60fps frame pacing and minimal GC/compositor overhead across desktop and mobile browsers without compromising determinism or visual clarity:

- **Decoupled 60fps Combat Loop (`src/store/liveCombat.ts`, `src/store/slices/combatSlice.ts`):** `tickCombat` runs imperatively at 60fps inside `liveCombat.ts` and feeds `CombatCanvasRenderer` directly via `getLiveCombatState(...)`. Zustand `set(...)` commits fire immediately (`0ms`) on discrete HUD-visible state transitions (HP/shield/charge/phase/telegraph/status/companion triggers/streak/wave status) and throttle continuous countdowns to ~`12Hz` (`80ms`), reducing React store fan-out from ~`60 commits/s` to ~`12–15 commits/s`.
- **Single-Mount `rAF` Invariant (`src/ui/CombatViewport.tsx`):** The combat animation loop mounts once (`useEffect(..., [])`), reads live state imperatively through store getters/refs, skips sim/draw while `document.hidden` is true, and clamps resume `dt <= 0.05s`. `TitleBackdropCanvas.tsx` throttles ambient menu sparkles to `30fps` and pauses when hidden. The read-only `?dev=1` Perf HUD (`perfStats.ts` + `SandboxToolbar.tsx`) reports live FPS, p95 frame ms, Canvas draw ms, `Store Commits/s`, and `rAF Mounts` (always `1`).
- **Safe Direct 2D Canvas & DPR Cap (`<= 2`):** Both `CombatCanvasRenderer` and `TitleBackdropCanvas` cap backing-store DPR at `Math.min(window.devicePixelRatio || 1, 2)`, cache their 2D contexts once, reuse zero-GC fixed particle/floating-text pools and a persistent hit-flash scratch canvas, and enforce **zero** `ctx.shadowBlur` calls. **`OffscreenCanvas` backdrop caching and `createImageBitmap` sprite decoding are intentionally avoided** so 2D `source-atop` hit-flash compositing and high-DPR blits never trigger Chromium GPU-to-CPU sync stalls or software rasterization fallbacks.
- **Pure Engine & Grid Speedups (`src/engine/`):** `shapes.ts` memoizes normalized rotated offsets via a `WeakMap`; `loadout.ts` uses zero-allocation inter-item boundary edge scans + binary search with reusable module-scoped scratch buffers and accepts `cachedBefore` in `previewLoadoutDelta`; `combat.ts` and `companion.ts` share immutable definitions/rosters across `cloneCombatState`.
- **Zero-Reflow Backpack Dragging & UI Hygiene (`src/ui/BackpackDrawer.tsx`, `BackpackGrid.tsx`, `src/ui/styles/`):** Drag ghost positioning and velocity tilt run through a single coalesced `rAF` writing direct GPU `translate3d(...)` transforms on `ghostElRef`, while the 7×7 grid `DOMRect` is cached once on `pointerdown` (invalidated on `resize`/`scroll`). Drop, synergy, and stat-delta previews quantize strictly to grid cell-boundary crossings and pass `loadout` as `cachedBefore`. `BackpackGrid` precomputes its 49-cell occupancy & join table once per `grid` mutation, major UI subtrees are wrapped in `React.memo`, `will-change: transform` is restricted exclusively to the active `.floating-drag-ghost`, and mobile viewports (`<= 768px`) replace full-screen `backdrop-filter: blur(...)` overlays with solid obsidian scrims (`rgba(8, 5, 14, 0.88)`).

---

## 5. Verification Gates, Benchmarks & Balance Probe Suite

```powershell
# Unified quality gate (unit tests + TypeScript/Vite build + engine purity & zero-shadowBlur audit)
npm run verify

# Full 60fps balance suite (Wave 1 4-Policy + 5-Biome x Ascension 0/2 Bosses + 3-Class + Endless Wave 5/10/15)
npm run probe

# Dev server HTTP 200 + asset dimension contracts + Service Worker precache parity probe (79 URLs)
npm run probe:assets

# Repeatable micro-benchmark suite (10k combat ticks, 5k packed grid loadout/preview calls, 600-frame commit rate)
npm run bench
```
