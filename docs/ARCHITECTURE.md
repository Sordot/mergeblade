# Mergeblade — Architecture & Combat Reference

## 1. Module Boundaries

Mergeblade enforces a strict unidirectional architecture keeping the simulation 100% deterministic, testable, and decoupled from browser/UI runtimes:

```text
public/
├── manifest.webmanifest  # Installable PWA manifest (standalone, dark theme, 192px & 512px maskable icons)
├── sw.js                 # Production Service Worker precaching app shell + all 43 sprite/icon assets
└── assets/               # 43 Aseprite pixel-art PNG/JSON assets (enemies, weapons, items, companions, icons)
src/
├── engine/      # 100% pure TypeScript simulation (ZERO DOM, React, Canvas, Audio, LocalStorage, or Zustand imports)
│   ├── types.ts       # Shared domain models (GridState, EnemyMove, EnemyStatusState, RoadChoice, DailyChallengeConfig, MetaProfile, CombatEvent)
│   ├── shapes.ts      # Polyomino definitions (1x1, 1x2, L, T, hook, Z, 2x2) and 90° clockwise rotation math
│   ├── items.ts       # Item stat rarity scaling (scaleStats) and instance factory (createItemInstance)
│   ├── grid.ts        # 7x7 placement, movement, findFirstFit, and orthogonal adjacency lookup
│   ├── merge.ts       # Same-archetype/same-rarity merging and Epic+/Legendary core & elemental status affix rolls
│   ├── loadout.ts     # Spatial build aggregator: synergies, 2-piece Set Bonuses, status profile, weapon weights, hard caps
│   ├── companion.ts   # Passive attack/defend/heal companion timers, duplicate fusion (Lv 1–3), and gacha rolls
│   ├── combat.ts      # 5-helper combat state machine, armored poise, Boss Phase 2 enrage & hit cap, status ticks, companion synergies
│   ├── rewards.ts     # Deterministic wave-clear & Boss reward generator with Ascension/Camp/Road/Daily modifiers
│   ├── forge.ts       # Pure Scrap salvage values, targeted crafting, Epic+ affix rerolls, Companion Boxes
│   ├── roadEvents.ts  # Deterministic between-waves Road Forks & Shrines (Waves 2–4 & Endless non-boss waves)
│   ├── daily.ts       # Mulberry32 seeded PRNG, Daily Road config + 4 mutators, spoiler-free share string formatter
│   └── meta.ts        # Permanent MetaProfile, Ascension Keys, 4 Camp Upgrades, Ascension scaling, Daily & Endless records
├── data/        # Static catalogs (items.ts, enemies.ts, biomes.ts with Endless Wave 6+ scaling)
├── assets/      # Typed SpriteAtlas manifest & async preloader (nearest-neighbor pixel sprites + procedural fallbacks)
├── audio/       # Zero-dependency procedural Web Audio synthesizer (sfx.ts) & toggleable mobile haptics (haptics.ts)
├── store/       # Zustand bridge (gameStore.ts), versioned localStorage persistence & Save Export/Import (persistence.ts), pub/sub VFX bus
├── renderer/    # Imperative Canvas 2D renderer (combatCanvas.ts): biome weather, 0.35x parallax, status micro-particles, slash trails, hit-flash, high-contrast telegraphs, zero shadowBlur
└── ui/          # React 19 views (TitleScreen, CampModal, SettingsModal, RunSummaryModal, CombatViewport, CombatHUD, CompanionBar, BackpackDrawer, RoadForkBar, ChestRevealOverlay, gated SandboxToolbar)
scripts/
└── probe.ts     # Standalone 60fps balance probe (Wave 1 4-policy regression + `--full` 3-Biome Boss suite)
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
3. `advanceEnemy` — ticks elemental status DoTs/decays, Boss Enrage Guard countdown, `approachDurationSec` traversal (`1.0 -> 0.0`), `firstIdleSec` arrival danger, deterministic weighted move selection (opener guarantee, anti-streak guard, Chill modifiers, Boss Phase 2 `enragedOnly` moves), exact `feintPauseSec` freezing, and recovery/stagger.
4. `resolveEnemyStrike` — exact sub-frame strike impact timing (`impactHoldAgeSec = defendHoldElapsedBeforeTick + subFrameOffsetSec`), Bleed post-strike proc, and active Defend/Heal companion Parry/Dodge synergies.
5. `advanceWaveFlow` — `0.25s` inter-spawn gap, `25s` wave timer, `23s` spawn cutoff, Finish-the-Fight overtime, Boss no-cutoff rule, and `1.2s` `wave_outro -> wave_clear | run_victory`.

| Mechanic / Parameter | Value | Rule Summary |
| :--- | :--- | :--- |
| Wave Duration | `25.0s` (non-boss) | Enters Finish-the-Fight overtime if an enemy is alive at `25.0s`. |
| Spawn Cutoff | `23.0s` (`-2.0s`) | Halts all new enemy spawns (including on-kill respawns) once `>= 23.0s`. |
| Wave-End Outro Beat | `1.2s` | Emits `wave_outro_start` (hitstop + banner) before transitioning to `wave_clear` (or `run_victory` on Wave 5 Boss kill). |
| Primary Attack Commit | `0.16s` (`0.24s` Spec) | Locks out `pressPlayerDefend` during active swing; leaves `0.19s` safe cancelable recovery inside `0.35s` cooldown (`0.46s` for Warhammer). |
| `block_only` — Perfect Parry | `<= 0.18s + bonus` (cap `0.33s`) | `100%` mitigation, `+0.45s` enemy recovery stagger, cracks Armor Poise, triggers Defend companion shield bonus, `1.5s` Punish Window (`1.5x+` dmg). |
| `block_only` — Normal Block | `> parry window` | `85%` mitigation (`15%` chip to shield then HP), `0.12s` post-block cooldown. |
| `dodge_only` — Tight Dodge | `<= 0.20s + bonus` (cap `0.25s`) | `100%` evasion (`<= 0.10s` Perfect Dodge accelerates Heal companion cooldown by `0.75s` and sets `0s` cd), clears `defendHeld`. |
| `dodge_only` — Guard Crush | `> dodge window` | Holding Guard early shatters stance: `100%` damage, `defendHeld = false`, `0.35s` stagger lockout (`guard_crushed`). |
| Armor Poise (`isArmored`) | `0.6x` normal ATK | Shieldbearers & Obsidian Warden take 40% less basic attack damage until cracked by Perfect Parry, Special, Ultimate, or **2 Warhammer hits** (`armor_cracked`). |
| Shield Cap | `50%` Max HP | Caps `player.shield` across Ultimates and Defend companions to prevent infinite turtle-shield farming. |
| Road Boss Durability | No 25s cutoff | Tuned for 10–25s merged duels: `Iron Warlord` (9,400 HP), `Cinder Behemoth` (10,200 HP), `Obsidian Warden` (12,200 HP Armored). Single hits capped at `4.5%` Boss max HP; at `<= 50% HP` triggers **Phase 2 Enrage** (`0.5s` 50% Enrage Guard roar, refreshed Armored Poise on armored bosses, `0.88x` telegraph speed, signature move). |
| Endless Ascension Mode | Wave `6+` | Optional continuation after Wave 5 `run_victory`. Scales enemies smoothly by `1.12^(wave - 5)`, rotates all enemies + between-waves Road Forks, and spawns a scaled Road Boss every 5th wave (`10`, `15`, `20`...) with Epic rewards + `+40` Scrap. |

### Elemental Status Effects (`src/engine/combat.ts`)
- **Burn (`flame_relic` / `burnChance`):** Stacks up to `5`, ticks every `0.50s` (`0.40s` with `2× Flame`), decays after `3.5s`.
- **Chill (`frost_relic` / `chrono_prism` / `chillChance`):** Lasts `4.0s`; slows enemy recovery & idle by `+15%` and extends non-boss telegraphs by `+8%` (Bosses remain full speed).
- **Bleed (`blood_relic` / `bleedChance`):** Applied on Crits or Punish hits (max `5` stacks, `5.0s` duration); procs bonus flat damage whenever the enemy finishes a strike or takes a Special/Ultimate.
- **Shock (`storm_relic` / `chrono_prism` / `shockChance`):** Accumulates up to `3` stacks (`4.5s` duration); at `3` stacks discharges lightning for `0.6x` ATK damage + `+10` Special charge.

---

## 3. Spatial Build Economy, Daily Road, Companions & Persistence

### Polyomino Synergies & 2-Piece Set Bonuses (`src/engine/loadout.ts`)
- **Polyomino Shapes (`src/engine/shapes.ts`):** `1x1`, `1x2`, `L`, `T`, `hook`, `Z` (`chrono_prism`), and `2x2` (`titan_core`).
- **Gear Specialties (`src/data/items.ts`):**
  - **Iron Warhammer (`1x2`):** Heavy `0.46s` swing, high base ATK, shatters Armored Poise in 2 hits without needing a Parry.
  - **Duelist Buckler (`1x2`):** `+60ms` Parry window (capped at `150ms`) + `+15%` Punish damage.
- **Orthogonal Adjacency Synergies** (capped at `+80%` Weapon DMG / `+75%` Armor & HP):
  - `flame_relic` (`1x1`): `+10%` weapon DMG adj. Weapon (diminishing returns past 2 copies).
  - `frost_relic` (`L`): `+0.15x` Punish DMG per adj. Weapon/Armor.
  - `bastion_relic` (`L`): `+15%` Armor & Max HP per adj. Armor.
  - `storm_relic` (`T`): `+6%` Crit Chance per adj. Weapon.
  - `blood_relic` (`hook`) & `titan_core` (`2x2`): `+12%` Weapon DMG per adj. Weapon, `+15%` Armor & HP per adj. Armor.
  - `chrono_prism` (`Z`): `+0.15x` Punish & `+4%` Crit per adj. Weapon/Armor.
- **2-Piece Archetype Set Bonuses:** `2× Flame` (20% faster Burn), `2× Frost` (`+0.15x` Punish), `2× Storm` (`+8%` Crit & `+10%` Shock), `2× Blood` (`+3` Bleed DMG & `+6%` Crit), `2× Bastion` (`+10%` Max HP), `2× Vanguard` (`+8%` Weapon ATK).

### Seeded Daily Road (`src/engine/daily.ts`)
- Deterministic Mulberry32 PRNG (`createSeededRng`) keyed by `YYYY-MM-DD` selects Biome, Ascension (`0–2`), and 1 of 4 mutators (*Glass Cannon*, *Elemental Surge*, *Relic Surge*, *Iron Tempo*).
- Dedicated per-wave RNG streams (`combat`, `rewards`, `roads`, `forge`, `companion`, `merge`) guarantee identical Daily runs across players without any backend server.
- `formatDailyShareText` builds a spoiler-free share block persisted in `MetaProfile.dailyHistory`.

### Companion Fusion, Road Forks & Scrap Forge
- **Companion Fusion (`Lv.1 -> Lv.3`):** Duplicate pulls fuse (`+35%` power/level) with active Parry/Dodge/Punish combat triggers.
- **Road Forks (`src/engine/roadEvents.ts`):** Offered before Waves 2, 3, 4 and Endless non-boss waves (`Standard Road`, `Elite Ambush`, `Blood Shrine`, `Wandering Tinker`).
- **Scrap Forge (`src/engine/forge.ts`):** Salvage (`10/25/60/140/320` Scrap scaled by Ascension), Forge Weapon/Armor/Relic (`35`), Reroll Epic+ Affix (`45`), Buy Companion Box (`80`).

### Persistence, Accessibility & PWA Offline Caching
- **`localStorage` Keys (`src/store/persistence.ts`):**
  - `mergeblade_meta_v1`: Permanent `MetaProfile` (Ascension Keys, unlocked Biomes, Camp Upgrades, `dailyHistory`, `highestEndlessWave`, `hasSeenTutorial`).
  - `mergeblade_run_v1`: Between-waves Resume Run snapshot (grid, tray, companions, Scrap, Road Forks, Endless/Daily state).
  - `mergeblade_settings_v1`: `UserSettings` (`reducedMotion`, `highContrastTelegraphs`, `hapticsEnabled`, `sfxVolume`, `muted`, custom `keybinds`) plus schema-validated Save Export/Import JSON.
- **Accessibility:** Reduced Motion cuts shake/flash intensity and ambient weather density; High-Contrast Telegraphs adds geometric shapes (`■ HOLD` / `▲ TAP`), `1.35x` thicker rings, and text status pills (`BRN`/`CHL`/`BLD`/`SHK`); custom desktop keybinds dynamically update all HUD keycap badges.
- **PWA (`public/manifest.webmanifest`, `public/sw.js`, `src/main.tsx`):** Registered in production builds only (`import.meta.env.PROD`). Precaches app shell + all 43 sprites/icons in `public/assets/` using cache-first for `/assets/` and network-first with cached fallback for navigations.

---

## 4. Running the 60fps Balance & Boss Probe Suite

`scripts/probe.ts` lives outside `src/` (excluded from the production bundle):

```powershell
# Wave 1 4-Policy benchmark
node -e "const esbuild = require('esbuild'); const out = esbuild.buildSync({ entryPoints: ['scripts/probe.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }); eval(out.outputFiles[0].text);"

# Full Wave 1 + 3-Biome x Ascension 0/2 Boss Suite (--full)
node -e "process.argv.push('--full'); const esbuild = require('esbuild'); const out = esbuild.buildSync({ entryPoints: ['scripts/probe.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }); eval(out.outputFiles[0].text);"
```
