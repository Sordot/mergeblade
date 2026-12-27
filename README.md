# Mergeblade

**Mergeblade** is a responsive first-person road combat roguelite paired with a tactile **7×7 polyomino backpack & merging** engine — built in TypeScript, React 19, Zustand, HTML5 Canvas 2D, and zero-dependency Web Audio, running 100% locally in the browser as an installable offline PWA.

---

## Gameplay Overview

- **Active First-Person Road Combat:** Face approaching multi-move enemies across **10-wave Biome Roads** (brisk `20s–22s` skirmish waves, a **Wave 5 Mid-Boss Champion**, and a climactic **Wave 10 Road Boss**).
  - **Intentional Tap-Only Swings:** Holding Attack never auto-swings. Tap purposefully at your weapon's weight cadence (`0.42s` Dagger through `0.92s` Greatsword) with a crisp `65ms` tap buffer and weapon-scaled swing commitment (`0.15s–0.32s`).
  - **`BLOCK ONLY` (Cyan):** Hold Defend to block (`65%` mitigation / `35%` armor-reduced chip leak) or time a late hold inside the `0.18s` window for a **Perfect Parry** (`100%` mitigation, enemy stagger, Armor crack, and a `1.5s` **Punish Window**).
  - **`DODGE ONLY` (Crimson):** Unblockable attacks require a fresh, tight late tap (`<= 0.20s`). Holding Guard too early triggers **Guard Crush** (**`1.25×` damage** + `0.35s` stagger).
- **3 Playable Hero Classes:** Choose **Vanguard** (*Iron Guard*: `+10%` Max HP, `+30ms` Parry window), **Skirmisher** (*Shadowstep*: `+8%` Crit, `+20%` Special charge on Perfect Dodge), or unlockable **Runesmith** (*Master Crafter*: `+25` starting Scrap, `+15%` salvage Scrap).
- **7×7 Obsidian Polyomino Backpack, Molten-Gold Synergy Beams & Live Stat-Delta Previews (Between Waves):** Drag, rotate (`90°`), swap single occupied slots (`⇄`), watch live pre-drop `+SYN` molten-gold SVG synergy beams and header stat-delta pills (`ATK 42→58`) while dragging, and trigger juicy gold-vein merge celebrations (`Common → Uncommon → Rare → Epic → Legendary`) to unlock bonus affixes, **orthogonal neighbor synergies**, **2-piece Set Bonuses**, and **Elemental Status Effects** (`Burn`, `Chill`, `Bleed`, `Shock`).
- **Obsidian & Gold Visual Identity, Multi-Stage Chests, Codex & Cosmetic Themes:** Designed around purplish-black obsidian surfaces veined with shining gold, featuring an ambient twilight title backdrop, multi-stage obsidian loot chest openings, delayed gold HP damage ghost bars, live `defenseStreak` badges, radial cooldown sweeps, dynamic combat camera feel, 5-biome roadside props, 15-enemy Bestiary, and 8 zero-power-creep **Mastery Feats** (including *Endless Walker* at Wave 15) unlocking **Gilded Forge** (2 Feats) and **Abyssal Crown** (5 Feats) themes — all degrading cleanly under **Reduced Motion**.
- **Scrap Forge & Road Forks:** Salvage unwanted drops or earn wave-clear Scrap to forge targeted Weapons/Armor/Relics, reroll Epic+ affixes, or buy Companion Boxes (duplicate pulls fuse pets up to `Lv.3 ★★★`). Choose between **Standard Road**, **Elite Ambush**, **Blood Shrine**, and **Wandering Tinker** forks before Waves `2, 3, 4, 6, 7, 8, 9`.
- **5 Biome Roads, Interactive World Map, Daily Road & Endless Road (Wave 11+):** Chart your 10-wave progression across **Twilight Road**, **Blighted Mire** (`+20%` Relics), **Ashen Wastes** (`+20%` Weapons), **Frostspire Keep** (`+20%` Armor & `+15%` Scrap), and **Iron Citadel** (`+10%` Epic+ odds) against 10 standard foes (featuring 2-hit combos, mid-approach ranged shots, and reflective Counter-Stances), 5 Mid-Boss Champions, and 5 Road Bosses, or push into **Endless Road (Wave 11+)** with escalating Bosses every 5 waves (`15`, `20`, `25`...).

---

## Controls

All desktop keybinds can be customized anytime in **⚙ Settings & Accessibility** (along with Reduced Motion, High-Contrast Telegraphs, Mobile Haptics, SFX/BGM Volume, and Save Export/Import).

| Action | Mobile / Touch | Desktop Default | Notes |
| :--- | :--- | :--- | :--- |
| **Attack** | Tap bottom-right **ATTACK** | `Space` *(aliases: `J`, `D`)* | Discrete tap-only melee strike (`65ms` buffer; holding does not auto-swing) |
| **Defend** | Hold / Tap bottom-left **DEFEND** | `Shift` *(aliases: `A`, `K`)* | Hold for `BLOCK ONLY`; fresh late tap for `DODGE ONLY` |
| **Special** | Tap **SPEC** (100% charge) | `E` *(aliases: `1`, `L`)* | Heavy strike; cracks Armored Poise & shatters Counter-Stance |
| **Ultimate** | Tap **ULT** (100% charge) | `Q` *(aliases: `2`, `U`)* | Massive finisher + temporary Shield |
| **Backpack** | Tap bottom-center **Open Backpack** | `B` *(or `Tab` between waves)* | Locked during active combat; opens automatically on Wave Clear |

---

## Development Commands

```powershell
# Install dependencies
npm install

# Run local dev server (accessible on LAN for phone/tablet testing)
npm run dev -- --host

# Unified verification gate (Vitest + TypeScript/Vite build + purity & shadowBlur audit)
npm run verify

# Full 60fps balance probe (Wave 1 5-Policy + 6-Weapon + 10-Wave 5-Biome + 3-Class + Endless W10/15/20)
npm run probe

# Asset HTTP 200 + 768x64 strip + Service Worker precache parity check
npm run probe:assets

# Repeatable micro-benchmark suite (combat hot loop, packed grid loadout, store commit rate)
npm run bench
```

### Dev Sandbox Mode (`?dev=1`)

The playtesting **Sandbox Toolbar** (spawn gear/relics, open Companion Boxes, instant clear waves, pause/resume) is hidden by default in player builds. Enable it either by:
1. Appending `?dev=1` to the URL (e.g., `http://localhost:5173/?dev=1`), or
2. Toggling **Dev Tools** in the top-right corner of the Title Screen.

---

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries, combat tuning constants, spatial synergy rules, persistence schemas, and PWA caching strategy.
